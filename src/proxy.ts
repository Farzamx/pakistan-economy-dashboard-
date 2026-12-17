// Next.js 16 renamed the `middleware.ts` file convention to `proxy.ts` (the exported function is `proxy`, not `middleware`), verified against this
// project's installed Next.js docs (node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/proxy.md).
//
// ACCESS POLICY (G.20). This file applies src/lib/accessPolicy.ts to EVERY request, before any page renders and before any cache is read:
//   - "/home" is permanently redirected (308) to "/" (G.44), without touching Supabase;
//   - open routes (the landing page "/", the Overview, the information and legal pages, the sign-in pages, machine routes with their own secrets) pass through; pages also get their session
//     cookie refreshed;
//   - everything else needs a signed-in user (src/lib/supabase/proxy.ts checks the session with Supabase): a guest is sent to /login?next=<page>
//     (pages) or receives 401 (API routes, feeds and files), so a protected page's content and data never reach a signed-out browser, whether it asked for
//     the HTML, the client-navigation payload or a data endpoint;
//   - a malformed path, a removed page, or a path that matches no route (src/lib/routeInventory.ts) is answered 404 here, with a small static page.
//
// The matcher runs the proxy on every request except Next's own static files, image optimisation and the exact public files listed in the matcher (G.25). API routes are NOT
// excluded (they used to be at 04acfd4): data endpoints must be gated too, and the machine routes are allowed by name in accessPolicy.ts.
import { NextResponse, type NextRequest } from "next/server";
import { decideAccess } from "@/lib/accessPolicy";
import { updateSession } from "@/lib/supabase/proxy";
import { NOT_FOUND_HTML } from "@/lib/notFoundPage";

export async function proxy(request: NextRequest) {
  const decision = decideAccess(request.nextUrl.pathname);

  if (decision.action === "not-found") {
    // A real 404 with a small static page (src/lib/notFoundPage.ts): unknown paths, removed pages and malformed paths. Never a sign-in redirect.
    return new NextResponse(NOT_FOUND_HTML, {
      status: 404,
      headers: { "cache-control": "no-store", "content-type": "text/html; charset=utf-8", "x-robots-tag": "noindex" },
    });
  }

  if (decision.action === "redirect") {
    // "/home" -> "/" (G.44, permanent: 308). Decided from the path alone: no Supabase call, no page render, the query string is not forwarded (see ROOT_REDIRECT_PATHS).
    return NextResponse.redirect(new URL(decision.to, request.url), { status: decision.status, headers: { "cache-control": "no-store" } });
  }

  if (decision.action === "allow") {
    return updateSession(request, decision.session === "refresh" ? { mode: "refresh" } : { mode: "skip" });
  }

  return updateSession(request, { mode: "require", surface: decision.surface });
}

export const config = {
  matcher: [
    /*
     * Run on every request EXCEPT these exact public files (G.25; fail-closed):
     *   - Next's own static files and image optimisation (_next/static, _next/image),
     *   - the favicon and the file-convention icons (favicon.ico, icon.svg, icon.png, apple-icon.png),
     *   - the share image and the two OAuth-consent logos (og/peic-share.png, brand/google-oauth/*): public by design, nothing of the product.
     * Before G.25 the exclusion was ANY path ending in .svg/.png/.jpg/.jpeg/.gif/.webp/.ico. That let a guest skip the proxy by appending an image extension to
     * a dynamic route ("/budget/psdp.png"): no content leaked (the page answered its not-found shell) but it was served without the policy's 404/401, with
     * `s-maxage=31536000`. Now such a path goes through decideAccess() like everything else. A NEW public image is therefore protected until it is added here
     * (and to PUBLIC_STATIC_FILES in src/lib/accessPolicy.ts; proxyMatcherCoverage.test.ts keeps the two lists equal).
     * API routes are deliberately included (see the header comment).
     */
    "/((?!_next/static|_next/image|favicon\\.ico$|icon\\.svg$|icon\\.png$|apple-icon\\.png$|og/peic-share\\.png$|brand/google-oauth/peic-google-oauth-logo-120\\.png$|brand/google-oauth/peic-google-oauth-logo\\.svg$).*)",
  ],
};
