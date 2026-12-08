import type { Metadata } from "next";
import { LegalDocument, LegalLink, LegalList, type LegalSection } from "@/components/marketing/LegalDocument";
import { SITE_URL, SITE_NAME, SOCIAL_IMAGES } from "@/lib/seoConfig";

// Plain-language terms for a free, independent economic-data site. Kept deliberately modest: no claim the operator could not stand behind (see
// src/lib/legalPages.test.ts). Update the "Last updated" date with any change.

const TITLE = `Terms of Service | ${SITE_NAME}`;
const DESCRIPTION = "The rules for using PEIC: accounts, acceptable use, intellectual property, and why PEIC's figures and tools are not investment advice.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: `${SITE_URL}/terms` },
  openGraph: { title: TITLE, description: DESCRIPTION, url: `${SITE_URL}/terms`, siteName: SITE_NAME, type: "website", images: SOCIAL_IMAGES },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: SOCIAL_IMAGES },
};

const UPDATED = "2026-12-08";
const CONTACT_EMAIL = "feedback.peic@gmail.com";
const mail = <LegalLink href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</LegalLink>;

const SECTIONS: LegalSection[] = [
  {
    id: "agreement",
    title: "About these terms",
    body: (
      <p>
        These terms apply to your use of www.pakeconintel.com (&quot;PEIC&quot;), run by Farzam Arif in Pakistan (&quot;we&quot;, &quot;us&quot;). By using
        PEIC or creating an account, you agree to them. If you do not agree, please do not use the site. Our{" "}
        <LegalLink href="/privacy">Privacy Policy</LegalLink>{" "}explains how we handle personal information.
      </p>
    ),
  },
  {
    id: "the-service",
    title: "What PEIC provides",
    body: (
      <p>
        PEIC brings together Pakistan&apos;s published economic data (inflation, interest rates, the rupee, reserves, budgets, trade and more) with charts,
        explanations, learning material, an AI assistant, downloadable datasets, release alerts and the Decision Support Lab&apos;s personal calculators.
        Some features require a free account. PEIC is independent and is not affiliated with the State Bank of Pakistan, the Pakistan Bureau of Statistics,
        the Finance Division, the World Bank, the IMF or any other institution whose data it shows.
      </p>
    ),
  },
  {
    id: "not-advice",
    title: "Information only, not investment advice",
    body: (
      <>
        <p>
          Everything on PEIC is provided for general information and education. This includes figures, charts, analysis, scores, forecasts, calculator
          results and AI assistant answers. None of it is investment, financial, tax, legal or other professional advice, and none of it is a
          recommendation to buy, sell or hold any asset or to make any financial decision.
        </p>
        <p>
          Calculator results depend on the figures and assumptions you enter and on simplified models. They do not take your full circumstances into account.
          PEIC is not a licensed investment adviser and does not provide personalised investment advice. Nor is it a broker or financial institution. Before
          making a financial decision, check the original sources and consider advice from a qualified professional.
        </p>
      </>
    ),
  },
  {
    id: "data-accuracy",
    title: "Data sources and accuracy",
    body: (
      <>
        <p>
          PEIC&apos;s figures come from official publishers and market-data providers, as explained in our{" "}
          <LegalLink href="/methodology">methodology</LegalLink>. We work to keep them accurate and current, but data can be delayed, revised by its
          publisher, incomplete or occasionally wrong, and market prices are not real-time quotes. We cannot guarantee that any figure is accurate, complete
          or up to date.
        </p>
        <p>If you spot an error, please tell us at {mail}.</p>
      </>
    ),
  },
  {
    id: "ai-assistant",
    title: "The AI assistant",
    body: (
      <p>
        The assistant&apos;s answers are generated automatically by third-party AI models, sometimes using web search results. They can be wrong, out of date
        or incomplete, even when they sound confident. Treat them as a starting point, check important facts against the sources, and do not enter personal
        or confidential information.
      </p>
    ),
  },
  {
    id: "accounts",
    title: "Your account",
    body: (
      <LegalList
        items={[
          "PEIC accounts are only for people aged 18 or over. By creating an account, you confirm that you are 18 or older; the sign-up form asks you to confirm this, and to agree to these Terms and our Privacy Policy, by ticking a box. We do not ask for your date of birth or verify age at sign-up, but we will close an account, and delete its data, if we learn that its holder is under 18.",
          "Give a real email address that you control, and keep your password private. You are responsible for what happens under your account.",
          <>
            If you think someone else has access to your account, reset your password straight away and tell us at {mail}.
          </>,
          "If you sign in with Google, Google's own terms also apply to your Google account. To protect existing accounts, PEIC may refuse a Google sign-in until you have proven control of the account's email address, for example by resetting your password through PEIC.",
          <>
            You can stop using PEIC at any time and ask us to delete your account. We do so within 30 days of confirming your request, as described in the{" "}
            <LegalLink href="/privacy#your-choices">Privacy Policy</LegalLink>.
          </>,
        ]}
      />
    ),
  },
  {
    id: "acceptable-use",
    title: "Acceptable use",
    body: (
      <>
        <p>When using PEIC you must not:</p>
        <LegalList
          items={[
            "break the law, or use PEIC to mislead, defraud or harm others;",
            "try to access accounts, data or parts of the service that are not meant for you, or to test, probe or get around its security, sign-in, rate limits or access controls (if you find a security problem, please report it to us instead);",
            "overload or disrupt the service, including by sending automated requests to the AI assistant or other endpoints, or by scraping or bulk-downloading content at a rate that burdens the site;",
            "resell PEIC, or present PEIC's datasets, content or tools as your own product;",
            "upload or send malicious code, or use the AI assistant to produce unlawful or abusive content.",
          ]}
        />
      </>
    ),
  },
  {
    id: "intellectual-property",
    title: "Intellectual property",
    body: (
      <>
        <p>
          PEIC&apos;s own work belongs to us: its text, explanations, analysis, charts and visual design, its calculators, its compilation of data and its
          software. The underlying official statistics belong to the institutions that publish them, and market data belongs to its providers. Both remain
          subject to those owners&apos; terms. Names and logos of other organisations belong to their owners.
        </p>
        <p>
          You may view and use PEIC for your own personal, educational, research and journalistic purposes, including quoting figures and sharing charts or
          downloaded data with others. When you do, credit &quot;PEIC (pakeconintel.com)&quot; together with the original source shown on the page.
          Copying substantial parts of the site, or redistributing its datasets in bulk or for commercial purposes, needs our written permission:
          ask at {mail}.
        </p>
      </>
    ),
  },
  {
    id: "emails",
    title: "Emails",
    body: (
      <p>
        We send account emails that the service needs, such as password-reset emails. Release alerts are sent only if you subscribe, and
        every alert has an unsubscribe link.
      </p>
    ),
  },
  {
    id: "availability",
    title: "Availability and changes to the service",
    body: (
      <p>
        PEIC is currently free to use. We may add, change, limit or remove features, data series or the AI assistant at any time, and the site may sometimes
        be unavailable for maintenance or for reasons outside our control. We do not promise that PEIC will always be available, uninterrupted or
        error-free.
      </p>
    ),
  },
  {
    id: "suspension",
    title: "Suspending or closing accounts",
    body: (
      <p>
        We may suspend or close an account, or block access, if it is used in breach of these terms, if it puts the service or other users at risk, or if
        the law requires it. Where it is reasonable and safe to do so, we will tell you why.
      </p>
    ),
  },
  {
    id: "disclaimers",
    title: "Disclaimers",
    body: (
      <p>
        PEIC is provided &quot;as is&quot; and &quot;as available&quot;. To the extent the law allows, we give no warranties, express or implied, about the
        service or its content, including about accuracy, completeness, availability or fitness for a particular purpose.
      </p>
    ),
  },
  {
    id: "liability",
    title: "Limitation of liability",
    body: (
      <>
        <p>
          To the extent the law allows, we are not liable for any loss arising from your use of PEIC or your reliance on its content. This includes
          investment or trading losses, lost profits, lost data, and any indirect or consequential loss.
        </p>
        <p>
          Nothing in these terms limits or excludes any liability that cannot be limited or excluded by law, or any rights you have as a consumer that cannot
          be waived.
        </p>
      </>
    ),
  },
  {
    id: "third-parties",
    title: "Links and third-party services",
    body: (
      <p>
        PEIC links to other websites, such as official data publishers, and relies on third-party services such as Google sign-in. We are not responsible
        for their content or practices, and your use of them is governed by their own terms.
      </p>
    ),
  },
  {
    id: "changes",
    title: "Changes to these terms",
    body: (
      <p>
        We may update these terms. We will change the &quot;Last updated&quot; date above, and for significant changes we will give notice on the site
        before they take effect. If you keep using PEIC after a change takes effect, the updated terms apply.
      </p>
    ),
  },
  {
    id: "governing-law",
    title: "Governing law",
    body: (
      <p>
        These terms are governed by the laws of Pakistan. This does not remove any protection you have under the mandatory laws of the country where you
        live.
      </p>
    ),
  },
  {
    id: "contact",
    title: "Contact",
    body: <p>Questions about these terms: {mail}.</p>,
  },
];

export default function TermsPage() {
  return (
    <LegalDocument
      eyebrow="Legal"
      title="Terms of Service"
      updated={UPDATED}
      intro={
        <p>
          PEIC is a free, independent site that makes Pakistan&apos;s economic data easier to find and understand. These terms set out the rules for using it.
          The short version: use it fairly, keep your account secure, and treat what you see as information, not investment advice.
        </p>
      }
      sections={SECTIONS}
    />
  );
}
