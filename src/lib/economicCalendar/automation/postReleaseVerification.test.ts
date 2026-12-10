// Post-release verification: historical false alerts (correction 2026-12-10).
//
// Before: releases were selected by economic_events.updated_at (any edit — a retitle — made an old release look new) and compared with the
// series' LATEST observation (a month published later made an earlier release look wrong), and the period check re-applied today's lag rule
// to event_date. After: selection by the recorded release time (notification_jobs.created_at via read_recent_release_times, proposed 0065),
// comparison with the event's own period, and the reference_period as the period anchor. Genuine anomalies must still alert.
//
// No database, network or secret is used: the Supabase client, the canonical ledger and the alert writer are in-memory fakes. The secret is a
// dead value. The two remittances fixtures reproduce the shape of the events relabelled by the release-calendar remediation (titles excluded).

import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SECRET = "dead-verifier-test-secret-5c1e";
const NOW = "2026-12-10T18:00:00.000Z";

// ── in-memory "database" ──────────────────────────────────────────────────────
interface FakeEvent {
  id: string;
  slug: string;
  status: "released" | "scheduled";
  event_date: string;
  actual_value: string | null;
  observation_date: string | null;
  reference_period: string | null;
  previous_value: string | null;
  updated_at: string;
}
interface FakeJob { economic_event_id: string; created_at: string }

const db = {
  events: [] as FakeEvent[],
  jobs: [] as FakeJob[],
  /** "ok": 0065 applied; "missing": function absent (PostgREST error) — the application must fall back. */
  reader: "ok" as "ok" | "missing",
  rpcCalls: [] as { name: string; args: Record<string, unknown> }[],
  eventQueries: [] as { op: string; col: string; val: unknown }[][],
};

const ledger: Record<string, { observationPeriod: string; value: number }[]> = {};

function eventQuery() {
  const filters: { op: string; col: string; val: unknown }[] = [];
  db.eventQueries.push(filters);
  const field = (e: FakeEvent, col: string) => (col === "economic_event_series.slug" ? e.slug : (e as unknown as Record<string, unknown>)[col]);
  const q = {
    select: () => q,
    eq: (col: string, val: unknown) => (filters.push({ op: "eq", col, val }), q),
    neq: (col: string, val: unknown) => (filters.push({ op: "neq", col, val }), q),
    gte: (col: string, val: unknown) => (filters.push({ op: "gte", col, val }), q),
    in: (col: string, val: unknown) => (filters.push({ op: "in", col, val }), q),
    order: (col: string, opts: { ascending: boolean }) => (filters.push({ op: "order", col, val: opts.ascending }), q),
    then: (resolve: (v: { data: unknown[]; error: null }) => void) => {
      let rows = db.events.filter((e) =>
        filters.every((f) => {
          const v = field(e, f.col);
          if (f.op === "eq") return v === f.val;
          if (f.op === "neq") return v !== f.val;
          if (f.op === "gte") return String(v) >= String(f.val);
          if (f.op === "in") return (f.val as unknown[]).includes(v);
          return true;
        }),
      );
      const order = filters.find((f) => f.op === "order");
      if (order) rows = [...rows].sort((a, b) => String(field(b, order.col)).localeCompare(String(field(a, order.col))));
      resolve({
        data: rows.map((e) => { const { slug, ...rest } = e; delete (rest as Partial<FakeEvent>).status; return { ...rest, economic_event_series: { slug } }; }),
        error: null,
      });
    },
  };
  return q;
}

vi.mock("@/lib/supabase/publicDataClient", () => ({
  createPublicDataClient: () => ({
    from: (table: string) => {
      if (table !== "economic_events") throw new Error(`unexpected table ${table}`);
      return eventQuery();
    },
    rpc: async (name: string, args: Record<string, unknown>) => {
      db.rpcCalls.push({ name, args });
      if (name !== "read_recent_release_times") throw new Error(`unexpected rpc ${name}`);
      if (db.reader === "missing") return { data: null, error: { message: "Could not find the function public.read_recent_release_times" } };
      if (args.p_internal_secret !== SECRET) return { data: null, error: { message: "unauthorized" } };
      const since = String(args.p_since);
      return {
        data: db.jobs.filter((j) => j.created_at >= since).map((j) => ({ economic_event_id: j.economic_event_id, released_at: j.created_at })),
        error: null,
      };
    },
  }),
}));

vi.mock("@/lib/data/sbpCanonicalStore", () => ({
  getCanonicalSbpHistory: async (key: string) =>
    (ledger[key] ?? []).map((r) => ({ ...r, unit: "Million USD", seriesName: null, sourceProvider: "sbp_easydata", vintage: "2026-12-10T10:33:00.000Z" })),
}));

const alerts = vi.hoisted(() => ({ log: vi.fn(async (params: Record<string, unknown>) => void params) }));
vi.mock("@/lib/economicCalendar/dataIntegrityAlerts", () => ({ logDataIntegrityAlert: alerts.log }));
vi.mock("@/lib/data/spi", () => ({ getSpiHistoryFresh: vi.fn(async () => null), formatSpiWowActual: (n: number) => `${n}%` }));
vi.mock("@/lib/economicCalendar/automation/syncFxReservesFromSbpExcel", () => ({ fetchFxReservesRowFresh: vi.fn() }));

import { checkReleasedPeriod, ownPeriodOf, verifyRecentReleases } from "./postReleaseVerification";
import { getSbpIndicatorForPeriod } from "@/lib/data/sbp";

// ── fixtures ──────────────────────────────────────────────────────────────────
const REMIT = "sbp:remittances";
const TBILL = "sbp:tbillYield3m";
const REMIT_LEDGER = [
  { observationPeriod: "2026-07-31", value: 3214.5 },
  { observationPeriod: "2026-08-31", value: 3140.2 },
  { observationPeriod: "2026-09-30", value: 3601.2 }, // $3.6B
  { observationPeriod: "2026-10-31", value: 3912.4 }, // $3.9B
  { observationPeriod: "2026-11-30", value: 3687.063118 }, // $3.7B — the newest month
];

/** remittances-2026-11-09: released 10 Nov with September data, relabelled "September 2026" (reference 2026-09) on 10 Dec 13:21Z. */
const SEPTEMBER_RELEASE: FakeEvent = {
  id: "remittances-2026-11-09", slug: "worker-remittances", status: "released", event_date: "2026-11-09",
  actual_value: "$3.6B", observation_date: "2026-09-30", reference_period: "2026-09-01", previous_value: "$3.1B",
  updated_at: "2026-12-10T13:21:07.000Z",
};
/** remittances-2026-12-09: released 9 Dec 06:46Z (inside the 48 h window) with October data, relabelled "October 2026" on 10 Dec 13:21Z. */
const OCTOBER_RELEASE: FakeEvent = {
  id: "remittances-2026-12-09", slug: "worker-remittances", status: "released", event_date: "2026-12-09",
  actual_value: "$3.9B", observation_date: "2026-10-31", reference_period: "2026-10-01", previous_value: "$3.6B",
  updated_at: "2026-12-10T13:21:07.000Z",
};
/** The November slot, released by a sync today. */
const NOVEMBER_RELEASE: FakeEvent = {
  id: "remittances-2026-12-10", slug: "worker-remittances", status: "released", event_date: "2026-12-10",
  actual_value: "$3.7B", observation_date: "2026-11-30", reference_period: "2026-11-01", previous_value: "$3.9B",
  updated_at: "2026-12-10T17:45:00.000Z",
};
const JOBS: Record<string, string> = {
  [SEPTEMBER_RELEASE.id]: "2026-11-10T06:40:00.000Z",
  [OCTOBER_RELEASE.id]: "2026-12-09T06:46:00.000Z",
  [NOVEMBER_RELEASE.id]: "2026-12-10T17:45:00.000Z",
};

function seed(events: FakeEvent[], jobs: Record<string, string> = JOBS) {
  db.events = events.map((e) => ({ ...e }));
  db.jobs = Object.entries(jobs)
    .filter(([id]) => events.some((e) => e.id === id && e.status === "released"))
    .map(([economic_event_id, created_at]) => ({ economic_event_id, created_at }));
}
const alertCalls = () => alerts.log.mock.calls.map((c) => c[0]);
const entryFor = (entries: Awaited<ReturnType<typeof verifyRecentReleases>>, id: string) => entries.find((e) => e.eventId === id);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(NOW));
  vi.stubEnv("NOTIFICATION_WORKER_SECRET", SECRET);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  alerts.log.mockClear();
  db.reader = "ok";
  db.rpcCalls = [];
  db.eventQueries = [];
  ledger[REMIT] = REMIT_LEDGER.map((r) => ({ ...r }));
  ledger[TBILL] = [];
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

// ── selection by release time (correction A) ─────────────────────────────────
describe("selection by the recorded release time", () => {
  it("1. a retitled historical release (remittances-2026-11-09, September 2026) does not generate a new alert", async () => {
    seed([SEPTEMBER_RELEASE]);
    const entries = await verifyRecentReleases();
    expect(entries).toEqual([]);
    expect(alerts.log).not.toHaveBeenCalled();
  });

  it("7. a metadata update does not make an old release look new: selection uses the release-time reader, never updated_at", async () => {
    seed([SEPTEMBER_RELEASE, NOVEMBER_RELEASE]);
    const entries = await verifyRecentReleases();
    expect(db.rpcCalls).toEqual([{ name: "read_recent_release_times", args: { p_internal_secret: SECRET, p_since: "2026-12-08T18:00:00.000Z" } }]);
    const filters = db.eventQueries.flat();
    expect(filters.some((f) => f.col === "updated_at")).toBe(false);
    expect(filters).toContainEqual({ op: "in", col: "id", val: [NOVEMBER_RELEASE.id] });
    expect(entries.map((e) => e.eventId)).toEqual([NOVEMBER_RELEASE.id]);
    expect(entries[0].selection).toBe("release-time");
  });

  it("6. a newly released event is still inspected (the November slot, released today)", async () => {
    seed([SEPTEMBER_RELEASE, OCTOBER_RELEASE, NOVEMBER_RELEASE]);
    const entries = await verifyRecentReleases();
    expect(entries.map((e) => e.eventId)).toEqual([NOVEMBER_RELEASE.id, OCTOBER_RELEASE.id]); // newest release first; September is outside 48 h
    expect(entryFor(entries, NOVEMBER_RELEASE.id)).toMatchObject({ status: "match" });
    expect(alerts.log).not.toHaveBeenCalled();
  });

  it("an event released and then set back to scheduled is not verified", async () => {
    seed([{ ...NOVEMBER_RELEASE, status: "scheduled" }]);
    db.jobs = [{ economic_event_id: NOVEMBER_RELEASE.id, created_at: JOBS[NOVEMBER_RELEASE.id] }];
    expect(await verifyRecentReleases()).toEqual([]);
  });

  it("with no release in the window it reads no events at all", async () => {
    seed([SEPTEMBER_RELEASE]);
    await verifyRecentReleases();
    expect(db.eventQueries).toEqual([]);
  });
});

// ── comparison with the event's own period (correction B) ───────────────────
describe("comparison with the event's own period", () => {
  it("2. remittances-2026-12-09 (October 2026, released inside the window) is compared with October, not the newest month", async () => {
    seed([OCTOBER_RELEASE]);
    const entries = await verifyRecentReleases();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ eventId: OCTOBER_RELEASE.id, status: "match" });
    expect(entries[0].detail).toContain("$3.9B");
    expect(alerts.log).not.toHaveBeenCalled();
  });

  it("3. a newer observation does not make an older release look mismatched (November $3.7B published after October's $3.9B)", async () => {
    seed([OCTOBER_RELEASE]);
    ledger[REMIT].push({ observationPeriod: "2026-12-31", value: 4100 });
    const entries = await verifyRecentReleases();
    expect(entries[0].status).toBe("match");
    expect(alerts.log).not.toHaveBeenCalled();
  });

  it("both known events, in the updated_at fallback (reader not yet applied): no alert, each matches its own month", async () => {
    db.reader = "missing";
    seed([SEPTEMBER_RELEASE, OCTOBER_RELEASE]);
    const entries = await verifyRecentReleases();
    expect(entries.map((e) => [e.eventId, e.status, e.selection])).toEqual([
      [SEPTEMBER_RELEASE.id, "match", "updated-at-fallback"],
      [OCTOBER_RELEASE.id, "match", "updated-at-fallback"],
    ]);
    expect(alerts.log).not.toHaveBeenCalled();
    expect(db.eventQueries.flat()).toContainEqual({ op: "gte", col: "updated_at", val: "2026-12-08T18:00:00.000Z" });
  });

  it("falls back as well when the secret is not configured, without sending an empty secret", async () => {
    vi.stubEnv("NOTIFICATION_WORKER_SECRET", "");
    seed([SEPTEMBER_RELEASE]);
    const entries = await verifyRecentReleases();
    expect(db.rpcCalls).toEqual([]);
    expect(entries.map((e) => e.status)).toEqual(["match"]);
  });
});

// ── genuine anomalies still alert (correction C) ────────────────────────────
describe("genuine anomalies still alert", () => {
  it("4. a genuinely wrong new value alerts (value), with the official figure for the same period", async () => {
    seed([{ ...NOVEMBER_RELEASE, actual_value: "$4.2B" }]);
    const entries = await verifyRecentReleases();
    expect(entries[0].status).toBe("mismatch");
    expect(alertCalls()).toEqual([
      expect.objectContaining({ mismatchType: "value", economicEventId: NOVEMBER_RELEASE.id, freshValue: "$3.7B", freshObservationDate: "2026-11-30" }),
    ]);
  });

  it("4b. a wrong value alerts in the updated_at fallback too", async () => {
    db.reader = "missing";
    seed([{ ...OCTOBER_RELEASE, actual_value: "$3.4B" }]);
    await verifyRecentReleases();
    expect(alertCalls()).toEqual([expect.objectContaining({ mismatchType: "value", freshValue: "$3.9B" })]);
  });

  it("4c. a source revision of the released month itself still alerts", async () => {
    seed([OCTOBER_RELEASE]);
    ledger[REMIT] = ledger[REMIT].map((r) => (r.observationPeriod === "2026-10-31" ? { ...r, value: 4012.4 } : r));
    await verifyRecentReleases();
    expect(alertCalls()).toEqual([expect.objectContaining({ mismatchType: "value", freshValue: "$4.0B" })]);
  });

  it("5. a genuinely wrong observation period alerts (period): October data released into the November slot", async () => {
    seed([{ ...NOVEMBER_RELEASE, observation_date: "2026-10-31", actual_value: "$3.9B" }]);
    const entries = await verifyRecentReleases();
    expect(entries[0].status).toBe("mismatch");
    expect(alertCalls()).toEqual([expect.objectContaining({ mismatchType: "period", economicEventId: NOVEMBER_RELEASE.id })]);
    expect(String(alertCalls()[0].detail)).toContain("not in the event's own reference period (2026-11)");
  });

  it("5b. data newer than the publication lag permits alerts (period)", async () => {
    seed([{ ...NOVEMBER_RELEASE, observation_date: "2026-12-31", reference_period: "2026-12-01" }]);
    await verifyRecentReleases();
    expect(alertCalls()).toEqual([expect.objectContaining({ mismatchType: "period" })]);
    expect(String(alertCalls()[0].detail)).toContain("newer than the publication lag permits");
  });

  it("5c. an unparseable observation date alerts (period)", async () => {
    seed([{ ...NOVEMBER_RELEASE, observation_date: "2026-11-31" }]);
    await verifyRecentReleases();
    expect(alertCalls()).toEqual([expect.objectContaining({ mismatchType: "period" })]);
  });

  it("8. the released period missing from a live source alerts (observation_date)", async () => {
    seed([NOVEMBER_RELEASE]);
    ledger[REMIT] = ledger[REMIT].filter((r) => r.observationPeriod !== "2026-11-30");
    await verifyRecentReleases();
    expect(alertCalls()).toEqual([expect.objectContaining({ mismatchType: "observation_date", freshObservationDate: "2026-10-31" })]);
  });

  it("8b. an unreadable ledger is unverifiable, never a mismatch", async () => {
    seed([NOVEMBER_RELEASE]);
    ledger[REMIT] = [];
    const entries = await verifyRecentReleases();
    expect(entries[0].status).toBe("unverifiable");
    expect(alerts.log).not.toHaveBeenCalled();
  });

  it("8c. as-needed series (T-bill auction): exact-date comparison, and both the value rule and the date-tolerance rule still alert", async () => {
    const auction: FakeEvent = {
      id: "tbill-3m-2026-12-09", slug: "treasury-bill-auction-3m", status: "released", event_date: "2026-12-09",
      actual_value: "9.99%", observation_date: "2026-12-09", reference_period: null, previous_value: "10.50%", updated_at: "2026-12-09T12:00:00.000Z",
    };
    ledger[TBILL] = [{ observationPeriod: "2026-11-25", value: 10.5 }, { observationPeriod: "2026-12-09", value: 10.4 }];
    seed([auction], { [auction.id]: "2026-12-09T12:00:00.000Z" });
    await verifyRecentReleases();
    expect(alertCalls()).toEqual([expect.objectContaining({ mismatchType: "value", freshValue: "10.40%", freshObservationDate: "2026-12-09" })]);

    alerts.log.mockClear();
    seed([{ ...auction, observation_date: "2026-11-25", actual_value: "10.50%" }], { [auction.id]: "2026-12-09T12:00:00.000Z" });
    await verifyRecentReleases();
    expect(alertCalls()).toEqual([expect.objectContaining({ mismatchType: "period" })]);
  });
});

// ── the pure pieces ──────────────────────────────────────────────────────────
describe("checkReleasedPeriod", () => {
  const monthlyLag1 = { cadence: "monthly" as const, lagMonths: 1 };
  it("accepts both relabelled remittances events (reference period agrees with the data)", () => {
    expect(checkReleasedPeriod(SEPTEMBER_RELEASE, monthlyLag1)).toEqual({ valid: true });
    expect(checkReleasedPeriod(OCTOBER_RELEASE, monthlyLag1)).toEqual({ valid: true });
    expect(checkReleasedPeriod(NOVEMBER_RELEASE, monthlyLag1)).toEqual({ valid: true });
  });
  it("keeps the full lag rule when no reference period anchors the event", () => {
    expect(checkReleasedPeriod({ ...SEPTEMBER_RELEASE, reference_period: null }, monthlyLag1).valid).toBe(false);
    expect(checkReleasedPeriod({ ...NOVEMBER_RELEASE, reference_period: null }, monthlyLag1).valid).toBe(true);
  });
  it("wraps the year for the newest permitted month", () => {
    const jan = { event_date: "2027-01-11", reference_period: "2026-12-01", observation_date: "2026-12-31" };
    expect(checkReleasedPeriod(jan, monthlyLag1)).toEqual({ valid: true });
    expect(checkReleasedPeriod({ ...jan, reference_period: "2027-01-01", observation_date: "2027-01-31" }, monthlyLag1).valid).toBe(false);
  });
  it("own period: reference month for monthly series, the exact date otherwise", () => {
    expect(ownPeriodOf(OCTOBER_RELEASE, monthlyLag1)).toEqual({ period: "2026-10-01", granularity: "month" });
    expect(ownPeriodOf({ observation_date: "2026-12-09", reference_period: null }, { cadence: "as-needed" })).toEqual({ period: "2026-12-09", granularity: "day" });
    expect(ownPeriodOf({ observation_date: null, reference_period: null }, monthlyLag1)).toBeNull();
  });
});

describe("getSbpIndicatorForPeriod", () => {
  it("formats a past month exactly as the KPI did when that month was the newest", async () => {
    await expect(getSbpIndicatorForPeriod("remittances", "2026-09-01", "month")).resolves.toEqual({ status: "found", kpiValue: "3.6", observationDate: "2026-09-30" });
    await expect(getSbpIndicatorForPeriod("remittances", "2026-11-01", "month")).resolves.toEqual({ status: "found", kpiValue: "3.7", observationDate: "2026-11-30" });
    await expect(getSbpIndicatorForPeriod("remittances", "2025-01-01", "month")).resolves.toEqual({ status: "missing", latestObservationDate: "2026-11-30" });
  });
});

// ── the proposed migration ──────────────────────────────────────────────────
describe("proposed 0065 read_recent_release_times", () => {
  const sql = fs.readFileSync(path.resolve("supabase/proposed/0065_read_recent_release_times.sql"), "utf8").replace(/\r\n/g, "\n");
  const code = sql.replace(/--[^\n]*/g, "");
  it("is secret-guarded with the NULL-safe form, security definer, empty search_path", () => {
    expect(code).toMatch(/if public\.check_internal_secret\('notification_worker', p_internal_secret\) is not true then/);
    expect(code).not.toMatch(/if\s+not\s+public\.check_internal_secret/i);
    expect(code).toMatch(/security definer\s+set search_path = ''/);
  });
  it("returns only the event id and the release time, from notification_jobs.created_at", () => {
    expect(code).toMatch(/returns table\(economic_event_id uuid, released_at timestamptz\)/);
    expect(code).toMatch(/select j\.economic_event_id, j\.created_at\s+from public\.notification_jobs j/);
  });
  it("is executable by anon only (revoked from PUBLIC, authenticated, service_role) and checks that itself", () => {
    expect(code).toMatch(/revoke all on function public\.read_recent_release_times\(text, timestamptz\) from public, anon, authenticated, service_role;/);
    expect(code).toMatch(/grant execute on function public\.read_recent_release_times\(text, timestamptz\) to anon;/);
    expect((code.match(/grant /g) ?? []).length).toBe(1);
    expect(code).toMatch(/has_function_privilege\('authenticated', fn, 'EXECUTE'\)/);
  });
  it("has a rollback that only drops the function", () => {
    const rb = fs.readFileSync(path.resolve("supabase/proposed/0065_read_recent_release_times_rollback.sql"), "utf8").replace(/--[^\n]*/g, "");
    expect(rb).toMatch(/drop function if exists public\.read_recent_release_times\(text, timestamptz\);/);
    expect(rb).not.toMatch(/\b(delete|update|insert|truncate)\b/i);
  });
});
