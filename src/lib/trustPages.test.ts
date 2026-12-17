// The trust pages (Methodology, About, Contact) were public from the pre-deployment fixes (30 Nov 2026) until G.24 (13 Dec 2026), which made every page except
// the Overview, the landing page, the sign-in pages and the legal pages members-only. G.41 (17 Dec 2026, owner-approved) re-opened Methodology and About by
// exact name; Contact stays members-only. These tests keep that split (and the sitemap in line with it), keep all three free of any session code (they render
// the same for everyone), and keep them honest about what the platform does.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { decideAccess, PUBLIC_CONTENT_PATHS } from "./accessPolicy";
import sitemap from "@/app/sitemap";
import { SITE_URL } from "./seoConfig";

const TRUST = ["/methodology", "/about", "/contact"] as const;
const PUBLIC_TRUST = ["/methodology", "/about"] as const; // G.41
const MEMBERS_TRUST = ["/contact"] as const;
const src = (p: string) => fs.readFileSync(path.resolve(__dirname, "..", "app", p.slice(1), "page.tsx"), "utf8");

describe("trust pages", () => {
  it("Methodology and About are open to everyone by exact name (G.41); nothing below them is opened by a prefix", () => {
    for (const p of PUBLIC_TRUST) {
      expect(PUBLIC_CONTENT_PATHS, p).toContain(p);
      expect(decideAccess(p), p).toEqual({ action: "allow", kind: "public-page", session: "refresh" });
      expect(decideAccess(`${p}/x`).action, `${p}/x`).not.toBe("allow");
    }
  });

  it("Contact still needs a sign-in (G.24): a guest is sent to /login?next=/contact", () => {
    for (const p of MEMBERS_TRUST) {
      expect(PUBLIC_CONTENT_PATHS, p).not.toContain(p);
      expect(decideAccess(p), p).toEqual({ action: "members", surface: "page" });
    }
  });

  it("the published sitemap lists Methodology and About exactly once each, and not Contact", async () => {
    const urls = (await sitemap()).map((e) => e.url);
    for (const p of PUBLIC_TRUST) expect(urls.filter((u) => u === `${SITE_URL}${p}`), p).toHaveLength(1);
    for (const p of MEMBERS_TRUST) expect(urls, p).not.toContain(`${SITE_URL}${p}`);
  });

  it("the public trust pages link only to the contact address, not to the members-only Contact page", () => {
    for (const p of PUBLIC_TRUST) expect(src(p), p).not.toMatch(/href="\/contact"/);
  });

  it("render the same for every member: no auth, cookie or Supabase code of their own", () => {
    for (const p of TRUST) expect(src(p), p).not.toMatch(/supabase|cookies\(|getUser|useAuth|requireUser|headers\(/);
  });

  it("have a self canonical and their own title and description", () => {
    for (const p of TRUST) {
      const s = src(p);
      expect(s, p).toContain(`canonical: \`\${SITE_URL}${p}\``);
      expect(s, p).toMatch(/const DESCRIPTION =/);
    }
  });

  it("Methodology covers the source hierarchy, dates, delays, revisions, calculations and limitations, with no visible TODO", () => {
    const s = src("/methodology");
    for (const id of ["source-hierarchy", "sources", "dates", "delays", "revisions", "calculations", "limitations"]) expect(s, id).toContain(`id="${id}"`);
    expect(s).not.toMatch(/TODO|<Todo/);
    // The old claim of 15-minute / 5-minute polling did not match how often the scheduled checks actually run.
    expect(s).not.toMatch(/every\s+15\s+minutes|5-minute polling/);
    expect(s).toMatch(/not affiliated/);
  });

  it("keep the space after an inline tag explicit (JSX can drop it: 'SBP(CPI')", () => {
    for (const p of TRUST) expect(src(p), p).not.toMatch(/<\/(strong|em|b|a|Link)> [^\s{]/);
  });

  it("do not claim an automated IMF feed", () => {
    expect(src("/methodology")).toMatch(/no automated IMF data feed/);
    expect(src("/about")).not.toMatch(/the IMF, and the World Bank/);
    expect(src("/about")).toMatch(/IMF figures appear only where they are cited/);
  });

  it("publish only the one contact address that already exists, and no phone number or street address", () => {
    for (const p of ["/about", "/contact"]) {
      const s = src(p);
      const emails = new Set(s.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? []);
      expect([...emails], p).toEqual(["feedback.peic@gmail.com"]);
      expect(s, p).not.toMatch(/tel:|\+92[\s-]?\d|\b0\d{2,3}[\s-]?\d{7}\b/);
    }
  });
});
