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
  app_metadata?: { provider?: string | null } | null;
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
