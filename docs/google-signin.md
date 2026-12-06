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
| Administrator | Unchanged: `ADMIN_USER_ID` plus a confirmed address (`src/lib/adminAccess.ts`). Nothing from Google (address, name, metadata) grants or changes any role; the app reads no `user_metadata`. |
| Secrets | Client secret only in Supabase. No token, code or provider text is logged or shown. The flag is public by design. |
| Route protection | No new route. `/auth/callback` was already open by name; everything else stays default-deny. |

## 5. Account linking (decide before enabling in an environment)

Supabase links identities that share an e-mail address automatically: a Google sign-in with the address of an existing password account is added to **that same account** (no duplicate user). It removes *unconfirmed* identities when it links, which protects an address someone pre-registered with a password they do not own, **but that protection relies on e-mail confirmation being on**. Where "Confirm email" is off, a password sign-up is treated as confirmed at once, so the protection does not apply there. Review the environment's "Confirm email" setting and the rollout checklist before enabling Google in that environment. Manual linking (`linkIdentity`) is not used by this feature.

## 6. Verification by hand (after section 3 is configured)

1. New Google account on `/signup` creates an account and lands on the requested page; the user exists once in Authentication, Users.
2. The same account on `/login` signs in (no second user).
3. A password account whose address matches the Google account: understand the result (section 5) with a test address first.
4. Cancel at Google: `/login` shows the cancellation message.
5. Revisit the callback URL: refused, no session.
6. Reload, then navigate: still signed in. Sign out: member pages send you to sign-in.
7. A non-administrator Google account cannot open `/admin/*` (not found).
8. Mobile layout and browser console: no errors, no token in any URL.

## 7. Turning it off

Set `NEXT_PUBLIC_GOOGLE_SIGNIN_ENABLED` to anything other than `true` and redeploy (button gone, action refuses), and/or disable the Google provider in Supabase. Accounts created through Google remain; they can set a password through "Forgot password".
