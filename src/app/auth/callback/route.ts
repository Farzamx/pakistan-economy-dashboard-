// Handles the link Supabase emails for signup confirmation and password
// reset (both use the same PKCE "code" exchange flow), and the return from
// "Continue with Google" (the same exchange). `next` lets the
// reset-password flow land on /reset-password instead of the homepage —
// signup confirmation has no `next` param and falls back to "/".
//
// Google: the visitor arrives here from Supabase after Google, with either a one-time `code` (exchanged below; the PKCE verifier cookie set when they pressed the
// button makes it work only in that browser, and only once) or an `error` (they cancelled or declined). The Google messages are shown only for a visit that
// really started from the Google button (the short-lived peic_oauth cookie), so an ordinary expired e-mail link keeps its own message.
//
// Account-linking guard (docs/google-signin.md): Supabase links a Google identity to an existing account with the same address BEFORE this route runs, and it does
// not check whether that account's own e-mail identity was ever verified. So right after the exchange the user is judged (googleLinkVerdict). A session is kept
// only for an allowed user; otherwise it is revoked (this session only: other devices stay signed in), the session cookies and the one-use cookies are cleared,
// and the visitor goes to a fixed login notice. Nothing that follows the exchange (the destination, the Overview, any API) is reached for a refused user.

import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { AFTER_AUTH_COOKIE, safeRedirectPath } from "@/lib/accessPolicy";
import { GOOGLE_AGE_ACK_REQUIRED, GOOGLE_FLOW_COOKIE, GOOGLE_NEEDS_VERIFICATION, GOOGLE_ERROR_FAILED, googleLinkVerdict, googleReturnProblem, hasGoogleSign } from "@/lib/googleAuth";
import { hasMailboxVerification } from "@/lib/mailboxVerification";
import { AGE_ACK_COOKIE, AGE_ACK_METADATA_KEY, ageAckRecord, hasRecordedAgeAck } from "@/lib/signupAcknowledgement";
import { createClient } from "@/lib/supabase/server";

const RESET_PATH = "/reset-password";

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  // `next` comes from the URL, so it is only followed when it is a path on this site. Without one (sign-up confirmation) the page the member was trying
  // to open, remembered at sign-up, is used; otherwise the Overview.
  const jar = await cookies();
  const viaGoogle = jar.get(GOOGLE_FLOW_COOKIE)?.value === "google";
  // The flow marker is single-use: whatever happens next, a later visit to this URL is not treated as the same Google attempt. So is the sign-up page's
  // acknowledgement for this attempt.
  jar.delete(GOOGLE_FLOW_COOKIE);
  const ackedNow = jar.get(AGE_ACK_COOKIE)?.value === "1";
  jar.delete(AGE_ACK_COOKIE);

  // The visitor stopped at Google, or Google/Supabase refused: no code is exchanged. Only a fixed value goes to the login page, never the provider's text.
  const problem = viaGoogle ? googleReturnProblem(searchParams) : null;
  if (problem) return NextResponse.redirect(`${origin}/login?error=${problem}`);

  // The password-reset e-mail lands on /reset-password (a sign-in page, which safeRedirectPath refuses as a destination), so that one value is accepted as is.
  const requested = searchParams.get("next");
  const next = requested === RESET_PATH ? requested : safeRedirectPath(requested ?? jar.get(AFTER_AUTH_COOKIE)?.value);

  if (code) {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      // The guard. A visit that started at the Google button is always judged. Any other return (e-mail link) is judged too when the account carries a Google
      // identity, except the password-reset link: that one proves the mailbox to its owner, lands on the page that sets a new password, and must keep working
      // for a member who is locked out of Google by this very guard.
      const judged = viaGoogle || (requested !== RESET_PATH && hasGoogleSign(data?.user));
      if (judged) {
        const verdict = googleLinkVerdict(data?.user, viaGoogle);
        // "needs-verification" means: Google itself is verified, only the account's own e-mail identity is not. It is allowed when the member proved the
        // mailbox through PEIC's reset flow (src/lib/mailboxVerification.ts). That proof is asked of the database with this session; nothing the browser
        // sends (cookies, query, metadata) can supply it, and any failure counts as "not verified".
        if (verdict === "needs-verification" && !(await hasMailboxVerification(supabase))) return refuse(supabase, jar, origin, GOOGLE_NEEDS_VERIFICATION);
        if (verdict !== "allowed" && verdict !== "needs-verification") return refuse(supabase, jar, origin, GOOGLE_ERROR_FAILED);

        // The 18+ / Terms / Privacy acknowledgement (src/lib/signupAcknowledgement.ts). Google creates the account during the round trip, so it is enforced
        // here: the session is kept only for an account with the acknowledgement on record, or when the box was ticked on the sign-up page for this very attempt
        // (the single-use cookie, valid only with the Google marker), in which case it is recorded now. Otherwise the session is ended and the visitor is sent
        // to the sign-up page to acknowledge first. A failure to record counts as "not acknowledged".
        if (!hasRecordedAgeAck(data?.user)) {
          if (!(viaGoogle && ackedNow)) return refuse(supabase, jar, origin, GOOGLE_AGE_ACK_REQUIRED, "/signup");
          const { error: recordError } = await supabase.auth.updateUser({ data: { [AGE_ACK_METADATA_KEY]: ageAckRecord("google-signup") } });
          if (recordError) return refuse(supabase, jar, origin, GOOGLE_ERROR_FAILED);
        }
      }
      jar.delete(AFTER_AUTH_COOKIE);
      return NextResponse.redirect(`${origin}${next}`);
    }
    if (viaGoogle) return NextResponse.redirect(`${origin}/login?error=${GOOGLE_ERROR_FAILED}`);
  }

  return NextResponse.redirect(`${origin}/login?error=auth-callback-failed`);
}

type ServerClient = Awaited<ReturnType<typeof createClient>>;
type Jar = Awaited<ReturnType<typeof cookies>>;

/**
 * Ends the session the exchange just created, without leaving anything of it behind, and sends the visitor to a fixed login notice.
 *  - Local scope: revokes only THIS session. A global sign-out would also end the member's sessions on every other device, which a refused Google attempt
 *    (possibly made by someone else) must not be able to do. The password identity is untouched.
 *  - The server's sign-out already clears the session cookies; they are deleted here again by name as a fail-safe, so that even if the revocation call fails
 *    this browser holds no session. (A session that could not be revoked has no cookie to be used from here.)
 *  - The remembered destination and the Google marker are cleared, so nothing from the refused attempt is carried into the next one.
 */
async function refuse(supabase: ServerClient, jar: Jar, origin: string, notice: string, page: "/login" | "/signup" = "/login") {
  try {
    await supabase.auth.signOut({ scope: "local" });
  } catch {
    // The cookie removal below still applies; the notice is shown either way.
  }
  for (const c of jar.getAll()) if (c.name.startsWith("sb-")) jar.delete(c.name);
  jar.delete(AFTER_AUTH_COOKIE);
  jar.delete(GOOGLE_FLOW_COOKIE);
  jar.delete(AGE_ACK_COOKIE);
  return NextResponse.redirect(`${origin}${page}?error=${notice}`);
}
