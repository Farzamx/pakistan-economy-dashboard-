// Static guards on the account-linking guard (src/app/auth/callback/route.ts): the properties that must hold however the route is edited later.

import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const strip = (t: string) => t.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
const route = strip(fs.readFileSync(path.resolve(__dirname, "callback", "route.ts"), "utf8"));
const actions = strip(fs.readFileSync(path.resolve(__dirname, "actions.ts"), "utf8"));

describe("callback guard (static)", () => {
  it("judges the user right after the exchange and before any redirect to a destination", () => {
    const exchange = route.indexOf("exchangeCodeForSession");
    const verdict = route.indexOf("googleLinkVerdict(");
    const destination = route.indexOf("${origin}${next}");
    expect(exchange).toBeGreaterThan(-1);
    expect(verdict).toBeGreaterThan(exchange);
    expect(destination).toBeGreaterThan(verdict);
  });

  it("only ever ends a refused session with LOCAL scope (never the default global scope, never `others`)", () => {
    const calls = route.match(/signOut\([^)]*\)/g) ?? [];
    expect(calls).toEqual(['signOut({ scope: "local" })']);
  });

  it("decides on identity data only: no user_metadata, no Google profile fields, no admin logic", () => {
    expect(route).not.toMatch(/user_metadata|raw_user_meta|full_name|avatar|picture|ADMIN_USER_ID|adminAccess/i);
  });

  it("clears the session cookies by name as well as through the sign-out, plus the destination and Google marker cookies", () => {
    expect(route).toMatch(/startsWith\("sb-"\)/);
    expect(route).toContain("jar.delete(AFTER_AUTH_COOKIE)");
    expect(route).toContain("jar.delete(GOOGLE_FLOW_COOKIE)");
  });

  it("redirects a refusal only to fixed /login?error= values built from constants", () => {
    expect(route).toContain("GOOGLE_NEEDS_VERIFICATION");
    expect(route).toContain("GOOGLE_ERROR_FAILED");
    expect(route).not.toMatch(/error=\$\{(?!notice|problem|GOOGLE_ERROR_FAILED)/);
  });

  it("the password sign-in action is not gated by the guard (password login stays available)", () => {
    expect(actions).not.toMatch(/googleLinkVerdict|hasGoogleSign|GOOGLE_NEEDS_VERIFICATION/);
  });
});

describe("mailbox verification wiring (static, migration 0061)", () => {
  const lib = fs.readFileSync(path.resolve(__dirname, "..", "..", "lib", "mailboxVerification.ts"), "utf8");
  const libCode = strip(lib);

  it("the guard asks the database only for the needs-verification verdict, through the server helper", () => {
    expect(route).toMatch(/verdict === "needs-verification" && !\(await hasMailboxVerification\(supabase\)\)\) return refuse\(supabase, jar, origin, GOOGLE_NEEDS_VERIFICATION\)/);
    expect(route.match(/hasMailboxVerification\(/g)?.length).toBe(1);
    expect(route).not.toMatch(/\.rpc\(/); // no direct database call in the route
  });

  it("updatePassword: begin BEFORE updateUser, confirm AFTER it (only when begin succeeded), global sign-out last", () => {
    const fn = actions.slice(actions.indexOf("export async function updatePassword"));
    const begin = fn.indexOf("beginMailboxVerification(supabase)");
    const update = fn.indexOf("updateUser({ password })");
    const failed = fn.indexOf("if (error) return { error: error.message }");
    const confirm = fn.indexOf("confirmMailboxVerification(supabase)");
    const signOut = fn.indexOf("supabase.auth.signOut()");
    expect(begin).toBeGreaterThan(-1);
    expect(update).toBeGreaterThan(begin);
    expect(failed).toBeGreaterThan(update);
    expect(confirm).toBeGreaterThan(failed);
    expect(signOut).toBeGreaterThan(confirm);
    expect(fn).toMatch(/started \? await confirmMailboxVerification\(supabase\) : false/);
  });

  it("the secret stays on the server: server-only module, non-public variable, never logged or put in a message", () => {
    expect(lib.startsWith('import "server-only";')).toBe(true);
    expect(libCode).toContain("process.env.NOTIFICATION_WORKER_SECRET");
    expect(libCode).not.toMatch(/NEXT_PUBLIC_/);
    expect(libCode).not.toMatch(/console\.|throw new Error/);
  });

  it("only the exact successful answers count; everything else is 'not verified'", () => {
    expect(libCode).toContain('=== BEGIN_READY');
    expect(libCode).toContain('new Set(["verified", "already-verified"])');
    expect(libCode).toMatch(/\(await call\(client, "peic_mailbox_verified"\)\) === true/);
  });

  it("no user id, address, flag or timestamp is sent: the only argument is the secret", () => {
    expect(libCode).toMatch(/client\.rpc\(fn, \{ p_internal_secret: s \}\)/);
    expect(libCode).not.toMatch(/user_metadata|app_metadata|email|user_id/i);
  });
});
