import type { Metadata } from "next";
import Link from "next/link";
import { DataPageShell, type ShellTile } from "@/components/seo/DataPageShell";
import { LockGlyph } from "@/components/seo/MembersAwareLink";
import ForexWorkspace from "@/components/forex/ForexWorkspace";
import { getForexDataset } from "@/lib/forex/data";
import { changeOver, formatRate, formatSignedPercent, inversePercent, sliceRange } from "@/lib/forex/math";
import { CURRENCIES, PAIRS, PAIR_BY_ID, type PairId } from "@/lib/forex/pairs";
import { formatDate } from "@/lib/policyRate/format";
import { SITE_NAME, SITE_URL, SOCIAL_IMAGES, getRelatedLinks } from "@/lib/seoConfig";

// Forex Intelligence (G45): one public page for the rupee's exchange rates, replacing the four single-pair pages (/usd-pkr-exchange-rate and the EUR, GBP
// and SAR pages, now 308 redirects to /forex?pair=…). Public by owner decision (18 Dec 2026). It reads only public market quotes (Yahoo Finance,
// indicative) and the State Bank's published monthly average; no member data, no database write.

const SLUG = "forex";
const PAGE_URL = `${SITE_URL}/${SLUG}`;
const TITLE = "Forex Intelligence — PKR Exchange Rates, Charts & Converter";
const DESCRIPTION =
  "The Pakistani rupee against the US dollar, euro, pound, riyal, dirham, yen, yuan and Swiss franc: latest rates, history, comparison, volatility and a currency converter.";

// The market history behind the page is cached for an hour (src/lib/forex/data.ts), so the page is regenerated on the same rhythm.
export const revalidate = 3600;

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: PAGE_URL },
  openGraph: { title: TITLE, description: DESCRIPTION, url: PAGE_URL, siteName: SITE_NAME, type: "website", images: SOCIAL_IMAGES },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: SOCIAL_IMAGES },
};

const TILE_PAIRS: PairId[] = ["USDPKR", "EURPKR", "GBPPKR", "SARPKR"];

export default async function ForexPage() {
  const data = await getForexDataset();
  const byId = new Map(data.pairs.map((p) => [p.id, p]));
  const latest = (id: PairId) => {
    const h = byId.get(id);
    return h?.daily[h.daily.length - 1] ?? h?.monthly[h.monthly.length - 1] ?? null;
  };
  const usd = latest("USDPKR");
  const usdYear = (() => {
    const h = byId.get("USDPKR");
    return h ? changeOver(sliceRange(h.daily, 12)) : null;
  })();
  const official = data.official?.points[data.official.points.length - 1] ?? null;
  const firstMonthly = byId.get("USDPKR")?.monthly[0] ?? null;

  const tiles: ShellTile[] = TILE_PAIRS.map((id) => {
    const p = PAIR_BY_ID.get(id)!;
    const l = latest(id);
    return {
      label: `${p.base}/${p.quote}`,
      value: l ? `Rs ${formatRate(l.value, p.decimals)}` : "Unavailable",
      date: l ? `close on ${formatDate(l.date)}` : "market data unavailable",
      note: `Rupees per ${CURRENCIES[p.base].name} · indicative`,
    };
  });

  const faq = [
    {
      question: "What is the dollar rate in Pakistan today?",
      answer: usd
        ? `The latest indicative market close for USD/PKR on this page is Rs ${formatRate(usd.value, 2)} per US dollar, for ${formatDate(usd.date)} (Yahoo Finance; refreshed about hourly). It is a mid-market reference, not the rate a bank or exchange company will deal at.${official ? ` The State Bank of Pakistan's official monthly average was Rs ${formatRate(official.value, 2)} for ${formatDate(official.date).replace(/^\d+ /, "")}.` : ""}`
        : "The market-rate provider is not answering at the moment; the page tries again within the hour. The State Bank of Pakistan's official monthly average is shown on the page when available.",
    },
    {
      question: "Has the rupee weakened against the dollar over the past year?",
      answer: usdYear
        ? `Between ${formatDate(usdYear.from.date)} and ${formatDate(usdYear.to.date)}, USD/PKR moved from ${formatRate(usdYear.from.value, 2)} to ${formatRate(usdYear.to.value, 2)} (${formatSignedPercent(usdYear.percent)}). Because the rate is rupees per dollar, a rise means the rupee weakened; in the rupee's own terms the move was ${formatSignedPercent(inversePercent(usdYear.percent))} against the dollar.`
        : "Not enough daily history is available right now to measure the year's change.",
    },
    {
      question: "Why do the market rate and the State Bank's rate differ?",
      answer: "They measure different things. The State Bank publishes the average interbank rate over a whole month, after the month ends. The market figures on this page are closing rates for single days. In a month with a sharp move the two can differ by several rupees.",
    },
    {
      question: "How are CNY/PKR and CHF/PKR calculated?",
      answer: "The market-data provider publishes no usable direct quote for them, so PEIC calculates them from two direct quotes on each date both exist: CNY/PKR = USD/PKR ÷ USD/CNY, and CHF/PKR = USD/PKR ÷ USD/CHF. They are labelled \"calculated cross\" wherever they appear.",
    },
    {
      question: "Can I use the converter for a real transaction?",
      answer: "Use it as a guide only. It converts at indicative mid-market closing rates; banks, exchange companies and card networks apply their own buying and selling rates and fees, and the open-market rate in Pakistan can differ from the interbank rate.",
    },
  ];

  return (
    <DataPageShell
      path={`/${SLUG}`}
      title="Forex Intelligence"
      lead={
        <>
          The Pakistani rupee against eight currencies, with the major crosses between them: the latest rates, how they moved, how they compare and what an amount
          converts to. Market rates are indicative; the State Bank&rsquo;s official monthly average is shown separately. Methods are in the{" "}
          <Link href="/methodology" className="text-pe-accent hover:underline">methodology</Link>.{" "}
          <span className="text-pe-text-3">
            This page is open to everyone; linked pages marked <LockGlyph /> need a free account.
          </span>
        </>
      }
      tiles={tiles}
      facts={[
        { label: "Market source", value: "Yahoo Finance chart data (indicative mid-market closing rates), fetched by PEIC's server and cached for about an hour" },
        { label: "Official source", value: "State Bank of Pakistan, monthly average interbank USD/PKR (SBP EasyData), through PEIC's existing SBP data pipeline" },
        { label: "Pairs", value: `${PAIRS.length} pairs: ${PAIRS.map((p) => `${p.base}/${p.quote}${p.method === "derived" ? " (calculated)" : ""}`).join(", ")}` },
        { label: "History", value: `Daily closes for about the last year; monthly closes${firstMonthly ? ` from ${formatDate(firstMonthly.date).replace(/^\d+ /, "")}` : " for about ten years"}` },
        { label: "Last assembled", value: `${formatDate(data.fetchedAt.slice(0, 10))}, ${data.fetchedAt.slice(11, 16)} UTC` },
        { label: "Type", value: "Market rates are indicative; the SBP series is official; changes, indexes and volatility are PEIC calculations" },
      ]}
      methodology={[
        "Market rates are the provider's daily closing rates over the last year and month-end closes over about ten years. A pair the provider does not publish (CNY/PKR, CHF/PKR) is calculated from two published quotes on each date both exist; no date is filled in or interpolated.",
        "Changes compare the last observation in a period with the last observation on or before its start. Indexed charts set every selected series to 100 on the first date they all share. Volatility is the standard deviation of daily (or monthly) log changes, scaled to a year by √252 (or √12); it is not shown when a period has fewer than 15 changes.",
        "The converter uses each pair's latest close: a direct quote when one exists, its inverse for the opposite direction, and otherwise a cross through the rupee. The result shows which of these it used and the date of the oldest quote involved.",
      ]}
      limitations={[
        "Indicative mid-market rates: not the buying or selling rate of any bank or exchange company, and not the open-market rate.",
        "The provider's data can be revised or briefly unavailable; when a pair cannot be loaded the page says so rather than showing an old number as current.",
        "Only USD/PKR has an official series here (the State Bank's monthly average); the other currencies are market rates only.",
      ]}
      faq={faq}
      related={getRelatedLinks(SLUG)}
    >
      <ForexWorkspace data={data} />
    </DataPageShell>
  );
}
