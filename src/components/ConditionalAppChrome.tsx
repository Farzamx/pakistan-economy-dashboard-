"use client";

// The app's chrome (nav bars, ambient background, floating widgets) plus
// its entire provider stack (Auth/Language/Preferences/Sidebar/Theme) used
// to render unconditionally in the root layout, because every route was
// part of the same authenticated-feeling product. Now that "/", "/home",
// "/about", "/contact" and "/methodology" are a separate public marketing
// site (see the routing change that moved the dashboard from "/" to
// "/overview"), those routes need none of it — no auth state, no i18n, no
// preferences, no sidebar, and their own hardcoded theme. ("/home" renders
// the identical landing page as "/" — see src/proxy.ts's returning-visitor
// routing and src/app/home/page.tsx.)
//
// AppShell (the providers + chrome) is loaded via next/dynamic rather than
// a static import specifically so it becomes its own code-split chunk that
// marketing routes never fetch — a plain runtime `if` with a static import
// would still bundle all of it into this file's chunk regardless of which
// branch executes. Measured: this was the actual fix for the marketing
// page's mobile LCP coming in over budget (see AppShell.tsx's header for
// the full story) — the provider stack alone was several hundred KB the
// marketing page had no use for.
import dynamic from "next/dynamic";
import { useSelectedLayoutSegments } from "next/navigation";
import type { ReactNode } from "react";
import AnalyticsListener from "@/components/AnalyticsListener";
import MotionProvider from "@/components/MotionProvider";
import PrivacyGoogleAnalytics from "@/components/PrivacyGoogleAnalytics";

const AppShell = dynamic(() => import("@/components/AppShell"));

// WHICH CHROME (growth phase, 2 Dec 2026; docs/peic-technical-quality-audit.md). The choice used to be made from usePathname(). On Vercel, when the
// root route "/" was regenerated at runtime, the server rendered the app header around the landing page (the build-time copy and "/home" were right), so
// the browser logged React error #418 and a visitor without JavaScript saw the app header above the marketing hero. Vercel regenerates the root route
// with the server pathname "/index" (read from the live page's flight data, "c":["","index"], on 4 Dec 2026), which was not in the marketing list; the
// route tree in the same data is still the root page. The choice is now made from the ROUTE TREE (useSelectedLayoutSegments), which describes which page was rendered
// and does not depend on the URL string: "/" has no child segment, the other marketing pages have exactly one.
export const MARKETING_SEGMENTS: ReadonlySet<string> = new Set(["home", "about", "contact", "methodology"]);

/** True for the landing page ("/": no child segment) and the four marketing pages ("/home", "/about", "/contact", "/methodology": one segment). */
export function isMarketingRoute(segments: readonly string[]): boolean {
  const s = segments.filter((x) => x !== "__PAGE__");
  return s.length === 0 || (s.length === 1 && MARKETING_SEGMENTS.has(s[0]));
}

// Analytics is mounted here, once, above both branches (it used to live inside AppShell, so the marketing pages were never measured, and moving from a
// marketing page into the app mounted a second instance). It loads after the page is interactive, so it does not delay the marketing pages' first paint.
const GA_MEASUREMENT_ID = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;

export default function ConditionalAppChrome({ children }: { children: ReactNode }) {
  const segments = useSelectedLayoutSegments();
  const analytics = GA_MEASUREMENT_ID ? (
    <>
      <PrivacyGoogleAnalytics measurementId={GA_MEASUREMENT_ID} />
      <AnalyticsListener />
    </>
  ) : null;

  if (isMarketingRoute(segments)) {
    // MotionProvider carries no visible chrome and no heavy dependency
    // beyond framer-motion (already used below the fold elsewhere in the
    // app) — kept so any below-the-fold marketing animation still respects
    // the visitor's OS-level motion preference.
    return (
      <>
        {analytics}
        <MotionProvider>{children}</MotionProvider>
      </>
    );
  }

  return (
    <>
      {analytics}
      <AppShell>{children}</AppShell>
    </>
  );
}
