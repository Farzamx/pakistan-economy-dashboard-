// The trust pages (Methodology, About, Contact) are linked from the public landing page, so they are public (pre-deployment fixes, 30 Nov 2026). These
// tests keep them open, in the sitemap, free of any session code, and honest about what the platform does.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { decideAccess, PUBLIC_CONTENT_PATHS } from "./accessPolicy";
import sitemap from "@/app/sitemap";
import { SITE_URL } from "./seoConfig";

const TRUST = ["/methodology", "/about", "/contact"] as const;
const src = (p: string) => fs.readFileSync(path.resolve(__dirname, "..", "app", p.slice(1), "page.tsx"), "utf8");

describe("trust pages", () => {
  it("are open to everyone by name (not by a prefix rule)", () => {
    for (const p of TRUST) {
      expect(PUBLIC_CONTENT_PATHS, p).toContain(p);
      expect(decideAccess(p).action, p).toBe("allow");
      expect(decideAccess(`${p}/x`).action, `${p}/x`).not.toBe("allow");
    }
  });

  it("are listed in the published sitemap", async () => {
    const urls = (await sitemap()).map((e) => e.url);
    for (const p of TRUST) expect(urls, p).toContain(`${SITE_URL}${p}`);
  });

  it("render without a session: no auth, cookie or Supabase code", () => {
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
