import type { Metadata } from "next";
import { LegalDocument, LegalLink, LegalList, type LegalSection } from "@/components/marketing/LegalDocument";
import { SITE_URL, SITE_NAME, SOCIAL_IMAGES } from "@/lib/seoConfig";

// Every statement below describes what the code and database actually do (checked 8 Dec 2026 against the app code, the database migrations, the
// Production database and the owner's Google Analytics settings: 14-month event/user retention, reset on new activity ON, Google Signals OFF; see
// src/lib/legalPages.test.ts). If a practice changes (a new provider, a new field, a deletion feature), update this page and its "Last updated" date in
// the same change.

const TITLE = `Privacy Policy | ${SITE_NAME}`;
const DESCRIPTION = "What personal information PEIC collects, including through Google sign-in, how it is used, stored and shared, and how to delete it.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: `${SITE_URL}/privacy` },
  openGraph: { title: TITLE, description: DESCRIPTION, url: `${SITE_URL}/privacy`, siteName: SITE_NAME, type: "website", images: SOCIAL_IMAGES },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: SOCIAL_IMAGES },
};

const UPDATED = "2026-12-08";
const CONTACT_EMAIL = "feedback.peic@gmail.com";
const mail = <LegalLink href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</LegalLink>;

const SECTIONS: LegalSection[] = [
  {
    id: "who-we-are",
    title: "Who we are",
    body: (
      <>
        <p>
          Pakistan Economic Intelligence Center (&quot;PEIC&quot;, &quot;we&quot;, &quot;us&quot;) is an independent economic-data website at
          www.pakeconintel.com, built and run by Farzam Arif in Pakistan. Farzam Arif, as the operator of PEIC, is responsible for the personal information
          described in this policy.
        </p>
        <p>You can reach us about anything in this policy at {mail}.</p>
      </>
    ),
  },
  {
    id: "information-we-collect",
    title: "Information we collect",
    body: (
      <>
        <p>
          <strong>Your account.</strong>{" "}When you create an account we store your email address, whether it has been confirmed, and when the account was
          created and last signed in. If you sign up with a password, our authentication provider stores it only as a one-way hash: PEIC never sees or
          stores your password itself.
        </p>
        <p>
          <strong>Google sign-in.</strong>{" "}If you choose &quot;Continue with Google&quot;, Google shares the following with PEIC through our authentication
          provider: your Google account email address, whether Google has verified that address, the name and profile-picture link on your Google profile,
          and an identifier for your Google account. We ask only for Google&apos;s basic sign-in permissions (your identity, email address and basic
          profile). We do not receive your Google password and get no access to Gmail, Google Drive, your contacts or any other Google data. See section
          4 for how we use it.
        </p>
        <p>
          <strong>Information you choose to enter.</strong>{" "}Using the Decision Support Lab is optional, but what you enter there can include financial
          details:
        </p>
        <LegalList
          items={[
            "your Economic Profile: city and province, tax filer status, income and how you earn it, salary and raises, household size and spending, housing, savings, debt, investments, property, foreign income and goals;",
            "your preferences, such as favourite indicators, dashboard layout, province and theme;",
            "a dated copy of your Economic Profile, saved at most once a day while you are signed in, so the Lab can show how your figures change over time;",
            "when you download a report from a calculator while signed in, a record of that calculation (its inputs, assumptions and results).",
          ]}
        />
        <p>
          <strong>Mailbox verification.</strong>{" "}If you reset your password through PEIC&apos;s &quot;Forgot password&quot; page, we record your email
          address and the date. This proves you control that mailbox, and it is what allows an existing account to use Google sign-in (see section 4).
        </p>
        <p>
          <strong>Economic-calendar email alerts.</strong>{" "}If you subscribe to release alerts we store your email address, your subscription status, the
          links used to confirm and to unsubscribe, and a delivery record for each email (for example sent, delivered or bounced, with the delivery
          service&apos;s message reference). To prevent abuse of the sign-up form, each sign-up attempt is logged with your IP address and email address.
          Attempt records more than 24 hours old are deleted automatically the next time the sign-up form is used.
        </p>
        <p>
          <strong>The AI assistant.</strong>{" "}When you ask the assistant a question, your question, the earlier messages in that conversation and the
          figures shown on the page are sent to our search and AI providers (section 6) to produce an answer. The request does not include your name,
          email address or account, and PEIC does not save assistant conversations in its database. Please do not type personal or confidential
          information into the assistant.
        </p>
        <p>
          <strong>Usage analytics.</strong>{" "}The platform&apos;s pages (not this page or the other informational pages) use Google Analytics. It records which
          pages are visited, approximate location, device and browser type, and general interactions such as which tool, chart or download was used. We
          remove query strings and fragments from the page addresses we send, and our analytics events never include values you type, profile figures or
          amounts.
        </p>
        <p>
          Google Signals is switched off in our Google Analytics account, so we do not ask Analytics to link visits across devices through visitors&apos;
          Google accounts or to give us demographic and interest reports. Google processes the analytics information it collects on our behalf under its
          own terms; Google explains how it uses information from sites that use its services in{" "}
          <LegalLink href="https://policies.google.com/technologies/partner-sites">How Google uses information from sites or apps that use our services</LegalLink>.
        </p>
        <p>
          <strong>Technical information.</strong>{" "}Like any website, our hosting provider receives your IP address, browser details and the pages you request,
          and keeps them in short-lived server logs. Your IP address is also used briefly, in memory only, to limit how often the AI assistant can be called.
        </p>
        <p>
          <strong>On your own device.</strong>{" "}The site keeps some settings in your browser&apos;s local storage: theme, language, sidebar state, dismissed
          notices, recently used tools, saved scenarios and a local copy of your Economic Profile. If you are not signed in, the Economic Profile you enter
          stays only in your browser.
        </p>
      </>
    ),
  },
  {
    id: "cookies",
    title: "Cookies",
    body: (
      <>
        <p>
          <strong>Necessary cookies.</strong>{" "}When you sign in, our authentication provider sets cookies that keep you signed in. Short-lived cookies are
          also used during sign-in to remember which page to return you to, to check that a Google sign-in was started in your browser, and to complete
          the secure sign-in exchange. The site cannot keep you signed in without them.
        </p>
        <p>
          <strong>Analytics cookies.</strong>{" "}On the platform&apos;s pages, Google Analytics sets its own cookies (named _ga and _ga_ followed by an ID) to
          tell visits apart. You can block or delete them in your browser settings, or install Google&apos;s{" "}
          <LegalLink href="https://tools.google.com/dlpage/gaoptout">Analytics opt-out browser add-on</LegalLink>. Blocking them does not affect how the
          site works.
        </p>
        <p>PEIC does not show advertising.</p>
      </>
    ),
  },
  {
    id: "how-we-use-information",
    title: "How we use information",
    body: (
      <>
        <LegalList
          items={[
            "to create and run your account and sign you in, by password or by Google;",
            "to run the Decision Support Lab on your own figures and keep them in step across your devices;",
            "to send account emails you need, such as password-reset emails, and the alerts you subscribed to;",
            "to protect accounts and the service: for example, rate limits, and refusing a Google sign-in to an existing account whose email address has not been proven, until a password reset through PEIC proves control of that mailbox;",
            "to understand which pages and tools are used, so we can improve them;",
            "to reply when you contact us.",
          ]}
        />
        <p>
          <strong>Google information.</strong>{" "}We use the email address and Google account identifier only to sign you in and connect Google sign-in to
          your PEIC account. Your Google name and profile-picture link are stored with your account by our authentication provider, but PEIC does not
          currently display or otherwise use them.
        </p>
        <p>
          PEIC does not sell personal information and does not itself use it to build advertising profiles. Google handles the analytics information it
          receives under its own terms (see section 2).
        </p>
      </>
    ),
  },
  {
    id: "google-user-data",
    title: "Google user data",
    body: (
      <p>
        PEIC&apos;s use and transfer of information received from Google APIs adheres to the{" "}
        <LegalLink href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</LegalLink>, including its
        Limited Use requirements. We use Google user data only to provide sign-in. We do not transfer it to others except the service providers in section 6
        that run sign-in for us, as required by law, or with your consent. We do not use it for advertising, and no person reads it except to provide
        support you ask for, for security, or to comply with the law.
      </p>
    ),
  },
  {
    id: "service-providers",
    title: "Who processes your information",
    body: (
      <>
        <p>We share personal information only with the providers that run parts of PEIC for us, each for the purpose listed:</p>
        <LegalList
          items={[
            <>
              <strong>Supabase</strong>: our database and authentication provider. Accounts, your saved Lab data, alert subscriptions and the records
              described above are stored there, in a data centre in Mumbai, India.
            </>,
            <>
              <strong>Vercel</strong>: hosts the website and runs its server code, mainly in the United States, and keeps short-lived request logs.
            </>,
            <>
              <strong>Resend</strong>: delivers our emails (account emails and alerts).
            </>,
            <>
              <strong>Google</strong>: provides Google sign-in, if you use it, and Google Analytics.
            </>,
            <>
              <strong>OpenRouter</strong>{" "}and <strong>Groq</strong>{" "}(AI models) and <strong>Tavily</strong>{" "}(web search): receive the assistant questions
              and page figures described in section 2.
            </>,
          ]}
        />
        <p>
          These providers handle information under their own privacy terms. PEIC fetches economic data from official publishers and market-data providers
          on its own servers: no personal information is sent to them.
        </p>
        <p>
          We may also disclose information if the law requires it, or where it is necessary to protect PEIC, its users or the public from fraud, abuse or
          security threats.
        </p>
      </>
    ),
  },
  {
    id: "international-transfers",
    title: "Where your information is processed",
    body: (
      <p>
        PEIC is run from Pakistan, but your information is stored in India and processed by the providers above in other countries, including the United
        States. Using PEIC means your information will be handled outside your own country, under the protections described in this policy.
      </p>
    ),
  },
  {
    id: "retention",
    title: "How long we keep information",
    body: (
      <LegalList
        items={[
          "Account information, your Economic Profile, preferences, daily profile copies, report records and your mailbox-verification record are kept for as long as your account exists, and deleted as described in section 9.",
          "Sign-up attempt records for email alerts are short-lived: those more than 24 hours old are deleted automatically the next time the sign-up form is used.",
          "If you unsubscribe from alerts, we keep your email address marked as unsubscribed, with its delivery records, so that we do not email you again. You can ask us to delete it completely.",
          "Google Analytics keeps event-level and user-level data (the records tied to an analytics cookie or device) for 14 months, and Google then deletes it. The period restarts for a browser each time it visits the platform again. Totals in Analytics' standard aggregated reports are not removed when that period ends. We do not send your account, name or email address to Google Analytics.",
          "Server logs are kept only briefly by our hosting provider.",
          "Our service providers may keep copies in their logs and backups for a limited period after information is deleted (see section 9).",
        ]}
      />
    ),
  },
  {
    id: "your-choices",
    title: "Your choices and deleting your data",
    body: (
      <>
        <LegalList
          items={[
            "You can view and edit your Economic Profile at any time in the Decision Support Lab, export it as a file, or reset it. Resetting clears the current profile; earlier daily copies and report records stay until your account is deleted, or until you ask us to remove them.",
            "You can stop email alerts with the unsubscribe link in every alert.",
            "If you are not signed in, clearing your browser's site data removes everything PEIC kept on your device.",
          ]}
        />
        <p>
          <strong>Deleting your account.</strong>{" "}There is no self-service delete button yet: deletion is done by us, on request. Email {mail} from the
          address on the account. If you cannot, tell us how we can confirm that you hold the account. We first confirm that the request really comes from
          the account holder.
        </p>
        <p>
          Within 30 days of confirming a legitimate request, we delete your account and the personal information linked to it:
        </p>
        <LegalList
          items={[
            "your account, sign-in records and sessions, including the link to your Google account if you used Google sign-in;",
            "your preferences, Economic Profile, daily profile copies, calculator report records and mailbox-verification record;",
            "your email-alert subscription, with its delivery records, and any alert sign-up attempt records for your email address.",
          ]}
        />
        <p>The exceptions are:</p>
        <LegalList
          items={[
            "information we are required by law to keep, for as long as the law requires;",
            "copies held in our service providers' logs and backups (section 6), which are removed as those logs and backups expire on the providers' own schedules;",
            "Google Analytics data, which is not linked to your account or email address, so it cannot be found and deleted for one person; it expires after the 14-month analytics retention period described in section 8;",
            "the email exchange about your request, which we keep as a record that it was handled.",
          ]}
        />
        <p>
          Deleting your account cannot be undone. It does not remove information kept on your own device (see above), or anything Google holds about your
          Google account.
        </p>
      </>
    ),
  },
  {
    id: "your-rights",
    title: "Your rights",
    body: (
      <p>
        Depending on the law that applies to you, you may have the right to ask for a copy of your personal information, to correct it, to delete it, to
        object to or restrict how we use it, to receive it in a portable format, and to withdraw any consent you have given. You may also be able to complain
        to your local data-protection authority. To use any of these rights, email {mail}. We may need to confirm your identity before acting on a request.
      </p>
    ),
  },
  {
    id: "security",
    title: "How we protect information",
    body: (
      <>
        <p>
          The site is served only over HTTPS. Passwords are stored as one-way hashes by our authentication provider. Database access rules mean that a
          signed-in member can read and change only their own saved data. Internal records, such as mailbox verifications, cannot be reached through the
          public interface at all. Server credentials are never sent to browsers.
        </p>
        <p>
          No system is perfectly secure, so we cannot guarantee absolute security. If you believe your account or any data on PEIC is at risk, please tell us
          at {mail}.
        </p>
      </>
    ),
  },
  {
    id: "age",
    title: "Age requirement",
    body: (
      <p>
        PEIC accounts are only for people aged 18 or over, and the site is not directed at anyone younger. The sign-up form asks you to confirm, by
        ticking a box, that you are 18 or older. We do not ask for your date of birth and do not verify age when an account is created. If we learn that an account belongs to someone under 18, we will delete it and its data as described in section 9. If you believe this
        has happened, please tell us at {mail}.
      </p>
    ),
  },
  {
    id: "changes",
    title: "Changes to this policy",
    body: (
      <p>
        If our practices change, we will update this page and its &quot;Last updated&quot; date. For significant changes we will also give notice on the
        site before they take effect.
      </p>
    ),
  },
  {
    id: "contact",
    title: "Contact",
    body: (
      <p>
        Questions or requests about your personal information: {mail}. Our <LegalLink href="/terms">Terms of Service</LegalLink>{" "}explain the rules for
        using PEIC.
      </p>
    ),
  },
];

export default function PrivacyPage() {
  return (
    <LegalDocument
      eyebrow="Legal"
      title="Privacy Policy"
      updated={UPDATED}
      intro={
        <p>
          This policy explains what personal information PEIC collects when you use www.pakeconintel.com, including when you sign in with Google, and
          how we use, store and share it. It also explains how to delete it, and what you can do about it.
        </p>
      }
      sections={SECTIONS}
    />
  );
}
