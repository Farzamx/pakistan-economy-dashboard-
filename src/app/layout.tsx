import type { Metadata } from "next";
import "./globals.css";
import BfcacheGuard from "@/components/BfcacheGuard";
import ConditionalAppChrome from "@/components/ConditionalAppChrome";
import { SOCIAL_IMAGES } from "@/lib/seoConfig";

// Neither the app's own fonts (Geist Sans/Mono, Noto Nastaliq Urdu, Source
// Serif — see AppShell.tsx) nor the marketing site's fonts (Archivo,
// Public Sans, IBM Plex Mono — see lib/marketingFonts.ts) are declared
// here anymore. Both used to live in this shared root layout, which meant
// Next.js preloaded ALL of them on EVERY route — including preloading the
// app's fonts on the marketing pages that never use them, and vice versa.
// Moving each set into the code path that actually renders it (AppShell's
// dynamic-import boundary for the app; each marketing page.tsx's own
// route-level chunk for marketing) was the fix that brought the marketing
// hero's mobile LCP back under budget — see AppShell.tsx's header comment
// for the measured story.

const SITE_URL = "https://www.pakeconintel.com";
const SITE_NAME = "Pakistan Economic Intelligence Center";
// Shorter description used for social sharing (OG/Twitter) — distinct from
// the longer search-engine meta description below.
const SOCIAL_DESCRIPTION = "Pakistan's key economic indicators from official sources, with the date of every figure.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  // Leads with "PEIC —" (not the full SITE_NAME) so the abbreviation is
  // still visible even when a narrow tab truncates the rest of the title.
  title: `PEIC — ${SITE_NAME} | Pakistan Economy Dashboard`,
  description:
    "Track Pakistan's GDP, inflation, exchange rates, reserves, remittances, interest rates, currency and commodity prices, and other economic indicators in one place, from official sources.",
  keywords: [
    "Pakistan economy",
    "Pakistan economic dashboard",
    "Pakistan inflation",
    "Pakistan GDP",
    "Pakistan exchange rate",
    "USD PKR",
    "SBP policy rate",
    "Pakistan reserves",
    "Pakistan remittances",
    "economic indicators Pakistan",
  ],
  // No default canonical here: a page that inherited one would declare itself a duplicate of the home page. Every indexable page sets its own
  // (src/app/page.tsx sets the home page's; seoCanonical.test.ts checks every public page).
  alternates: {
    types: {
      "application/xml": `${SITE_URL}/sitemap.xml`,
    },
  },
  openGraph: {
    title: SITE_NAME,
    description: SOCIAL_DESCRIPTION,
    url: SITE_URL,
    siteName: SITE_NAME,
    type: "website",
    images: SOCIAL_IMAGES,
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_NAME,
    description: SOCIAL_DESCRIPTION,
    images: SOCIAL_IMAGES,
  },
  robots: {
    index: true,
    follow: true,
  },
};

// JSON-LD structured data (Website schema) — the Metadata API has no
// dedicated field for this. Per Next.js's own guidance, next/script is for
// loading/executing JavaScript; JSON-LD is structured data, not executable
// code, so a native <script type="application/ld+json"> tag is the right
// choice (and is exempt from React's "script tag" dev warning, which only
// applies to tags that look like they're meant to execute).
const jsonLd = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: SITE_NAME,
  url: SITE_URL,
  description: "Dashboard of Pakistan's key economic indicators, from official sources",
};
// Escape "<" so the payload can't be used to break out of the script tag
// (e.g. a value containing "</script>") — recommended by the Next.js docs.
const jsonLdHtml = JSON.stringify(jsonLd).replace(/</g, "\\u003c");

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      // Light by default (PEIC redesign Phase 2). Must equal ThemeProvider's
      // DEFAULT_THEME — ThemeProvider.test.ts enforces it. The script below
      // replaces it with a visitor's saved choice before first paint.
      data-theme="light"
      data-scroll-behavior="smooth"
      suppressHydrationWarning
      className="h-full scroll-smooth antialiased"
    >
      <head>
        {/* Applies a visitor's saved theme before the first paint. A plain
            inline <script> — the pattern in this Next.js version's own guide
            (docs/01-app/02-guides/preventing-flash-before-hydration.md,
            "Themes") — because the browser runs it synchronously while
            parsing <head>. It previously used next/script with
            strategy="beforeInteractive", which the Script docs describe as
            non-blocking: measured on production, a visitor who had saved the
            non-default theme saw the default painted first and the switch
            only after load. With light now the default (redesign Phase 2),
            that flash would otherwise have moved onto everyone who chose
            dark. <html> already has suppressHydrationWarning for the
            attribute this changes. Script body unchanged. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var t=localStorage.getItem('dashboard-theme');if(t==='light'||t==='dark')document.documentElement.setAttribute('data-theme',t)}catch(e){}`,
          }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: jsonLdHtml }}
        />
      </head>
      <body className="min-h-full flex flex-col">
        <BfcacheGuard />
        <ConditionalAppChrome>{children}</ConditionalAppChrome>
      </body>
    </html>
  );
}
