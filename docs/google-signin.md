# Continue with Google (G.24)

Written for: the PEIC owner and the engineer who configures the Google and Supabase dashboards.

One button, **Continue with Google**, on `/login` and `/signup`. It creates the account on a visitor's first Google sign-in and signs them in afterwards, without asking which they want. E-mail and password sign-in, sign-up and password reset are unchanged.

It uses Supabase Auth's own Google provider with the PKCE flow. PEIC code handles no password, token or Google secret: the Google client secret exists only in the Supabase dashboard.

**Status:** code on branch `feat/google-oauth`, verified with a faked Supabase client and in a staging-connected build. Real Google sign-in has **not** been exercised: it needs the provider configured by the owner (section 3). Do not describe it as live until that test (section 6) passes.

## 1. How it works

1. The visitor presses the button on `/login` or `/signup`. The form posts to the `signInWithGoogle` Server Function (`src/app/auth/actions.ts`).
2. The function calls `supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: "<site>/auth/callback", queryParams: { prompt: "select_account" }, skipBrowserRedirect: true } })` with the server client. The PKCE **code verifier is stored in a cookie** on that browser. Two short-lived httpOnly cookies are also set: `peic_after_auth` (the page the visitor wanted, 1 hour) and `peic_oauth` (marks a Google attempt, 10 minutes).
3. The function redirects to the URL Supabase returned, **only if** it is `https://<our project>.supabase.co/auth/v1/authorize` (anything else is refused).
4. Google shows the account chooser and consent screen, then returns to Supabase, which verifies Google's response and redirects to `<site>/auth/callback?code=...`.
5. `GET /auth/callback` (`src/app/auth/callback/route.ts`) exchanges the code (`exchangeCodeForSession`). That works only in the browser holding the verifier, and only once. On success the session cookie is set and the visitor lands on the remembered page (validated again by `safeRedirectPath`), else `/overview`.
6. Cancelling or declining sends `?error=access_denied` to the callback: the visitor lands on `/login?error=google-cancelled` and sees a message. Any other error or refused code goes to `/login?error=google-failed`. The provider's error text is never shown or logged.

The callback is the same route the e-mail confirmation and password-reset links use; the Google messages appear only for a visit that began at the button (the `peic_oauth` marker), so an expired e-mail link keeps its own message.

## 2. What changed in the code (A: done in the repository)

| File | Change |
|---|---|
| `src/lib/googleAuth.ts` (new) | Feature switch, classification of a return, trusted-authorize-URL check, verified-identity rule |
| `src/app/auth/actions.ts` | `signInWithGoogle` |
| `src/app/auth/callback/route.ts` | Cancellation / failure handling, Google identity check, single-use marker |
| `src/components/auth/GoogleSignInButton.tsx` (new) | The button: Google "G" mark, loading and disabled state, error message, "or use your email" divider |
| `src/components/auth/LoginForm.tsx`, `SignUpForm.tsx` | Place the button above the e-mail form (never inside it) |
| `src/app/login/page.tsx` | Accepts exactly `google-cancelled` and `google-failed` as notices |
| `src/lib/i18n/**` | Texts in English, Roman Urdu and Urdu |
| Tests | `googleAuth.test.ts`, `authFlow.test.ts` (Google actions and callback), `GoogleSignInButton.test.ts`, `LoginNotice.test.ts` |

No new route, no new database object, no migration. Route protection is unchanged: `/auth/callback` was already a public auth route in `src/lib/accessPolicy.ts`, and the proxy tests still pass.

## 3. Configuration (B: owner, in the dashboards)

Use **one OAuth client per environment** (Production, Staging) so a test cannot affect the other.

### Google Cloud Console (https://console.cloud.google.com, "APIs & Services")

1. **OAuth consent screen**: user type *External*; app name "Pakistan Economic Intelligence Center"; support e-mail; app logo optional; **authorized domain** `pakeconintel.com`; developer contact e-mail. Scopes: only `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile` (the non-sensitive set; no Google review of sensitive scopes is needed). Set the publishing status to **In production**: in *Testing* only listed test users can sign in and sessions are limited.
2. **Credentials, Create OAuth client ID, Web application**:
   - Authorized JavaScript origins: `https://www.pakeconintel.com` (Production client); the staging client needs no web origin for this redirect flow (add `http://localhost:3000` only if used).
   - **Authorized redirect URIs: the Supabase callback URL of that environment**, copied from the Google provider page in the Supabase dashboard:
     - Production: `https://jmephdhyglbsetdthgby.supabase.co/auth/v1/callback`
     - Staging: `https://gtqxrqgwrmcvamhkbpvi.supabase.co/auth/v1/callback`
   - Google does not accept wildcards, and Preview deployments need none: Google only ever redirects to Supabase, and Supabase then redirects to the PEIC address (section below).
3. Copy the **Client ID** and **Client secret**. Never put them in the repository, a chat, a ticket or a `NEXT_PUBLIC_*` variable.

### Supabase dashboard (Authentication)

1. **Sign In / Providers, Google**: enable; paste the Client ID and Client secret; leave *Skip nonce check* **off** (it applies to ID-token flows, not this redirect flow); leave *Allow users without an email* off.
2. **URL Configuration**:
   - **Site URL**: the environment's own address (Production: `https://www.pakeconintel.com`).
   - **Redirect URLs** must contain the exact return address the code sends, which is `<site>/auth/callback`:
     - Production: `https://www.pakeconintel.com/auth/callback`
     - Preview (staging project): `https://*-farzam-arif-s-projects.vercel.app/**`
     - Local: `http://localhost:3000/auth/callback`, only on a project used for local testing.
   - A return address that is not on the list falls back to the Site URL and the sign-in is lost; that is the usual symptom of a missing entry.
3. Check **Confirm email** and **Manual linking** deliberately (section 5), before turning the provider on.

### Environment variable (C: needs separate authorization for Production)

| Variable | Value | Notes |
|---|---|---|
| `NEXT_PUBLIC_GOOGLE_SIGNIN_ENABLED` | `true` | Build-time switch: set it for the environment, then **redeploy**. Absent or any other value: no button, and the action refuses. It is a visibility switch, not a secret. |

No other variable is needed. There is no Google secret in the app. Changing the Production environment, the Production Supabase provider settings or the Production OAuth client are Production changes and need their own explicit approval.

## 4. Security properties

| Property | How it holds |
|---|---|
| State / CSRF / code injection | Supabase's PKCE flow: the code verifier cookie ties the code to the browser that started the flow. A code from another browser is refused. |
| Replay | An authorization code and its flow state are single-use; a second visit to the same callback URL is refused (tested) and the marker cookie is already used up. |
| Open redirect | The return address is fixed (`<site>/auth/callback`) and checked by Supabase's allow-list; the destination is only a path on this site (`safeRedirectPath`); the authorize URL must be the project's own. |
| Unverified address | A Google identity whose address Google did not verify is signed out immediately and never kept. |
| Account linking | Right after the code exchange the callback judges the user (`googleLinkVerdict`, section 8). A Google identity next to an e-mail identity that is not verified is refused: the new session is revoked (this session only), the cookies are cleared and the visitor sees a fixed notice. |
| Administrator | Unchanged: `ADMIN_USER_ID` plus a confirmed address (`src/lib/adminAccess.ts`). Nothing from Google (address, name, metadata) grants or changes any role. `user_metadata` is read in one place only, for the 18+ acknowledgement record (section 9), never for a role or a verification. |
| 18+ / Terms / Privacy | A Google session is kept only for an account with the acknowledgement on record, or when the box was ticked on the sign-up page for that attempt (then it is recorded). Otherwise the session is ended and the visitor is sent to `/signup` to acknowledge (section 9). Google's age or date of birth is never used. |
| Secrets | Client secret only in Supabase. No token, code or provider text is logged or shown. The flag is public by design. |
| Route protection | No new route. `/auth/callback` was already open by name; everything else stays default-deny. |

## 5. Account linking (decide before enabling in an environment)

Supabase links identities that share an e-mail address automatically: a Google sign-in with the address of an existing password account is added to **that same account** (no duplicate user). It removes *unconfirmed* identities when it links, which protects an address someone pre-registered with a password they do not own, **but that protection relies on e-mail confirmation being on**. Where "Confirm email" is off, a password sign-up is treated as confirmed at once, so the protection does not apply there. Review the environment's "Confirm email" setting and the rollout checklist before enabling Google in that environment. Manual linking (`linkIdentity`) is not used by this feature.

**The application guard in section 8 is the first layer of defence for this case.** It does not stop Supabase from linking (that happens before our code runs); it stops the application from accepting the resulting session.

## 6. Verification by hand (after section 3 is configured)

1. New Google account on `/signup`: the Google button refuses until the 18+ box is ticked; with it ticked, the account is created, `user_metadata.peic_age_ack` is recorded (method `google-signup`) and the visitor lands on the requested page; the user exists once in Authentication, Users.
2. The same account on `/login` signs in (no second user, nothing written again).
2b. A Google account that has never acknowledged, started from `/login`: not signed in; `/signup` shows the acknowledgement notice; after ticking the box and choosing Google again it is signed in (still one user).
3. A password account whose address matches the Google account: understand the result (section 5) with a test address first.
4. Cancel at Google: `/login` shows the cancellation message.
5. Revisit the callback URL: refused, no session.
6. Reload, then navigate: still signed in. Sign out: member pages send you to sign-in.
7. A non-administrator Google account cannot open `/admin/*` (not found).
8. Mobile layout and browser console: no errors, no token in any URL.

## 7. Turning it off

Set `NEXT_PUBLIC_GOOGLE_SIGNIN_ENABLED` to anything other than `true` and redeploy (button gone, action refuses), and/or disable the Google provider in Supabase. Accounts created through Google remain; they can set a password through "Forgot password".

## 8. The account-linking guard

**The problem.** Supabase adds a Google identity to an existing account with the same address BEFORE `/auth/callback` runs, and it does not consider whether that account's own e-mail identity was ever verified. A password account created by someone who never proved they own the mailbox keeps its password after the owner of the mailbox signs in with Google. Google's verification of the address does not prove anything about the earlier password identity, and `user_metadata.email_verified` is set to true by any confirmation, so it is not evidence either.

**The signal.** The identity-level flag `email_verified` on the account's `email` identity. It becomes true only through a sign-up confirmation of an unconfirmed user (staging experiments: a password-reset link and a magic link leave it false; an e-mail-change confirmation leaves it false).

**The rule** (`googleLinkVerdict` in `src/lib/googleAuth.ts`, applied by `src/app/auth/callback/route.ts` immediately after `exchangeCodeForSession` and before any redirect):

| User returned by the exchange | Verdict | Result |
|---|---|---|
| Google identity only, `email_verified === true` | allowed | session kept |
| Google identity + `email` identity with `email_verified === true` | allowed | session kept |
| Google identity + `email` identity whose flag is false, missing, null or not the boolean true | needs-verification | allowed only if the database holds a valid mailbox verification for this user and current address (below); otherwise refused, notice `google-needs-verification` |
| Google identity whose own flag is not true; no identity list; a Google visit without a Google identity; a malformed entry | unverifiable | refused, notice `google-failed` |
| No Google identity and the visit did not start at the Google button (e-mail link, password reset) | not-google | not judged |

Who is judged: every visit that started at the Google button (the single-use `peic_oauth` cookie), and any other return where the account carries a Google identity (by `identities` or `app_metadata.providers`), **except** the password-reset link (`next=/reset-password`). The reset link proves control of the mailbox to the person who receives it, lands only on the page that sets a new password, and must keep working for a member the guard has locked out of Google. A visit from the Google button is judged even if it carries `next=/reset-password`.

**When a user is refused:** `signOut({ scope: "local" })` revokes only the session the exchange just created (other devices stay signed in; nothing is written to the account and the password identity is untouched); the `sb-*` cookies are also deleted by name, so the browser holds no session even if the revocation call fails; `peic_after_auth` and `peic_oauth` are cleared; the visitor is redirected to `/login?error=google-needs-verification` (or `google-failed`). The page shows a fixed message in English, Roman Urdu and Urdu with no address, provider or identity detail. Password login is unchanged and still available.

**What the guard does not do.** It does not prevent the linking itself: for a short moment a session exists on the Supabase side and is revoked immediately; the browser never receives a usable cookie and no protected page or API response is produced in between. It does not change who can use the password that already exists on the account. It does not verify anyone's e-mail address: see below.

**Never used as evidence:** `user_metadata` (anything), Google's profile data, the administrator settings. `src/lib/adminAccess.ts` is unchanged (user id + confirmed address); static tests keep provider and identity logic out of it.

### Verifying existing members: one password reset (migration 0061)

A member whose e-mail identity is not verified is refused by the guard until they prove control of the mailbox. The supported, opt-in way is **one password reset through PEIC's own "Forgot password?" page**. Nobody is changed in bulk; a member who never does it keeps password login exactly as before.

**Why a reset proves it.** The reset link reaches only the mailbox. PEIC's reset uses Supabase's PKCE flow, and Supabase records such a session with the authentication method `recovery` (a password login records `password`, Google `oauth`, a magic link or an admin-generated link `otp`). Changing the password in that session replaces any password someone else set, and Supabase ends every other session of the account.

**How it is recorded** (`supabase/migrations/0061_member_mailbox_verification.sql`, `src/lib/mailboxVerification.ts`, `updatePassword` in `src/app/auth/actions.ts`):

1. Before the password change the server calls `peic_begin_mailbox_verification`. The database checks the session's signed JWT and the auth tables:
   * the session is a `recovery` session (both the database record and the JWT `amr`) at most 15 minutes old, refreshed or not;
   * the JWT address equals the account address;
   * there is no pending e-mail change, no phone, no MFA factor, and no identity other than `email` / `google` with the same address.

   It then stores a fingerprint of the current password hash for this session.
2. Supabase changes the password.
3. The server calls `peic_confirm_mailbox_verification`. It repeats every check and requires the step-1 row for this session. It also requires the password hash to differ from the fingerprint, which proves in the database that the password really changed, and requires that no other session survives. Then it records (user, current address) in `peic_private.member_mailbox_verifications`.
4. The existing global sign-out. The login page says the address is now confirmed: `reset=1&mailbox=1`, worded for Google only where Google is switched on.

**The guard.** For the `needs-verification` verdict only (Google itself verified), the callback asks `peic_mailbox_verified` with the new session. It allows the sign-in only on a clean `true`. The answer is `true` only when a non-revoked record exists for the account's **current** address and no e-mail change is pending, so changing the address invalidates the record.

**Trust boundaries:**
* All three functions refuse a missing, empty or wrong internal secret: the existing `notification_worker` entry, held by the server as `NOTIFICATION_WORKER_SECRET` and never sent to the browser.
* They take no other argument. User, session, method, times and address come from the JWT PostgREST verified and from the auth tables.
* `peic_private` is not exposed through the Data API. Its tables and helper are not granted to any API role.
* The three entry points are executable by `authenticated` only.
* Any failure (network, missing function, missing secret, unexpected answer) counts as "not verified": the reset still succeeds and the guard still refuses.
* `user_metadata` / `app_metadata` are never read. Nothing about roles or administrator access changes.

**Owner actions:**
* Revoke one member: `update peic_private.member_mailbox_verifications set revoked_at = now() where user_id = '<uuid>';`
* Rollback: see the header of 0061. The guard then refuses exactly as before.

**Prerequisites for members to use it:** working reset e-mail (custom SMTP) in that environment, and Google sign-in switched on there.

#### Why a reset alone does not change Supabase's own flag

Staging experiments found **no e-mail-link route** that sets the identity-level flag for a member that is already "confirmed":

| Attempt | Outcome |
|---|---|
| Password-reset link, magic link | identity flag stays false |
| E-mail-change confirmation | identity flag stays false |
| Admin API `email_confirm: false` | accepted (200) but does not un-confirm the user |
| Sign-up link / resend for a confirmed user | refused (`email_exists`) or a no-op |
| Sign-up confirmation of an **unconfirmed** user | flag becomes true |

So Supabase's own flag can only be set by a genuine sign-up confirmation (the PEIC record above is the alternative), which requires the member's confirmation status to be reset first (`auth.users.email_confirmed_at = NULL`: an owner-approved database operation per member or in bulk) and a working mail sender (custom SMTP: the built-in mailer cannot deliver to ordinary addresses). While reset, the member cannot sign in with a password (e-mail not confirmed) and cannot be an administrator (the administrator check requires a confirmed address) until they click the new link. Resetting is therefore a deliberate, staged operation (one member first, with a way to re-confirm manually), not part of this change.

### Tests

`src/lib/googleAuth.test.ts` (verdict matrix, malformed input, metadata is never evidence), `src/app/auth/authFlow.test.ts` (callback: refusal, local scope, cookie clearing, fail-safe, forged and replayed callbacks, reset link, password login), `src/app/auth/callbackGuardStatic.test.ts` (ordering, scope, no metadata), `src/components/auth/LoginNotice.test.ts` (the notices, three languages), the mailbox-verification sections of `authFlow.test.ts` / `callbackGuardStatic.test.ts` (order begin → change → confirm → sign-out, fail-closed answers, the secret only on the server), `src/lib/migrationGrants.test.ts` (0061 privileges and mutants), and the browser checks `e2e/guest-auth/browserFlows.mjs` section 7d against the loopback mock.

## 9. The 18+ / Terms / Privacy acknowledgement (12 Dec 2026)

The sign-up form's acknowledgement (owner decision, 8 Dec 2026: "I confirm that I am 18 years of age or older and agree to the Terms of Service and Privacy Policy")
applies to Google exactly as to the e-mail form. Because Supabase creates the account during the Google round trip, it is enforced and RECORDED rather than only checked:

| Where | What happens |
|---|---|
| `/signup` | ONE checkbox, above both options. It belongs to the e-mail form (`form` attribute; required by the browser, works without JavaScript) and its state is sent with the Google button. |
| `signInWithGoogle` (`intent=signup`) | Re-checks the box on the server; without it: fixed error `google-age-ack`, Supabase is not even asked. With it: single-use httpOnly cookie `peic_age_ack` (10 min) marks THIS attempt. The login page's button never sets it and removes a stale one. |
| `/auth/callback` | After the account-linking guard (section 8) allows the user: if `user_metadata.peic_age_ack` is on record, nothing more; else, if this attempt carried the box (cookie + the Google marker), the record `{version: "2026-12-08", acknowledged_at, method: "google-signup"}` is written with the member's own session (failure = refused); else the session is ended (local scope, cookies cleared) and the visitor goes to `/signup?error=google-age-ack-required`. |
| `signUp` (password) | Records the same object (`method: "password-signup"`) when the account is created, so a later Google sign-in does not ask again. |

Consequences:

- A new Google user who starts from `/login` is not signed in; Supabase has already created the account (no e-mail is sent and no PEIC row is created), and the
  next attempt from `/signup` with the box ticked signs in to that same account (no duplicate).
- Members created before this change (no record) are asked once, on their first Google sign-in. Password sign-in is unchanged and asks nothing.
- `user_metadata` is writable by the account holder, so the record is evidence of the holder's own declaration (which is what an acknowledgement is), not a
  security boundary. A Google-only account cannot write it before acknowledging, because it is never left with a session until then.
- The password-reset link is not affected (recovery keeps working).

Tests: `src/app/auth/authFlow.test.ts` (sections "18+ acknowledgement"), `src/lib/signupAcknowledgement.test.ts` (markup), `src/lib/googleAuth.test.ts`
(`user_metadata` read in one place, for this key only).
