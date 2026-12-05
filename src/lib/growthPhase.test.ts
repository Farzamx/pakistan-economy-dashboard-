// Guards for the growth phase (2 Dec 2026): indicator profiles, the public disclaimer, and the two new privacy-safe analytics events.
import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import PublicDisclaimer, { DISCLAIMER_SHORT } from "@/components/PublicDisclaimer";
import { PUBLIC_CONTENT_PATHS } from "./accessPolicy";
import { INDICATOR_PROFILES, getIndicatorProfile } from "./indicatorProfiles";
import { sanitize, EVENT_PARAMS } from "./analytics/events";

const ROOT = path.resolve(__dirname, "..", "..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

// Every public page that renders through the shared indicator template.
const TEMPLATE_PATHS = PUBLIC_CONTENT_PATHS.filter((p) => {
  const f = path.join(ROOT, "src", "app", p.slice(1), "page.tsx");
  return fs.existsSync(f) && fs.readFileSync(f, "utf8").includes("SeoPageLayout");
});

describe("indicator profiles", () => {
  it("every page on the shared template has a profile with a reading guide for a rise and a fall", () => {
    expect(TEMPLATE_PATHS.length).toBe(31);
    for (const p of TEMPLATE_PATHS) {
      const prof = getIndicatorProfile(p);
      expect(prof, p).toBeDefined();
      expect(prof!.reading.higher.length, `${p} higher`).toBeGreaterThan(40);
      expect(prof!.reading.lower.length, `${p} lower`).toBeGreaterThan(40);
    }
  });

  it("has no profile for a page that does not exist or is not public", () => {
    for (const p of Object.keys(INDICATOR_PROFILES)) expect(PUBLIC_CONTENT_PATHS, p).toContain(p);
  });

  it("a page that does not write its own methodology and limitations gets both from its profile", () => {
    for (const p of TEMPLATE_PATHS) {
      const src = read(`src/app/${p.slice(1)}/page.tsx`);
      const own = /methodology=\{/.test(src) && /limitations=\{/.test(src);
      if (own) continue;
      const prof = getIndicatorProfile(p)!;
      expect(prof.methodology?.length ?? 0, `${p} methodology`).toBeGreaterThan(0);
      expect(prof.limitations?.length ?? 0, `${p} limitations`).toBeGreaterThan(0);
    }
  });

  it("never calls a delayed or scheduled series live or real-time, and never reintroduces stock-market scope", () => {
    const text = JSON.stringify(INDICATOR_PROFILES);
    // "not a live trading feed" is the honest wording; a positive claim ("live price", "real-time") is what is forbidden.
    expect(text.replace(/not a live trading feed/gi, "")).not.toMatch(/\blive\b|real-?time/i);
    expect(text).not.toMatch(/kse|psx|stock market|stock exchange|\bequit(y|ies)\b|pak ?etf/i);
  });

  it("contains no forecast, price target or advice wording", () => {
    const text = JSON.stringify(INDICATOR_PROFILES).toLowerCase();
    expect(text).not.toMatch(/you should (buy|sell|invest)|will (rise|fall|reach)|price target|guarantee/);
  });

  it("states every limitation that matters for delayed quotes", () => {
    for (const p of ["/brent-crude-oil-price", "/wti-crude-oil-price", "/natural-gas-price", "/gold-price-pakistan", "/silver-price-pakistan", "/us-dollar-index"]) {
      expect(JSON.stringify(getIndicatorProfile(p)!.limitations), p).toMatch(/delayed quote/);
    }
  });
});

describe("shared template renders the guidance", () => {
  const src = read("src/components/seo/SeoPageLayout.tsx");
  it("shows the reading guide, falls back to the profile, links the methodology and carries the disclaimer", () => {
    expect(src).toMatch(/getIndicatorProfile\(canonicalPath\)/);
    expect(src).toMatch(/How to read a rise or a fall/);
    expect(src).toMatch(/href="\/methodology"/);
    expect(src).toMatch(/<PublicDisclaimer \/>/);
  });
});

describe("public disclaimer", () => {
  it("covers purpose, no advice, delay and revision, calculated indicators and independence, and claims no approval", () => {
    expect(DISCLAIMER_SHORT).toMatch(/general and educational purposes/);
    expect(DISCLAIMER_SHORT).toMatch(/not personalised financial, investment, tax or legal advice/);
    expect(DISCLAIMER_SHORT).toMatch(/delayed, revised or unavailable/);
    expect(DISCLAIMER_SHORT).toMatch(/PEIC calculates can differ from official published figures/);
    expect(DISCLAIMER_SHORT).toMatch(/independent service, not affiliated with or endorsed by/);
    expect(DISCLAIMER_SHORT).not.toMatch(/approved|licensed|certified|regulated by|partner/i);
  });

  it("renders as plain server HTML with a link to the full statement", () => {
    const html = renderToStaticMarkup(createElement(PublicDisclaimer));
    expect(html).toContain("public-disclaimer");
    expect(html).toContain('href="/methodology#disclaimer"');
    expect(html).toContain("not personalised financial");
  });

  it("is on every kind of public page: indicator template, data shell, the three custom indicator pages, the Overview and the marketing footer", () => {
    for (const f of ["src/components/seo/SeoPageLayout.tsx", "src/components/seo/DataPageShell.tsx", "src/app/inflation-rate-pakistan/page.tsx", "src/app/pakistan-interest-rate/page.tsx", "src/app/pakistan-bond-yields/page.tsx", "src/components/home/ExplorePlatform.tsx", "src/components/marketing/MarketingFooter.tsx"]) {
      expect(read(f), f).toMatch(/<PublicDisclaimer/);
    }
  });

  it("the Methodology page has the full statement at #disclaimer", () => {
    const m = read("src/app/methodology/page.tsx");
    expect(m).toContain('id="disclaimer"');
    expect(m).toContain("DISCLAIMER_SHORT");
  });
});

describe("contact and call-to-action events", () => {
  it("send fixed labels and a path without query or fragment, and nothing else", () => {
    expect(Object.keys(EVENT_PARAMS)).toEqual(expect.arrayContaining(["contact_clicked", "cta_clicked"]));
    expect(sanitize("contact_clicked", { channel: "email", page_path: "/about?x=1#y", address: "someone@example.com", href: "mailto:someone@example.com" })).toEqual({ channel: "email", page_path: "/about" });
    expect(sanitize("cta_clicked", { cta: "open-platform", page_path: "/", text: "Open the platform" })).toEqual({ cta: "open-platform", page_path: "/" });
  });

  it("the listener only accepts labels from fixed lists, and every annotated link uses one", () => {
    const listener = read("src/components/AnalyticsListener.tsx");
    expect(listener).toMatch(/CONTACT_CHANNELS = new Set\(\["email", "linkedin"\]\)/);
    expect(listener).toMatch(/CTA_LABELS = new Set\(\["open-platform", "how-we-calculate"\]\)/);
    const files = ["src/components/marketing/Hero.tsx", "src/components/marketing/MarketingFooter.tsx", "src/app/contact/page.tsx", "src/app/about/page.tsx"];
    for (const f of files) {
      const src = read(f);
      for (const m of src.matchAll(/data-track="(contact|cta)"\s+data-label="([a-z-]+)"/g)) {
        const ok = m[1] === "contact" ? ["email", "linkedin"].includes(m[2]) : ["open-platform", "how-we-calculate"].includes(m[2]);
        expect(ok, `${f}: ${m[1]}/${m[2]}`).toBe(true);
      }
    }
    expect(read("src/components/marketing/Hero.tsx")).toMatch(/data-track="cta"/);
    expect(read("src/components/marketing/MarketingFooter.tsx")).toMatch(/data-track="contact"/);
  });

  it("the listener never sends an address, a link target or link text", () => {
    const listener = read("src/components/AnalyticsListener.tsx");
    const line = listener.split("\n").filter((l) => /track\("(contact_clicked|cta_clicked)"/.test(l)).join("\n");
    expect(line).not.toMatch(/href|mailto|textContent|innerText/);
  });
});

describe("no public indicator page calls delayed or scheduled data live or real-time", () => {
  // Public indicator pages and the shared templates. Comments are ignored; "not live" / "not a live" / "no live" (an honest negation) is allowed.
  const files = [...PUBLIC_CONTENT_PATHS.filter((p) => !["/site-map", "/about", "/contact", "/methodology"].includes(p)).map((p) => `src/app${p}/page.tsx`), "src/components/seo/SeoPageLayout.tsx", "src/components/seo/DataPageShell.tsx"];
  it.each(files)("%s", (f) => {
    const src = read(f)
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "")
      .replace(/\b(not|no|never)( a| an)? live\b/gi, "");
    const hits = [...src.matchAll(/\blive\b|real-?time/gi)].map((m) => src.slice(Math.max(0, m.index - 40), m.index + 40).replace(/\s+/g, " "));
    expect(hits, f).toEqual([]);
  });
});

describe("accessibility: the skip link has a target and every app page has one main landmark", () => {
  // The app header's "Skip to main content" link points at #main-content. Before this phase only the Overview had that element, so on every other page the
  // link went nowhere and the page had no <main> landmark (axe: landmark-one-main on 10 of 15 scanned page types).
  it("the skip link target exists in the Overview and in every shared layout and custom indicator page", () => {
    expect(read("src/components/shell/AppHeader.tsx")).toContain('href="#main-content"');
    for (const f of ["src/app/overview/page.tsx", "src/components/seo/SeoPageLayout.tsx", "src/components/seo/DataPageShell.tsx", "src/app/inflation-rate-pakistan/page.tsx", "src/app/pakistan-interest-rate/page.tsx", "src/app/pakistan-bond-yields/page.tsx", "src/app/site-map/page.tsx"]) {
      const src = read(f);
      expect((src.match(/id="main-content"/g) ?? []).length, f).toBe(1);
    }
  });

  it("the shared layouts use a real <main> element and keep the page header inside it", () => {
    // /download-datasets: found without a landmark in the signed-in Preview check (5 Dec 2026).
    for (const f of ["src/components/seo/SeoPageLayout.tsx", "src/components/seo/DataPageShell.tsx", "src/app/inflation-rate-pakistan/page.tsx", "src/app/pakistan-interest-rate/page.tsx", "src/app/pakistan-bond-yields/page.tsx", "src/app/download-datasets/page.tsx"]) {
      const src = read(f);
      const markup = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, ""); // comments may mention the element
      expect((markup.match(/<main\b/g) ?? []).length, f).toBe(1);
      expect(src, f).toMatch(/<main id="main-content" tabIndex=\{-1\}/);
      expect(src, f).toMatch(/<\/main>/);
    }
  });

  it("scrollable regions a keyboard user must reach are focusable and named", () => {
    expect(read("src/components/marketing/LiveIndicatorTape.tsx")).toMatch(/role="region"\s+aria-label="Latest indicators"\s+tabIndex=\{0\}/);
    expect(read("src/app/methodology/page.tsx")).toMatch(/role="region" aria-label="Health score formulas" tabIndex=\{0\}/);
  });
});

describe("ops/ingestion-wrapper/run-ingestion.cmd (an owner-run file; nothing registers it)", () => {
  const cmd = read("ops/ingestion-wrapper/run-ingestion.cmd");
  it("logs every run with start, end and exit code, and passes the exit code back to Task Scheduler", () => {
    expect(cmd).toMatch(/START %SCRIPT%/);
    expect(cmd).toMatch(/END %SCRIPT% exit=%RC%/);
    expect(cmd).toMatch(/>> "%LOG%" 2>&1/);
    expect(cmd).toMatch(/exit \/b %RC%/);
  });
  it("runs only a script from the scripts folder, by name, and never prints environment values or secrets", () => {
    expect(cmd).toMatch(/scripts[\\/]%SCRIPT%\.ts/);
    expect(cmd.replace(/^rem .*$/gim, "")).not.toMatch(/\bset\s*$|echo\s+%[A-Z_]*(KEY|SECRET|TOKEN)|NOTIFICATION_WORKER_SECRET|FRED_API_KEY|SERVICE_ROLE/im);
  });
  it("waits with ping, not timeout (timeout exits at once when input is redirected, which would skip the network wait unattended)", () => {
    const code = cmd.replace(/^rem .*$/gim, "");
    expect(code).not.toMatch(/^s*timeouts/im);
    expect(code).toMatch(/ping -n 11 127.0.0.1/);
  });

  it("is not referenced by any committed task definition or script (the owner opts in)", () => {
    const xml = read("ops/scheduled-tasks/peic-pbs-cpi-groups-ingestion.xml");
    expect(xml).not.toMatch(/run-ingestion\.cmd/);
  });
});

// Pre-deployment review (4 Dec 2026): the earlier tests checked that guidance EXISTS, not that it agrees with what the page shows. These encode the
// errors that review found by reading each page's figure and its code.
describe("indicator guidance agrees with what each page actually shows", () => {
  const prof = (p: string) => getIndicatorProfile(p)!;

  it("signed balances (negative = deficit): a higher figure is the SMALLER deficit, never the larger one", () => {
    for (const p of ["/pakistan-fiscal-deficit", "/current-account-deficit-pakistan", "/pakistan-trade-deficit"]) {
      expect(prof(p).reading.higher, p).toMatch(/smaller (trade )?deficit/);
      expect(prof(p).reading.higher, p).not.toMatch(/larger deficit|wider (trade )?deficit/);
      expect(prof(p).reading.lower, p).toMatch(/larger deficit|wider trade deficit/);
    }
  });

  it("the FDI page shows NET foreign direct investment, and the guidance says so", () => {
    expect(read("src/app/fdi-in-pakistan/page.tsx")).toMatch(/Net FDI/);
    const f = prof("/fdi-in-pakistan");
    expect(f.methodology!.join(" ")).toMatch(/net foreign direct investment/);
    expect(JSON.stringify(f)).not.toMatch(/Inflows are not net investment/);
  });

  it("inflation pages: a lower rate means slower price rises, not cheaper goods", () => {
    for (const p of ["/pakistan-food-inflation", "/weekly-inflation-pakistan", "/pakistan-core-inflation"]) expect(prof(p).reading.lower, p).toMatch(/slowly|still rise/);
  });

  it("no claim that the State Bank targets core inflation (its target is for headline CPI)", () => {
    expect(read("src/app/pakistan-core-inflation/page.tsx")).not.toMatch(/State Bank targets|SBP targets/);
    expect(prof("/pakistan-core-inflation").reading.higher).not.toMatch(/targets/);
  });

  it("gold and silver are not called spot prices (the source today is COMEX futures)", () => {
    for (const f of ["src/app/gold-price-pakistan/page.tsx", "src/app/silver-price-pakistan/page.tsx"]) expect(read(f), f).not.toMatch(/spot price|International Spot/i);
    for (const p of ["/gold-price-pakistan", "/silver-price-pakistan"]) expect(prof(p).methodology!.join(" "), p).toMatch(/futures/);
  });

  it("energy pages say which source stands in when the futures quote is unavailable", () => {
    for (const p of ["/brent-crude-oil-price", "/wti-crude-oil-price", "/natural-gas-price"]) expect(prof(p).methodology!.join(" "), p).toMatch(/FRED/);
  });
});
