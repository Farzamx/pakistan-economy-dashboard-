import type { Metadata } from "next";
import Link from "next/link";
import MarketingNav from "@/components/marketing/MarketingNav";
import MarketingFooter from "@/components/marketing/MarketingFooter";
import { marketingFontVariables } from "@/lib/marketingFonts";
import { SITE_URL, SITE_NAME, SOCIAL_IMAGES } from "@/lib/seoConfig";

// Public trust page (pre-deployment fixes, 30 Nov 2026; docs/peic-predeployment-marketing-fixes.md). Every operational claim here was checked against the
// code it describes: the read path and caching windows (src/lib/data/sbp.ts), the market providers (yfinance.ts, metals.ts, fred.ts, fxRates.ts), the
// fixed source datasets (data/sources/*/manifest.json) and the collection jobs (docs/local-ingestion-setup.md, vercel.json, .github/workflows). If one of
// those changes, change the sentence here too.
const TITLE = "Methodology: Sources, Dates and Calculations | PEIC";
const DESCRIPTION =
  "Where PEIC's figures come from, what their dates mean, how revisions and gaps are handled, and which figures are official, derived or modelled.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: `${SITE_URL}/methodology` },
  openGraph: { title: TITLE, description: DESCRIPTION, url: `${SITE_URL}/methodology`, siteName: SITE_NAME, type: "website", images: SOCIAL_IMAGES },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: SOCIAL_IMAGES },
};

function SectionHeading({ eyebrow, title, id }: { eyebrow: string; title: string; id?: string }) {
  return (
    <div className="flex flex-col gap-2" id={id}>
      <span className="text-[12px] uppercase tracking-[0.14em]" style={{ fontFamily: "var(--font-marketing-data)", color: "var(--muted)" }}>
        {eyebrow}
      </span>
      <h2 className="text-[22px] font-bold leading-tight min-[1024px]:text-[26px]" style={{ fontFamily: "var(--font-marketing-heading)", color: "var(--paper)" }}>
        {title}
      </h2>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[13px] uppercase tracking-[0.08em]" style={{ fontFamily: "var(--font-marketing-data)", color: "var(--muted)" }}>
        {label}
      </span>
      <p className="text-[16px] leading-relaxed" style={{ fontFamily: "var(--font-marketing-body)", color: "var(--paper)" }}>
        {children}
      </p>
    </div>
  );
}

function SourceCard({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-4 rounded-xl border p-6" style={{ borderColor: "var(--ink-raised)" }}>
      <p className="text-[14px] font-medium" style={{ fontFamily: "var(--font-marketing-data)", color: "var(--paper)" }}>
        {name}
      </p>
      {children}
    </div>
  );
}

function Code({ children }: { children: React.ReactNode }) {
  return (
    <code
      className="block whitespace-pre-wrap rounded-md px-3 py-2 text-[14px] leading-relaxed"
      style={{ background: "var(--ink)", color: "var(--paper)", fontFamily: "var(--font-marketing-data)" }}
    >
      {children}
    </code>
  );
}

function Prose({ children }: { children: React.ReactNode }) {
  return (
    <p className="max-w-[65ch] text-[16px] leading-relaxed" style={{ fontFamily: "var(--font-marketing-body)", color: "var(--muted)" }}>
      {children}
    </p>
  );
}

function Points({ items }: { items: React.ReactNode[] }) {
  return (
    <ul className="flex max-w-[65ch] list-disc flex-col gap-2 pl-5 text-[16px] leading-relaxed" style={{ fontFamily: "var(--font-marketing-body)", color: "var(--muted)" }}>
      {items.map((item, i) => (
        <li key={i}>{item}</li>
      ))}
    </ul>
  );
}

export default function MethodologyPage() {
  const body = "var(--font-marketing-body)";
  const paper = "var(--paper)";
  const muted = "var(--muted)";
  const link = { color: "var(--paper)", textDecoration: "underline", textUnderlineOffset: "3px" } as const;

  return (
    <div data-theme="dark" className={`${marketingFontVariables} marketing-theme min-h-screen w-full`}>
      <MarketingNav />

      <main className="mx-auto w-full max-w-[820px] px-5 pb-24 pt-32 min-[1024px]:px-10 min-[1024px]:pt-40">
        <span className="text-[12px] uppercase tracking-[0.14em]" style={{ fontFamily: "var(--font-marketing-data)", color: muted }}>
          Methodology
        </span>
        <h1 className="mt-3 text-[32px] font-bold leading-tight min-[1024px]:text-[44px]" style={{ fontFamily: "var(--font-marketing-heading)", color: paper }}>
          How the numbers are produced
        </h1>
        <p className="mt-5 max-w-[65ch] text-[16px] leading-relaxed min-[1024px]:text-[17px]" style={{ fontFamily: body, color: muted }}>
          Every figure on PEIC traces back to a named source and a stated update schedule. This page explains where each
          number comes from, how often it can change, what the dates beside it mean, and where its limits are. Where a
          source doesn&apos;t actually back a number — or only informs it indirectly — this page says so, rather than
          implying a live feed that doesn&apos;t exist.
        </p>

        {/* Source hierarchy */}
        <div className="mt-16 flex flex-col gap-5">
          <SectionHeading eyebrow="Source hierarchy" title="Which source wins when two disagree" id="source-hierarchy" />
          <Points
            items={[
              <>
                <strong style={{ color: paper }}>Pakistan&apos;s official publishers come first.</strong>{" "}The State Bank of Pakistan (SBP) for money,
                rates, reserves, the exchange rate and the balance of payments; the Pakistan Bureau of Statistics (PBS) for prices, industrial output and
                trade; the Finance Division for the federal budget.
              </>,
              <>
                <strong style={{ color: paper }}>Where PBS publishes before SBP</strong>{" "}(CPI, core inflation, large-scale manufacturing, the trade
                balance, exports and imports), the newer PBS figure is shown as soon as it is recorded; SBP&apos;s own series still supplies the history
                and the charts.
              </>,
              <>
                <strong style={{ color: paper }}>International sources fill what Pakistan&apos;s publishers do not cover:</strong>{" "}the World Bank for
                annual GDP growth and cross-country comparisons, the US Federal Reserve Bank of St. Louis (FRED) for US rates and inflation, and
                commercial market-data services for commodity prices and exchange rates (see below).
              </>,
              <>
                <strong style={{ color: paper }}>PEIC never fills a gap with its own guess.</strong>{" "}If no source has a figure, the figure is missing
                and labelled as such, rather than estimated.
              </>,
            ]}
          />
        </div>

        {/* Data sources */}
        <div className="mt-16 flex flex-col gap-8">
          <SectionHeading eyebrow="Data sources" title="What's taken, how often, how it's transformed" id="sources" />

          <div className="flex flex-col gap-5">
            <SourceCard name="SBP — State Bank of Pakistan">
              <Field label="What's taken">
                20 indicators from SBP EasyData: foreign reserves, bank reserves, USD/PKR, policy rate, CPI inflation,
                core inflation, WPI inflation, 3-month T-bill and 3-year PIB yields, remittances, current account, trade
                balance, money supply (M2), exports, imports, FDI inflows, REER, large-scale manufacturing (LSM),
                private credit growth, and the fiscal balance. Net liquid foreign-exchange reserves come from SBP&apos;s
                weekly reserves release.
              </Field>
              <Field label="How often">
                A scheduled collection job copies new SBP observations into PEIC&apos;s own database once a day (weekly
                for net liquid reserves); the website reads from that database, not from SBP directly. Pages reuse what
                they have read for up to 24 hours for monthly series, and up to 6 hours for series that can change on any
                business day (the policy rate, T-bill and PIB auction yields, weekly M2, private credit growth). A new SBP
                release therefore normally appears within a day of the collection job seeing it.
              </Field>
              <Field label="How it's transformed">
                Raw units are converted for readability (e.g. millions to billions of USD for reserves, trade, and
                remittances). LSM is published as a quantum index, so its year-on-year growth rate is computed here as{" "}
                <Code>(latest / same_month_last_year − 1) × 100</Code>
              </Field>
              <Field label="If the source is unreachable">
                The indicator falls back, in order: the most recent value already stored, then a last-known-good cached
                value regardless of age, then a static snapshot as a final resort. Each state is visibly labelled on the
                indicator, never presented as current when it isn&apos;t.
              </Field>
            </SourceCard>

            <SourceCard name="PBS — Pakistan Bureau of Statistics">
              <Field label="What's taken">
                The monthly CPI release (headline, core/NFNE, and the 12-group category breakdown that powers the
                Personal Inflation Calculator), the weekly Sensitive Price Indicator (SPI), and advance releases of
                LSM, trade balance, exports and imports.
              </Field>
              <Field label="How often">
                PBS usually publishes CPI in the first days of each month and SPI every Friday. PEIC&apos;s release
                calendar is checked on a schedule, but scheduled checks can run hours late, so a new PBS figure may take
                several hours — occasionally longer — to appear. The 12-group CPI breakdown is currently imported by hand
                after each monthly release rather than automatically, so it can trail the headline figure by some days;
                the month it refers to is always shown beside it.
              </Field>
              <Field label="How it's transformed">
                CPI figures are extracted directly from PBS&apos;s published Monthly Inflation Report PDF and SPI from
                its published spreadsheet — never scraped from a rendered web page. The extraction explicitly checks
                that a matched figure is labelled year-on-year rather than month-on-month before accepting it, and the
                12-group category breakdown is validated (all groups present, weights summing to roughly 100,
                plausible YoY range) before being stored.
              </Field>
              <Field label="If the source is unreachable">
                The weekly SPI figure has no static fallback — it simply doesn&apos;t update rather than show a stale
                or invented number. The monthly CPI figures fall back to whatever SBP EasyData is separately reporting
                for the same period.
              </Field>
            </SourceCard>

            <SourceCard name="Markets, exchange rates and US data">
              <Field label="What's taken">
                Gold, silver, Brent and WTI crude oil, natural gas, the US Dollar Index and the US 10-year Treasury yield
                come from commercial market-data services (Yahoo Finance, with Twelve Data for some metals and the dollar
                index). PKR cross-rates against the euro, pound and riyal come from Yahoo Finance; the US federal funds
                rate and US CPI inflation come from FRED, the St. Louis Fed&apos;s public database, which also backs some
                commodity series when a market feed is unavailable.
              </Field>
              <Field label="How often">
                Market quotes are refreshed about once an hour while markets are open; they are delayed quotes, not a
                tick-by-tick feed, and should not be used for trading. FRED series are monthly and are collected weekly.
              </Field>
              <Field label="How it's transformed">
                Shown as published by the provider. Gold in Pakistani rupees per tola is PEIC&apos;s own conversion of
                the international price using the stated exchange rate, so it can differ from local bullion-market
                rates, which include local premiums and taxes.
              </Field>
            </SourceCard>

            <SourceCard name="World Bank">
              <Field label="What's taken">
                GDP growth (annual %) as a headline indicator; population, and the agriculture/industry/services shares
                of GDP are also fetched but only the latter three are currently surfaced, in the cross-country
                Comparisons tool.
              </Field>
              <Field label="How often">Collected weekly — the underlying indicators are themselves only updated by the World Bank a few times a year.</Field>
              <Field label="How it's transformed">Used as published, with no unit conversion.</Field>
              <Field label="If the source is unreachable">
                GDP growth falls back to a last-known-good cached value regardless of age, then a static snapshot.
                Population and the sector-composition series have no static fallback and simply don&apos;t render if
                the live fetch fails.
              </Field>
            </SourceCard>

            <SourceCard name="Fixed reference datasets (SBP and Finance Division files)">
              <Field label="What's taken">
                The interest-rate, bond-yield and government-debt pages are built from official files downloaded from SBP
                (EasyData exports and SBP&apos;s published archives) and the Finance Division&apos;s debt publications.
                Each file is stored with its source address, its download date and a checksum, and the checksum is
                verified before any figure is read from it.
              </Field>
              <Field label="How often">
                Refreshed by hand when the publisher releases new data, so these pages can trail the publisher until
                the next refresh. Each page shows the date its data runs to.
              </Field>
              <Field label="Example">
                The{" "}
                <Link href="/pakistan-government-debt" style={link}>
                  Pakistan government debt page
                </Link>{" "}
                is built this way from SBP&apos;s quarterly debt statistics and the Finance Division&apos;s Annual Debt Review, with each
                figure&apos;s date and source beside it.
              </Field>
            </SourceCard>

            <SourceCard name="IMF — International Monetary Fund">
              <Field label="What's actually shown">
                There is no automated IMF data feed anywhere in the platform. Where IMF figures appear — for example,
                reserve-adequacy benchmarks referenced in explanatory text — they are transcribed by hand from IMF
                publications and cited, not fetched live.
              </Field>
            </SourceCard>
          </div>
        </div>

        {/* Dates */}
        <div className="mt-16 flex flex-col gap-5">
          <SectionHeading eyebrow="Dates" title="Reference period, publication date and last update" id="dates" />
          <Prose>Three different dates can sit behind one number, and PEIC keeps them apart:</Prose>
          <Points
            items={[
              <>
                <strong style={{ color: paper }}>Reference period</strong>{" "}— the month, week or day the figure describes. &quot;CPI 6.1%, Oct 2026&quot;
                is October&apos;s inflation, even though PBS published it in November. The &quot;as of&quot; date beside a figure is this date.
              </>,
              <>
                <strong style={{ color: paper }}>Publication date</strong>{" "}— when the official source released it. The economic calendar lists past
                and expected release dates.
              </>,
              <>
                <strong style={{ color: paper }}>Last update</strong>{" "}— when PEIC last collected it. A figure can be collected today and still describe
                a month that ended weeks ago; that is normal for monthly statistics and does not make the figure out of date.
              </>,
            ]}
          />
        </div>

        {/* Delays */}
        <div className="mt-16 flex flex-col gap-5">
          <SectionHeading eyebrow="Delays" title="When a figure is late" id="delays" />
          <Prose>
            Every indicator has an expected update rhythm (daily, weekly, monthly, quarterly or annual). When the newest
            stored figure is older than that rhythm allows — because the publisher is late, or because PEIC&apos;s
            collection job missed a run — the indicator is marked as stale rather than shown as current.
          </Prose>
        </div>

        {/* Revisions */}
        <div className="mt-16 flex flex-col gap-5">
          <SectionHeading eyebrow="Revisions" title="When the source revises a figure" id="revisions" />
          <Prose>
            Official statistics are revised: SBP revises the balance of payments and reserves, PBS revises
            large-scale manufacturing and trade, and GDP is revised for years afterwards. PEIC shows the latest version
            the source publishes. When a revised value is collected it replaces the earlier one, so a chart can change
            slightly between visits. PEIC does not keep a public archive of each published vintage; for the first-release
            value, consult the source&apos;s original publication.
          </Prose>
          <Prose>
            Historical series are shown as far back as the source publishes them, and a gap in the source stays a gap: SBP&apos;s quarterly debt
            statistics, for example, skip the three quarters after June 2009, and the government debt page says so instead of filling them in.
          </Prose>
        </div>

        {/* Official vs calculated */}
        <div className="mt-16 flex flex-col gap-5">
          <SectionHeading eyebrow="Official, calculated, estimated" title="What PEIC computes itself" id="calculations" />
          <Points
            items={[
              <>
                <strong style={{ color: paper }}>Official figures</strong>{" "}are shown as published (with unit conversions only), and name their source.
              </>,
              <>
                <strong style={{ color: paper }}>Derived figures</strong>{" "}are calculated by PEIC from official inputs: year-on-year growth from an
                index (LSM), real interest rates (policy rate minus CPI inflation), PKR conversions of international prices, spreads and cumulative
                changes. The page explains the calculation wherever one is shown.
              </>,
              <>
                <strong style={{ color: paper }}>Modelled estimates</strong>{" "}appear in one place: the members-only Public Debt Tracker&apos;s running
                estimate of today&apos;s public debt, labelled &quot;Nowcast · not official&quot;. Pakistan publishes its debt once a quarter, so the
                estimate starts from the latest official SBP figure and adds the change implied by the pace of the last official year (domestic debt in
                rupees, external debt in US dollars at the official exchange rate). It is not an official figure and not a forecast: it is never calculated
                for a future date, it stops if no new official figure arrives within about six months, and it is replaced by SBP&apos;s number when the
                next quarter is published.
              </>,
              <>
                <strong style={{ color: paper }}>Projections and scenarios</strong>{" "}exist only in the Decision Support Lab, and only from numbers you
                enter. They illustrate &quot;what if&quot;; they are not forecasts of the economy and not financial advice.
              </>,
              <>
                <strong style={{ color: paper }}>AI-written text</strong>{" "}(the assistant and written commentary) explains figures from the sources above. It is
                not a source of figures, and it can make mistakes; the numbers on the page are the reference.
              </>,
            ]}
          />
        </div>

        {/* Personal Inflation Calculator */}
        <div className="mt-16 flex flex-col gap-5">
          <SectionHeading eyebrow="Decision Support Lab" title="Personal Inflation Calculator" />
          <p className="max-w-[65ch] text-[16px] leading-relaxed" style={{ fontFamily: body, color: muted }}>
            Uses PBS&apos;s own official 12-group CPI basket (Food & Non-Alcoholic Beverages, Alcoholic Beverages &
            Tobacco, Clothing & Footwear, Housing/Water/Electricity/Gas & Fuels, Furnishing & Household Equipment,
            Health, Transport, Communication, Recreation & Culture, Education, Restaurants & Hotels, Miscellaneous) —
            the same groups and year-on-year rates PBS publishes each month, never a custom or invented basket.
          </p>
          <p className="max-w-[65ch] text-[16px] leading-relaxed" style={{ fontFamily: body, color: muted }}>
            You enter how your own spending splits across those 12 groups (as percentages, or as PKR amounts that are
            converted to percentages of your total). Your rate and the official rate are both computed the same way —
            each group&apos;s year-on-year inflation rate, weighted by a spending distribution:
          </p>
          <Code>{"personal or official rate = Σ (group's weight% ÷ 100) × (group's YoY inflation%)"}</Code>
          <p className="max-w-[65ch] text-[16px] leading-relaxed" style={{ fontFamily: body, color: muted }}>
            Your result uses your entered weights; the official CPI benchmark uses PBS&apos;s own published weights
            for the average household — same formula, different weights. The gap between the two is broken down by
            category, and the categories responsible for the largest share of that gap are surfaced as the
            &quot;top drivers.&quot; A difference smaller than 0.3 percentage points is treated as &quot;in line with&quot;
            the national average rather than meaningfully higher or lower, to avoid reading too much into
            rounding-level noise.
          </p>
        </div>

        {/* Economic Health Score */}
        <div className="mt-16 flex flex-col gap-5">
          <SectionHeading eyebrow="Decision Support Lab" title="Personal Economic Health Score" />
          <p className="max-w-[65ch] text-[16px] leading-relaxed" style={{ fontFamily: body, color: muted }}>
            A deterministic 0–100 score — not an AI estimate — averaged across up to six categories, each a plain
            formula over numbers you&apos;ve already entered into the Lab&apos;s other calculators. A category is only
            included once you&apos;ve given it enough to work with, so using one tool still produces an honest partial
            score rather than a padded one.
          </p>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] border-collapse text-[15px]" style={{ fontFamily: body, color: paper }}>
              <thead>
                <tr className="border-b" style={{ borderColor: "var(--ink-raised)" }}>
                  <th className="py-2 pr-4 text-left font-medium" style={{ color: muted }}>Category</th>
                  <th className="py-2 pr-4 text-left font-medium" style={{ color: muted }}>Formula</th>
                  <th className="py-2 text-left font-medium" style={{ color: muted }}>Needs</th>
                </tr>
              </thead>
              <tbody className="align-top">
                {[
                  ["Personal Inflation", "100 − max(0, your rate − 5) × 6", "Your personal inflation rate"],
                  ["Inflation Exposure", "75 − (your rate − official rate) × 8", "A real household allocation (not just the CPI default)"],
                  ["Budget Balance", "50 + savings rate% × 2, where savings rate = (income − spending) ÷ income", "Monthly income and spending"],
                  ["Purchasing Power", "100 − income erosion% × 8", "Recent real-income erosion"],
                  ["Salary Growth", "50 + real raise change% × 10", "A recorded raise above 0%"],
                  ["Savings Protection", "min(100, months of spending covered ÷ 6 × 100), minus a penalty above 10% projected erosion", "Savings amount and monthly spending"],
                ].map(([cat, formula, needs]) => (
                  <tr key={cat} className="border-b" style={{ borderColor: "var(--ink-raised)" }}>
                    <td className="py-3 pr-4 font-medium">{cat}</td>
                    <td className="py-3 pr-4" style={{ fontFamily: "var(--font-marketing-data)", color: muted }}>{formula}</td>
                    <td className="py-3" style={{ color: muted }}>{needs}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="max-w-[65ch] text-[16px] leading-relaxed" style={{ fontFamily: body, color: muted }}>
            Every category score is clamped to 0–100. The overall score is the plain average of whichever categories
            have enough data, rounded to the nearest whole number. Categories scoring 70 or above are called out as
            strengths; categories below 50 are called out as weaknesses.
          </p>
        </div>
        {/* Limitations */}
        <div className="mt-16 flex flex-col gap-5">
          <SectionHeading eyebrow="Limitations" title="What PEIC is not" id="limitations" />
          <Points
            items={[
              <>PEIC is an independent information service. It is not affiliated with, endorsed by or speaking for SBP, PBS, the Finance Division, the IMF or the World Bank.</>,
              <>Figures are collected automatically and checked by rules, not reviewed by hand before they appear. A source error, a format change at the source or a missed collection run can show up on the site until it is caught.</>,
              <>Market prices are delayed and indicative. Converted prices (such as gold per tola) are calculations, not quotes you can deal at.</>,
              <>Nothing on PEIC is investment, tax, legal or financial advice. Check the official source before relying on a figure for a decision.</>,
            ]}
          />
          <Prose>
            Found a figure that doesn&apos;t match its source? Please e-mail{" "}
            <a href="mailto:feedback.peic@gmail.com" style={link}>
              feedback.peic@gmail.com
            </a>{" "}
            with the page and the source you compared it against.
          </Prose>
        </div>
      </main>

      <MarketingFooter />
    </div>
  );
}
