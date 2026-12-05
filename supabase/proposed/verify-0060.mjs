// Database-level tests of 0060a / 0060b and their rollbacks, on a throwaway in-memory PostgreSQL (PGlite). Synthetic data only. No network, no Supabase
// project, no credentials: nothing here can reach any real database. One connection, so truly simultaneous requests are not exercised (the functions take
// advisory locks for that case).
//
//   npm install --no-save --ignore-scripts @electric-sql/pglite@0.5.15      (or set PGLITE_MODULE to a path where it is installed)
//   node supabase/proposed/verify-0060.mjs
import { createHash, randomBytes } from "node:crypto";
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
const newCode = () => randomBytes(32).toString("base64url");
const hashOf = (code) => createHash("sha256").update(code, "utf8").digest("hex");

async function as(role, sql, params = []) {
  await db.exec(`set role ${role}`);
  try { return { rows: (await db.query(sql, params)).rows }; }
  catch (e) { return { code: e.code, error: e.message }; }
  finally { await db.exec("reset role"); }
}
const value = async (role, sql, params) => { const r = await as(role, sql, params); return r.rows ? r.rows[0].r : r; };
const request = (email, { hash = hashOf(newCode()), ip = "198.51.100.1", secret = SECRET, role = "anon" } = {}) =>
  value(role, "select public.request_subscription($1, $2, $3, $4, 'test') as r", [secret, email, hash, ip]);
const confirm = (hash, { ip = "198.51.100.2", secret = SECRET, role = "anon" } = {}) =>
  value(role, "select public.confirm_subscription($1, $2, $3) as r", [secret, hash, ip]);
const unsubscribe = (token) => value("anon", "select public.unsubscribe_subscriber($1) as r", [token]);
const row = async (email) => (await db.query("select * from public.subscribers where email = $1", [email])).rows[0];
const forgetAttempts = () => db.exec("delete from public.subscribe_attempts");
async function runFile(name) {
  try { await db.exec(read(path.join(HERE, name))); return { ok: true }; }
  catch (e) { await db.exec("rollback"); return { ok: false, error: e.message }; }
}
const can = async (role, fn) => (await db.query("select has_function_privilege($1, $2, 'EXECUTE') as x", [role, fn])).rows[0].x;
/** Requests a code for the address and returns the plaintext code (only this test knows it). */
async function issue(email) {
  await forgetAttempts();
  const code = newCode();
  const r = await request(email, { hash: hashOf(code) });
  return { code, result: r };
}

// ── a minimal Supabase-like project with the repository's own SQL ──
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema extensions; grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;`);
const s0011 = read(path.join(MIG, "0011_secure_worker_rpcs.sql"));
const s0007 = read(path.join(MIG, "0007_notification_system.sql"));
const pick = (sql, re) => { const m = sql.match(re); if (!m) throw new Error(`not found in migration: ${re}`); return m[0]; };
await db.exec(pick(s0011, /create table if not exists public\.internal_secrets[\s\S]*?\);\s*alter table public\.internal_secrets enable row level security;/));
await db.exec(pick(s0011, /create or replace function public\.check_internal_secret[\s\S]*?\$\$;/));
await db.exec("revoke all on function public.check_internal_secret(text, text) from public, anon, authenticated, service_role;");
await db.query("insert into public.internal_secrets (key, value) values ('notification_worker', $1)", [SECRET]);
await db.exec(read(path.join(MIG, "0055_check_internal_secret_null_safe.sql")));
// 0007's original column default needs pgcrypto; 0008 (below) replaces that default, so a placeholder is enough here.
await db.exec("create function public.gen_random_bytes(int) returns bytea language sql as 'select null::bytea'");
await db.exec(pick(s0007, /create table if not exists public\.subscribers \([\s\S]*?\n\);/));
await db.exec("alter table public.subscribers enable row level security;");
await db.exec(pick(s0007, /create or replace function public\.unsubscribe_subscriber[\s\S]*?\$\$;/));
await db.exec("grant execute on function public.unsubscribe_subscriber(text) to anon, authenticated;");
await db.exec(read(path.join(MIG, "0008_fix_token_generation.sql")));
await db.exec(read(path.join(MIG, "0009_fix_verify_idempotency.sql")));
await db.exec(read(path.join(MIG, "0015_subscribe_rate_limiting.sql")));
await db.exec(read(path.join(MIG, "0016_verify_returns_unsubscribe_token.sql")));

const LEGACY = ["public.subscribe_email(text, text)", "public.verify_subscriber(text)", "public.check_subscribe_rate_limit(text, text)"];

console.log("the weakness, before the fix");
let legacy = await value("anon", "select public.subscribe_email('victim@example.invalid') as r");
check(typeof legacy.verification_token === "string", "anon receives the confirmation code of any address");
check((await value("anon", "select public.verify_subscriber($1) as r", [legacy.verification_token])).success, "and can confirm it without the owner");
await unsubscribe((await row("victim@example.invalid")).unsubscribe_token);
await value("anon", "select public.verify_subscriber($1) as r", [legacy.verification_token]);
check((await row("victim@example.invalid")).status === "verified", "an old link re-subscribes someone who unsubscribed");
await db.exec("delete from public.subscribers");

console.log("guards");
let r = await runFile("0060b_revoke_legacy_subscription_functions.sql");
check(!r.ok && /apply 0060a first/.test(r.error), "0060b refuses to run before 0060a");

console.log("0060a");
// a legacy subscriber who unsubscribed under the old functions, and still holds an old confirmation link
const old = await value("anon", "select public.subscribe_email('legacy@example.invalid') as r");
await value("anon", "select public.verify_subscriber($1) as r", [old.verification_token]);
r = await runFile("0060a_subscription_secret_functions.sql");
check(r.ok, `0060a applies${r.ok ? "" : `: ${r.error}`}`);
check((await runFile("0060a_subscription_secret_functions.sql")).ok, "and can be run twice");
check(await can("anon", LEGACY[0]), "the old functions still work for the old application until 0060b");
await unsubscribe((await row("legacy@example.invalid")).unsubscribe_token);
await value("anon", "select public.verify_subscriber($1) as r", [old.verification_token]);
check((await row("legacy@example.invalid")).status === "unsubscribed", "unsubscribing now cancels the old plaintext link (even before 0060b)");

console.log("callers without the secret");
for (const [label, opts] of [["no secret", { secret: null }], ["a wrong secret", { secret: "guess" }], ["an empty secret", { secret: "" }]]) {
  check((await request("a@example.invalid", opts)).code === "42501", `anon with ${label} cannot request`);
  check((await confirm(hashOf("x"), opts)).code === "42501", `anon with ${label} cannot confirm`);
}
for (const role of ["authenticated", "service_role"]) {
  check((await request("a@example.invalid", { role })).code === "42501", `${role} cannot execute request_subscription`);
  check((await confirm(hashOf("x"), { role })).code === "42501", `${role} cannot execute confirm_subscription`);
}
check((await db.query("select count(*)::int n from public.subscribers where email = 'a@example.invalid'")).rows[0].n === 0, "and nothing was stored");
check((await as("anon", "select * from public.subscribers")).rows.length === 0, "anon cannot read the subscriber table (row-level security)");

console.log("legitimate signup and confirmation");
let { code, result } = await issue("  Reader@Example.INVALID ");
check(JSON.stringify(result) === JSON.stringify({ send: true, allowed: true }), "a new address is accepted with send=true and nothing else");
let reader = await row("reader@example.invalid");
check(reader.status === "pending_verification" && reader.verification_token === null, "stored as pending, with no plaintext code");
check(reader.verification_token_hash === hashOf(code) && reader.verification_token_hash !== code, "only the hash is stored");
const hours = (new Date(reader.verification_expires_at) - Date.now()) / 3_600_000;
check(hours > 23.9 && hours <= 24.01, "the code expires in 24 hours");
check((await confirm(code)).error === "invalid_or_expired", "the stored hash cannot be confused with the code: sending the code as the hash fails");
let done = await confirm(hashOf(code));
reader = await row("reader@example.invalid");
check(done.success && done.unsubscribe_token === reader.unsubscribe_token, "the right code confirms and returns the unsubscribe token to the server");
check(reader.status === "verified" && reader.verification_token_hash === null && reader.verification_expires_at === null, "the code is discarded");

console.log("replay, invalid and expired codes");
r = await confirm(hashOf(code));
check(r.success === false && r.error === "invalid_or_expired" && !("unsubscribe_token" in r), "the same code cannot be used twice");
check((await confirm(hashOf(newCode()))).error === "invalid_or_expired", "an unknown code fails");
check((await confirm(null)).error === "invalid_or_expired", "a NULL hash fails (it matches no row)");
({ code } = await issue("late@example.invalid"));
await db.exec("update public.subscribers set verification_expires_at = now() - interval '1 second' where email = 'late@example.invalid'");
check((await confirm(hashOf(code))).error === "invalid_or_expired", "an expired code fails");
check((await row("late@example.invalid")).status === "pending_verification", "and the address stays unconfirmed");
const first = await issue("twice@example.invalid");
const second = await issue("twice@example.invalid");
check((await confirm(hashOf(first.code))).success === false, "a newer request replaces the earlier code");
check((await confirm(hashOf(second.code))).success === true, "the newest code works");
check((await db.query("select count(*)::int n from public.subscribers where email = 'twice@example.invalid'")).rows[0].n === 1, "duplicate requests keep one row");

console.log("status enumeration: verified, unsubscribed and unknown addresses");
await db.exec("delete from public.subscribe_attempts");
const asNew = await request("never-seen@example.invalid");
await forgetAttempts();
const before = await row("reader@example.invalid");
const asVerified = await request("reader@example.invalid");
check(asNew.allowed === true && asVerified.allowed === true, "both are accepted (the app answers them identically: send is server-only)");
check(asVerified.send === false && JSON.stringify(await row("reader@example.invalid")) === JSON.stringify(before), "a confirmed subscriber is not touched or e-mailed");
check(!JSON.stringify(asVerified).includes(before.unsubscribe_token), "no token is returned");

console.log("unsubscribe is final until the owner confirms again");
await unsubscribe(before.unsubscribe_token);
check((await row("reader@example.invalid")).status === "unsubscribed", "unsubscribe works");
check((await unsubscribe(before.unsubscribe_token)).already_unsubscribed === true, "and is idempotent");
({ code } = await issue("reader@example.invalid"));
check((await row("reader@example.invalid")).status === "unsubscribed", "a new request does NOT re-subscribe: the status stays unsubscribed");
check((await db.query("select count(*)::int n from public.subscribers where status = 'verified' and email = 'reader@example.invalid'")).rows[0].n === 0, "so no alert is sent to them");
check((await confirm(hashOf(code))).success === true && (await row("reader@example.invalid")).status === "verified", "their own confirmation re-subscribes them");
({ code } = await issue("quitter@example.invalid"));
await unsubscribe((await row("quitter@example.invalid")).unsubscribe_token);
check((await confirm(hashOf(code))).success === false && (await row("quitter@example.invalid")).status === "unsubscribed", "unsubscribing cancels an outstanding code");
for (const status of ["bounced", "complained"]) {
  const email = `${status}@example.invalid`;
  ({ code } = await issue(email));
  await db.query("update public.subscribers set status = $2 where email = $1", [email, status]);
  check((await confirm(hashOf(code))).success === false, `a ${status} address cannot be confirmed with an outstanding code`);
  await forgetAttempts();
  check((await request(email)).send === false && (await row(email)).status === status, `and a new request neither e-mails nor changes it`);
}

console.log("rate limits");
await forgetAttempts();
for (let i = 0; i < 5; i++) check((await request(`ip${i}@example.invalid`, { ip: "203.0.113.9" })).allowed === true, `signup ${i + 1} from one origin allowed`);
r = await request("ip5@example.invalid", { ip: "203.0.113.9" });
check(r.allowed === false && r.reason === "ip_rate_limited", "the 6th within 10 minutes is refused");
check((await row("ip5@example.invalid")) === undefined, "and stores nothing");
await forgetAttempts();
await request("cool@example.invalid", { ip: "203.0.113.10" });
r = await request("cool@example.invalid", { ip: "203.0.113.11" });
check(r.allowed === false && r.reason === "email_cooldown" && r.retry_after_seconds >= 1 && r.retry_after_seconds <= 60, "the same address is refused for 60 seconds");
await forgetAttempts();
const sends = [];
for (let i = 0; i < 7; i++) {
  sends.push((await request("daily@example.invalid", { ip: `203.0.113.${20 + i}` })).send);
  await db.exec("update public.subscribe_attempts set created_at = created_at - interval '2 minutes'");
}
check(JSON.stringify(sends) === JSON.stringify([true, true, true, true, true, false, false]), "at most 5 confirmation e-mails per address per day, then silently none");

console.log("brute force");
await forgetAttempts();
const target = await issue("target@example.invalid");
await forgetAttempts();
for (let i = 0; i < 10; i++) await confirm(hashOf(newCode()), { ip: "192.0.2.66" });
r = await confirm(hashOf(target.code), { ip: "192.0.2.66" });
check(r.error === "rate_limited", "after 10 failures even the right code is refused from that origin");
check((await request("same-origin@example.invalid", { ip: "192.0.2.66" })).allowed === true, "failed confirmations do not use up the signup allowance");
check((await confirm(hashOf(target.code), { ip: "192.0.2.67" })).success === true, "the real owner, elsewhere, still confirms");
await db.exec("update public.subscribe_attempts set created_at = created_at - interval '16 minutes'");
check((await confirm(hashOf(newCode()), { ip: "192.0.2.66" })).error === "invalid_or_expired", "the block lifts after 15 minutes");

console.log("0060b");
r = await runFile("0060b_revoke_legacy_subscription_functions.sql");
check(r.ok, `0060b applies${r.ok ? "" : `: ${r.error}`}`);
for (const fn of LEGACY) for (const role of ["anon", "authenticated", "service_role"]) check(!(await can(role, fn)), `${role} cannot execute ${fn.slice(7)}`);
check((await as("anon", "select public.subscribe_email('x@example.invalid')")).code === "42501", "anonymous subscription through the old function is refused");
check((await as("anon", "select public.verify_subscriber('x')")).code === "42501", "so is the old confirmation");
check(await can("anon", "public.unsubscribe_subscriber(text)"), "the unsubscribe link keeps working");
({ code } = await issue("after@example.invalid"));
check((await confirm(hashOf(code))).success === true, "the server workflow still signs up and confirms");
check((await runFile("0060b_revoke_legacy_subscription_functions.sql")).ok, "0060b can be run twice");

console.log("rollbacks");
r = await runFile("0060a_subscription_secret_functions_rollback.sql");
check(!r.ok && /0060b is still applied/.test(r.error), "0060a cannot be rolled back while 0060b is applied");
check((await runFile("0060b_revoke_legacy_subscription_functions_rollback.sql")).ok, "0060b rolls back");
check(await can("anon", LEGACY[0]) && !(await can("authenticated", LEGACY[0])), "anon (what the application used) can execute the old function again");
const subscribersBefore = (await db.query("select count(*)::int n from public.subscribers")).rows[0].n;
check((await runFile("0060a_subscription_secret_functions_rollback.sql")).ok, "0060a rolls back");
check((await db.query("select to_regprocedure('public.request_subscription(text, text, text, text, text)') is null as gone")).rows[0].gone, "the new functions are gone");
check((await db.query("select count(*)::int n from public.subscribers")).rows[0].n === subscribersBefore, "no subscriber row is deleted");
check((await runFile("0060a_subscription_secret_functions.sql")).ok && (await runFile("0060b_revoke_legacy_subscription_functions.sql")).ok, "both re-apply");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
