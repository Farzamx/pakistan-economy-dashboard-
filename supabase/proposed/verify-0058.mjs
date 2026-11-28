// LOCAL-ONLY verification of the 0058 table-privilege proposal in disposable in-memory PostgreSQL (PGlite). No network, no Supabase project.
//   npm install --no-save --ignore-scripts @electric-sql/pglite@0.5.15   (or set PGLITE_MODULE)
//   node supabase/proposed/verify-0058.mjs
// For two starting points (Production-like: every privilege for anon/authenticated; staging-like: TRUNCATE/REFERENCES/TRIGGER/MAINTAIN only) it:
// captures the rollback with 0058_capture_rollback_grants.sql, applies 0058 (post-conditions inside), checks the result, applies the CAPTURED
// rollback, and compares every table's ACL with the starting ACL. It also shows what happens to a table with a default (NULL) ACL.
import fs from "node:fs";
import path from "node:path";

const HERE = import.meta.dirname;
const read = (f) => fs.readFileSync(path.join(HERE, f), "utf8").replace(/\r\n/g, "\n");
const { PGlite } = await import(process.env.PGLITE_MODULE ?? "@electric-sql/pglite");
const TABLES = ["calculation_snapshots", "canonical_observations", "cpi_category_breakdown", "cpi_monthly_index", "cron_run_log", "data_integrity_alerts",
  "economic_event_impact_stats", "economic_event_official_dates", "economic_event_series", "economic_events", "email_log", "internal_secrets",
  "macro_intelligence_snapshots", "market_fallback_snapshots", "notification_jobs", "profile_history", "raw_observations", "source_health_log",
  "subscribe_attempts", "subscribers", "sync_trigger_log", "user_economic_profile", "user_event_subscriptions", "user_preferences", "weekly_intelligence_snapshots"];
let pass = 0, fail = 0;
const check = (ok, m) => { if (ok) pass++; else fail++; console.log(`${ok ? "  ok  " : "  FAIL"} ${m}`); };

async function fresh(grantSql, nullAclTable = null) {
  const db = new PGlite();
  await db.exec("create role anon nologin; create role authenticated nologin; create role service_role nologin; grant usage on schema public to anon, authenticated, service_role;");
  for (const t of TABLES) await db.exec(`create table public.${t} (id int); alter table public.${t} enable row level security;`);
  for (const t of TABLES) if (t !== nullAclTable) await db.exec(grantSql(t));
  return db;
}
// The ACL as a SET of grantee=privileges/grantor entries: every privilege must match exactly; only PostgreSQL's storage ORDER of entries is ignored.
const acls = async (db) => Object.fromEntries((await db.query("select c.relname, coalesce((select string_agg(e, ',' order by e) from unnest(c.relacl::text[]) e), 'NULL') as acl from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' order by 1")).rows.map((r) => [r.relname, r.acl]));
const privs = async (db, role, t) => (await db.query(`select has_table_privilege($1, $2, 'SELECT') s, has_table_privilege($1, $2, 'INSERT') i, has_table_privilege($1, $2, 'UPDATE') u, has_table_privilege($1, $2, 'DELETE') d, has_table_privilege($1, $2, 'TRUNCATE') tr`, [role, `public.${t}`])).rows[0];

for (const [label, grantSql] of [
  ["Production-like (all privileges)", (t) => `grant all privileges on public.${t} to anon, authenticated;`],
  ["staging-like (TRUNCATE/REFERENCES/TRIGGER/MAINTAIN)", (t) => `grant truncate, references, trigger, maintain on public.${t} to anon, authenticated;`],
]) {
  console.log(label);
  const db = await fresh(grantSql);
  const before = await acls(db);
  const captured = (await db.query(read("0058_capture_rollback_grants.sql"))).rows[0].rollback_sql;
  check(typeof captured === "string" && captured.split("\n").length === 75, `capture script produced ${captured.split("\n").length} statements (25 revokes, then grants for 25 tables x 2 roles)`);
  await db.exec(read("0058_table_privilege_hardening.sql"));
  check(true, "0058 applied and its post-condition passed");
  const a = await privs(db, "anon", "subscribers"), m = await privs(db, "authenticated", "user_preferences"), e = await privs(db, "anon", "economic_events");
  check(!a.s && !a.i && !a.tr, "after 0058: anon has nothing on subscribers (no TRUNCATE)");
  check(e.s && !e.i && !e.d && !e.tr, "after 0058: anon can only SELECT economic_events");
  check(m.s && m.i && m.u && !m.d && !m.tr, "after 0058: authenticated has SELECT/INSERT/UPDATE on user_preferences, no DELETE/TRUNCATE");
  await db.exec(`begin;\n${captured}\ncommit;`);
  const after = await acls(db);
  const diff = TABLES.filter((t) => before[t] !== after[t]);
  check(diff.length === 0, `captured rollback restores every table's ACL exactly (${diff.length} differences${diff.length ? ": " + diff.slice(0, 3).map((t) => `${t} ${before[t]} -> ${after[t]}`).join("; ") : ""})`);
  let rerun = true; try { await db.exec(read("0058_table_privilege_hardening.sql")); } catch { rerun = false; }
  check(rerun, "0058 can be applied again after a rollback (re-runnable)");
}

console.log("a table with the default (NULL) ACL (not present on staging or Production today)");
{
  const db = await fresh((t) => `grant all privileges on public.${t} to anon, authenticated;`, "economic_events");
  const captured = (await db.query(read("0058_capture_rollback_grants.sql"))).rows[0].rollback_sql;
  check(/-- public\.economic_events has the default \(NULL\) ACL/.test(captured), "the capture script flags the NULL-ACL table explicitly instead of silently omitting it");
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
