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
    for (const p of LEGAL) expect(chrome, p).toContain(`"${p}"`);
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
    const marketing = read("src/components/marketing/MarketingFooter.tsx");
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

  it("is honest about deletion: no self-service button, deletion by email request", () => {
    expect(s).toMatch(/no self-service delete button/);
    expect(s).toMatch(/email[\s\S]{0,40}from the address on the\s+account/);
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
    expect(s).toMatch(/do not sell personal information/);
    expect(s).toMatch(/cannot guarantee absolute security/);
  });
});

describe("Terms of Service", () => {
  const s = visible("/terms");

  it("say the content is information and education, not personalised investment advice", () => {
    expect(s).toMatch(/general information and education/);
    expect(s).toMatch(/not investment, financial, tax, legal or other professional advice|None of it is investment, financial, tax, legal or other professional advice/);
    expect(s).toMatch(/not a licensed investment adviser/);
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
