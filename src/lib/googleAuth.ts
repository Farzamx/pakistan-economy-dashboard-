// Google sign-in: the small, pure rules around Supabase's own OAuth (PKCE) flow. Nothing here talks to the network or reads a secret.
//
// The flow itself is Supabase's: signInWithOAuth() (src/app/auth/actions.ts) stores the PKCE code verifier in a cookie and returns the Supabase authorize URL;
// Google signs the visitor in and sends them to Supabase; Supabase sends them to <site>/auth/callback?code=...; the callback exchanges the code (which only works
// in the browser that holds the verifier) and sets the session cookie. No password, token or client secret is handled by PEIC code. The Google client secret lives
// only in the Supabase dashboard.

/**
 * The button is shown, and the action accepts requests, only when this build-time flag is "true". It stays off until the Google provider is configured in Supabase
 * for that environment, so the code can ship before the provider is ready without showing a button that cannot work. NEXT_PUBLIC_*: it is a visibility switch,
 * not a secret (it carries no credential).
 */
export function googleSignInEnabled(): boolean {
  return process.env.NEXT_PUBLIC_GOOGLE_SIGNIN_ENABLED === "true";
}

/** Codes the sign-in action returns and the button turns into a translated message. Fixed values, never provider text. */
export const GOOGLE_ERROR_UNAVAILABLE = "google-unavailable";
export const GOOGLE_ERROR_FAILED = "google-failed";
/** The sign-up page's Google button was pressed without ticking the 18+ / Terms / Privacy box (src/lib/signupAcknowledgement.ts). */
export const GOOGLE_ERROR_AGE_ACK = "google-age-ack";

/** Sign-up-page notice: a Google sign-in reached an account with no acknowledgement on record; the session was not kept. Fixed value, never echoed text. */
export const GOOGLE_AGE_ACK_REQUIRED = "google-age-ack-required";

/** httpOnly marker, set when the Google button is pressed and used up by the callback: it says "this return belongs to a Google attempt started in this browser". */
export const GOOGLE_FLOW_COOKIE = "peic_oauth";

/** What the login page says when the visitor comes back from Google without a session: they chose to stop, or something failed. */
export type GoogleReturnProblem = "google-cancelled" | "google-failed";

/** The exact values the login page accepts in `?error=` for this feature (the page never echoes any other text). */
export const GOOGLE_NOTICE_VALUES: readonly GoogleReturnProblem[] = ["google-cancelled", "google-failed"];

/**
 * Classifies the query string of a return from Supabase that carries an error. Supabase (and Google through it) report a refusal as `error=access_denied`
 * (the visitor pressed Cancel or declined consent); every other error is a failure. The description text is never shown or logged: it can contain provider internals.
 * Returns null when the URL carries no error.
 */
export function googleReturnProblem(params: URLSearchParams): GoogleReturnProblem | null {
  const error = params.get("error");
  const code = params.get("error_code");
  if (!error && !code) return null;
  return error === "access_denied" || code === "access_denied" ? "google-cancelled" : "google-failed";
}

/**
 * Defence in depth for the redirect that leaves our site: the URL Supabase returns must be an https URL on OUR Supabase project's own host, on the OAuth
 * authorize path. Anything else (a library change, a misconfiguration, tampering) is refused instead of followed. Plain http is accepted only for a local
 * Supabase (localhost / 127.0.0.1) during development.
 */
export function isTrustedAuthorizeUrl(candidate: unknown, supabaseUrl: string | undefined): boolean {
  if (typeof candidate !== "string" || !supabaseUrl) return false;
  let target: URL;
  let project: URL;
  try {
    target = new URL(candidate);
    project = new URL(supabaseUrl);
  } catch {
    return false;
  }
  const local = project.hostname === "localhost" || project.hostname === "127.0.0.1";
  if (target.protocol !== "https:" && !(local && target.protocol === "http:")) return false;
  if (target.username || target.password) return false;
  return target.host === project.host && target.pathname === "/auth/v1/authorize";
}

/** The parts of a Supabase user the identity check reads. */
export interface IdentityCandidate {
  identities?: Array<{ provider?: string | null; identity_data?: Record<string, unknown> | null }> | null;
  app_metadata?: { provider?: string | null; providers?: unknown } | null;
}

/**
 * A session that came from Google is kept only if Google vouched for the e-mail address (`email_verified: true` on the Google identity). Google always does
 * for a normal account; the check makes that a rule of ours instead of an assumption, so a provider response without a verified address can never become a PEIC
 * session. A user with no Google identity (the e-mail link and password reset use the same callback) is not judged here.
 */
export function googleIdentityAcceptable(user: IdentityCandidate | null | undefined): boolean {
  const google = user?.identities?.find((i) => i.provider === "google");
  if (!google) return user?.app_metadata?.provider !== "google";
  return google.identity_data?.email_verified === true;
}

/** Login-page notice for the account-linking guard (fixed value; the page never echoes anything else). */
export const GOOGLE_NEEDS_VERIFICATION = "google-needs-verification";

/** Every `?error=` value this feature can put on /login. */
export const GOOGLE_LOGIN_NOTICES = ["google-cancelled", "google-failed", GOOGLE_NEEDS_VERIFICATION] as const;

/**
 * True when there is ANY sign of a Google identity on the user: a Google entry in `identities`, or Google named as the provider in `app_metadata`. Used to decide
 * whether a session that did not start from our Google button (the cookie marker) must still be judged. Missing information counts as "no sign" here; the
 * judgement itself (googleLinkVerdict) is what fails safe.
 */
export function hasGoogleSign(user: IdentityCandidate | null | undefined): boolean {
  if (!user) return false;
  if (Array.isArray(user.identities) && user.identities.some((i) => i?.provider === "google")) return true;
  const meta = user.app_metadata;
  if (meta?.provider === "google") return true;
  return Array.isArray(meta?.providers) && meta.providers.includes("google");
}

/**
 * What the account-linking guard decides about a user who has just come back from the code exchange.
 *
 *  - "not-google":         no Google identity and none expected. Not this guard's business (e-mail link, password reset).
 *  - "allowed":            safe to keep the session. Either the Google identity is the only one (Google vouched for the address), or the e-mail identity that was
 *                          there first has itself been verified (identity-level `email_verified === true`, which only a sign-up confirmation sets).
 *  - "needs-verification": a Google identity AND an e-mail (password) identity whose `email_verified` is not explicitly true. Supabase links by address BEFORE our
 *                          callback runs and does not look at that flag, so the pre-existing password identity (possibly created by someone who never proved
 *                          the mailbox) would keep working next to the Google one. The session must not be kept.
 *  - "unverifiable":       the information needed to decide is missing or malformed (no identity list, Google flow without a Google identity, Google identity
 *                          without a verified address, an entry without a provider). Treated as unsafe; shown as the generic failure notice.
 *
 * Only identity-level data is used. `user_metadata` (written by the member or the provider, and set to `email_verified: true` by any confirmation) is never read, and
 * Google's own verification of the address is not taken as proof about the e-mail identity.
 *
 * `expectGoogle` is true when the visit began at our Google button (the single-use marker cookie): then a missing Google identity is itself a failure.
 */
export type GoogleLinkVerdict = "not-google" | "allowed" | "needs-verification" | "unverifiable";

export function googleLinkVerdict(user: IdentityCandidate | null | undefined, expectGoogle: boolean): GoogleLinkVerdict {
  const identities = user?.identities;
  if (!Array.isArray(identities)) return expectGoogle || hasGoogleSign(user) ? "unverifiable" : "not-google";
  if (identities.some((i) => !i || typeof i.provider !== "string" || !i.provider)) return "unverifiable";

  const google = identities.filter((i) => i.provider === "google");
  if (google.length === 0) return expectGoogle || hasGoogleSign(user) ? "unverifiable" : "not-google";
  if (google.some((g) => g.identity_data?.email_verified !== true)) return "unverifiable";

  const email = identities.filter((i) => i.provider === "email");
  if (email.some((e) => e.identity_data?.email_verified !== true)) return "needs-verification";
  return "allowed";
}

/** What a look at the authorize URL found: Supabase will hand the visitor to Google, the Google provider is not switched on, or something else is wrong. */
export type AuthorizeProbe = "ready" | "unavailable" | "failed";

/**
 * Asks Supabase's authorize endpoint (already checked by isTrustedAuthorizeUrl) whether it will start the Google flow, WITHOUT following it. A configured provider
 * answers with a redirect to Google (3xx); a provider that is not enabled answers 400 `validation_failed`. Without this look, a visitor would be sent to a bare
 * JSON error page whenever the button is on but the provider is not (for example the switch was turned on before the Supabase setting). Nothing from the response is
 * returned beyond the three outcomes: no body text, no Location, no header. A timeout or network error is "failed".
 */
export async function probeAuthorizeUrl(url: string, fetchImpl: typeof fetch = fetch): Promise<AuthorizeProbe> {
  try {
    const r = await fetchImpl(url, { method: "GET", redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(5000) });
    if (r.status >= 300 && r.status < 400) return "ready";
    if (r.status === 400) {
      const text = (await r.text()).slice(0, 400);
      return /validation_failed|not enabled|unsupported provider/i.test(text) ? "unavailable" : "failed";
    }
    return "failed";
  } catch {
    return "failed";
  }
}
