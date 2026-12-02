import type { Metadata } from "next";
import PublicDisclaimer from "@/components/PublicDisclaimer";
import Link from "next/link";
import { Disclosure, FaqAccordion } from "@/components/shell/Disclosure";
import Section from "@/components/shell/Section";
import OverviewSection from "@/components/policyRate/OverviewSection";
import HistorySection from "@/components/policyRate/HistorySection";
import DecisionsSection from "@/components/policyRate/DecisionsSection";
import CyclesSection from "@/components/policyRate/CyclesSection";
import InflationCompareSection from "@/components/policyRate/InflationCompareSection";
import InternationalSection from "@/components/policyRate/InternationalSection";
import FindingsSection from "@/components/policyRate/FindingsSection";
import MethodologySection from "@/components/policyRate/MethodologySection";
import RateOverview from "@/components/interestRates/RateOverview";
import { CorridorChart, OmoPanel } from "@/components/interestRates/MonetaryOperations";
import { KiborTenorChart, PolicyKiborSpread } from "@/components/interestRates/KiborCharts";
import { AuctionSpreads, AuctionYieldCurve } from "@/components/interestRates/GovSecurities";
import BankRatesChart from "@/components/interestRates/BankRatesChart";
import { RealRates, Transmission } from "@/components/interestRates/RealAndTransmission";
import { Changes, Coverage, Periods, SpreadStats, Tiles } from "@/components/interestRates/DashboardTables";
import { Callout } from "@/components/analytics/ChartFrame";
import { loadPolicyRatePageData } from "@/lib/data/policyRatePageData";
import { buildDashboard } from "@/lib/interestRates/viewModel";
import { monthLabel } from "@/lib/inflation/periods";
import { formatDate, pct } from "@/lib/policyRate/format";
import { indicatorJsonLd, serializeJsonLd } from "@/lib/seoStructuredData";
import { SITE_URL, SITE_NAME, getRelatedLinks, SOCIAL_IMAGES } from "@/lib/seoConfig";

// Pakistan Interest Rate: the indicator page, upgraded in place.
//
// Same URL, title, description, canonical and Open Graph / Twitter metadata as before; what changed is that the page below the headline
// figure is now an analytical workspace (rate history and every change, tightening and easing cycles, the real policy rate, inflation,
// market yields and the US policy rate), built the way the Inflation page is: a pure view-model builder, one loader, shared chart
// components, the canonical ledger as the source, and a stated limit wherever the data cannot support a chart.
//
// Every figure comes from the existing providers (see policyRatePageData.ts); the headline KPI is the existing canonical KPI, unchanged.

const SLUG = "pakistan-interest-rate";
const PAGE_URL = `${SITE_URL}/${SLUG}`;
const TITLE = "Pakistan Interest Rate (SBP Policy Rate) — Latest Data";
const DESCRIPTION =
  "The State Bank of Pakistan's current policy interest rate, historical trend, and a plain-English explanation of how it affects loans, savings, and the economy.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: PAGE_URL },
  openGraph: { title: TITLE, description: DESCRIPTION, url: PAGE_URL, siteName: SITE_NAME, type: "website", images: SOCIAL_IMAGES },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: SOCIAL_IMAGES },
};

// The policy rate changes only on decision dates, but the page also shows monthly inflation and auction yields, so an hour keeps every
// figure and the freshness verdict current without re-fetching on every request.
export const revalidate = 3600;

// The page is grouped into the parts of the interest-rate landscape. Each group's items are sections below.
const NAV: { group: string; items: string[][] }[] = [
  {
    group: "Overview",
    items: [
      ["overview", "Overview"],
      ["rates-overview", "All rates"],
    ],
  },
  {
    group: "SBP monetary policy",
    items: [
      ["history", "History"],
      ["changes", "Rate changes"],
      ["cycles", "Cycles"],
      ["corridor", "Corridor"],
      ["omo", "Open market operations"],
    ],
  },
  {
    group: "KIBOR",
    items: [
      ["kibor", "Tenors"],
      ["kibor-spread", "Policy vs KIBOR"],
    ],
  },
  {
    group: "Government securities",
    items: [
      ["auction-curve", "Auction yield curve"],
      ["auction-spreads", "Spreads"],
    ],
  },
  {
    group: "Banking rates",
    items: [
      ["banking", "Lending and deposit rates"],
    ],
  },
  {
    group: "Real interest rates",
    items: [
      ["real", "Real rates"],
      ["inflation", "Inflation"],
    ],
  },
  {
    group: "Analysis",
    items: [
      ["transmission", "Transmission"],
      ["analytics", "Spreads and comparisons"],
      ["international", "US comparison"],
      ["findings", "Findings"],
    ],
  },
  {
    group: "Data",
    items: [
      ["coverage", "Coverage and quality"],
      ["methodology", "Methodology"],
      ["faq", "FAQ"],
    ],
  },
];

// The fixed official-source datasets (no database): built once per server instance.
const dashboard = buildDashboard();
const NEW_TILES = new Set(["corridor", "orr", "k6", "tb3", "walr", "wadr"]);

function Part({ id, title, intro }: { id: string; title: string; intro: string }) {
  return (
    <div id={id} className="mt-4 scroll-mt-20 border-t-2 border-pe-border-strong pt-3">
      <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-pe-text-3">Part</p>
      <p className="text-[20px] font-semibold leading-tight text-pe-text">{title}</p>
      <p className="mt-1 max-w-3xl text-[14px] leading-relaxed text-pe-text-2">{intro}</p>
    </div>
  );
}

// The page's original explanatory copy, kept (the meeting-frequency wording is made general: the series cannot show how many meetings held).
const EXPLANATION = [
  "Pakistan's interest rate is set by the State Bank of Pakistan's (SBP) Monetary Policy Committee, which meets on a pre-announced schedule several times a year to decide whether to raise, cut, or hold the policy rate.",
  "The policy rate is the benchmark for all lending and deposit rates in Pakistan — from KIBOR (the interbank lending rate) to mortgage rates and savings account returns.",
  "SBP raises rates to fight inflation (making borrowing more expensive cools spending) and cuts rates to stimulate growth when inflation is under control.",
];

const WHY_IT_MATTERS = [
  "The interest rate directly affects how much it costs Pakistani businesses and households to borrow money, and how much savers earn on deposits — it ripples through nearly every part of the economy.",
  "Higher rates can also help defend the Rupee by attracting foreign capital seeking better returns, which is why SBP often raises rates during periods of currency pressure, even if growth suffers in the short term.",
];

export default async function InterestRatePage() {
  const { kpi, model, generatedAt } = await loadPolicyRatePageData();
  const k = kpi.kpi;
  const s = model.stats;
  const real = model.realHeadline[model.realHeadline.length - 1] ?? null;

  const faq = [
    {
      question: "What is Pakistan's current interest rate?",
      answer: s
        ? `The State Bank of Pakistan's current policy interest rate is ${pct(s.current.value)}, in effect since ${formatDate(s.current.since)}${s.previous ? ` (it was ${pct(s.previous.value)} before that)` : ""}. This page updates automatically whenever SBP's Monetary Policy Committee announces a new decision.`
        : `The State Bank of Pakistan's current policy interest rate is ${k.value}%. This page updates automatically whenever SBP's Monetary Policy Committee announces a new decision.`,
    },
    {
      question: "How often does SBP change the interest rate?",
      answer: s
        ? `SBP's Monetary Policy Committee meets on a pre-announced schedule to review the policy rate and can also meet in an emergency. Meetings that leave the rate unchanged are not recorded in SBP's series, so the number of meetings cannot be counted here. The series records ${s.changeCount} changes between ${formatDate(s.firstDate)} and ${formatDate(s.current.since)}, in ${model.cycles.length} runs of increases or cuts.`
        : "SBP's Monetary Policy Committee meets on a pre-announced schedule to review and potentially adjust the policy rate, and can also meet in an emergency.",
    },
    {
      question: "What is KIBOR and how does it relate to the policy rate?",
      answer: "KIBOR (Karachi Interbank Offered Rate) is the rate at which banks lend to each other, and it normally trades very close to the SBP policy rate. Most variable-rate bank loans in Pakistan are priced as KIBOR plus a spread.",
    },
    {
      question: "What was Pakistan's highest-ever interest rate?",
      answer: s
        ? `In SBP's policy-rate series, which PEIC holds from ${formatDate(s.firstDate)}, the highest rate is ${pct(s.highest.value)}, from ${formatDate(s.highest.from)}${s.highest.until ? ` until ${formatDate(s.highest.until)}` : " to the present"}. The series does not cover earlier years.`
        : "The policy-rate history could not be loaded on this page load, so the highest rate in the series cannot be stated.",
    },
    {
      question: "What is the real policy rate?",
      answer: real
        ? `The real policy rate is the policy rate set against inflation that has already happened. Using headline inflation of ${pct(real.inflation, 1)} for ${monthLabel(real.month)}, it is ${pct(real.real)}. It is a backward-looking measure, not a market rate and not an expectation.`
        : "The real policy rate is the policy rate set against inflation that has already happened. It is a backward-looking measure, not a market rate and not an expectation.",
    },
  ];

  return (
    <div className="min-h-screen w-full bg-pe-bg">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(indicatorJsonLd({ title: "Pakistan Interest Rate", canonicalPath: `/${SLUG}`, faq })) }} />
      <main id="main-content" tabIndex={-1} className="mx-auto flex max-w-[1200px] flex-col gap-3 px-3 py-4 sm:px-4 lg:px-6 focus:outline-none">
        <div className="flex items-center justify-between gap-3">
          <Link
            href="/overview"
            aria-label={`Back to ${SITE_NAME}`}
            className="-ms-1.5 inline-flex items-center gap-1.5 rounded-[var(--pe-radius)] px-1.5 py-2 text-[14px] font-medium text-pe-text-2 transition-colors hover:bg-pe-surface-2 hover:text-pe-text"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true" className="shrink-0">
              <path d="M13 8H3M3 8L7.5 3.5M3 8L7.5 12.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            {SITE_NAME}
          </Link>
          <span className="min-w-0 shrink truncate text-end font-mono text-[12px] text-pe-text-3">pakeconintel.com/{SLUG}</span>
        </div>

        <header className="border-b border-pe-border pb-4">
          <h1 className="text-[24px] font-semibold leading-tight tracking-[-0.01em] text-pe-text [text-wrap:balance] sm:text-[28px]">Pakistan Interest Rate</h1>
          <p className="mt-1.5 max-w-3xl text-[15px] leading-relaxed text-pe-text-2">
            The State Bank of Pakistan&rsquo;s (SBP) policy interest rate — the benchmark that all bank lending and deposit rates in Pakistan follow.
          </p>
          <nav aria-label="On this page" className="mt-3">
            <ul className="grid gap-x-6 gap-y-2 text-[14px] sm:grid-cols-2 lg:grid-cols-4">
              {NAV.map((g) => (
                <li key={g.group} className="min-w-0">
                  <span className="block text-[12px] font-semibold uppercase tracking-[0.05em] text-pe-text-3">{g.group}</span>
                  <ul className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5">
                    {g.items.map(([id, label]) => (
                      <li key={id}>
                        <a href={`#${id}`} className="text-pe-accent hover:underline">{label}</a>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </nav>
        </header>

        <Section id="overview" title="Policy rate overview" description="The current rate, the latest change, the real rate and a market yield.">
          <OverviewSection kpi={kpi} model={model} />
          <div className="mt-4">
            <p className="mb-2 text-[13px] font-medium text-pe-text-2">Across the rate landscape (latest official observations, each with its own date)</p>
            <Tiles tiles={dashboard.tiles.filter((t) => NEW_TILES.has(t.id))} />
          </div>
        </Section>

        <Section id="rates-overview" title="Pakistan's interest rates at a glance" description="The policy rate, the interbank rate (KIBOR) and the government's 3-month borrowing cost on one axis.">
          <RateOverview data={dashboard.overview} retrievedOn={dashboard.retrievedOn} instrumentSwitch={dashboard.instrumentSwitch} />
        </Section>

        <Part id="part-policy" title="SBP monetary policy" intro="The rates the State Bank of Pakistan sets and how it steers the overnight market toward them. Which rate counted as 'the policy rate' has changed over time: the reverse repo rate until 24 May 2015, the policy (target) rate since." />

        <Section id="history" title="Historical policy-rate trend" description="Where the rate has been, and how large each move was.">
          <HistorySection model={model} />
        </Section>

        <Section id="changes" title="Rate-change history" description="Each date SBP's series records a new rate. Meetings that held the rate are not included.">
          <DecisionsSection model={model} />
        </Section>

        <Section id="cycles" title="Tightening and easing cycles" description="Runs of increases and cuts, with the highest, lowest and average rate.">
          <CyclesSection model={model} />
        </Section>

        <Section id="corridor" title="The interest-rate corridor" description="Ceiling, target and floor set by SBP, and the overnight rate banks actually paid.">
          <CorridorChart data={dashboard.corridor} retrievedOn={dashboard.retrievedOn} />
        </Section>

        <Section id="omo" title="Open market operations" description="SBP's liquidity injections and mop-ups, with their cut-off rates.">
          <OmoPanel data={dashboard.omo} corridor={dashboard.corridor} retrievedOn={dashboard.retrievedOn} />
        </Section>

        <Part id="part-kibor" title="KIBOR" intro="The Karachi Interbank Offered Rate: what contributing banks quote for lending to each other, from one week to one year. Most variable-rate bank loans in Pakistan are priced as KIBOR plus a margin. KIBOR follows the policy rate closely but is quoted by banks, not set by SBP." />

        <Section id="kibor" title="KIBOR by tenor" description="Compare loan lengths on chosen dates, or follow tenors over time.">
          <KiborTenorChart data={dashboard.kibor} retrievedOn={dashboard.retrievedOn} />
        </Section>

        <Section id="kibor-spread" title="Policy rate versus KIBOR" description="The gap between the policy rate and the interbank rate, in percentage points.">
          <PolicyKiborSpread data={dashboard.kibor} retrievedOn={dashboard.retrievedOn} />
        </Section>

        <Part id="part-securities" title="Government securities" intro="What the government pays to borrow, as set at SBP's auctions of Treasury bills (up to 12 months) and Pakistan Investment Bonds (2 to 30 years)." />

        <Section id="auction-curve" title="Government Securities Auction Yield Curve" description="Auction yields by maturity on a chosen date, compared with another date.">
          <AuctionYieldCurve data={dashboard.auctions} retrievedOn={dashboard.retrievedOn} />
        </Section>

        <Section id="auction-spreads" title="Auction yield spreads" description="The 3-month T-bill against the policy rate, and long against short yields.">
          <AuctionSpreads data={dashboard.auctions} retrievedOn={dashboard.retrievedOn} />
        </Section>

        <Part id="part-banking" title="Banking rates" intro="What banks charge borrowers and pay depositors, as weighted averages reported to SBP each month." />

        <Section id="banking" title="Lending rates, deposit rates and the spread" description="Weighted-average rates of scheduled banks, new business or outstanding.">
          <BankRatesChart data={dashboard.bank} retrievedOn={dashboard.retrievedOn} />
        </Section>

        <Part id="part-real" title="Real interest rates" intro="Interest rates set against inflation that has already happened. A positive real rate means the rate is above inflation." />

        <Section id="real" title="Nominal and real rates" description="The policy rate, inflation and the real policy rate; real 6-month KIBOR.">
          <RealRates data={dashboard.real} formula={{ policy: dashboard.formulas.realPolicy, kibor: dashboard.formulas.realKibor }} retrievedOn={dashboard.retrievedOn} />
        </Section>

        <Section id="inflation" title="Policy rate and inflation" description="Both on one time axis, with inflation around each cycle (shown together, not modelled).">
          <InflationCompareSection model={model} />
        </Section>

        <Part id="part-analysis" title="Analysis" intro="How the rates move together, how far apart they are, and how periods compare. Every figure states its sample; none is a forecast or a causal estimate." />

        <Section id="transmission" title="Monetary policy transmission" description="From the policy rate to market and bank rates: timing and co-movement.">
          <Transmission data={dashboard.transmission} retrievedOn={dashboard.retrievedOn} />
        </Section>

        <Section id="analytics" title="Spreads, changes and period comparisons" description="Summary statistics with dates and sample sizes.">
          <div className="flex flex-col gap-6">
            <SpreadStats rows={dashboard.stats} />
            <Changes rows={dashboard.changes} />
            <Periods rows={dashboard.periods} />
          </div>
        </Section>

        <Section id="international" title="Pakistan and the United States" description="Compared with the US effective federal funds rate.">
          <InternationalSection model={model} />
        </Section>

        <Section id="findings" title="What the data shows" description="Facts from the figures above, each with its period and source.">
          <FindingsSection model={model} />
        </Section>

        <Part id="part-data" title="Data" intro="Where every number comes from, how much of it exists and what it cannot show." />

        <Section id="coverage" title="Data coverage and quality" description="Every series on this page, observed or derived, with its source and coverage.">
          <div className="flex flex-col gap-4">
            <Coverage rows={dashboard.coverage} retrievedOn={dashboard.retrievedOn} />
            <Callout tone="limit" title="What the data cannot show">
              <ul className="list-disc space-y-1 pl-5">
                <li>Daily secondary-market government bond yields (PKRV) are not official SBP data and are not used; the yield curve is built from auction results only.</li>
                <li>Real rates start in July 2016, when national CPI on its current (2015-16) base begins; the older index is not joined on.</li>
                <li>SBP&rsquo;s EasyData lacks some KIBOR fixing days that SBP&rsquo;s own bulletin prints; they are left missing, and monthly averages show how many days they use.</li>
                <li>Bank lending and deposit rates changed definition in January 2011 and July 2022 (marked on the charts); the all-institutions series starts in July 2022. The newest month is provisional.</li>
                <li>Where SBP&rsquo;s sources disagree (for example EasyData and the auction files, or the dates of the October 2026 decision), the page follows a stated order of sources and the difference is recorded, not hidden.</li>
              </ul>
            </Callout>
          </div>
        </Section>

        <Section id="meaning" title="About the policy rate">
          <p className="max-w-3xl text-[15px] leading-relaxed text-pe-text-2">{EXPLANATION[0]}</p>
          <Disclosure summary="More: how the rate is used and why it matters" className="mt-1">
            <div className="grid gap-6 lg:grid-cols-2">
              <div className="flex flex-col gap-2">
                <h3 className="text-[14px] font-semibold text-pe-text">What this means</h3>
                {EXPLANATION.slice(1).map((t, i) => (
                  <p key={i} className="text-[15px] leading-relaxed text-pe-text-2">{t}</p>
                ))}
              </div>
              <div className="flex flex-col gap-2">
                <h3 className="text-[14px] font-semibold text-pe-text">Why it matters</h3>
                {WHY_IT_MATTERS.map((t, i) => (
                  <p key={i} className="text-[15px] leading-relaxed text-pe-text-2">{t}</p>
                ))}
              </div>
            </div>
          </Disclosure>
        </Section>

        <Section id="methodology" title="Methodology and limitations" description="Definitions, formulas and coverage.">
          <MethodologySection model={model} generatedAt={generatedAt} relatedLinks={getRelatedLinks(SLUG)} />
        </Section>

        <Section id="faq" title="Frequently asked questions" flush>
          <FaqAccordion items={faq} />
        </Section>

        <div className="my-4 flex justify-center">
          <Link href="/overview" className="inline-flex items-center gap-2 rounded-[var(--pe-radius)] border border-pe-border bg-pe-surface px-4 py-2 text-[14px] font-medium text-pe-accent transition-colors hover:bg-pe-surface-2">
            Open the full dashboard →
          </Link>
        </div>
        <PublicDisclaimer />
      </main>
    </div>
  );
}
