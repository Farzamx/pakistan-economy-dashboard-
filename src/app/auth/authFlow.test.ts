// The server side of every account flow, driven directly with a faked Supabase client (no network, no real project): login, wrong password, sign-up and the
// remembered destination, password reset, password change, logout, and the e-mail-link callback. The redirect URLs asserted here are the exact values that the
// Supabase "Redirect URLs" allow-list must accept (docs/authentication.md).

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

interface CookieRecord { value: string; options?: Record<string, unknown> }
const h = vi.hoisted(() => ({
  jar: new Map<string, { value: string; options?: Record<string, unknown> }>(),
  auth: {
    signInWithPassword: vi.fn(),
    signUp: vi.fn(),
    resetPasswordForEmail: vi.fn(),
    updateUser: vi.fn(),
    signOut: vi.fn(),
    exchangeCodeForSession: vi.fn(),
    signInWithOAuth: vi.fn(),
  },
  headers: { host: "www.pakeconintel.com", "x-forwarded-proto": "https" } as Record<string, string>,
  rpc: vi.fn(),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (h.jar.has(name) ? { name, value: h.jar.get(name)!.value } : undefined),
    set: (name: string, value: string, options?: Record<string, unknown>) => void h.jar.set(name, { value, options }),
    delete: (name: string) => void h.jar.delete(name),
    getAll: () => [...h.jar.entries()].map(([name, c]) => ({ name, value: c.value })),
  }),
  headers: async () => new Headers(h.headers),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { to });
  },
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: h.auth, rpc: h.rpc }) }));

import { requestPasswordReset, signIn, signInWithGoogle, signOutAction, signUp, updatePassword } from "./actions";
import { GET as callback } from "./callback/route";

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
/** Runs an action that ends in redirect(): returns where it redirected (or null if it returned normally). */
async function redirectedTo(run: () => Promise<unknown>): Promise<{ to: string | null; result: unknown }> {
  try {
    const result = await run();
    return { to: null, result };
  } catch (e) {
    if (e instanceof Error && e.message === "NEXT_REDIRECT") return { to: (e as Error & { to: string }).to, result: undefined };
    throw e;
  }
}
const INIT = { error: null };
const SUPABASE = "https://abcd1234.supabase.co";
/** An account that already carries the 18+ acknowledgement record (src/lib/signupAcknowledgement.ts): the tests below that are about other rules use it. */
const ACKED = { user_metadata: { peic_age_ack: { version: "2026-12-08", acknowledged_at: "2026-12-09T10:00:00.000Z", method: "password-signup" } } };
const cookie = (name: string): CookieRecord | undefined => h.jar.get(name);

beforeEach(() => {
  h.jar.clear();
  for (const fn of Object.values(h.auth)) fn.mockReset();
  h.rpc.mockReset();
  // Default: the database is unreachable / the function is missing (the state before migration 0061). Every mailbox-verification path must fail closed.
  h.rpc.mockResolvedValue({ data: null, error: { message: "Could not find the function" } });
  vi.stubEnv("NOTIFICATION_WORKER_SECRET", "test-worker-secret-value");
  h.auth.signInWithPassword.mockResolvedValue({ error: null });
  h.auth.signUp.mockResolvedValue({ error: null });
  h.auth.resetPasswordForEmail.mockResolvedValue({ error: null });
  h.auth.updateUser.mockResolvedValue({ error: null });
  h.auth.signOut.mockResolvedValue({ error: null });
  h.auth.exchangeCodeForSession.mockResolvedValue({ error: null });
  h.auth.signInWithOAuth.mockResolvedValue({ data: { url: `${SUPABASE}/auth/v1/authorize?provider=google` }, error: null });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("login (signIn)", () => {
  it("a wrong password returns Supabase's message, does not redirect and sets no destination cookie", async () => {
    h.auth.signInWithPassword.mockResolvedValue({ error: { message: "Invalid login credentials" } });
    const r = await redirectedTo(() => signIn(INIT, form({ email: "a@b.test", password: "nope", redirectTo: "/pakistan-bond-yields" })));
    expect(r.to).toBeNull();
    expect(r.result).toEqual({ error: "Invalid login credentials" });
    expect(h.jar.size).toBe(0);
  });

  it("a correct login redirects to the page the member asked for, query included", async () => {
    const r = await redirectedTo(() => signIn(INIT, form({ email: "a@b.test", password: "right", redirectTo: "/budget?tab=sankey" })));
    expect(r.to).toBe("/budget?tab=sankey");
    expect(h.auth.signInWithPassword).toHaveBeenCalledWith({ email: "a@b.test", password: "right" });
  });

  it("a missing destination goes to the Overview", async () => {
    expect((await redirectedTo(() => signIn(INIT, form({ email: "a@b.test", password: "right" })))).to).toBe("/overview");
  });

  it.each(["https://evil.example/", "//evil.example", "/\\evil.example", "javascript:alert(1)", "/login", "/signup?redirect=/budget", "", "   "])("a destination of %j never leaves the site (goes to /overview)", async (evil) => {
    const r = await redirectedTo(() => signIn(INIT, form({ email: "a@b.test", password: "right", redirectTo: evil })));
    expect(r.to).toBe("/overview");
  });
});

describe("sign-up (signUp)", () => {
  const good = { email: "new@b.test", password: "a-long-password", confirmPassword: "a-long-password", ageAcknowledged: "yes" };

  it("refuses a submission without the ticked 18+ / Terms / Privacy acknowledgement, before calling Supabase (an edited form cannot skip it)", async () => {
    const { ageAcknowledged: _omit, ...unticked } = good;
    void _omit;
    for (const variant of [unticked, { ...unticked, ageAcknowledged: "" }, { ...unticked, ageAcknowledged: "on" }, { ...unticked, ageAcknowledged: "true" }, { ...unticked, ageAcknowledged: "YES" }]) {
      const r = await redirectedTo(() => signUp(INIT, form({ ...variant, redirectTo: "/budget" })));
      expect(r.to).toBeNull();
      expect(r.result).toEqual({ error: "Please confirm that you are 18 or older and agree to the Terms of Service and Privacy Policy." });
    }
    expect(h.auth.signUp).not.toHaveBeenCalled();
    expect(h.jar.size).toBe(0);
  });

  it("with the acknowledgement ticked, sign-up proceeds normally (the acknowledgement itself is not sent to Supabase)", async () => {
    const r = await redirectedTo(() => signUp(INIT, form({ ...good, redirectTo: "/budget" })));
    expect(r.to).toBe("/login?confirm=1&redirect=%2Fbudget");
    expect(h.auth.signUp).toHaveBeenCalledTimes(1);
    expect(Object.keys(h.auth.signUp.mock.calls[0][0])).toEqual(["email", "password", "options"]);
  });

  it("refuses mismatched or short passwords before calling Supabase", async () => {
    expect((await signUp(INIT, form({ ...good, confirmPassword: "different" }))).error).toBe("Passwords do not match.");
    expect((await signUp(INIT, form({ email: "n@b.test", password: "short", confirmPassword: "short", ageAcknowledged: "yes" }))).error).toBe("Password must be at least 8 characters.");
    expect(h.auth.signUp).not.toHaveBeenCalled();
    expect(h.jar.size).toBe(0);
  });

  it("asks Supabase to send the confirmation link to exactly <site>/auth/callback (the allow-list entry)", async () => {
    await redirectedTo(() => signUp(INIT, form(good)));
    expect(h.auth.signUp).toHaveBeenCalledWith({
      email: "new@b.test",
      password: "a-long-password",
      options: { emailRedirectTo: "https://www.pakeconintel.com/auth/callback", data: { peic_age_ack: { version: "2026-12-08", acknowledged_at: expect.any(String), method: "password-signup" } } },
    });
  });

  it("records the acknowledgement on the new account (user_metadata.peic_age_ack), so Continue with Google later does not ask again", async () => {
    await redirectedTo(() => signUp(INIT, form(good)));
    const rec = h.auth.signUp.mock.calls[0][0].options.data.peic_age_ack;
    expect(Date.parse(rec.acknowledged_at)).not.toBeNaN();
  });

  it("remembers the requested page in a short-lived httpOnly SameSite=Lax cookie and sends the member to the login page with the notice", async () => {
    const r = await redirectedTo(() => signUp(INIT, form({ ...good, redirectTo: "/pakistan-bond-yields" })));
    expect(r.to).toBe("/login?confirm=1&redirect=%2Fpakistan-bond-yields");
    expect(cookie("peic_after_auth")?.value).toBe("/pakistan-bond-yields");
    expect(cookie("peic_after_auth")?.options).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/", maxAge: 3600 });
  });

  it("the cookie is Secure in production only", async () => {
    vi.stubEnv("NODE_ENV", "production");
    await redirectedTo(() => signUp(INIT, form({ ...good, redirectTo: "/budget" })));
    expect(cookie("peic_after_auth")?.options?.secure).toBe(true);
  });

  it("a hostile destination is replaced by /overview in both the cookie and the redirect", async () => {
    const r = await redirectedTo(() => signUp(INIT, form({ ...good, redirectTo: "https://evil.example" })));
    expect(r.to).toBe("/login?confirm=1&redirect=%2Foverview");
    expect(cookie("peic_after_auth")?.value).toBe("/overview");
  });

  it("a Supabase error is returned and no cookie is set", async () => {
    h.auth.signUp.mockResolvedValue({ error: { message: "User already registered" } });
    const r = await redirectedTo(() => signUp(INIT, form({ ...good, redirectTo: "/budget" })));
    expect(r.to).toBeNull();
    expect(r.result).toEqual({ error: "User already registered" });
    expect(h.jar.size).toBe(0);
  });

  it("the link's origin follows the request, so previews and production each get their own address", async () => {
    h.headers.host = "preview-abc.vercel.app";
    await redirectedTo(() => signUp(INIT, form(good)));
    expect(h.auth.signUp.mock.calls[0][0].options.emailRedirectTo).toBe("https://preview-abc.vercel.app/auth/callback");
    h.headers.host = "www.pakeconintel.com";
  });
});

describe("password reset", () => {
  it("asks Supabase to send the reset link to exactly <site>/auth/callback?next=/reset-password (the allow-list entry)", async () => {
    const r = await requestPasswordReset(INIT, form({ email: "member@b.test" }));
    expect(h.auth.resetPasswordForEmail).toHaveBeenCalledWith("member@b.test", { redirectTo: "https://www.pakeconintel.com/auth/callback?next=/reset-password" });
    expect(r).toEqual({ error: null, success: true });
  });

  it("returns the same success whether or not the account exists (Supabase does not report it)", async () => {
    expect(await requestPasswordReset(INIT, form({ email: "nobody@b.test" }))).toEqual({ error: null, success: true });
  });

  it("surfaces a Supabase error (for example a rate limit)", async () => {
    h.auth.resetPasswordForEmail.mockResolvedValue({ error: { message: "email rate limit exceeded" } });
    expect(await requestPasswordReset(INIT, form({ email: "member@b.test" }))).toEqual({ error: "email rate limit exceeded" });
  });

  it("updatePassword refuses mismatched and short passwords without calling Supabase", async () => {
    expect((await updatePassword(INIT, form({ password: "new-password-1", confirmPassword: "other-password-1" }))).error).toBe("Passwords do not match.");
    expect((await updatePassword(INIT, form({ password: "short", confirmPassword: "short" }))).error).toBe("Password must be at least 8 characters.");
    expect(h.auth.updateUser).not.toHaveBeenCalled();
  });

  it("updatePassword changes the password, ENDS the reset session, then redirects to /login?reset=1 (which confirms the change)", async () => {
    const order: string[] = [];
    h.auth.updateUser.mockImplementation(async () => { order.push("updateUser"); return { error: null }; });
    h.auth.signOut.mockImplementation(async () => { order.push("signOut"); return { error: null }; });
    const r = await redirectedTo(() => updatePassword(INIT, form({ password: "new-password-1", confirmPassword: "new-password-1" })));
    expect(h.auth.updateUser).toHaveBeenCalledWith({ password: "new-password-1" });
    expect(order).toEqual(["updateUser", "signOut"]);
    expect(r.to).toBe("/login?reset=1");
  });

  it("a failed password change does not sign the member out", async () => {
    h.auth.updateUser.mockResolvedValue({ error: { message: "New password should be different" } });
    await redirectedTo(() => updatePassword(INIT, form({ password: "new-password-1", confirmPassword: "new-password-1" })));
    expect(h.auth.signOut).not.toHaveBeenCalled();
  });

  it("updatePassword without a reset session returns Supabase's error and does not redirect", async () => {
    h.auth.updateUser.mockResolvedValue({ error: { message: "Auth session missing!" } });
    const r = await redirectedTo(() => updatePassword(INIT, form({ password: "new-password-1", confirmPassword: "new-password-1" })));
    expect(r.to).toBeNull();
    expect(r.result).toEqual({ error: "Auth session missing!" });
  });
});

describe("logout (signOutAction)", () => {
  it("signs out on the server (which clears the session cookies) and leaves navigation to the caller", async () => {
    expect(await signOutAction()).toBeUndefined();
    expect(h.auth.signOut).toHaveBeenCalledTimes(1);
  });
});

describe("the e-mail link (/auth/callback)", () => {
  const get = (qs: string) => callback(new Request(`https://www.pakeconintel.com/auth/callback${qs}`));
  const loc = (r: Response) => r.headers.get("location");

  it("exchanges the code and lands on the page remembered at sign-up, then uses the cookie up", async () => {
    h.jar.set("peic_after_auth", { value: "/pakistan-bond-yields" });
    const r = await get("?code=abc");
    expect(h.auth.exchangeCodeForSession).toHaveBeenCalledWith("abc");
    expect(loc(r)).toBe("https://www.pakeconintel.com/pakistan-bond-yields");
    expect(h.jar.has("peic_after_auth")).toBe(false);
  });

  it("with no remembered page and no next it lands on the Overview", async () => {
    expect(loc(await get("?code=abc"))).toBe("https://www.pakeconintel.com/overview");
  });

  it("the password-reset link lands on /reset-password (the one sign-in page accepted as `next`)", async () => {
    expect(loc(await get("?code=abc&next=/reset-password"))).toBe("https://www.pakeconintel.com/reset-password");
  });

  it.each(["https://evil.example", "//evil.example", "/\\evil.example", "/login", "javascript:alert(1)"])("next=%s never leaves the site", async (evil) => {
    const l = loc(await get(`?code=abc&next=${encodeURIComponent(evil)}`));
    expect(l).toBe("https://www.pakeconintel.com/overview");
  });

  it("a hostile remembered cookie is not followed either", async () => {
    h.jar.set("peic_after_auth", { value: "https://evil.example" });
    expect(loc(await get("?code=abc"))).toBe("https://www.pakeconintel.com/overview");
  });

  it("a code Supabase refuses (wrong, used, expired, other browser) goes to /login?error=auth-callback-failed and keeps the remembered cookie", async () => {
    h.auth.exchangeCodeForSession.mockResolvedValue({ error: { message: "invalid flow state" } });
    h.jar.set("peic_after_auth", { value: "/budget" });
    const r = await get("?code=bad");
    expect(loc(r)).toBe("https://www.pakeconintel.com/login?error=auth-callback-failed");
    expect(h.jar.has("peic_after_auth")).toBe(true);
  });

  it("no code at all goes to the same failure page without calling Supabase", async () => {
    const r = await get("");
    expect(loc(r)).toBe("https://www.pakeconintel.com/login?error=auth-callback-failed");
    expect(h.auth.exchangeCodeForSession).not.toHaveBeenCalled();
  });
});

// ── Continue with Google ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Supabase's own PKCE OAuth flow, with a faked client: no Google, no network. Real Google sign-in needs the provider configured in Supabase and is verified by hand
// (docs/google-signin.md).

describe("Continue with Google (signInWithGoogle)", () => {
  const enable = () => {
    vi.stubEnv("NEXT_PUBLIC_GOOGLE_SIGNIN_ENABLED", "true");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", SUPABASE);
    // Supabase's authorize endpoint answers a configured provider with a redirect to Google; the preflight looks at that status and does not follow it
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 302, headers: { location: "https://accounts.google.com/o/oauth2/v2/auth?x=1" } })));
  };

  it("does nothing, and never calls Supabase, while the feature switch is off", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", SUPABASE);
    const r = await signInWithGoogle(INIT, form({ redirectTo: "/budget" }));
    expect(r).toEqual({ error: "google-unavailable" });
    expect(h.auth.signInWithOAuth).not.toHaveBeenCalled();
    expect(h.jar.size).toBe(0);
  });

  it("asks Supabase for Google with exactly <site>/auth/callback (the allow-list entry) and always offers the account chooser", async () => {
    enable();
    await redirectedTo(() => signInWithGoogle(INIT, form({ redirectTo: "/budget" })));
    expect(h.auth.signInWithOAuth).toHaveBeenCalledTimes(1);
    const arg = h.auth.signInWithOAuth.mock.calls[0][0];
    expect(arg.provider).toBe("google");
    expect(arg.options.redirectTo).toBe("https://www.pakeconintel.com/auth/callback");
    expect(arg.options.skipBrowserRedirect).toBe(true);
    expect(arg.options.queryParams).toEqual({ prompt: "select_account" });
    // no scopes beyond Supabase's defaults, and nothing from the form other than the destination reaches the provider call
    expect(arg.options.scopes).toBeUndefined();
  });

  it("sends the member to Supabase's authorize URL and remembers the page they wanted and the Google attempt, in httpOnly SameSite=Lax cookies", async () => {
    enable();
    const { to } = await redirectedTo(() => signInWithGoogle(INIT, form({ redirectTo: "/budget?tab=2" })));
    expect(to).toBe(`${SUPABASE}/auth/v1/authorize?provider=google`);
    expect(cookie("peic_after_auth")?.value).toBe("/budget?tab=2");
    expect(cookie("peic_after_auth")?.options).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/", maxAge: 3600 });
    expect(cookie("peic_oauth")?.value).toBe("google");
    expect(cookie("peic_oauth")?.options).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/", maxAge: 600 });
  });

  it("the cookies are Secure in production only", async () => {
    enable();
    vi.stubEnv("NODE_ENV", "production");
    await redirectedTo(() => signInWithGoogle(INIT, form({ redirectTo: "/budget" })));
    expect(cookie("peic_oauth")?.options?.secure).toBe(true);
    expect(cookie("peic_after_auth")?.options?.secure).toBe(true);
  });

  it.each(["https://evil.example", "//evil.example", "/\\evil.example", "/login", "javascript:alert(1)", ""])("a hostile destination %j is replaced by /overview", async (evil) => {
    enable();
    await redirectedTo(() => signInWithGoogle(INIT, form({ redirectTo: evil })));
    expect(cookie("peic_after_auth")?.value).toBe("/overview");
  });

  it("the return URL follows the request's own origin, so previews and production each use their own allow-listed address", async () => {
    enable();
    h.headers.host = "pakistan-economy-dashboard-abc-farzam-arif-s-projects.vercel.app";
    await redirectedTo(() => signInWithGoogle(INIT, form({ redirectTo: "/budget" })));
    expect(h.auth.signInWithOAuth.mock.calls[0][0].options.redirectTo).toBe("https://pakistan-economy-dashboard-abc-farzam-arif-s-projects.vercel.app/auth/callback");
    h.headers.host = "www.pakeconintel.com";
  });

  it("a provider that is not enabled in Supabase gives the fixed 'unavailable' message, never Supabase's text, and sets no cookie", async () => {
    enable();
    h.auth.signInWithOAuth.mockResolvedValue({ data: { url: null }, error: { message: "Unsupported provider: provider is not enabled", code: "validation_failed" } });
    const r = await signInWithGoogle(INIT, form({ redirectTo: "/budget" }));
    expect(r).toEqual({ error: "google-unavailable" });
    expect(h.jar.size).toBe(0);
  });

  it("any other Supabase error gives the fixed 'failed' message and sets no cookie", async () => {
    enable();
    h.auth.signInWithOAuth.mockResolvedValue({ data: { url: null }, error: { message: "internal project detail xyz", code: "unexpected_failure" } });
    const r = await signInWithGoogle(INIT, form({ redirectTo: "/budget" }));
    expect(r).toEqual({ error: "google-failed" });
    expect(JSON.stringify(r)).not.toContain("xyz");
    expect(h.jar.size).toBe(0);
  });

  it("looks at the authorize URL once, without following it, and sends nothing but the request", async () => {
    enable();
    await redirectedTo(() => signInWithGoogle(INIT, form({ redirectTo: "/budget" })));
    const f = vi.mocked(fetch);
    expect(f).toHaveBeenCalledTimes(1);
    expect(f.mock.calls[0][0]).toBe(`${SUPABASE}/auth/v1/authorize?provider=google`);
    expect(f.mock.calls[0][1]).toMatchObject({ method: "GET", redirect: "manual" });
  });

  it("a provider switched off in Supabase (the authorize endpoint answers 400 validation_failed) gives the fixed 'unavailable' message, no redirect and no cookie", async () => {
    enable();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ code: 400, error_code: "validation_failed", msg: "Unsupported provider: provider is not enabled" }), { status: 400 })));
    const { to, result } = await redirectedTo(() => signInWithGoogle(INIT, form({ redirectTo: "/budget" })));
    expect(to).toBeNull();
    expect(result).toEqual({ error: "google-unavailable" });
    expect(h.jar.size).toBe(0);
  });

  it.each([
    ["another 400", () => new Response("{}", { status: 400 })],
    ["a server error", () => new Response("oops", { status: 500 })],
    ["a success page instead of a redirect", () => new Response("<html></html>", { status: 200 })],
  ])("%s from the authorize endpoint gives the fixed 'failed' message and no cookie", async (_name, make) => {
    enable();
    vi.stubGlobal("fetch", vi.fn(async () => make()));
    const { to, result } = await redirectedTo(() => signInWithGoogle(INIT, form({ redirectTo: "/budget" })));
    expect(to).toBeNull();
    expect(result).toEqual({ error: "google-failed" });
    expect(h.jar.size).toBe(0);
  });

  it("a network failure or timeout reaching Supabase gives the fixed 'failed' message and no cookie", async () => {
    enable();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("network down: secret-host-detail"); }));
    const r = await signInWithGoogle(INIT, form({ redirectTo: "/budget" }));
    expect(r).toEqual({ error: "google-failed" });
    expect(JSON.stringify(r)).not.toContain("secret-host-detail");
    expect(h.jar.size).toBe(0);
  });

  it.each([
    "https://evil.example/auth/v1/authorize?provider=google",
    "https://abcd1234.supabase.co.evil.example/auth/v1/authorize",
    "javascript:alert(1)",
    "http://abcd1234.supabase.co/auth/v1/authorize",
  ])("refuses to follow an authorize URL that is not the project's own (%s)", async (url) => {
    enable();
    h.auth.signInWithOAuth.mockResolvedValue({ data: { url }, error: null });
    const { to, result } = await redirectedTo(() => signInWithGoogle(INIT, form({ redirectTo: "/budget" })));
    expect(to).toBeNull();
    expect(result).toEqual({ error: "google-failed" });
    expect(h.jar.size).toBe(0);
    expect(fetch).not.toHaveBeenCalled(); // an untrusted address is never even requested
  });
});

describe("the return from Google (/auth/callback)", () => {
  const get = (qs: string) => callback(new Request(`https://www.pakeconintel.com/auth/callback${qs}`));
  const loc = (r: Response) => r.headers.get("location");
  const googleUser = (verified: unknown) => ({ identities: [{ provider: "google", identity_data: { email_verified: verified } }], app_metadata: { provider: "google" }, ...ACKED });
  const startedGoogle = () => h.jar.set("peic_oauth", { value: "google" });

  it("a verified Google user lands on the page they asked for; the destination and the Google marker are used up", async () => {
    startedGoogle();
    h.jar.set("peic_after_auth", { value: "/budget" });
    h.auth.exchangeCodeForSession.mockResolvedValue({ data: { user: googleUser(true) }, error: null });
    const r = await get("?code=abc");
    expect(h.auth.exchangeCodeForSession).toHaveBeenCalledWith("abc");
    expect(loc(r)).toBe("https://www.pakeconintel.com/budget");
    expect(h.jar.has("peic_after_auth")).toBe(false);
    expect(h.jar.has("peic_oauth")).toBe(false);
    expect(h.auth.signOut).not.toHaveBeenCalled();
  });

  it("with no remembered page it lands on the Overview", async () => {
    startedGoogle();
    h.auth.exchangeCodeForSession.mockResolvedValue({ data: { user: googleUser(true) }, error: null });
    expect(loc(await get("?code=abc"))).toBe("https://www.pakeconintel.com/overview");
  });

  it("a hostile remembered destination or `next` is not followed", async () => {
    startedGoogle();
    h.jar.set("peic_after_auth", { value: "https://evil.example" });
    h.auth.exchangeCodeForSession.mockResolvedValue({ data: { user: googleUser(true) }, error: null });
    expect(loc(await get("?code=abc&next=//evil.example"))).toBe("https://www.pakeconintel.com/overview");
  });

  it("a Google identity whose address Google did not verify is signed out at once (this session only) and sent to the failure notice", async () => {
    startedGoogle();
    h.jar.set("peic_after_auth", { value: "/budget" });
    h.auth.exchangeCodeForSession.mockResolvedValue({ data: { user: googleUser(false) }, error: null });
    const r = await get("?code=abc");
    expect(h.auth.signOut).toHaveBeenCalledTimes(1);
    expect(h.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(loc(r)).toBe("https://www.pakeconintel.com/login?error=google-failed");
    expect(h.jar.has("peic_after_auth")).toBe(false); // the refused attempt leaves no remembered destination behind
    expect(h.jar.has("peic_oauth")).toBe(false);
  });

  it("pressing Cancel or declining consent shows the cancellation notice and exchanges no code", async () => {
    startedGoogle();
    const r = await get("?error=access_denied&error_code=access_denied&error_description=The+user+denied+access");
    expect(loc(r)).toBe("https://www.pakeconintel.com/login?error=google-cancelled");
    expect(h.auth.exchangeCodeForSession).not.toHaveBeenCalled();
    expect(h.jar.has("peic_oauth")).toBe(false);
  });

  it("any other provider error shows the failure notice and never repeats the provider's text", async () => {
    startedGoogle();
    const r = await get("?error=server_error&error_description=secret+project+detail&code=abc");
    expect(loc(r)).toBe("https://www.pakeconintel.com/login?error=google-failed");
    expect(loc(r)).not.toContain("secret");
    expect(h.auth.exchangeCodeForSession).not.toHaveBeenCalled();
  });

  it("an invalid, used (replayed), expired or other-browser code shows the Google failure notice, and a replay gets no session", async () => {
    startedGoogle();
    h.auth.exchangeCodeForSession.mockResolvedValue({ data: { user: null }, error: { message: "invalid flow state, no valid flow state found" } });
    expect(loc(await get("?code=bad"))).toBe("https://www.pakeconintel.com/login?error=google-failed");
    // the same URL visited again: the marker was used up and the code is refused again, so the member sees the generic link-failure notice
    expect(loc(await get("?code=bad"))).toBe("https://www.pakeconintel.com/login?error=auth-callback-failed");
    expect(h.auth.signOut).not.toHaveBeenCalled();
  });

  it("a visit that did not start from the Google button never gets a Google message", async () => {
    // an expired e-mail link that arrives with error parameters keeps the e-mail-link behaviour: no code, so the generic notice
    const r = await get("?error=access_denied&error_code=otp_expired");
    expect(loc(r)).toBe("https://www.pakeconintel.com/login?error=auth-callback-failed");
    expect(h.auth.exchangeCodeForSession).not.toHaveBeenCalled();
  });

  it("a Google callback with no code and no error fails closed", async () => {
    startedGoogle();
    expect(loc(await get(""))).toBe("https://www.pakeconintel.com/login?error=auth-callback-failed");
    expect(h.auth.exchangeCodeForSession).not.toHaveBeenCalled();
  });

  it("the e-mail confirmation and password-reset links behave exactly as before (a user with no Google identity is not judged)", async () => {
    h.auth.exchangeCodeForSession.mockResolvedValue({ data: { user: { identities: [{ provider: "email", identity_data: { email_verified: false } }], app_metadata: { provider: "email" } } }, error: null });
    expect(loc(await get("?code=abc&next=/reset-password"))).toBe("https://www.pakeconintel.com/reset-password");
    expect(h.auth.signOut).not.toHaveBeenCalled();
  });
});

// ── The account-linking guard (/auth/callback right after the code exchange) ────────────────────────────────────────────────────────────────────────────────
// Supabase links a Google identity onto an existing account with the same address before this route runs, and ignores whether that account's e-mail identity was
// ever verified. So the user returned by the exchange is judged at once (googleLinkVerdict), before any redirect to a protected page. Faked client: no Google, no network.
describe("the account-linking guard (/auth/callback)", () => {
  const get = (qs: string) => callback(new Request(`https://www.pakeconintel.com/auth/callback${qs}`));
  const loc = (r: Response) => r.headers.get("location");
  const NEEDS = "https://www.pakeconintel.com/login?error=google-needs-verification";
  const FAILED = "https://www.pakeconintel.com/login?error=google-failed";
  const user = (identities: unknown[], extra: Record<string, unknown> = {}) => ({ identities, app_metadata: { provider: "email", providers: ["email", "google"] }, ...ACKED, ...extra });
  const google = (v: unknown = true) => ({ provider: "google", identity_data: { email_verified: v } });
  const email = (v?: unknown) => ({ provider: "email", identity_data: v === undefined ? {} : { email_verified: v } });
  const exchange = (u: unknown) => h.auth.exchangeCodeForSession.mockResolvedValue({ data: { user: u, session: { access_token: "x" } }, error: null });
  const startedGoogle = () => h.jar.set("peic_oauth", { value: "google" });
  const sessionCookies = () => {
    h.jar.set("sb-abcd1234-auth-token", { value: "session-payload" });
    h.jar.set("sb-abcd1234-auth-token.0", { value: "chunk" });
    h.jar.set("sb-abcd1234-auth-token-code-verifier", { value: "verifier" });
  };
  const hasSessionCookie = () => [...h.jar.keys()].some((k) => k.startsWith("sb-"));

  it("unverified e-mail identity + Google: no session is kept, the notice is fixed, the protected page is never reached", async () => {
    startedGoogle();
    sessionCookies();
    h.jar.set("peic_after_auth", { value: "/budget" });
    exchange(user([email(false), google(true)]));
    const r = await get("?code=abc");
    expect(loc(r)).toBe(NEEDS);
    expect(loc(r)).not.toContain("/budget");
    expect(hasSessionCookie()).toBe(false);
    expect(h.jar.has("peic_after_auth")).toBe(false);
    expect(h.jar.has("peic_oauth")).toBe(false);
  });

  it("revokes ONLY the new session: local scope, never global or others", async () => {
    startedGoogle();
    exchange(user([email(false), google(true)]));
    await get("?code=abc");
    expect(h.auth.signOut).toHaveBeenCalledTimes(1);
    expect(h.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(h.auth.signOut).not.toHaveBeenCalledWith(); // not the default (global) scope
    expect(h.auth.signOut.mock.calls.some((c) => c[0]?.scope === "global" || c[0]?.scope === "others")).toBe(false);
  });

  it("does not touch the password identity: nothing is written to the account", async () => {
    startedGoogle();
    exchange(user([email(false), google(true)]));
    await get("?code=abc");
    expect(h.auth.updateUser).not.toHaveBeenCalled();
    expect(h.auth.signInWithPassword).not.toHaveBeenCalled();
    expect(h.auth.resetPasswordForEmail).not.toHaveBeenCalled();
  });

  it.each([
    ["e-mail identity with email_verified false", email(false)],
    ["e-mail identity with no email_verified", email()],
    ["e-mail identity whose flag is the string true", email("true")],
    ["e-mail identity with no identity_data", { provider: "email" }],
  ])("%s: refused with the verification notice", async (_n, e) => {
    startedGoogle();
    exchange(user([e, google(true)]));
    expect(loc(await get("?code=abc"))).toBe(NEEDS);
    expect(h.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("a Google-only user whose address Google verified is allowed", async () => {
    startedGoogle();
    h.jar.set("peic_after_auth", { value: "/budget" });
    exchange({ identities: [google(true)], app_metadata: { provider: "google", providers: ["google"] }, ...ACKED });
    expect(loc(await get("?code=abc"))).toBe("https://www.pakeconintel.com/budget");
    expect(h.auth.signOut).not.toHaveBeenCalled();
    expect(h.jar.has("peic_after_auth")).toBe(false);
  });

  it("a verified e-mail identity + Google is allowed", async () => {
    startedGoogle();
    exchange(user([email(true), google(true)]));
    expect(loc(await get("?code=abc"))).toBe("https://www.pakeconintel.com/overview");
    expect(h.auth.signOut).not.toHaveBeenCalled();
  });

  it("a Google-only user with missing verification info is refused with the generic failure notice (not the verification notice)", async () => {
    startedGoogle();
    exchange({ identities: [{ provider: "google", identity_data: {} }], app_metadata: { provider: "google" } });
    expect(loc(await get("?code=abc"))).toBe(FAILED);
    expect(h.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it.each([
    ["no user in the exchange result", undefined],
    ["a null user", null],
    ["no identity list", { app_metadata: { provider: "google" } }],
    ["an empty identity list", { identities: [], app_metadata: { provider: "email" } }],
    ["identities of the wrong type", { identities: "google" }],
    ["an e-mail identity only, from a Google visit", { identities: [email(true)] }],
    ["an entry without a provider", { identities: [{ identity_data: {} }, google(true)] }],
  ])("a Google visit with %s fails safe: no session, failure notice", async (_n, u) => {
    startedGoogle();
    sessionCookies();
    h.auth.exchangeCodeForSession.mockResolvedValue({ data: { user: u }, error: null });
    const r = await get("?code=abc");
    expect(loc(r)).toBe(FAILED);
    expect(hasSessionCookie()).toBe(false);
    expect(h.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("a Google visit whose exchange returns no data object at all fails safe", async () => {
    startedGoogle();
    h.auth.exchangeCodeForSession.mockResolvedValue({ error: null });
    expect(loc(await get("?code=abc"))).toBe(FAILED);
    expect(h.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("if the revocation call itself fails the session cookies are still removed and the visitor still gets the notice", async () => {
    startedGoogle();
    sessionCookies();
    exchange(user([email(false), google(true)]));
    h.auth.signOut.mockRejectedValue(new Error("network down"));
    const r = await get("?code=abc");
    expect(loc(r)).toBe(NEEDS);
    expect(hasSessionCookie()).toBe(false);
  });

  it("a Google identity reached WITHOUT the button marker (a different entry point to the same callback) is judged just the same", async () => {
    sessionCookies();
    h.jar.set("peic_after_auth", { value: "/budget" });
    exchange(user([email(false), google(true)]));
    const r = await get("?code=abc"); // no peic_oauth cookie
    expect(loc(r)).toBe(NEEDS);
    expect(hasSessionCookie()).toBe(false);
    expect(h.jar.has("peic_after_auth")).toBe(false);
  });

  it("a forged `next` cannot carry a refused user to a page", async () => {
    startedGoogle();
    exchange(user([email(false), google(true)]));
    for (const next of ["/budget", "/admin/system-health", "//evil.example", "https://evil.example"]) {
      startedGoogle();
      expect(loc(await get(`?code=abc&next=${encodeURIComponent(next)}`))).toBe(NEEDS);
    }
  });

  it("a forged callback (no code, wrong code, or a made-up marker) gets no session and no Google identity is ever trusted from the URL", async () => {
    startedGoogle();
    expect(loc(await get("?provider=google&email_verified=true"))).toBe("https://www.pakeconintel.com/login?error=auth-callback-failed");
    expect(h.auth.exchangeCodeForSession).not.toHaveBeenCalled();
    h.jar.set("peic_oauth", { value: "yes" }); // not the exact marker value
    h.auth.exchangeCodeForSession.mockResolvedValue({ data: { user: null }, error: { message: "invalid flow state, no valid flow state found" } });
    expect(loc(await get("?code=forged"))).toBe("https://www.pakeconintel.com/login?error=auth-callback-failed");
    expect(h.auth.signOut).not.toHaveBeenCalled();
    expect(hasSessionCookie()).toBe(false);
  });

  it("a replayed callback: the first visit is refused, the second finds the marker used up and the code spent, and neither gets a session", async () => {
    startedGoogle();
    exchange(user([email(false), google(true)]));
    expect(loc(await get("?code=abc"))).toBe(NEEDS);
    h.auth.exchangeCodeForSession.mockResolvedValue({ data: { user: null }, error: { message: "invalid flow state, no valid flow state found" } });
    expect(loc(await get("?code=abc"))).toBe("https://www.pakeconintel.com/login?error=auth-callback-failed");
    expect(hasSessionCookie()).toBe(false);
  });

  it("the password-reset link is still honoured for an account that carries a Google identity (a locked-out member can always recover the password)", async () => {
    exchange(user([email(false), google(true)]));
    expect(loc(await get("?code=abc&next=/reset-password"))).toBe("https://www.pakeconintel.com/reset-password");
    expect(h.auth.signOut).not.toHaveBeenCalled();
  });

  it("…but not when the same URL arrives from the Google button (the marker is present): Google visits are always judged", async () => {
    startedGoogle();
    exchange(user([email(false), google(true)]));
    expect(loc(await get("?code=abc&next=/reset-password"))).toBe(NEEDS);
  });

  it("an ordinary e-mail confirmation or password login callback (no Google anywhere) is untouched", async () => {
    h.jar.set("peic_after_auth", { value: "/budget" });
    exchange({ identities: [email(true)], app_metadata: { provider: "email", providers: ["email"] } });
    expect(loc(await get("?code=abc"))).toBe("https://www.pakeconintel.com/budget");
    expect(h.auth.signOut).not.toHaveBeenCalled();
  });

  it("an e-mail link for an account that carries Google and a verified e-mail identity is allowed", async () => {
    exchange(user([email(true), google(true)]));
    expect(loc(await get("?code=abc"))).toBe("https://www.pakeconintel.com/overview");
  });

  it("a user_metadata flag never decides anything (the refusal is the same with email_verified: true there)", async () => {
    startedGoogle();
    exchange(user([email(false), google(true)], { user_metadata: { email_verified: true } }));
    expect(loc(await get("?code=abc"))).toBe(NEEDS);
  });

  it("password login stays available: the password sign-in action is not gated by the guard", async () => {
    h.auth.signInWithPassword.mockResolvedValue({ error: null });
    const { to } = await redirectedTo(() => signIn(INIT, form({ email: "member@b.test", password: "correct horse battery", redirectTo: "/budget" })));
    expect(to).toBe("/budget");
    expect(h.auth.signInWithPassword).toHaveBeenCalledTimes(1);
  });
});

describe("mailbox verification through the password reset (updatePassword, migration 0061)", () => {
  const SECRET = "test-worker-secret-value";
  const pw = () => form({ password: "new-password-1", confirmPassword: "new-password-1" });
  /** Wires the database answers and records the order of every call. */
  function wire(begin: unknown, confirm: unknown, order: string[] = []) {
    h.rpc.mockImplementation(async (fn: string) => {
      order.push(fn);
      if (fn === "peic_begin_mailbox_verification") return begin instanceof Error ? Promise.reject(begin) : { data: begin, error: null };
      if (fn === "peic_confirm_mailbox_verification") return confirm instanceof Error ? Promise.reject(confirm) : { data: confirm, error: null };
      return { data: null, error: { message: "unexpected" } };
    });
    h.auth.updateUser.mockImplementation(async () => { order.push("updateUser"); return { error: null }; });
    h.auth.signOut.mockImplementation(async () => { order.push("signOut"); return { error: null }; });
    return order;
  }

  it("a fresh reset session: begin BEFORE the change, confirm AFTER it and BEFORE the global sign-out; the confirmation wording is chosen", async () => {
    const order = wire("ready", "verified");
    const r = await redirectedTo(() => updatePassword(INIT, pw()));
    expect(order).toEqual(["peic_begin_mailbox_verification", "updateUser", "peic_confirm_mailbox_verification", "signOut"]);
    expect(h.auth.signOut).toHaveBeenCalledWith(); // still the global sign-out
    expect(r.to).toBe("/login?reset=1&mailbox=1");
  });

  it("passes only the server secret: no user id, address, flag or time is sent", async () => {
    wire("ready", "verified");
    await redirectedTo(() => updatePassword(INIT, pw()));
    for (const call of h.rpc.mock.calls) expect(call[1]).toEqual({ p_internal_secret: SECRET });
  });

  it("an already-verified member who resets again keeps the confirmation wording", async () => {
    wire("ready", "already-verified");
    expect((await redirectedTo(() => updatePassword(INIT, pw()))).to).toBe("/login?reset=1&mailbox=1");
  });

  it.each([
    ["not a recovery session", "not-recovery"],
    ["a stale recovery session", "stale"],
    ["an MFA factor", "mfa"],
    ["a refused secret", "denied"],
    ["an unexpected value", true],
  ])("begin refused (%s): the password still changes, no confirm call, no claim of verification", async (_n, code) => {
    const order = wire(code, "verified");
    const r = await redirectedTo(() => updatePassword(INIT, pw()));
    expect(order).toEqual(["peic_begin_mailbox_verification", "updateUser", "signOut"]);
    expect(r.to).toBe("/login?reset=1");
  });

  it.each([
    ["password-unchanged"], ["other-sessions"], ["no-attempt"], ["pending-email"], ["denied"], [null], [true], ["VERIFIED"],
  ])("confirm answered %s: the password change stands, the member is signed out, no claim of verification", async (code) => {
    wire("ready", code);
    const r = await redirectedTo(() => updatePassword(INIT, pw()));
    expect(h.auth.signOut).toHaveBeenCalledTimes(1);
    expect(r.to).toBe("/login?reset=1");
  });

  it("database errors or a missing function (before 0061) never block the reset", async () => {
    h.rpc.mockRejectedValue(new Error("network down"));
    expect((await redirectedTo(() => updatePassword(INIT, pw()))).to).toBe("/login?reset=1");
    h.rpc.mockResolvedValue({ data: null, error: { message: "Could not find the function" } });
    expect((await redirectedTo(() => updatePassword(INIT, pw()))).to).toBe("/login?reset=1");
    expect(h.auth.updateUser).toHaveBeenCalledTimes(2);
  });

  it("without the server secret nothing is sent to the database at all", async () => {
    vi.stubEnv("NOTIFICATION_WORKER_SECRET", "");
    wire("ready", "verified");
    expect((await redirectedTo(() => updatePassword(INIT, pw()))).to).toBe("/login?reset=1");
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("a failed password change is not confirmed and does not sign out", async () => {
    const order = wire("ready", "verified");
    h.auth.updateUser.mockImplementation(async () => { order.push("updateUser"); return { error: { message: "New password should be different" } }; });
    const r = await redirectedTo(() => updatePassword(INIT, pw()));
    expect(order).toEqual(["peic_begin_mailbox_verification", "updateUser"]);
    expect(r.result).toEqual({ error: "New password should be different" });
  });

  it("the secret never appears in a redirect or a returned value", async () => {
    wire("ready", "verified");
    const r = await redirectedTo(() => updatePassword(INIT, pw()));
    expect(JSON.stringify(r)).not.toContain(SECRET);
  });
});

describe("the guard accepts a database-confirmed mailbox verification (migration 0061)", () => {
  const get = (qs: string) => callback(new Request(`https://www.pakeconintel.com/auth/callback${qs}`));
  const loc = (r: Response) => r.headers.get("location");
  const NEEDS = "https://www.pakeconintel.com/login?error=google-needs-verification";
  const FAILED = "https://www.pakeconintel.com/login?error=google-failed";
  const linked = (googleVerified: unknown = true) => ({
    identities: [{ provider: "email", identity_data: { email_verified: false } }, { provider: "google", identity_data: { email_verified: googleVerified } }],
    app_metadata: { provider: "email", providers: ["email", "google"] },
    ...ACKED,
  });
  const exchange = (u: unknown) => h.auth.exchangeCodeForSession.mockResolvedValue({ data: { user: u, session: { access_token: "x" } }, error: null });
  const startedGoogle = () => h.jar.set("peic_oauth", { value: "google" });
  const answer = (data: unknown) => h.rpc.mockResolvedValue({ data, error: null });

  it("a verified member is allowed: the session is kept and the visitor lands on the destination", async () => {
    startedGoogle();
    h.jar.set("peic_after_auth", { value: "/budget" });
    exchange(linked());
    answer(true);
    expect(loc(await get("?code=abc"))).toBe("https://www.pakeconintel.com/budget");
    expect(h.auth.signOut).not.toHaveBeenCalled();
    expect(h.rpc).toHaveBeenCalledTimes(1);
    expect(h.rpc).toHaveBeenCalledWith("peic_mailbox_verified", { p_internal_secret: "test-worker-secret-value" });
  });

  it.each([
    ["false", { data: false, error: null }],
    ["the string true", { data: "true", error: null }],
    ["1", { data: 1, error: null }],
    ["an error", { data: true, error: { message: "boom" } }],
    ["null", { data: null, error: null }],
  ])("anything but a clean boolean true (%s) is refused with the verification notice, local sign-out only", async (_n, res) => {
    startedGoogle();
    exchange(linked());
    h.rpc.mockResolvedValue(res);
    expect(loc(await get("?code=abc"))).toBe(NEEDS);
    expect(h.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(h.auth.signOut).toHaveBeenCalledTimes(1);
  });

  it("a thrown database call is refused (fail closed)", async () => {
    startedGoogle();
    exchange(linked());
    h.rpc.mockRejectedValue(new Error("network down"));
    expect(loc(await get("?code=abc"))).toBe(NEEDS);
  });

  it("without the server secret the database is not asked and the member is refused", async () => {
    vi.stubEnv("NOTIFICATION_WORKER_SECRET", "");
    startedGoogle();
    exchange(linked());
    answer(true);
    expect(loc(await get("?code=abc"))).toBe(NEEDS);
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("a record never rescues an unverified GOOGLE identity: refused with the failure notice and the database is not asked", async () => {
    startedGoogle();
    exchange(linked(false));
    answer(true);
    expect(loc(await get("?code=abc"))).toBe(FAILED);
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("users that need no record are not looked up (verified e-mail identity, Google-only)", async () => {
    startedGoogle();
    exchange({ identities: [{ provider: "email", identity_data: { email_verified: true } }, { provider: "google", identity_data: { email_verified: true } }], ...ACKED });
    expect(loc(await get("?code=abc"))).toBe("https://www.pakeconintel.com/overview");
    startedGoogle();
    exchange({ identities: [{ provider: "google", identity_data: { email_verified: true } }], app_metadata: { provider: "google" }, ...ACKED });
    expect(loc(await get("?code=abc"))).toBe("https://www.pakeconintel.com/overview");
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("browser-controlled input cannot stand in for the record (query, cookies, user_metadata)", async () => {
    startedGoogle();
    h.jar.set("peic_mailbox_verified", { value: "true" });
    exchange({ ...linked(), user_metadata: { email_verified: true, peic_mailbox_verified: true } });
    expect(loc(await get("?code=abc&mailbox=1&verified=true"))).toBe(NEEDS);
  });
});

// ── The 18+ / Terms / Privacy acknowledgement for Continue with Google (src/lib/signupAcknowledgement.ts) ──────────────────────────────────────────────────────
// Google creates the account during the round trip, so the box is enforced in two places: the sign-up page's Google button must carry it (the action re-checks it
// and marks THIS attempt with a single-use httpOnly cookie), and /auth/callback keeps a Google session only for an account with the acknowledgement on record or an
// attempt that carried it (then it is recorded). Faked client: no Google, no network.
describe("18+ acknowledgement: the sign-up page's Google button (signInWithGoogle)", () => {
  const enable = () => {
    vi.stubEnv("NEXT_PUBLIC_GOOGLE_SIGNIN_ENABLED", "true");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", SUPABASE);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 302, headers: { location: "https://accounts.google.com/o/oauth2/v2/auth?x=1" } })));
  };

  it.each([
    ["no box at all", {}],
    ["an edited value", { ageAcknowledged: "on" }],
    ["an empty value", { ageAcknowledged: "" }],
  ])("sign-up intent with %s: refused with the fixed code; Supabase is never asked and nothing is remembered", async (_n, extra) => {
    enable();
    const r = await signInWithGoogle(INIT, form({ redirectTo: "/budget", intent: "signup", ...extra }));
    expect(r).toEqual({ error: "google-age-ack" });
    expect(h.auth.signInWithOAuth).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(h.jar.size).toBe(0);
  });

  it("sign-up intent with the ticked box: this attempt is marked acknowledged in a single-use httpOnly SameSite=Lax cookie (10 minutes)", async () => {
    enable();
    const { to } = await redirectedTo(() => signInWithGoogle(INIT, form({ redirectTo: "/budget", intent: "signup", ageAcknowledged: "yes" })));
    expect(to).toBe(`${SUPABASE}/auth/v1/authorize?provider=google`);
    expect(cookie("peic_age_ack")?.value).toBe("1");
    expect(cookie("peic_age_ack")?.options).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/", maxAge: 600 });
    expect(cookie("peic_oauth")?.value).toBe("google");
  });

  it("the login page's button (no box) starts the flow without an acknowledgement, and removes one left over from an earlier attempt", async () => {
    enable();
    h.jar.set("peic_age_ack", { value: "1" });
    const { to } = await redirectedTo(() => signInWithGoogle(INIT, form({ redirectTo: "/budget" })));
    expect(to).toBe(`${SUPABASE}/auth/v1/authorize?provider=google`);
    expect(h.jar.has("peic_age_ack")).toBe(false);
  });

  it("a box sent with the LOGIN intent is ignored (only the sign-up page's box counts)", async () => {
    enable();
    await redirectedTo(() => signInWithGoogle(INIT, form({ redirectTo: "/budget", intent: "login", ageAcknowledged: "yes" })));
    expect(h.jar.has("peic_age_ack")).toBe(false);
  });

  it("a refused provider check leaves no acknowledgement behind", async () => {
    enable();
    vi.stubGlobal("fetch", vi.fn(async () => new Response('{"code":400,"error_code":"validation_failed","msg":"Unsupported provider: provider is not enabled"}', { status: 400 })));
    const r = await signInWithGoogle(INIT, form({ redirectTo: "/budget", intent: "signup", ageAcknowledged: "yes" }));
    expect(r).toEqual({ error: "google-unavailable" });
    expect(h.jar.has("peic_age_ack")).toBe(false);
  });
});

describe("18+ acknowledgement: the return from Google (/auth/callback)", () => {
  const get = (qs: string) => callback(new Request(`https://www.pakeconintel.com/auth/callback${qs}`));
  const loc = (r: Response) => r.headers.get("location");
  const SIGNUP_NOTICE = "https://www.pakeconintel.com/signup?error=google-age-ack-required";
  const newGoogleUser = (meta: Record<string, unknown> = {}) => ({ identities: [{ provider: "google", identity_data: { email_verified: true } }], app_metadata: { provider: "google", providers: ["google"] }, user_metadata: { email_verified: true, full_name: "A Person", ...meta } });
  const exchange = (u: unknown) => h.auth.exchangeCodeForSession.mockResolvedValue({ data: { user: u, session: { access_token: "x" } }, error: null });
  const startedGoogle = () => h.jar.set("peic_oauth", { value: "google" });
  const acknowledgedNow = () => h.jar.set("peic_age_ack", { value: "1" });
  const sessionCookies = () => h.jar.set("sb-abcd1234-auth-token", { value: "session-payload" });
  const hasSessionCookie = () => [...h.jar.keys()].some((k) => k.startsWith("sb-"));

  it("a NEW Google account started from the login page (no box) is not kept: this session is ended and the visitor is sent to sign-up to acknowledge", async () => {
    startedGoogle();
    sessionCookies();
    h.jar.set("peic_after_auth", { value: "/budget" });
    exchange(newGoogleUser());
    const r = await get("?code=abc");
    expect(loc(r)).toBe(SIGNUP_NOTICE);
    expect(h.auth.signOut).toHaveBeenCalledTimes(1);
    expect(h.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(hasSessionCookie()).toBe(false);
    expect(h.jar.has("peic_after_auth")).toBe(false);
    expect(h.auth.updateUser).not.toHaveBeenCalled(); // nothing is recorded without the box
  });

  it("a NEW Google account whose holder ticked the box on the sign-up page: the acknowledgement is recorded, then the session is kept", async () => {
    startedGoogle();
    acknowledgedNow();
    h.jar.set("peic_after_auth", { value: "/budget" });
    exchange(newGoogleUser());
    const r = await get("?code=abc");
    expect(h.auth.updateUser).toHaveBeenCalledTimes(1);
    expect(h.auth.updateUser).toHaveBeenCalledWith({ data: { peic_age_ack: { version: "2026-12-08", acknowledged_at: expect.any(String), method: "google-signup" } } });
    expect(loc(r)).toBe("https://www.pakeconintel.com/budget");
    expect(h.auth.signOut).not.toHaveBeenCalled();
    expect(h.jar.has("peic_age_ack")).toBe(false); // used up
  });

  it("if the acknowledgement cannot be recorded, the session is not kept (fails closed)", async () => {
    startedGoogle();
    acknowledgedNow();
    exchange(newGoogleUser());
    h.auth.updateUser.mockResolvedValue({ error: { message: "network" } });
    const r = await get("?code=abc");
    expect(loc(r)).toBe("https://www.pakeconintel.com/login?error=google-failed");
    expect(h.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("a returning member with the acknowledgement on record signs in from the login page; nothing is written again", async () => {
    startedGoogle();
    exchange(newGoogleUser({ peic_age_ack: { version: "2026-12-08", acknowledged_at: "2026-12-10T08:00:00.000Z", method: "google-signup" } }));
    expect(loc(await get("?code=abc"))).toBe("https://www.pakeconintel.com/overview");
    expect(h.auth.updateUser).not.toHaveBeenCalled();
    expect(h.auth.signOut).not.toHaveBeenCalled();
  });

  it.each([
    ["no version", { acknowledged_at: "2026-12-10T08:00:00.000Z" }],
    ["an unparseable time", { version: "2026-12-08", acknowledged_at: "yesterday" }],
    ["a plain true", true],
    ["a string", "yes"],
  ])("a malformed record (%s) counts as no acknowledgement", async (_n, rec) => {
    startedGoogle();
    exchange(newGoogleUser({ peic_age_ack: rec }));
    expect(loc(await get("?code=abc"))).toBe(SIGNUP_NOTICE);
  });

  it("the acknowledgement cookie counts ONLY together with the Google marker of the same attempt", async () => {
    acknowledgedNow(); // no peic_oauth: e.g. a later e-mail-link return for an account that carries Google
    exchange(newGoogleUser());
    expect(loc(await get("?code=abc"))).toBe(SIGNUP_NOTICE);
    expect(h.auth.updateUser).not.toHaveBeenCalled();
    expect(h.jar.has("peic_age_ack")).toBe(false);
  });

  it("the cookie is single-use: a replayed callback cannot reuse an acknowledgement", async () => {
    startedGoogle();
    acknowledgedNow();
    exchange(newGoogleUser());
    await get("?code=abc");
    h.auth.updateUser.mockClear();
    startedGoogle(); // even a fresh marker without a fresh box
    exchange(newGoogleUser());
    expect(loc(await get("?code=abc"))).toBe(SIGNUP_NOTICE);
    expect(h.auth.updateUser).not.toHaveBeenCalled();
  });

  it("the account-linking guard runs first: an unverified e-mail identity is refused and nothing is recorded, even with the box ticked", async () => {
    startedGoogle();
    acknowledgedNow();
    exchange({ identities: [{ provider: "email", identity_data: { email_verified: false } }, { provider: "google", identity_data: { email_verified: true } }], app_metadata: { provider: "email", providers: ["email", "google"] } });
    expect(loc(await get("?code=abc"))).toBe("https://www.pakeconintel.com/login?error=google-needs-verification");
    expect(h.auth.updateUser).not.toHaveBeenCalled();
    expect(h.jar.has("peic_age_ack")).toBe(false);
  });

  it("an unverified Google address is refused before any acknowledgement is recorded", async () => {
    startedGoogle();
    acknowledgedNow();
    exchange({ identities: [{ provider: "google", identity_data: { email_verified: false } }], app_metadata: { provider: "google" } });
    expect(loc(await get("?code=abc"))).toBe("https://www.pakeconintel.com/login?error=google-failed");
    expect(h.auth.updateUser).not.toHaveBeenCalled();
  });

  it("the password-reset link is unaffected (recovery keeps working for a member without a record)", async () => {
    exchange({ identities: [{ provider: "email", identity_data: { email_verified: true } }, { provider: "google", identity_data: { email_verified: true } }], app_metadata: { provider: "email", providers: ["email", "google"] } });
    expect(loc(await get("?code=abc&next=/reset-password"))).toBe("https://www.pakeconintel.com/reset-password");
    expect(h.auth.signOut).not.toHaveBeenCalled();
  });

  it("a cancelled Google attempt clears the acknowledgement too", async () => {
    startedGoogle();
    acknowledgedNow();
    expect(loc(await get("?error=access_denied&error_code=access_denied"))).toBe("https://www.pakeconintel.com/login?error=google-cancelled");
    expect(h.jar.has("peic_age_ack")).toBe(false);
  });
});

