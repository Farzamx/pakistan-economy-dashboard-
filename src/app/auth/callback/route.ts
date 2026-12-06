// Handles the link Supabase emails for signup confirmation and password
// reset (both use the same PKCE "code" exchange flow), and the return from
// "Continue with Google" (the same exchange). `next` lets the
// reset-password flow land on /reset-password instead of the homepage —
// signup confirmation has no `next` param and falls back to "/".
//
// Google: the visitor arrives here from Supabase after Google, with either a one-time `code` (exchanged below; the PKCE verifier cookie set when they pressed the
// button makes it work only in that browser, and only once) or an `error` (they cancelled or declined). The Google messages are shown only for a visit that
// really started from the Google button (the short-lived peic_oauth cookie), so an ordinary expired e-mail link keeps its own message.

import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { AFTER_AUTH_COOKIE, safeRedirectPath } from "@/lib/accessPolicy";
import { GOOGLE_FLOW_COOKIE, googleIdentityAcceptable, googleReturnProblem } from "@/lib/googleAuth";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  // `next` comes from the URL, so it is only followed when it is a path on this site. Without one (sign-up confirmation) the page the member was trying
  // to open, remembered at sign-up, is used; otherwise the Overview.
  const jar = await cookies();
  const viaGoogle = jar.get(GOOGLE_FLOW_COOKIE)?.value === "google";
  // The flow marker is single-use: whatever happens next, a later visit to this URL is not treated as the same Google attempt.
  jar.delete(GOOGLE_FLOW_COOKIE);

  // The visitor stopped at Google, or Google/Supabase refused: no code is exchanged. Only a fixed value goes to the login page, never the provider's text.
  const problem = viaGoogle ? googleReturnProblem(searchParams) : null;
  if (problem) return NextResponse.redirect(`${origin}/login?error=${problem}`);

  // The password-reset e-mail lands on /reset-password (a sign-in page, which safeRedirectPath refuses as a destination), so that one value is accepted as is.
  const requested = searchParams.get("next");
  const next = requested === "/reset-password" ? requested : safeRedirectPath(requested ?? jar.get(AFTER_AUTH_COOKIE)?.value);

  if (code) {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      // A Google session is kept only when Google vouched for the address. Otherwise it is ended at once and nothing is remembered.
      if (!googleIdentityAcceptable(data?.user)) {
        await supabase.auth.signOut();
        return NextResponse.redirect(`${origin}/login?error=google-failed`);
      }
      jar.delete(AFTER_AUTH_COOKIE);
      return NextResponse.redirect(`${origin}${next}`);
    }
    if (viaGoogle) return NextResponse.redirect(`${origin}/login?error=google-failed`);
  }

  return NextResponse.redirect(`${origin}/login?error=auth-callback-failed`);
}
