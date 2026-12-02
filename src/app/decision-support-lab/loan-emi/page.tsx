import type { Metadata } from "next";
import Sidebar from "@/components/Sidebar";
import ToolBreadcrumb from "@/components/decisionSupportLab/ToolBreadcrumb";
import LoanEmiHero from "@/components/loanEmi/LoanEmiHero";
import LoanEmiCalculator from "@/components/loanEmi/LoanEmiCalculator";
import { SITE_URL, SITE_NAME, SOCIAL_IMAGES } from "@/lib/seoConfig";

const PAGE_URL = `${SITE_URL}/decision-support-lab/loan-emi`;
const TITLE = "Loan & EMI Calculator | PEIC Decision Support Lab";
const DESCRIPTION = "Calculate your loan payment and see the full amortization schedule — exactly how much of every payment goes to principal versus interest.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: PAGE_URL },
  openGraph: { title: TITLE, description: DESCRIPTION, url: PAGE_URL, siteName: SITE_NAME, type: "website", images: SOCIAL_IMAGES },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: SOCIAL_IMAGES },
};

export const revalidate = 3600;

export default function LoanEmiPage() {
  return (
    <div className="flex min-h-screen w-full">
      <Sidebar />
      <main className="min-w-0 flex-1 px-6 py-8 sm:px-10 lg:px-16">
        <div className="flex flex-col gap-10">
          <ToolBreadcrumb toolId="loan-emi" />

          <LoanEmiHero />

          <LoanEmiCalculator />
        </div>
      </main>
    </div>
  );
}
