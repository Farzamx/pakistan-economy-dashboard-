// Patch v3 (F1/F2): every one of the nine REAL release call sites, against the REAL 0063 v2 database functions in a
// throw-away local PostgreSQL, through sixteen outcome scenarios. Asserts, per call site: the SyncResult status, its
// monitoring class and reason code, the pipeline run status (the real stepOutcome), the event row, and the notification
// jobs the database queued (no e-mail is ever sent: nothing here runs the notification worker or reaches the network).
//
// Call sites (series result asserted):
//   1 syncFromSbpEasyData.ts monthly loop      worker-remittances
//   2 syncFromSbpEasyData.ts SPI                spi-weekly-inflation-release
//   3 syncTradeBalanceFromPbs.ts trade balance  trade-balance
//   4 syncTradeBalanceFromPbs.ts exports        exports-release
//   5 syncTradeBalanceFromPbs.ts imports        imports-release
//   6 syncCpiFromPbs.ts writeSyncResult         cpi-inflation-release
//   7 lsmSync.ts (EasyData)                     large-scale-manufacturing-lsm-growth
//   8 syncLsmFromPbs.ts (PBS)                   large-scale-manufacturing-lsm-growth
//   9 syncFxReservesFromSbpExcel.ts             sbp-foreign-exchange-reserves
//
// Fault injection points: (a) the arguments a call site hands to releaseEventActual (= what the source produced), via a
// pass-through wrapper of the real module; (b) the RPC transport (fake supabase-js) for transport-level failures and races;
// (c) real Postgres: a second session holding the per-series release lock, and lock_timeout / statement_timeout on the
// RPC session.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type pg from "pg";
import { insertEvent, startLocalDb, TEST_SECRET, type LocalDb } from "./embeddedDb";
import { emptySources, holdSeriesLock, label, monthEnd, SRC, sourceFetch, type SourceState } from "./callerHarness";

const h = vi.hoisted(() => ({
  harness: { db: null, rpc: null, hook: null, calls: [] } as unknown as import("./callerHarness").HarnessState,
  src: {} as import("./callerHarness").SourceState,
  argsHook: null as null | ((a: import("../automation/releaseEventActual").ReleaseArgs) => import("../automation/releaseEventActual").ReleaseArgs),
}));

vi.mock("@/lib/supabase/publicDataClient", async () => {
  const m = await import("./callerHarness");
  return { createPublicDataClient: () => m.makeFakeSupabase(h.harness) };
});
vi.mock("@/lib/economicCalendar/automation/releaseEventActual", async (importOriginal) => {
  const orig = await importOriginal<typeof import("../automation/releaseEventActual")>();
  return { ...orig, releaseEventActual: (sb: Parameters<typeof orig.releaseEventActual>[0], a: Parameters<typeof orig.releaseEventActual>[1]) => orig.releaseEventActual(sb, h.argsHook ? h.argsHook(a) : a) };
});
vi.mock("@/lib/data/sbp", () => ({
  getSbpIndicator: async (k: string) => h.src.sbp[k] ?? { meta: { source: "fallback", observationDate: "" }, kpi: { value: "" } },
  getSbpIndicatorHistory: async () => h.src.sbpHist,
}));
vi.mock("@/lib/data/sbpCacheInvalidation", () => ({ invalidateSbpIndicatorCache: () => {} }));
vi.mock("@/lib/data/spi", () => ({
  getSpiHistoryFresh: async () => h.src.spi,
  invalidateSpiCache: () => {},
  formatSpiWowActual: (n: number) => `${n >= 0 ? "+" : ""}${n.toFixed(2)}% WoW`,
}));
vi.mock("@/lib/economicCalendar/sourceHealthTracker", () => ({ recordSourceAttempt: async () => {}, recordChainAttempts: async () => {} }));
vi.mock("@/lib/data/cpiCategoryBreakdown", () => ({ storeCpiCategoryBreakdown: async () => ({ success: true }) }));
vi.mock("@/lib/data/cpiMonthlyIndex", () => ({ storeCpiMonthlyIndex: async () => ({ success: true }) }));
vi.mock("unpdf", () => ({ getDocumentProxy: async () => ({}), extractText: async () => ({ text: h.src.cpiText }) }));

import { syncAllFromSbpEasyData, syncSpiFromPbs, type SyncResult } from "@/lib/economicCalendar/automation/syncFromSbpEasyData";
import { syncTradeBalanceFromPbs } from "@/lib/economicCalendar/automation/syncTradeBalanceFromPbs";
import { syncCpiFromPbs } from "@/lib/economicCalendar/automation/syncCpiFromPbs";
import { syncLsmYoYFromEasyData } from "@/lib/economicCalendar/automation/lsmSync";
import { syncLsmYoYFromPbs } from "@/lib/economicCalendar/automation/syncLsmFromPbs";
import { syncFxReservesFromSbpExcel, FOREX_ARCH_URL } from "@/lib/economicCalendar/automation/syncFxReservesFromSbpExcel";
import { stepOutcome } from "@/lib/economicCalendar/automation/syncStepStatus";

const TODAY = "2026-12-20";
const LSM = "large-scale-manufacturing-lsm-growth";

interface Group {
  name: string;
  sites: string;
  series: string[];
  weekly: boolean;
  eventDate: string;
  /** monthly: the observation month the source reports (= the event's reference period) */
  ym?: string;
  /** the observation date the call site sends */
  obs: string;
  source(): void;
  run(): Promise<SyncResult[]>;
}
const only = (series: string[]) => (rs: SyncResult[]) => rs.filter((r) => series.includes(r.seriesSlug));
const S = h.src;
const GROUPS: Group[] = [
  { name: "SBP EasyData monthly loop", sites: "syncFromSbpEasyData.ts monthly loop", series: ["worker-remittances"], weekly: false, eventDate: "2026-12-10", ym: "2026-11", obs: monthEnd("2026-11"),
    source: () => SRC.easyData(S, "remittances", "2026-11"), run: async () => only(["worker-remittances"])(await syncAllFromSbpEasyData()) },
  { name: "PBS SPI weekly", sites: "syncFromSbpEasyData.ts SPI", series: ["spi-weekly-inflation-release"], weekly: true, eventDate: "2026-12-17", obs: "2026-12-17",
    source: () => SRC.spi(S, ["2026-12-10", "2026-12-17"]), run: async () => [await syncSpiFromPbs()] },
  { name: "PBS trade (balance, exports, imports)", sites: "syncTradeBalanceFromPbs.ts trade-balance / exports / imports", series: ["trade-balance", "exports-release", "imports-release"], weekly: false,
    eventDate: "2026-12-15", ym: "2026-11", obs: monthEnd("2026-11"), source: () => SRC.trade(S, "2026-11"), run: async () => only(["trade-balance", "exports-release", "imports-release"])(await syncTradeBalanceFromPbs()) },
  { name: "PBS CPI", sites: "syncCpiFromPbs.ts writeSyncResult", series: ["cpi-inflation-release"], weekly: false, eventDate: "2026-12-01", ym: "2026-11", obs: monthEnd("2026-11"),
    source: () => SRC.cpiPbs(S, "2026-11"), run: async () => only(["cpi-inflation-release"])(await syncCpiFromPbs()) },
  { name: "LSM EasyData", sites: "lsmSync.ts", series: [LSM], weekly: false, eventDate: "2026-12-15", ym: "2026-10", obs: monthEnd("2026-10"),
    source: () => SRC.lsmEasy(S, "2026-10"), run: async () => [await syncLsmYoYFromEasyData()] },
  { name: "LSM PBS", sites: "syncLsmFromPbs.ts", series: [LSM], weekly: false, eventDate: "2026-12-15", ym: "2026-10", obs: monthEnd("2026-10"),
    source: () => SRC.lsmPbs(S, "2026-10"), run: async () => [await syncLsmYoYFromPbs()] },
  { name: "SBP FX reserves weekly", sites: "syncFxReservesFromSbpExcel.ts", series: ["sbp-foreign-exchange-reserves"], weekly: true, eventDate: "2026-12-17", obs: "2026-12-18",
    source: () => SRC.fx(S, ["2026-12-11", "2026-12-18"]), run: async () => [await syncFxReservesFromSbpExcel()] },
];

// ── fixtures / reads ───────────────────────────────────────────────────────────────────────────────────────────
let db: LocalDb;
let rpcSession: pg.Client;
let holder: pg.Client;
let realFetch: typeof fetch;
let realSecret: string | undefined;

async function seed(g: Group, opts: { status?: string; refShift?: number; date?: string } = {}) {
  for (const s of g.series) {
    const ref = g.ym ? `${opts.refShift ? new Date(Date.UTC(+g.ym.slice(0, 4), +g.ym.slice(5, 7) - 1 + opts.refShift, 1)).toISOString().slice(0, 7) : g.ym}-01` : null;
    await insertEvent(db, { series: s, date: opts.date ?? g.eventDate, ref, status: opts.status ?? "scheduled", slug: `${s}-${opts.date ?? g.eventDate}` });
  }
}
interface Row { series: string; date: string; status: string; title: string; actual: string | null; obs: string | null; jobs: number }
async function rows(): Promise<Row[]> {
  return (await db.query(
    `select s.slug series, e.event_date::text date, e.status, e.title, e.actual_value actual, e.observation_date::text obs,
            (select count(*)::int from public.notification_jobs j where j.economic_event_id = e.id) jobs
       from public.economic_events e join public.economic_event_series s on s.id = e.series_id order by s.slug, e.event_date`,
  )).rows as unknown as Row[];
}
const row = async (series: string, date: string) => (await rows()).find((r) => r.series === series && r.date === date)!;
const totalJobs = async () => (await db.query("select count(*)::int n from public.notification_jobs")).rows[0].n as number;
const checkedCalls = () => h.harness.calls.filter((c) => c === "sync_event_actual_checked").length;

function res(g: Group, rs: SyncResult[], s: string): SyncResult {
  const r = rs.find((x) => x.seriesSlug === s);
  if (!r) throw new Error(`${g.name}: no result for ${s}: ${JSON.stringify(rs)}`);
  return r;
}
/** No release happened for any series of the group: event unchanged, no job. */
async function expectNoRelease(g: Group, date = g.eventDate, status = "scheduled") {
  for (const s of g.series) expect(await row(s, date), `${g.name} ${s}`).toMatchObject({ status, actual: null, jobs: 0 });
  expect(await totalJobs()).toBe(0);
}

beforeAll(async () => {
  db = await startLocalDb({ apply0063: true, today: TODAY });
  rpcSession = await db.client();
  holder = await db.client();
  h.harness.db = db;
  h.harness.rpc = rpcSession;
  realSecret = process.env.NOTIFICATION_WORKER_SECRET;
  realFetch = globalThis.fetch;
  globalThis.fetch = sourceFetch(h.src, FOREX_ARCH_URL);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${TODAY}T12:00:00Z`));
}, 120_000);

afterAll(async () => {
  vi.useRealTimers();
  globalThis.fetch = realFetch;
  process.env.NOTIFICATION_WORKER_SECRET = realSecret;
  await holder?.query("select pg_advisory_unlock_all()").catch(() => {});
  await rpcSession?.end().catch(() => {});
  await holder?.end().catch(() => {});
  await db?.stop();
});

beforeEach(async () => {
  await db.query("truncate public.economic_events cascade");
  await db.setToday(TODAY);
  await rpcSession.query("reset lock_timeout; reset statement_timeout");
  await holder.query("select pg_advisory_unlock_all()");
  process.env.NOTIFICATION_WORKER_SECRET = TEST_SECRET;
  h.harness.hook = null;
  h.harness.calls = [];
  h.argsHook = null;
  emptySources(h.src as SourceState);
});

// ── the matrix ─────────────────────────────────────────────────────────────────────────────────────────────────
describe.each(GROUPS)("$name ($sites)", (g) => {
  const expectFailure = (rs: SyncResult[], reasonCode: string, outcomeClass: string) => {
    for (const s of g.series) expect(res(g, rs, s), `${g.name} ${s}`).toMatchObject({ status: "error", reasonCode, outcomeClass });
    expect(stepOutcome(rs).status).toBe("failure");
  };

  it("1 valid source → released once, correct month, exactly one job, run success", async () => {
    await seed(g);
    g.source();
    const rs = await g.run();
    for (const s of g.series) {
      expect(res(g, rs, s).status, res(g, rs, s).detail).toBe("synced");
      const r = await row(s, g.eventDate);
      expect(r).toMatchObject({ status: "released", obs: g.obs, jobs: 1 });
      if (g.ym) expect(r.title).toContain(`(${label(g.ym)})`);
    }
    expect(await totalJobs()).toBe(g.series.length);
    expect(stepOutcome(rs).status).toBe("success");
  });

  it("2 missing observation date → source rejected, run FAILED, nothing written", async () => {
    await seed(g);
    g.source();
    h.argsHook = (a) => ({ ...a, p_observation_date: null });
    const rs = await g.run();
    expectFailure(rs, "missing_observation_date", "source_rejected");
    expect(checkedCalls()).toBe(0); // refused before the database: nothing sent
    await expectNoRelease(g);
  });

  it("3 invalid observation date → source rejected by the database, run FAILED, nothing written", async () => {
    await seed(g);
    g.source();
    h.argsHook = (a) => ({ ...a, p_observation_date: "2026-02-30" });
    const rs = await g.run();
    expectFailure(rs, "invalid_observation_date", "source_rejected");
    await expectNoRelease(g);
  });

  it("4 future observation → source rejected, run FAILED, nothing written", async () => {
    await seed(g);
    g.source();
    await db.setToday("2026-10-01"); // the database sees the observation as > 7 days ahead; the application clock is unchanged
    const rs = await g.run();
    expectFailure(rs, "observation_in_future", "source_rejected");
    await expectNoRelease(g);
  });

  it("5 stale observation → source rejected, run FAILED, nothing written", async () => {
    await seed(g);
    g.source();
    await db.setToday("2027-08-01"); // > 180 days old for the database
    const rs = await g.run();
    expectFailure(rs, "observation_too_stale", "source_rejected");
    await expectNoRelease(g);
  });

  it.skipIf(g.weekly)("6 wrong month (event period one month off) → source rejected, run FAILED, nothing written", async () => {
    await seed(g, { refShift: -1 });
    g.source();
    const rs = await g.run();
    expectFailure(rs, "observation_month_mismatch", "source_rejected");
    await expectNoRelease(g);
  });

  it("7 duplicate → no second release, no second job, run success (idempotent)", async () => {
    await seed(g);
    g.source();
    expect(stepOutcome(await g.run()).status).toBe("success");
    const jobsAfterFirst = await totalJobs();
    expect(jobsAfterFirst).toBe(g.series.length);
    let rs: SyncResult[];
    if (g.weekly) {
      rs = await g.run(); // the released week is no longer scheduled: nothing due
      for (const s of g.series) expect(res(g, rs, s).status).toBe("skipped-no-due-event");
    } else {
      const next = new Date(Date.parse(`${g.eventDate}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
      await seed(g, { date: next }); // a second scheduled event for the SAME month, due, which the application accepts
      rs = await g.run();
      for (const s of g.series) {
        expect(res(g, rs, s)).toMatchObject({ status: "skipped-already-released", outcomeClass: "duplicate", reasonCode: "observation_already_released" });
        expect(await row(s, next)).toMatchObject({ status: "scheduled", actual: null, jobs: 0 });
      }
    }
    expect(stepOutcome(rs).status).toBe("success");
    expect(await totalJobs()).toBe(jobsAfterFirst);
  });

  it("8 event missing at release time → classified event_not_found, run success, nothing written", async () => {
    await seed(g);
    g.source();
    h.harness.hook = async (fn, args) => {
      if (fn === "sync_event_actual_checked") {
        await db.query("delete from public.economic_events e using public.economic_event_series s where s.id = e.series_id and s.slug = $1 and e.event_date = $2::date", [args.p_series_slug, args.p_event_date]);
      }
    };
    const rs = await g.run();
    for (const s of g.series) expect(res(g, rs, s)).toMatchObject({ status: "skipped-db-guard", outcomeClass: "event_not_found", reasonCode: "event_not_found" });
    expect(stepOutcome(rs).status).toBe("success");
    expect(await totalJobs()).toBe(0);
  });

  for (const status of ["postponed", "cancelled"] as const) {
    it(`${status === "postponed" ? 9 : 10} ${status} event → never released (not due; and refused if it changes mid-run)`, async () => {
      await seed(g, { status });
      g.source();
      const a = await g.run();
      for (const s of g.series) expect(res(g, a, s).status).toBe("skipped-no-due-event");
      expect(stepOutcome(a).status).toBe("success");
      await expectNoRelease(g, g.eventDate, status);
      // race: the event is postponed / cancelled between the caller's read and the release
      await db.query("truncate public.economic_events cascade");
      await seed(g);
      h.harness.hook = async (fn, args) => {
        if (fn === "sync_event_actual_checked") {
          await db.query("update public.economic_events e set status = $3 from public.economic_event_series s where s.id = e.series_id and s.slug = $1 and e.event_date = $2::date", [args.p_series_slug, args.p_event_date, status]);
        }
      };
      const b = await g.run();
      for (const s of g.series) expect(res(g, b, s)).toMatchObject({ status: "skipped-db-guard", outcomeClass: "event_ineligible", reasonCode: "event_not_eligible" });
      expect(stepOutcome(b).status).toBe("success");
      await expectNoRelease(g, g.eventDate, status);
    });
  }

  it("11 lock busy → deferred (distinct status), one attempt only, nothing written; 16 the next run releases once", async () => {
    await seed(g);
    g.source();
    const release = await holdSeriesLock(holder, db, g.series);
    await rpcSession.query("set lock_timeout = '300ms'");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    let rs: SyncResult[];
    try {
      rs = await g.run();
    } finally {
      await release();
    }
    const warnings = warn.mock.calls.map((c) => String(c[0]));
    warn.mockRestore();
    for (const s of g.series) {
      expect(res(g, rs, s), res(g, rs, s).detail).toMatchObject({ status: "skipped-lock-busy", outcomeClass: "lock_busy", reasonCode: "lock_busy" });
      expect(res(g, rs, s).detail).toMatch(/next scheduled run will retry/);
    }
    expect(checkedCalls()).toBe(g.series.length); // exactly one attempt per series: no in-run retry
    expect(warnings.filter((w) => w.includes('"event":"release_lock_busy"')).length).toBe(g.series.length);
    expect(stepOutcome(rs).status).toBe("success");
    expect(stepOutcome(rs).detail).toMatch(/deferred \(lock busy, next run retries\)/);
    await expectNoRelease(g);

    // 16: the next scheduled run, with the lock free, releases exactly once
    await rpcSession.query("reset lock_timeout");
    const next = await g.run();
    for (const s of g.series) {
      expect(res(g, next, s).status, res(g, next, s).detail).toBe("synced");
      expect(await row(s, g.eventDate)).toMatchObject({ status: "released", obs: g.obs, jobs: 1 });
    }
    expect(await totalJobs()).toBe(g.series.length);
  });

  it("12 connection timeout → database_timeout (connection), run FAILED, nothing written", async () => {
    await seed(g);
    g.source();
    h.harness.hook = async () => ({
      result: { data: null, status: 0, error: { code: "", message: "TypeError: fetch failed", details: "TypeError: fetch failed\n\nCaused by: ConnectTimeoutError: Connect Timeout Error (attempted address: harness.invalid:443, timeout: 10000ms) (UND_ERR_CONNECT_TIMEOUT)", hint: "" } },
    });
    const rs = await g.run();
    expectFailure(rs, "database_timeout:connection", "database_timeout");
    for (const s of g.series) expect(JSON.stringify(res(g, rs, s))).not.toContain("harness.invalid");
    expect(checkedCalls()).toBe(g.series.length);
    await expectNoRelease(g);
  });

  it("13 query timeout (statement_timeout while the series lock is held) → database_timeout (statement), run FAILED", async () => {
    await seed(g);
    g.source();
    const release = await holdSeriesLock(holder, db, g.series);
    await rpcSession.query("set statement_timeout = '300ms'");
    let rs: SyncResult[];
    try {
      rs = await g.run();
    } finally {
      await release();
      await rpcSession.query("reset statement_timeout");
    }
    expectFailure(rs, "database_timeout:statement", "database_timeout");
    for (const s of g.series) expect(res(g, rs, s).detail).toMatch(/Database timeout \(statement\) \[57014\]/);
    expect(checkedCalls()).toBe(g.series.length);
    await expectNoRelease(g);
  });

  it("14 wrong worker secret → unauthorized, run FAILED, nothing written, secret never echoed", async () => {
    await seed(g);
    g.source();
    process.env.NOTIFICATION_WORKER_SECRET = "wrong-secret-value-x";
    const rs = await g.run();
    expectFailure(rs, "unauthorized", "unauthorized");
    for (const s of g.series) expect(JSON.stringify(res(g, rs, s))).not.toContain("wrong-secret-value-x");
    expect(h.harness.calls.filter((c) => c === "sync_event_actual").length).toBe(0); // no legacy fallback on a security failure
    await expectNoRelease(g);
  });

  it("15 unexpected database failure → database_error, run FAILED, nothing written", async () => {
    await seed(g);
    g.source();
    h.harness.hook = async () => ({ result: { data: null, status: 500, error: { code: "XX000", message: "internal error" } } });
    const rs = await g.run();
    expectFailure(rs, "database_error", "database_error");
    await expectNoRelease(g);
  });
});
