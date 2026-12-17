// The public marketing site (G.44): the homepage "/" and the shared marketing header and footer used on "/", /methodology, /about, /privacy and /terms.
// One module so the header, the footer, the homepage metadata and the tests read the same lists.
//
// Rules (owner brief G.44, F1/F2):
//   - every link here goes straight to its destination: no "/home", no "/?section=", nothing that answers with a redirect;
//   - a link to a members-only page is never presented as if it were open: it is marked `members: true` and the UI says so;
//   - the members-only /contact and /site-map pages are NOT linked from the public header or footer (they stay members-only: accessPolicy.ts); the public
//     contact method is the feedback address already published on /about, /methodology and the footer.

import { SITE_URL, SITE_NAME } from "@/lib/seoConfig";

/** The public feedback address. Already published on the About page, the methodology and the marketing footer before G.44; not a new contact detail. */
export const CONTACT_EMAIL = "feedback.peic@gmail.com";

/**
 * The homepage's canonical URL: the bare origin, exactly as Next.js renders the root's <link rel="canonical"> (it drops the trailing slash of "/"), so the
 * canonical tag, og:url, the structured data and the sitemap entry are the identical string. (For the root, "https://host" and "https://host/" are the
 * same URL to a crawler; the point is that PEIC never publishes two spellings.) The pre-G.25 homepage used the same value.
 */
export const HOME_URL = SITE_URL;

export interface MarketingLink {
  label: string;
  href: string;
  /** True when the destination needs a free account. The proxy enforces it; this flag only makes the UI honest about it. */
  members?: boolean;
}

/** The marketing header's primary links. All public. */
export const MARKETING_NAV_LINKS: readonly MarketingLink[] = [
  { label: "Overview", href: "/overview" },
  { label: "Government debt", href: "/pakistan-government-debt" },
  { label: "Data sources", href: "/#data-sources" },
  { label: "Methodology", href: "/methodology" },
  { label: "About", href: "/about" },
];

/** The dataset-download shortcut the header carries (same destination as the app header's). Members-only. */
export const DOWNLOAD_LINK: MarketingLink = { label: "Download Datasets", href: "/download-datasets", members: true };

/** The marketing footer's links. All public. (G.44 removed "Contact" -> /contact and "Site map" -> /site-map: both are members-only pages.) */
export const MARKETING_FOOTER_LINKS: readonly MarketingLink[] = [
  { label: "Overview", href: "/overview" },
  { label: "Government debt", href: "/pakistan-government-debt" },
  { label: "Data sources", href: "/#data-sources" },
  { label: "Methodology", href: "/methodology" },
  { label: "About", href: "/about" },
  { label: "Privacy Policy", href: "/privacy" },
  { label: "Terms of Service", href: "/terms" },
];

/** Where a signed-in member's header controls lead (G.44 F1). Both members-only, both existing pages. */
export const MEMBER_LINKS = {
  dashboard: { label: "Open dashboard", href: "/overview" },
  account: { label: "Account settings", href: "/settings/preferences", members: true },
} as const;

// ── Homepage metadata ─────────────────────────────────────────────────────

/** Leads with "PEIC —" so the abbreviation survives tab truncation. Distinct from the Overview's title ("… | Pakistan Economy Dashboard"). */
export const HOME_TITLE = "PEIC — Pakistan's Economy, In Numbers You Can Act On";

/** Accurate to the access policy: the Overview and the government-debt data are open, the rest needs a free account. At most 160 characters. */
export const HOME_DESCRIPTION =
  "Pakistan's inflation, reserves, rupee, interest rates and public debt from official sources. Overview and debt data open to all; free account for the rest.";

export const HOME_SOCIAL_DESCRIPTION = "Pakistan's key economic indicators from official sources, with the date of every figure.";

/**
 * Organization structured data for the homepage. It describes PEIC as what it is: an independent website that republishes official statistics, with NO claim
 * of government affiliation or endorsement (the About page says the same). The e-mail is the public feedback address above.
 */
export const HOME_ORGANIZATION_JSON_LD = {
  "@context": "https://schema.org",
  "@type": "Organization",
  name: SITE_NAME,
  alternateName: "PEIC",
  url: HOME_URL,
  logo: `${SITE_URL}/icon.png`,
  email: CONTACT_EMAIL,
  description:
    "An independent website that tracks Pakistan's economic indicators from the official statistics of the State Bank of Pakistan, the Pakistan Bureau of Statistics and the Finance Division. Not affiliated with, or endorsed by, any of these institutions or any government body.",
} as const;
