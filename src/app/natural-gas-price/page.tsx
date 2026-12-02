import type { Metadata } from "next";
import { getNaturalGasKpi } from "@/lib/data/fred";
import { getNaturalGasHistory } from "@/lib/data/yfinance";
import SeoPageLayout from "@/components/seo/SeoPageLayout";
import type { TrendPoint } from "@/components/charts/TrendLineChart";
import { SITE_URL, SITE_NAME, getRelatedLinks, SOCIAL_IMAGES } from "@/lib/seoConfig";
import { formatMonthLabel } from "@/lib/formatMonthLabel";

const SLUG = "natural-gas-price";
const PAGE_URL = `${SITE_URL}/${SLUG}`;
const TITLE = "Natural Gas Price (Henry Hub) — Latest Rate & Trend";
const DESCRIPTION =
  "Henry Hub natural gas price, a global benchmark that shapes the cost of the LNG Pakistan imports, with a 10-year trend and the energy-bill impact.";

// Without this the route is prerendered once per deploy (Cache-Control s-maxage of a year), so a new release, a new quote and the freshness badge's verdict
// stay frozen at the last deploy's values. An hour keeps the page current without re-reading the sources on every request (pre-deployment fixes, 30 Nov 2026).
export const revalidate = 3600;

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: PAGE_URL },
  openGraph: { title: TITLE, description: DESCRIPTION, url: PAGE_URL, siteName: SITE_NAME, type: "website", images: SOCIAL_IMAGES },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: SOCIAL_IMAGES },
};

export default async function NaturalGasPage() {
  const [natGasKpi, natGasHistory] = await Promise.all([
    getNaturalGasKpi(),
    getNaturalGasHistory(),
  ]);

  const chartData: TrendPoint[] | null = natGasHistory
    ? natGasHistory.map((p) => ({ month: formatMonthLabel(p.date), value: p.close }))
    : null;

  return (
    <SeoPageLayout
      canonicalPath={`/${SLUG}`}
      title="Natural Gas Price"
      subtitle="Henry Hub natural gas futures: the US benchmark and a reference for the LNG Pakistan imports."
      kpiLabel="Natural Gas (Henry Hub, Latest)"
      kpiValue={`$${natGasKpi.value}/MMBtu`}
      kpiChange={natGasKpi.change}
      kpiTrend={natGasKpi.trend}
      kpiSourceNote={`Source: ${natGasKpi.source ?? "Yahoo Finance / FRED"}${natGasKpi.latestDate ? ` · ${natGasKpi.latestDate}` : ""}`}
      kpiQuality={natGasKpi}
      chartTitle="Natural Gas (USD/MMBtu) — 10-Year Historical Trend"
      chartData={chartData}
      chartUnavailableNote="Historical chart data is currently unavailable."
      chartColor="#38bdf8"
      chartUnit=""
      chartGradientId="seoNatGasGradient"
      chartCaption="Source: Yahoo Finance, Henry Hub natural gas futures (NG=F), monthly closes."
      explanation={[
        "Henry Hub, located in Louisiana, is the pricing point that underlies the main US natural gas futures contract and one of the most widely referenced global gas benchmarks, alongside European (TTF) and Asian LNG spot prices.",
        "Pakistan's domestic natural gas fields have been in structural decline for years, forcing a growing reliance on imported Liquefied Natural Gas (LNG) to meet electricity generation, industrial, and household demand — a shortfall that has widened noticeably over the past decade.",
        "LNG cargo pricing in Asia is typically referenced against regional Asian spot benchmarks rather than Henry Hub directly, but Henry Hub remains a widely watched global gas-price signal and a rough directional indicator of broader global gas market conditions that also influence Asian LNG pricing.",
      ]}
      whyItMatters={[
        "As domestic gas production declines, Pakistan's exposure to global LNG prices grows — a sustained rise in global gas prices raises the cost of imported LNG, adding to the energy import bill alongside crude oil.",
        "Natural gas and LNG are key inputs for domestic electricity generation and fertilizer production, so global gas price swings feed through into Pakistan's power tariffs and, from there, into broader industrial costs and consumer inflation.",
      ]}
      faq={[
        {
          question: "What is the natural gas price right now?",
          answer: `Henry Hub natural gas is currently trading at $${natGasKpi.value} per MMBtu, according to ${natGasKpi.source ?? "Yahoo Finance"}.`,
        },
        {
          question: "Why might the historical chart not match the latest price?",
          answer: "The latest price is a delayed quote that refreshes through the day. The historical chart plots monthly closing prices from Yahoo Finance futures data, so its most recent point can be up to several weeks old — it's built for viewing the long-term trend, not for reading today's price.",
        },
        {
          question: "Why does Pakistan care about a US gas benchmark like Henry Hub?",
          answer: "While Pakistan's imported LNG is typically priced against Asian regional benchmarks rather than Henry Hub directly, Henry Hub remains one of the most widely watched global natural gas price signals and correlates with broader global gas market conditions that also shape Asian LNG pricing.",
        },
        {
          question: "Why does Pakistan import so much LNG now?",
          answer: "Pakistan's domestic natural gas fields have been in structural decline for years, while demand from power generation, industry, and households has kept growing — forcing a rising reliance on imported LNG to close the gap.",
        },
      ]}
      relatedLinks={getRelatedLinks(SLUG)}
    />
  );
}
