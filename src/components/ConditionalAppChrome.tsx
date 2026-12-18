"use client";

// The app's chrome (nav bars, ambient background, floating widgets) plus
// its entire provider stack (Auth/Language/Preferences/Sidebar/Theme) used
// to render unconditionally in the root layout, because every route was
// part of the same authenticated-feeling product. Now that "/", "/home",
// "/about", "/contact" and "/methodology" are a separate public marketing
// site (see the routing change that moved the dashboard from "/" to
// "/overview"), those routes need none of it — no auth state, no i18n, no
// preferences, no sidebar, and their own hardcoded theme. (G.44: "/" is the
// landing page; "/home" is only a permanent redirect to it, kept in the set
// so the redirect never pulls in the app shell. /contact stays a marketing-
// styled page but members-only: accessPolicy.ts.)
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
import MotionProvider from "@/components/MotionProvider";

const AppShell = dynamic(() => import("@/components/AppShell"));

// WHICH CHROME (G45; the diagnosis is from the 2 Dec 2026 growth phase, whose fix was never merged). The choice used to be made from usePathname().
// When Vercel regenerates "/" at runtime (ISR), it renders it with the server pathname "/index", so the app header was rendered around the landing
// page: a visitor without JavaScript saw the app header above the hero, and React logged error #418 on hydration. Reproduced on the G44.1 and G45
// Previews once "/" had been regenerated (Age > revalidate; the build-time copy is fine). The choice is now made from the ROUTE TREE, which says which
// page was rendered whatever the URL string: "/" has no child segment, the other marketing pages exactly one. Route groups ("(x)") are ignored.
export const MARKETING_SEGMENTS: ReadonlySet<string> = new Set(["home", "about", "contact", "methodology", "privacy", "terms"]);

/** True for the landing page ("/": no child segment) and the marketing pages (one segment from MARKETING_SEGMENTS). */
export function isMarketingRoute(segments: readonly string[]): boolean {
  const s = segments.filter((x) => x !== "__PAGE__" && !x.startsWith("("));
  return s.length === 0 || (s.length === 1 && MARKETING_SEGMENTS.has(s[0]));
}

export default function ConditionalAppChrome({ children }: { children: ReactNode }) {
  const segments = useSelectedLayoutSegments();

  if (isMarketingRoute(segments)) {
    // MotionProvider carries no visible chrome and no heavy dependency
    // beyond framer-motion (already used below the fold elsewhere in the
    // app) — kept so any below-the-fold marketing animation still respects
    // the visitor's OS-level motion preference.
    return <MotionProvider>{children}</MotionProvider>;
  }

  return <AppShell>{children}</AppShell>;
}
