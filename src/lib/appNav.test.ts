// PEIC redesign Phase 2 — the navigation registry is the one place a broken
// or placeholder link could enter the shell, so these tests check it against
// the real filesystem and the real access-control rules rather than trusting
// the hand-written list.

import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  APP_NAV,
  FEATURED_LABS,
  INDICATOR_GROUPS,
  INDICATOR_HUB_SLUGS,
  OVERVIEW_SECTIONS,
  activeSectionAt,
  allNavLinks,
  ariaCurrentFor,
  hrefPath,
  matchNavHref,
  resolveActiveNav,
  shortIndicatorLabel,
} from "./appNav";
import { SEO_PAGES } from "./seoConfig";
import { PUBLIC_CONTENT_PATHS } from "./accessPolicy";
import { isProtectedPath } from "./protectedSections";
import { COMPARISON_GROUPS } from "./comparisons/comparisonRegistry";

const SRC = path.resolve(__dirname, "..");
const APP = path.join(SRC, "app");

function pageExists(routePath: string): boolean {
  return fs.existsSync(path.join(APP, routePath, "page.tsx"));
}

/** Every `id="…"` literal in the app and components source — the possible in-page anchor targets. */
function collectDomIds(): Set<string> {
  const ids = new Set<string>();
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.tsx$/.test(entry.name) && !/\.test\.tsx$/.test(entry.name)) {
        for (const m of fs.readFileSync(full, "utf8").matchAll(/\bid="([a-z0-9-]+)"/g)) ids.add(m[1]);
      }
    }
  };
  walk(path.join(SRC, "app"));
  walk(path.join(SRC, "components"));
  // G45: the comparisons workspace renders one section per group with a templated id (`comparisons-${group.id}`); the External Sector lab links to one.
  const workspace = fs.readFileSync(path.join(SRC, "components", "comparisons", "ComparisonWorkspace.tsx"), "utf8");
  if (workspace.includes("id={`comparisons-${group.id}`}")) for (const g of COMPARISON_GROUPS) ids.add(`comparisons-${g.id}`);
  return ids;
}

describe("registry integrity — no placeholder links", () => {
  const links = allNavLinks();

  it("every destination is a page that exists under src/app", () => {
    const missing = links.map((l) => hrefPath(l.href)).filter((p) => !pageExists(p));
    expect(missing).toEqual([]);
  });

  it("does not link to routes reserved for a later phase", () => {
    for (const reserved of ["/markets", "/news", "/indicators", "/countries"]) {
      expect(links.some((l) => hrefPath(l.href) === reserved), reserved).toBe(false);
      expect(pageExists(reserved), `${reserved} should not exist yet`).toBe(false);
    }
  });

  it("every #anchor points at an id that is actually rendered somewhere", () => {
    const ids = collectDomIds();
    const anchors = links.filter((l) => l.href.includes("#")).map((l) => l.href.split("#")[1]);
    expect(anchors.length).toBeGreaterThan(0);
    expect(anchors.filter((a) => !ids.has(a))).toEqual([]);
  });

  it("link ids and hrefs are unique, so active-state resolution is unambiguous", () => {
    const ids = links.map((l) => l.id);
    // G45: a featured-lab card may repeat a destination that also has a regular entry (resolveActiveNav prefers the regular one), so hrefs are unique
    // among the regular links only.
    const hrefs = links.filter((l) => !FEATURED_LABS.includes(l)).map((l) => l.href);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(hrefs).size).toBe(hrefs.length);
    const topIds = APP_NAV.map((e) => e.id);
    expect(new Set(topIds).size).toBe(topIds.length);
  });

  it("every link has a label source", () => {
    for (const l of links) expect(Boolean(l.labelKey || l.label), l.id).toBe(true);
  });

  it("covers every indicator page in SEO_PAGES exactly once (hub pages via the footer); no indicator is left out of the menu", () => {
    const listed = INDICATOR_GROUPS.flatMap((g) => g.items)
      .filter((i) => i.kind === "link")
      .map((i) => (i.kind === "link" ? hrefPath(i.href).slice(1) : ""));
    for (const page of SEO_PAGES) {
      if ((INDICATOR_HUB_SLUGS as readonly string[]).includes(page.slug)) continue;
      expect(listed.filter((s) => s === page.slug), page.slug).toHaveLength(1);
    }
  });

  it("has the approved top-level order", () => {
    expect(APP_NAV.map((e) => e.id)).toEqual(["overview", "indicators", "markets", "calendar", "news", "research", "tools"]);
  });
});

// G.21: the owner's rule is explicit — no existing dashboard, indicator, workshop, explainer or analytical tool is removed from the navigation because a visitor
// is signed out (or for any other reason). Five entries had been taken out by two earlier "consolidation" edits; they are back, at their original positions.
describe("nothing is missing from the navigation (G.21)", () => {
  const all = allNavLinks().map((l) => hrefPath(l.href));
  const group = (id: string) => (INDICATOR_GROUPS.find((g) => g.id === id)?.items ?? []).filter((i) => i.kind === "link").map((i) => (i.kind === "link" ? i.href : ""));

  // SEO Stage 2: the SPI Index page was consolidated into Weekly (SPI) with a 301 (src/lib/seoRedirects.ts); its content lives on that page now.
  it("the Prices menu lists Inflation Rate, Core Inflation, Food Inflation, Wholesale (WPI) and Weekly (SPI), in that order", () => {
    expect(group("prices")).toEqual([
      "/inflation-rate-pakistan", "/pakistan-core-inflation", "/pakistan-food-inflation", "/pakistan-wholesale-inflation", "/weekly-inflation-pakistan",
    ]);
  });

  it("the Fiscal menu lists Fiscal Deficit, Government Debt, Public Debt Tracker, Where Does the Tax Money Go? and Debt Servicing vs Defence", () => {
    expect(group("fiscal")).toEqual(["/pakistan-fiscal-deficit", "/pakistan-government-debt", "/debt-tracker", "/budget/where-does-tax-money-go", "/budget/debt-servicing-vs-defence"]);
  });

  it("the Global Markets menu ends with the Fed Funds Rate", () => {
    const g = group("global-markets");
    expect(g[g.length - 1]).toBe("/fed-funds-rate");
    expect(g).toEqual([
      "/gold-price-pakistan", "/silver-price-pakistan", "/wti-crude-oil-price", "/brent-crude-oil-price", "/natural-gas-price", "/us-dollar-index", "/us-10-year-treasury-yield", "/fed-funds-rate",
    ]);
  });

  it("every one of the five restored entries is in the navigation, and its page exists", () => {
    for (const href of ["/pakistan-core-inflation", "/pakistan-food-inflation", "/fed-funds-rate", "/budget/where-does-tax-money-go", "/budget/debt-servicing-vs-defence"]) {
      expect(all, href).toContain(href);
      expect(pageExists(hrefPath(href)), href).toBe(true);
    }
  });

  it("the workshops that were once said to replace them are still there too", () => {
    for (const href of ["/pakistan-interest-rate", "/budget", "/pakistan-bond-yields", "/inflation-rate-pakistan", "/pakistan-fiscal-deficit"]) expect(all, href).toContain(href);
  });

  it("the navigation never hides an entry by access state: the registry has no consolidation or access filter any more", () => {
    const source = fs.readFileSync(path.join(SRC, "lib", "appNav.ts"), "utf8");
    expect(source).not.toMatch(/CONSOLIDATED_INTO|PUBLIC_APP_NAV|filterNavForAccess|isPublicPagePath/);
  });

  it("every page in SEO_PAGES has a menu entry (hubs through the footer), so no indicator is reachable only by typing its address", () => {
    for (const page of SEO_PAGES) {
      if ((INDICATOR_HUB_SLUGS as readonly string[]).includes(page.slug)) continue;
      expect(all, page.slug).toContain(`/${page.slug}`);
    }
  });
});

describe("/overview 'On this page' sections (Phase 2.1)", () => {
  it("every section id is actually rendered somewhere in source", () => {
    const ids = collectDomIds();
    expect(OVERVIEW_SECTIONS.map((s) => s.id).filter((id) => !ids.has(id))).toEqual([]);
  });

  it("indexes the redesigned homepage's own sections (Phase 5 consolidation)", () => {
    // The legacy per-indicator anchors were removed from /overview when the
    // homepage was consolidated; indexing them would produce dead links.
    const ours = OVERVIEW_SECTIONS.map((s) => s.id);
    expect(ours.every((id) => id.startsWith("home-"))).toBe(true);
    expect(ours).toContain("home-markets");
    expect(ours).toContain("home-indicators");
    for (const relocated of ["gdp", "reserves", "inflation", "health-score", "risk-intelligence", "macro-snapshot"]) {
      expect(ours, relocated).not.toContain(relocated);
    }
  });

  it("ids are unique", () => {
    const ids = OVERVIEW_SECTIONS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  describe("activeSectionAt", () => {
    const pos = [
      { id: "overview", top: -2000 },
      { id: "gdp", top: -300 },
      { id: "reserves", top: 120 },
      { id: "inflation", top: 900 },
    ];
    it("the last section whose top has passed the probe line wins", () => expect(activeSectionAt(pos, 150)).toBe("reserves"));
    it("a section exactly at the line counts", () => expect(activeSectionAt(pos, 120)).toBe("reserves"));
    it("a tall section stays active while its top is above the line", () => expect(activeSectionAt(pos, 100)).toBe("gdp"));
    it("nothing above the first section", () => expect(activeSectionAt([{ id: "overview", top: 400 }], 150)).toBeNull());
    it("empty input", () => expect(activeSectionAt([], 150)).toBeNull());
  });
});

describe("access rules come from isProtectedPath, not the registry", () => {
  const byId = new Map(allNavLinks().map((l) => [l.id, l]));
  const isProtected = (id: string) => isProtectedPath(hrefPath(byId.get(id)!.href));

  it("premium destinations are protected", () => {
    for (const id of ["calendar", "comparisons", "budget", "provincial-budget", "email-alerts"]) expect(isProtected(id), id).toBe(true);
  });

  it("only the Overview, the landing page and the legal pages are open; every indicator, workshop, tool and research destination needs a sign-in (G.24)", () => {
    expect(isProtected("overview")).toBe(false);
    for (const id of ["ind-inflation-rate-pakistan", "decision-lab", "academy", "macro-intelligence", "gdp-sector-composition"]) {
      expect(isProtected(id), id).toBe(true);
    }
    const open = allNavLinks().filter((l) => !isProtectedPath(hrefPath(l.href))).map((l) => hrefPath(l.href));
    // open: the landing page ("/", G.44: Back to site links straight to it), the Overview and the legal pages, nothing else
    for (const p of open) expect(["/", "/overview", ...PUBLIC_CONTENT_PATHS], p).toContain(p);
    expect(open).not.toContain("/home");
  });
});

describe("shortIndicatorLabel", () => {
  it("drops the implied country, nothing else", () => {
    expect(shortIndicatorLabel("Pakistan Inflation Rate")).toBe("Inflation Rate");
    expect(shortIndicatorLabel("Gold Price in Pakistan")).toBe("Gold Price");
    expect(shortIndicatorLabel("FDI in Pakistan")).toBe("FDI");
    expect(shortIndicatorLabel("USD to PKR Exchange Rate")).toBe("USD to PKR Exchange Rate");
    expect(shortIndicatorLabel("US Fed Funds Rate")).toBe("US Fed Funds Rate");
  });
});

describe("matchNavHref", () => {
  it("exact page", () => expect(matchNavHref("/academy", "/academy")).toBe("page"));
  it("nested route counts as its section", () => expect(matchNavHref("/academy/glossary/inflation", "/academy")).toBe("section"));
  it("a shared prefix that is not a path segment does not match", () => expect(matchNavHref("/budgeting", "/budget")).toBeNull());
  it("hash links are never the current page", () => expect(matchNavHref("/overview", "/overview#global-markets")).toBeNull());
  it("query strings are ignored", () => expect(matchNavHref("/academy", "/academy?tab=paths")).toBe("page"));
  it("unrelated or unknown paths", () => {
    expect(matchNavHref("/login", "/academy")).toBeNull();
    expect(matchNavHref(null, "/academy")).toBeNull();
  });
});

describe("resolveActiveNav", () => {
  const cases: [string, string | null, string | null, "page" | "section" | null][] = [
    ["/overview", "overview", "overview", "page"],
    ["/inflation-rate-pakistan", "indicators", "ind-inflation-rate-pakistan", "page"],
    ["/pakistan-kibor-rates", "indicators", "ind-pakistan-kibor-rates", "page"],
    ["/economic-calendar", "calendar", "calendar", "page"],
    ["/economic-calendar/archive", "calendar", "calendar", "section"],
    ["/macro-intelligence", "research", "macro-intelligence", "page"],
    ["/budget", "research", "budget", "page"],
    // G.21: the budget explainers, the Fed Funds Rate and Core / Food Inflation have their own menu entries again.
    ["/budget/where-does-tax-money-go", "indicators", "budget-tax-money", "page"],
    ["/budget/debt-servicing-vs-defence", "indicators", "budget-debt-vs-defence", "page"],
    ["/fed-funds-rate", "indicators", "ind-fed-funds-rate", "page"],
    ["/pakistan-core-inflation", "indicators", "ind-pakistan-core-inflation", "page"],
    ["/pakistan-food-inflation", "indicators", "ind-pakistan-food-inflation", "page"],
    ["/budget/health", "research", "budget", "section"],
    ["/comparisons/gdp-sector-composition", "indicators", "gdp-sector-composition", "page"],
    ["/comparisons/exports-vs-imports", "research", "comparisons", "section"],
    ["/academy/glossary", "tools", "academy", "section"],
    ["/decision-support-lab/loan-emi", "tools", "decision-lab", "section"],
    ["/login", null, null, null],
    // G.44: "Back to site" links to "/" itself, so "/" resolves to it. Harmless: "/" renders the marketing header, never the app menu (ConditionalAppChrome).
    ["/", "tools", "back-to-site", "page"],
  ];
  for (const [pathname, topId, linkId, match] of cases) {
    it(`${pathname} -> ${topId ?? "nothing"}`, () => {
      expect(resolveActiveNav(pathname)).toEqual({ topId, linkId, match });
    });
  }

  it("ariaCurrentFor: page for the exact page, true for a parent section, undefined otherwise", () => {
    expect(ariaCurrentFor(resolveActiveNav("/academy"), "academy")).toBe("page");
    expect(ariaCurrentFor(resolveActiveNav("/academy/glossary"), "academy")).toBe("true");
    expect(ariaCurrentFor(resolveActiveNav("/academy"), "workshop")).toBeUndefined();
  });
});

// G45: the featured labs at the top of the Indicators menu.
describe("featured PEIC labs (G45)", () => {
  it("are six real destinations, each with an icon and a one-sentence description", () => {
    expect(FEATURED_LABS.map((l) => l.label)).toEqual([
      "Inflation Intelligence",
      "Forex Intelligence",
      "Budget Tracker",
      "Public Debt Tracker",
      "Monetary & Rates Intelligence",
      "External Sector Intelligence",
    ]);
    for (const l of FEATURED_LABS) {
      expect(pageExists(hrefPath(l.href)), l.href).toBe(true);
      expect(l.icon, l.id).toBeTruthy();
      expect(l.description?.length ?? 0, l.id).toBeGreaterThan(20);
    }
  });

  it("only Forex Intelligence is open to everyone; the other labs need a free account", () => {
    expect(FEATURED_LABS.filter((l) => !isProtectedPath(hrefPath(l.href))).map((l) => l.href)).toEqual(["/forex"]);
  });

  it("the Indicators menu carries them, and the four single-pair shortcuts are gone in favour of one Forex entry", () => {
    const menu = APP_NAV.find((e) => e.id === "indicators");
    expect(menu?.kind === "menu" && menu.featured?.items).toEqual(FEATURED_LABS);
    const external = INDICATOR_GROUPS.find((g) => g.id === "external")!;
    const hrefs = external.items.flatMap((i) => (i.kind === "link" ? [i.href] : []));
    expect(hrefs.filter((h) => h === "/forex")).toHaveLength(1);
    for (const old of ["/usd-pkr-exchange-rate", "/eur-to-pkr-exchange-rate", "/gbp-to-pkr-exchange-rate", "/sar-to-pkr-exchange-rate"]) {
      expect(allNavLinks().some((l) => hrefPath(l.href) === old), old).toBe(false);
    }
  });

  it("a page reached from a featured card still highlights its regular menu entry", () => {
    expect(resolveActiveNav("/budget")).toMatchObject({ topId: "research", linkId: "budget" });
    expect(resolveActiveNav("/forex")).toMatchObject({ topId: "indicators", linkId: "ind-forex" });
    expect(resolveActiveNav("/debt-tracker")).toMatchObject({ topId: "indicators", linkId: "debt-tracker" });
  });
});
