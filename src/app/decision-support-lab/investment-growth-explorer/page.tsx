import type { Metadata } from "next";
import Sidebar from "@/components/Sidebar";
import ToolBreadcrumb from "@/components/decisionSupportLab/ToolBreadcrumb";
import InvestmentGrowthExplorerHero from "@/components/investmentGrowthExplorer/InvestmentGrowthExplorerHero";
import InvestmentGrowthExplorerCalculator from "@/components/investmentGrowthExplorer/InvestmentGrowthExplorerCalculator";
import { getLatestCpiCategoryBreakdown } from "@/lib/data/cpiCategoryBreakdown";
import { SITE_URL, SITE_NAME, SOCIAL_IMAGES } from "@/lib/seoConfig";

const PAGE_URL = `${SITE_URL}/decision-support-lab/investment-growth-explorer`;
const TITLE = "Investment Growth Explorer | PEIC Decision Support Lab";
const DESCRIPTION = "Compare how multiple investments grow over time, both nominal and inflation-adjusted, on one interactive timeline.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: PAGE_URL },
  openGraph: { title: TITLE, description: DESCRIPTION, url: PAGE_URL, siteName: SITE_NAME, type: "website", images: SOCIAL_IMAGES },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: SOCIAL_IMAGES },
};

export const revalidate = 3600;

export default async function InvestmentGrowthExplorerPage() {
  const breakdown = await getLatestCpiCategoryBreakdown();

  return (
    <div className="flex min-h-screen w-full">
      <Sidebar />
      <main className="min-w-0 flex-1 px-6 py-8 sm:px-10 lg:px-16">
        <div className="flex flex-col gap-10">
          <ToolBreadcrumb toolId="investment-growth-explorer" />

          <InvestmentGrowthExplorerHero />

          <InvestmentGrowthExplorerCalculator breakdown={breakdown} />
        </div>
      </main>
    </div>
  );
}
