import type { Metadata } from "next";
import Link from "next/link";
import { DebtTracker } from "@/components/debtTracker/DebtTracker";
import { trackerPageData } from "@/lib/debt/overview";
import { SITE_NAME, SITE_URL } from "@/lib/seoConfig";

// Pakistan Public Debt Tracker (D1-D6). MEMBERS ONLY: the proxy's default-deny policy gates this path like every other protected page. The HTML is the
// same for every member (published data and a time-based model estimate), so it is a SHARED page in src/lib/renderPolicy.ts and may be cached; the
// counter re-anchors in the browser from the snapshot's own timestamp, so a cached copy never shows a stale running value.

export const revalidate = 3600;

const TITLE = "Pakistan Public Debt Tracker — Official Data & Current Estimate";
const DESCRIPTION =
  "Pakistan's government public debt: the latest official figures from the State Bank of Pakistan and Ministry of Finance, a transparent current estimate between quarterly releases, composition, history and debt servicing.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: `${SITE_URL}/debt-tracker` },
  openGraph: { title: TITLE, description: DESCRIPTION, url: `${SITE_URL}/debt-tracker`, siteName: SITE_NAME, type: "website" },
};

export default function DebtTrackerPage() {
  // The render instant (Date.now() inside) becomes the snapshot time the counter advances from.
  const data = trackerPageData();
  return (
    <div className="min-h-screen w-full bg-pe-bg">
      <div className="mx-auto flex max-w-[1280px] flex-col gap-3 px-3 py-4 sm:px-4 lg:px-6">
        <nav aria-label="Breadcrumb" className="text-[13px] text-pe-text-3">
          <ol className="flex flex-wrap items-center gap-1">
            <li>
              <Link href="/overview" className="hover:text-pe-text hover:underline">Overview</Link>
            </li>
            <li aria-hidden="true">/</li>
            <li>
              <Link href="/pakistan-government-debt" className="hover:text-pe-text hover:underline">Government debt</Link>
            </li>
            <li aria-hidden="true">/</li>
            <li aria-current="page" className="text-pe-text-2">Debt Tracker</li>
          </ol>
        </nav>
        <header className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h1 className="text-[24px] font-semibold leading-tight tracking-[-0.01em] text-pe-text [text-wrap:balance] sm:text-[28px]">Pakistan Public Debt Tracker</h1>
            <p className="mt-1 max-w-3xl text-[15px] leading-relaxed text-pe-text-2">
              Official State Bank of Pakistan and Ministry of Finance figures, with a clearly labelled model estimate of the current figure between quarterly releases (a nowcast, not a forecast).
            </p>
          </div>
        </header>
        <DebtTracker data={data} />
      </div>
    </div>
  );
}
