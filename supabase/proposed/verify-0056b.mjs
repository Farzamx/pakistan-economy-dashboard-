// Executes 0056b, its rollback and the three permission tests (0056b_test_*.sql) against a throwaway in-memory PostgreSQL (PGlite). No network, no
// Supabase project, no credentials: nothing here can reach any real database.
//
//   npm install --no-save --ignore-scripts @electric-sql/pglite@0.5.15      (or set PGLITE_MODULE to a path where it is installed)
//   node supabase/proposed/verify-0056b.mjs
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
const OLD = "public.upsert_market_fallback_snapshot(text, jsonb, text)";

async function runFile(name) {
  try { await db.exec(read(path.join(HERE, name))); return { ok: true }; }
  catch (e) { await db.exec("rollback"); return { ok: false, error: e.message }; }
}
const test = (who) => runFile(`0056b_test_${who}.sql`);
const can = async (role) => (await db.query("select has_function_privilege($1, $2, 'EXECUTE') as x", [role, OLD])).rows[0].x;
const rows = async () => JSON.stringify((await db.query("select * from public.market_fallback_snapshots order by symbol_key")).rows);

// ── a minimal Supabase-like project, with Supabase's default privileges ──
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;`);
const s0011 = read(path.join(MIG, "0011_secure_worker_rpcs.sql"));
await db.exec(s0011.match(/create table if not exists public\.internal_secrets[\s\S]*?\);\s*alter table public\.internal_secrets enable row level security;/)[0]);
await db.exec(s0011.match(/create or replace function public\.check_internal_secret[\s\S]*?\$\$;/)[0]);
await db.exec("revoke all on function public.check_internal_secret(text, text) from public, anon, authenticated, service_role;");
await db.query("insert into public.internal_secrets (key, value) values ('notification_worker', $1)", [SECRET]);
await db.exec(read(path.join(MIG, "0055_check_internal_secret_null_safe.sql")));
await db.exec(read(path.join(MIG, "0018_market_fallback_snapshots.sql")));

console.log("guard");
const early = await runFile("0056b_revoke_legacy_market_snapshot_writer.sql");
check(!early.ok && /apply 0056a first/.test(early.error), "0056b refuses to run before 0056a");
check(await can("anon"), "and changes nothing");

console.log("before 0056b (Production today: 0056a applied)");
await db.exec(read(path.join(HERE, "0056a_market_snapshot_secret_writer.sql")));
await db.query("select public.write_market_fallback_snapshot($1, 'gold', '{\"value\":\"1\"}'::jsonb, 'seed')", [SECRET]);
const seeded = await rows();
let r = await test("anon");
check(!r.ok && /FAIL: anon still holds EXECUTE/.test(r.error), "anon test fails: the weakness is present");
r = await test("authenticated");
check(!r.ok && /FAIL: authenticated still holds EXECUTE/.test(r.error), "authenticated test fails");
check((await test("trusted")).ok, "trusted test passes");

console.log("after 0056b");
check((await runFile("0056b_revoke_legacy_market_snapshot_writer.sql")).ok, "0056b applies");
for (const who of ["anon", "authenticated", "trusted"]) { r = await test(who); check(r.ok, `${who} test passes${r.ok ? "" : `: ${r.error}`}`); }
check(!(await can("anon")) && !(await can("authenticated")), "anon and authenticated lost EXECUTE on the old writer");
check(await can("service_role"), "service_role is unchanged (0056b does not touch it)");
check(await rows() === seeded, "the three tests left every row exactly as it was");
check((await runFile("0056b_revoke_legacy_market_snapshot_writer.sql")).ok, "running 0056b twice is harmless");

console.log("rollback");
check((await runFile("0056b_revoke_legacy_market_snapshot_writer_rollback.sql")).ok, "rollback applies");
check((await can("anon")) && (await can("authenticated")), "anon and authenticated hold EXECUTE again (the weakness is back, as documented)");
check(!(await test("anon")).ok, "anon test fails again");
check((await runFile("0056b_revoke_legacy_market_snapshot_writer.sql")).ok && (await test("anon")).ok, "0056b can be re-applied");

console.log("the tests can fail");
await db.exec("grant execute on function public.upsert_market_fallback_snapshot(text, jsonb, text) to public");
check(!(await test("anon")).ok, "a grant to PUBLIC is detected");
await db.exec("revoke execute on function public.upsert_market_fallback_snapshot(text, jsonb, text) from public");
await db.exec("create policy leak on public.market_fallback_snapshots for select to anon using (true)");
r = await test("anon");
check(!r.ok && /read the table directly/.test(r.error), "a read policy on the table is detected");
await db.exec("drop policy leak on public.market_fallback_snapshots");
await db.exec("revoke execute on function public.write_market_fallback_snapshot(text, text, jsonb, text) from anon");
check(!(await test("trusted")).ok, "a trusted writer without anon EXECUTE is detected");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
