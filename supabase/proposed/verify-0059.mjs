// Executes the PROPOSED 0059 migration (remove 'pak-etf' from the snapshot writer's allow-list) and its rollback against a throwaway in-memory
// PostgreSQL (PGlite: real Postgres compiled to WASM). No network, no Supabase project, no credentials: nothing here can reach any real database.
//
//   npm install --no-save --ignore-scripts @electric-sql/pglite@0.5.15      (or set PGLITE_MODULE to a path where it is installed)
//   node supabase/proposed/verify-0059.mjs
//
// Same minimal Supabase-like project as verify-0055.mjs: the anon / authenticated / service_role roles, Supabase's DEFAULT PRIVILEGES, the repository's
// own SQL for internal_secrets + check_internal_secret (0011, fixed by 0055 v2 and made owner-only as in 0054), the snapshot table (0018), then 0056a
// and 0056b. Every function is called AS each role, the way PostgREST does (SET ROLE).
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
const KEEP = ["gold", "silver", "dxy", "wti", "brent", "natural-gas", "us10y", "fed-funds", "usd-pkr", "eur-pkr", "gbp-pkr", "sar-pkr"];
const FN = "public.write_market_fallback_snapshot(text, text, jsonb, text)";

async function as(role, sql, params = []) {
  await db.exec(`set role ${role}`);
  try { return { rows: (await db.query(sql, params)).rows }; }
  catch (e) { return { code: e.code, error: e.message }; }
  finally { await db.exec("reset role"); }
}
const write = (role, secret, key = "gold", kpi = KPI, source = "test") =>
  as(role, "select public.write_market_fallback_snapshot($1, $2, $3::jsonb, $4)", [secret, key, kpi, source]);
const fnState = async () => (await db.query(
  `select r.rolname owner, p.prosecdef secdef, array_to_string(p.proconfig, ',') config, p.proacl::text acl
     from pg_proc p join pg_roles r on r.oid = p.proowner where p.oid = $1::regprocedure`, [FN])).rows[0];
const helperHash = async () => (await db.query("select md5(pg_get_functiondef('public.check_internal_secret(text, text)'::regprocedure)) h")).rows[0].h;
const rows = async () => (await db.query("select symbol_key, captured_at::text t from public.market_fallback_snapshots order by symbol_key")).rows;
const applyFails = async (file, pattern) => {
  try { await db.exec(read(path.join(HERE, file))); return false; }
  catch (e) { await db.exec("rollback"); return pattern.test(e.message); }
};

// ── a minimal Supabase-like project ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;`);
const s0011 = read(path.join(MIG, "0011_secure_worker_rpcs.sql"));
await db.exec(s0011.match(/create table if not exists public\.internal_secrets[\s\S]*?\);\s*alter table public\.internal_secrets enable row level security;/)[0]);
await db.exec(s0011.match(/create or replace function public\.check_internal_secret[\s\S]*?\$\$;/)[0]);
await db.exec("revoke all on function public.check_internal_secret(text, text) from public, anon, authenticated, service_role;"); // 0054 A
await db.query("insert into public.internal_secrets (key, value) values ('notification_worker', $1)", [SECRET]);
await db.exec(read(path.join(MIG, "0055_check_internal_secret_null_safe.sql"))); // the S-1 fix, as applied to staging and Production
await db.exec(read(path.join(MIG, "0018_market_fallback_snapshots.sql")));

console.log("guard: 0059 refuses to run before 0056a");
check(await applyFails("0059_remove_pak_etf_snapshot_symbol.sql", /apply 0056a first/), "0059 aborts (and rolls back) when the writer does not exist");

console.log("before 0059 (0056a + 0056b applied, as on staging)");
await db.exec(read(path.join(HERE, "0056a_market_snapshot_secret_writer.sql")));
await db.exec(read(path.join(HERE, "0056b_revoke_legacy_market_snapshot_writer.sql")));
check((await write("anon", SECRET, "pak-etf")).rows !== undefined, "0056a accepts pak-etf (the state 0059 changes)");
for (const k of KEEP) await write("anon", SECRET, k);
const before = { fn: await fnState(), helper: await helperHash() };
const otherRowsBefore = (await rows()).filter((r) => r.symbol_key !== "pak-etf");
check((await rows()).length === 13, "13 rows before (12 symbols + pak-etf)");

console.log("0059");
await db.exec(read(path.join(HERE, "0059_remove_pak_etf_snapshot_symbol.sql")));
check((await write("anon", SECRET, "pak-etf")).code === "22023", "pak-etf is now refused as an unknown symbol (22023)");
check(!(await rows()).some((r) => r.symbol_key === "pak-etf"), "the pak-etf snapshot row was deleted");
check(JSON.stringify((await rows())) === JSON.stringify(otherRowsBefore), "the 12 other rows are untouched (same keys and captured_at)");
let allAccepted = true;
for (const k of KEEP) if ((await write("anon", SECRET, k)).rows === undefined) allAccepted = false;
check(allAccepted, "all 12 remaining symbols are still accepted with the secret");
check((await write("anon", null)).code === "42501", "a NULL secret is still refused (S-1 safe)");
check((await write("anon", "wrong")).code === "42501", "a wrong secret is still refused");
check((await write("authenticated", SECRET)).code === "42501", "authenticated still cannot execute the writer");
check((await write("service_role", SECRET)).code === "42501", "service_role still cannot execute the writer");
check((await write("anon", SECRET, "gold", "[1,2]")).code === "22023", "the JSON-object bound still holds");
check((await write("anon", SECRET, "gold", JSON.stringify({ v: "x".repeat(17000) }))).code === "22023", "the 16 KiB bound still holds");
check((await write("anon", SECRET, "gold", KPI, "")).code === "22023", "the source bound still holds");
check(JSON.stringify(await fnState()) === JSON.stringify(before.fn), "owner, SECURITY DEFINER, search_path and ACL are identical");
check((await helperHash()) === before.helper, "check_internal_secret (the S-1 helper) is unchanged");
check((await as("anon", "select public.check_internal_secret('notification_worker', $1)", [SECRET])).code === "42501", "the helper is still owner-only");

console.log("idempotency");
let rerun = true;
try { await db.exec(read(path.join(HERE, "0059_remove_pak_etf_snapshot_symbol.sql"))); } catch (e) { rerun = false; console.log("   ", e.message); await db.exec("rollback"); }
check(rerun, "re-running 0059 succeeds");
check(JSON.stringify(await fnState()) === JSON.stringify(before.fn) && (await write("anon", SECRET, "pak-etf")).code === "22023", "…and changes nothing");

console.log("rollback");
await db.exec(read(path.join(HERE, "0059_remove_pak_etf_snapshot_symbol_rollback.sql")));
check((await write("anon", SECRET, "pak-etf")).rows !== undefined, "after the rollback pak-etf is accepted again (0056a state)");
check(JSON.stringify(await fnState()) === JSON.stringify(before.fn), "…with the same owner, SECURITY DEFINER, search_path and ACL");
check((await write("anon", null)).code === "42501", "…and a NULL secret still refused");
check((await helperHash()) === before.helper, "the helper is unchanged by the rollback too");
await db.exec(read(path.join(HERE, "0059_remove_pak_etf_snapshot_symbol.sql")));
check((await write("anon", SECRET, "pak-etf")).code === "22023", "re-applying 0059 after the rollback works");

console.log("a post-condition that fails rolls everything back");
await db.exec("grant execute on function public.write_market_fallback_snapshot(text, text, jsonb, text) to authenticated");
const stateWithDrift = await fnState();
check(await applyFails("0059_remove_pak_etf_snapshot_symbol.sql", /only anon may execute the writer/), "0059 refuses to finish while authenticated can execute the writer");
check(JSON.stringify(await fnState()) === JSON.stringify(stateWithDrift), "…and the aborted run left the function exactly as it was");
await db.exec("revoke execute on function public.write_market_fallback_snapshot(text, text, jsonb, text) from authenticated");

console.log("an unexpected writer body is refused, never overwritten");
const bodyHash = async () => (await db.query("select md5(replace(prosrc, E'\\r', '')) h from pg_proc where oid = $1::regprocedure", [FN])).rows[0].h;
check((await bodyHash()) === "ef08e219eb2f0b15df797b8d8ab21c42", "the 0059 body has the fingerprint the migration expects");
await db.exec(read(path.join(HERE, "0059_remove_pak_etf_snapshot_symbol_rollback.sql")));
check((await bodyHash()) === "3da05402c33de1101592a47b8c6051a2", "the rollback restores exactly 0056a's body (same fingerprint as applying 0056a)");
await db.exec(read(path.join(HERE, "0059_remove_pak_etf_snapshot_symbol.sql")));
// Someone edits the function outside these migrations (here: an extra comment, otherwise identical behaviour).
const tampered = read(path.join(HERE, "0059_remove_pak_etf_snapshot_symbol.sql")).match(/create or replace function public\.write_market_fallback_snapshot[\s\S]*?\$\$;/)[0]
  .replace("begin\n", "begin\n  -- edited by hand\n");
await db.exec(tampered);
const tamperedHash = await bodyHash();
check(await applyFails("0059_remove_pak_etf_snapshot_symbol.sql", /unexpected definition/), "0059 refuses an unexpected writer body");
check((await bodyHash()) === tamperedHash, "…and leaves that body untouched");
check(await applyFails("0059_remove_pak_etf_snapshot_symbol_rollback.sql", /unexpected definition/), "the rollback refuses an unexpected writer body too");
check((await bodyHash()) === tamperedHash, "…and leaves it untouched");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
