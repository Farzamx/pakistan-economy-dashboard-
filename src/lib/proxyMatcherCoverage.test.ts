// Phase 1 (M1): the research files under public/ have no route handler of their own, so the proxy is their ONLY access check. This pins the proxy
// matcher so that a future edit to its exclusion list (e.g. adding a file extension) cannot silently make them public. Member API routes are also
// checked here, although they now refuse signed-out callers themselves as well (requireMemberApi).

import { describe, expect, it } from "vitest";
import { config } from "@/proxy";
import { PUBLIC_FILE_PATHS } from "@/lib/routeInventory";
import fs from "node:fs";
import path from "node:path";
import { decideAccess, PUBLIC_STATIC_FILES } from "@/lib/accessPolicy";

const matchers = config.matcher.map((m) => new RegExp(`^${m}$`));
const proxyRunsOn = (p: string) => matchers.some((re) => re.test(p));

describe("proxy matcher coverage", () => {
  const research = PUBLIC_FILE_PATHS.filter((p) => p.startsWith("/research-datasets/"));

  it("knows the research files (inventory not empty)", () => {
    expect(research.length).toBeGreaterThanOrEqual(13);
  });

  it("runs the proxy on every research file, and the policy keeps them members-only", () => {
    for (const p of research) {
      expect(proxyRunsOn(p), p).toBe(true);
      expect(decideAccess(p).action, p).toBe("members");
    }
  });

  it("runs the proxy on the members-only API routes", () => {
    for (const p of ["/api/datasets/all", "/api/datasets/cpi", "/api/comparisons/series"]) {
      expect(proxyRunsOn(p), p).toBe(true);
      expect(decideAccess(p).action, p).toBe("members");
    }
  });

  it("still skips the image assets it deliberately leaves alone (sanity check of the compiled matcher)", () => {
    expect(proxyRunsOn("/og/peic-share.png")).toBe(false);
    expect(proxyRunsOn("/_next/static/chunk.js")).toBe(false);
  });

  // G.25: the matcher used to skip ANY path ending in an image extension, so "/budget/psdp.png" (a dynamic route given an image-looking slug) never reached the
  // policy. It now skips only the exact public files below; everything else, whatever its extension, goes through decideAccess().
  it("skips exactly the public static files, each of them, and nothing else", () => {
    for (const f of PUBLIC_STATIC_FILES) expect(proxyRunsOn(f), f).toBe(false);
    expect(proxyRunsOn("/_next/image")).toBe(false);
    for (const p of [
      "/budget/psdp.png", "/budget/psdp.svg", "/comparisons/x.ico", "/workshop/x/y.webp", "/inflation-rate-pakistan.png", "/api/datasets/all.png", "/economic-calendar/event/x.svg",
      "/file.svg", "/globe.svg", "/vercel.svg", "/og/other.png", "/og/peic-share.png.bak", "/og/peic-share.png/x", "/favicon.ico.bak", "/icon.png/x", "/x/icon.svg", "/brand/other.png",
      "/brand/google-oauth/peic-google-oauth-logo-120.png/x", "/overview.png", "/%2e%2e/og/peic-share.png",
    ]) expect(proxyRunsOn(p), p).toBe(true);
  });

  it("an image-extension path that is not a public file is a refusal or a 404 from the policy, never an open page", () => {
    expect(decideAccess("/budget/psdp.png")).toEqual({ action: "members", surface: "api" }); // a guest gets 401 JSON
    expect(decideAccess("/economic-calendar/event/x.svg")).toEqual({ action: "members", surface: "api" });
    expect(decideAccess("/file.svg")).toEqual({ action: "members", surface: "api" });
    for (const p of ["/nothing-here.png", "/overview.png", "/og/other.png", "/brand/other.png", "/inflation-rate-pakistan.png"]) expect(decideAccess(p).action, p).toBe("not-found");
  });

  it("every image file under public/ is either a listed public file (skipped by the matcher) or goes through the proxy", () => {
    const root = path.resolve(__dirname, "..", "..", "public");
    const walk = (dir: string, parts: string[] = []): string[] =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name), [...parts, e.name]) : ["/" + [...parts, e.name].join("/")]));
    const images = walk(root).filter((f) => /\.(?:svg|png|jpe?g|gif|webp|ico)$/.test(f));
    expect(images.length).toBeGreaterThan(0);
    for (const f of images) {
      if (PUBLIC_STATIC_FILES.includes(f)) expect(proxyRunsOn(f), f).toBe(false);
      else {
        expect(proxyRunsOn(f), f).toBe(true);
        expect(decideAccess(f).action, f).not.toBe("allow");
      }
    }
    // every listed public file really exists (public/ or the app's file-convention icons), so the list cannot silently go stale
    const appIcons = ["/favicon.ico", "/icon.svg", "/icon.png", "/apple-icon.png"];
    for (const f of PUBLIC_STATIC_FILES) expect(appIcons.includes(f) || images.includes(f), f).toBe(true);
    for (const f of appIcons) expect(fs.existsSync(path.resolve(__dirname, "..", "app", f.slice(1))), f).toBe(true);
  });
});
