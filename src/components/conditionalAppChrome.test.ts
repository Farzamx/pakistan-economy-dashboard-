// Which chrome a page gets must not depend on the URL string (growth phase, 2 Dec 2026). On Vercel, regenerating the root route "/" at runtime rendered the
// app header around the marketing landing page (React error #418, and the header above the hero without JavaScript). The decision now comes from the route
// tree. These tests pin that: marketing routes are recognised from their segments, whatever pathname the server happens to see.
// Proven on Production (4 Dec 2026): the regenerated "/" was rendered with pathname "/index" while its route tree was the root page.
import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({ segments: [] as string[], pathname: "/" as string | null }));
vi.mock("next/navigation", () => ({
  useSelectedLayoutSegments: () => nav.segments,
  usePathname: () => nav.pathname,
}));
vi.mock("next/dynamic", () => ({ default: () => (props: { children?: unknown }) => createElement("div", { "data-chrome": "app" }, props.children as never) }));
vi.mock("@/components/MotionProvider", () => ({ default: (props: { children?: unknown }) => createElement("div", { "data-chrome": "marketing" }, props.children as never) }));
vi.mock("@/components/AnalyticsListener", () => ({ default: () => null }));
vi.mock("@/components/PrivacyGoogleAnalytics", () => ({ default: () => null }));

import ConditionalAppChrome, { isMarketingRoute } from "./ConditionalAppChrome";

const render = (segments: string[], pathname: string | null) => {
  nav.segments = segments;
  nav.pathname = pathname;
  return renderToStaticMarkup(createElement(ConditionalAppChrome, null, createElement("main", null, "page")));
};

describe("isMarketingRoute", () => {
  it("is true for the landing page and the four marketing pages", () => {
    expect(isMarketingRoute([])).toBe(true);
    for (const s of ["home", "about", "contact", "methodology"]) expect(isMarketingRoute([s]), s).toBe(true);
    expect(isMarketingRoute(["__PAGE__"])).toBe(true);
  });

  it("is false for the app, and for anything below a marketing page", () => {
    for (const segs of [["overview"], ["inflation-rate-pakistan"], ["budget", "where-does-tax-money-go"], ["academy", "x", "y"], ["about", "x"], ["methodology", "extra"], ["login"], ["_not-found"]]) {
      expect(isMarketingRoute(segs), segs.join("/")).toBe(false);
    }
  });
});

describe("the chrome follows the route tree, not the URL", () => {
  it("the landing page gets the marketing chrome whatever pathname the server saw", () => {
    for (const pathname of ["/", "/index", "", null, "/_not-found", "/page"]) expect(render([], pathname), String(pathname)).toContain('data-chrome="marketing"');
  });

  it("the other marketing pages get the marketing chrome", () => {
    for (const s of ["home", "about", "contact", "methodology"]) expect(render([s], `/${s}`), s).toContain('data-chrome="marketing"');
  });

  it("app pages get the app chrome even if the pathname looks like a marketing page", () => {
    expect(render(["overview"], "/")).toContain('data-chrome="app"');
    expect(render(["pakistan-interest-rate"], "/about")).toContain('data-chrome="app"');
  });
});

describe("source guard", () => {
  const src = fs.readFileSync(path.resolve(__dirname, "ConditionalAppChrome.tsx"), "utf8").replace(/\/\/.*$/gm, "");
  it("does not decide from usePathname() any more", () => {
    expect(src).not.toMatch(/usePathname/);
    expect(src).toMatch(/useSelectedLayoutSegments\(\)/);
  });
});
