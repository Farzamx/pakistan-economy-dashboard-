import { mkdtempSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import { appendLocalRunRecord, ensureNetworkOrExit, localRunLogPath, waitForNetwork, NETWORK_WAIT_SCHEDULE_MS } from "./networkReadiness";

const noSleep = vi.fn(async () => {});
const quiet = () => {};

describe("waitForNetwork", () => {
  it("returns at once when the first probe succeeds", async () => {
    const r = await waitForNetwork("https://x.test", { probe: async () => {}, sleep: noSleep, log: quiet });
    expect(r).toMatchObject({ ready: true, attempts: 1, waitedMs: 0 });
  });

  it("waits with backoff after a wake from standby and succeeds once the network returns", async () => {
    let calls = 0;
    const probe = async () => {
      if (++calls < 3) throw new TypeError("fetch failed");
    };
    const r = await waitForNetwork("https://x.test", { probe, sleep: noSleep, log: quiet });
    expect(r).toMatchObject({ ready: true, attempts: 3, waitedMs: 15_000 + 30_000 });
  });

  it("gives up after the bounded schedule (under 8 minutes in all)", async () => {
    const r = await waitForNetwork("https://x.test", { probe: async () => { throw new TypeError("fetch failed"); }, sleep: noSleep, log: quiet });
    expect(r.ready).toBe(false);
    expect(r.attempts).toBe(NETWORK_WAIT_SCHEDULE_MS.length);
    expect(r.waitedMs).toBeLessThan(8 * 60_000);
    expect(r.lastError).toMatch(/fetch failed/);
  });
});

describe("ensureNetworkOrExit", () => {
  it("records the failure locally and exits 1 when the network never comes up", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "peic-net-"));
    const env = { LOCALAPPDATA: dir } as unknown as NodeJS.ProcessEnv;
    const exit = vi.fn(((code: number) => { throw new Error(`exit ${code}`); }) as (code: number) => never);
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const original = process.env.LOCALAPPDATA;
    process.env.LOCALAPPDATA = dir;
    try {
      await expect(
        ensureNetworkOrExit("sbp-local-ingestion", { url: "https://x.test", probe: async () => { throw new TypeError("fetch failed"); }, sleep: noSleep, log: quiet, exit }),
      ).rejects.toThrow("exit 1");
    } finally {
      process.env.LOCALAPPDATA = original;
      errSpy.mockRestore();
    }
    const line = JSON.parse(readFileSync(localRunLogPath(env), "utf8").trim());
    expect(line).toMatchObject({ job: "sbp-local-ingestion", status: "failure", reason: "network-unavailable" });
  });

  it("does nothing when the network is up", async () => {
    const exit = vi.fn() as unknown as (code: number) => never;
    await ensureNetworkOrExit("x", { url: "https://x.test", probe: async () => {}, sleep: noSleep, log: quiet, exit });
    expect(exit).not.toHaveBeenCalled();
  });

  it("a local record that cannot be written never throws", () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => appendLocalRunRecord({ job: "x" }, path.join(os.tmpdir(), "\u0000bad", "f.log"))).not.toThrow();
    errSpy.mockRestore();
  });
});
