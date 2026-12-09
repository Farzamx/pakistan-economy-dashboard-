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

  it("rollback restores the exact 0063 v2 definition; a second rollback is refused", async () => {
    await db.applySql(C_ROLLBACK);
    expect(await def()).toBe(v2Def);
    await expect(db.applySql(C_ROLLBACK)).rejects.toThrow(/not the 0063c version/);
    await db.query("rollback");
    await db.applySql(C); // leave the file's database as the other tests expect (order-independent)
  });
});
