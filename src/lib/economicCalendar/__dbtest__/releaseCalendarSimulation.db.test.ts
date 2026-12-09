// Permanent, deterministic day-by-day simulation of the release calendar, 10 Dec 2026 – 28 Feb 2027.
//
// It drives the REAL application code — detectAndFillCalendarGaps() and syncAllFromSbpEasyData(), including the
// real period validator and releaseEventActual() — against the REAL database functions (Production 0049 schema +
// optionally 0063 v2) in a throw-away local PostgreSQL. Only the edges are replaced:
//   * the Supabase client -> a small query builder that runs the same queries as SQL on the local server;
//   * the SBP data source -> a fixed, synthetic publication timeline (month M published on day 10 / 17 / 1 of M+1);
//   * SPI, cache invalidation and source-health logging -> no-ops;
//   * time -> a fake clock (Date) and a settable database clock, one cron run per day at 12:00 UTC.
// fetch is replaced by a function that throws, so any attempt to reach the network fails the test.
//
// Scenarios
//   A  defect reproduction: application lag 2 + Production 0049 function, calendar as it stood on 9 Dec (no pause).
//   C  defence in depth: the same defective application, but with 0063 v2 in the database.
//   B  the planned fix: lag-1 application + 0063 v2, calendar after 0064 + resume.
//   D  pause kept: lag-1 application + 0063 v2, the two paused events left postponed, no 0064.

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { startLocalDb, SERIES, TEST_SECRET, type LocalDb } from "./embeddedDb";

// ── edges ──────────────────────────────────────────────────────────────────────────────────────────────────
const h = vi.hoisted(() => ({ db: null as null | { query: (sql: string, p?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> } }));

vi.mock("@/lib/supabase/publicDataClient", () => ({ createPublicDataClient: () => makeFakeSupabase() }));
vi.mock("@/lib/data/sbp", () => ({ getSbpIndicator: async (key: string) => sourceSnapshot(key) }));
vi.mock("@/lib/data/sbpCacheInvalidation", () => ({ invalidateSbpIndicatorCache: () => {} }));
vi.mock("@/lib/economicCalendar/sourceHealthTracker", () => ({ recordSourceAttempt: async () => {}, recordChainAttempts: async () => {} }));
vi.mock("@/lib/data/spi", () => ({ getSpiHistoryFresh: async () => null, invalidateSpiCache: () => {}, formatSpiWowActual: (n: number) => `${n}%` }));

import { detectAndFillCalendarGaps } from "@/lib/economicCalendar/automation/detectCalendarGaps";
import { syncAllFromSbpEasyData, type SyncResult } from "@/lib/economicCalendar/automation/syncFromSbpEasyData";
import { stepOutcome } from "@/lib/economicCalendar/automation/syncStepStatus";
import { SERIES_PUBLICATION_META } from "@/lib/economicCalendar/seriesPublicationConfig";

// Fake supabase-js: exactly the query shapes the two pipelines use, executed as parameterised SQL.
function makeFakeSupabase() {
  const db = () => {
    if (!h.db) throw new Error("no local db");
    return h.db;
  };
  class Q implements PromiseLike<{ data: unknown; error: null | { message: string } }> {
    private where: string[] = [];
    private params: unknown[] = [];
    private orderBy = "";
    private lim = "";
    private cols: string[] = [];
    constructor(private table: string) {}
    select(cols: string) {
      if (this.table !== "economic_events") throw new Error(`fake supabase: unexpected table ${this.table}`);
      this.cols = cols.split(",").map((c) => c.trim()).filter((c) => !c.startsWith("economic_event_series"));
      return this;
    }
    private add(col: string, op: string, v: unknown) {
      this.params.push(v);
      const c = col === "economic_event_series.slug" ? "s.slug" : `e.${col.replace(/[^a-z_]/g, "")}`;
      this.where.push(`${c} ${op} $${this.params.length}`);
      return this;
    }
    eq(c: string, v: unknown) { return this.add(c, "=", v); }
    gte(c: string, v: unknown) { return this.add(c, ">=", v); }
    lte(c: string, v: unknown) { return this.add(c, "<=", v); }
    gt(c: string, v: unknown) { return this.add(c, ">", v); }
    order(c: string, o: { ascending: boolean }) { this.orderBy = ` order by e.${c.replace(/[^a-z_]/g, "")} ${o.ascending ? "asc" : "desc"}`; return this; }
    limit(n: number) { this.lim = ` limit ${Number(n)}`; return this; }
    then<R1, R2>(ok?: ((v: { data: unknown; error: null | { message: string } }) => R1 | PromiseLike<R1>) | null, ko?: ((e: unknown) => R2 | PromiseLike<R2>) | null) {
      const sel = this.cols.map((c) => `e.${c.replace(/[^a-z_]/g, "")}::text as ${c.replace(/[^a-z_]/g, "")}`).join(", ");
      const sql = `select ${sel}, json_build_object('slug', s.slug) as economic_event_series
                     from public.economic_events e join public.economic_event_series s on s.id = e.series_id
                    ${this.where.length ? "where " + this.where.join(" and ") : ""}${this.orderBy}${this.lim}`;
      return db().query(sql, this.params).then((r) => ({ data: r.rows, error: null }), (e: Error) => ({ data: null, error: { message: e.message } })).then(ok, ko);
    }
  }
  return {
    from: (t: string) => new Q(t),
    async rpc(fn: string, args: Record<string, unknown>) {
      if (!/^[a-z_]+$/.test(fn)) throw new Error("bad fn");
      const keys = Object.keys(args);
      const sql = `select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")}) as r`;
      try {
        const r = await db().query(sql, keys.map((k) => args[k]));
        return { data: r.rows[0].r, error: null };
      } catch (e) {
        const err = e as { code?: string; message: string };
        return { data: null, error: { code: err.code, message: err.message } };
      }
    },
  };
}

// Synthetic source: month M of each series becomes available on PUB_DAY of M+1 (values are made up).
const PUB_DAY: Record<string, number> = { remittances: 10, currentAccount: 17, cpiInflation: 1, coreInflation: 1 };
const VALUES: Record<string, Record<string, string>> = {
  remittances: { "2026-10": "3.90", "2026-11": "3.43", "2026-12": "3.61", "2027-01": "3.20" },
  currentAccount: { "2026-10": "0.04", "2026-11": "-0.25", "2026-12": "0.31", "2027-01": "-0.12" },
  cpiInflation: { "2026-11": "4.5", "2026-12": "4.9", "2027-01": "5.2" },
  coreInflation: { "2026-11": "7.1", "2026-12": "7.0", "2027-01": "6.8" },
};
function monthEnd(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}
function sourceSnapshot(key: string) {
  const today = new Date();
  const pub = PUB_DAY[key];
  if (!pub) return { meta: { source: "fallback", observationDate: "" }, kpi: { value: "" } };
  // latest month whose publication day has passed
  const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  if (today.getUTCDate() < pub) d.setUTCMonth(d.getUTCMonth() - 1);
  d.setUTCMonth(d.getUTCMonth() - 1);
  const ym = d.toISOString().slice(0, 7);
  const value = VALUES[key][ym];
  if (!value) throw new Error(`simulation source has no ${key} value for ${ym}`);
  return { meta: { source: "SBP EasyData", observationDate: monthEnd(ym) }, kpi: { value } };
}

// ── calendar seeds (synthetic rows that mirror the public calendar on 10 Dec 2026) ──────────────────────────────
type Seed = [series: string, date: string, status: string, ref: string | null, obs?: string | null, actual?: string | null, title?: string];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const label = (ref: string) => `${MONTHS[Number(ref.slice(5, 7)) - 1]} ${ref.slice(0, 4)}`;

const COMMON: Seed[] = [
  ["cpi-inflation-release", "2026-10-01", "released", "2026-09-01", "2026-09-30", "+3.9% YoY"],
  ["cpi-inflation-release", "2026-11-02", "released", "2026-10-01", "2026-10-31", "+4.1% YoY"],
  ["cpi-inflation-release", "2026-12-01", "released", "2026-11-01", "2026-11-30", "+4.5% YoY"],
  ["cpi-inflation-release", "2027-01-01", "scheduled", "2026-12-01"],
  ["core-inflation-release", "2026-10-01", "released", "2026-09-01", "2026-09-30", "7.3% YoY"],
  ["core-inflation-release", "2026-11-02", "released", "2026-10-01", "2026-10-31", "7.2% YoY"],
  ["core-inflation-release", "2026-12-01", "released", "2026-11-01", "2026-11-30", "7.1% YoY"],
  ["core-inflation-release", "2027-01-01", "scheduled", "2026-12-01"],
  ...(["exports-release", "imports-release", "trade-balance"] as const).flatMap((s): Seed[] => [
    [s, "2026-10-15", "released", "2026-09-01", "2026-09-30", "1"],
    [s, "2026-11-16", "released", "2026-10-01", "2026-10-31", "1"],
    [s, "2026-12-15", "scheduled", "2026-11-01"],
  ]),
  ["large-scale-manufacturing-lsm-growth", "2026-10-15", "released", "2026-08-01", "2026-08-31", "+1.0% YoY"],
  ["large-scale-manufacturing-lsm-growth", "2026-11-16", "released", "2026-09-01", "2026-09-30", "+1.2% YoY"],
  ["large-scale-manufacturing-lsm-growth", "2026-12-15", "scheduled", "2026-10-01"],
];

// Remittances / current account as they stood on 9 Dec 2026 after the mislabelled releases (titles = ref month).
const AS_OF_9_DEC: Seed[] = [
  ["worker-remittances", "2026-09-09", "scheduled", "2026-08-01"],
  ["worker-remittances", "2026-10-09", "released", "2026-09-01", "2026-08-31", "$3.1B"],
  ["worker-remittances", "2026-10-10", "released", "2026-08-01", "2026-08-31", "$3.1B"],
  ["worker-remittances", "2026-11-09", "released", "2026-10-01", "2026-09-30", "$3.6B"],
  ["worker-remittances", "2026-12-09", "released", "2026-11-01", "2026-10-31", "$3.9B"],
  ["worker-remittances", "2027-01-11", "scheduled", "2026-12-01"],
  ["current-account-balance", "2026-09-15", "released", "2026-07-01", "2026-07-31", "$-0.25B"],
  ["current-account-balance", "2026-09-16", "released", "2026-08-01", "2026-07-31", "$-0.25B"],
  ["current-account-balance", "2026-10-16", "scheduled", "2026-09-01"],
  ["current-account-balance", "2026-11-15", "released", "2026-09-01", "2026-09-30", "$0.11B"],
  ["current-account-balance", "2026-11-16", "released", "2026-10-01", "2026-09-30", "$0.11B"],
  ["current-account-balance", "2026-12-16", "scheduled", "2026-11-01"],
];
// The same rows after the planned 0064 correction (retitle / cancel; values kept) and the resume of the two paused events.
const AFTER_0064_AND_RESUME: Seed[] = [
  ["worker-remittances", "2026-09-09", "cancelled", "2026-08-01"],
  ["worker-remittances", "2026-10-09", "cancelled", "2026-08-01", "2026-08-31", "$3.1B"],
  ["worker-remittances", "2026-10-10", "released", "2026-08-01", "2026-08-31", "$3.1B"],
  ["worker-remittances", "2026-11-09", "released", "2026-09-01", "2026-09-30", "$3.6B"],
  ["worker-remittances", "2026-12-09", "released", "2026-10-01", "2026-10-31", "$3.9B"],
  ["worker-remittances", "2026-12-10", "scheduled", "2026-11-01"],
  ["worker-remittances", "2027-01-11", "scheduled", "2026-12-01"],
  ["current-account-balance", "2026-09-15", "released", "2026-07-01", "2026-07-31", "$-0.25B"],
  ["current-account-balance", "2026-09-16", "cancelled", "2026-07-01", "2026-07-31", "$-0.25B"],
  ["current-account-balance", "2026-10-16", "cancelled", "2026-09-01"],
  ["current-account-balance", "2026-11-15", "released", "2026-09-01", "2026-09-30", "$0.11B"],
  ["current-account-balance", "2026-11-16", "cancelled", "2026-09-01", "2026-09-30", "$0.11B"],
  ["current-account-balance", "2026-12-16", "scheduled", "2026-11-01"],
];
// Production today: AS_OF_9_DEC with the two events paused at 11:04Z on 9 Dec.
const PAUSED: Seed[] = AS_OF_9_DEC.map((s) =>
  (s[0] === "worker-remittances" && s[1] === "2027-01-11") || (s[0] === "current-account-balance" && s[1] === "2026-12-16")
    ? ([s[0], s[1], "postponed", s[3]] as Seed)
    : s,
);

async function seed(db: LocalDb, rows: Seed[]) {
  for (const [series, date, status, ref, obs, actual, title] of rows) {
    const s = SERIES.find((x) => x.slug === series)!;
    await db.query(
      `insert into public.economic_events (series_id, slug, title, event_date, status, importance, reference_period, observation_date, actual_value, data_confidence)
       select id, $2, $3, $4::date, $5, 'Medium', $6::date, $7::date, $8, case when $5 = 'scheduled' then 'estimated' else 'confirmed' end
         from public.economic_event_series where slug = $1`,
      [series, `${s.prefix}-${date}`, title ?? (ref ? s.template.replace("{month}", label(ref)) : s.template), date, status, ref, obs ?? null, actual ?? null],
    );
  }
}

// ── driver ──────────────────────────────────────────────────────────────────────────────────────────────────────
interface DayLog { day: string; results: SyncResult[]; gaps: { series: string; created: string[] }[] }
interface Outcome {
  log: DayLog[];
  events: { series: string; slug: string; date: string; status: string; title: string; ref: string | null; obs: string | null; actual: string | null; jobs: number; created_in_sim: boolean }[];
}

function days(from: string, to: string) {
  const out: string[] = [];
  for (let d = new Date(`${from}T00:00:00Z`); d <= new Date(`${to}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) out.push(d.toISOString().slice(0, 10));
  return out;
}

async function simulate(opts: { apply0063: boolean; lag: 1 | 2; seed: Seed[] }): Promise<Outcome> {
  const db = await startLocalDb({ apply0063: opts.apply0063, today: "2026-12-10" });
  h.db = db;
  const meta = SERIES_PUBLICATION_META;
  const original = {
    ca: meta["current-account-balance"].periodValidation!.lagMonths,
    rem: meta["worker-remittances"].periodValidation!.lagMonths,
  };
  meta["current-account-balance"].periodValidation!.lagMonths = opts.lag;
  meta["worker-remittances"].periodValidation!.lagMonths = opts.lag;
  try {
    await seed(db, [...COMMON, ...opts.seed]);
    const before = new Set((await db.query("select slug from public.economic_events")).rows.map((r) => r.slug as string));
    const log: DayLog[] = [];
    for (const day of days("2026-12-10", "2027-02-28")) {
      vi.setSystemTime(new Date(`${day}T12:00:00Z`));
      await db.setToday(day);
      const gaps = await detectAndFillCalendarGaps(TEST_SECRET);
      const results = await syncAllFromSbpEasyData();
      log.push({ day, results, gaps: gaps.filter((g) => g.created.length).map((g) => ({ series: g.seriesSlug, created: g.created })) });
    }
    const rows = (await db.query(
      `select s.slug as series, e.slug, e.event_date::text as date, e.status, e.title, e.reference_period::text as ref, e.observation_date::text as obs,
              e.actual_value as actual, (select count(*)::int from public.notification_jobs j where j.economic_event_id = e.id) as jobs
         from public.economic_events e join public.economic_event_series s on s.id = e.series_id order by s.slug, e.event_date, e.slug`,
    )).rows as Outcome["events"];
    for (const r of rows) r.created_in_sim = !before.has(r.slug);
    return { log, events: rows };
  } finally {
    meta["current-account-balance"].periodValidation!.lagMonths = original.ca;
    meta["worker-remittances"].periodValidation!.lagMonths = original.rem;
    h.db = null;
    await db.stop();
  }
}

// ── checks ──────────────────────────────────────────────────────────────────────────────────────────────────────
const titleMonth = (t: string) => t.match(/\(([A-Za-z]+ \d{4})\)$/)?.[1] ?? null;
const obsMonth = (o: string | null) => (o ? label(o) : null);
const SIM = ["worker-remittances", "current-account-balance", "cpi-inflation-release", "core-inflation-release"];

function releasedInSim(o: Outcome) {
  const synced = o.log.flatMap((d) => d.results.filter((r) => r.status === "synced").map((r) => ({ day: d.day, series: r.seriesSlug, eventDate: r.dueEventDate! })));
  return synced;
}
function mislabelled(o: Outcome) {
  const synced = releasedInSim(o);
  return o.events.filter((e) => synced.some((s) => s.series === e.series && s.eventDate === e.date) && titleMonth(e.title) !== obsMonth(e.obs));
}
function duplicateMonths(o: Outcome) {
  const seen = new Map<string, number>();
  for (const e of o.events.filter((x) => x.status === "released" && x.obs)) {
    const k = `${e.series}|${e.obs!.slice(0, 7)}`;
    seen.set(k, (seen.get(k) ?? 0) + 1);
  }
  return [...seen].filter(([, n]) => n > 1).map(([k]) => k);
}
/** Events created during the run (gap detector or chain) that duplicate another live event's month. */
function duplicatePlaceholders(o: Outcome) {
  const live = o.events.filter((e) => e.status !== "cancelled" && e.ref);
  return live
    .filter((e) => e.created_in_sim && live.some((x) => x !== e && x.series === e.series && x.ref === e.ref))
    .map((e) => `${e.slug} (${e.status}, ref ${e.ref})`);
}
function commonInvariants(o: Outcome, opts: { placeholdersUnique: boolean; sourceRejectionsExpected?: boolean } = { placeholdersUnique: true }) {
  const synced = releasedInSim(o);
  // nothing premature: a release only on/after its event date, and never two releases of one event
  for (const s of synced) expect(s.eventDate <= s.day, `${s.series} ${s.eventDate} released early on ${s.day}`).toBe(true);
  expect(new Set(synced.map((s) => `${s.series}|${s.eventDate}`)).size).toBe(synced.length);
  // exactly one notification job per release made in the simulation; none for anything that was not released
  for (const e of o.events) {
    const releasedHere = synced.some((s) => s.series === e.series && s.eventDate === e.date);
    if (releasedHere) expect(e.jobs, `${e.slug} jobs`).toBe(1);
    if (e.status !== "released") expect(e.jobs, `${e.slug} jobs`).toBe(0);
  }
  // the gap detector / chain never create a second live event for a month that already has one
  if (opts.placeholdersUnique) expect(duplicatePlaceholders(o)).toEqual([]);
  // no error results from either pipeline — except, where the scenario expects them, source observations the database
  // rejected (Patch v3: these fail the run on purpose; they are still never released and never notified)
  const errors = o.log.flatMap((d) =>
    d.results
      .filter((r) => r.status === "error" && !(opts.sourceRejectionsExpected && r.outcomeClass === "source_rejected"))
      .map((r) => `${d.day} ${r.seriesSlug}: ${r.detail}`),
  );
  expect(errors).toEqual([]);
}
function summary(o: Outcome) {
  return o.events
    .filter((e) => SIM.includes(e.series) && (e.created_in_sim || e.jobs > 0 || e.date >= "2026-12-01"))
    .map((e) => `${e.slug.padEnd(30)} ${e.status.padEnd(9)} ${String(e.title).padEnd(46)} obs=${e.obs ?? "-"} jobs=${e.jobs}`)
    .join("\n");
}

// ── scenarios ───────────────────────────────────────────────────────────────────────────────────────────────────
let realFetch: typeof fetch;
let realSecret: string | undefined;
beforeAll(() => {
  // The sync reads the worker secret from the environment (scrubbed to a dead value by the test setup); use the
  // synthetic secret of the throw-away database for the duration of this file only.
  realSecret = process.env.NOTIFICATION_WORKER_SECRET;
  process.env.NOTIFICATION_WORKER_SECRET = TEST_SECRET;
  realFetch = globalThis.fetch;
  globalThis.fetch = (() => {
    throw new Error("network access attempted during the simulation");
  }) as typeof fetch;
  vi.useFakeTimers({ toFake: ["Date"] });
});
afterAll(() => {
  vi.useRealTimers();
  globalThis.fetch = realFetch;
  process.env.NOTIFICATION_WORKER_SECRET = realSecret;
});
afterEach(() => {
  h.db = null;
});

describe("release-calendar simulation 10 Dec 2026 – 28 Feb 2027", () => {
  it("A: lag 2 + 0049 (the defect) mislabels releases and sends their notifications", async () => {
    const o = await simulate({ apply0063: false, lag: 2, seed: AS_OF_9_DEC });
    const bad = mislabelled(o);
    console.info(`[simulation A]\n${summary(o)}\nmislabelled: ${bad.map((e) => e.slug).join(", ")}`);
    expect(bad.length).toBeGreaterThan(0);
    expect(bad.every((e) => e.jobs === 1)).toBe(true); // each mislabelled release e-mails subscribers
    // e.g. the 16 Dec current-account event ("November 2026") is released with October data
    expect(bad.map((e) => e.slug)).toContain("current-account-2026-12-16");
  }, 300_000);

  it("C: the same defective application, with 0063 v2 in the database, publishes nothing mislabelled", async () => {
    const o = await simulate({ apply0063: true, lag: 2, seed: AS_OF_9_DEC });
    // Patch v3: a wrong-month observation is a SOURCE REJECTION — status "error", the pipeline step fails (visible in
    // monitoring), nothing is written and no job is queued.
    const rejected = o.log.flatMap((d) => d.results.filter((r) => r.outcomeClass === "source_rejected"));
    expect(rejected.length).toBeGreaterThan(0);
    for (const r of rejected) {
      expect(r.status).toBe("error");
      expect(r.reasonCode).toBe("observation_month_mismatch");
      expect(stepOutcome([r]).status).toBe("failure");
    }
    const refused = o.log.flatMap((d) => d.results.filter((r) => r.status !== "synced" && r.outcomeClass !== undefined).map((r) => `${d.day} ${r.seriesSlug}: ${r.detail}`));
    console.info(`[simulation C]\n${summary(o)}\nDB refusals (first 5):\n${refused.slice(0, 5).join("\n")}\n... ${refused.length} total`);
    expect(mislabelled(o)).toEqual([]);
    expect(duplicateMonths(o).filter((k) => !k.startsWith("worker-remittances|2026-08") && !k.startsWith("current-account-balance|2026-07") && !k.startsWith("current-account-balance|2026-09"))).toEqual([]);
    expect(refused.some((r) => /current-account-balance: Source observation rejected \(observation_month_mismatch\): Database refused 2026-12-16: observation month 2026-10 does not match the event's period 2026-11/.test(r))).toBe(true);
    // Known limit, by design: the database guard stops the mislabelled RELEASE, not the creation of a placeholder. With the
    // lag-2 application the gap detector still adds a second scheduled event for a month; it stays scheduled (never
    // released, never notified). The lag-1 application change (scenario B) is what removes these placeholders.
    const dups = duplicatePlaceholders(o);
    console.info(`[simulation C] events sharing a month with another live event: ${dups.join(", ")}`);
    expect(dups.length).toBeGreaterThan(0);
    // ...but at most ONE event per series and month is ever released (and notified); the others stay scheduled, 0 jobs.
    const releasedPerRef = new Map<string, number>();
    for (const e of o.events.filter((x) => x.status === "released" && x.created_in_sim)) {
      releasedPerRef.set(`${e.series}|${e.ref}`, (releasedPerRef.get(`${e.series}|${e.ref}`) ?? 0) + 1);
    }
    for (const [k, n] of releasedPerRef) expect(n, k).toBe(1);
    commonInvariants(o, { placeholdersUnique: false, sourceRejectionsExpected: true });
  }, 300_000);

  it("B: lag 1 + 0063 v2 after 0064 + resume releases every month exactly once, correctly labelled, on time", async () => {
    const o = await simulate({ apply0063: true, lag: 1, seed: AFTER_0064_AND_RESUME });
    console.info(`[simulation B]\n${summary(o)}`);
    commonInvariants(o);
    expect(mislabelled(o)).toEqual([]);
    expect(duplicateMonths(o)).toEqual([]);
    expect(o.log.flatMap((d) => d.results.filter((r) => r.status === "skipped-db-guard"))).toEqual([]);

    const synced = releasedInSim(o).map((s) => `${s.day} ${s.series} ${s.eventDate}`);
    expect(synced).toEqual([
      "2026-12-10 worker-remittances 2026-12-10",
      "2026-12-17 current-account-balance 2026-12-16",
      "2027-01-01 cpi-inflation-release 2027-01-01",
      "2027-01-01 core-inflation-release 2027-01-01",
      "2027-01-11 worker-remittances 2027-01-11",
      "2027-01-18 current-account-balance 2027-01-18",
      "2027-02-01 cpi-inflation-release 2027-02-01",
      "2027-02-01 core-inflation-release 2027-02-01",
      "2027-02-10 worker-remittances 2027-02-09",
      "2027-02-17 current-account-balance 2027-02-16",
    ]);
    const rel = (slug: string) => o.events.find((e) => e.slug === slug)!;
    expect(rel("remittances-2026-12-10")).toMatchObject({ status: "released", title: "Worker Remittances (November 2026)", obs: "2026-11-30", actual: "$3.43B", jobs: 1 });
    expect(rel("remittances-2027-01-11")).toMatchObject({ status: "released", title: "Worker Remittances (December 2026)", obs: "2026-12-31", jobs: 1 });
    expect(rel("current-account-2026-12-16")).toMatchObject({ status: "released", title: "Current Account Balance (November 2026)", obs: "2026-11-30", actual: "$-0.25B", jobs: 1 });
    expect(rel("current-account-2027-01-18")).toMatchObject({ status: "released", title: "Current Account Balance (December 2026)", obs: "2026-12-31", jobs: 1 });
    // cancelled rows keep their values and are never touched
    expect(rel("current-account-2026-11-16")).toMatchObject({ status: "cancelled", actual: "$0.11B", jobs: 0 });
    expect(rel("remittances-2026-10-09")).toMatchObject({ status: "cancelled", actual: "$3.1B", jobs: 0 });
    // the gap detector created no remittances / current-account / CPI events: the rolling chain already covers every month
    expect(o.events.filter((e) => e.created_in_sim && SIM.includes(e.series) && !/^(remittances|current-account|cpi|core-inflation)-20\d\d-\d\d-\d\d$/.test(e.slug))).toEqual([]);
    expect(o.log.flatMap((d) => d.gaps).filter((g) => SIM.includes(g.series))).toEqual([]);
  }, 300_000);

  it("D: with the pause kept (no 0064, no resume), postponed events are never released or notified", async () => {
    const o = await simulate({ apply0063: true, lag: 1, seed: PAUSED });
    console.info(`[simulation D]\n${summary(o)}`);
    commonInvariants(o);
    expect(mislabelled(o)).toEqual([]);
    const ev = (slug: string) => o.events.find((e) => e.slug === slug)!;
    expect(ev("current-account-2026-12-16")).toMatchObject({ status: "postponed", actual: null, jobs: 0 });
    expect(ev("remittances-2027-01-11")).toMatchObject({ status: "postponed", actual: null, jobs: 0 });
    // November is lost for both series while paused (no event is left to carry it) — the reason for the resume deadlines.
    expect(o.events.filter((e) => e.status === "released" && e.obs?.startsWith("2026-11") && ["worker-remittances", "current-account-balance"].includes(e.series))).toEqual([]);
  }, 300_000);
});
