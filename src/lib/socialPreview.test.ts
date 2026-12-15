// Social previews and metadata wording (pre-deployment fixes, 30 Nov 2026): every public page names the shared preview image in both its Open Graph and
// Twitter metadata (a page-level object replaces the layout's), the image is real and 1200x630, and no public title or description calls a delayed or
// scheduled series "live" or "real-time".
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PUBLIC_CONTENT_PATHS } from "./accessPolicy";
import { SOCIAL_IMAGE_URL, SOCIAL_IMAGES, SITE_URL } from "./seoConfig";
import { PUBLIC_FILE_PATHS } from "./routeInventory";

const ROOT = path.resolve(__dirname, "..", "..");
const page = (p: string) => fs.readFileSync(path.join(ROOT, "src", "app", p === "/" ? "" : p.slice(1), "page.tsx"), "utf8");
const PUBLIC_PAGES = [...PUBLIC_CONTENT_PATHS, "/overview"]; // "/" and "/home" redirect to the Overview since G.25

describe("social preview image", () => {
  const file = path.join(ROOT, "public", "og", "peic-share.png");

  it("is a real 1200x630 PNG served from public/ (an image extension bypasses the access proxy)", () => {
    const b = fs.readFileSync(file);
    expect(b.subarray(1, 4).toString("ascii")).toBe("PNG");
    expect(b.readUInt32BE(16)).toBe(1200);
    expect(b.readUInt32BE(20)).toBe(630);
    expect(b.length).toBeLessThan(600 * 1024);
    expect(PUBLIC_FILE_PATHS).toContain("/og/peic-share.png");
    expect(SOCIAL_IMAGE_URL).toBe(`${SITE_URL}/og/peic-share.png`);
    expect(SOCIAL_IMAGES[0]).toMatchObject({ url: SOCIAL_IMAGE_URL, width: 1200, height: 630 });
    expect(SOCIAL_IMAGES[0].alt.length).toBeGreaterThan(10);
  });

  it("the proxy matcher leaves exactly the share image alone (and nothing else), so link-preview crawlers can fetch it without a session", () => {
    const src = fs.readFileSync(path.join(ROOT, "src", "proxy.ts"), "utf8");
    // the matcher string in proxy.ts is a TS string literal, so its regex backslash is written as two characters
    expect(src).toContain("og/peic-share\\\\.png$");
    // G.25: no blanket image-extension exemption any more
    expect(src).not.toMatch(/\(\?:svg\|png\|jpg/);
  });

  it("is named in the Open Graph and Twitter metadata of the layout and of every public page", () => {
    for (const f of ["/layout.tsx"].map((x) => path.join(ROOT, "src", "app", x))) {
      expect((fs.readFileSync(f, "utf8").match(/images: SOCIAL_IMAGES/g) ?? []).length, f).toBe(2);
    }
    for (const p of PUBLIC_PAGES) {
      const s = page(p);
      expect((s.match(/images: SOCIAL_IMAGES/g) ?? []).length, p).toBeGreaterThanOrEqual(2);
    }
  });

  it("is brand-only: no figures, no third-party names or logos baked into the source card", () => {
    const card = fs.readFileSync(path.join(ROOT, "scripts", "og", "peic-share-card.html"), "utf8");
    expect(card).not.toMatch(/<img|url\(http|SBP|State Bank|IMF|World Bank|endorse|partner|\d+\.\d+\s*%/i);
  });
});

describe("metadata wording", () => {
  const fields = (p: string) => {
    const s = page(p);
    return {
      title: /const (?:TITLE|OVERVIEW_TITLE)\s*=\s*(?:"([^"]+)"|`([^`]+)`)/.exec(s)?.slice(1).find(Boolean) ?? "",
      description: /const DESCRIPTION\s*=\s*\n?\s*(?:"([^"]+)"|`([^`]+)`)/.exec(s)?.slice(1).find(Boolean) ?? "",
    };
  };

  it("no public title or description calls a delayed or scheduled series live or real-time", () => {
    for (const p of PUBLIC_PAGES) {
      const { title, description } = fields(p);
      expect(title, `${p} title`).not.toMatch(/\blive\b|real-?time/i);
      expect(description, `${p} description`).not.toMatch(/\blive\b|real-?time/i);
    }
    const layout = fs.readFileSync(path.join(ROOT, "src", "app", "layout.tsx"), "utf8");
    expect(layout).not.toMatch(/Real-time|Live Pakistan/);
  });

  it("public descriptions stay a readable length (no limit is forced, but a wall of text is a defect)", () => {
    for (const p of PUBLIC_CONTENT_PATHS) {
      const { description } = fields(p);
      if (description) expect(description.length, p).toBeLessThanOrEqual(190);
    }
  });
});
