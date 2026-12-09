// Patch v3 (F1/F2): the documented mapping from every database refusal / error to a SyncResult status, a monitoring class
// and a run status — pinned row by row — plus timeout classification, lock_busy, and the admin-page categories.
import { describe, expect, it, vi } from "vitest";
import {
  classifyRpcError,
  ERROR_MAPPING,
  nonReleaseResult,
  outcomeClassFailsRun,
  REFUSAL_MAPPING,
  releaseEventActual,
  type ReleaseOutcome,
  type ReleaseRefusalReason,
} from "./releaseEventActual";
import { lsmStepOutcome, stepOutcome } from "./syncStepStatus";
import { latestAttemptPerSeries, summarizeRunDetail } from "./runOutcomeSummary";
import type { SyncResult } from "./syncFromSbpEasyData";

const SECRET = "s3cret-value-never-logged";
const EVENT = "2027-01-11";

// The one table the report documents. [reason, SyncResult status, outcome class, run]
const EXPECTED: [ReleaseRefusalReason, string, string, "success" | "failure"][] = [
  ["observation_already_released", "skipped-already-released", "duplicate", "success"],
  ["concurrent_duplicate", "skipped-already-released", "duplicate", "success"],
  ["event_not_eligible", "skipped-db-guard", "event_ineligible", "success"],
  ["event_not_found", "skipped-db-guard", "event_not_found", "success"],
  ["legacy_refused", "skipped-db-guard", "legacy_refused", "success"],
  ["lock_busy", "skipped-lock-busy", "lock_busy", "success"],
  ["missing_observation_date", "error", "source_rejected", "failure"],
  ["invalid_observation_date", "error", "source_rejected", "failure"],
  ["observation_too_stale", "error", "source_rejected", "failure"],
  ["observation_in_future", "error", "source_rejected", "failure"],
  ["observation_month_mismatch", "error", "source_rejected", "failure"],
  ["series_not_found", "error", "configuration_error", "failure"],
];

function quiet<T>(fn: () => T): { value: T; warn: string[]; error: string[] } {
  const w = vi.spyOn(console, "warn").mockImplementation(() => {});
  const e = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const value = fn();
    return { value, warn: w.mock.calls.map((c) => String(c[0])), error: e.mock.calls.map((c) => String(c[0])) };
  } finally {
    w.mockRestore();
    e.mockRestore();
  }
}

function asResult(slug: string, o: Exclude<ReleaseOutcome, { kind: "released" }>): SyncResult {
  return { seriesSlug: slug, ...quiet(() => nonReleaseResult(o, EVENT, slug)).value };
}

describe("refusal → run-status mapping (every reason)", () => {
  it("covers every refusal reason exactly once", () => {
    expect(EXPECTED.map((r) => r[0]).sort()).toEqual(Object.keys(REFUSAL_MAPPING).sort());
  });

  it.each(EXPECTED)("%s → %s / %s / run %s", (reason, status, outcomeClass, run) => {
    const o = { kind: "refused" as const, reason, expectedPeriod: "2026-12", observationPeriod: "2026-10", eventStatus: "postponed" };
    const { value: r, warn, error } = quiet(() => nonReleaseResult(o, EVENT, "worker-remittances"));
    expect(r).toMatchObject({ status, outcomeClass, reasonCode: reason });
    expect(outcomeClassFailsRun(r.outcomeClass)).toBe(run === "failure");
    expect(stepOutcome([{ seriesSlug: "worker-remittances", ...r }]).status).toBe(run);
    expect(r.detail).toContain(EVENT);
    // structured operational events: lock contention = warn, source / configuration = error, expected refusals = silent
    if (outcomeClass === "lock_busy") expect(warn.join()).toContain('"event":"release_lock_busy"');
    else if (run === "failure") expect(error.join()).toMatch(/"event":"release_(source_rejected|configuration_error)"/);
    else expect([...warn, ...error]).toEqual([]);
  });

  it.each(Object.entries(ERROR_MAPPING))("error %s → status error, class %s, run failure", (reason, outcomeClass) => {
    const o = { kind: "error" as const, reason: reason as keyof typeof ERROR_MAPPING, message: "x", code: "C1", timeoutKind: reason === "database_timeout" ? ("statement" as const) : undefined };
    const { value: r, error } = quiet(() => nonReleaseResult(o, EVENT, "cpi-inflation-release"));
    expect(r).toMatchObject({ status: "error", outcomeClass });
    expect(outcomeClassFailsRun(r.outcomeClass)).toBe(true);
    expect(error.join()).toContain('"event":"release_infrastructure_failure"');
    if (reason === "database_timeout") expect(r.reasonCode).toBe("database_timeout:statement");
  });

  it("source rejection detail names the reason; duplicate detail says already released", () => {
    expect(asResult("lsm-yoy", { kind: "refused", reason: "observation_too_stale" }).detail).toMatch(/^Source observation rejected \(observation_too_stale\)/);
    expect(asResult("lsm-yoy", { kind: "refused", reason: "observation_already_released", observationPeriod: "2026-10" }).detail).toMatch(/^Already released/);
    expect(asResult("lsm-yoy", { kind: "refused", reason: "lock_busy", code: "55P03" }).detail).toMatch(/Deferred .*next scheduled run will retry.*\[55P03\]/);
  });
});

describe("classifyRpcError — timeouts are classified only on evidence", () => {
  const cases: [string, Parameters<typeof classifyRpcError>[0], number | undefined, Partial<ReleaseOutcome>][] = [
    ["42501 unauthorized", { code: "42501", message: "unauthorized" }, 403, { kind: "error", reason: "unauthorized" }],
    ["55P03 lock_timeout", { code: "55P03", message: "canceling statement due to lock timeout" }, 500, { kind: "refused", reason: "lock_busy", code: "55P03" }],
    ["57014 statement_timeout", { code: "57014", message: "canceling statement due to statement timeout" }, 500, { kind: "error", reason: "database_timeout", timeoutKind: "statement", code: "57014" }],
    ["PGRST003 pool timeout", { code: "PGRST003", message: "Timed out acquiring connection from connection pool." }, 504, { kind: "error", reason: "database_timeout", timeoutKind: "connection", code: "PGRST003" }],
    ["504 gateway", { code: "", message: "upstream request timeout" }, 504, { kind: "error", reason: "database_timeout", timeoutKind: "gateway" }],
    ["524 gateway", { code: "", message: "" }, 524, { kind: "error", reason: "database_timeout", timeoutKind: "gateway" }],
    [
      "fetch connect timeout (supabase-js shape)",
      { code: "", message: "TypeError: fetch failed", details: "TypeError: fetch failed\n\nCaused by: ConnectTimeoutError: Connect Timeout Error (attempted address: x.supabase.co:443, timeout: 10000ms) (UND_ERR_CONNECT_TIMEOUT)", hint: "" },
      0,
      { kind: "error", reason: "database_timeout", timeoutKind: "connection", code: "UND_ERR_CONNECT_TIMEOUT" },
    ],
    ["abort", { code: "", message: "AbortError: This operation was aborted", details: "", hint: "Request was aborted (timeout or manual cancellation)" }, 0, { kind: "error", reason: "database_timeout", timeoutKind: "request", code: "ABORT" }],
    ["connection refused = network, not timeout", { code: "", message: "TypeError: fetch failed", details: "Caused by: Error: connect ECONNREFUSED 127.0.0.1:443 (ECONNREFUSED)" }, 0, { kind: "error", reason: "network_error", code: "ECONNREFUSED" }],
    ["unknown fetch failure = network", { code: "", message: "TypeError: fetch failed", details: "" }, 0, { kind: "error", reason: "network_error" }],
    ["XX000 = database_error, not timeout", { code: "XX000", message: "internal error" }, 500, { kind: "error", reason: "database_error", code: "XX000" }],
    ["P0001 raise = database_error", { code: "P0001", message: "observation_date is too stale" }, 400, { kind: "error", reason: "database_error" }],
    ["40001 serialization = database_error", { code: "40001", message: "could not serialize access" }, 500, { kind: "error", reason: "database_error" }],
    ["23505 unique = database_error", { code: "23505", message: "duplicate key value" }, 409, { kind: "error", reason: "database_error" }],
  ];
  it.each(cases)("%s", (_name, err, status, expected) => {
    expect(classifyRpcError(err, status)).toMatchObject(expected);
  });

  it("never copies the host, details or hint into the outcome", () => {
    const o = classifyRpcError({ code: "", message: "TypeError: fetch failed", details: "Caused by: (attempted address: abcdefgh.supabase.co:443) (UND_ERR_CONNECT_TIMEOUT)" }, 0);
    expect(JSON.stringify(o)).not.toMatch(/supabase\.co|attempted address/);
  });

  it("lock_busy and timeouts are a single attempt — no in-run retry", async () => {
    for (const error of [{ code: "55P03", message: "lock timeout" }, { code: "57014", message: "statement timeout" }]) {
      const rpc = vi.fn(async () => ({ data: null, error, status: 500 }));
      await releaseEventActual({ rpc } as unknown as Parameters<typeof releaseEventActual>[0], {
        p_internal_secret: SECRET, p_series_slug: "worker-remittances", p_event_date: EVENT, p_actual_value: "$1B", p_observation_date: "2026-12-01",
      });
      expect(rpc).toHaveBeenCalledTimes(1);
    }
  });

  it("a forward-compatible database 'lock_busy' answer is a refusal", async () => {
    const rpc = vi.fn(async () => ({ data: { released: false, reason: "lock_busy" }, error: null }));
    const o = await releaseEventActual({ rpc } as unknown as Parameters<typeof releaseEventActual>[0], {
      p_internal_secret: SECRET, p_series_slug: "worker-remittances", p_event_date: EVENT, p_actual_value: "$1B", p_observation_date: "2026-12-01",
    });
    expect(o).toEqual({ kind: "refused", reason: "lock_busy" });
  });
});

describe("pipeline step status", () => {
  const ok: SyncResult = { seriesSlug: "worker-remittances", status: "synced", detail: "Set actual_value=$1B" };
  const none: SyncResult = { seriesSlug: "t-bill-3m", status: "skipped-no-due-event", detail: "none" };

  it("tags every result with its reason and counts deferrals", () => {
    const busy = asResult("current-account-balance", { kind: "refused", reason: "lock_busy", code: "55P03" });
    const s = stepOutcome([ok, none, busy]);
    expect(s.status).toBe("success");
    expect(s.detail).toBe("worker-remittances:synced, t-bill-3m:skipped-no-due-event, current-account-balance:skipped-lock-busy(lock_busy) | deferred (lock busy, next run retries): 1");
  });

  it("LSM: a PBS database rejection is not hidden by the EasyData fallback", () => {
    const pbs = asResult("lsm-yoy", { kind: "refused", reason: "observation_too_stale" });
    const easy: SyncResult = { seriesSlug: "lsm-yoy", status: "skipped-period-mismatch", detail: "obs mismatch" };
    const r = lsmStepOutcome(pbs, easy);
    expect(r.status).toBe("failure");
    expect(r.reportResult).toBe(pbs);
    expect(r.detail).toContain("PBS:lsm-yoy:error(observation_too_stale)");
  });

  it("LSM: a PBS website failure (no outcome class) still falls back silently, as before", () => {
    const pbs: SyncResult = { seriesSlug: "lsm-yoy", status: "error", detail: "PBS fetch failed" };
    const easy: SyncResult = { seriesSlug: "lsm-yoy", status: "skipped-no-due-event", detail: "none" };
    expect(lsmStepOutcome(pbs, easy)).toMatchObject({ status: "success", reportResult: easy });
  });

  it("LSM: a PBS lock deferral does not fail the step", () => {
    const pbs = asResult("lsm-yoy", { kind: "refused", reason: "lock_busy", code: "55P03" });
    const easy: SyncResult = { seriesSlug: "lsm-yoy", status: "skipped-no-due-event", detail: "none" };
    expect(lsmStepOutcome(pbs, easy).status).toBe("success");
  });
});

describe("admin categories from the stored run detail", () => {
  it("distinguishes the seven categories", () => {
    const detail =
      "a:synced, b:skipped-no-due-event, c:skipped-already-released(observation_already_released), d:error(observation_in_future), " +
      "e:skipped-lock-busy(lock_busy), f:error(database_timeout:statement), g:error(database_error), h:error | deferred (lock busy, next run retries): 1";
    expect(summarizeRunDetail(detail)).toEqual({
      released: 1, no_new_release: 1, duplicate_refused: 1, source_rejected: 1, lock_contention: 1, database_timeout: 1, unexpected_failure: 2,
    });
  });

  it("reads the LSM detail without being fooled by free text, and keeps a PBS failure visible", () => {
    const detail = "PBS:lsm-yoy:error(observation_too_stale) [Source observation rejected (observation_too_stale): Database refused 2026-12-15: x] → EasyData:lsm-yoy:skipped-period-mismatch: obs mismatch";
    expect(summarizeRunDetail(detail)).toEqual({ source_rejected: 1, no_new_release: 1 });
    const m = latestAttemptPerSeries([{ jobName: "lsm-yoy-sync", startedAt: "2026-12-15T10:00:00Z", detail }]);
    expect(m.get("lsm-yoy")).toMatchObject({ category: "source_rejected", reasonCode: "observation_too_stale" });
  });

  it("latest attempt per series = newest run", () => {
    const m = latestAttemptPerSeries([
      { jobName: "sbp-actual-value-sync", startedAt: "2026-12-10T10:00:00Z", detail: "worker-remittances:skipped-lock-busy(lock_busy)" },
      { jobName: "sbp-actual-value-sync", startedAt: "2026-12-10T10:15:00Z", detail: "worker-remittances:synced" },
    ]);
    expect(m.get("worker-remittances")).toMatchObject({ category: "released", at: "2026-12-10T10:15:00Z" });
  });

  it("returns nothing for other jobs' details", () => {
    expect(summarizeRunDetail("18 unchanged | 0 updated | 3 failed")).toEqual({});
    expect(summarizeRunDetail(null)).toEqual({});
  });
});
