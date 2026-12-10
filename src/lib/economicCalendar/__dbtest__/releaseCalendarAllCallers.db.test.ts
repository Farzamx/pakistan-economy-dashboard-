// Permanent day-by-day simulation, 10 Dec 2026 – 28 Feb 2027, of ALL nine release call sites in pipeline order
// (syncPipeline.ts steps 2–7: gap detection, PBS CPI, PBS trade ×3, SBP FX reserves, SBP EasyData monthly + PBS SPI,
// LSM PBS → EasyData fallback), against the REAL 0063 v2 database functions in a throw-away local PostgreSQL.
// The application runs as committed (lag 1); the calendar is the planned state after 0064 + resume.
//
// Invariants (both scenarios): at most one release per observation, every release correctly labelled, no expected month
// lost, exactly one notification job per release, none for anything not released, nothing released before its date.
// The fault scenario adds real lock contention, a real statement timeout and a transport timeout on release days and
// asserts that each is reported correctly that day and that the month is released on the next day's run, once.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type pg from "pg";
import path from "node:path";
import { MIGRATION_0063, SERIES, startLocalDb, TEST_SECRET, type LocalDb } from "./embeddedDb";
import { emptySources, holdSeriesLock, label, SRC, sourceFetch, type SourceState } from "./callerHarness";

const h = vi.hoisted(() => ({
  harness: { db: null, rpc: null, hook: null, calls: [] } as unknown as import("./callerHarness").HarnessState,
  src: {} as import("./callerHarness").SourceState,
}));
vi.mock("@/lib/supabase/publicDataClient", async () => {
  const m = await import("./callerHarness");
  return { createPublicDataClient: () => m.makeFakeSupabase(h.harness) };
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

import { detectAndFillCalendarGaps } from "@/lib/economicCalendar/automation/detectCalendarGaps";
import { syncAllFromSbpEasyData, type SyncResult } from "@/lib/economicCalendar/automation/syncFromSbpEasyData";
import { syncTradeBalanceFromPbs } from "@/lib/economicCalendar/automation/syncTradeBalanceFromPbs";
import { syncCpiFromPbs } from "@/lib/economicCalendar/automation/syncCpiFromPbs";
import { syncLsmYoYFromEasyData } from "@/lib/economicCalendar/automation/lsmSync";
import { syncLsmYoYFromPbs } from "@/lib/economicCalendar/automation/syncLsmFromPbs";
import { syncFxReservesFromSbpExcel, FOREX_ARCH_URL } from "@/lib/economicCalendar/automation/syncFxReservesFromSbpExcel";
import { lsmStepOutcome, stepOutcome } from "@/lib/economicCalendar/automation/syncStepStatus";

// ── synthetic publication timeline (values are made up) ───────────────────────────────────────────────────────
/** Latest month M whose publication day (day `pubDay` of month M + `monthsAfter`) has passed on `day`. */
function latestPublished(day: string, pubDay: number, monthsAfter: number) {
  const d = new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, 1));
  if (+day.slice(8, 10) < pubDay) d.setUTCMonth(d.getUTCMonth() - 1);
  d.setUTCMonth(d.getUTCMonth() - monthsAfter);
  return d.toISOString().slice(0, 7);
}
/** Weekly dates (every 7 days from `anchor`) on or before `day`, last `n`. */
function weeksUpTo(day: string, anchor: string, n = 4) {
  const out: string[] = [];
  for (let t = Date.parse(`${anchor}T00:00:00Z`); t <= Date.parse(`${day}T00:00:00Z`); t += 7 * 86_400_000) out.push(new Date(t).toISOString().slice(0, 10));
  return out.slice(-n);
}
function setSources(day: string) {
  const s = h.src as SourceState;
  emptySources(s);
  SRC.easyData(s, "remittances", latestPublished(day, 10, 1), "3.43");
  SRC.easyData(s, "currentAccount", latestPublished(day, 17, 1), "-0.25");
  SRC.easyData(s, "cpiInflation", latestPublished(day, 1, 1), "4.5");
  SRC.easyData(s, "coreInflation", latestPublished(day, 1, 1), "7.1");
  SRC.cpiPbs(s, latestPublished(day, 1, 1));
  SRC.trade(s, latestPublished(day, 3, 1));
  SRC.lsmEasy(s, latestPublished(day, 14, 2));
  SRC.lsmPbs(s, latestPublished(day, 14, 2));
  SRC.spi(s, weeksUpTo(day, "2026-11-26")); // Thursdays; PBS publishes the week ending that Thursday on the day
  SRC.fx(s, weeksUpTo(day, "2026-11-27")); // Fridays (Forex_Arch week-ending dates)
}

// ── calendar seed: synthetic rows mirroring the public calendar after 0064 + resume ─────────────────────────────
type Seed = [series: string, date: string, status: string, ref: string | null, obs?: string | null, actual?: string | null];
const SEED: Seed[] = [
  ["cpi-inflation-release", "2026-11-02", "released", "2026-10-01", "2026-10-31", "+4.1% YoY"],
  ["cpi-inflation-release", "2026-12-01", "released", "2026-11-01", "2026-11-30", "+4.5% YoY"],
  ["cpi-inflation-release", "2027-01-01", "scheduled", "2026-12-01"],
  ["core-inflation-release", "2026-11-02", "released", "2026-10-01", "2026-10-31", "7.2% YoY"],
  ["core-inflation-release", "2026-12-01", "released", "2026-11-01", "2026-11-30", "7.1% YoY"],
  ["core-inflation-release", "2027-01-01", "scheduled", "2026-12-01"],
  ...(["exports-release", "imports-release", "trade-balance"] as const).flatMap((s): Seed[] => [
    [s, "2026-11-16", "released", "2026-10-01", "2026-10-31", "1"],
    [s, "2026-12-15", "scheduled", "2026-11-01"],
  ]),
  ["large-scale-manufacturing-lsm-growth", "2026-11-16", "released", "2026-09-01", "2026-09-30", "+1.2% YoY"],
  ["large-scale-manufacturing-lsm-growth", "2026-12-15", "scheduled", "2026-10-01"],
  ["worker-remittances", "2026-11-09", "released", "2026-09-01", "2026-09-30", "$3.6B"],
  ["worker-remittances", "2026-12-09", "released", "2026-10-01", "2026-10-31", "$3.9B"],
  ["worker-remittances", "2026-12-10", "scheduled", "2026-11-01"],
  ["worker-remittances", "2027-01-11", "scheduled", "2026-12-01"],
  ["current-account-balance", "2026-11-15", "released", "2026-09-01", "2026-09-30", "$0.11B"],
  ["current-account-balance", "2026-11-16", "cancelled", "2026-09-01", "2026-09-30", "$0.11B"],
  ["current-account-balance", "2026-12-16", "scheduled", "2026-11-01"],
  ["spi-weekly-inflation-release", "2026-12-03", "released", null, "2026-12-03", "+0.21% WoW"],
  ["spi-weekly-inflation-release", "2026-12-10", "scheduled", null],
  ["sbp-foreign-exchange-reserves", "2026-12-03", "released", null, "2026-11-27", "$14.50B"],
  ["sbp-foreign-exchange-reserves", "2026-12-10", "scheduled", null],
];

async function seed(db: LocalDb) {
  for (const [series, date, status, ref, obs, actual] of SEED) {
    const s = SERIES.find((x) => x.slug === series)!;
    await db.query(
      `insert into public.economic_events (series_id, slug, title, event_date, status, importance, reference_period, observation_date, actual_value, data_confidence)
       select id, $2, $3, $4::date, $5, 'Medium', $6::date, $7::date, $8, case when $5 = 'scheduled' then 'estimated' else 'confirmed' end
         from public.economic_event_series where slug = $1`,
      [series, `${s.prefix}-${date}`, ref ? s.template.replace("{month}", label(ref.slice(0, 7))) : s.template, date, status, ref, obs ?? null, actual ?? null],
    );
  }
}

// ── driver ──────────────────────────────────────────────────────────────────────────────────────────────────────
interface Step { job: string; status: "success" | "failure"; detail: string }
interface DayLog { day: string; results: SyncResult[]; steps: Step[] }
interface Ev { series: string; slug: string; date: string; status: string; title: string; ref: string | null; obs: string | null; actual: string | null; jobs: number; created_in_sim: boolean }
interface Outcome { log: DayLog[]; events: Ev[] }

/** A fault applied for ONE day's run: real lock contention / statement timeout on a series, or a transport timeout. */
interface Fault { day: string; kind: "lock_busy" | "statement_timeout" | "connect_timeout"; series: string[] }

function days(from: string, to: string) {
  const out: string[] = [];
  for (let d = new Date(`${from}T00:00:00Z`); d <= new Date(`${to}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) out.push(d.toISOString().slice(0, 10));
  return out;
}

async function runPipelineDay(): Promise<{ results: SyncResult[]; steps: Step[] }> {
  const results: SyncResult[] = [];
  const steps: Step[] = [];
  await detectAndFillCalendarGaps(TEST_SECRET);
  for (const [job, fn] of [["cpi-pbs-sync", syncCpiFromPbs], ["trade-balance-sync", syncTradeBalanceFromPbs]] as const) {
    // syncCpiFromPbs also reports its CPI index-XML import (cpi-monthly-index) — not a release; its source is not simulated.
    const rs = (await fn()).filter((r) => r.seriesSlug !== "cpi-monthly-index");
    results.push(...rs);
    steps.push({ job, ...stepOutcome(rs) });
  }
  const fx = await syncFxReservesFromSbpExcel();
  results.push(fx);
  steps.push({ job: "fx-reserves-sync", ...stepOutcome([fx]) });
  const easy = await syncAllFromSbpEasyData();
  results.push(...easy);
  steps.push({ job: "sbp-actual-value-sync", ...stepOutcome(easy) });
  const pbsLsm = await syncLsmYoYFromPbs();
  if (pbsLsm.status === "synced") {
    results.push(pbsLsm);
    steps.push({ job: "lsm-pbs-sync", status: "success", detail: pbsLsm.detail });
  } else {
    const easyLsm = await syncLsmYoYFromEasyData();
    const o = lsmStepOutcome(pbsLsm, easyLsm);
    results.push(pbsLsm, easyLsm);
    steps.push({ job: "lsm-yoy-sync", status: o.status, detail: o.detail });
  }
  return { results, steps };
}

let rpcSession: pg.Client | null = null;
let holder: pg.Client | null = null;

// with0063c: the proposed bounded series-lock wait (supabase/proposed/0063c_release_lock_busy.sql) on top of 0063 v2.
async function simulate(faults: Fault[] = [], with0063c = false): Promise<Outcome> {
  const db = await startLocalDb({ apply0063: true, today: "2026-12-10" });
  if (with0063c) await db.applySql(path.join(path.dirname(MIGRATION_0063), "0063c_release_lock_busy.sql"));
  h.harness.db = db;
  rpcSession = await db.client();
  holder = await db.client();
  h.harness.rpc = rpcSession;
  try {
    await seed(db);
    const before = new Set((await db.query("select slug from public.economic_events")).rows.map((r) => r.slug as string));
    const log: DayLog[] = [];
    for (const day of days("2026-12-10", "2027-02-28")) {
      vi.setSystemTime(new Date(`${day}T12:00:00Z`));
      await db.setToday(day);
      setSources(day);
      const today = faults.filter((f) => f.day === day);
      const release = today.some((f) => f.kind !== "connect_timeout")
        ? await holdSeriesLock(holder, db, today.filter((f) => f.kind !== "connect_timeout").flatMap((f) => f.series))
        : null;
      if (today.some((f) => f.kind === "lock_busy")) await rpcSession.query("set lock_timeout = '300ms'");
      if (today.some((f) => f.kind === "statement_timeout")) await rpcSession.query("set statement_timeout = '300ms'");
      const cut = new Set(today.filter((f) => f.kind === "connect_timeout").flatMap((f) => f.series));
      h.harness.hook = cut.size
        ? async (fn, args) =>
            fn === "sync_event_actual_checked" && cut.has(String(args.p_series_slug))
              ? { result: { data: null, status: 0, error: { code: "", message: "TypeError: fetch failed", details: "Caused by: ConnectTimeoutError (UND_ERR_CONNECT_TIMEOUT)" } } }
              : undefined
        : null;
      try {
        const { results, steps } = await runPipelineDay();
        log.push({ day, results, steps });
      } finally {
        h.harness.hook = null;
        await rpcSession.query("reset lock_timeout; reset statement_timeout");
        if (release) await release();
      }
    }
    const rows = (await db.query(
      `select s.slug as series, e.slug, e.event_date::text as date, e.status, e.title, e.reference_period::text as ref, e.observation_date::text as obs,
              e.actual_value as actual, (select count(*)::int from public.notification_jobs j where j.economic_event_id = e.id) as jobs
         from public.economic_events e join public.economic_event_series s on s.id = e.series_id order by s.slug, e.event_date, e.slug`,
    )).rows as unknown as Ev[];
    for (const r of rows) r.created_in_sim = !before.has(r.slug);
    return { log, events: rows };
  } finally {
    h.harness.db = null;
    h.harness.rpc = null;
    await rpcSession?.end().catch(() => {});
    await holder?.end().catch(() => {});
    rpcSession = holder = null;
    await db.stop();
  }
}

// ── checks ──────────────────────────────────────────────────────────────────────────────────────────────────────
const MONTHLY = ["worker-remittances", "current-account-balance", "cpi-inflation-release", "core-inflation-release", "trade-balance", "exports-release", "imports-release", "large-scale-manufacturing-lsm-growth"];
const WEEKLY = ["spi-weekly-inflation-release", "sbp-foreign-exchange-reserves"];
const titleMonth = (t: string) => t.match(/\(([A-Za-z]+ \d{4})\)$/)?.[1] ?? null;
const synced = (o: Outcome) => o.log.flatMap((d) => d.results.filter((r) => r.status === "synced").map((r) => ({ day: d.day, series: r.seriesSlug, eventDate: r.dueEventDate! })));
const releasedHere = (o: Outcome) => o.events.filter((e) => synced(o).some((s) => s.series === e.series && s.eventDate === e.date));

/** Every month each monthly series must release in the window (the source publishes each of them in time). */
const WANT: Record<string, string[]> = {
  "worker-remittances": ["2026-11", "2026-12", "2027-01"],
  "current-account-balance": ["2026-11", "2026-12", "2027-01"],
  "cpi-inflation-release": ["2026-12", "2027-01"],
  "core-inflation-release": ["2026-12", "2027-01"],
  "trade-balance": ["2026-11", "2026-12", "2027-01"],
  "exports-release": ["2026-11", "2026-12", "2027-01"],
  "imports-release": ["2026-11", "2026-12", "2027-01"],
  "large-scale-manufacturing-lsm-growth": ["2026-10", "2026-11", "2026-12"],
};

function invariants(o: Outcome) {
  const s = synced(o);
  // never early, never two releases of one event
  for (const x of s) expect(x.eventDate <= x.day, `${x.series} ${x.eventDate} released early on ${x.day}`).toBe(true);
  expect(new Set(s.map((x) => `${x.series}|${x.eventDate}`)).size).toBe(s.length);
  // exactly one job per release made here; none for anything not released
  for (const e of o.events) {
    if (releasedHere(o).includes(e)) expect(e.jobs, `${e.slug} jobs`).toBe(1);
    if (e.status !== "released") expect(e.jobs, `${e.slug} jobs`).toBe(0);
  }
  // at most one release per observation (monthly: per month; weekly: per observation date)
  for (const series of [...MONTHLY, ...WEEKLY]) {
    const obs = o.events.filter((e) => e.series === series && e.status === "released" && e.obs).map((e) => (MONTHLY.includes(series) ? e.obs!.slice(0, 7) : e.obs!));
    expect(new Set(obs).size, `${series} released observations ${obs.join(",")}`).toBe(obs.length);
  }
  // no month lost, every release correctly labelled
  for (const [series, months] of Object.entries(WANT)) {
    const got = releasedHere(o).filter((e) => e.series === series);
    expect(got.map((e) => e.obs!.slice(0, 7)).sort(), series).toEqual(months);
    for (const e of got) expect(titleMonth(e.title), e.slug).toBe(label(e.obs!.slice(0, 7)));
  }
  // weekly: every week due in the window released once, with its own observation
  for (const series of WEEKLY) {
    const got = releasedHere(o).filter((e) => e.series === series);
    expect(got.length, `${series} weekly releases`).toBe(12); // 10 Dec 2026 … 25 Feb 2027, Thursdays
  }
}

function errorsOf(o: Outcome) {
  return o.log.flatMap((d) => d.results.filter((r) => r.status === "error").map((r) => ({ day: d.day, series: r.seriesSlug, reason: r.reasonCode, cls: r.outcomeClass, detail: r.detail.slice(0, 160) })));
}

// ── scenarios ───────────────────────────────────────────────────────────────────────────────────────────────────
let realFetch: typeof fetch;
let realSecret: string | undefined;
beforeAll(() => {
  realSecret = process.env.NOTIFICATION_WORKER_SECRET;
  process.env.NOTIFICATION_WORKER_SECRET = TEST_SECRET;
  realFetch = globalThis.fetch;
  globalThis.fetch = sourceFetch(h.src as SourceState, FOREX_ARCH_URL);
  vi.useFakeTimers({ toFake: ["Date"] });
});
afterAll(() => {
  vi.useRealTimers();
  globalThis.fetch = realFetch;
  process.env.NOTIFICATION_WORKER_SECRET = realSecret;
});
afterEach(() => {
  h.harness.hook = null;
});

describe.each([
  { db: "0063 v2", with0063c: false },
  { db: "0063 v2 + 0063c", with0063c: true },
])("all nine call sites, day by day, 10 Dec 2026 – 28 Feb 2027 ($db)", ({ with0063c }) => {
  it("no faults: every observation released once, correctly labelled, on time; one job each; no failures", async () => {
    const o = await simulate([], with0063c);
    invariants(o);
    expect(errorsOf(o).map((e) => `${e.day} ${e.series} ${e.reason ?? "-"} ${e.detail}`)).toEqual([]);
    expect(o.log.flatMap((d) => d.steps.filter((s) => s.status === "failure"))).toEqual([]);
    expect(o.log.flatMap((d) => d.results.filter((r) => r.outcomeClass === "duplicate" || r.status === "skipped-lock-busy"))).toEqual([]);
    // the paused-then-resumed months are released on their own dates
    const rel = (slug: string) => o.events.find((e) => e.slug === slug)!;
    expect(rel("remittances-2026-12-10")).toMatchObject({ status: "released", title: "Worker Remittances (November 2026)", obs: "2026-11-30", jobs: 1 });
    expect(rel("current-account-2026-12-16")).toMatchObject({ status: "released", title: "Current Account Balance (November 2026)", obs: "2026-11-30", jobs: 1 });
    expect(synced(o).find((s) => s.series === "current-account-balance" && s.eventDate === "2026-12-16")?.day).toBe("2026-12-17"); // SBP publishes on the 17th
  }, 600_000);

  it("faults on release days: reported correctly that day; the next run releases the month once; nothing lost", async () => {
    const faults: Fault[] = [
      { day: "2026-12-10", kind: "lock_busy", series: ["worker-remittances"] }, // remittances Nov due + published today
      { day: "2027-01-01", kind: "statement_timeout", series: ["cpi-inflation-release", "core-inflation-release"] },
      { day: "2026-12-15", kind: "connect_timeout", series: ["trade-balance", "exports-release", "imports-release"] },
      { day: "2026-12-17", kind: "lock_busy", series: ["current-account-balance", "spi-weekly-inflation-release"] },
    ];
    const o = await simulate(faults, with0063c);
    invariants(o);
    const on = (day: string) => o.log.find((d) => d.day === day)!;
    const r = (day: string, series: string) => on(day).results.filter((x) => x.seriesSlug === series);

    // lock contention: deferred (not a failure), next day released
    expect(r("2026-12-10", "worker-remittances")).toMatchObject([{ status: "skipped-lock-busy", outcomeClass: "lock_busy" }]);
    expect(on("2026-12-10").steps.find((s) => s.job === "sbp-actual-value-sync")?.status).toBe("success");
    expect(synced(o).find((s) => s.series === "worker-remittances" && s.eventDate === "2026-12-10")?.day).toBe("2026-12-11");
    expect(r("2026-12-17", "current-account-balance")[0]).toMatchObject({ status: "skipped-lock-busy" });
    expect(r("2026-12-17", "spi-weekly-inflation-release")[0]).toMatchObject({ status: "skipped-lock-busy" });
    expect(synced(o).find((s) => s.series === "current-account-balance" && s.eventDate === "2026-12-16")?.day).toBe("2026-12-18");

    // statement timeout: both CPI callers that tried that day failed the run as a database timeout; released next day
    const cpiDay = on("2027-01-01");
    expect(cpiDay.results.filter((x) => x.seriesSlug === "cpi-inflation-release").every((x) => x.reasonCode === "database_timeout:statement")).toBe(true);
    expect(cpiDay.steps.find((s) => s.job === "cpi-pbs-sync")?.status).toBe("failure");
    expect(synced(o).find((s) => s.series === "cpi-inflation-release" && s.eventDate === "2027-01-01")?.day).toBe("2027-01-02");

    // transport timeout: failed run, released next day
    expect(r("2026-12-15", "trade-balance")).toMatchObject([{ status: "error", reasonCode: "database_timeout:connection" }]);
    expect(on("2026-12-15").steps.find((s) => s.job === "trade-balance-sync")?.status).toBe("failure");
    for (const s of ["trade-balance", "exports-release", "imports-release"]) expect(synced(o).find((x) => x.series === s && x.eventDate === "2026-12-15")?.day).toBe("2026-12-16");

    // the only errors in the whole window are the injected infrastructure faults — never a source rejection
    const errs = errorsOf(o);
    expect(errs.every((e) => e.cls === "database_timeout")).toBe(true);
    expect(new Set(errs.map((e) => e.day))).toEqual(new Set(["2026-12-15", "2027-01-01"]));
  }, 600_000);
});
