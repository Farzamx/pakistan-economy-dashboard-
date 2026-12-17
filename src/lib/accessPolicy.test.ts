// The access policy (G.20, tightened by G.24 and G.25, G.44): the navigation is complete for everyone; the landing page "/", the Overview, the sign-in pages and the legal pages are open; "/home" redirects (308) to "/";
// EVERY other page and data route needs a signed-in user; a guest is sent to /login?next=<page> (pages) or gets 401 (data). Being signed in is the only entitlement.
// These tests do not trust the policy's own lists: they enumerate every page and route handler that really exists under src/app and assert what the policy
// does with each, so a route added later is caught the moment it appears. The proxy is driven with real requests and a MOCKED Supabase auth (no network).

import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// ── mocked Supabase auth: the only thing the proxy asks Supabase is "who is this?" ──
const auth = vi.hoisted(() => ({ user: null as unknown, throws: false, calls: 0 }));
vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({
    auth: {
      getUser: async () => {
        auth.calls++;
        if (auth.throws) throw new Error("supabase unreachable");
        return { data: { user: auth.user } };
      },
    },
  }),
}));

import {
  AFTER_AUTH_COOKIE,
  AUTH_PAGE_PATHS,
  LEGACY_REDIRECT_PARAM,
  LOGIN_PATH,
  NEXT_PARAM,
  PRIMARY_PUBLIC_PATH,
  PUBLIC_PAGE_PATHS,
  PUBLIC_CONTENT_PATHS,
  HOME_PATH,
  ROOT_REDIRECT_PATHS,
  ROOT_REDIRECT_STATUS,
  ROOT_REDIRECT_TARGET,
  authUrlFor,
  decideAccess,
  destinationParam,
  isExternalHref,
  isPublicUrl,
  loginUrlFor,
  normalizePathname,
  requiresLogin,
  safeRedirectPath,
  type AccessDecision,
} from "./accessPolicy";
import { isProtectedPath } from "./protectedSections";

const SRC = path.resolve(__dirname, "..");
const APP = path.join(SRC, "app");
const read = (rel: string) => fs.readFileSync(path.join(SRC, "..", rel), "utf8");

interface RouteFile {
  kind: "page" | "handler";
  /** The URL path with sample values in place of dynamic segments. */
  url: string;
  file: string;
}

function collectRoutes(dir = APP, urlParts: string[] = []): RouteFile[] {
  const out: RouteFile[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name.startsWith("@") || e.name.startsWith("_")) continue; // parallel slots / private folders are not routes
      const group = /^\(.*\)$/.test(e.name);
      const seg = group ? null : /^\[\[?\.\.\./.test(e.name) ? "x/y" : /^\[.+\]$/.test(e.name) ? "x" : e.name;
      out.push(...collectRoutes(full, seg === null ? urlParts : [...urlParts, seg]));
    } else if (e.name === "page.tsx" || e.name === "route.ts") {
      out.push({ kind: e.name === "page.tsx" ? "page" : "handler", url: "/" + urlParts.join("/"), file: path.relative(SRC, full) });
    }
  }
  return out;
}
const ROUTES = collectRoutes();
const PAGES = ROUTES.filter((r) => r.kind === "page");
const HANDLERS = ROUTES.filter((r) => r.kind === "handler");
const decide = (p: string): AccessDecision => decideAccess(p);

const MEMBERS_PAGE: AccessDecision = { action: "members", surface: "page" };
const MEMBERS_API: AccessDecision = { action: "members", surface: "api" };
const NOT_FOUND: AccessDecision = { action: "not-found" };

/** Pages a guest may open: the landing page "/", the Overview, the sign-in pages and the public content pages. "/home" redirects to "/". Everything else needs a session. */
// Typed out here on purpose: adding a page to the policy without adding it here fails the "exactly the documented pages are open" test below.
// G.24 (13 Dec 2026): the 37 indicator/market pages that SEO Stage 2 had opened, and the trust pages (/about, /contact, /methodology, /site-map), are members-only now.
// G.41 (17 Dec 2026): exactly three information pages are public again, by exact name: the government debt page and the Methodology and About pages.
// G45 (18 Dec 2026, owner decision "Forex access: Public"): the Forex Intelligence page /forex is public as well.
const EXPECTED_PUBLIC_CONTENT = ["/privacy", "/terms", "/pakistan-government-debt", "/methodology", "/about", "/forex"].sort();
/** Pages that were open before G.24 and must now answer a guest with the sign-in redirect. */
const FORMERLY_PUBLIC = [
  "/brent-crude-oil-price", "/current-account-deficit-pakistan", "/fdi-in-pakistan", "/fed-funds-rate", "/foreign-exchange-reserves-pakistan",
  "/gdp-growth-pakistan", "/gold-price-pakistan", "/inflation-rate-pakistan", "/natural-gas-price", "/pakistan-bank-reserves", "/pakistan-bond-yields",
  "/pakistan-core-inflation", "/pakistan-exports", "/pakistan-external-debt", "/pakistan-fiscal-deficit", "/pakistan-food-inflation", "/pakistan-imports",
  "/pakistan-interest-rate", "/pakistan-kibor-rates", "/pakistan-lsm-growth", "/pakistan-money-supply", "/pakistan-private-credit-growth", "/pakistan-real-effective-exchange-rate",
  "/pakistan-remittances", "/pakistan-t-bill-rates", "/pakistan-trade-deficit", "/pakistan-wholesale-inflation",
  "/silver-price-pakistan", "/site-map", "/us-10-year-treasury-yield", "/us-dollar-index", "/weekly-inflation-pakistan", "/wti-crude-oil-price",
  "/contact",
].sort();
/**
 * G45: the four single-pair exchange-rate pages (formerly public, then members-only) no longer exist. next.config.ts answers them with a 308 to /forex?pair=…
 * BEFORE the proxy runs (Next.js order: headers, redirects, proxy), so the proxy never sees them; were one to reach it, it is an unknown path (404).
 */
const FOREX_REDIRECTED = ["/usd-pkr-exchange-rate", "/eur-to-pkr-exchange-rate", "/gbp-to-pkr-exchange-rate", "/sar-to-pkr-exchange-rate"];
const EXPECTED_OPEN_PAGES = ["/", "/forgot-password", "/login", "/overview", "/reset-password", "/signup", ...EXPECTED_PUBLIC_CONTENT].sort();
/** "/home" is neither open nor members-only: the policy redirects it permanently (308) to the landing page "/" (G.44; G.25 to G.43 sent "/" and "/home" to the Overview). */
const ROOT_REDIRECTS = ["/home"];
const REDIRECT_TO_HOME: AccessDecision = { action: "redirect", to: "/", status: 308 };

// Route handlers that need no session, by design. Each authenticates itself (secret, signature, token) or is the guarded assistant or the auth callback.
const EXPECTED_OPEN_HANDLERS = [
  "/api/admin/diagnostics",
  "/api/admin/global-markets-freshness",
  "/api/admin/health",
  "/api/admin/sbp-freshness",
  "/api/assistant",
  "/api/assistant/translate",
  "/api/cron/global-markets-freshness",
  "/api/cron/macro-intelligence-snapshot",
  "/api/cron/process-notification-jobs",
  "/api/cron/sbp-ingestion-watchdog",
  "/api/cron/sync-economic-calendar",
  "/api/cron/weekly-intelligence",
  "/api/revalidate-fx",
  "/api/subscribers/unsubscribe",
  "/api/subscribers/verify",
  "/api/webhooks/resend",
  "/auth/callback",
];

describe("the pages open to everyone", () => {
  it("are the landing page, the Overview, the sign-in pages and the legal pages; the landing page's old alias /home redirects permanently to /", () => {
    expect(PRIMARY_PUBLIC_PATH).toBe("/overview");
    expect(HOME_PATH).toBe("/");
    expect([...PUBLIC_PAGE_PATHS].sort()).toEqual(["/", "/overview"]);
    expect([...ROOT_REDIRECT_PATHS].sort()).toEqual(["/home"]);
    expect(ROOT_REDIRECT_TARGET).toBe("/");
    expect(ROOT_REDIRECT_STATUS).toBe(308);
    expect(decide("/")).toEqual({ action: "allow", kind: "public-page", session: "refresh" });
    expect(decide("//")).toEqual({ action: "allow", kind: "public-page", session: "refresh" });
    expect([...PUBLIC_CONTENT_PATHS].sort()).toEqual(EXPECTED_PUBLIC_CONTENT);
    expect([...AUTH_PAGE_PATHS].sort()).toEqual(["/forgot-password", "/login", "/reset-password", "/signup"]);
    expect(decide("/overview")).toEqual({ action: "allow", kind: "public-page", session: "refresh" });
    for (const p of ROOT_REDIRECTS) expect(decide(p), p).toEqual(REDIRECT_TO_HOME);
    for (const p of ["/home/", "//home", "/home?x=1".split("?")[0]]) expect(decide(p), p).toEqual(REDIRECT_TO_HOME);
    // The redirect target is itself an open page: no chain, no loop.
    expect(decide(ROOT_REDIRECT_TARGET).action).toBe("allow");
    for (const p of ["/Home", "/HOME", "/home/x", "/index", "/landing"]) expect(decide(p).action, p).toBe("not-found");
    expect(decide("/login")).toEqual({ action: "allow", kind: "auth", session: "refresh" });
  });

  it("a trailing slash or a duplicate slash neither hides the Overview nor opens another page", () => {
    expect(decide("/overview/").action).toBe("allow");
    expect(decide("//overview").action).toBe("allow");
    expect(decide("/budget/")).toEqual(MEMBERS_PAGE);
    expect(decide("//budget")).toEqual(MEMBERS_PAGE);
  });
});

describe("every page that exists needs a session, except the open ones", () => {
  it("finds the pages (the inventory itself is sane)", () => {
    expect(PAGES.length).toBeGreaterThan(90);
    expect(PAGES.map((p) => p.url)).toContain("/overview");
    expect(HANDLERS.length).toBeGreaterThan(15);
  });

  it("exactly the documented pages are open", () => {
    const open = PAGES.filter((p) => decide(p.url).action === "allow").map((p) => p.url).sort();
    expect(open).toEqual(EXPECTED_OPEN_PAGES);
  });

  it("every other page is members-only", () => {
    for (const p of PAGES.filter((x) => !EXPECTED_OPEN_PAGES.includes(x.url) && !ROOT_REDIRECTS.includes(x.url))) {
      expect(decide(p.url), `${p.url} (${p.file})`).toEqual(MEMBERS_PAGE);
    }
  });

  it("covers the destinations the owner named, including every one of the workshops and tools", () => {
    for (const p of [
      "/budget", "/budget/where-does-tax-money-go", "/budget/debt-servicing-vs-defence",
      "/budget/psdp", "/budget/defence-spending", "/gdp-breakdown-workshop",
      "/macro-intelligence", "/download-datasets", "/comparisons", "/comparisons/x",
      "/provincial-budget", "/provincial-budget/punjab", "/economic-calendar", "/economic-calendar/archive/x", "/decision-support-lab", "/decision-support-lab/loan-emi",
      "/academy", "/academy/glossary", "/workshop", "/settings/preferences", "/subscriptions/manage", "/admin/system-health",
    ]) {
      expect(decide(p), p).toEqual(MEMBERS_PAGE);
      expect(requiresLogin(p), p).toBe(true);
      expect(isProtectedPath(p), p).toBe(true);
    }
  });

  it("the redirected page that exists on disk is exactly /home, and it does not ask for a sign-in", () => {
    expect(PAGES.map((p) => p.url).filter((u) => ROOT_REDIRECTS.includes(u)).sort()).toEqual(ROOT_REDIRECTS);
    expect(PAGES.map((p) => p.url)).toContain("/");
    for (const p of ROOT_REDIRECTS) { expect(requiresLogin(p), p).toBe(false); expect(isProtectedPath(p), p).toBe(false); }
  });

  it("the open pages never ask for a sign-in", () => {
    for (const p of EXPECTED_OPEN_PAGES) {
      expect(requiresLogin(p), p).toBe(false);
      expect(isProtectedPath(p), p).toBe(false);
    }
  });

  it("a path that matches no route answers 404 (never a sign-in page, never opened)", () => {
    expect(decide("/a-page-added-next-year")).toEqual(NOT_FOUND);
    expect(decide("/overview/x")).toEqual(NOT_FOUND);
    expect(requiresLogin("/a-page-added-next-year")).toBe(false);
    // Folder paths whose pages live one level down, and the consolidated URLs (301-redirected by next.config before the proxy runs), have no page.
    for (const p of ["/settings", "/subscriptions", "/admin", "/spi-index-pakistan", "/pakistan-economic-indicators", "/pakistan-economic-dashboard"]) {
      expect(decide(p), p).toEqual(NOT_FOUND);
    }
  });

  it("every real route keeps its rule: no page or handler that exists is ever treated as unknown", () => {
    for (const r of ROUTES) expect(decide(r.url).action, `${r.url} (${r.file})`).not.toBe("not-found");
  });

  it("the members-only files under public/ (research datasets) stay members-only, not 404", () => {
    for (const p of ["/research-datasets/pakistan-30-year/Pakistan_Macroeconomic_Data_30_Years_v2.csv", "/research-datasets/pakistan-m2-interest-rates/Pakistan_M2_Interest_Rates_Dataset_v1.xlsx"]) {
      expect(decide(p), p).toEqual(MEMBERS_API);
    }
    expect(decide("/research-datasets/pakistan-30-year/not-a-file.csv")).toEqual(NOT_FOUND);
  });
});

describe("route handlers: only self-authenticating routes need no session; data endpoints need one", () => {
  const open = HANDLERS.filter((h) => decide(h.url).action === "allow").map((h) => h.url).sort();

  it("the open set is exactly the documented one (a new route handler needs a session until it is added on purpose)", () => {
    expect(open).toEqual([...EXPECTED_OPEN_HANDLERS].sort());
  });

  it("every other handler needs a session and is answered 401 (not a redirect) without one", () => {
    const others = HANDLERS.filter((x) => !EXPECTED_OPEN_HANDLERS.includes(x.url));
    expect(others.length).toBeGreaterThanOrEqual(5);
    for (const h of others) expect(decide(h.url), `${h.url} (${h.file})`).toEqual(MEMBERS_API);
  });

  it("the data, calendar-feed and subscription-form endpoints are among the members-only ones", () => {
    for (const p of ["/api/datasets/sbp-policy-rate", "/api/datasets/all", "/api/comparisons/series", "/api/subscribers/subscribe", "/economic-calendar/feed.ics", "/economic-calendar/event/x/ics"]) {
      expect(decide(p), p).toEqual(MEMBERS_API);
    }
  });

  it("each route that needs no session is protected by its own secret, signature or token (so leaving it reachable exposes nothing)", () => {
    for (const h of HANDLERS.filter((x) => /^\/api\/(cron|admin|revalidate-fx)/.test(x.url))) {
      expect(fs.readFileSync(path.join(SRC, h.file), "utf8"), h.file).toMatch(/CRON_SECRET/);
    }
    expect(fs.readFileSync(path.join(SRC, "app/api/webhooks/resend/route.ts"), "utf8")).toMatch(/svix|RESEND_WEBHOOK_SECRET/);
    // the email links are opened from an inbox by someone who may have no account: they carry a one-time token that is checked by the database function
    for (const f of ["app/api/subscribers/verify/route.ts", "app/api/subscribers/unsubscribe/route.ts"]) {
      const src = fs.readFileSync(path.join(SRC, f), "utf8");
      expect(src, f).toMatch(/searchParams\.get\("token"\)/);
      expect(src, f).toMatch(/if \(!token\)/);
    }
  });
});

describe("the schedulers and workflows keep working (they are not touched by the policy)", () => {
  const root = path.join(SRC, "..");

  it("every Vercel cron path is allowed without a session", () => {
    const crons = (JSON.parse(fs.readFileSync(path.join(root, "vercel.json"), "utf8")).crons ?? []) as { path: string }[];
    expect(crons.length).toBeGreaterThanOrEqual(6);
    for (const c of crons) expect(decide(c.path), c.path).toEqual({ action: "allow", kind: "server-to-server", session: "skip" });
  });

  it("every internal route a GitHub workflow or the system-health check calls is allowed", () => {
    const wfDir = path.join(root, ".github", "workflows");
    const text = fs.readdirSync(wfDir).map((f) => fs.readFileSync(path.join(wfDir, f), "utf8")).join("\n") + read("src/lib/systemHealth.ts");
    const called = new Set([...text.matchAll(/\/api\/(?:cron|admin|revalidate-fx)[A-Za-z0-9/_-]*/g)].map((m) => m[0].replace(/\/$/, "")));
    expect(called.size).toBeGreaterThanOrEqual(4);
    for (const p of called) expect(decide(p.endsWith("/cron") || p.endsWith("/admin") ? p + "/x" : p).action, p).toBe("allow");
  });

  it("the links in e-mails already sent keep working: confirm and unsubscribe need no account", () => {
    expect(decide("/api/subscribers/verify")).toEqual({ action: "allow", kind: "email-link", session: "skip" });
    expect(decide("/api/subscribers/unsubscribe")).toEqual({ action: "allow", kind: "email-link", session: "skip" });
    const template = read("src/lib/notifications/alertEmailTemplate.ts") + read("src/lib/notifications/subscribers.ts");
    for (const m of template.matchAll(/\$\{SITE_URL\}(\/api\/subscribers\/[a-z]+)/g)) expect(decide(m[1]).action, m[1]).toBe("allow");
  });
});

describe("bypass attempts never open a protected route", () => {
  // Lookalikes of open pages and of real routes. A path that matches no route is answered 404 by the proxy itself (it never reaches Next.js routing);
  // a real route keeps the sign-in rule. Either way, none is ever opened (asserted separately below).
  const protectedCases: [string, AccessDecision][] = [
    ["/overview/x", NOT_FOUND],
    ["/overview-x", NOT_FOUND],
    ["/overviews", NOT_FOUND],
    ["/Overview", NOT_FOUND],
    ["/OVERVIEW", NOT_FOUND],
    ["/Login", NOT_FOUND],
    ["/overview/../budget", NOT_FOUND],
    ["/overview%2f..%2fbudget", NOT_FOUND],
    ["/%62udget", MEMBERS_PAGE],
    ["//budget", MEMBERS_PAGE],
    ["/budget/", MEMBERS_PAGE],
    ["/budget//where-does-tax-money-go", MEMBERS_PAGE],
    ["/login/x", NOT_FOUND],
    ["/index.html", NOT_FOUND],
    ["/api/datasets/../cron/x", NOT_FOUND],
    ["/api/cronx/anything", NOT_FOUND],
    ["/api/admin", NOT_FOUND],
    ["/api/webhooks", NOT_FOUND],
    ["/api/assistant/anything-else", NOT_FOUND],
    ["/api/subscribers/verify/x", NOT_FOUND],
    ["/api/subscribers/subscribe", MEMBERS_API],
    ["/api", NOT_FOUND],
    ["/auth/other", NOT_FOUND],
    ["/_next", NOT_FOUND],
    ["/robots.txt/x", NOT_FOUND],
    ["/sitemap.xml.bak", NOT_FOUND],
  ];
  it.each(protectedCases)("%s", (p, expected) => {
    expect(decide(p)).toEqual(expected);
  });

  it("no lookalike is ever opened", () => {
    for (const [p] of protectedCases) expect(decide(p).action, p).not.toBe("allow");
  });

  it("malformed or hostile encodings are refused, never allowed", () => {
    for (const p of ["/%E0%A4%A", "/overview%00", "/overview\\..\\budget", "/budget%5c..", "overview", ""]) {
      expect(decide(p).action, JSON.stringify(p)).not.toBe("allow");
    }
    expect(normalizePathname("/%E0%A4%A")).toBeNull();
    expect(normalizePathname("/a\\b")).toBeNull();
  });

  it("the system, server-to-server and assistant rules are exact, not loose prefixes", () => {
    expect(decide("/api/revalidate-fx")).toEqual({ action: "allow", kind: "server-to-server", session: "skip" });
    expect(decide("/api/revalidate-fx/x")).toEqual(NOT_FOUND); // no such route: 404, never the machine rule
    expect(decide("/api/cron/weekly-intelligence")).toEqual({ action: "allow", kind: "server-to-server", session: "skip" });
    expect(decide("/api/assistant")).toEqual({ action: "allow", kind: "assistant", session: "skip" });
    expect(decide("/_next/static/chunks/a.js")).toEqual({ action: "allow", kind: "system", session: "skip" });
    expect(decide("/robots.txt")).toEqual({ action: "allow", kind: "system", session: "skip" });
    expect(decide("/sitemap.xml")).toEqual({ action: "allow", kind: "system", session: "skip" });
  });
});

describe("the matcher keeps the proxy in front of every request that matters", () => {
  const src = read("src/proxy.ts").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const matcher = /matcher:\s*\[\s*"([^"]+)"/.exec(src)?.[1] ?? "";
  // Next's matcher strings are path-to-regexp-like; this one is a negative-lookahead regex, so test it as one.
  const re = new RegExp(`^${matcher.replace(/\\\\/g, "\\")}$`);

  it("API routes are not excluded", () => {
    expect(matcher).not.toMatch(/\(\?!api/);
    expect(re.test("/api/datasets/x")).toBe(true);
    expect(re.test("/auth/callback")).toBe(true);
  });

  it("pages, and non-image files such as .ics and .xlsx, are covered", () => {
    for (const p of ["/budget", "/", "/login", "/economic-calendar/feed.ics", "/robots.txt", "/sitemap.xml", "/download.xlsx"]) expect(re.test(p), p).toBe(true);
  });

  it("only Next's static files and the exact public icons and images are excluded (G.25: not every image-extension path)", () => {
    for (const p of ["/_next/static/chunks/a.js", "/_next/image", "/favicon.ico", "/icon.png", "/og/peic-share.png"]) expect(re.test(p), p).toBe(false);
    for (const p of ["/x.svg", "/budget/psdp.png", "/file.svg"]) expect(re.test(p), p).toBe(true);
  });
});

describe("where to go after signing in (open-redirect guard)", () => {
  it("accepts a path on this site, query and fragment included", () => {
    expect(safeRedirectPath("/pakistan-bond-yields")).toBe("/pakistan-bond-yields");
    expect(safeRedirectPath("/budget/psdp?year=2026#chart")).toBe("/budget/psdp?year=2026#chart");
    expect(safeRedirectPath("/overview#home-markets")).toBe("/overview#home-markets");
  });

  it("refuses everything that could leave the site, and falls back to the Overview", () => {
    for (const bad of [
      "https://evil.example/", "http://evil.example", "//evil.example", "///evil.example", "/\\evil.example", "\\\\evil.example", "javascript:alert(1)", "data:text/html,x",
      "evil.example", "", "   ", null, undefined, 42, {}, [], "/a\u0000b", "/a\nb", "/x\\y", "/" + "a".repeat(3000),
    ]) {
      expect(safeRedirectPath(bad as unknown), JSON.stringify(bad)).toBe("/overview");
    }
  });

  it("never returns a sign-in page (that would loop), and uses the given fallback", () => {
    for (const p of ["/login", "/signup", "/forgot-password", "/reset-password", "/login?redirect=/budget", "/auth/callback"]) expect(safeRedirectPath(p), p).toBe("/overview");
    expect(safeRedirectPath("https://evil.example", "/")).toBe("/");
  });

  it("loginUrlFor round-trips through safeRedirectPath, using the `next` parameter", () => {
    expect(NEXT_PARAM).toBe("next");
    expect(LEGACY_REDIRECT_PARAM).toBe("redirect");
    const url = loginUrlFor("/pakistan-bond-yields", "?tab=curve&x=1");
    expect(url.startsWith(`${LOGIN_PATH}?next=`)).toBe(true);
    expect(url).not.toContain("redirect=");
    const back = new URL(url, "http://x.test").searchParams.get("next");
    expect(back).toBe("/pakistan-bond-yields?tab=curve&x=1");
    expect(safeRedirectPath(back)).toBe(back);
  });

  it("loginUrlFor never builds a loop or an off-site destination: a sign-in page or a malformed path gives the bare /login", () => {
    for (const p of ["/login", "/signup", "/forgot-password", "/reset-password", "/auth/callback"]) expect(loginUrlFor(p), p).toBe(LOGIN_PATH);
    expect(loginUrlFor("//evil.example")).toBe(LOGIN_PATH);
    expect(loginUrlFor("/a", "?" + "x".repeat(3000))).toBe(LOGIN_PATH);
  });

  it("destinationParam prefers `next`, still reads the legacy `redirect`, and authUrlFor sanitises what it carries", () => {
    expect(destinationParam({ next: "/a", redirect: "/b" })).toBe("/a");
    expect(destinationParam({ redirect: "/b" })).toBe("/b");
    expect(destinationParam({})).toBeUndefined();
    expect(authUrlFor("/signup")).toBe("/signup");
    expect(authUrlFor("/signup", "/budget?x=1")).toBe("/signup?next=%2Fbudget%3Fx%3D1");
    expect(authUrlFor("/login", "https://evil.example/")).toBe("/login?next=%2Foverview");
    expect(authUrlFor("/login", ["/a", "/b"])).toBe("/login?next=%2Foverview");
  });

  it("refuses every open-redirect and loop shape in `next` (encoded slashes, backslashes, nested sign-in URLs, dot segments, scheme tricks)", () => {
    for (const bad of [
      "//evil.example/x", "/\\evil.example", "/%5Cevil.example", "https://evil.example", "HTTP://evil.example", "javascript:alert(1)", "/\t/evil.example", "/\r\n/evil.example",
      "/login?next=/budget", "/overview/../login", "/budget/../../login", "/signup?next=/x", "/auth/callback?code=1", "/%2e%2e/login",
    ]) {
      const out = safeRedirectPath(bad);
      expect(out === "/overview" || (out.startsWith("/") && !out.startsWith("//") && !/^\/(login|signup|forgot-password|reset-password|auth)/.test(out)), `${bad} -> ${out}`).toBe(true);
      expect(new URL(out, "https://www.pakeconintel.com").origin, bad).toBe("https://www.pakeconintel.com");
    }
  });

  it("exposes the cookie name the sign-up flow uses", () => {
    expect(AFTER_AUTH_COOKIE).toBe("peic_after_auth");
  });
});

describe("links and the sitemap follow the same policy", () => {
  it("requiresLogin: hash and query are ignored, external links and fragments never ask", () => {
    expect(requiresLogin("/comparisons#curve")).toBe(true);
    expect(requiresLogin("/economic-calendar#email-alerts")).toBe(true);
    expect(requiresLogin("/overview#home-markets")).toBe(false);
    expect(requiresLogin("/overview?x=1")).toBe(false);
    expect(requiresLogin("https://www.sbp.org.pk/")).toBe(false);
    expect(requiresLogin("mailto:x@y.z")).toBe(false);
    expect(requiresLogin("//cdn.example.com/a")).toBe(false);
    expect(requiresLogin("#home-headlines")).toBe(false);
    expect(isExternalHref("https://example.com")).toBe(true);
    expect(isExternalHref("/budget")).toBe(false);
  });

  it("the sitemap may advertise only the pages open to everyone", () => {
    expect(isPublicUrl("https://www.pakeconintel.com/overview")).toBe(true);
    expect(isPublicUrl("https://www.pakeconintel.com/")).toBe(true); // the landing page (G.44)
    expect(isPublicUrl("https://www.pakeconintel.com/home")).toBe(false); // a redirect, not a page
    expect(isPublicUrl("https://www.pakeconintel.com/budget/psdp")).toBe(false);
    for (const p of FORMERLY_PUBLIC) expect(isPublicUrl(`https://www.pakeconintel.com${p}`), p).toBe(false);
    for (const p of FOREX_REDIRECTED) expect(isPublicUrl(`https://www.pakeconintel.com${p}`), p).toBe(false); // redirects, not pages (G45)
    expect(isPublicUrl("https://www.pakeconintel.com/forex")).toBe(true); // G45, owner-approved
    expect(isPublicUrl("https://www.pakeconintel.com/privacy")).toBe(true);
    expect(isPublicUrl("https://www.pakeconintel.com/terms")).toBe(true);
    expect(isPublicUrl("https://www.pakeconintel.com/decision-support-lab/loan-emi")).toBe(false);
    expect(isPublicUrl("https://www.pakeconintel.com/login")).toBe(false);
    expect(isPublicUrl("not a url")).toBe(false);
  });
});

// ── the proxy itself, driven with real requests and a mocked Supabase ──
describe("proxy() behaviour", () => {
  const call = async (p: string, init?: ConstructorParameters<typeof NextRequest>[1]) => {
    const { proxy } = await import("@/proxy");
    return proxy(new NextRequest(`http://localhost:3000${p}`, init));
  };
  const isPassThrough = (r: Response) => r.headers.get("x-middleware-next") === "1";
  const SESSION = "sb-abcdefghijklmnopqrst-auth-token=" + encodeURIComponent(JSON.stringify({ access_token: "x.y.z", refresh_token: "r" }));
  const asMember = { cookie: SESSION };

  beforeEach(() => {
    auth.user = null;
    auth.throws = false;
    auth.calls = 0;
  });

  describe("a guest (no session cookie)", () => {
    it("opens the Overview and the sign-in pages", async () => {
      for (const p of ["/overview", "/overview/", "/overview?utm_source=x", "/login", "/signup", "/forgot-password", "/reset-password"]) {
        expect(isPassThrough(await call(p)), p).toBe(true);
      }
    });

    it("opens the landing page / (G.44) without a Supabase call", async () => {
      for (const p of ["/", "//", "/?utm_source=x"]) {
        const r = await call(p);
        expect(isPassThrough(r), p).toBe(true);
        expect(r.headers.get("location"), p).toBeNull();
      }
      expect(auth.calls).toBe(0);
    });

    it("is redirected from /home to / (308, no-store, query string dropped, no Supabase call, no page rendered)", async () => {
      for (const p of ["/home", "/home/", "//home", "/home?utm_source=x", "/home?code=abc&error=access_denied", "/home?token=secret&next=https://evil.example"]) {
        const r = await call(p);
        expect(r.status, p).toBe(308);
        expect(r.headers.get("cache-control"), p).toBe("no-store");
        const loc = new URL(r.headers.get("location")!);
        expect(loc.origin, p).toBe("http://localhost:3000"); // the request's own origin: never another site
        expect(loc.pathname, p).toBe("/");
        expect(loc.search, p).toBe(""); // nothing from the request's query string is forwarded
        expect(loc.hash, p).toBe("");
        expect(r.headers.get("x-middleware-next"), p).not.toBe("1");
      }
      expect(auth.calls).toBe(0);
    });

    it("never loops: the landing page is not itself redirected, and the /home redirect never targets a path the policy redirects or protects", async () => {
      for (const p of ROOT_REDIRECTS) {
        const target = decide(ROOT_REDIRECT_TARGET);
        expect(target.action).toBe("allow");
        const loc = new URL((await call(p)).headers.get("location")!);
        expect((await call(loc.pathname)).status).toBe(200);
        expect(decide(loc.pathname)).toEqual({ action: "allow", kind: "public-page", session: "refresh" });
      }
    });

    it("is sent from any protected page to /login?next=<that page> with a 307, no-store (any method)", async () => {
      for (const [p, method] of [["/budget", "GET"], ["/comparisons", "GET"], ["/macro-intelligence", "GET"], ["/budget", "POST"], ["/decision-support-lab", "HEAD"]] as const) {
        const r = await call(p, { method });
        expect(r.status, `${method} ${p}`).toBe(307);
        const loc = new URL(r.headers.get("location")!);
        expect(loc.pathname, p).toBe("/login");
        expect(loc.searchParams.get("next"), p).toBe(p);
        expect(loc.searchParams.has("redirect"), p).toBe(false);
        expect(r.headers.get("cache-control")).toBe("no-store");
      }
    });

    it("keeps the query string of the page asked for, so the return trip lands on exactly that view", async () => {
      const r = await call("/comparisons?tab=curve&date=2026-11-01");
      expect(new URL(r.headers.get("location")!).searchParams.get("next")).toBe("/comparisons?tab=curve&date=2026-11-01");
    });

    it("sends a guest from every page that used to be public (indicators, markets, trust pages, site map) to the sign-in page, with no content", async () => {
      for (const p of FORMERLY_PUBLIC) {
        const r = await call(p);
        expect(r.status, p).toBe(307);
        expect(r.headers.get("cache-control"), p).toBe("no-store");
        const loc = new URL(r.headers.get("location")!);
        expect(loc.pathname, p).toBe("/login");
        expect(loc.searchParams.get("next"), p).toBe(p);
        expect(await r.text(), p).toBe("");
      }
    });

    it("G45: the old single-pair exchange-rate URLs are permanent redirects to /forex in next.config (before the proxy), and are no longer routes", async () => {
      const nextConfig = (await import("../../next.config")).default;
      const all = await nextConfig.redirects!();
      for (const p of FOREX_REDIRECTED) {
        const r = all.find((x) => x.source === p);
        expect(r, p).toMatchObject({ statusCode: 308 });
        expect(r!.destination, p).toMatch(/^\/forex\?pair=[a-z]{3}-pkr$/);
        expect(decideAccess(p).action, p).toBe("not-found");
      }
      expect(decideAccess("/forex")).toMatchObject({ action: "allow", kind: "public-page" });
    });

    it("keeps the legal pages and the Overview open, and a protected page never redirects to itself or to a sign-in page", async () => {
      for (const p of ["/privacy", "/terms", "/overview"]) expect(isPassThrough(await call(p)), p).toBe(true);
      for (const p of ["/login", "/signup", "/forgot-password", "/reset-password"]) {
        const r = await call(p);
        expect(isPassThrough(r), p).toBe(true);
        expect(r.headers.get("location"), p).toBeNull();
      }
    });

    it("answers a protected page with a destination that is always a path on this site, whatever the request carries", async () => {
      for (const p of ["/inflation-rate-pakistan?next=https://evil.example", "/budget?redirect=//evil.example", "/pakistan-kibor-rates?x=%0d%0aLocation:%20https://evil.example", "/budget//x"]) {
        const r = await call(p);
        const loc = new URL(r.headers.get("location") ?? "http://none.invalid");
        expect(loc.origin, p).toBe("http://localhost:3000"); // the request's own origin (what `call` sends): the redirect never leaves it
        expect(loc.pathname, p).toBe("/login");
        const next = loc.searchParams.get("next");
        expect(next === null || (next.startsWith("/") && !next.startsWith("//")), p).toBe(true);
      }
    });

    it("gets 401 JSON (not a redirect, not data) from a protected data route, calendar feed or file", async () => {
      for (const p of ["/api/datasets/sbp-policy-rate", "/api/datasets/all", "/api/comparisons/series?a=1&b=2", "/api/subscribers/subscribe", "/economic-calendar/feed.ics", "/economic-calendar/event/x/ics", "/research-datasets/pakistan-30-year/Pakistan_Macroeconomic_Data_30_Years_v2.csv"]) {
        const r = await call(p);
        expect(r.status, p).toBe(401);
        expect(r.headers.get("content-type"), p).toMatch(/application\/json/);
        expect(await r.json(), p).toEqual({ error: "login_required" });
        expect(r.headers.get("cache-control")).toBe("no-store");
        expect(r.headers.get("location")).toBeNull();
      }
    });

    it("answers 404 for a malformed path", async () => {
      const r = await call("/%E0%A4%A");
      expect(r.status).toBe(404);
    });

    it("answers a real 404 page (not a sign-in redirect) for a path that matches no route, and echoes nothing from the request", async () => {
      for (const p of ["/a-page-added-next-year", "/auth/other", "/kse-100-index-<script>", "/overview/x?q=<b>"]) {
        const r = await call(p);
        expect(r.status, p).toBe(404);
        expect(r.headers.get("location"), p).toBeNull();
        expect(r.headers.get("content-type"), p).toMatch(/text\/html/);
        expect(r.headers.get("x-robots-tag"), p).toBe("noindex");
        const body = await r.text();
        expect(body, p).toContain("This page doesn");
        expect(body, p).not.toMatch(/<script|kse|a-page-added|<b>/i);
      }
    });

    it("never calls Supabase (anonymous traffic cannot be used to hammer the auth server)", async () => {
      for (const p of ["/overview", "/budget", "/api/datasets/x", "/api/cron/weekly-intelligence", "/api/assistant", "/login"]) await call(p);
      expect(auth.calls).toBe(0);
    });

    it("lets the self-authenticating server routes, the assistant and the e-mail links through (their own code decides)", async () => {
      for (const p of ["/api/cron/weekly-intelligence", "/api/admin/health", "/api/revalidate-fx", "/api/webhooks/resend", "/api/assistant", "/api/assistant/translate", "/api/subscribers/verify?token=t", "/api/subscribers/unsubscribe?token=t", "/auth/callback?code=c"]) {
        expect(isPassThrough(await call(p)), p).toBe(true);
      }
    });
  });

  describe("a member (a session Supabase accepts)", () => {
    it("opens protected pages and data routes", async () => {
      auth.user = { id: "u1", email: "member@example.test" };
      for (const p of ["/budget", "/comparisons", "/macro-intelligence", "/download-datasets", "/economic-calendar", "/decision-support-lab/loan-emi", "/api/datasets/sbp-policy-rate", "/api/comparisons/series", "/economic-calendar/feed.ics"]) {
        const r = await call(p, { headers: asMember });
        expect(isPassThrough(r), p).toBe(true);
      }
      expect(auth.calls).toBeGreaterThan(0);
    });

    it("is redirected from /home to / as well, without a Supabase call; / itself opens for a member like any public page", async () => {
      auth.user = { id: "u1" };
      const r = await call("/home", { headers: asMember });
      expect(r.status).toBe(308);
      expect(new URL(r.headers.get("location")!).pathname).toBe("/");
      expect(auth.calls).toBe(0);
      const root = await call("/", { headers: asMember });
      expect(isPassThrough(root)).toBe(true);
      expect(root.headers.get("location")).toBeNull();
    });

    it("gets a members-only page or data route marked private and uncacheable (no shared cache or back/forward cache may keep it), and the open pages keep their own caching", async () => {
      auth.user = { id: "u1" };
      for (const p of ["/inflation-rate-pakistan", "/budget", "/api/datasets/sbp-policy-rate", "/economic-calendar/feed.ics", "/research-datasets/pakistan-30-year/Pakistan_Macroeconomic_Data_30_Years_v2.csv"]) {
        const r = await call(p, { headers: asMember });
        expect(isPassThrough(r), p).toBe(true);
        expect(r.headers.get("cache-control"), p).toBe("private, no-store, max-age=0");
      }
      for (const p of ["/overview", "/privacy", "/login"]) {
        const r = await call(p, { headers: asMember });
        expect(r.headers.get("cache-control"), p).toBeNull();
      }
    });

    it("has the session refreshed on the open pages too, without being blocked", async () => {
      auth.user = { id: "u1" };
      expect(isPassThrough(await call("/overview", { headers: asMember }))).toBe(true);
      expect(auth.calls).toBe(1);
    });

    it("does not call Supabase for machine routes even with a cookie", async () => {
      auth.user = { id: "u1" };
      await call("/api/cron/weekly-intelligence", { headers: asMember });
      await call("/api/assistant", { headers: asMember });
      expect(auth.calls).toBe(0);
    });
  });

  describe("an invalid session gets nothing (the gate fails closed)", () => {
    it("a cookie that Supabase does not accept (forged, expired, revoked) is a guest", async () => {
      auth.user = null;
      for (const p of ["/budget", "/comparisons", "/download-datasets"]) {
        const r = await call(p, { headers: asMember });
        expect(r.status, p).toBe(307);
        expect(new URL(r.headers.get("location")!).pathname).toBe("/login");
      }
      expect((await call("/api/datasets/x", { headers: asMember })).status).toBe(401);
      expect(auth.calls).toBeGreaterThan(0);
    });

    it("if Supabase cannot be reached, a protected page stays closed and an open page still opens", async () => {
      auth.throws = true;
      expect((await call("/budget", { headers: asMember })).status).toBe(307);
      expect((await call("/api/datasets/x", { headers: asMember })).status).toBe(401);
      expect(isPassThrough(await call("/overview", { headers: asMember }))).toBe(true);
    });

    it("an empty or unrelated cookie is not a session", async () => {
      for (const cookie of ["sb-abcdefghijklmnopqrst-auth-token=", "other=1", "sb-x-something-else=abc", "peic_after_auth=/budget"]) {
        expect((await call("/budget", { headers: { cookie } })).status, cookie).toBe(307);
      }
      expect(auth.calls).toBe(0);
    });

    it("chunked session cookies (sb-…-auth-token.0) count as a session", async () => {
      auth.user = { id: "u1" };
      const r = await call("/budget", { headers: { cookie: "sb-abcdefghijklmnopqrst-auth-token.0=chunk0; sb-abcdefghijklmnopqrst-auth-token.1=chunk1" } });
      expect(isPassThrough(r)).toBe(true);
    });
  });

  describe("credentials and framework headers grant nothing to a guest", () => {
    const protectedPages = ["/budget", "/comparisons", "/macro-intelligence", "/download-datasets", "/decision-support-lab", "/settings/preferences", "/economic-calendar", "/decision-support-lab/loan-emi"];

    it("an Authorization header, an API key, the cron secret or a Vercel-cron user agent does not open a page or a data route", async () => {
      const credentialHeaders: Record<string, string>[] = [{ authorization: "Bearer anything" }, { "x-api-key": "k" }, { authorization: "Bearer cron-secret-value" }, { "x-vercel-cron": "1", "user-agent": "vercel-cron/1.0" }];
      for (const headers of credentialHeaders) {
        for (const p of protectedPages.slice(0, 4)) expect((await call(p, { headers })).status, `${JSON.stringify(headers)} ${p}`).toBe(307);
        for (const p of ["/api/datasets/sbp-policy-rate", "/api/comparisons/series"]) expect((await call(p, { headers })).status, `${JSON.stringify(headers)} ${p}`).toBe(401);
      }
    });

    it("framework-internal request headers (RSC, prefetch, data, middleware) do not bypass it", async () => {
      const variants: Record<string, string>[] = [
        { rsc: "1" },
        { rsc: "1", "next-router-prefetch": "1", "next-router-segment-prefetch": "/budget" },
        { "next-url": "/overview", rsc: "1" },
        { "x-nextjs-data": "1" },
        { "x-middleware-prefetch": "1" },
        { "x-middleware-subrequest": "src/middleware" },
        { "x-middleware-subrequest": "proxy:proxy:proxy:proxy:proxy" },
        { "x-forwarded-host": "www.pakeconintel.com", "x-forwarded-proto": "https" },
        { "x-original-url": "/overview", "x-rewrite-url": "/overview" },
      ];
      for (const headers of variants) {
        for (const p of ["/budget", "/comparisons?_rsc=abc123", "/budget.rsc"]) {
          const r = await call(p, { headers });
          expect(r.status, `${JSON.stringify(headers)} ${p}`).toBeGreaterThanOrEqual(307);
          expect(r.headers.get("x-middleware-next"), `${JSON.stringify(headers)} ${p}`).not.toBe("1");
        }
      }
    });

    it("a query string or path trick cannot make a protected page look like the Overview", async () => {
      for (const p of ["/budget?next=/overview", "/budget?/overview", "/budget;/overview", "/budget/overview", "/overview/../budget", "/budget%2foverview", "/Overview", "/overview/x"]) {
        const r = await call(p);
        expect(r.headers.get("x-middleware-next"), p).not.toBe("1");
      }
    });
  });

  describe("the sign-in destination cannot be used to leave the site through the proxy", () => {
    it("the redirect parameter is always a relative path on this site", async () => {
      for (const p of ["/budget", "//budget", "/budget?next=https://evil.example", "/budget/%2e%2e/%2e%2e"]) {
        const r = await call(p);
        if (r.status !== 307) continue;
        const loc = new URL(r.headers.get("location")!);
        expect(loc.origin, p).toBe("http://localhost:3000");
        // a path that resolves to the site root ("/budget/%2e%2e/%2e%2e") is the root redirect, not a sign-in redirect
        expect(["/login", "/overview"], p).toContain(loc.pathname);
      }
    });
  });
});

describe("the reviewed route inventory", () => {
  // 106 since the stock-market page (/pakistan-stock-market) was removed (docs/stock-market-feature-removal-report.md); 108 with /privacy and /terms;
  // 109 pages / 24 handlers with the members-only Public Debt Tracker (/debt-tracker, /api/debt/overview, /api/debt/history).
  // 106 pages (G45): the four single-pair exchange-rate pages were replaced by the one public /forex page.
  it("is 106 pages and 24 route handlers; a new route needs a session by default and shows up here", () => {
    // If this fails you added or removed a route: confirm it is protected (or deliberately open) in accessPolicy.ts, then update these numbers.
    expect(PAGES.length).toBe(106);
    expect(HANDLERS.length).toBe(24);
    expect(ROUTES.length).toBe(130);
  });
});

// ── SEO Stage 2 (Option A): the public economic-information pages ──
describe("the public economic-information allow-list", () => {
  it("every listed path is a real page (no dead entry can open a future route by accident)", () => {
    const pages = new Set(PAGES.map((p) => p.url));
    for (const p of PUBLIC_CONTENT_PATHS) expect(pages.has(p), p).toBe(true);
  });

  it("contains exact paths only, none of which belongs to a members-only family", () => {
    const MEMBER_FAMILIES = ["/api", "/admin", "/settings", "/subscriptions", "/decision-support-lab", "/download-datasets", "/research-datasets", "/academy", "/workshop",
      "/macro-intelligence", "/comparisons", "/budget", "/provincial-budget", "/economic-calendar", "/gdp-breakdown-workshop", "/tools", "/auth"];
    for (const p of PUBLIC_CONTENT_PATHS) {
      expect(p, p).toMatch(/^\/[a-z0-9-]+$/);
      for (const fam of MEMBER_FAMILIES) expect(p === fam || p.startsWith(`${fam}/`), `${p} vs ${fam}`).toBe(false);
    }
  });

  it("a page below a public page is still members-only (no prefix opening)", () => {
    // No route exists below these pages, so the proxy answers 404; the point is that a public prefix never opens anything below it.
    expect(decide("/pakistan-interest-rate/x")).toEqual(NOT_FOUND);
    expect(decide("/pakistan-government-debt/export")).toEqual(NOT_FOUND);
    expect(decide("/budget/where-does-tax-money-go")).toEqual(MEMBERS_PAGE);
  });

  it("data, download and research-file routes stay members-only (401 for a guest, not a page)", () => {
    for (const p of ["/api/datasets/sbp-policy-rate", "/api/datasets/x", "/research-datasets/pakistan-30-year/Pakistan_Macroeconomic_Data_30_Years_v2.xlsx", "/research-datasets/pakistan-m2-interest-rates/Pakistan_M2_Interest_Rates_Combined_v1.csv"]) {
      expect(decide(p), p).toEqual({ action: "members", surface: "api" });
    }
    // A file name that does not exist under public/ is a 404, never opened.
    expect(decide("/research-datasets/pakistan-30-year/x.csv")).toEqual(NOT_FOUND);
  });

  it("there is no crawler-specific rule: neither the policy nor the proxy looks at the user agent", () => {
    for (const f of ["src/lib/accessPolicy.ts", "src/proxy.ts", "src/lib/supabase/proxy.ts"]) {
      const src = fs.readFileSync(path.resolve(f), "utf8");
      expect(src, f).not.toMatch(/user-agent|userAgent|isBot|headers\.get\(["']user/i);
    }
  });
});
