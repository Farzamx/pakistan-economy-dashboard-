// PROPOSED 0063c (bounded wait on the per-series release lock -> 'lock_busy'), tested on a throw-away local PostgreSQL only.
// Session settings mirror Supabase: the anon API role's statement_timeout (3 s) and the authenticator's lock_timeout (8 s).
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { insertEvent, MIGRATION_0063, startLocalDb, TEST_SECRET, type LocalDb } from "./embeddedDb";
import { classifyRpcError, nonReleaseResult, releaseEventActual } from "../automation/releaseEventActual";

const PROPOSED = path.dirname(MIGRATION_0063);
const C = path.join(PROPOSED, "0063c_release_lock_busy.sql");
const C_ROLLBACK = path.join(PROPOSED, "0063c_release_lock_busy_rollback.sql");
const FN = "public.sync_event_actual_checked(text, text, date, text, text)";
const SERIES = "worker-remittances";

let db: LocalDb;
let caller: pg.Client;
let holder: pg.Client;
let v2Def: string;
const def = async () => (await db.query(`select pg_get_functiondef(to_regprocedure($1)) d`, [FN])).rows[0].d as string;
const call = (c: pg.Client, date: string, obs: string) =>
  c.query(`select public.sync_event_actual_checked($1, $2, $3::date, 'X', $4) r`, [TEST_SECRET, SERIES, date, obs]).then((r) => r.rows[0].r as Record<string, unknown>);
const sid = async () => (await db.query("select id::text from public.economic_event_series where slug = $1", [SERIES])).rows[0].id as string;

beforeAll(async () => {
  db = await startLocalDb({ apply0063: true, today: "2026-12-20" });
  v2Def = await def();
  await db.applySql(C);
  caller = await db.client();
  holder = await db.client();
  await caller.query("set statement_timeout = '3s'; set lock_timeout = '8s'");
}, 120_000);
afterAll(async () => {
  await caller?.end().catch(() => {});
  await holder?.end().catch(() => {});
  await db?.stop();
});
beforeEach(async () => {
  await db.query("truncate public.economic_events cascade");
  await holder.query("select pg_advisory_unlock_all()");
});

describe("0063c (proposed)", () => {
  it("changes only the lock block; refuses a second apply", async () => {
    const c = await def();
    expect(c).not.toBe(v2Def);
    expect(c).toContain("'lock_busy'");
    // removing the 0063c lines and the extra variable gives back the v2 definition
    const strip = (s: string) => s.replace(/\s+/g, " ");
    const back = c
      .replace(/\n\s*v_lock_timeout\s+text;/, "")
      .replace(/\n\s*-- 0063c:[^\n]*\n[^\n]*\n\s*v_lock_timeout := [^\n]*\n\s*perform pg_catalog\.set_config\('lock_timeout', '1500ms', true\);\n\s*begin\n(\s*perform pg_catalog\.pg_advisory_xact_lock[^\n]*\n)\s*exception when lock_not_available then\n[^\n]*\n[^\n]*\n\s*end;\n\s*perform pg_catalog\.set_config\('lock_timeout', v_lock_timeout, true\);/, "\n$1");
    expect(strip(back)).toBe(strip(v2Def));
    await expect(db.applySql(C)).rejects.toThrow(/already applied/);
    await db.query("rollback"); // the script opened a transaction that the refusal aborted
  });

  it("contention: returns lock_busy within ~1.5 s (before the 3 s statement timeout), writes nothing, restores lock_timeout", async () => {
    await insertEvent(db, { series: SERIES, date: "2026-12-10", ref: "2026-11-01" });
    await holder.query("select pg_advisory_lock(hashtext('public.sync_event_actual'), hashtext($1))", [await sid()]);
    const t0 = Date.now();
    const r = await call(caller, "2026-12-10", "2026-11-30");
    const ms = Date.now() - t0;
    await holder.query("select pg_advisory_unlock_all()");
    expect(r).toMatchObject({ released: false, reason: "lock_busy" });
    expect(ms).toBeGreaterThanOrEqual(1400);
    expect(ms).toBeLessThan(2900);
    expect((await caller.query("show lock_timeout")).rows[0].lock_timeout).toBe("8s");
    const ev = (await db.query("select status, actual_value from public.economic_events")).rows[0];
    expect(ev).toEqual({ status: "scheduled", actual_value: null });
    expect((await db.query("select count(*)::int n from public.notification_jobs")).rows[0].n).toBe(0);
    // the next attempt, lock free, releases once
    expect(await call(caller, "2026-12-10", "2026-11-30")).toMatchObject({ released: true });
    expect((await db.query("select count(*)::int n from public.notification_jobs")).rows[0].n).toBe(1);
  });

  it("a short wait still ends in concurrent_duplicate (the v2 semantics are kept)", async () => {
    await insertEvent(db, { series: SERIES, date: "2026-12-10", ref: "2026-11-01" });
    await insertEvent(db, { series: SERIES, date: "2026-12-11", ref: "2026-11-01" });
    await holder.query("begin");
    expect(await call(holder, "2026-12-10", "2026-11-30")).toMatchObject({ released: true }); // holds the series lock until commit
    const pending = call(caller, "2026-12-11", "2026-11-15");
    await new Promise((r) => setTimeout(r, 400));
    await holder.query("commit");
    expect(await pending).toMatchObject({ released: false, reason: "concurrent_duplicate" });
    expect((await db.query("select count(*)::int n from public.notification_jobs")).rows[0].n).toBe(1);
  });

  it("the legacy wrapper answers false (no exception) on lock_busy", async () => {
    await insertEvent(db, { series: SERIES, date: "2026-12-10", ref: "2026-11-01" });
    await holder.query("select pg_advisory_lock(hashtext('public.sync_event_actual'), hashtext($1))", [await sid()]);
    const r = await caller.query(`select public.sync_event_actual($1, $2, '2026-12-10'::date, 'X', '2026-11-30') r`, [TEST_SECRET, SERIES]);
    await holder.query("select pg_advisory_unlock_all()");
    expect(r.rows[0].r).toBe(false);
  });

  it("Patch v3 maps the answer to the deferred status", async () => {
    await insertEvent(db, { series: SERIES, date: "2026-12-10", ref: "2026-11-01" });
    await holder.query("select pg_advisory_lock(hashtext('public.sync_event_actual'), hashtext($1))", [await sid()]);
    const rpc = async (fn: string, a: Record<string, unknown>) => {
      try {
        const k = Object.keys(a);
        const r = await caller.query(`select public.${fn}(${k.map((x, i) => `${x} => $${i + 1}`).join(", ")}) r`, k.map((x) => a[x]));
        return { data: r.rows[0].r, error: null };
      } catch (e) {
        return { data: null, error: e as { code?: string; message: string } };
      }
    };
    const o = await releaseEventActual({ rpc } as never, { p_internal_secret: TEST_SECRET, p_series_slug: SERIES, p_event_date: "2026-12-10", p_actual_value: "X", p_observation_date: "2026-11-30" });
    await holder.query("select pg_advisory_unlock_all()");
    expect(o).toEqual({ kind: "refused", reason: "lock_busy" });
    if (o.kind !== "refused") throw new Error("unreachable");
    expect(nonReleaseResult(o, "2026-12-10", SERIES)).toMatchObject({ status: "skipped-lock-busy", outcomeClass: "lock_busy" });
    // without 0063c the same contention is a 57014 statement timeout, which Patch v3 reports as a database timeout
    expect(classifyRpcError({ code: "57014", message: "canceling statement due to statement timeout" })).toMatchObject({ kind: "error", reason: "database_timeout" });
  });

  it("normal release: no contention, one job, session lock_timeout untouched", async () => {
    await insertEvent(db, { series: SERIES, date: "2026-12-10", ref: "2026-11-01" });
    const t0 = Date.now();
    expect(await call(caller, "2026-12-10", "2026-11-30")).toMatchObject({ released: true, observation_period: "2026-11" });
    expect(Date.now() - t0).toBeLessThan(1000);
    expect((await caller.query("show lock_timeout")).rows[0].lock_timeout).toBe("8s");
    expect((await db.query("select count(*)::int n from public.notification_jobs")).rows[0].n).toBe(1);
  });

  it("per-series isolation: a held lock on one series does not delay another series", async () => {
    await insertEvent(db, { series: "current-account-balance", date: "2026-12-16", ref: "2026-11-01" });
    await holder.query("select pg_advisory_lock(hashtext('public.sync_event_actual'), hashtext($1))", [await sid()]); // remittances
    const t0 = Date.now();
    const r = await caller.query(`select public.sync_event_actual_checked($1, 'current-account-balance', '2026-12-16'::date, 'X', '2026-11-30') r`, [TEST_SECRET]);
    const ms = Date.now() - t0;
    await holder.query("select pg_advisory_unlock_all()");
    expect(r.rows[0].r).toMatchObject({ released: true });
    expect(ms).toBeLessThan(1000);
  });

  it("duplicate protection is unchanged: same month on another event, and the same event again", async () => {
    await insertEvent(db, { series: SERIES, date: "2026-12-10", ref: "2026-11-01" });
    await insertEvent(db, { series: SERIES, date: "2026-12-11", ref: "2026-11-01" });
    expect(await call(caller, "2026-12-10", "2026-11-30")).toMatchObject({ released: true });
    expect(await call(caller, "2026-12-11", "2026-11-30")).toMatchObject({ released: false, reason: "observation_already_released" });
    expect(await call(caller, "2026-12-10", "2026-11-30")).toMatchObject({ released: false, reason: "event_not_eligible" });
    expect((await db.query("select count(*)::int n from public.notification_jobs")).rows[0].n).toBe(1);
  });

  const failing = async (body: string, run: () => Promise<unknown>) => {
    await db.query(`create function public._t_fail() returns trigger language plpgsql as $f$ begin ${body} return new; end $f$;
      create trigger _t_fail before update on public.economic_events for each row execute function public._t_fail();`);
    try {
      return await run().then(() => null, (e: { code?: string; message: string }) => e);
    } finally {
      await db.query("drop trigger _t_fail on public.economic_events; drop function public._t_fail()");
    }
  };

  it("a slow statement that is NOT lock contention stays a database timeout (never lock_busy); nothing written", async () => {
    await insertEvent(db, { series: SERIES, date: "2026-12-10", ref: "2026-11-01" });
    await caller.query("set statement_timeout = '1s'");
    const e = await failing("perform pg_sleep(2);", () => call(caller, "2026-12-10", "2026-11-30"));
    await caller.query("set statement_timeout = '3s'");
    expect(e?.code).toBe("57014");
    expect(classifyRpcError(e!)).toMatchObject({ kind: "error", reason: "database_timeout", timeoutKind: "statement" });
    expect((await db.query("select status, actual_value from public.economic_events")).rows[0]).toEqual({ status: "scheduled", actual_value: null });
    expect((await db.query("select count(*)::int n from public.notification_jobs")).rows[0].n).toBe(0);
  });

  it("an unexpected database error is a visible database_error (never lock_busy); nothing written", async () => {
    await insertEvent(db, { series: SERIES, date: "2026-12-10", ref: "2026-11-01" });
    const e = await failing("raise exception 'simulated failure' using errcode = 'XX000';", () => call(caller, "2026-12-10", "2026-11-30"));
    expect(e?.code).toBe("XX000");
    expect(classifyRpcError(e!)).toMatchObject({ kind: "error", reason: "database_error", code: "XX000" });
    expect((await db.query("select status from public.economic_events")).rows[0].status).toBe("scheduled");
    expect((await db.query("select count(*)::int n from public.notification_jobs")).rows[0].n).toBe(0);
  });

  it("a row lock held WITHOUT the series lock is not reported as lock_busy (the bound covers only the series lock)", async () => {
    await insertEvent(db, { series: SERIES, date: "2026-12-10", ref: "2026-11-01" });
    await holder.query("begin; select id from public.economic_events for update");
    const e = await call(caller, "2026-12-10", "2026-11-30").then(() => null, (x: { code?: string }) => x);
    await holder.query("rollback");
    expect(e?.code).toBe("57014"); // statement_timeout 3 s fires before the 8 s lock_timeout, as on Supabase
    expect((await db.query("select status from public.economic_events")).rows[0].status).toBe("scheduled");
  });

  it("all eight monthly series: lock_busy, then every 0063 v2 guard, then one release and one duplicate refusal", async () => {
    const monthly = ["cpi-inflation-release", "core-inflation-release", "exports-release", "imports-release", "trade-balance",
      "large-scale-manufacturing-lsm-growth", "current-account-balance", "worker-remittances"];
    for (const s of monthly) {
      await insertEvent(db, { series: s, date: "2026-12-10", ref: "2026-11-01" });
      const c = (obs: string | null) => caller.query(`select public.sync_event_actual_checked($1, $2, '2026-12-10'::date, 'V', $3) r`, [TEST_SECRET, s, obs]).then((r) => r.rows[0].r);
      const id = (await db.query("select id::text from public.economic_event_series where slug = $1", [s])).rows[0].id;
      await holder.query("select pg_advisory_lock(hashtext('public.sync_event_actual'), hashtext($1))", [id]);
      expect(await c("2026-11-30"), s).toMatchObject({ reason: "lock_busy" });
      await holder.query("select pg_advisory_unlock_all()");
      expect(await c(null), s).toMatchObject({ reason: "missing_observation_date" });
      expect(await c("2026-13-45"), s).toMatchObject({ reason: "invalid_observation_date" });
      expect(await c("2026-05-31"), s).toMatchObject({ reason: "observation_too_stale" });
      expect(await c("2027-01-31"), s).toMatchObject({ reason: "observation_in_future" });
      expect(await c("2026-10-31"), s).toMatchObject({ reason: "observation_month_mismatch" });
      expect(await c("2026-11-30"), s).toMatchObject({ released: true });
      expect(await c("2026-11-30"), s).toMatchObject({ released: false, reason: "event_not_eligible" });
    }
    const jobs = (await db.query("select count(*)::int n from public.notification_jobs")).rows[0].n;
    expect(jobs).toBe(8);
  }, 60_000);

  it("refuses to apply over a body that is not exactly 0063 v2, and to roll back a hand-edited 0063c body", async () => {
    const drift = async () => {
      const d = await def();
      await db.query(d.replace(/\nbegin\n/, "\nbegin\n  -- hand edit\n"));
    };
    await db.applySql(C_ROLLBACK); // back to v2
    const v2 = await def();
    await drift();
    await expect(db.applySql(C)).rejects.toThrow(/not the expected 0063 v2 body/);
    await db.query("rollback");
    await db.query(v2);
    await db.applySql(C);
    const c = await def();
    await drift();
    await expect(db.applySql(C_ROLLBACK)).rejects.toThrow(/not the exact 0063c body/);
    await db.query("rollback");
    await db.query(c); // the reviewed 0063c body again
    expect(await def()).toBe(c);
  });

  it("rollback restores the exact 0063 v2 definition; a second rollback is refused", async () => {
    await db.applySql(C_ROLLBACK);
    expect(await def()).toBe(v2Def);
    await expect(db.applySql(C_ROLLBACK)).rejects.toThrow(/not the 0063c version/);
    await db.query("rollback");
    await db.applySql(C); // leave the file's database as the other tests expect (order-independent)
  });
});
