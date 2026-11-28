// LOCAL-ONLY verification of supabase/proposed/0055_check_internal_secret_null_safe_v2.sql in disposable in-memory PostgreSQL (PGlite).
// No network, no Supabase project, no real credentials. The test secret is random, generated here, and never printed: every line this script outputs
// (and every error message it sees) is checked at the end not to contain it.
//
//   npm install --no-save --ignore-scripts @electric-sql/pglite@0.5.15      (or set PGLITE_MODULE to where it is installed)
//   node supabase/proposed/verify-0055-v2.mjs
//
// Setup mirrors what matters of a Supabase project: anon / authenticated / service_role; a NON-superuser owner role (`migration_owner`, standing in
// for Supabase's `postgres`) that owns internal_secrets and the helper and applies the migration; Supabase-style default privileges (EXECUTE on new
// functions for the three client roles); the repository's own 0011 table + helper, 0054 A's revoke and 0020's log_cron_run (a real caller).
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const HERE = import.meta.dirname;
const MIG = path.resolve(HERE, "..", "migrations");
const V2 = path.join(HERE, "0055_check_internal_secret_null_safe_v2.sql");
const read = (f) => fs.readFileSync(f, "utf8").replace(/\r\n/g, "\n");
const { PGlite } = await import(process.env.PGLITE_MODULE ?? "@electric-sql/pglite");

const SECRET = crypto.randomBytes(32).toString("hex"); // local test value only; never printed
const out = [];
const log = (s) => { out.push(s); console.log(s); };
let pass = 0, fail = 0;
const check = (ok, msg) => { if (ok) pass++; else fail++; log(`${ok ? "  ok  " : "  FAIL"} ${msg}`); };
const seenErrors = [];

async function freshDb() {
  const db = new PGlite();
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin; create role migration_owner nologin;
    create role other_admin nologin;
    grant usage on schema public to anon, authenticated, service_role, other_admin;
    grant usage, create on schema public to migration_owner;
    alter default privileges for role migration_owner in schema public grant execute on functions to anon, authenticated, service_role;`);
  const s0011 = read(path.join(MIG, "0011_secure_worker_rpcs.sql"));
  const table = s0011.match(/create table if not exists public\.internal_secrets[\s\S]*?\);\s*alter table public\.internal_secrets enable row level security;/)[0];
  const helper = s0011.match(/create or replace function public\.check_internal_secret[\s\S]*?\$\$;/)[0];
  await db.exec("set role migration_owner");
  await db.exec(table + "\n" + helper);
  await db.exec("revoke all on function public.check_internal_secret(text, text) from public, anon, authenticated, service_role;"); // 0054 A
  await db.exec(read(path.join(MIG, "0020_cron_run_log.sql")));
  await db.query("insert into public.internal_secrets (key, value) values ('notification_worker', $1)", [SECRET]);
  await db.exec("reset role");
  return db;
}
// Runs SQL as a role; returns rows or the error code (errors are kept to check later that none contains the secret).
async function as(db, role, sql, params = []) {
  await db.exec(`set role ${role}`);
  try { return { rows: (await db.query(sql, params)).rows }; }
  catch (e) { seenErrors.push(String(e.message)); return { code: e.code, error: e.message }; }
  finally { await db.exec("reset role"); }
}
async function applyAs(db, role, sql) {
  await db.exec(`set role ${role}`);
  try { await db.exec(sql); return { ok: true }; }
  catch (e) { seenErrors.push(String(e.message)); await db.exec("rollback").catch(() => {}); return { ok: false, code: e.code, error: e.message }; }
  finally { await db.exec("reset role"); }
}
const H = "'public.check_internal_secret(text, text)'::regprocedure";
const state = async (db) => (await db.query(`
  select p.oid, p.oid::regprocedure::text as signature, pg_get_userbyid(p.proowner) as owner, p.prosecdef, p.proconfig, p.provolatile,
         format_type(p.prorettype, null) as returns, l.lanname as language, coalesce(p.proacl::text, '') as acl, md5(pg_get_functiondef(p.oid)) as body
    from pg_proc p join pg_language l on l.oid = p.prolang where p.oid = ${H}`)).rows[0];
// Calls the helper with the stored secret without the secret ever leaving the database: only the boolean comes back.
const correctSecretResult = async (db, role = "migration_owner") =>
  (await as(db, role, "select public.check_internal_secret('notification_worker', (select value from public.internal_secrets where key = 'notification_worker')) as r")).rows?.[0]?.r;
const helperAs = async (db, key, secret) => (await as(db, "migration_owner", "select public.check_internal_secret($1, $2) as r", [key, secret])).rows?.[0]?.r;
const cronLogAsAnon = async (db, secretExpr) => {
  // secretExpr is SQL evaluated by the OWNER into a session setting first, so the anon call never needs SELECT on internal_secrets and the value is
  // never sent back to this script.
  await db.exec("set role migration_owner");
  await db.query(`select set_config('t.s', coalesce((${secretExpr})::text, ''), false)`);
  await db.exec("reset role");
  const r = await as(db, "anon", "select public.log_cron_run(nullif(current_setting('t.s'), ''), 'V2-VERIFY', now(), now(), 'success', 'local')");
  await db.query("select set_config('t.s', '', false)");
  return r;
};

const v2 = read(V2);
log("v2 file: " + path.relative(process.cwd(), V2));

// ── baseline: the vulnerable 0011 helper ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
{
  const db = await freshDb();
  log("baseline (0011 helper, before v2)");
  check((await helperAs(db, "notification_worker", null)) === null, "baseline: the 0011 helper returns NULL for a NULL secret (the defect)");
  check((await cronLogAsAnon(db, "null")).rows !== undefined, "baseline: anon + NULL secret is ACCEPTED by log_cron_run (defect reproduced)");
}

// ── apply v2 and verify ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const db = await freshDb();
const before = await state(db);
log("apply v2 as the owner");
const applied = await applyAs(db, "migration_owner", v2);
check(applied.ok, "v2 applies and commits (its post-condition, including the correct-secret check, passes)" + (applied.ok ? "" : ` [${applied.code}]`));
const after = await state(db);

log("1-5. helper results");
check((await helperAs(db, "notification_worker", null)) === false, "1. NULL secret returns FALSE");
check((await helperAs(db, null, SECRET)) === false && (await helperAs(db, null, null)) === false, "2. NULL key returns FALSE (with the real secret, and with NULL)");
check((await helperAs(db, "notification_worker", "wrong-" + crypto.randomBytes(8).toString("hex"))) === false && (await helperAs(db, "notification_worker", "")) === false, "3. incorrect secret returns FALSE (random wrong value, and empty string)");
check((await helperAs(db, "no-such-key", SECRET)) === false && (await helperAs(db, "no-such-key", "x")) === false, "4. unknown key returns FALSE (even with the real secret's value)");
check((await correctSecretResult(db)) === true, "5. the correct notification_worker secret returns TRUE");

log("6. access");
for (const r of ["anon", "authenticated", "service_role"]) {
  const priv = (await db.query(`select has_function_privilege($1, ${H}, 'EXECUTE') as p`, [r])).rows[0].p;
  const call = await as(db, r, "select public.check_internal_secret('notification_worker', 'x')");
  check(priv === false && call.code === "42501", `6. ${r}: no EXECUTE privilege, and a direct call is refused (42501)`);
}
check(!(await db.query(`select exists (select 1 from pg_proc p, aclexplode(p.proacl) a where p.oid = ${H} and a.grantee = 0) as e`)).rows[0].e, "6. PUBLIC holds no EXECUTE either");

log("7. definition");
check(after.oid === before.oid && after.signature === "check_internal_secret(text,text)", "7. same function (same OID) and signature check_internal_secret(text,text)");
check(after.returns === "boolean" && after.language === "plpgsql", "7. returns boolean, language plpgsql");
check(after.owner === "migration_owner" && after.owner === before.owner, "7. owner unchanged (migration_owner)");
check(after.prosecdef === true, "7. SECURITY DEFINER");
check(JSON.stringify(after.proconfig) === JSON.stringify(["search_path=public"]) && JSON.stringify(before.proconfig) === JSON.stringify(after.proconfig), "7. search_path = public (unchanged)");
check(after.acl === before.acl, "7. ACL byte-identical to before (no grant added or removed)");
check(after.body !== before.body, "7. the body did change (the fix is in place)");

log("callers (a real 0020 worker function, as anon)");
check((await cronLogAsAnon(db, "null")).code === "P0001", "log_cron_run + NULL secret: refused");
check((await cronLogAsAnon(db, "'wrong'")).code === "P0001", "log_cron_run + wrong secret: refused");
check((await cronLogAsAnon(db, "(select value from public.internal_secrets where key = 'notification_worker')")).rows !== undefined, "log_cron_run + correct secret: accepted (legitimate workers keep working)");

log("9. re-run");
const rerun = await applyAs(db, "migration_owner", v2);
const again = await state(db);
check(rerun.ok, "9. applying v2 a second time succeeds" + (rerun.ok ? "" : ` [${rerun.code}]`));
check(again.oid === after.oid && again.body === after.body && again.acl === after.acl && again.owner === after.owner && JSON.stringify(again.proconfig) === JSON.stringify(after.proconfig), "9. …and changes nothing (OID, body, ACL, owner, search_path identical)");
check((await helperAs(db, "notification_worker", null)) === false && (await correctSecretResult(db)) === true, "9. …results still FALSE for NULL, TRUE for the correct secret");

// ── 8. rollback when the correct-secret post-condition fails ─────────────────────────────────────────────────────────────────────────────────────────
log("8. rollback when the correct-secret post-condition fails");
{
  const d = await freshDb();
  await d.exec("set role migration_owner"); await d.exec("delete from public.internal_secrets where key = 'notification_worker'"); await d.exec("reset role");
  const b = await state(d);
  const r = await applyAs(d, "migration_owner", v2);
  const a = await state(d);
  check(!r.ok && /notification_worker secret was not found/.test(r.error ?? ""), "8a. secret missing: v2 ABORTS with its own constant message");
  check(a.body === b.body && a.acl === b.acl && a.owner === b.owner, "8a. …and rolls back completely: the old helper body, ACL and owner are untouched");
  check((await as(d, "migration_owner", "select count(*)::int n from pg_proc where proname = 'check_internal_secret'")).rows[0].n === 1, "8a. …no extra function left behind");
}
{
  // The "no longer passes" branch cannot be reached with the real fix (a stored value always equals itself), so it is exercised with a MUTANT of v2
  // whose helper wrongly returns false for every input. The NULL / wrong / unknown checks and the owner-only check all still pass for it, so ONLY
  // the new correct-secret check can stop it.
  const d = await freshDb();
  const mutant = v2.replace("return coalesce(v_value = p_secret, false);", "return false;");
  check(mutant !== v2, "8b. mutant built (helper always returns false)");
  const b = await state(d);
  const r = await applyAs(d, "migration_owner", mutant);
  const a = await state(d);
  check(!r.ok && /no longer passes check_internal_secret/.test(r.error ?? ""), "8b. a helper that rejects the correct secret: v2 ABORTS at the correct-secret check");
  check(a.body === b.body && a.acl === b.acl, "8b. …and rolls back completely: the original helper is still in place, ACL unchanged");
  check((await cronLogAsAnon(d, "(select value from public.internal_secrets where key = 'notification_worker')")).rows !== undefined, "8b. …so legitimate workers were never locked out");
}
{
  // Bonus: a role that does not own the helper cannot apply v2 (CREATE OR REPLACE needs ownership); nothing changes.
  const d = await freshDb();
  await d.exec("grant create on schema public to other_admin");
  const b = await state(d);
  const r = await applyAs(d, "other_admin", v2);
  const a = await state(d);
  check(!r.ok && r.code === "42501" && a.body === b.body, "8c. applied by a role that does not own the helper: refused (42501), nothing changed");
}

// ── secrecy of the test secret ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const leaked = [...out, ...seenErrors].some((s) => s.includes(SECRET));
check(!leaked, `the test secret appears in none of the ${out.length} output lines and ${seenErrors.length} captured error messages`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
