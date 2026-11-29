// Stock-market removal (28 Nov 2026; docs/stock-market-feature-removal-report.md): PEIC no longer presents, fetches, stores, advertises, indexes or
// searches for stock-market information or proxy instruments (KSE-100, PSX, the US-listed Pakistan ETF NYSE: PAK). These tests keep it that way: each
// section fails if a removed feature, shortcut or data path comes back, under its old name or in a new place.

import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { decideAccess, requiresLogin, isPublicUrl, PUBLIC_CONTENT_PATHS, REMOVED_PAGE_PATHS } from "@/lib/accessPolicy";
import { APP_NAV, allNavLinks } from "@/lib/appNav";
import { SIDEBAR_NAV_GROUPS } from "@/lib/sidebarNav";
import { SITE_SEARCH_INDEX, rankedMatches } from "@/components/GlobalSearch";
import { SEO_PAGES, KPI_SEO_SLUG, RELATED_INDICATORS, SITE_URL } from "@/lib/seoConfig";
import { SEO_REDIRECTS } from "@/lib/seoRedirects";
import { CATEGORY_META, getCategoryMeta } from "@/lib/academy/registry";
import { isStockMarketQuery, isStockMarketHeadline } from "@/lib/stockMarketScope";
import { searchKnowledgeBase } from "@/lib/knowledgeBaseSearch";
import { KNOWLEDGE_BASE } from "@/data/knowledgeBase";
import { EXCLUDED_DATASETS } from "@/lib/datasets/datasetRegistry";
import { ASSET_CORRELATIONS, getRecommendedAllocation } from "@/lib/decisionSupportLab/investmentEngine";
import { withoutRemovedAssets } from "@/lib/decisionSupportLab/removedAssets";
import { SCENARIOS } from "@/components/investmentScenarioSimulator/scenarios";
import { SOURCE_CHAINS } from "@/lib/marketDataSources";
import { fullSitemap } from "@/app/sitemap";

const ROOT = join(__dirname, "..", "..");
const SRC = join(ROOT, "src");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

/** Named stock-market instruments, exchanges and the removed route. Generic words ("market", "index", "price", "shares") are deliberately absent. */
const NAMED = /kse[\s-]?100|\bkse\b|kse100|\bpsx\b|pakistan stock exchange|karachi stock exchange|nyse\s*:?\s*pak|\bpak[\s-]etf\b|pakistan etf|global x msci|msci pakistan|kmi[\s-]?30|pakistan-stock-market/i;

/** The search terms the removal must make return nothing. */
const SEARCH_TERMS = ["KSE-100", "KSE100", "PSX", "Pakistan Stock Exchange", "PAK ETF", "NYSE: PAK", "Stock market", "Equity market", "Stock indices", "Stock-market performance"];

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

describe("A. routes", () => {
  it("the stock-market page no longer exists", () => {
    expect(existsSync(join(SRC, "app", "pakistan-stock-market"))).toBe(false);
  });

  it("no app route (page or API) is a stock-market route", () => {
    const routes = walk(join(SRC, "app")).map((p) => relative(join(SRC, "app"), p).split(sep).join("/")).filter((p) => /(^|\/)(page|route)\.tsx?$/.test(p));
    expect(routes.length).toBeGreaterThan(50);
    for (const r of routes) expect(r, r).not.toMatch(/stock|kse|psx|equit|etf/i);
  });

  it("the removed page answers 404 to everyone: no sign-in redirect, not public, not a redirect target", () => {
    expect(REMOVED_PAGE_PATHS).toContain("/pakistan-stock-market");
    for (const p of ["/pakistan-stock-market", "/pakistan-stock-market/", "//pakistan-stock-market"]) expect(decideAccess(p), p).toEqual({ action: "not-found" });
    expect(requiresLogin("/pakistan-stock-market")).toBe(false);
    expect(isPublicUrl(`${SITE_URL}/pakistan-stock-market`)).toBe(false);
    expect(PUBLIC_CONTENT_PATHS).not.toContain("/pakistan-stock-market");
  });

  it("no redirect leads to or from a stock-market page (a deleted page must not redirect to an unrelated indicator)", () => {
    for (const [from, to] of Object.entries(SEO_REDIRECTS)) {
      expect(from, from).not.toMatch(NAMED);
      expect(to, to).not.toMatch(NAMED);
    }
    expect(read("next.config.ts")).not.toMatch(NAMED);
  });

  it("the Academy has no stock-market categories, and their old addresses resolve to nothing", () => {
    for (const slug of ["psx", "stock-market", "capital-markets"]) expect(getCategoryMeta(slug), slug).toBeUndefined();
    for (const c of CATEGORY_META) expect(`${c.slug} ${c.title.en} ${c.description.en}`, c.slug).not.toMatch(NAMED);
  });
});

describe("B. navigation and on-page shortcuts", () => {
  it("the navigation registry (header, drawer, mobile menu) has no stock-market link", () => {
    const links = allNavLinks(APP_NAV);
    expect(links.length).toBeGreaterThan(30);
    for (const l of links) expect(`${l.href} ${l.label ?? ""} ${l.labelKey ?? ""}`, l.id).not.toMatch(NAMED);
    for (const l of links) expect(l.href, l.id).not.toMatch(/stock/i);
  });

  it("the legacy sidebar registry has no stock-market entry", () => {
    expect(JSON.stringify(SIDEBAR_NAV_GROUPS)).not.toMatch(NAMED);
  });

  it("the Overview shows no stock-market card, cell or 'All markets' link to the removed page", () => {
    const overview = read("src/app/overview/page.tsx");
    expect(overview).not.toMatch(NAMED);
    expect(overview).not.toMatch(/getPakEtfKpi|pakEtf/);
    expect(read("src/components/home/OverviewSummary.tsx")).not.toMatch(/All markets|allHref/);
  });

  it("the landing page, its sections and the public information pages do not advertise PSX or an ETF proxy", () => {
    for (const f of ["src/app/page.tsx", "src/app/home/page.tsx", "src/app/about/page.tsx", "src/app/methodology/page.tsx", "src/components/marketing/Hero.tsx",
      "src/components/marketing/LandingPage.tsx", "src/components/marketing/sections/DataSourcesSection.tsx", "src/components/marketing/sections/WhatPeicDoes.tsx",
      "src/components/home/ExplorePlatform.tsx", "src/app/economic-calendar/page.tsx"]) {
      expect(read(f), f).not.toMatch(NAMED);
    }
  });

  it("the economic calendar links no event to a stock-market page", () => {
    expect(read("src/lib/economicCalendar/indicatorConnections.ts")).not.toMatch(NAMED);
    expect(read("src/lib/relatedContent.ts")).not.toMatch(NAMED);
    expect(read("src/lib/economicCalendar/seriesPublicationConfig.ts")).not.toMatch(NAMED);
  });
});

describe("C. search (one index for guests and members: GlobalSearch searches the complete index for everyone)", () => {
  it("no search entry points at or is labelled as a stock-market feature", () => {
    expect(SITE_SEARCH_INDEX.length).toBeGreaterThan(50);
    for (const e of SITE_SEARCH_INDEX) expect(`${e.href} ${e.label} ${(e.keywords ?? []).join(" ")}`, e.label).not.toMatch(NAMED);
    for (const e of SITE_SEARCH_INDEX) expect((e.keywords ?? []).join(" "), e.label).not.toMatch(/stock|equit/i);
  });

  it.each(SEARCH_TERMS)("searching %s finds nothing", (term) => {
    expect(rankedMatches(SITE_SEARCH_INDEX, term, 50)).toEqual([]);
  });

  it.each(SEARCH_TERMS)("the assistant treats %s as out of scope (fixed answer, no search, no market quote)", (term) => {
    expect(isStockMarketQuery(term)).toBe(true);
  });

  it("economic questions are not mistaken for stock-market ones", () => {
    for (const q of ["What is the policy rate?", "gold price today", "USD/PKR exchange rate", "debt stock of Pakistan", "Market Impact of the CPI release", "What is a market crash?", "share of agriculture in GDP"]) {
      expect(isStockMarketQuery(q), q).toBe(false);
    }
  });

  it.each(SEARCH_TERMS)("the assistant's knowledge base answers %s with no stock-market entry", (term) => {
    const hit = searchKnowledgeBase(term);
    if (hit) expect(`${hit.entry.id} ${hit.entry.category} ${hit.entry.answer}`).not.toMatch(NAMED);
  });

  it("the knowledge base holds no stock-market entry, alias or named instrument", () => {
    expect(KNOWLEDGE_BASE.length).toBeGreaterThan(1000);
    for (const e of KNOWLEDGE_BASE) {
      expect(["PSX", "KSE-100", "KMI-30", "ETFs", "Stock Market"], e.id).not.toContain(e.category);
      expect(`${e.id} ${e.answer} ${e.answerRomanUrdu ?? ""}`, e.id).not.toMatch(NAMED);
      for (const a of e.aliases) expect(isStockMarketQuery(a), `${e.id}: ${a}`).toBe(false);
    }
  });
});

describe("D. APIs and fetches", () => {
  it("no code fetches the Pakistan ETF or any stock-market quote, and the old fetcher is gone", () => {
    const code = walk(SRC).filter((p) => /\.(ts|tsx)$/.test(p) && !/\.test\.tsx?$/.test(p));
    for (const f of code) {
      const s = readFileSync(f, "utf8");
      expect(s, f).not.toMatch(/getPakEtfKpi|fallbackPakEtfKpi|fetchYf(Quote|History)\(\s*["']PAK["']|["']pak-etf["']/);
    }
    expect(read("src/lib/data/yfinance.ts")).not.toMatch(/\bPAK\b/);
  });

  it("the market-snapshot job refreshes only the audited symbols (no extra ETF refresh)", () => {
    const cron = read("src/app/api/cron/global-markets-freshness/route.ts");
    expect(cron).not.toMatch(/yfinance|PakEtf|pak-etf/);
  });

  it("the assistant route imports no market-data fetcher and keeps no stock-market search domains", () => {
    const route = read("src/app/api/assistant/route.ts");
    expect(route).not.toMatch(/yfinance|PakEtf|psx\.com\.pk|isLiveMarket/);
    expect(read("src/lib/webSearch.ts")).not.toMatch(/psx\.com\.pk|PSX_DOMAINS/);
    expect(read("src/lib/queryRouter.ts")).not.toMatch(/PSX_SIGNALS|PSX_DOMAINS|isLiveMarket/);
  });

  it("news: stock-market headlines are dropped before ranking and the PSX search term is gone", () => {
    const news = read("src/lib/data/news.ts");
    expect(news).toMatch(/\.filter\(\(item\) => !isStockMarketHeadline\(item\.title\)\)/);
    expect(news).not.toMatch(/\bPSX\b/);
    expect(isStockMarketHeadline("KSE-100 gains 900 points")).toBe(true);
    expect(isStockMarketHeadline("SBP keeps policy rate unchanged")).toBe(false);
  });
});

describe("E. sitemap and SEO", () => {
  it("the sitemap (full and published) lists no stock-market page", async () => {
    const urls = (await fullSitemap()).map((e) => e.url);
    expect(urls.length).toBeGreaterThan(30);
    for (const u of urls) expect(u, u).not.toMatch(NAMED);
  });

  it("no SEO registry, internal-link map or KPI-to-page map mentions a stock-market page", () => {
    for (const p of SEO_PAGES) expect(`${p.slug} ${p.label}`, p.slug).not.toMatch(NAMED);
    for (const [kpi, slug] of Object.entries(KPI_SEO_SLUG)) expect(`${kpi} ${slug}`, kpi).not.toMatch(NAMED);
    expect(JSON.stringify(RELATED_INDICATORS)).not.toMatch(NAMED);
  });
});

describe("F. data providers, stored data and the snapshot writer", () => {
  it("no market data source, terminology entry or dataset note describes the ETF proxy", () => {
    expect(Object.keys(SOURCE_CHAINS).length).toBeGreaterThan(5);
    expect(JSON.stringify(SOURCE_CHAINS)).not.toMatch(NAMED);
    expect(read("src/data/terminology.ts")).not.toMatch(NAMED);
    expect(read("src/data/toolkitTranslations.ts")).not.toMatch(NAMED);
    expect(read("src/data/globalMarketsFallbackData.ts")).not.toMatch(/PAK|NYSE/);
    expect(JSON.stringify(EXCLUDED_DATASETS)).not.toMatch(NAMED);
  });

  it("the snapshot writer migration (0059) allow-lists exactly the 12 remaining symbols and no stock-market symbol", () => {
    const sql = read("supabase/proposed/0059_remove_pak_etf_snapshot_symbol.sql");
    const list = sql.match(/p_symbol_key not in \(\s*([^)]*)\)/)?.[1] ?? "";
    const symbols = [...list.matchAll(/'([^']+)'/g)].map((m) => m[1]).sort();
    expect(symbols).toEqual(["brent", "dxy", "eur-pkr", "fed-funds", "gbp-pkr", "gold", "natural-gas", "sar-pkr", "silver", "us10y", "usd-pkr", "wti"]);
    expect(sql).toMatch(/check_internal_secret\('notification_worker', p_internal_secret\) is not true/);
    expect(sql).toMatch(/security definer\s+set search_path = ''/);
    expect(sql).not.toMatch(/grant execute[^;]*to (authenticated|service_role|public)/i);
  });

  it("the Decision Support Lab has no PSX asset and no equities bucket", () => {
    expect(Object.keys(ASSET_CORRELATIONS).sort()).toEqual(["cash", "foreignCurrency", "gold", "govtSecurities"]);
    for (const risk of ["conservative", "moderate", "aggressive"] as const) {
      const a = getRecommendedAllocation(risk);
      expect(Object.keys(a).sort(), risk).toEqual(["cash", "foreignCurrency", "gold", "govtSecurities"]);
      expect(Object.values(a).reduce((s, v) => s + v, 0), risk).toBe(100);
    }
    expect(SCENARIOS.map((s) => s.id)).not.toContain("marketCrash");
    // The re-based presets are labelled as illustrative, not advice (release-readiness audit, 29 Nov 2026).
    expect(read("src/components/assetAllocationExplorer/AssetAllocationExplorerCalculator.tsx")).toMatch(/An illustrative preset for comparison, not personal investment advice\./);
    expect(read("src/lib/decisionSupportLab/liveAssetData.ts")).not.toMatch(/\bpsx\b|"PAK"/);
    for (const f of ["src/components/assetComparisonLab/AssetComparisonLabCalculator.tsx", "src/components/portfolioPurchasingPower/PortfolioPurchasingPowerCalculator.tsx",
      "src/components/assetAllocationExplorer/AssetAllocationExplorerCalculator.tsx", "src/components/investmentScenarioSimulator/InvestmentScenarioSimulatorCalculator.tsx",
      "src/components/investmentGrowthExplorer/InvestmentGrowthExplorerCalculator.tsx", "src/components/decisionSupportLab/EconomicDashboard.tsx"]) {
      const s = read(f);
      expect(s, f).not.toMatch(NAMED);
      expect(s, f).not.toMatch(/\bpsx\b|"equities"|assetEquities|assetPsxIndex/);
    }
  });

  it("every tool's starting weights sum to exactly 100 and name no removed asset", () => {
    const literal = (file: string, name: string) => {
      const body = read(file).match(new RegExp(`const ${name}[^=]*=\\s*\\{([^}]*)\\}`))?.[1] ?? "";
      return Object.fromEntries([...body.matchAll(/(\w+):\s*(\d+)/g)].map((m) => [m[1], Number(m[2])]));
    };
    const defaults = {
      "allocation explorer": literal("src/components/assetAllocationExplorer/AssetAllocationExplorerCalculator.tsx", "DEFAULT_WEIGHTS"),
      "scenario simulator": literal("src/components/investmentScenarioSimulator/InvestmentScenarioSimulatorCalculator.tsx", "BASE_WEIGHTS"),
      "portfolio purchasing power": literal("src/components/portfolioPurchasingPower/PortfolioPurchasingPowerCalculator.tsx", "DEFAULT_WEIGHTS"),
    };
    for (const [tool, w] of Object.entries(defaults)) {
      expect(Object.keys(w).length, tool).toBeGreaterThanOrEqual(4);
      expect(Object.values(w).reduce((s, v) => s + v, 0), tool).toBe(100);
      expect(Object.keys(w), tool).not.toContain("psx");
      expect(Object.keys(w), tool).not.toContain("equities");
    }
  });

  it("no Decision Lab copy, in any language, offers equities or a stock index (found by the staging member-session test, 29 Nov 2026)", () => {
    for (const lang of ["en", "ur", "rm"]) {
      const s = read(`src/lib/i18n/translations/${lang}.ts`);
      expect(s, lang).not.toMatch(/\bequities\b|ایکویٹیز|ایکوئٹی/i);
    }
  });

  it("a member's saved allocation loses its stock-market weights when read, and nothing else", () => {
    expect(withoutRemovedAssets({ gold: 20, psx: 10, equities: 15, savings: 55 })).toEqual({ gold: 20, savings: 55 });
    expect(withoutRemovedAssets(null)).toEqual({});
    expect(withoutRemovedAssets([1, 2])).toEqual({});
    expect(read("src/lib/supabase/economicProfile.ts")).toMatch(/investmentAllocation: withoutRemovedAssets\(row\.investment_allocation\)/);
    expect(read("src/lib/decisionSupportLab/economicProfile.ts")).toMatch(/withoutRemovedAssets\(stored\.investmentAllocation\)/);
  });
});

describe("G. the rest of PEIC is still there", () => {
  it("every remaining market and macro page is still published, searchable and in the navigation", () => {
    const slugs = SEO_PAGES.map((p) => p.slug);
    const navHrefs = allNavLinks(APP_NAV).map((l) => l.href);
    for (const slug of ["gold-price-pakistan", "silver-price-pakistan", "us-dollar-index", "wti-crude-oil-price", "brent-crude-oil-price", "natural-gas-price",
      "us-10-year-treasury-yield", "fed-funds-rate", "usd-pkr-exchange-rate", "eur-to-pkr-exchange-rate", "pakistan-interest-rate", "inflation-rate-pakistan",
      "gdp-growth-pakistan", "pakistan-fiscal-deficit", "current-account-deficit-pakistan", "foreign-exchange-reserves-pakistan", "pakistan-bond-yields"]) {
      expect(slugs, slug).toContain(slug);
      expect(existsSync(join(SRC, "app", slug, "page.tsx")), slug).toBe(true);
      expect(navHrefs.some((h) => h === `/${slug}`), slug).toBe(true);
      expect(SITE_SEARCH_INDEX.some((e) => e.href === `/${slug}`), slug).toBe(true);
    }
    expect(rankedMatches(SITE_SEARCH_INDEX, "Gold").length).toBeGreaterThan(0);
    expect(rankedMatches(SITE_SEARCH_INDEX, "Inflation").length).toBeGreaterThan(0);
  });

  it("the economic calendar and macro-intelligence routes still exist", () => {
    for (const r of ["economic-calendar/page.tsx", "macro-intelligence/page.tsx", "api/cron/global-markets-freshness/route.ts"]) expect(existsSync(join(SRC, "app", r)), r).toBe(true);
  });
});

describe("source-wide: no named stock-market instrument anywhere in the application code", () => {
  // The only files allowed to name them: the scope detector itself, the access rule that makes the removed page answer 404, and the profile filter that
  // drops removed asset weights from saved allocations.
  const ALLOWED = new Set(["lib/stockMarketScope.ts", "lib/accessPolicy.ts", "lib/decisionSupportLab/removedAssets.ts"]);
  it("src/ (tests excluded) is clean", () => {
    const offenders = walk(SRC)
      .filter((p) => /\.(ts|tsx|js|mjs|json|css|md)$/.test(p) && !/\.test\.tsx?$/.test(p))
      .map((p) => ({ p, rel: relative(SRC, p).split(sep).join("/") }))
      .filter(({ rel }) => !ALLOWED.has(rel))
      .filter(({ p }) => NAMED.test(readFileSync(p, "utf8")))
      .map(({ rel }) => rel);
    expect(offenders).toEqual([]);
  });
});
