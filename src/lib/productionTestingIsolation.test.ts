// Keeping Production out of development and testing (docs/production-testing-isolation-report.md):
//   * scripts/lib/databaseTarget.mjs names the target and refuses Production for test / verification scripts unless explicitly opted in
//     (the operator scripts that use it are never run or named by tests: src/lib/testUtils/isolationPolicy.test.ts);
//   * the notification worker never e-mails real subscribers from a development, test or Preview runtime.
// No network, no database.

import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { emailSendingBlockedReason, NON_PRODUCTION_EMAIL_OVERRIDE } from "@/lib/notifications/notificationJobWorker";
import { describeTarget, refuseProductionTarget, PRODUCTION_REF, STAGING_REF } from "../../scripts/lib/databaseTarget.mjs";

const PROD = `https://${PRODUCTION_REF}.supabase.co`;
const STAGE = `https://${STAGING_REF}.supabase.co`;

describe("database target guard for scripts", () => {
  it("classifies Production, staging, local and unknown targets", () => {
    expect(describeTarget(PROD).env).toBe("production");
    expect(describeTarget(STAGE).env).toBe("staging");
    expect(describeTarget("http://127.0.0.1:54321").env).toBe("local");
    expect(describeTarget("https://someone-else.supabase.co").env).toBe("unknown");
    expect(describeTarget(undefined).env).toBe("unknown");
  });

  it("refuses Production (and unknown targets) unless the exact per-script opt-in is set", () => {
    expect(() => refuseProductionTarget("example_script", PROD, {})).toThrow(/refusing to run against PRODUCTION/);
    expect(() => refuseProductionTarget("example_script", PROD, { PEIC_ALLOW_PRODUCTION_TEST: "yes" })).toThrow();
    expect(() => refuseProductionTarget("example_script", PROD, { PEIC_ALLOW_PRODUCTION_TEST: `other_script@${PRODUCTION_REF}` })).toThrow();
    expect(refuseProductionTarget("example_script", PROD, { PEIC_ALLOW_PRODUCTION_TEST: `example_script@${PRODUCTION_REF}` }).env).toBe("production");
    expect(() => refuseProductionTarget("example_script", "https://unknown.example.com", {})).toThrow(/UNKNOWN/);
    expect(refuseProductionTarget("example_script", STAGE, {}).env).toBe("staging");
    expect(refuseProductionTarget("example_script", "http://localhost:54321", {}).env).toBe("local");
  });
});

describe("subscriber e-mail is never sent from a non-production runtime", () => {
  it("blocks Preview, Vercel development, next dev and test runs", () => {
    expect(emailSendingBlockedReason({ VERCEL_ENV: "preview" })).toBe("VERCEL_ENV=preview");
    expect(emailSendingBlockedReason({ VERCEL_ENV: "development" })).toBe("VERCEL_ENV=development");
    expect(emailSendingBlockedReason({ NODE_ENV: "development" })).toBe("NODE_ENV=development");
    expect(emailSendingBlockedReason({ NODE_ENV: "test" })).toBe("NODE_ENV=test");
  });

  it("never blocks a Production deployment (it acts only on positive evidence of a non-production runtime)", () => {
    expect(emailSendingBlockedReason({ VERCEL_ENV: "production", NODE_ENV: "production" })).toBeNull();
    expect(emailSendingBlockedReason({ NODE_ENV: "production" })).toBeNull();
    expect(emailSendingBlockedReason({})).toBeNull();
  });

  it("allows a deliberate override only with the exact phrase", () => {
    expect(emailSendingBlockedReason({ NODE_ENV: "development", PEIC_ALLOW_NON_PRODUCTION_EMAIL: "1" })).toBe("NODE_ENV=development");
    expect(emailSendingBlockedReason({ NODE_ENV: "development", PEIC_ALLOW_NON_PRODUCTION_EMAIL: NON_PRODUCTION_EMAIL_OVERRIDE })).toBeNull();
  });

  it("the worker checks the guard before it lists or claims any job", () => {
    const src = fs.readFileSync(path.resolve("src/lib/notifications/notificationJobWorker.ts"), "utf8");
    const body = src.slice(src.indexOf("export async function processNotificationJobs"));
    expect(body.indexOf("emailSendingBlockedReason()")).toBeGreaterThan(0);
    expect(body.indexOf("emailSendingBlockedReason()")).toBeLessThan(body.indexOf('rpc("get_pending_notification_jobs"'));
  });
});
