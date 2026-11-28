// Executes the PROPOSED 0056a/0056b migrations and their rollbacks against a throwaway in-memory PostgreSQL (PGlite: real Postgres compiled to WASM).
// No network, no Supabase project, no credentials: nothing here can reach Production.
//
//   npm install --no-save --ignore-scripts @electric-sql/pglite@0.5.15      (or set PGLITE_MODULE to a path where it is installed)
//   node supabase/proposed/verify-0055.mjs
//
// It recreates what matters of a Supabase project: the anon / authenticated / service_role roles, schema usage, and Supabase's DEFAULT PRIVILEGES that
// grant EXECUTE on every new function in `public` to those roles. It then loads the repository's OWN SQL for internal_secrets + check_internal_secret
// (0011), check_internal_secret's owner-only revoke (0054 A), and the snapshot table and functions (0018), and calls each function AS each role, the way
// PostgREST does (SET ROLE). Limits: no PostgREST/HTTP layer, no RLS policies beyond 0018's, and the function owner is the PGlite superuser.
import fs from "node:fs";
import path from "node:path";

const HERE = import.meta.dirname;
const MIG = path.resolve(HERE, "..", "migrations");
const read = (f) => fs.readFileSync(f, "utf8").replace(/\r\n/g, "\n");
const { PGlite } = await import(process.env.PGLITE_MODULE ?? "@electric-sql/pglite");
const db = new PGlite();

let pass = 0, fail = 0;
const check = (ok, msg) => { if (ok) pass++; else fail++; console.log(`${ok ? "  ok  " : "  FAIL"} ${msg}`); };
const SECRET = "test-worker-secret";
const KPI = '{"title":"Gold","value":"2,650.10","unit":"$/oz"}';

async function as(role, sql, params = []) {
  await db.exec(`set role ${role}`);
  try { return { rows: (await db.query(sql, params)).rows }; }
  catch (e) { return { code: e.code, error: e.message }; }
  finally { await db.exec("reset role"); }
}
const write = (role, secret, key = "gold", kpi = KPI, source = "test") =>
  as(role, "select public.write_market_fallback_snapshot($1, $2, $3::jsonb, $4)", [secret, key, kpi, source]);
const oldWrite = (role, key = "gold") => as(role, "select public.upsert_market_fallback_snapshot($1, $2::jsonb, 'junk')", [key, '{"value":"FAKE"}']);
const readAs = (role, key = "gold") => as(role, "select symbol_key, kpi_json->>'value' as value from public.get_market_fallback_snapshot($1)", [key]);
const exists = async (fn) => (await db.query("select to_regprocedure($1) is not null as e", [fn])).rows[0].e;

// ── a minimal Supabase-like project ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;`);
const s0011 = read(path.join(MIG, "0011_secure_worker_rpcs.sql"));
const table = s0011.match(/create table if not exists public\.internal_secrets[\s\S]*?\);\s*alter table public\.internal_secrets enable row level security;/)[0];
const helper = s0011.match(/create or replace function public\.check_internal_secret[\s\S]*?\$\$;/)[0];
await db.exec(table + "\n" + helper);
await db.exec("revoke all on function public.check_internal_secret(text, text) from public, anon, authenticated, service_role;"); // 0054 A
await db.exec(read(path.join(MIG, "0018_market_fallback_snapshots.sql")));
await db.exec(read(path.join(MIG, "0020_cron_run_log.sql"))); // a real existing caller of check_internal_secret, for finding S-1
await db.query("insert into public.internal_secrets (key, value) values ('notification_worker', $1)", [SECRET]);
const cronLog = (secret) => as("anon", "select public.log_cron_run($1, 'probe', now(), now(), 'success', 'probe')", [secret]);

console.log("before 0055 (today's state)");
check((await oldWrite("anon", "attacker-junk")).rows !== undefined, "the open writer: anon can write ANY key and ANY JSON (the vulnerability)");
await db.exec("delete from public.market_fallback_snapshots");

console.log("why the first proposal was not enough");
await db.exec("create function public.probe() returns int language sql as 'select 1'; revoke all on function public.probe() from public;");
check((await db.query("select has_function_privilege('service_role','public.probe()','EXECUTE') s, has_function_privilege('authenticated','public.probe()','EXECUTE') a")).rows[0].s === true,
  "Supabase default privileges: after `revoke all … from public`, service_role and authenticated STILL execute a new function (must be revoked by name)");
await db.exec("drop function public.probe()");

console.log("0056a (additive)");
await db.exec(read(path.join(HERE, "0056a_market_snapshot_secret_writer.sql")));
check((await write("anon", "wrong")).code === "42501", "anon with a wrong secret: refused (42501 unauthorized)");
check((await write("anon", null)).code === "42501", "anon with no secret: refused");
check((await db.query("select count(*)::int n from public.market_fallback_snapshots")).rows[0].n === 0, "…and nothing was written");
check((await write("authenticated", SECRET)).code === "42501", "authenticated, even WITH the secret: permission denied for the function");
check((await write("service_role", SECRET)).code === "42501", "service_role: permission denied (not granted, least privilege)");
check((await as("anon", "select public.check_internal_secret('notification_worker', $1)", [SECRET])).code === "42501", "anon cannot call check_internal_secret directly (no guessing oracle added)");
check((await write("anon", SECRET)).rows !== undefined, "anon WITH the secret (the cron route): writes");
const first = (await db.query("select captured_at from public.market_fallback_snapshots where symbol_key='gold'")).rows[0]?.captured_at;
await db.exec("select pg_sleep(0.02)");
await write("anon", SECRET);
const rows = (await db.query("select count(*)::int n, max(captured_at) t from public.market_fallback_snapshots where symbol_key='gold'")).rows[0];
check(rows.n === 1 && rows.t > first, "idempotent upsert: still one row per symbol, captured_at advanced");
check((await write("anon", SECRET, "attacker-junk")).code === "22023", "unknown symbol: refused (22023)");
check((await write("anon", SECRET, "gold", "[1,2]")).code === "22023", "a JSON array instead of an object: refused");
check((await write("anon", SECRET, "gold", JSON.stringify({ v: "x".repeat(17000) }))).code === "22023", "a JSON document over 16 KiB: refused");
check((await write("anon", SECRET, "gold", KPI, "")).code === "22023", "an empty source label: refused");
check((await readAs("anon")).rows?.[0]?.value === "2,650.10", "READ path: anon reads the snapshot (fallback unchanged)");
check((await readAs("authenticated")).rows?.[0]?.value === "2,650.10", "READ path: authenticated reads the snapshot");
check((await oldWrite("anon", "silver")).rows !== undefined, "phase 1 is additive: the old writer still works (Production keeps writing during rollout)");
await db.exec("delete from public.market_fallback_snapshots where symbol_key='silver'");

console.log("0056b (close the open writer)");
await db.exec(read(path.join(HERE, "0056b_revoke_legacy_market_snapshot_writer.sql")));
check((await oldWrite("anon")).code === "42501", "anon can no longer call the open writer");
check((await oldWrite("authenticated")).code === "42501", "authenticated can no longer call the open writer");
check((await db.query("select kpi_json->>'value' v from public.market_fallback_snapshots where symbol_key='gold'")).rows[0].v === "2,650.10", "…and the stored row was not overwritten");
check((await write("anon", SECRET)).rows !== undefined, "the authorised job still writes through the new function");
check((await readAs("anon")).rows?.[0]?.value === "2,650.10" && (await readAs("authenticated")).rows?.[0]?.value === "2,650.10", "READ path still works for anon and authenticated");

console.log("idempotency and rollback");
let rerun = true;
try { await db.exec(read(path.join(HERE, "0056a_market_snapshot_secret_writer.sql"))); await db.exec(read(path.join(HERE, "0056b_revoke_legacy_market_snapshot_writer.sql"))); } catch (e) { rerun = false; console.log("   ", e.message); await db.exec("rollback"); }
check(rerun, "re-running 0056a and 0056b succeeds and changes nothing");
check((await oldWrite("anon")).code === "42501" && (await write("authenticated", SECRET)).code === "42501", "…the grants are unchanged after the re-run");
await db.exec(read(path.join(HERE, "0056b_revoke_legacy_market_snapshot_writer_rollback.sql")));
check((await oldWrite("anon", "gold")).rows !== undefined, "rollback 0056b: the open writer works again for anon (exact 0018 state)");
await db.exec(read(path.join(HERE, "0056a_market_snapshot_secret_writer_rollback.sql")));
check(!(await exists("public.write_market_fallback_snapshot(text, text, jsonb, text)")), "rollback 0056a: the new function is gone");
check((await readAs("anon")).rows?.length === 1, "after both rollbacks the read path still works");

console.log("guard: 0056b refuses to run before 0056a");
let refused = false;
try { await db.exec(read(path.join(HERE, "0056b_revoke_legacy_market_snapshot_writer.sql"))); } catch (e) { refused = /apply 0056a first/.test(e.message); await db.exec("rollback"); }
check(refused, "0056b aborts (and rolls back) when 0056a is not applied");
check((await oldWrite("anon")).rows !== undefined, "…leaving the old grants exactly as they were");

console.log("finding S-1: a NULL secret passes check_internal_secret's callers (0011 helper)");
check((await db.query("select public.check_internal_secret('notification_worker', null) is null as n")).rows[0].n, "the 0011 helper returns NULL (not false) for a NULL secret");
check((await cronLog("wrong")).code === "P0001", "an existing caller (log_cron_run, 0020) refuses a WRONG secret");
check((await cronLog(null)).rows !== undefined, "…but ACCEPTS a NULL secret from anon (the defect, reproduced)");
await db.exec(read(path.join(HERE, "0056a_market_snapshot_secret_writer.sql")));
check((await write("anon", null)).code === "42501", "0056a is NULL-safe on its own (`is not true`), even before the helper fix");
console.log("0055 helper fix");
await db.exec(read(path.join(HERE, "0055_check_internal_secret_null_safe.sql")));
check((await db.query("select public.check_internal_secret('notification_worker', null) as r")).rows[0].r === false, "the helper now returns false for a NULL secret");
check((await cronLog(null)).code === "P0001", "log_cron_run now refuses a NULL secret (all callers fixed without touching them)");
check((await cronLog(SECRET)).rows !== undefined, "…and still accepts the correct secret");
check((await write("anon", SECRET)).rows !== undefined && (await write("anon", null)).code === "42501", "the snapshot writer: correct secret writes, NULL refused");
check((await as("anon", "select public.check_internal_secret('notification_worker', $1)", [SECRET])).code === "42501", "the helper is still owner-only");
let again = true;
try { await db.exec(read(path.join(HERE, "0055_check_internal_secret_null_safe.sql"))); } catch (e) { again = false; console.log("   ", e.message); await db.exec("rollback"); }
check(again, "re-running the helper fix succeeds");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
