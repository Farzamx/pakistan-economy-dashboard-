// The public legal pages (/privacy, /terms; 7 Dec 2026). They are the Privacy Policy and Terms URLs given to Google's OAuth consent screen, so they must be
// open to everyone, and the Privacy Policy must describe what the code really does. These tests keep both true: access and discovery, no session code, and
// every third party the policy names is one the code really uses (and vice versa for the ones that receive personal data).
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { decideAccess, PUBLIC_CONTENT_PATHS } from "./accessPolicy";
import { ROUTE_PATTERNS } from "./routeInventory";
import sitemap from "@/app/sitemap";
import { SITE_URL } from "./seoConfig";

const LEGAL = ["/privacy", "/terms"] as const;
const root = path.resolve(__dirname, "..", "..");
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");
const page = (p: string) => read(`src/app${p}/page.tsx`);
// Visible text only: drop comments so the source notes at the top don't count as published claims.
const visible = (p: string) => page(p).replace(/^\s*\/\/.*$/gm, "");

describe("legal pages: access and discovery", () => {
  it("are open to everyone by exact name, not by prefix", () => {
    for (const p of LEGAL) {
      expect(PUBLIC_CONTENT_PATHS, p).toContain(p);
      expect(ROUTE_PATTERNS, p).toContain(p);
      expect(decideAccess(p).action, p).toBe("allow");
      expect(decideAccess(`${p}/x`).action, `${p}/x`).not.toBe("allow");
    }
  });

  it("are in the sitemap with the canonical www URL", async () => {
    const urls = (await sitemap()).map((e) => e.url);
    for (const p of LEGAL) expect(urls, p).toContain(`${SITE_URL}${p}`);
    expect(SITE_URL).toBe("https://www.pakeconintel.com");
  });

  it("render in the marketing shell, without the app's providers", () => {
    const chrome = read("src/components/ConditionalAppChrome.tsx");
    for (const p of LEGAL) expect(chrome, p).toContain(`"${p.slice(1)}"`); // G45: route segments ("privacy"), not pathnames
  });

  it("render without a session: no auth, cookie or Supabase code", () => {
    for (const s of [page("/privacy"), page("/terms"), read("src/components/marketing/LegalDocument.tsx")]) {
      expect(s).not.toMatch(/supabase\b(?!\s*Auth)|cookies\(|getUser|useAuth|requireUser|headers\(|createClient/);
      expect(s).not.toMatch(/^"use client"/m);
    }
  });

  it("have a self canonical, their own title and description, and a last-updated date", () => {
    for (const p of LEGAL) {
      const s = page(p);
      expect(s, p).toContain(`canonical: \`\${SITE_URL}${p}\``);
      expect(s, p).toMatch(/const DESCRIPTION =/);
      expect(s, p).toMatch(/const UPDATED = "\d{4}-\d{2}-\d{2}"/);
    }
  });

  it("are linked from the marketing footer and the Overview footer", () => {
    // G.44: the marketing footer's links live in src/lib/marketingSite.ts (MARKETING_FOOTER_LINKS), which MarketingFooter renders.
    const marketing = read("src/lib/marketingSite.ts");
    expect(read("src/components/marketing/MarketingFooter.tsx")).toContain("MARKETING_FOOTER_LINKS");
    const overview = read("src/components/home/ExplorePlatform.tsx");
    for (const p of LEGAL) {
      expect(marketing, p).toContain(`href: "${p}"`);
      expect(overview, p).toContain(`href="${p}"`);
    }
  });

  it("publish only the existing contact address, and no phone number or street address", () => {
    for (const p of LEGAL) {
      const emails = new Set(page(p).match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? []);
      expect([...emails], p).toEqual(["feedback.peic@gmail.com"]);
      expect(page(p), p).not.toMatch(/tel:|\+92[\s-]?\d|\b0\d{2,3}[\s-]?\d{7}\b/);
    }
  });

  it("keep the space after an inline tag explicit", () => {
    for (const p of LEGAL) expect(page(p), p).not.toMatch(/<\/(strong|em|b|a|Link|LegalLink)> [^\s{]/);
  });
});

describe("Privacy Policy matches the implementation", () => {
  const s = visible("/privacy");

  it("describes Google sign-in: the fields received, the basic scopes only, and Limited Use", () => {
    expect(s).toMatch(/Continue with Google/);
    for (const field of [/email address/, /verified/, /name and profile-picture link/, /identifier for your Google account/]) expect(s).toMatch(field);
    expect(s).toMatch(/basic sign-in permissions/);
    expect(s).toMatch(/no access to Gmail, Google Drive/);
    expect(s).toMatch(/Google API Services User Data Policy/);
    expect(s).toMatch(/Limited Use/);
    // The app asks Google for nothing beyond the provider's defaults (openid email profile): no extra scopes are requested in code.
    expect(read("src/app/auth/actions.ts")).not.toMatch(/scopes\s*:/);
  });

  it("does not claim PEIC displays Google profile data it never reads", () => {
    expect(s).toMatch(/does not\s+currently display or otherwise use them/);
    const code = ["src/components", "src/app", "src/lib"].flatMap((d) => walk(path.join(root, d))).filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\./.test(f));
    for (const f of code) expect(fs.readFileSync(f, "utf8"), f).not.toMatch(/avatar_url|full_name|user_metadata\??\.(name|picture)/);
  });

  it("names every provider that receives personal data, each really used by the code", () => {
    const pkg = read("package.json");
    const uses: Record<string, () => boolean> = {
      Supabase: () => pkg.includes('"@supabase/supabase-js"'),
      Vercel: () => fs.existsSync(path.join(root, "vercel.json")),
      Resend: () => pkg.includes('"resend"'),
      "Google Analytics": () => read("src/components/PrivacyGoogleAnalytics.tsx").includes("googletagmanager.com/gtag/js"),
      OpenRouter: () => read("src/lib/openRouterClient.ts").includes("openrouter.ai"),
      Groq: () => read("src/lib/openRouterClient.ts").includes("api.groq.com"),
      Tavily: () => read("src/app/api/assistant/route.ts").includes("searchTavily"),
    };
    for (const [name, used] of Object.entries(uses)) {
      expect(s, name).toContain(name);
      expect(used(), `${name} is named in the policy but not used in code`).toBe(true);
    }
  });

  it("states the data locations that match the deployment (Supabase ap-south-1 = Mumbai; Vercel functions in the US)", () => {
    expect(s).toMatch(/Mumbai, India/);
    expect(s).toMatch(/United States/);
  });

  it("describes the stored member data that the migrations define", () => {
    for (const t of ["user_economic_profile", "profile_history", "calculation_snapshots", "subscribers", "subscribe_attempts", "email_log"]) {
      expect(fs.readdirSync(path.join(root, "supabase/migrations")).some((f) => read(`supabase/migrations/${f}`).includes(`public.${t}`)), t).toBe(true);
    }
    expect(s).toMatch(/Economic Profile/);
    expect(s).toMatch(/at most once a day/);
    expect(s).toMatch(/download a report/);
    expect(s).toMatch(/IP address and email address/);
    expect(s).toMatch(/24 hours/);
    expect(read("supabase/migrations/0015_subscribe_rate_limiting.sql")).toMatch(/delete from public\.subscribe_attempts where created_at < now\(\) - interval '24 hours'/);
    // Account deletion really does remove the member's rows (on delete cascade), which is what the policy promises.
    for (const m of ["0001_user_preferences", "0045_user_economic_profile", "0046_calculation_snapshots", "0047_profile_history", "0061_member_mailbox_verification"]) {
      expect(read(`supabase/migrations/${m}.sql`), m).toMatch(/references auth\.users\(id\) on delete cascade/);
    }
  });

  it("is honest about deletion: no self-service button, deletion by us on an emailed request", () => {
    expect(s).toMatch(/no self-service delete button yet: deletion is done by us, on request/);
    expect(s).toMatch(/Email \{mail\} from the\s+address on the account/);
    expect(s).not.toMatch(/delete (?:your|my) account (?:button|yourself)|self-service deletion is available/i);
  });

  it("commits to deletion within 30 days of a confirmed request, covering every member-linked record, with the documented exceptions", () => {
    expect(s).toMatch(/Within 30 days of confirming a legitimate request, we delete your account and the personal information linked to it/);
    for (const item of [/Google account if you used Google sign-in/, /preferences, Economic Profile, daily profile copies, calculator report records and mailbox-verification record/, /email-alert subscription, with its delivery records, and any alert sign-up attempt records/]) expect(s).toMatch(item);
    for (const exception of [/required by law to keep/, /service providers' logs and backups/, /Google Analytics data, which is not linked to your account/, /email exchange about your request/]) expect(s).toMatch(exception);
  });

  it("the 30-day promise rests on the schema: every member table is deleted with the account, and the email-keyed alert tables are named in the policy", () => {
    const migrations = fs.readdirSync(path.join(root, "supabase/migrations")).filter((f) => f.endsWith(".sql"));
    let refs = 0;
    for (const f of migrations) {
      for (const line of read(`supabase/migrations/${f}`).split(/\r?\n/)) {
        if (/^\s*--/.test(line) || !/references auth\.users\s*\(id\)/i.test(line)) continue;
        refs++;
        expect(line, `${f}: a member-linked table that does not cascade breaks the deletion promise`).toMatch(/on delete cascade/i);
      }
    }
    expect(refs).toBeGreaterThanOrEqual(7);
    // subscribers / subscribe_attempts are keyed by email (no foreign key): the policy must say they are deleted too.
    expect(read("supabase/migrations/0007_notification_system.sql")).toMatch(/create table if not exists public\.subscribers/);
    expect(s).toMatch(/alert sign-up attempt records for your email address/);
  });

  it("states the approved age policy (18 or over): a ticked acknowledgement at sign-up, but no age check", () => {
    expect(s).toMatch(/only for people aged 18 or over/);
    expect(s).toMatch(/sign-up form asks you to confirm, by\s+ticking a box, that you are 18 or older/);
    expect(s).toMatch(/do not ask for your date of birth and do not verify age when an account is created/);
    expect(s).not.toMatch(/\b(?:under|over|aged) 13\b|children under 13/);
    expect(s).not.toMatch(/age verification|we verify (?:your )?age/i);
    // ...which stays true only while sign-up has the checkbox and asks nothing else about age.
    for (const f of ["src/components/auth/SignUpForm.tsx", "src/app/signup/page.tsx"]) {
      expect(fs.existsSync(path.join(root, f)), f).toBe(true);
      expect(read(f), f).not.toMatch(/birth|dateOfBirth|name="age"|type="date"/i);
    }
    expect(read("src/components/auth/SignUpForm.tsx")).toMatch(/type="checkbox"[\s\S]{0,120}name=\{AGE_ACK_FIELD\}[\s\S]{0,80}required/);
    expect(read("src/app/auth/actions.ts")).toMatch(/if \(!hasAgeAcknowledgement\(formData\)\)/);
  });

  it("states the verified Google Analytics settings (14-month retention, reset on activity, Signals OFF) without claiming Analytics itself is off", () => {
    expect(s).toMatch(/event-level and user-level data[^"]*for 14 months/);
    expect(s).toMatch(/period restarts for a browser each time it visits/);
    expect(s).toMatch(/standard aggregated reports are not removed/);
    expect(s).toMatch(/Google Signals is switched off/);
    expect(s).not.toMatch(/Google Signals is switched on/);
    // Analytics stays on: the page must still describe it, and must not claim it is disabled or that no analytics data is processed.
    expect(s).toMatch(/use Google Analytics/);
    expect(s).not.toMatch(/(?:Google Analytics|Analytics) (?:is )?(?:switched off|disabled|turned off)|do not use Google Analytics|no analytics data/i);
    // PEIC's own practice is kept apart from Google's processing: no promise about what Google does with the data.
    expect(s).toMatch(/does not itself use it to build advertising profiles/);
    expect(s).toMatch(/under its own terms/);
    expect(s).not.toMatch(/Google (?:never|does not) use/i);
    expect(s).not.toMatch(/(?:2|two|26|38|50) months/);
    // No consent mechanism exists (the owner declined a banner), so the page must not claim one.
    expect(s).not.toMatch(/cookie (?:banner|consent)|consent (?:banner|mode)|we ask for your consent|with your consent before/i);
  });

  it("says analytics runs only on the platform pages, which stays true: no analytics code on the informational pages, and no account identity sent", () => {
    expect(s).toMatch(/platform&apos;s pages \(not this page or the other informational pages\) use Google Analytics/);
    const informational = ["src/app/page.tsx", "src/app/home/page.tsx", "src/app/about/page.tsx", "src/app/contact/page.tsx", "src/app/methodology/page.tsx", "src/app/privacy/page.tsx", "src/app/terms/page.tsx", "src/components/marketing/LegalDocument.tsx", "src/components/marketing/MarketingNav.tsx", "src/components/marketing/MarketingFooter.tsx"];
    for (const f of informational.filter((x) => fs.existsSync(path.join(root, x)))) expect(read(f), f).not.toMatch(/PrivacyGoogleAnalytics|AnalyticsListener|gtag|googletagmanager|@\/lib\/analytics\/events/);
    expect(read("src/components/ConditionalAppChrome.tsx")).toMatch(/if \(isMarketingRoute\(segments\)\)[\s\S]{0,400}return <MotionProvider>/);
    for (const f of ["src/lib/analytics/pageLocation.ts", "src/lib/analytics/events.ts", "src/components/PrivacyGoogleAnalytics.tsx"]) expect(read(f), f).not.toMatch(/user_id|userId|email/);
    expect(s).toMatch(/We do not send your account, name or email address to Google Analytics/);
  });

  it("makes none of the over-broad claims the implementation does not support", () => {
    for (const claim of [
      /never share/i,
      /do(?:es)? not share (?:any|your)/i,
      /(?:no|don'?t use|do not use|without) (?:any )?analytics/i,
      /(?:no|do not use|don'?t use) cookies/i,
      /delete[sd]? (?:it |your data |your account )?immediately/i,
      /100% secure|completely secure|fully secure|guarantee[sd]? (?:the )?(?:security|that your)/i,
      /GDPR[- ]compliant|fully compliant/i,
      /never (?:collect|store)/i,
    ]) expect(s, String(claim)).not.toMatch(claim);
    expect(s).toMatch(/do(?:es)? not sell personal information/);
    expect(s).toMatch(/cannot guarantee absolute security/);
  });
});

describe("Terms of Service", () => {
  const s = visible("/terms");

  it("say the content is information and education, not personalised investment advice", () => {
    expect(s).toMatch(/general information and education/);
    expect(s).toMatch(/not investment, financial, tax, legal or other professional advice|None of it is investment, financial, tax, legal or other professional advice/);
    expect(s).toMatch(/PEIC is not a licensed investment adviser and does not provide personali[sz]ed investment advice/);
  });

  it("state the approved age, deletion and governing-law policies", () => {
    expect(s).toMatch(/only for people aged 18 or over/);
    expect(s).toMatch(/sign-up form asks you to confirm this, and to agree to these Terms and our Privacy Policy, by ticking a box/);
    expect(s).toMatch(/We do not ask for your date of birth or verify age at sign-up/);
    expect(s).not.toMatch(/\b13 years\b/);
    expect(s).toMatch(/within 30 days of confirming your request/);
    expect(s).toMatch(/governed by the laws of Pakistan/);
    expect(s).toMatch(/personal, educational, research and journalistic purposes/);
    expect(s).toMatch(/redistributing its datasets in bulk or for commercial purposes, needs our written permission/);
  });

  it("carry the same last-updated date as the Privacy Policy", () => {
    const date = (p: string) => (page(p).match(/const UPDATED = "([\d-]+)"/) ?? [])[1];
    expect(date("/terms")).toBe(date("/privacy"));
  });

  it("cover accounts, acceptable use, intellectual property, availability, liability and changes", () => {
    for (const id of ["accounts", "acceptable-use", "intellectual-property", "availability", "disclaimers", "liability", "changes", "governing-law"]) expect(s, id).toContain(`id: "${id}"`);
  });

  it("make no guarantee of accuracy or uptime and do not exclude liability the law does not allow to be excluded", () => {
    expect(s).toMatch(/cannot guarantee that any figure is accurate/);
    expect(s).toMatch(/do not promise that PEIC will always be available/);
    expect(s).toMatch(/cannot be limited or excluded by law/);
    expect(s).not.toMatch(/guarantee[sd]? (?:the )?(?:accuracy|availability|uptime)|always accurate|real-time data/i);
  });
});

function walk(dir: string): string[] {
  return fs.readdirSync(dir).flatMap((name) => {
    const p = path.join(dir, name);
    return fs.statSync(p).isDirectory() ? walk(p) : [p];
  });
}
