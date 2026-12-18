import type { Metadata } from "next";
import LandingPage from "@/components/marketing/LandingPage";
import { SITE_NAME, SOCIAL_IMAGES } from "@/lib/seoConfig";
import { serializeJsonLd } from "@/lib/seoStructuredData";
import { HOME_DESCRIPTION, HOME_ORGANIZATION_JSON_LD, HOME_SOCIAL_DESCRIPTION, HOME_TITLE, HOME_URL } from "@/lib/marketingSite";

// G.44 (owner decision, 17 Dec 2026): "/" is the public marketing landing page again (it was one from 9 Aug to 15 Dec 2026, then a redirect to /overview from
// G.25). The landing-page components were kept in src/components/marketing/* for exactly this. "/home" is a permanent redirect (proxy.ts, and
// src/app/home/page.tsx as the second layer), so "/" is the one homepage URL.
//
// Public, and the HTML is the same for every visitor (official data only, no session read on the server), so it may be cached for everyone. The marketing
// header shows the signed-in state by checking the session in the browser (src/components/marketing/useMarketingSession.ts), never in this HTML.

export const metadata: Metadata = {
  title: { absolute: HOME_TITLE },
  description: HOME_DESCRIPTION,
  alternates: { canonical: HOME_URL },
  openGraph: { title: HOME_TITLE, description: HOME_SOCIAL_DESCRIPTION, url: HOME_URL, siteName: SITE_NAME, type: "website", images: SOCIAL_IMAGES },
  twitter: { card: "summary_large_image", title: HOME_TITLE, description: HOME_SOCIAL_DESCRIPTION, images: SOCIAL_IMAGES },
};

// Phase 8.13B (restored unchanged): explicit ISR window. 900 s reuses src/lib/data/fxRates.ts's L2_REVALIDATE_SECONDS, the measured update cadence of the PKR
// cross-rate quotes the indicator tape shows. Macro data changes far more slowly; this is a ceiling, not a claim of real-time data.
export const revalidate = 900;

export default function MarketingLandingPage() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(HOME_ORGANIZATION_JSON_LD) }} />
      <LandingPage />
    </>
  );
}
