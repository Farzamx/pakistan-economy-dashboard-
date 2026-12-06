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
