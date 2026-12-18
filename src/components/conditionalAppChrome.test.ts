// Which chrome a page gets must not depend on the URL string (G45; diagnosis from the 2 Dec 2026 growth phase). On Vercel, regenerating "/" at runtime
// renders it with the server pathname "/index", which put the app header around the marketing landing page (React error #418, and the header above the
// hero without JavaScript) — reproduced on the G44.1 and G45 Previews. The decision now comes from the route tree; these tests pin that.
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

import ConditionalAppChrome, { MARKETING_SEGMENTS, isMarketingRoute } from "./ConditionalAppChrome";

const render = (segments: string[], pathname: string | null) => {
  nav.segments = segments;
  nav.pathname = pathname;
  return renderToStaticMarkup(createElement(ConditionalAppChrome, null, createElement("main", null, "page")));
};
const MARKETING = ["home", "about", "contact", "methodology", "privacy", "terms"];

describe("isMarketingRoute", () => {
  it("is true for the landing page and the marketing pages (incl. the legal pages)", () => {
    expect([...MARKETING_SEGMENTS].sort()).toEqual([...MARKETING].sort());
    expect(isMarketingRoute([])).toBe(true);
    expect(isMarketingRoute(["__PAGE__"])).toBe(true);
    for (const s of MARKETING) expect(isMarketingRoute([s]), s).toBe(true);
    expect(isMarketingRoute(["(site)", "about"])).toBe(true); // a route group never changes the answer
  });

  it("is false for the app, and for anything below a marketing page", () => {
    for (const segs of [["overview"], ["forex"], ["inflation-rate-pakistan"], ["budget", "where-does-tax-money-go"], ["academy", "x", "y"], ["about", "x"], ["methodology", "extra"], ["login"], ["_not-found"], ["index"]]) {
      expect(isMarketingRoute(segs), segs.join("/")).toBe(false);
    }
  });
});

describe("the chrome follows the route tree, not the URL", () => {
  it("the landing page gets the marketing chrome whatever pathname the server saw (incl. Vercel's '/index' regeneration)", () => {
    for (const pathname of ["/", "/index", "", null, "/page"]) expect(render([], pathname), String(pathname)).toContain('data-chrome="marketing"');
  });
  it("the other marketing pages get the marketing chrome", () => {
    for (const s of MARKETING) expect(render([s], `/${s}`), s).toContain('data-chrome="marketing"');
  });
  it("app pages get the app chrome even if the pathname looks like a marketing page", () => {
    expect(render(["overview"], "/")).toContain('data-chrome="app"');
    expect(render(["forex"], "/about")).toContain('data-chrome="app"');
  });
});

describe("source guard", () => {
  const src = fs.readFileSync(path.resolve(__dirname, "ConditionalAppChrome.tsx"), "utf8").replace(/\/\/.*$/gm, "");
  it("does not decide from usePathname() any more", () => {
    expect(src).not.toMatch(/usePathname/);
    expect(src).toMatch(/useSelectedLayoutSegments\(\)/);
    expect(src).toMatch(/if \(isMarketingRoute\(segments\)\)[\s\S]{0,400}return <MotionProvider>/);
  });
});
