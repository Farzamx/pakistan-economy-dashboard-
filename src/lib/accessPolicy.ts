// The platform's access policy. This file is the single source of truth for "who may open what".
//
// Owner policy (G.24, "authenticated access enforcement", 13 Dec 2026; it replaces the SEO Stage 2 list of public indicator pages that G.20 kept):
//   - The navigation is complete for everyone. Nothing is hidden because a visitor is signed out.
//   - Open to guests (G.25, owner decision 13 Dec 2026): the Overview was the ONLY public content page and "/" and "/home" (the marketing landing page)
//     redirected to /overview (superseded for "/" and "/home" by G.44 below). Also open: the sign-in pages themselves and the two legal pages (/privacy, /terms:
//     linked from every footer and required by Google's OAuth consent screen). NOTHING ELSE: no indicator, market, rate, price, debt, trade, calendar, news, research, dataset, tool, workshop, trust or site-map page.
//   - G.41 (owner decision, 17 Dec 2026) re-opens exactly three information pages by name: /pakistan-government-debt, /methodology and /about (see
//     PUBLIC_CONTENT_PATHS). Everything else above is unchanged; the interactive Debt Tracker and its two APIs stay members-only.
//   - G.44 (owner decision, 17 Dec 2026) restores the marketing landing page at "/" (a public page again, as before G.25). Its old alias "/home" is now a
//     PERMANENT redirect (308) to "/". Nothing else changes: every other page still needs a session.
//   - EVERY other page, workshop, indicator, tool and dataset needs a signed-in account. A guest who asks for one (a click or a typed URL) gets the sign-in
//     experience, and after signing in is returned to the page they asked for (`/login?next=<that page>`).
//   - Being signed in is the only entitlement the product has. There is no paid tier, plan or role in the database or the code (admin pages
//     additionally require a confirmed e-mail and the server-side ADMIN_USER_ID: src/lib/adminAccess.ts, which this file does not change).
//
// DEFAULT: LOGIN REQUIRED. A request that matches none of the explicit rules below needs a session. A page or API route added later is therefore protected
// until someone opens it here on purpose. The test for this file enumerates every route under src/app and asserts exactly which ones are open.
//
// Enforced in src/proxy.ts (every request, before any page renders or any cache is read), which asks decideAccess() what to do and then, only for a request
// that needs it, asks Supabase who the visitor is (src/lib/supabase/proxy.ts). The navigation, the guest dialog (GuestAccessModal), search and the sitemap
// ask the same functions below, so no surface can disagree with the server. Hiding or showing a link is never the enforcement: the proxy is.
//
// Why a few routes stay reachable without a session (none of them is a protected page or protected data):
//   - server-to-server routes (cron, admin health, webhooks, cache revalidation): called by Vercel crons, GitHub workflows and the email provider. Each
//     authenticates itself with its own secret and refuses everything else; protecting them with a user session would stop the schedulers;
//   - the two assistant endpoints that components embedded in the Overview and the landing page call from the browser (guarded by assistantGuard.ts);
//   - the email-link endpoints (confirm / unsubscribe): opened from an email by someone who may have no account; each is gated by its own secret token.

import { isKnownRoute } from "./routeInventory";

/** The page signed-out visitors may always open, and where a sign-in lands by default. */
export const PRIMARY_PUBLIC_PATH = "/overview";

/** The sign-in page. */
export const LOGIN_PATH = "/login";

/** The site root: the public marketing landing page (G.44). */
export const HOME_PATH = "/";

/**
 * Content pages open to guests, as exact paths: the landing page "/" (G.44) and the Overview. The legal and information pages are listed in
 * PUBLIC_CONTENT_PATHS below. Together they are the only pages the sitemap lists.
 */
export const PUBLIC_PAGE_PATHS: readonly string[] = [HOME_PATH, PRIMARY_PUBLIC_PATH];

/**
 * "/home" was the alias of the landing page. Since G.44 it is a PERMANENT redirect (308) to "/", for guests and members alike, decided before any page
 * renders and before Supabase is asked anything, so search engines consolidate it into the one homepage URL. The query string is dropped on purpose: nothing on
 * the landing page reads one, and a stray `code=`, `token=` or `error=` that an auth provider appended must not be carried along.
 * (G.25 to G.43: "/" and "/home" both answered 307 to /overview.)
 */
export const ROOT_REDIRECT_PATHS: readonly string[] = ["/home"];
export const ROOT_REDIRECT_TARGET: string = HOME_PATH;
export const ROOT_REDIRECT_STATUS = 308 as const;

/**
 * The public content pages besides the Overview. An EXPLICIT allow-list of exact paths (no prefix: "/about/x" or "/pakistan-government-debt/export" are not
 * opened by these entries). Googlebot and any signed-out visitor are treated identically (there is no crawler-specific rule anywhere in this file).
 *   - the legal pages (G.24);
 *   - G.41 (owner-approved, 17 Dec 2026; SEO audit G40 items P1-5 and P1-7): the Pakistan Government Debt information page (official SBP and Ministry of Finance
 *     observations from a fixed, fingerprinted dataset; no member data, no tracker estimate) and the two trust pages, Methodology and About. These three were
 *     public from SEO Stage 2 / the pre-deployment fixes until G.24. NOT reopened: every indicator page, /contact, /site-map and the interactive Debt Tracker
 *     (/debt-tracker and /api/debt/*), which stay members-only.
 *   - G45 (owner decision, 18 Dec 2026: Forex access "Public"): the Forex Intelligence page /forex, built only from public market quotes (Yahoo Finance,
 *     indicative) and the State Bank's published monthly-average USD/PKR. It reads no member data. This is the only access change in G45; the four old
 *     single-pair pages it replaces are 308 redirects to it (src/lib/seoRedirects.ts), decided before the proxy runs.
 * The name is kept for the tests and the sitemap that already import it.
 */
export const PUBLIC_CONTENT_PATHS: readonly string[] = ["/privacy", "/terms", "/pakistan-government-debt", "/methodology", "/about", "/forex"];

/**
 * Public pages that were deliberately removed. They answer 404 to everyone (no sign-in redirect, no redirect to another page), so search engines see
 * the page is gone and drop it. /pakistan-stock-market: PEIC no longer covers the stock market (docs/stock-market-feature-removal-report.md).
 */
export const REMOVED_PAGE_PATHS: readonly string[] = ["/pakistan-stock-market"];

/** True for a path (already normalised) that any visitor may open. */
const isOpenPage = (p: string) => PUBLIC_PAGE_PATHS.includes(p) || PUBLIC_CONTENT_PATHS.includes(p);

/** The account pages. They must be open to guests (they are how a guest becomes a member) and each redirects a signed-in visitor away by itself. */
export const AUTH_PAGE_PATHS: readonly string[] = ["/login", "/signup", "/forgot-password", "/reset-password"];

/** Account route handler: the link Supabase emails for sign-up confirmation and password reset, which sets the session. */
const AUTH_ROUTE_EXACT: readonly string[] = ["/auth/callback"];

/**
 * The public static files the proxy matcher skips (src/proxy.ts `config.matcher`), as the paths a browser requests. They are public by design (icons, the share image,
 * the OAuth-consent logos) and never reach decideAccess(); the list exists so a test can keep the matcher and the policy equal. Any other file under public/ goes
 * through the proxy and needs a session (the research datasets) or is a 404 (G.25: the matcher no longer skips "anything with an image extension").
 */
export const PUBLIC_STATIC_FILES: readonly string[] = [
  "/favicon.ico",
  "/icon.svg",
  "/icon.png",
  "/apple-icon.png",
  "/og/peic-share.png",
  "/brand/google-oauth/peic-google-oauth-logo-120.png",
  "/brand/google-oauth/peic-google-oauth-logo.svg",
];

/** Framework and metadata files every page needs. Static assets with an image extension are also excluded from the proxy by its matcher. */
const SYSTEM_EXACT: readonly string[] = ["/robots.txt", "/sitemap.xml", "/favicon.ico", "/icon.svg", "/icon.png", "/apple-icon.png"];
const SYSTEM_PREFIXES: readonly string[] = ["/_next/"];

/** Called by Vercel crons, GitHub workflows and the email provider. Each authenticates itself with its own secret and refuses anything else. */
const SERVER_TO_SERVER_PREFIXES: readonly string[] = ["/api/cron/", "/api/admin/", "/api/webhooks/"];
const SERVER_TO_SERVER_EXACT: readonly string[] = ["/api/revalidate-fx"];

/** Endpoints the Overview and landing page's own embedded components call from the browser (the assistant and its translate helper). */
const ASSISTANT_EXACT: readonly string[] = ["/api/assistant", "/api/assistant/translate"];

/** Links inside emails already sent to subscribers (confirm, unsubscribe). Opened by people who may have no account; each needs its own secret token. */
const EMAIL_LINK_EXACT: readonly string[] = ["/api/subscribers/verify", "/api/subscribers/unsubscribe"];

export type AllowKind = "public-page" | "auth" | "system" | "server-to-server" | "assistant" | "email-link";

/** How a request that needs a session is answered when there is none: a page is sent to the sign-in page; anything else (API, file, feed) is refused with 401. */
export type MembersSurface = "page" | "api";

export type AccessDecision =
  /** "/home" (ROOT_REDIRECT_PATHS): answered by the proxy with a redirect to `to` (always an on-site path), with HTTP status `status`. */
  | { action: "redirect"; to: string; status: typeof ROOT_REDIRECT_STATUS }
  /** No session is needed. `session` says whether the proxy should still refresh the visitor's session cookie (pages: yes; machine routes: no). */
  | { action: "allow"; kind: AllowKind; session: "refresh" | "skip" }
  /** A signed-in visitor is required. */
  | { action: "members"; surface: MembersSurface }
  /** A malformed or hostile path, a removed page (REMOVED_PAGE_PATHS), or a path that matches no route (routeInventory.ts). Answered 404 by the proxy. */
  | { action: "not-found" };

/**
 * The comparable form of a request path: percent-decoded, duplicate slashes collapsed, trailing slash removed. Returns null for anything malformed or
 * suspicious (bad encoding, NUL, backslash), which is then refused. Case is NOT folded: "/Overview" is not the public page (it needs a session).
 */
export function normalizePathname(raw: string): string | null {
  let p: string;
  try {
    p = decodeURIComponent(raw);
  } catch {
    return null;
  }
  if (p.includes("\0") || p.includes("\\")) return null;
  p = p.replace(/\/{2,}/g, "/");
  if (!p.startsWith("/")) return null;
  if (p.length > 1 && p.endsWith("/")) p = p.slice(0, -1);
  return p;
}

const hasFileExtension = (p: string) => /\.[A-Za-z0-9]{1,8}$/.test(p.slice(p.lastIndexOf("/") + 1));

/** True for a request that is not a page navigation: an API route, an auth route, a file, or an ICS calendar route handler (which has no extension). */
function isNonPage(p: string): boolean {
  return p === "/api" || p.startsWith("/api/") || p === "/auth" || p.startsWith("/auth/") || hasFileExtension(p) || p.endsWith("/ics");
}

/** The decision for one request path (the pathname only: no query string or fragment). */
export function decideAccess(pathname: string): AccessDecision {
  const p = normalizePathname(pathname);
  if (p === null) return { action: "not-found" };
  if (REMOVED_PAGE_PATHS.includes(p)) return { action: "not-found" };

  if (ROOT_REDIRECT_PATHS.includes(p)) return { action: "redirect", to: ROOT_REDIRECT_TARGET, status: ROOT_REDIRECT_STATUS };
  if (isOpenPage(p)) return { action: "allow", kind: "public-page", session: "refresh" };
  if (AUTH_PAGE_PATHS.includes(p)) return { action: "allow", kind: "auth", session: "refresh" };
  if (AUTH_ROUTE_EXACT.includes(p)) return { action: "allow", kind: "auth", session: "skip" };
  if (SYSTEM_EXACT.includes(p) || SYSTEM_PREFIXES.some((x) => p.startsWith(x))) return { action: "allow", kind: "system", session: "skip" };
  if (SERVER_TO_SERVER_EXACT.includes(p) || SERVER_TO_SERVER_PREFIXES.some((x) => p.startsWith(x))) return { action: "allow", kind: "server-to-server", session: "skip" };
  if (ASSISTANT_EXACT.includes(p)) return { action: "allow", kind: "assistant", session: "skip" };
  if (EMAIL_LINK_EXACT.includes(p)) return { action: "allow", kind: "email-link", session: "skip" };

  // A path that matches no page or route handler (src/lib/routeInventory.ts, kept equal to the file system by test) answers 404, not the sign-in
  // page: a mistyped or retired link must not look like a login wall to visitors or search engines. The proxy answers the 404 itself, so the request
  // never reaches Next.js routing (no way for a path the proxy calls unknown to be routed to a real page). Every REAL route keeps the default below.
  if (!isKnownRoute(p)) return { action: "not-found" };

  return { action: "members", surface: isNonPage(p) ? "api" : "page" };
}

const SCHEME = /^([a-z][a-z0-9+.-]*:|\/\/)/i;

/** An href that leaves the site (https:, mailto:, tel:, //host). Not governed by this policy. */
export const isExternalHref = (href: string): boolean => SCHEME.test(href);

/** Path of an internal href, without query or fragment. */
const pathOf = (href: string) => href.split("#")[0].split("?")[0];

/** Does following this internal href need a signed-in visitor? External links and same-page fragments never do. (Used by the navigation to show the sign-in dialog.) */
export function requiresLogin(href: string): boolean {
  if (isExternalHref(href) || href.startsWith("#")) return false;
  const decision = decideAccess(pathOf(href));
  return decision.action === "members";
}

/** For the sitemap: is this absolute URL one of the pages open to everyone? (Protected pages must not be advertised: a crawler would only reach the sign-in page.) */
export function isPublicUrl(url: string): boolean {
  try {
    const p = normalizePathname(new URL(url).pathname);
    return p !== null && isOpenPage(p);
  } catch {
    return false;
  }
}

// ── Where to go after signing in ───────────────────────────────────────────

const MAX_REDIRECT_LENGTH = 2048;

/**
 * A destination that is safe to send a visitor to after they sign in. It must be a path ON THIS SITE: it starts with exactly one "/", has no backslash or
 * control character, no scheme and no "//host" form, and it is not itself a sign-in page (that would loop). Anything else (an absolute URL to another site,
 * "//evil.example", "/\evil.example", "javascript:", an empty value) becomes `fallback`. This is the open-redirect guard for every place that reads a
 * `redirect` / `next` value that came from a URL or a form.
 */
export function safeRedirectPath(raw: unknown, fallback: string = PRIMARY_PUBLIC_PATH): string {
  if (typeof raw !== "string") return fallback;
  const value = raw.trim();
  if (!value || value.length > MAX_REDIRECT_LENGTH) return fallback;
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return fallback;
  if (/[\u0000-\u001f\u007f\\]/.test(value)) return fallback;
  let url: URL;
  try {
    url = new URL(value, "http://peic.invalid");
  } catch {
    return fallback;
  }
  if (url.origin !== "http://peic.invalid") return fallback;
  const path = normalizePathname(url.pathname);
  if (path === null || AUTH_PAGE_PATHS.includes(path) || AUTH_ROUTE_EXACT.includes(path)) return fallback;
  return `${url.pathname}${url.search}${url.hash}`;
}

/** Short-lived cookie that remembers the page a new member was trying to open while they confirm their e-mail address (see auth/actions.ts and auth/callback). */
export const AFTER_AUTH_COOKIE = "peic_after_auth";

/** The query parameter that carries "where to go after signing in". `redirect` is the name used before G.24; it is still READ (e-mails, bookmarks, old tabs). */
export const NEXT_PARAM = "next";
export const LEGACY_REDIRECT_PARAM = "redirect";

/** The raw destination a sign-in page's query carries: `next`, else the legacy `redirect`; undefined when neither is present. Always pass the result to safeRedirectPath(). */
export function destinationParam(params: { next?: unknown; redirect?: unknown }): unknown {
  return params.next !== undefined ? params.next : params.redirect;
}

/** `/login?next=<destination>` or `/signup?next=<destination>`, the destination first reduced to a safe on-site path. With no destination: the bare page. */
export function authUrlFor(page: typeof LOGIN_PATH | "/signup", destination?: unknown): string {
  if (destination === undefined) return page;
  return `${page}?${NEXT_PARAM}=${encodeURIComponent(safeRedirectPath(destination))}`;
}

/** The sign-in URL for a page a guest asked for: `/login?next=<that page, query included>`. A page that cannot be a destination (a sign-in page) gives the bare /login. */
export function loginUrlFor(pathname: string, search: string = ""): string {
  const requested = `${pathname}${search}`;
  const safe = safeRedirectPath(requested, "");
  return safe === "" ? LOGIN_PATH : `${LOGIN_PATH}?${NEXT_PARAM}=${encodeURIComponent(safe)}`;
}
