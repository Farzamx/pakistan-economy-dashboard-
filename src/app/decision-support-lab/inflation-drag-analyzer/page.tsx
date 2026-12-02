import type { Metadata } from "next";
import Sidebar from "@/components/Sidebar";
import ToolBreadcrumb from "@/components/decisionSupportLab/ToolBreadcrumb";
import InflationDragAnalyzerHero from "@/components/inflationDragAnalyzer/InflationDragAnalyzerHero";
import InflationDragAnalyzerCalculator from "@/components/inflationDragAnalyzer/InflationDragAnalyzerCalculator";
import { getLatestCpiCategoryBreakdown } from "@/lib/data/cpiCategoryBreakdown";
import { SITE_URL, SITE_NAME, SOCIAL_IMAGES } from "@/lib/seoConfig";

const PAGE_URL = `${SITE_URL}/decision-support-lab/inflation-drag-analyzer`;
const TITLE = "Inflation Drag Analyzer | PEIC Decision Support Lab";
const DESCRIPTION = "See exactly how much inflation reduced your wealth over time, visually decomposed from starting wealth to real ending value.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: PAGE_URL },
  openGraph: { title: TITLE, description: DESCRIPTION, url: PAGE_URL, siteName: SITE_NAME, type: "website", images: SOCIAL_IMAGES },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: SOCIAL_IMAGES },
};

export const revalidate = 3600;

export default async function InflationDragAnalyzerPage() {
  const breakdown = await getLatestCpiCategoryBreakdown();

  return (
    <div className="flex min-h-screen w-full">
      <Sidebar />
      <main className="min-w-0 flex-1 px-6 py-8 sm:px-10 lg:px-16">
        <div className="flex flex-col gap-10">
          <ToolBreadcrumb toolId="inflation-drag-analyzer" />

          <InflationDragAnalyzerHero />

          <InflationDragAnalyzerCalculator breakdown={breakdown} />
        </div>
      </main>
    </div>
  );
}
