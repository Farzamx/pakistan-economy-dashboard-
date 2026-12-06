// The pure rules around Google sign-in (src/lib/googleAuth.ts): the on/off switch, how a return from Google is classified, which authorize URL may be followed,
// and which Google identities may become a session.

import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { googleIdentityAcceptable, googleReturnProblem, googleSignInEnabled, isTrustedAuthorizeUrl, probeAuthorizeUrl } from "./googleAuth";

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

  it("no application code reads user_metadata (what the member or the provider can write about themselves)", () => {
    const users = sources.filter((s) => /user_metadata|raw_user_meta/.test(s.text.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, ""))).map((s) => s.file);
    expect(users).toEqual([]);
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
