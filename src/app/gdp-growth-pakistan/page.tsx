import type { Metadata } from "next";
import { getGdpKpi } from "@/lib/data/worldBank";
import { getQuarterlyGdpKpi } from "@/lib/data/quarterlyGdp";
import SeoPageLayout from "@/components/seo/SeoPageLayout";
import { trendAnalysis } from "@/lib/seoAnalysis";
import { SITE_URL, SITE_NAME, SOCIAL_IMAGES, getRelatedLinks } from "@/lib/seoConfig";

const SLUG = "gdp-growth-pakistan";
const PAGE_URL = `${SITE_URL}/${SLUG}`;
const TITLE = "Pakistan GDP Growth Rate — Latest Data & Analysis";
const DESCRIPTION =
  "Pakistan's current GDP growth rate, quarterly trend chart, and a plain-English explanation of what GDP growth means and why it matters for the economy.";

// Without this the route is prerendered once per deploy (Cache-Control s-maxage of a year), so a new release, a new quote and the freshness badge's verdict
// stay frozen at the last deploy's values. An hour keeps the page current without re-reading the sources on every request (pre-deployment fixes, 30 Nov 2026).
export const revalidate = 3600;

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: PAGE_URL },
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    url: PAGE_URL,
    siteName: SITE_NAME,
    type: "website",
    images: SOCIAL_IMAGES,
  },
  twitter: {
    card: "summary_large_image",
    title: TITLE,
    description: DESCRIPTION,
    images: SOCIAL_IMAGES,
  },
};

export default async function GdpGrowthPage() {
  const [gdpKpi, quarterlyGdp] = await Promise.all([getGdpKpi(), getQuarterlyGdpKpi()]);

  return (
    <SeoPageLayout
      canonicalPath={`/${SLUG}`}
      title="Pakistan GDP Growth Rate"
      subtitle="Annual and quarterly growth of Pakistan's total output: agriculture, industry and services."
      kpiLabel="Annual GDP Growth (Latest)"
      kpiValue={`${gdpKpi.value}%`}
      kpiChange={gdpKpi.change}
      kpiTrend={gdpKpi.trend}
      kpiSourceNote={`Source: ${gdpKpi.source ?? "World Bank"}${gdpKpi.latestDate ? ` · ${gdpKpi.latestDate}` : ""}`}
      kpiQuality={gdpKpi}
      chartTitle="Quarterly GDP Growth (YoY)"
      chartData={quarterlyGdp.trend}
      chartColor="#38bdf8"
      chartUnit="%"
      chartGradientId="seoGdpGradient"
      chartCaption={`Source: ${quarterlyGdp.kpi.source ?? "SBP / PBS"}, real GVA growth, year-over-year — updated roughly six weeks after each quarter ends.`}
      secondaryStats={[
        { label: "Latest Quarter", value: `${quarterlyGdp.kpi.value}%` },
        { label: "Data Status", value: quarterlyGdp.isFallback ? "Fallback estimate" : "Latest published" },
      ]}
      explanation={[
        "GDP (Gross Domestic Product) growth measures how fast the total value of goods and services produced in Pakistan is increasing compared to a year earlier. It's calculated across three sectors: agriculture, industry, and services.",
        "Pakistan's GDP growth is published annually by the Ministry of Finance and the Pakistan Bureau of Statistics, with a more granular quarterly figure (real GVA growth) released roughly six weeks after each quarter ends.",
        "Growth above 5% is generally considered strong for Pakistan, 2-5% is moderate, and below 2% signals a weak economy. Negative growth means the economy is shrinking — a recession.",
      ]}
      whyItMatters={[
        "GDP growth is the headline number used to judge whether Pakistan's economy is creating jobs, raising incomes, and reducing poverty. Pakistan generally needs growth above 5% to meaningfully outpace its fast-growing population and reduce poverty over time.",
        "Slower growth typically means fewer new jobs, weaker tax revenue for the government, and less room for businesses to expand — which is why GDP growth is watched closely by investors, policymakers, and international lenders like the IMF.",
      ]}
      faq={[
        {
          question: "What is Pakistan's current GDP growth rate?",
          answer: `Pakistan's most recently reported annual GDP growth rate is ${gdpKpi.value}%, based on ${gdpKpi.source ?? "World Bank"} data. This dashboard updates the figure automatically as new official data is released.`,
        },
        {
          question: "Who calculates Pakistan's GDP?",
          answer: "Pakistan's GDP is calculated and published by the Pakistan Bureau of Statistics (PBS), in coordination with the Ministry of Finance, covering agriculture, industry, and services output.",
        },
        {
          question: "What is considered a good GDP growth rate for Pakistan?",
          answer: "Growth above 5% is generally considered strong for Pakistan, 2-5% is moderate, and below 2% is considered weak. Negative growth indicates a recession.",
        },
        {
          question: "What's the difference between annual and quarterly GDP growth?",
          answer: "Annual GDP growth covers a full fiscal year (July-June in Pakistan). Quarterly GDP growth (YoY) compares a single quarter to the same quarter a year earlier, revealing momentum faster than the annual figure.",
        },
      ]}
      dataNotes={[
        { label: "Unit", value: "Percent, real growth (after inflation)" },
        { label: "Two series", value: "Headline: the World Bank's annual GDP growth for Pakistan. Chart: SBP's quarterly real GVA growth (from PBS national accounts), year on year." },
      ]}
      methodology={[
        "PBS compiles Pakistan's national accounts by fiscal year (July to June) and publishes provisional estimates that are later revised. The quarterly chart is SBP's compilation of PBS quarterly real gross value added, compared with the same quarter a year earlier.",
        "The headline annual figure is the World Bank's series, which follows the official estimates with a lag; it can differ from PBS's latest provisional estimate for the most recent year.",
      ]}
      limitations={[
        "No long official annual series is shown here: the annual figure is the latest World Bank value, and the quarterly chart covers recent quarters only.",
        "Recent quarters are provisional and are revised as PBS updates its estimates; quarterly growth is volatile, especially in agriculture.",
      ]}
      analysis={trendAnalysis(quarterlyGdp.trend, { format: (v) => `${v.toFixed(2)}%`, subject: "quarterly real GVA growth", differenceUnit: "percentage points" })}
      relatedLinks={getRelatedLinks(SLUG)}
    />
  );
}
