// Rendering and caching policy for the pages that need a login (G.28; docs/access-policy.md, "Rendering and caching").
//
// WHY THIS EXISTS. Every protected page is gated by the proxy (src/proxy.ts), which Vercel runs BEFORE its page cache: a request without a valid session is
// answered with a redirect by the proxy and never reaches a cached page (verified on a Preview: a guest asking for a page that was cached for a member got the
// redirect, 99 of 99 pages). A page that is statically generated or ISR is therefore safe to cache ONLY if its HTML is the same for every member. A page that
// can show one member's own data must instead be rendered per request and never stored: its response has to be `private, no-store` AND absent from any shared
// page cache (x-vercel-cache MISS, never HIT or PRERENDER).
//
// TWO CATEGORIES (every protected page is exactly one of them; anything not listed below is treated as member-specific, the safe default):
//   1. SHARED  - the HTML is identical for every member; personalisation, if any, is added in the browser from the member's own session (theme, pinned
//                indicators and hidden sections in the app shell). Listed in SHARED_CACHEABLE_PAGES; may stay static / ISR.
//   2. MEMBER-SPECIFIC - reads or writes the member's own saved data (economic profile, calculation snapshots, preferences, subscription token) or is an
//                administrator page. Rendered per request: MEMBER_SPECIFIC_ROOTS are forced dynamic by a layout (`export const dynamic = "force-dynamic"`).
//
// src/lib/renderPolicy.test.ts enforces it: a new page that is in neither list fails the test, so "unknown" can never silently end up cached.
// Classification evidence: PEIC_G28_CDN_CACHE_SECURITY_ASSESSMENT.md (import-graph scan of every page for per-user data access).

/** Route prefixes whose pages are member-specific: each must be rendered per request (force-dynamic on the page or an ancestor layout). */
export const MEMBER_SPECIFIC_ROOTS: readonly string[] = ["/admin", "/decision-support-lab", "/settings", "/subscriptions"];

/**
 * Protected pages whose HTML is the same for every member, so a shared (static / ISR) copy is acceptable. Reviewed one by one against their data dependencies
 * (no cookies()/headers(), no server-side session client, no per-user table or saved-profile/snapshot module). "/academy/[category]/[lesson]" is listed on
 * purpose: its client component only decides between the lesson and the sign-in prompt and never reads or writes per-user data.
 * G.41: /about, /methodology and /pakistan-government-debt left this list because they are public again (accessPolicy.ts PUBLIC_CONTENT_PATHS); they
 * were already shared pages and still render the same for everyone.
 */
export const SHARED_CACHEABLE_PAGES: readonly string[] = [
  "/academy",
  "/academy/[category]",
  "/academy/[category]/[lesson]",
  "/academy/glossary",
  "/academy/glossary/[term]",
  "/academy/paths",
  "/brent-crude-oil-price",
  "/budget",
  "/budget/[slug]",
  "/budget/debt-servicing-vs-defence",
  "/budget/where-does-tax-money-go",
  "/comparisons",
  "/comparisons/[slug]",
  "/comparisons/gdp-sector-composition",
  "/contact",
  "/current-account-deficit-pakistan",
  "/debt-tracker",
  "/download-datasets",
  "/economic-calendar",
  "/economic-calendar/archive",
  "/economic-calendar/archive/[slug]",
  "/economic-calendar/event/[slug]",
  "/eur-to-pkr-exchange-rate",
  "/fdi-in-pakistan",
  "/fed-funds-rate",
  "/foreign-exchange-reserves-pakistan",
  "/gbp-to-pkr-exchange-rate",
  "/gdp-breakdown-workshop",
  "/gdp-growth-pakistan",
  "/gold-price-pakistan",
  "/inflation-rate-pakistan",
  "/macro-intelligence",
  "/natural-gas-price",
  "/pakistan-bank-reserves",
  "/pakistan-bond-yields",
  "/pakistan-core-inflation",
  "/pakistan-exports",
  "/pakistan-external-debt",
  "/pakistan-fiscal-deficit",
  "/pakistan-food-inflation",
  "/pakistan-imports",
  "/pakistan-interest-rate",
  "/pakistan-kibor-rates",
  "/pakistan-lsm-growth",
  "/pakistan-money-supply",
  "/pakistan-private-credit-growth",
  "/pakistan-real-effective-exchange-rate",
  "/pakistan-remittances",
  "/pakistan-t-bill-rates",
  "/pakistan-trade-deficit",
  "/pakistan-wholesale-inflation",
  "/provincial-budget",
  "/provincial-budget/[slug]",
  "/provincial-budget/compare",
  "/sar-to-pkr-exchange-rate",
  "/silver-price-pakistan",
  "/site-map",
  "/us-10-year-treasury-yield",
  "/us-dollar-index",
  "/usd-pkr-exchange-rate",
  "/weekly-inflation-pakistan",
  "/workshop",
  "/workshop/[category]",
  "/workshop/[category]/[lesson]",
  "/wti-crude-oil-price",
];

/** Route handlers that return a member's data or act for a member: always rendered per request and never cached (the proxy also sets private, no-store). */
export const MEMBER_ONLY_HANDLER_FILES: readonly string[] = [
  "src/app/api/comparisons/series/route.ts",
  "src/app/api/debt/history/route.ts",
  "src/app/api/debt/overview/route.ts",
  "src/app/api/datasets/[id]/route.ts",
  "src/app/api/subscribers/subscribe/route.ts",
  "src/app/economic-calendar/feed.ics/route.ts",
  "src/app/economic-calendar/event/[slug]/ics/route.ts",
];

export type RenderClass = "member-specific" | "shared" | "unclassified";

const underRoot = (route: string, root: string) => route === root || route.startsWith(root + "/");

/** Classifies a protected page route pattern. "unclassified" must be treated as member-specific (dynamic) and fails the policy test until it is classified. */
export function renderClassOf(route: string): RenderClass {
  if (MEMBER_SPECIFIC_ROOTS.some((r) => underRoot(route, r))) return "member-specific";
  if (SHARED_CACHEABLE_PAGES.includes(route)) return "shared";
  return "unclassified";
}
