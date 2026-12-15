# Access policy: complete navigation for everyone, a sign-in for everything except the Overview

Decided by the owner (G.20), replacing the G.14 "Overview-only" policy, and tightened by **G.24 (13 Dec 2026, authenticated access enforcement)** and **G.25 (14 Dec 2026: the Overview is the only public content page; `/` and `/home` redirect to it)**: the 37 indicator/market pages, `/site-map` and the 3 trust pages that SEO Stage 2 had kept open (`PUBLIC_CONTENT_PATHS`) are members-only again; only the legal pages remain open besides the Overview and the landing page.

* **Everyone sees the complete PEIC navigation**, signed in or not: every menu, submenu, dashboard, indicator, workshop (Bond Yields, Budget Tracker, ...), Decision Lab, Datasets, Macro Intelligence and Comparisons link. Nothing is hidden because a visitor is signed out.
* **Open to guests:** the **Overview** (`/overview`), the **sign-in pages** (`/login`, `/signup`, `/forgot-password`, `/reset-password`) and the two **legal pages** (`/privacy`, `/terms`; required by the OAuth consent screen and linked from every footer). **Nothing else.** `/` and its alias `/home` (the old marketing landing page) are **not pages any more**: they answer `307 → /overview` for everyone, before anything renders and without asking Supabase; the query string is deliberately not forwarded. The landing-page components stay in the repository, unused, so the decision can be reversed.
* **Everything else needs a signed-in account.** A guest who asks for a protected page, by clicking or by typing the address, gets the sign-in experience and, after signing in, lands on the page they asked for.
* **Being signed in is the only entitlement the product has.** There is no paid tier, plan, subscription or role in the code or the database (the two admin pages additionally require a confirmed e-mail and the server-side `ADMIN_USER_ID`, see [authentication.md](authentication.md)). Registering unlocks the members' pages; it does not grant anything beyond what "signed in" meant at commit `04acfd4`.

Nothing was deleted. Every page, component, chart, dataset, test and document is still in the repository.

## 1. How it is enforced (one place)

`src/lib/accessPolicy.ts` is the single source of truth. `src/proxy.ts` (Next.js 16's proxy) applies it to **every** request, before any page renders and before any cache is read, then `src/lib/supabase/proxy.ts` (the original `04acfd4` session code) asks Supabase who the visitor is, **only** for requests that need it.

**Default: login required.** A request is open only if an explicit rule says so; a page or API route added later needs a session until someone opens it on purpose. `accessPolicy.test.ts` enumerates every route under `src/app` and fails on an unclassified one.

| Request | No session (guest) | Valid session (member) |
|---|---|---|
| `/overview`, `/privacy`, `/terms` | opens | opens (session cookie refreshed) |
| `/`, `/home` | `307` to `/overview` (`no-store`, query dropped) | same |
| `/login`, `/signup`, `/forgot-password`, `/reset-password` | opens | opens (a signed-in visitor is sent on by the page itself) |
| Any other **page** (every indicator, market, rate, price, workshop, tool, `/about`, `/methodology`, `/contact`, `/site-map`, `/settings`, `/admin`, ...) | `307` to `/login?next=<page and query>`; `no-store`; the body is only the redirect target, **no page content** | opens; the response carries `Cache-Control: private, no-store, max-age=0` |
| **Data and file routes** that are not machine routes (`/api/datasets/*`, `/api/comparisons/*`, `/api/subscribers/subscribe`, `/economic-calendar/feed.ics`, `*/ics`, the research datasets under `/research-datasets/`, anything with a non-image file extension) | `401` JSON `{"error":"login_required"}`; `no-store` | passes to the route; `private, no-store, max-age=0` |
| Server-to-server routes (`/api/cron/*`, `/api/admin/*`, `/api/webhooks/*`, `/api/revalidate-fx`) | pass through: each checks **its own secret** (`Bearer CRON_SECRET`, the webhook signature) and answers 401 without it. Vercel crons and GitHub workflows call them, so they must stay reachable | same |
| The Overview's assistant (`/api/assistant`, `/api/assistant/translate`) | pass through: **guarded** (section 6): same-origin only, size caps, rate limits, a kill switch | same |
| Links in e-mails already sent (`/api/subscribers/verify`, `/api/subscribers/unsubscribe`) | pass through: opened by people who may have no account; each needs its own one-time token and answers 400 without it | same |
| `/auth/callback` (the link Supabase e-mails for sign-up confirmation and password reset) | passes through (it creates the session) | same |
| Next.js internals and metadata (`/_next/*`, `/robots.txt`, `/sitemap.xml`, `/favicon.ico`, the icons) | open | open |
| Malformed or hostile paths (bad encoding, NUL, backslash) | `404` | `404` |

How the session check works: `auth.getUser()` asks the Supabase Auth server to validate the token, so a forged, expired or revoked cookie is a guest, and **if Supabase cannot be reached the gate fails closed** (a protected page stays closed). A request that carries no `sb-…-auth-token` cookie cannot have a session, so it is refused **without calling Supabase**: anonymous traffic cannot be used to hammer the auth server.

Why this keeps protected data out of the response: the proxy runs on the page URL itself, so the HTML, the client-navigation (RSC) payload and a data request are all refused before any of them is produced, and the redirect response contains nothing but its own target. Framework headers (`rsc`, `next-router-prefetch`, `x-nextjs-data`, `x-middleware-subrequest`, ...) and credentials (`Authorization`, API keys, the cron secret) grant a guest nothing; `accessPolicy.test.ts` covers each. The page components are statically generated/ISR (as before), so the check is in the proxy, not in a per-page `cookies()` call that would make every page dynamic.

**Caching (G.24).** The proxy runs before any cache is read, so this app's own CDN cannot hand a protected page to a guest. A protected response that IS served (the visitor is signed in) additionally carries `Cache-Control: private, no-store, max-age=0`, so a shared cache between the visitor and the app (an office or school proxy, a CDN placed in front) cannot keep it, and the browser does not show it again from its HTTP or back/forward cache after the member signs out. This is set in `src/lib/supabase/proxy.ts` (`markPrivate`) and verified on the isolated production build (`e2e/guest-auth/httpMatrix.mjs`). Public pages keep their normal caching. A `Vary: Cookie` header is not added because Next.js replaces `vary` with its own value; `private, no-store` is what protects. Not verifiable locally: how Vercel's CDN treats this header on an ISR page (check on a Preview deployment: a second signed-in request must still reach the proxy).

**Static assets (G.25, fail-closed).** The proxy matcher skips only `_next/static`, `_next/image` and these exact public files: `/favicon.ico`, `/icon.svg`, `/icon.png`, `/apple-icon.png`, `/og/peic-share.png` and the two `/brand/google-oauth/*` logos (`PUBLIC_STATIC_FILES` in `accessPolicy.ts`; `proxyMatcherCoverage.test.ts` keeps the matcher and the list equal). Before G.25 the matcher skipped *any* path ending in an image extension, so `/budget/psdp.png` (a dynamic route with an image-looking slug) never reached the policy: no content leaked (the page answered its not-found shell) but it was served without the 404/401 and with `s-maxage=31536000`. Now such a path is refused (`401` for a guest) or a `404`. Everything else, including every CSV/XLSX/PDF/SPSS research file under `/research-datasets/`, goes through the proxy and needs a session. **A new public image is therefore protected until it is added to the matcher and to `PUBLIC_STATIC_FILES`.**

**What the application layer cannot protect.** The proxy guards what is served by this app. The public Supabase anon key is in every page's JavaScript, so anything the *database* lets the anon role read can still be fetched straight from Supabase's REST/RPC endpoints without passing the proxy: see the G.24 report (section 11) for the measured list (three economic-calendar tables with an open SELECT policy and a handful of public-data RPCs). Closing that is a database change (grants / RLS) and needs its own approval.

## 2. What a visitor sees

* **Navigation, search, Overview links:** complete for guests and members. The registry (`src/lib/appNav.ts`) has no access filter and no "consolidation" list: every dashboard, indicator, workshop, explainer and tool has its own entry on desktop and in the mobile drawer, including Core Inflation, Food Inflation, the Fed Funds Rate, Where Does the Tax Money Go? and Debt Servicing vs Defence (restored in G.21). The Overview's tiles, indicator rows, Explore, Provincial budgets and Popular insights link to their pages.
* **Search (`GlobalSearch`)** offers every destination to everyone, built from the navigation registry, `SEO_PAGES` and `src/lib/searchDestinations.ts` (Decision Lab tools, budget categories, comparisons, provincial pages and information pages: labels and addresses only, derived from the registries, kept in step by a test). A guest can find a protected feature; choosing it opens the sign-in dialog, not the page, and a result carries no page data. Results are ranked (exact or leading label first) and the best 8 are shown.
* **A guest clicks a protected item** (header menu, mobile drawer, search result): the existing `GuestAccessModal` opens instead of navigating (`useGuestGate` in `shellHooks.tsx`, which asks `isProtectedPath` → `accessPolicy.ts`). It says plainly that this section is for registered members, **names the section asked for**, and offers **Log in** and **Sign up**, both carrying `?next=<destination>`.
* **A guest follows a link inside a page, or types an address:** the proxy sends them to `/login?next=<page and query>`, whose notice ("Log in to continue … You asked for: Bond Yields") explains why. `/login` and `/signup` link to each other keeping the destination.
* **After signing in:** the member lands on the page they asked for (query string included). With no destination they land on the Overview.
* **Sign-up with e-mail confirmation:** the destination is remembered in a short-lived httpOnly cookie (`peic_after_auth`, 1 hour) and used by `/auth/callback` once the e-mail link is opened. The e-mail link itself is unchanged (Supabase checks it against its allowed redirect URLs).
* **Account UI** (Log in, Sign up, account menu, "Create Free Account" prompt) is shown as it was at `04acfd4`.
* **Sitemap:** `/sitemap.xml` lists only the open pages (`/overview`, `/privacy`, `/terms`); a crawler can only reach the sign-in page from the others. The complete list is `fullSitemap()` in `src/app/sitemap.ts`. `robots.txt` is unchanged.
* **No navigation entry is removed for any reason** (owner rule, G.21). The earlier G.13 consolidation of the Fed Funds Rate and the budget explainers, and the earlier Core/Food Inflation consolidation, were reversed; their routes, content and SEO entries were never changed.

## 3. The destination is validated (open-redirect guard)

Since G.24 the sign-in URL is `/login?next=<page>` (`loginUrlFor`, `authUrlFor` in `accessPolicy.ts`). The earlier name `redirect` is still READ (`destinationParam`: `next` wins, then `redirect`) so links in e-mails, bookmarks and open tabs keep working, but nothing emits it any more. `loginUrlFor` for a sign-in page or an unusable path gives the bare `/login`, so a redirect loop cannot be built.

Every place that reads a `redirect` / `next` value that came from a URL or a form passes it through `safeRedirectPath()` (`accessPolicy.ts`): `/login`, `/signup`, the `signIn` / `signUp` server actions and `/auth/callback`. It accepts only a path **on this site** (one leading `/`, no `//host`, no backslash, no control character, no scheme, at most 2,048 characters) and never a sign-in page (that would loop); anything else becomes `/overview`. The single exception is the password-reset e-mail's `next=/reset-password`. This also fixes a weakness that existed at `04acfd4`, where the form value was passed to `redirect()` unchecked.

## 4. Route inventory (generated from `src/app`)

129 routes: **107 pages** and **22 route handlers**.

**Open pages (7):** `/overview`, `/login`, `/signup`, `/forgot-password`, `/reset-password`, `/privacy`, `/terms`; **2 redirect** (`/`, `/home` → `/overview`); **the other 99 pages need a session** (108 pages and 22 route handlers at G.25).

**Route handlers (22):**
* No session needed (17), each self-authenticating or guarded: `/api/cron/{global-markets-freshness, macro-intelligence-snapshot, process-notification-jobs, sbp-ingestion-watchdog, sync-economic-calendar, weekly-intelligence}`, `/api/admin/{diagnostics, global-markets-freshness, health, sbp-freshness}`, `/api/revalidate-fx`, `/api/webhooks/resend`, `/api/assistant`, `/api/assistant/translate`, `/api/subscribers/{verify, unsubscribe}`, `/auth/callback`.
* Need a session (5), `401` without one: `/api/datasets/[id]`, `/api/comparisons/series`, `/api/subscribers/subscribe`, `/economic-calendar/feed.ics`, `/economic-calendar/event/[slug]/ics`.

## 5. Changing the policy

* **Open another page to everyone:** add its exact path to `PUBLIC_PAGE_PATHS` (or, for a legal page, `PUBLIC_CONTENT_PATHS`) in `accessPolicy.ts` (it then also appears in the sitemap and stops triggering the sign-in dialog). Nothing else changes.
* **Require a sign-in for an open page:** remove it from that list.
* A new route needs no action to be protected; to leave it open on purpose add it to the matching list in `accessPolicy.ts` and to the expected sets in `accessPolicy.test.ts`.
* **Paid or role-based entitlements do not exist.** If the owner introduces one, it needs a new, separate check; this policy only distinguishes "signed in" from "not".

## 6. The Overview's assistant

`/api/assistant` and `/api/assistant/translate` are open to guests because the Overview and landing page embed them, and they spend money per call (a Tavily search and an AI model chain ending in a billed Groq backstop). They are guarded by `src/lib/assistantGuard.ts` (G.15): same-origin only, body and field caps, user/assistant roles only, sanitised context, per-client and per-instance rate limits, an in-flight cap, a kill switch (`ASSISTANT_DISABLED=1`) and safe errors. **These limits are per server instance, not a global spending cap**; hard limits belong at the providers (see the G.19 report).

## 7. History

* `04acfd4`: a short protected list (Economic Calendar, the Comparisons / Budget / Provincial Budget hubs, the Decision Lab calculators, Settings); everything else public; session refresh in `src/proxy.ts` → `src/lib/supabase/proxy.ts`.
* G.14 (`bece1f2`): only the Overview public, no login anywhere, closed pages redirect to `/overview`, closed APIs answer 404. The account code was kept but switched off.
* G.20: the original session mechanism is back; the list is inverted (login required for everything except the open pages); the navigation is complete for everyone.
* SEO Stage 2 (27 Nov 2026): 37 indicator/market pages, `/site-map` and the 3 trust pages were opened to guests (`PUBLIC_CONTENT_PATHS`).
* **G.25 (14 Dec 2026):** `/` and `/home` redirect to `/overview` (new `redirect` decision in `decideAccess`, executed by `src/proxy.ts`; the two page files are server redirects as a second layer); `PUBLIC_PAGE_PATHS` is `["/overview"]`; the matcher skips exact public files only; the sitemap lists three URLs.
* **G.24 (13 Dec 2026):** `PUBLIC_CONTENT_PATHS` reduced to `/privacy` and `/terms`; the guest redirect is `/login?next=`; protected responses are `private, no-store`; the sitemap lists four URLs. Reopening any of those pages is a one-line addition to the list; the sitemap, navigation and tests follow it.
