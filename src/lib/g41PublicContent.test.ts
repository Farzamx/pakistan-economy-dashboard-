// G.41 (17 Dec 2026, owner-approved): three information pages are public again (/pakistan-government-debt, /methodology, /about), the Overview's FAQ says
// truthfully what is public, and breadcrumb structured data no longer names the site root (which redirects to the Overview). These tests pin the scope:
// exactly those three pages changed access, the interactive Debt Tracker and its two APIs stay members-only, and nothing from the tracker reaches the public
// government debt page, its metadata or its JSON-LD.
import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { decideAccess, isPublicUrl, PUBLIC_CONTENT_PATHS, PUBLIC_PAGE_PATHS, requiresLogin } from "./accessPolicy";
import { BREADCRUMB_HOME_ITEM, indicatorJsonLd } from "./seoStructuredData";
import { SITE_URL } from "./seoConfig";
import sitemap from "@/app/sitemap";
import robots from "@/app/robots";
import GovernmentDebtPage, { metadata as debtMetadata } from "@/app/pakistan-government-debt/page";
import { metadata as methodologyMetadata } from "@/app/methodology/page";
import { metadata as aboutMetadata } from "@/app/about/page";
import { OVERVIEW_FAQ } from "@/components/home/OverviewAbout";

// next/font/google only runs inside the Next compiler; the metadata under test does not depend on the fonts.
vi.mock("@/lib/marketingFonts", () => ({ marketingFontVariables: "" }));

const SRC = path.resolve(__dirname, "..");
const read = (rel: string) => fs.readFileSync(path.join(SRC, rel), "utf8");
const RESTORED = ["/pakistan-government-debt", "/methodology", "/about"] as const;
const PUBLIC_ALLOW = { action: "allow", kind: "public-page", session: "refresh" };

describe("G.41 access scope", () => {
  it("the public content pages are exactly the legal pages plus the three restored pages, and the Overview is still the only primary public page", () => {
    expect([...PUBLIC_CONTENT_PATHS].sort()).toEqual(["/about", "/methodology", "/pakistan-government-debt", "/privacy", "/terms"]);
    // G.44: the landing page "/" is public again, next to the Overview.
    expect([...PUBLIC_PAGE_PATHS].sort()).toEqual(["/", "/overview"]);
  });

  it("each restored page is open to a guest by exact path only: no sub-path, case variant or look-alike is opened", () => {
    for (const p of RESTORED) {
      expect(decideAccess(p), p).toEqual(PUBLIC_ALLOW);
      expect(decideAccess(`${p}/`), `${p}/`).toEqual(PUBLIC_ALLOW); // the same page, normalised
      expect(requiresLogin(p), p).toBe(false);
      for (const v of [`${p}/x`, `${p}/export`, p.toUpperCase(), `${p}-x`, `${p}.json`, `${p}.rsc`]) expect(decideAccess(v).action, v).not.toBe("allow");
    }
  });

  it("the interactive Debt Tracker and both debt APIs stay members-only (page: sign-in redirect; APIs: 401)", () => {
    expect(decideAccess("/debt-tracker")).toEqual({ action: "members", surface: "page" });
    expect(requiresLogin("/debt-tracker")).toBe(true);
    for (const api of ["/api/debt/overview", "/api/debt/history"]) expect(decideAccess(api), api).toEqual({ action: "members", surface: "api" });
    expect(isPublicUrl(`${SITE_URL}/debt-tracker`)).toBe(false);
  });

  it("the indicator pages and the other trust pages are still members-only", () => {
    for (const p of ["/pakistan-external-debt", "/pakistan-fiscal-deficit", "/inflation-rate-pakistan", "/foreign-exchange-reserves-pakistan", "/pakistan-kibor-rates", "/contact", "/site-map", "/budget/debt-servicing-vs-defence"]) {
      expect(decideAccess(p), p).toEqual({ action: "members", surface: "page" });
    }
    expect(decideAccess("/")).toEqual(PUBLIC_ALLOW); // G.44
    expect(decideAccess("/home").action).toBe("redirect");
  });
});

/** Every file a page imports (relative and "@/" imports), to prove what code and data can reach its HTML. */
function importTree(entry: string): Set<string> {
  const seen = new Set<string>();
  const stack = [entry];
  while (stack.length) {
    const f = stack.pop()!;
    if (seen.has(f)) continue;
    seen.add(f);
    for (const m of fs.readFileSync(f, "utf8").matchAll(/from\s+["']([^"']+)["']/g)) {
      const spec = m[1];
      if (!spec.startsWith("@/") && !spec.startsWith(".")) continue;
      const base = spec.startsWith("@/") ? path.join(SRC, spec.slice(2)) : path.resolve(path.dirname(f), spec);
      for (const e of ["", ".tsx", ".ts", "/index.tsx", "/index.ts"]) {
        const c = base + e;
        if (fs.existsSync(c) && fs.statSync(c).isFile()) {
          stack.push(c);
          break;
        }
      }
    }
  }
  return seen;
}

describe("the public government debt page exposes no member data", () => {
  const tree = [...importTree(path.join(SRC, "app", "pakistan-government-debt", "page.tsx"))].map((f) => path.relative(SRC, f).replaceAll("\\", "/"));

  it("imports nothing from the Debt Tracker, its APIs, the session or any per-request reader", () => {
    expect(tree.filter((f) => f.startsWith("lib/debt/") || f.startsWith("components/debtTracker/") || f.startsWith("app/api/") || f.startsWith("app/debt-tracker/"))).toEqual([]);
    expect(tree.filter((f) => f.startsWith("lib/supabase/"))).toEqual([]);
    for (const f of tree) expect(read(f), f).not.toMatch(/from\s+["']next\/headers["']|\bcookies\(\)|\bheaders\(\)/);
  });

  it("its figures come only from the fixed, fingerprinted government-debt dataset", () => {
    expect(tree).toContain("data/governmentDebt.ts");
    expect(tree).toContain("lib/governmentDebt/dataset.ts");
  });

  const html = renderToStaticMarkup(createElement(GovernmentDebtPage));
  const ld = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));

  it("renders real content in the server HTML: the H1, the official tiles with dates, the sources and the tracker section", () => {
    expect(html).toMatch(/<h1[^>]*>Pakistan Government Debt<\/h1>/);
    expect(html).toMatch(/Gross public debt/);
    expect(html).toMatch(/State Bank of Pakistan/);
    expect(html).toMatch(/Ministry of Finance/);
    expect(html).toMatch(/Latest observation/);
    expect(html).toMatch(/id="debt-tracker"/);
    expect(html).toMatch(/id="official-derived-modelled"/);
  });

  it("introduces the tracker as members-only with a nofollow link to /debt-tracker, and calls its estimate not official", () => {
    expect(html).toMatch(/<a [^>]*href="\/debt-tracker"[^>]*rel="nofollow"|<a [^>]*rel="nofollow"[^>]*href="\/debt-tracker"/);
    expect(html).toMatch(/sign in required; accounts are free/);
    expect(html).toMatch(/not a figure published by the government/);
    expect(html).toMatch(/href="\/methodology"/);
  });

  it("shows no tracker estimate: no model id, no per-second or per-day pace, no counter wording beyond the explanation", () => {
    expect(html).not.toMatch(/pdt-trend|per second|a second|ratePer|estimatedNow|Estimated current public debt/i);
  });

  it("JSON-LD parses, describes only the page (FAQ, breadcrumb, dataset), names no tracker estimate, and its breadcrumb starts at the Overview", () => {
    expect(ld).toHaveLength(1);
    const graph = ld[0]["@graph"] as { "@type": string; itemListElement?: { item: string }[] }[];
    expect(graph.map((n) => n["@type"])).toEqual(["FAQPage", "BreadcrumbList", "Dataset"]);
    const crumbs = graph[1].itemListElement!.map((i) => i.item);
    expect(crumbs).toEqual([`${SITE_URL}/overview`, `${SITE_URL}/pakistan-government-debt`]);
    const text = JSON.stringify(ld);
    expect(text).not.toMatch(/nowcast|pdt-trend|debt-tracker|estimate of today|per second/i);
    expect(text).not.toMatch(/"(rating|aggregateRating|review)"/);
  });
});

describe("metadata of the three restored pages", () => {
  const cases = [
    ["/pakistan-government-debt", debtMetadata],
    ["/methodology", methodologyMetadata],
    ["/about", aboutMetadata],
  ] as const;

  it("each has a unique title and description, a self canonical on www, a matching og:url, and no noindex", () => {
    const titles = new Set<string>();
    const descriptions = new Set<string>();
    for (const [p, m] of cases) {
      expect(m.alternates?.canonical, p).toBe(`${SITE_URL}${p}`);
      expect((m.openGraph as { url?: string } | undefined)?.url, p).toBe(`${SITE_URL}${p}`);
      expect(m.robots, p).toBeUndefined(); // inherits the site default (index, follow); nothing sets noindex
      titles.add(String(m.title));
      descriptions.add(String(m.description));
      expect(String(m.description).length, p).toBeLessThanOrEqual(160);
      expect(`${m.title} ${m.description}`, p).not.toMatch(/live|real[- ]time/i);
    }
    expect(titles.size).toBe(3);
    expect(descriptions.size).toBe(3);
  });
});

describe("the Overview FAQ tells the truth about access, in the page and in its structured data", () => {
  const free = OVERVIEW_FAQ.find((f) => f.question === "Is the dashboard free?")!;

  it("no longer says the indicator pages are open to everyone", () => {
    expect(JSON.stringify(OVERVIEW_FAQ)).not.toMatch(/indicator pages are open to everyone/i);
    expect(free.answer).toMatch(/indicator pages[^.]*need a free account/);
    expect(free.answer).toMatch(/Public Debt Tracker/);
  });

  it("every page it calls open to everyone is open, and every page it says needs an account is gated", () => {
    expect(free.answer).toMatch(/overview, the Pakistan government debt page, the methodology and the about page are open to everyone/);
    for (const p of ["/overview", "/pakistan-government-debt", "/methodology", "/about"]) expect(requiresLogin(p), p).toBe(false);
    for (const p of ["/inflation-rate-pakistan", "/debt-tracker", "/decision-support-lab", "/download-datasets"]) expect(requiresLogin(p), p).toBe(true);
  });

  it("the visible accordion and the JSON-LD come from the same OVERVIEW_FAQ constant, so they cannot disagree", () => {
    expect(read("components/home/OverviewAbout.tsx")).toMatch(/<FaqAccordion items=\{\[\.\.\.OVERVIEW_FAQ\]\} \/>/);
    expect(read("app/overview/page.tsx")).toMatch(/indicatorJsonLd\(\{ title: "Pakistan Economy Dashboard", canonicalPath: "\/overview", faq: OVERVIEW_FAQ \}\)/);
  });

  it("the Overview links to the restored pages", () => {
    const s = read("components/home/OverviewAbout.tsx");
    for (const p of RESTORED) expect(s, p).toContain(`href="${p}"`);
  });
});

describe("breadcrumb structured data", () => {
  it("starts at the Overview, never at the redirecting site root", () => {
    expect(BREADCRUMB_HOME_ITEM.item).toBe(`${SITE_URL}/overview`);
    const g = indicatorJsonLd({ title: "Pakistan Inflation Rate", canonicalPath: "/inflation-rate-pakistan", faq: [] });
    const crumbs = (g["@graph"][1] as { itemListElement: { item: string }[] }).itemListElement.map((i) => i.item);
    expect(crumbs).toEqual([`${SITE_URL}/overview`, `${SITE_URL}/inflation-rate-pakistan`]);
  });

  it("the Overview's own graph has no breadcrumb trail (it would lead from the Overview to itself)", () => {
    const g = indicatorJsonLd({ title: "Pakistan Economy Dashboard", canonicalPath: "/overview", faq: [] });
    expect(g["@graph"].map((n) => (n as { "@type": string })["@type"])).toEqual(["FAQPage"]);
  });

  it("no shared page shell names the bare site root as a breadcrumb item any more", () => {
    for (const f of ["lib/seoStructuredData.ts", "components/seo/SeoPageLayout.tsx", "components/seo/DataPageShell.tsx"]) {
      expect(read(f), f).not.toMatch(/position: 1, name: "[^"]+", item: SITE_URL \}/);
    }
  });
});

describe("sitemap and robots after G.41", () => {
  it("the sitemap lists the landing page, the Overview, the legal pages and the three restored pages, each exactly once, and nothing else", async () => {
    const urls = (await sitemap()).map((e) => e.url);
    expect([...urls].sort()).toEqual(
      ["", "/about", "/methodology", "/overview", "/pakistan-government-debt", "/privacy", "/terms"].map((p) => `${SITE_URL}${p}`).sort(),
    );
    expect(new Set(urls).size).toBe(urls.length);
    for (const u of urls) expect(u, u).not.toMatch(/debt-tracker|\/api\/|\/login|\/signup/);
  });

  it("robots.txt blocks none of the restored pages and still keeps crawlers out of /api/ and /auth/", () => {
    const r = robots();
    const rules = JSON.stringify(r.rules);
    expect(rules).toContain("/api/");
    expect(rules).toContain("/auth/");
    for (const p of RESTORED) expect(rules, p).not.toContain(p);
  });
});
