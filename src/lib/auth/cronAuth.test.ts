import { afterEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { isAuthorizedCronRequest, matchesCronSecret } from "./cronAuth";

const SECRET = "s3cret-value-for-tests";
const req = (authorization?: string) => new Request("https://x.test/api/cron/job", authorization === undefined ? {} : { headers: { authorization } });

afterEach(() => vi.unstubAllEnvs());

describe("matchesCronSecret (same rule as before, constant-time comparison)", () => {
  it("accepts exactly `Bearer <secret>`", () => {
    expect(matchesCronSecret(`Bearer ${SECRET}`, SECRET)).toBe(true);
  });

  it.each([
    ["wrong secret", `Bearer ${SECRET}x`],
    ["prefix of the secret", `Bearer ${SECRET.slice(0, -1)}`],
    ["no Bearer scheme", SECRET],
    ["lower-case scheme (was rejected before too)", `bearer ${SECRET}`],
    ["extra whitespace", `Bearer  ${SECRET}`],
    ["trailing whitespace", `Bearer ${SECRET} `],
    ["Bearer only", "Bearer "],
    ["empty header", ""],
    ["oversized header", `Bearer ${"a".repeat(5000)}`],
  ])("rejects %s", (_label, header) => {
    expect(matchesCronSecret(header, SECRET)).toBe(false);
  });

  it("rejects a missing header", () => {
    expect(matchesCronSecret(null, SECRET)).toBe(false);
    expect(matchesCronSecret(undefined, SECRET)).toBe(false);
  });

  it("refuses everything when no secret is configured — even `Bearer ` and `Bearer undefined`", () => {
    for (const s of [undefined, null, ""]) {
      for (const h of ["Bearer ", "Bearer undefined", "Bearer null", `Bearer ${SECRET}`]) expect(matchesCronSecret(h, s)).toBe(false);
    }
  });

  it("compares in constant time (crypto.timingSafeEqual over fixed-length digests), not with ===", () => {
    const src = fs.readFileSync(path.join(process.cwd(), "src", "lib", "auth", "cronAuth.ts"), "utf8");
    expect(src).toMatch(/timingSafeEqual\(digest\(authorization\), digest\(`Bearer \$\{secret\}`\)\)/);
    expect(src).not.toMatch(/[!=]==\s*`Bearer/); // no direct string comparison against the expected header
  });
});

describe("isAuthorizedCronRequest", () => {
  it("reads CRON_SECRET at request time", () => {
    vi.stubEnv("CRON_SECRET", SECRET);
    expect(isAuthorizedCronRequest(req(`Bearer ${SECRET}`))).toBe(true);
    expect(isAuthorizedCronRequest(req("Bearer other"))).toBe(false);
    expect(isAuthorizedCronRequest(req())).toBe(false);
    vi.stubEnv("CRON_SECRET", "");
    expect(isAuthorizedCronRequest(req("Bearer "))).toBe(false);
  });
});

describe("every scheduled-job / machine route uses the shared check", () => {
  const ROUTES = [
    "admin/diagnostics", "admin/global-markets-freshness", "admin/health", "admin/sbp-freshness",
    "cron/global-markets-freshness", "cron/macro-intelligence-snapshot", "cron/process-notification-jobs", "cron/sbp-ingestion-watchdog",
    "cron/sync-economic-calendar", "cron/weekly-intelligence", "revalidate-fx",
  ];

  it("the 11 known routes call isAuthorizedCronRequest and keep no inline string comparison", () => {
    for (const r of ROUTES) {
      const src = fs.readFileSync(path.join(process.cwd(), "src", "app", "api", ...r.split("/"), "route.ts"), "utf8");
      expect(src, r).toMatch(/if \(!isAuthorizedCronRequest\(request\)\) \{/);
      expect(src, r).not.toMatch(/!==\s*`Bearer/);
    }
  });

  it("no other route handler compares CRON_SECRET inline", () => {
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (e.name === "route.ts" && /CRON_SECRET\}?`?\s*[!=]==|[!=]==\s*`Bearer/.test(fs.readFileSync(p, "utf8"))) offenders.push(p);
      }
    };
    walk(path.join(process.cwd(), "src", "app"));
    expect(offenders).toEqual([]);
  });
});
