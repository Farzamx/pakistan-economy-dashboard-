// The pure rules around Google sign-in (src/lib/googleAuth.ts): the on/off switch, how a return from Google is classified, which authorize URL may be followed,
// and which Google identities may become a session.

import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GOOGLE_LOGIN_NOTICES, GOOGLE_NEEDS_VERIFICATION, googleIdentityAcceptable, googleLinkVerdict, googleReturnProblem, hasGoogleSign, googleSignInEnabled, isTrustedAuthorizeUrl, probeAuthorizeUrl } from "./googleAuth";

afterEach(() => vi.unstubAllEnvs());

describe("googleSignInEnabled", () => {
  it("is off unless the flag is exactly the string true", () => {
    expect(googleSignInEnabled()).toBe(false);
    for (const v of ["", "1", "TRUE", "yes", "false", " true"]) {
      vi.stubEnv("NEXT_PUBLIC_GOOGLE_SIGNIN_ENABLED", v);
      expect(googleSignInEnabled()).toBe(false);
    }
    vi.stubEnv("NEXT_PUBLIC_GOOGLE_SIGNIN_ENABLED", "true");
    expect(googleSignInEnabled()).toBe(true);
  });
});

describe("googleReturnProblem", () => {
  const p = (qs: string) => googleReturnProblem(new URLSearchParams(qs));
  it("a return without an error is not a problem", () => {
    expect(p("code=abc")).toBeNull();
    expect(p("")).toBeNull();
  });
  it("declining or cancelling (access_denied) is a cancellation", () => {
    expect(p("error=access_denied&error_description=The+user+denied")).toBe("google-cancelled");
    expect(p("error_code=access_denied")).toBe("google-cancelled");
  });
  it("every other error is a failure", () => {
    expect(p("error=server_error&error_description=boom")).toBe("google-failed");
    expect(p("error=invalid_request&error_code=bad_oauth_callback")).toBe("google-failed");
    expect(p("error_code=provider_email_needs_verification")).toBe("google-failed");
  });
});

describe("isTrustedAuthorizeUrl", () => {
  const project = "https://abcd1234.supabase.co";
  it("accepts the project's own authorize URL", () => {
    expect(isTrustedAuthorizeUrl(`${project}/auth/v1/authorize?provider=google&redirect_to=https%3A%2F%2Fwww.pakeconintel.com%2Fauth%2Fcallback`, project)).toBe(true);
  });
  it.each([
    "https://evil.example/auth/v1/authorize?provider=google",
    "https://abcd1234.supabase.co.evil.example/auth/v1/authorize",
    "https://user:pw@abcd1234.supabase.co/auth/v1/authorize",
    "http://abcd1234.supabase.co/auth/v1/authorize",
    "https://abcd1234.supabase.co/other",
    "//abcd1234.supabase.co/auth/v1/authorize",
    "javascript:alert(1)",
    "",
    null,
    undefined,
    42,
  ])("refuses %s", (candidate) => {
    expect(isTrustedAuthorizeUrl(candidate, project)).toBe(false);
  });
  it("refuses everything when the project URL is unknown or invalid", () => {
    expect(isTrustedAuthorizeUrl(`${project}/auth/v1/authorize`, undefined)).toBe(false);
    expect(isTrustedAuthorizeUrl(`${project}/auth/v1/authorize`, "not a url")).toBe(false);
  });
  it("allows plain http only for a local Supabase", () => {
    expect(isTrustedAuthorizeUrl("http://127.0.0.1:54321/auth/v1/authorize?provider=google", "http://127.0.0.1:54321")).toBe(true);
    expect(isTrustedAuthorizeUrl("http://localhost:54321/auth/v1/authorize", "http://localhost:54321")).toBe(true);
  });
});

describe("googleIdentityAcceptable", () => {
  const google = (email_verified: unknown) => ({ identities: [{ provider: "google", identity_data: { email_verified } }], app_metadata: { provider: "google" } });
  it("keeps a Google user only when Google verified the address", () => {
    expect(googleIdentityAcceptable(google(true))).toBe(true);
    expect(googleIdentityAcceptable(google(false))).toBe(false);
    expect(googleIdentityAcceptable(google(undefined))).toBe(false);
    expect(googleIdentityAcceptable(google("true"))).toBe(false); // a string is not the boolean Google sends
  });
  it("refuses a user signed in through Google whose identities are missing", () => {
    expect(googleIdentityAcceptable({ identities: [], app_metadata: { provider: "google" } })).toBe(false);
    expect(googleIdentityAcceptable({ app_metadata: { provider: "google" } })).toBe(false);
  });
  it("does not judge users with no Google identity (e-mail link, password reset, password login)", () => {
    expect(googleIdentityAcceptable({ identities: [{ provider: "email", identity_data: { email_verified: false } }], app_metadata: { provider: "email" } })).toBe(true);
    expect(googleIdentityAcceptable(null)).toBe(true);
    expect(googleIdentityAcceptable(undefined)).toBe(true);
  });
  it("judges the Google identity of a user who also has a password identity", () => {
    expect(googleIdentityAcceptable({ identities: [{ provider: "email", identity_data: { email_verified: true } }, { provider: "google", identity_data: { email_verified: false } }] })).toBe(false);
    expect(googleIdentityAcceptable({ identities: [{ provider: "email", identity_data: { email_verified: false } }, { provider: "google", identity_data: { email_verified: true } }] })).toBe(true);
  });
});

// The account-linking guard. Supabase links a Google identity to an existing account with the same address before our callback runs, without looking at whether
// that account's own e-mail identity was ever verified; only identity-level `email_verified` on the e-mail identity (set by a sign-up confirmation) tells us.
describe("googleLinkVerdict (account-linking guard)", () => {
  const g = (email_verified: unknown = true) => ({ provider: "google", identity_data: { email_verified } });
  const e = (email_verified?: unknown) => ({ provider: "email", identity_data: email_verified === undefined ? {} : { email_verified } });

  it("Google only, address verified by Google: allowed", () => {
    expect(googleLinkVerdict({ identities: [g(true)], app_metadata: { provider: "google" } }, true)).toBe("allowed");
  });
  it("Google only with the verification info missing or not the boolean true: refused as unverifiable", () => {
    for (const v of [false, null, "true", 1]) {
      expect(googleLinkVerdict({ identities: [g(v)], app_metadata: { provider: "google" } }, true)).toBe("unverifiable");
    }
    expect(googleLinkVerdict({ identities: [{ provider: "google", identity_data: {} }] }, true)).toBe("unverifiable"); // flag absent
    expect(googleLinkVerdict({ identities: [{ provider: "google", identity_data: null }] }, true)).toBe("unverifiable");
    expect(googleLinkVerdict({ identities: [{ provider: "google" }] }, true)).toBe("unverifiable");
  });
  it("a VERIFIED e-mail identity plus Google: allowed", () => {
    expect(googleLinkVerdict({ identities: [e(true), g(true)] }, true)).toBe("allowed");
    expect(googleLinkVerdict({ identities: [g(true), e(true)] }, true)).toBe("allowed"); // order does not matter
  });
  it("an UNVERIFIED e-mail identity plus Google: needs verification (false, missing, null data, or anything but boolean true)", () => {
    for (const email of [e(false), e(), e("true"), e(1), e(null), { provider: "email", identity_data: null }, { provider: "email" }]) {
      expect(googleLinkVerdict({ identities: [email, g(true)], app_metadata: { provider: "email", providers: ["email", "google"] } }, true)).toBe("needs-verification");
      expect(googleLinkVerdict({ identities: [g(true), email] }, false)).toBe("needs-verification");
    }
  });
  it("unverified e-mail identity beats a verified Google identity; an unverified GOOGLE identity is unverifiable first", () => {
    expect(googleLinkVerdict({ identities: [e(false), g(true)] }, true)).toBe("needs-verification");
    expect(googleLinkVerdict({ identities: [e(false), g(false)] }, true)).toBe("unverifiable");
  });
  it("missing or malformed identity information is refused safely when Google is involved or expected", () => {
    expect(googleLinkVerdict(null, true)).toBe("unverifiable");
    expect(googleLinkVerdict(undefined, true)).toBe("unverifiable");
    expect(googleLinkVerdict({}, true)).toBe("unverifiable");
    expect(googleLinkVerdict({ identities: null }, true)).toBe("unverifiable");
    expect(googleLinkVerdict({ identities: [] }, true)).toBe("unverifiable");
    expect(googleLinkVerdict({ identities: [e(true)] }, true)).toBe("unverifiable"); // a Google visit that produced no Google identity
    expect(googleLinkVerdict({ identities: [{ provider: "" , identity_data: {} }, g(true)] }, true)).toBe("unverifiable");
    expect(googleLinkVerdict({ identities: [null as never, g(true)] }, true)).toBe("unverifiable");
    expect(googleLinkVerdict({ identities: [{ identity_data: {} } as never, g(true)] }, true)).toBe("unverifiable");
    // no identity list, but the account says Google was used: still unverifiable even when the visit was not expected to be Google
    expect(googleLinkVerdict({ app_metadata: { provider: "google" } }, false)).toBe("unverifiable");
    expect(googleLinkVerdict({ app_metadata: { provider: "email", providers: ["email", "google"] } }, false)).toBe("unverifiable");
  });
  it("users with no sign of Google, on a visit that did not start at the Google button, are not this guard's business", () => {
    expect(googleLinkVerdict({ identities: [e(false)], app_metadata: { provider: "email" } }, false)).toBe("not-google");
    expect(googleLinkVerdict({ identities: [e(true)] }, false)).toBe("not-google");
    expect(googleLinkVerdict({ identities: [] }, false)).toBe("not-google");
    expect(googleLinkVerdict(null, false)).toBe("not-google");
    expect(googleLinkVerdict({}, false)).toBe("not-google");
  });
  it("user_metadata (including email_verified: true there) and Google's own verification are never taken as proof about the e-mail identity", () => {
    const user = { identities: [e(false), g(true)], app_metadata: { provider: "email" }, user_metadata: { email_verified: true, email: "x@y.test" } };
    expect(googleLinkVerdict(user, true)).toBe("needs-verification");
    const idDataVerified = { identities: [{ provider: "email", identity_data: { email_verified: false, sub: "1" } }, { provider: "google", identity_data: { email_verified: true } }] };
    expect(googleLinkVerdict(idDataVerified, true)).toBe("needs-verification");
  });
  it("is a pure function: the user object is not changed", () => {
    const user = { identities: [e(false), g(true)] };
    const before = JSON.stringify(user);
    googleLinkVerdict(user, true);
    expect(JSON.stringify(user)).toBe(before);
  });
  it("hasGoogleSign finds Google by identity or by the provider list, and nothing else", () => {
    expect(hasGoogleSign({ identities: [g(true)] })).toBe(true);
    expect(hasGoogleSign({ app_metadata: { provider: "google" } })).toBe(true);
    expect(hasGoogleSign({ app_metadata: { provider: "email", providers: ["email", "google"] } })).toBe(true);
    expect(hasGoogleSign({ identities: [e(false)], app_metadata: { provider: "email", providers: ["email"] } })).toBe(false);
    expect(hasGoogleSign({ app_metadata: { providers: "google" } })).toBe(false); // not a list
    expect(hasGoogleSign(null)).toBe(false);
    expect(hasGoogleSign(undefined)).toBe(false);
  });
  it("the notice value is fixed and listed with the other Google login notices", () => {
    expect(GOOGLE_NEEDS_VERIFICATION).toBe("google-needs-verification");
    expect([...GOOGLE_LOGIN_NOTICES]).toEqual(["google-cancelled", "google-failed", "google-needs-verification"]);
  });
});

describe("probeAuthorizeUrl", () => {
  const url = "https://abcd1234.supabase.co/auth/v1/authorize?provider=google";
  const probe = (make: () => Response | Promise<Response>) => probeAuthorizeUrl(url, (async () => make()) as unknown as typeof fetch);
  it("a redirect (to Google) means ready", async () => {
    expect(await probe(() => new Response(null, { status: 302, headers: { location: "https://accounts.google.com/" } }))).toBe("ready");
    expect(await probe(() => new Response(null, { status: 303 }))).toBe("ready");
  });
  it("400 validation_failed / provider not enabled means unavailable", async () => {
    expect(await probe(() => new Response('{"code":400,"error_code":"validation_failed","msg":"Unsupported provider: provider is not enabled"}', { status: 400 }))).toBe("unavailable");
  });
  it("anything else means failed", async () => {
    expect(await probe(() => new Response("{}", { status: 400 }))).toBe("failed");
    expect(await probe(() => new Response("", { status: 500 }))).toBe("failed");
    expect(await probe(() => new Response("", { status: 200 }))).toBe("failed");
    expect(await probe(() => new Response("", { status: 404 }))).toBe("failed");
  });
  it("a thrown error or timeout means failed, and never throws", async () => {
    expect(await probe(() => { throw new Error("boom"); })).toBe("failed");
  });
  it("requests the URL once, without following redirects", async () => {
    const f = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => new Response(null, { status: 302 }));
    await probeAuthorizeUrl(url, f as unknown as typeof fetch);
    expect(f).toHaveBeenCalledTimes(1);
    expect(f.mock.calls[0][1]).toMatchObject({ redirect: "manual", method: "GET" });
  });
});

// Google can supply a name, a picture and an address. None of it may decide who an administrator is, and no code may trust profile data the visitor controls.
describe("Google data never grants a role", () => {
  const root = path.resolve(__dirname, "..");
  const sources: Array<{ file: string; text: string }> = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(ts|tsx)$/.test(e.name) && !/\.test\.(ts|tsx)$/.test(e.name) && !p.includes("__fixtures__")) sources.push({ file: path.relative(root, p).split(path.sep).join("/"), text: fs.readFileSync(p, "utf8") });
    }
  };
  walk(root);

  it("user_metadata (what the member or the provider can write about themselves) is read in ONE place, only for the 18+ acknowledgement record, never for a grant", () => {
    const strip = (t: string) => t.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
    const users = sources.filter((s) => /user_metadata|raw_user_meta/.test(strip(s.text))).map((s) => s.file);
    expect(users).toEqual(["lib/signupAcknowledgement.ts"]);
    // ...and there, every read is of the acknowledgement key alone (a self-declaration, which is exactly what an acknowledgement is): no role, no verification.
    const code = strip(sources.find((s) => s.file === "lib/signupAcknowledgement.ts")!.text);
    const reads = code.match(/user_metadata[^;\n]*/g) ?? [];
    expect(reads.length).toBeGreaterThan(0);
    for (const r of reads) expect(r.startsWith("user_metadata?.[AGE_ACK_METADATA_KEY]") || r.startsWith("user_metadata?: ")).toBe(true);
  });

  it("only the Google sign-in helper reads app_metadata, and only to learn the provider", () => {
    const users = sources.filter((s) => /app_metadata/.test(s.text.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, ""))).map((s) => s.file);
    expect(users).toEqual(["lib/googleAuth.ts"]);
  });

  it("the administrator check uses the user id and a confirmed address only: no provider, identity, name or metadata", () => {
    const admin = sources.find((s) => s.file === "lib/adminAccess.ts")!;
    const code = admin.text.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(code).not.toMatch(/identit|provider|metadata|full_name|avatar|\bname\b/i);
    expect(code).toContain("ADMIN_USER_ID");
    expect(code).toContain("email_confirmed_at");
  });
});
