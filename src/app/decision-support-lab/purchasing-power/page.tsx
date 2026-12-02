import type { Metadata } from "next";
import Sidebar from "@/components/Sidebar";
import ToolBreadcrumb from "@/components/decisionSupportLab/ToolBreadcrumb";
import PurchasingPowerHero from "@/components/purchasingPower/PurchasingPowerHero";
import PurchasingPowerCalculator from "@/components/purchasingPower/PurchasingPowerCalculator";
import { getCpiMonthlyIndexSeries } from "@/lib/data/cpiMonthlyIndex";
import { SITE_URL, SITE_NAME, SOCIAL_IMAGES } from "@/lib/seoConfig";

const PAGE_URL = `${SITE_URL}/decision-support-lab/purchasing-power`;
const TITLE = "Purchasing Power Calculator — What Is Your Money Really Worth? | PEIC Decision Support Lab";
const DESCRIPTION =
  "See how inflation has changed what your money can actually buy, using PBS's official National CPI index — enter an amount and two years to see the real value lost.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: PAGE_URL },
  openGraph: { title: TITLE, description: DESCRIPTION, url: PAGE_URL, siteName: SITE_NAME, type: "website", images: SOCIAL_IMAGES },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: SOCIAL_IMAGES },
};

export const revalidate = 3600;

export default async function PurchasingPowerPage() {
  const series = await getCpiMonthlyIndexSeries();

  return (
    <div className="flex min-h-screen w-full">
      <Sidebar />
      <main className="min-w-0 flex-1 px-6 py-8 sm:px-10 lg:px-16">
        <div className="flex flex-col gap-10">
          <ToolBreadcrumb toolId="purchasing-power" />

          <PurchasingPowerHero />

          <PurchasingPowerCalculator series={series} />
        </div>
      </main>
    </div>
  );
}
