// JSON-LD for an indicator page: a FAQPage plus a BreadcrumbList.
//
// This is the same graph SeoPageLayout builds inline for the 38 template pages.
// The upgraded Inflation page does not use that template (it needs a wider,
// multi-section layout) but must keep emitting exactly the same structured data,
// so it is built here. seoStructuredData.test.ts renders the real SeoPageLayout
// and asserts the two outputs are identical, so they cannot drift apart.

import { SITE_URL } from "@/lib/seoConfig";

export interface FaqEntry {
  question: string;
  answer: string;
}

/** Where the visible breadcrumb and back link of every page lead: the Overview. The site root is not a page (G.25: it redirects to the Overview), so
 *  breadcrumb structured data must not name it (G.41). */
export const BREADCRUMB_HOME_PATH = "/overview";

/** The first breadcrumb item every page's structured data uses: the Overview, under the site's name (the label the visible back link shows). */
export const BREADCRUMB_HOME_ITEM = { "@type": "ListItem", position: 1, name: "Pakistan Economic Intelligence", item: `${SITE_URL}${BREADCRUMB_HOME_PATH}` } as const;

export function indicatorJsonLd(args: { title: string; canonicalPath: string; faq: readonly FaqEntry[] }) {
  const faqPage = {
    "@type": "FAQPage",
    mainEntity: args.faq.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: { "@type": "Answer", text: item.answer },
    })),
  };
  // The Overview is itself the breadcrumb's first item; a trail from the Overview to the Overview would say nothing, so it gets no BreadcrumbList.
  if (args.canonicalPath === BREADCRUMB_HOME_PATH) return { "@context": "https://schema.org", "@graph": [faqPage] };
  return {
    "@context": "https://schema.org",
    "@graph": [
      faqPage,
      {
        "@type": "BreadcrumbList",
        itemListElement: [BREADCRUMB_HOME_ITEM, { "@type": "ListItem", position: 2, name: args.title, item: `${SITE_URL}${args.canonicalPath}` }],
      },
    ],
  };
}

/** The exact string SeoPageLayout embeds: `<` escaped so the JSON cannot close its own <script>. */
export function serializeJsonLd(graph: object): string {
  return JSON.stringify(graph).replace(/</g, "\\u003c");
}
