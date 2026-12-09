// Database tests for 0063 v2 (sync_event_actual_checked + the legacy wrapper) against a real, throw-away local
// PostgreSQL 17 (see embeddedDb.ts). Includes true concurrency tests with separate connections.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { insertEvent, MONTHLY_SLUGS, ROLLBACK_0063, MIGRATION_0063, startLocalDb, TEST_SECRET, type LocalDb } from "./embeddedDb";

const FN = "public.sync_event_actual_checked(text, text, date, text, text)";
const LEGACY = "public.sync_event_actual(text, text, date, text, text)";

let db: LocalDb;
beforeAll(async () => {
  db = await startLocalDb({ apply0063: true, today: "2026-12-20" });
}, 180_000);
afterAll(async () => {
  await db?.stop();
});

async function checked(series: string, date: string, value: string, obs: string | null, client?: pg.Client) {
  const q = "select public.sync_event_actual_checked($1, $2, $3::date, $4, $5) as r";
  const res = client ? await client.query(q, [TEST_SECRET, series, date, value, obs]) : await db.query(q, [TEST_SECRET, series, date, value, obs]);
  return res.rows[0].r as { released: boolean; reason: string; [k: string]: unknown };
}
async function legacy(series: string, date: string, value: string, obs: string | null) {
  const r = await db.query("select public.sync_event_actual($1, $2, $3::date, $4, $5) as r", [TEST_SECRET, series, date, value, obs]);
  return r.rows[0].r as boolean;
}
async function eventRow(id: string) {
  return (await db.query("select * from public.economic_events where id = $1", [id])).rows[0];
}
async function jobsFor(id: string) {
  return Number((await db.query("select count(*) from public.notification_jobs where economic_event_id = $1", [id])).rows[0].count);
}
async function snapshot(series: string) {
  return (await db.query(
    `select e.slug, e.status, e.title, e.actual_value, e.reference_period::text, e.observation_date::text
       from public.economic_events e join public.economic_event_series s on s.id = e.series_id where s.slug = $1 order by e.event_date, e.slug`,
    [series],
  )).rows;
}
async function clearSeries(series: string) {
  await db.query("delete from public.economic_events where series_id = (select id from public.economic_event_series where slug = $1)", [series]);
}

describe("0063 migration: permissions, ownership, preconditions", () => {
  it("creates the checked function as SECURITY DEFINER, owner postgres, empty search_path, anon-only EXECUTE", async () => {
    for (const fn of [FN, LEGACY]) {
      const r = (await db.query(
        `select r.rolname as owner, p.prosecdef, p.proconfig,
                has_function_privilege('anon', $1, 'EXECUTE') as anon,
                has_function_privilege('authenticated', $1, 'EXECUTE') as authn,
                has_function_privilege('service_role', $1, 'EXECUTE') as svc,
                exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0) as public_grant,
                pg_get_function_identity_arguments(p.oid) as args, pg_get_function_result(p.oid) as result
           from pg_proc p join pg_roles r on r.oid = p.proowner where p.oid = to_regprocedure($1)`,
        [fn],
      )).rows[0];
      expect(r.owner).toBe("postgres");
      expect(r.prosecdef).toBe(true);
      expect(r.proconfig).toEqual(['search_path=""']);
      expect([r.anon, r.authn, r.svc, r.public_grant]).toEqual([true, false, false, false]);
      expect(r.args).toBe("p_internal_secret text, p_series_slug text, p_event_date date, p_actual_value text, p_observation_date text");
      expect(r.result).toBe(fn === FN ? "jsonb" : "boolean");
    }
    const overloads = await db.query("select count(*)::int as n from pg_proc where proname in ('sync_event_actual', 'sync_event_actual_checked')");
    expect(overloads.rows[0].n).toBe(2);
  });

  it("refuses to run twice (precondition) and leaves nothing half-applied", async () => {
    await expect(db.applySql(MIGRATION_0063)).rejects.toThrow(/already exists/);
    await db.query("rollback").catch(() => {});
    const r = await db.query("select count(*)::int as n from pg_proc where proname = 'sync_event_actual_checked'");
    expect(r.rows[0].n).toBe(1);
  });

  it("changes no table, column, index, trigger or policy (only the two functions)", async () => {
    const other = await startLocalDb({ apply0063: false });
    try {
      const shape = `
        select 'col:' || table_name || '.' || column_name || ':' || data_type || ':' || coalesce(column_default, '') from information_schema.columns where table_schema = 'public'
        union all select 'idx:' || indexname || ':' || indexdef from pg_indexes where schemaname = 'public'
        union all select 'trg:' || tgname || ':' || tgrelid::regclass::text from pg_trigger where not tgisinternal
        union all select 'pol:' || policyname || ':' || tablename from pg_policies where schemaname = 'public'
        union all select 'con:' || conname from pg_constraint where connamespace = 'public'::regnamespace
        union all select 'fn:' || p.oid::regprocedure::text || ':' || coalesce(array_to_string(p.proacl, ','), '') from pg_proc p where pronamespace = 'public'::regnamespace
        order by 1`;
      const before = (await other.query(shape)).rows.map((r) => Object.values(r)[0] as string);
      await other.applySql(MIGRATION_0063);
      const after = (await other.query(shape)).rows.map((r) => Object.values(r)[0] as string);
      const added = after.filter((x) => !before.includes(x));
      const removed = before.filter((x) => !after.includes(x));
      expect(removed).toEqual([]);
      expect(added).toEqual(["fn:sync_event_actual_checked(text,text,date,text,text):postgres=X/postgres,anon=X/postgres"]);
      // The legacy ACL is byte-identical to Production's: {postgres=X/postgres, anon=X/postgres}.
      expect(after).toContain("fn:sync_event_actual(text,text,date,text,text):postgres=X/postgres,anon=X/postgres");

      // Rollback restores the 0049 body (search_path=public), keeps the ACL, drops the checked function; 0063 re-applies cleanly.
      await other.applySql(ROLLBACK_0063);
      const rolled = (await other.query(shape)).rows.map((r) => Object.values(r)[0] as string);
      expect(rolled).toEqual(before);
      const cfg = await other.query("select proconfig from pg_proc where oid = to_regprocedure($1)", [LEGACY]);
      expect(cfg.rows[0].proconfig).toEqual(["search_path=public"]);
      await other.applySql(MIGRATION_0063);
      expect((await other.query(shape)).rows.map((r) => Object.values(r)[0] as string)).toEqual(after);
    } finally {
      await other.stop();
    }
  }, 180_000);

  it("refuses to apply when an unexpected sync_event_actual overload exists", async () => {
    const other = await startLocalDb({ apply0063: false });
    try {
      await other.query("create function public.sync_event_actual(text, text, date, text) returns boolean language sql as 'select false'");
      await expect(other.applySql(MIGRATION_0063)).rejects.toThrow(/expected exactly one sync_event_actual/);
      await other.query("rollback").catch(() => {});
      expect((await other.query("select to_regprocedure($1) as p", [FN])).rows[0].p).toBeNull();
    } finally {
      await other.stop();
    }
  }, 180_000);
});

describe("authorization (item: unauthorized)", () => {
  it("raises 'unauthorized' (42501) for a wrong or NULL secret, through both entry points, and changes nothing", async () => {
    await clearSeries("worker-remittances");
    const id = await insertEvent(db, { series: "worker-remittances", date: "2026-12-10", ref: "2026-11-01" });
    for (const secret of ["wrong", null, ""]) {
      for (const fn of ["sync_event_actual_checked", "sync_event_actual"]) {
        const err = await db
          .query(`select public.${fn}($1, 'worker-remittances', '2026-12-10', '3.2', '2026-11-01')`, [secret])
          .then(() => null, (e: { code?: string; message: string }) => e);
        expect(err?.code).toBe("42501");
        expect(err?.message).toBe("unauthorized");
        expect(err?.message).not.toContain(TEST_SECRET);
      }
    }
    expect((await eventRow(id)).status).toBe("scheduled");
    expect(await jobsFor(id)).toBe(0);
  });

  it("the authenticated and service_role API roles cannot execute either function at all", async () => {
    const c = await db.client();
    try {
      for (const role of ["authenticated", "service_role"]) {
        await c.query(`set role ${role}`);
        for (const fn of ["sync_event_actual_checked", "sync_event_actual"]) {
          const err = await c.query(`select public.${fn}($1, 'worker-remittances', '2026-12-10', '1', '2026-11-01')`, [TEST_SECRET]).then(() => null, (e) => e);
          expect(err?.code).toBe("42501");
          expect(String(err?.message)).toMatch(/permission denied for function/);
        }
        await c.query("reset role");
      }
      // anon with the right secret can (this is how the server calls it); anon without it cannot.
      await c.query("set role anon");
      const ok = await c.query("select public.sync_event_actual_checked($1, 'no-such-series', '2026-12-10', '1', null) as r", [TEST_SECRET]);
      expect(ok.rows[0].r.reason).toBe("series_not_found");
      // RLS still blocks direct writes by anon even with the legacy table grants.
      const upd = await c.query("update public.economic_events set status = 'released'");
      expect(upd.rowCount).toBe(0);
      await c.query("reset role");
    } finally {
      await c.end();
    }
  });
});

describe.each(MONTHLY_SLUGS)("monthly series %s — mandatory observation month", (series) => {
  const D = "2026-12-15";
  let id: string;
  beforeAll(async () => {
    await clearSeries(series);
    id = await insertEvent(db, { series, date: D, ref: "2026-11-01", title: "placeholder title" });
    await insertEvent(db, { series, date: "2026-12-18", status: "postponed", ref: "2026-11-01", slug: `${series}-pp` });
    await insertEvent(db, { series, date: "2026-12-19", status: "cancelled", ref: "2026-11-01", slug: `${series}-cx`, actual: "9.99" });
  });

  it.each([
    ["NULL", null, "missing_observation_date"],
    ["empty", "", "missing_observation_date"],
    ["blank", "   ", "missing_observation_date"],
    ["garbage", "not-a-date", "invalid_observation_date"],
    ["impossible day", "2026-11-31", "invalid_observation_date"],
    ["month 13", "2026-13-01", "invalid_observation_date"],
    ["wrong month (Sept = the 9 Dec defect)", "2026-09-01", "observation_month_mismatch"],
    ["wrong month (Oct)", "2026-10-31", "observation_month_mismatch"],
    ["future month", "2026-12-01", "observation_month_mismatch"],
    ["stale (>180 d)", "2026-05-01", "observation_too_stale"],
    ["future (>7 d)", "2027-01-15", "observation_in_future"],
  ])("refuses %s", async (_label, obs, reason) => {
    const before = await snapshot(series);
    const r = await checked(series, D, "1.23", obs);
    expect(r).toMatchObject({ released: false, reason, series_slug: series, event_date: D });
    expect(JSON.stringify(r)).not.toContain(TEST_SECRET);
    expect(await snapshot(series)).toEqual(before);
    expect(await jobsFor(id)).toBe(0);
  });

  it("refuses a mismatch with expected / actual periods in the reason", async () => {
    const r = await checked(series, D, "1.23", "2026-09-01");
    expect(r).toMatchObject({ expected_period: "2026-11", observation_period: "2026-09" });
  });

  it("refuses postponed, cancelled and unknown dates without touching them", async () => {
    expect(await checked(series, "2026-12-18", "1", "2026-11-01")).toMatchObject({ released: false, reason: "event_not_eligible", event_status: "postponed" });
    expect(await checked(series, "2026-12-19", "1", "2026-11-01")).toMatchObject({ released: false, reason: "event_not_eligible", event_status: "cancelled" });
    expect(await checked(series, "2026-12-01", "1", "2026-11-01")).toMatchObject({ released: false, reason: "event_not_found" });
  });

  it("releases the matching month once, restores the title, creates exactly one notification job and the next occurrence", async () => {
    const r = await checked(series, D, "1.23", "2026-11-30");
    expect(r).toMatchObject({ released: true, reason: "released", observation_period: "2026-11" });
    const row = await eventRow(id);
    expect(row.status).toBe("released");
    expect(row.actual_value).toBe("1.23");
    expect(row.title).toMatch(/\(November 2026\)$/);
    expect((await snapshot(series)).find((e) => e.status === "released")).toMatchObject({ reference_period: "2026-11-01", observation_date: "2026-11-30" });
    expect(await jobsFor(id)).toBe(1);
    const next = (await snapshot(series)).filter((e) => e.status === "scheduled");
    expect(next).toHaveLength(1);
    expect(next[0].reference_period).toBe("2026-12-01");
    expect(next[0].title).toMatch(/\(December 2026\)$/);
  });

  it("refuses the same event again (already released) and the same month on another event (duplicate)", async () => {
    expect(await checked(series, D, "1.23", "2026-11-30")).toMatchObject({ released: false, reason: "event_not_eligible", event_status: "released" });
    // A second scheduled row for November (e.g. a gap-detector orphan without reference_period)
    const orphan = await insertEvent(db, { series, date: "2026-12-17", ref: null, slug: `${series}-orphan` });
    expect(await checked(series, "2026-12-17", "1.23", "2026-11-15")).toMatchObject({ released: false, reason: "observation_already_released", observation_period: "2026-11" });
    expect((await eventRow(orphan)).status).toBe("scheduled");
    expect(await jobsFor(orphan)).toBe(0);
    // the postponed and cancelled rows were never released and the cancelled value is kept
    const all = await snapshot(series);
    expect(all.find((e) => e.slug === `${series}-pp`)?.status).toBe("postponed");
    expect(all.find((e) => e.slug === `${series}-cx`)).toMatchObject({ status: "cancelled", actual_value: "9.99" });
    expect(all.filter((e) => e.status === "released")).toHaveLength(1);
  });

  it("the legacy wrapper returns false for every refusal and true for a release", async () => {
    await clearSeries(series);
    const a = await insertEvent(db, { series, date: D, ref: "2026-11-01" });
    expect(await legacy(series, D, "1", null)).toBe(false);
    expect(await legacy(series, D, "1", "2026-09-01")).toBe(false);
    expect(await legacy(series, D, "1", "2026-11-03")).toBe(true);
    expect(await legacy(series, D, "1", "2026-11-03")).toBe(false);
    expect(await jobsFor(a)).toBe(1);
  });
});

describe("legacy wrapper keeps raising where 0049 raised", () => {
  it.each([
    ["not-a-date", /not a valid date/],
    ["2026-05-01", /too stale/],
    ["2027-01-15", /in the future/],
  ])("observation %s raises", async (obs, msg) => {
    await clearSeries("cpi-inflation-release");
    await insertEvent(db, { series: "cpi-inflation-release", date: "2026-12-15", ref: "2026-11-01" });
    await expect(legacy("cpi-inflation-release", "2026-12-15", "1", obs)).rejects.toThrow(msg);
  });
});

describe("non-monthly series keep their current behaviour", () => {
  it("SPI (weekly) releases with a NULL observation date, as before", async () => {
    await clearSeries("spi-weekly-inflation-release");
    const id = await insertEvent(db, { series: "spi-weekly-inflation-release", date: "2026-12-18" });
    expect(await checked("spi-weekly-inflation-release", "2026-12-18", "0.4", null)).toMatchObject({ released: true, observation_period: null });
    expect((await eventRow(id)).title).toBe("SPI Weekly Inflation Release");
    expect(await jobsFor(id)).toBe(1);
    const next = (await snapshot("spi-weekly-inflation-release")).filter((e) => e.status === "scheduled");
    expect(next.map((e) => e.slug)).toEqual(["spi-2026-12-25"]);
  });

  it("weekly FX reserves release with an observation date, keep their title and ignore the month rules", async () => {
    await clearSeries("sbp-foreign-exchange-reserves");
    const a = await insertEvent(db, { series: "sbp-foreign-exchange-reserves", date: "2026-12-11" });
    const b = await insertEvent(db, { series: "sbp-foreign-exchange-reserves", date: "2026-12-19", slug: "fx-b" });
    expect(await checked("sbp-foreign-exchange-reserves", "2026-12-11", "14.6", "2026-12-05")).toMatchObject({ released: true });
    // same month again on the next week: allowed for a weekly series
    expect(await checked("sbp-foreign-exchange-reserves", "2026-12-19", "14.7", "2026-12-12")).toMatchObject({ released: true });
    expect((await eventRow(a)).title).toBe("SBP Foreign Exchange Reserves (Weekly)");
    expect(await jobsFor(a)).toBe(1);
    expect(await jobsFor(b)).toBe(1);
    // the stale / future / invalid checks still apply
    expect(await checked("sbp-foreign-exchange-reserves", "2026-12-26", "1", "2026-01-01")).toMatchObject({ reason: "observation_too_stale" });
    expect(await checked("sbp-foreign-exchange-reserves", "2026-12-26", "1", "")).toMatchObject({ reason: "invalid_observation_date" });
  });

  it("an unknown series is a structured refusal, not an exception", async () => {
    expect(await checked("no-such-series", "2026-12-10", "1", null)).toMatchObject({ released: false, reason: "series_not_found" });
  });
});

describe("per-series locking — real concurrent connections", () => {
  async function waitUntilBlocked(pid: number) {
    for (let i = 0; i < 100; i++) {
      const r = await db.query("select wait_event_type, wait_event from pg_stat_activity where pid = $1", [pid]);
      if (r.rows[0]?.wait_event_type === "Lock") return r.rows[0].wait_event as string;
      await new Promise((res) => setTimeout(res, 50));
    }
    throw new Error("second session never blocked");
  }

  it("same event, two sessions: the second waits for the first and then refuses (concurrent_duplicate); one job", async () => {
    await clearSeries("current-account-balance");
    const id = await insertEvent(db, { series: "current-account-balance", date: "2026-12-16", ref: "2026-11-01" });
    const [a, b] = [await db.client(), await db.client()];
    try {
      await a.query("begin");
      expect(await checked("current-account-balance", "2026-12-16", "-0.3", "2026-11-01", a)).toMatchObject({ released: true });
      const bPid = (await b.query("select pg_backend_pid() as p")).rows[0].p as number;
      const pending = checked("current-account-balance", "2026-12-16", "-0.3", "2026-11-01", b);
      expect(await waitUntilBlocked(bPid)).toBe("advisory");
      await a.query("commit");
      expect(await pending).toMatchObject({ released: false, reason: "concurrent_duplicate", event_status: "released" });
      expect(await jobsFor(id)).toBe(1);
    } finally {
      await a.end();
      await b.end();
    }
  });

  it("two DIFFERENT events for the same month (the 15 Jan duplicate shape): the second refuses after the first commits", async () => {
    await clearSeries("worker-remittances");
    const first = await insertEvent(db, { series: "worker-remittances", date: "2026-12-10", ref: "2026-11-01" });
    const orphan = await insertEvent(db, { series: "worker-remittances", date: "2026-12-14", ref: null, slug: "remittances-orphan" });
    const [a, b] = [await db.client(), await db.client()];
    try {
      await a.query("begin");
      expect(await checked("worker-remittances", "2026-12-10", "3.1", "2026-11-01", a)).toMatchObject({ released: true });
      const bPid = (await b.query("select pg_backend_pid() as p")).rows[0].p as number;
      const pending = checked("worker-remittances", "2026-12-14", "3.1", "2026-11-01", b);
      await waitUntilBlocked(bPid);
      await a.query("commit");
      expect(await pending).toMatchObject({ released: false, reason: "concurrent_duplicate", observation_period: "2026-11" });
      expect(await jobsFor(first)).toBe(1);
      expect(await jobsFor(orphan)).toBe(0);
      expect((await eventRow(orphan)).status).toBe("scheduled");
    } finally {
      await a.end();
      await b.end();
    }
  });

  it("if the first transaction rolls back, the waiting one releases (no lost release)", async () => {
    await clearSeries("trade-balance");
    const id = await insertEvent(db, { series: "trade-balance", date: "2026-12-15", ref: "2026-11-01" });
    const [a, b] = [await db.client(), await db.client()];
    try {
      await a.query("begin");
      await checked("trade-balance", "2026-12-15", "-2.1", "2026-11-01", a);
      const bPid = (await b.query("select pg_backend_pid() as p")).rows[0].p as number;
      const pending = checked("trade-balance", "2026-12-15", "-2.1", "2026-11-01", b);
      await waitUntilBlocked(bPid);
      await a.query("rollback");
      expect(await pending).toMatchObject({ released: true });
      expect(await jobsFor(id)).toBe(1);
    } finally {
      await a.end();
      await b.end();
    }
  });

  it("an independent series is not blocked while another series' release is in flight (no global lock)", async () => {
    await clearSeries("current-account-balance");
    await clearSeries("exports-release");
    await insertEvent(db, { series: "current-account-balance", date: "2026-12-16", ref: "2026-11-01" });
    const ex = await insertEvent(db, { series: "exports-release", date: "2026-12-15", ref: "2026-11-01" });
    const [a, b] = [await db.client(), await db.client()];
    try {
      await a.query("begin");
      await checked("current-account-balance", "2026-12-16", "-0.3", "2026-11-01", a);
      await b.query("set lock_timeout = '1s'");
      const t0 = Date.now();
      expect(await checked("exports-release", "2026-12-15", "2.9", "2026-11-01", b)).toMatchObject({ released: true });
      expect(Date.now() - t0).toBeLessThan(1000);
      expect(await jobsFor(ex)).toBe(1);
      await a.query("commit");
    } finally {
      await a.end();
      await b.end();
    }
  });

  it("stress: 8 sessions × 8 series at once — exactly one release per series, one job each, no deadlock or error", async () => {
    for (const s of MONTHLY_SLUGS) {
      await clearSeries(s);
      await insertEvent(db, { series: s, date: "2026-12-15", ref: "2026-11-01" });
      await insertEvent(db, { series: s, date: "2026-12-17", ref: null, slug: `${s}-dup` });
    }
    const clients = await Promise.all(Array.from({ length: 8 }, () => db.client()));
    try {
      const calls = clients.flatMap((c, i) =>
        MONTHLY_SLUGS.map((s) => checked(s, i % 2 ? "2026-12-17" : "2026-12-15", "1.0", "2026-11-10", c)),
      );
      const results = await Promise.all(calls);
      for (const s of MONTHLY_SLUGS) {
        const mine = results.filter((r) => r.series_slug === s);
        expect(mine.filter((r) => r.released)).toHaveLength(1);
        for (const r of mine.filter((x) => !x.released)) {
          expect(["concurrent_duplicate", "observation_already_released", "event_not_eligible"]).toContain(r.reason);
        }
      }
      const jobs = await db.query(
        `select s.slug, count(j.id)::int as n from public.economic_event_series s
           left join public.economic_events e on e.series_id = s.id
           left join public.notification_jobs j on j.economic_event_id = e.id
          where s.slug = any($1) and e.event_date in ('2026-12-15', '2026-12-17') group by s.slug`,
        [MONTHLY_SLUGS],
      );
      for (const r of jobs.rows) expect(r.n).toBe(1);
    } finally {
      await Promise.all(clients.map((c) => c.end()));
    }
  }, 60_000);
});
