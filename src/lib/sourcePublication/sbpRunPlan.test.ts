import { describe, it, expect, vi } from "vitest";
import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { acquireRunLock } from "@/lib/providers/runLock";
import type { PublicationRecord } from "@/lib/sourcePublication/publicationStatus";
import type { SourceCheckRecordInput } from "@/lib/sourcePublication/registryStore";
import {
  capTargets,
  MAX_TARGETED_CHECKS_PER_RUN,
  isEdgeRefusal,
  recoveryTargets,
  runPublicationChecks,
  selectTargetedChecks,
  SourceBlockedError,
  SourceRequestGate,
  type RunnerSeries,
} from "@/lib/sourcePublication/sbpRunPlan";

const NOW = new Date("2026-12-12T12:00:00Z");
const S = (label: string, seriesKey = `TS.${label}`): RunnerSeries => ({ label, indicatorKey: `sbp:${label}`, seriesKey });
const okMeta = (upto: string) => ({ status: 200, body: JSON.stringify({ columns: ["Available Upto", "Last Refresh Date"], rows: [[upto, "10-Dec-2026"]] }) });

function fakeClock() {
  let t = 1_000_000;
  const sleeps: number[] = [];
  return { now: () => t, sleep: async (ms: number) => { sleeps.push(ms); t += ms; }, sleeps };
}

describe("SourceRequestGate", () => {
  it("spaces request starts by the minimum interval", async () => {
    const c = fakeClock();
    const gate = new SourceRequestGate(2500, c.sleep, c.now);
    await gate.run(async () => 1);
    await gate.run(async () => 2);
    await gate.run(async () => 3);
    expect(c.sleeps).toEqual([2500, 2500]);
    expect(gate.requests).toBe(3);
  });

  it("after a trip, no further request reaches the network", async () => {
    const gate = new SourceRequestGate(0);
    gate.trip("HTTP 403");
    const fn = vi.fn(async () => 1);
    await expect(gate.run(fn)).rejects.toBeInstanceOf(SourceBlockedError);
    expect(fn).not.toHaveBeenCalled();
  });

  it("recognises an edge refusal from the /data fetcher's error message", () => {
    expect(isEdgeRefusal(new Error("SBP EasyData API returned 403 for TS_X"))).toBe(true);
    expect(isEdgeRefusal(new Error("SBP EasyData API returned 429 for TS_X"))).toBe(true);
    expect(isEdgeRefusal(new Error("SBP EasyData API returned 500 for TS_X"))).toBe(false);
  });
});

describe("runPublicationChecks", () => {
  it("records every result; stops asking SBP after the first 403 and records the rest as not requested", async () => {
    const fetchMeta = vi.fn(async (key: string) => (key === "TS.b" ? { status: 403, body: "" } : okMeta("30-Nov-2026")));
    const recorded: SourceCheckRecordInput[] = [];
    const record = vi.fn(async (input: SourceCheckRecordInput) => {
      recorded.push(input);
      return { available: true as const, value: { previousPublishedPeriod: null, publishedPeriod: input.publishedPeriod, periodChanged: input.outcome === "ok" } };
    });
    const gate = new SourceRequestGate(0);
    const results = await runPublicationChecks([S("a"), S("b"), S("c"), S("d")], { gate, fetchMeta, record, today: "2026-12-12" });

    expect(fetchMeta.mock.calls.map((c) => c[0])).toEqual(["TS.a", "TS.b"]);
    expect(results.map((r) => r.check.outcome)).toEqual(["ok", "source-unavailable", "source-unavailable", "source-unavailable"]);
    expect(recorded.map((r) => [r.indicatorKey, r.outcome, r.evidenceMethod])).toEqual([
      ["sbp:a", "ok", "meta"], ["sbp:b", "source-unavailable", null], ["sbp:c", "source-unavailable", null], ["sbp:d", "source-unavailable", null],
    ]);
    expect(recorded[2].error).toContain("not requested");
    expect(gate.blocked).toContain("403");
  });

  it("a missing registry (0066 not applied) is a note, not a failure", async () => {
    const results = await runPublicationChecks([S("a")], {
      gate: new SourceRequestGate(0),
      fetchMeta: async () => okMeta("30-Nov-2026"),
      record: async () => ({ available: false as const, reason: "source-publication registry is not deployed (migration 0066)" }),
      today: "2026-12-12",
    });
    expect(results[0]).toMatchObject({ recorded: null, registryNote: expect.stringContaining("0066") });
    expect(results[0].check.outcome).toBe("ok");
  });

  it("a transport failure is source-unavailable and does not stop the run", async () => {
    const fetchMeta = vi.fn(async (key: string) => { if (key === "TS.a") throw Object.assign(new Error("x"), { kind: "timeout" }); return okMeta("30-Nov-2026"); });
    const results = await runPublicationChecks([S("a"), S("b")], { gate: new SourceRequestGate(0), fetchMeta, record: async () => ({ available: false as const, reason: "n/a" }), today: "2026-12-12" });
    expect(results.map((r) => r.check.outcome)).toEqual(["source-unavailable", "ok"]);
  });
});

describe("selectTargetedChecks — request budget", () => {
  const rec = (key: string, over: Partial<PublicationRecord> = {}): PublicationRecord => ({
    indicatorKey: key, sourceName: "sbp-easydata", sourceSeriesKey: "TS", publishedPeriod: "2026-11-30", sourceRefreshedOn: null, evidenceMethod: "meta",
    publishedPeriodFirstSeenAt: null, lastCheckedAt: NOW.toISOString(), lastCheckOutcome: "ok", lastCheckError: null, lastSuccessfulCheckAt: NOW.toISOString(), consecutiveCheckFailures: 0, ...over,
  });

  it("checks never-checked series, gaps, as-needed series and series in their publication window; skips the rest", () => {
    const series = [S("remittances"), S("currentAccount"), S("policyRate"), S("cpiInflation"), S("usdPkr")];
    const ledger = new Map<string, string | null>([
      ["sbp:remittances", "2026-11-30"], // published 10 Dec; Dec period not ended -> current -> skip
      ["sbp:currentAccount", "2026-10-31"], // Nov ended, due ~20 Dec -> in window
      ["sbp:policyRate", "2026-10-26"], // as-needed
      ["sbp:cpiInflation", "2026-10-31"], // record says Nov published -> gap
      ["sbp:usdPkr", "2026-11-30"], // never checked
    ]);
    const records = new Map<string, PublicationRecord>([
      ["sbp:remittances", rec("sbp:remittances")],
      ["sbp:currentAccount", rec("sbp:currentAccount", { publishedPeriod: "2026-10-31" })],
      ["sbp:policyRate", rec("sbp:policyRate", { publishedPeriod: "2026-10-26" })],
      ["sbp:cpiInflation", rec("sbp:cpiInflation")],
    ]);
    const picked = Object.fromEntries(selectTargetedChecks(series, ledger, records, NOW).map((t) => [t.label, t.reason]));
    expect(Object.keys(picked).sort()).toEqual(["cpiInflation", "currentAccount", "policyRate", "usdPkr"]);
    expect(picked.cpiInflation).toContain("not yet in the ledger");
    expect(picked.policyRate).toContain("as-needed");
    expect(picked.usdPkr).toBe("never checked");
  });

  it("re-checks a quiet series once its last successful check is older than 20 h", () => {
    const series = [S("remittances")];
    const ledger = new Map<string, string | null>([["sbp:remittances", "2026-11-30"]]);
    const stale = new Map([["sbp:remittances", rec("sbp:remittances", { lastSuccessfulCheckAt: new Date(NOW.getTime() - 21 * 3_600_000).toISOString() })]]);
    expect(selectTargetedChecks(series, ledger, stale, NOW)).toHaveLength(1);
  });
});

describe("recoveryTargets", () => {
  it("case 1/7 — ingests only series SBP has published beyond the ledger; an equal period (duplicate) is not re-ingested", () => {
    const checks = [
      { series: S("a"), check: { outcome: "ok" as const, publishedPeriod: "2026-11-30", sourceRefreshedOn: null, error: null, stopRequests: false }, recorded: null },
      { series: S("b"), check: { outcome: "ok" as const, publishedPeriod: "2026-11-30", sourceRefreshedOn: null, error: null, stopRequests: false }, recorded: null },
      { series: S("c"), check: { outcome: "source-unavailable" as const, publishedPeriod: null, sourceRefreshedOn: null, error: "x", stopRequests: false }, recorded: null },
    ];
    const ledger = new Map<string, string | null>([["sbp:a", "2026-10-31"], ["sbp:b", "2026-11-30"], ["sbp:c", "2026-10-31"]]);
    const records = new Map<string, PublicationRecord>([["sbp:c", { indicatorKey: "sbp:c", publishedPeriod: "2026-11-30" } as PublicationRecord]]);
    expect(recoveryTargets(checks, records, ledger).map((s) => s.label)).toEqual(["a", "c"]);
  });
});

describe("cases 9 and 10 — runner restarted mid-run, and two runs overlapping (the runner's host lock)", () => {
  it("a lock left by a process that no longer exists is taken over; a live one is respected", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "peic-p6-lock-"));
    const lockPath = path.join(dir, "peic-sbp-easydata-runner.lock");
    writeFileSync(lockPath, JSON.stringify({ pid: 999_999, startedAt: new Date().toISOString() }));
    const taken = acquireRunLock(lockPath, { pidAlive: () => false });
    expect(taken).not.toBeNull();
    expect(acquireRunLock(lockPath, { pidAlive: () => true, pid: 4242 })).toBeNull();
    taken!.release();
  });
});

describe("capTargets — a per-run request budget", () => {
  const t = (label: string, reason: string) => ({ label, indicatorKey: `sbp:${label}`, seriesKey: `K_${label}`, reason, engineState: null });

  it("checks at most 6 series per run (worst case 6 x (1 meta + 3 data attempts) = 24 requests, under SBP's ~28 burst)", () => {
    expect(MAX_TARGETED_CHECKS_PER_RUN).toBe(6);
    const many = Array.from({ length: 16 }, (_, i) => t(`s${i}`, "never checked"));
    const { selected, deferred } = capTargets(many);
    expect(selected.map((x) => x.label)).toEqual(["s0", "s1", "s2", "s3", "s4", "s5"]);
    expect(deferred).toHaveLength(10);
  });

  it("puts known missing data first, then publication windows, as-needed, never-checked, routine re-checks", () => {
    const { selected, deferred } = capTargets(
      [t("routine", "not checked successfully for 20+ h"), t("fresh", "never checked"), t("asNeeded", "as-needed series (can publish on any day)"), t("window", "in its publication window (awaiting-release)"), t("gap", "published period not yet in the ledger")],
      3,
    );
    expect(selected.map((x) => x.label)).toEqual(["gap", "window", "asNeeded"]);
    expect(deferred.map((x) => x.label)).toEqual(["fresh", "routine"]);
  });

  it("changes nothing when under the cap", () => {
    const few = [t("a", "never checked"), t("b", "never checked")];
    expect(capTargets(few)).toEqual({ selected: few, deferred: [] });
  });
});
