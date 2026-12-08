// A public page must reach crawlers, link previews and visitors without JavaScript as real content, not as a loading skeleton (pre-deployment fixes,
// 30 Nov 2026). A loading.tsx anywhere above a page makes Next.js wrap it in a Suspense boundary; the server then emits the skeleton first and the real
// content in a hidden block that only the inline swap script reveals. Measured before the fix: 41 of 43 public pages showed only the skeleton with
// JavaScript off (the text was in the HTML, but hidden). Public pages are prerendered, so they never need the boundary.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PUBLIC_CONTENT_PATHS, PUBLIC_PAGE_PATHS } from "./accessPolicy";

const APP = path.resolve(__dirname, "..", "app");
const has = (...parts: string[]) => fs.existsSync(path.join(APP, ...parts, "loading.tsx"));

describe("public pages render real content in the HTML, not behind a loading boundary", () => {
  it("there is no app-wide loading.tsx above the public pages", () => {
    expect(has()).toBe(false);
  });

  it("no public page, and no folder above one, has a loading.tsx", () => {
    const publicPaths = [...PUBLIC_CONTENT_PATHS, ...PUBLIC_PAGE_PATHS, "/overview"];
    for (const p of publicPaths) {
      const parts = p.split("/").filter(Boolean);
      for (let i = 1; i <= parts.length; i++) expect(has(...parts.slice(0, i)), `${p}: loading.tsx in ${parts.slice(0, i).join("/")}`).toBe(false);
    }
  });

  it("the members-only sections keep their skeleton (same component as before)", () => {
    for (const d of ["academy", "admin", "decision-support-lab", "download-datasets", "economic-calendar", "gdp-breakdown-workshop", "macro-intelligence", "provincial-budget", "settings", "subscriptions", "workshop", "budget", "comparisons"]) {
      expect(has(d), d).toBe(true);
    }
    expect(fs.existsSync(path.resolve(APP, "..", "components", "AppRouteLoading.tsx"))).toBe(true);
  });

  it("the public data pages are revalidated, so figures do not freeze at the last deploy", () => {
    const fixedOrStatic = new Set(["site-map", "about", "contact", "methodology", "privacy", "terms", "pakistan-government-debt"]); // no live data, or a fixed reference dataset
    for (const p of PUBLIC_CONTENT_PATHS) {
      const slug = p.slice(1);
      if (fixedOrStatic.has(slug)) continue;
      const src = fs.readFileSync(path.join(APP, slug, "page.tsx"), "utf8");
      expect(src, slug).toMatch(/export const revalidate\s*=\s*\d+/);
    }
  });
});
