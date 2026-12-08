// Phase 1 (M1): the research files under public/ have no route handler of their own, so the proxy is their ONLY access check. This pins the proxy
// matcher so that a future edit to its exclusion list (e.g. adding a file extension) cannot silently make them public. Member API routes are also
// checked here, although they now refuse signed-out callers themselves as well (requireMemberApi).

import { describe, expect, it } from "vitest";
import { config } from "@/proxy";
import { PUBLIC_FILE_PATHS } from "@/lib/routeInventory";
import { decideAccess } from "@/lib/accessPolicy";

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
});
