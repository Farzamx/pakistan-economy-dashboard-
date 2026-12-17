import type { MetadataRoute } from "next";
import { isPublicUrl } from "@/lib/accessPolicy";
import { SEO_REDIRECTS } from "@/lib/seoRedirects";
import { SITE_URL, SEO_PAGES } from "@/lib/seoConfig";
import { HOME_URL } from "@/lib/marketingSite";
import { COMPARISONS, SECTOR_COMPOSITION } from "@/lib/comparisons/comparisonRegistry";
import { BUDGET_CATEGORIES, BUDGET_EXTRA_SEO_SLUGS } from "@/lib/budget/budgetRegistry";
import { PROVINCIAL_SEO_SLUGS } from "@/lib/provincial/provincialBudgetRegistry";

// ACCESS POLICY (G.20, G.41, G.44): only the landing page "/", the Overview and the public information and legal pages are open, so the sitemap that is PUBLISHED lists only those (see the default
// export at the bottom). The complete list is kept in fullSitemap() so a section can be opened to the public later; it is never served. A sitemap that
// advertised a protected URL would only point crawlers at the sign-in page.
export async function fullSitemap(): Promise<MetadataRoute.Sitemap> {
  return [
    {
      url: `${SITE_URL}/overview`,
      changeFrequency: "daily",
      priority: 1.0,
    },
    {
      // G.44: the landing page, public again. The same string as its rendered canonical (src/lib/marketingSite.ts HOME_URL).
      url: HOME_URL,
      changeFrequency: "daily",
      priority: 0.9,
    },
    {
      url: `${SITE_URL}/site-map`,
      changeFrequency: "monthly" as const,
      priority: 0.5,
    },
    // Trust pages (public since the pre-deployment fixes, 30 Nov 2026): how the figures are sourced and calculated, who runs the site, how to reach it.
    ...["/methodology", "/about", "/contact", "/privacy", "/terms"].map((p) => ({
      url: `${SITE_URL}${p}`,
      changeFrequency: "monthly" as const,
      priority: p === "/methodology" ? 0.6 : 0.4,
    })),
    ...SEO_PAGES.map((page) => ({
      url: `${SITE_URL}/${page.slug}`,
      changeFrequency: "daily" as const,
      priority: 0.8,
    })),
    // /economic-calendar is now a premium tool (route-level protected, see
    // protectedSections.ts) — unlike /comparisons/budget/provincial-budget
    // below, the WHOLE section is gated here, not just the hub, so none of
    // it — hub, archive, or any /event/[slug] or /archive/[slug] detail
    // page — gets a sitemap entry anymore.
    // /comparisons itself is a premium tool (route-level protected, see
    // protectedSections.ts) — only its 16 informational detail pages below
    // are public, so the hub has no sitemap entry of its own.
    ...COMPARISONS.map((c) => ({
      url: `${SITE_URL}/comparisons/${c.slug}`,
      changeFrequency: "daily" as const,
      priority: 0.7,
    })),
    {
      url: `${SITE_URL}/comparisons/${SECTOR_COMPOSITION.slug}`,
      changeFrequency: "daily" as const,
      priority: 0.7,
    },
    // /budget itself is a premium tool (route-level protected) — only its
    // category + extra pages below are public.
    ...BUDGET_CATEGORIES.map((c) => ({
      url: `${SITE_URL}/budget/${c.slug}`,
      changeFrequency: "yearly" as const,
      priority: 0.7,
    })),
    ...BUDGET_EXTRA_SEO_SLUGS.map((slug) => ({
      url: `${SITE_URL}/budget/${slug}`,
      changeFrequency: "yearly" as const,
      priority: 0.7,
    })),
    // /provincial-budget, /compare, and each of the 4 province workspaces
    // are premium tools (route-level protected) — only the 15 informational
    // SEO pages below are public. "rankings" is explicitly excluded: unlike
    // its 15 siblings, it's also a protected premium tool (see
    // protectedSections.ts's PROTECTED_EXACT_PATHS), so listing it here
    // would advertise a URL that 307-redirects Googlebot to /login — the
    // exact problem this sitemap exists to avoid.
    ...PROVINCIAL_SEO_SLUGS.filter((slug) => slug !== "rankings").map((slug) => ({
      url: `${SITE_URL}/provincial-budget/${slug}`,
      changeFrequency: "yearly" as const,
      priority: 0.7,
    })),
  ];
}

/**
 * What is published at /sitemap.xml: the complete list, reduced to the pages open to everyone (src/lib/accessPolicy.ts), never a redirected URL, and
 * without a lastModified date: the build time is not when a page changed, so no date is claimed (SEO Stage 2).
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const redirected = new Set(Object.keys(SEO_REDIRECTS).map((p) => `${SITE_URL}${p}`));
  return (await fullSitemap()).filter((entry) => isPublicUrl(entry.url) && !redirected.has(entry.url));
}
