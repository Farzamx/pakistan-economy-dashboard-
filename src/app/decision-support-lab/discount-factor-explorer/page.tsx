import type { Metadata } from "next";
import Sidebar from "@/components/Sidebar";
import ToolBreadcrumb from "@/components/decisionSupportLab/ToolBreadcrumb";
import DiscountFactorExplorerHero from "@/components/discountFactorExplorer/DiscountFactorExplorerHero";
import DiscountFactorExplorerCalculator from "@/components/discountFactorExplorer/DiscountFactorExplorerCalculator";
import { SITE_URL, SITE_NAME, SOCIAL_IMAGES } from "@/lib/seoConfig";

const PAGE_URL = `${SITE_URL}/decision-support-lab/discount-factor-explorer`;
const TITLE = "Discount Factor Explorer — Time Value of Money | PEIC Decision Support Lab";
const DESCRIPTION = "See exactly how much a rupee in the future is worth today, at any discount rate and horizon — the multiplier behind every present-value calculation.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: PAGE_URL },
  openGraph: { title: TITLE, description: DESCRIPTION, url: PAGE_URL, siteName: SITE_NAME, type: "website", images: SOCIAL_IMAGES },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: SOCIAL_IMAGES },
};

export const revalidate = 3600;

export default function DiscountFactorExplorerPage() {
  return (
    <div className="flex min-h-screen w-full">
      <Sidebar />
      <main className="min-w-0 flex-1 px-6 py-8 sm:px-10 lg:px-16">
        <div className="flex flex-col gap-10">
          <ToolBreadcrumb toolId="discount-factor-explorer" />

          <DiscountFactorExplorerHero />

          <DiscountFactorExplorerCalculator />
        </div>
      </main>
    </div>
  );
}
