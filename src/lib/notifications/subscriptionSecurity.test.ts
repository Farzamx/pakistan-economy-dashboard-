// Application-level tests of newsletter signup and confirmation: the server module and the two route handlers, with the database and the e-mail service
// replaced by fakes. Synthetic data only. The database side (limits, expiry, replay, permissions) is executed by supabase/proposed/verify-0060.mjs.

import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { rpc, sendEmail, deferred } = vi.hoisted(() => ({ rpc: vi.fn(), sendEmail: vi.fn(), deferred: [] as (() => unknown)[] }));

vi.mock("@/lib/supabase/publicDataClient", () => ({ createPublicDataClient: () => ({ rpc }) }));
vi.mock("@/lib/email/resend", () => ({ sendEmail }));
// The handler's own members-only check (G.24) is covered in src/lib/memberHandlerRefusal.test.ts; here the caller is a signed-in member.
vi.mock("@/lib/auth/requireMemberApi", () => ({ requireMemberApi: async () => null }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: (fn: () => unknown) => void deferred.push(fn) }));

import { POST as subscribe } from "@/app/api/subscribers/subscribe/route";
import { GET as openLink, POST as confirm } from "@/app/api/subscribers/verify/route";

const SECRET = "synthetic-worker-secret";
const EMAIL = "reader@example.invalid";
const CODE = "A".repeat(21) + "-_" + "b".repeat(20); // 43 characters, the shape the app issues
const UNSUBSCRIBE = "f".repeat(64);
const sha = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");

const ok = (data: unknown) => ({ data, error: null });
const accepted = (send: boolean) => ok({ allowed: true, send });

const post = (body: unknown, headers: Record<string, string> = {}) =>
  subscribe(new Request("https://example.invalid/api/subscribers/subscribe", {
    method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.7", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  }));
const get = (token?: string) => openLink(new Request(`https://example.invalid/api/subscribers/verify${token === undefined ? "" : `?token=${encodeURIComponent(token)}`}`));
const submit = (token: string) =>
  confirm(new Request("https://example.invalid/api/subscribers/verify", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "x-forwarded-for": "198.51.100.8" },
    body: new URLSearchParams({ token }).toString(),
  }));
const runDeferred = async () => { for (const fn of deferred.splice(0)) await fn(); };
const logged: string[] = [];

beforeEach(() => {
  rpc.mockReset();
  sendEmail.mockReset().mockResolvedValue({ success: true, id: "msg_1" });
  deferred.length = 0;
  logged.length = 0;
  for (const level of ["log", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation((...a) => void logged.push(a.map(String).join(" ")));
  vi.stubEnv("NOTIFICATION_WORKER_SECRET", SECRET);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

describe("signup: the code is created by the server and only its hash reaches the database", () => {
  it("calls request_subscription with the worker secret and a SHA-256 hash, and e-mails the matching code", async () => {
    rpc.mockResolvedValue(accepted(true));
    const res = await post({ email: "  Reader@Example.INVALID " });
    expect(res.status).toBe(200);
    expect(rpc).toHaveBeenCalledTimes(1);
    const [name, args] = rpc.mock.calls[0];
    expect(name).toBe("request_subscription");
    expect(args).toMatchObject({ p_internal_secret: SECRET, p_email: EMAIL, p_ip: "198.51.100.7" });
    expect(args.p_token_hash).toMatch(/^[0-9a-f]{64}$/);

    expect(sendEmail).not.toHaveBeenCalled(); // sent after the response, so its timing says nothing about the address
    await runDeferred();
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const mail = sendEmail.mock.calls[0][0];
    expect(mail.to).toBe(EMAIL);
    const code = /verify\?token=([A-Za-z0-9_-]{43})(?![A-Za-z0-9_-])/.exec(mail.text)![1];
    expect(sha(code)).toBe(args.p_token_hash);
    expect(mail.html).toContain(code);
    expect(JSON.stringify(args)).not.toContain(code);
  });

  it("issues a different, unpredictable code every time", async () => {
    rpc.mockResolvedValue(accepted(true));
    for (let i = 0; i < 20; i++) await post({ email: EMAIL });
    expect(new Set(rpc.mock.calls.map((c) => c[1].p_token_hash)).size).toBe(20);
  });
});

describe("signup: nothing is disclosed", () => {
  it("answers a new, a pending, a confirmed and an unsubscribed address identically", async () => {
    const answers: string[] = [];
    for (const send of [true, true, false, true]) { // the database decides; verified / bounced / complained give send=false
      rpc.mockResolvedValueOnce(accepted(send));
      const res = await post({ email: EMAIL });
      answers.push(JSON.stringify([res.status, await res.text(), [...res.headers]]));
    }
    expect(new Set(answers).size).toBe(1);
    expect(JSON.parse(answers[0])[1]).toBe('{"success":true}');
  });

  it("never returns a code, token or hash to the caller, even if the database were to send one", async () => {
    rpc.mockResolvedValue(ok({ allowed: true, send: true, verification_token: CODE, unsubscribe_token: UNSUBSCRIBE, already_verified: true }));
    const body = await (await post({ email: EMAIL })).text();
    expect(body).toBe('{"success":true}');
  });

  it("gives the same answer when the e-mail cannot be sent, and sends nothing when the database says not to", async () => {
    rpc.mockResolvedValue(accepted(false));
    await post({ email: EMAIL });
    await runDeferred();
    expect(sendEmail).not.toHaveBeenCalled();
    rpc.mockResolvedValue(accepted(true));
    sendEmail.mockResolvedValue({ success: false, error: "rejected" });
    const res = await post({ email: EMAIL });
    await runDeferred();
    expect([res.status, await res.text()]).toEqual([200, '{"success":true}']);
  });

  it("does not pass database error text to the caller, and logs no address, code or secret", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "23505", message: `duplicate key (email)=(${EMAIL})` } });
    const res = await post({ email: EMAIL });
    expect(res.status).toBe(500);
    expect(await res.text()).toBe('{"success":false,"error":"server_error"}');
    rpc.mockResolvedValue(accepted(true));
    await post({ email: EMAIL });
    await runDeferred();
    const all = logged.join("\n");
    expect(all).not.toContain(EMAIL);
    expect(all).not.toContain(SECRET);
    expect(all).not.toMatch(/token=/);
  });
});

describe("signup: limits, bad input and missing configuration", () => {
  it.each([["ip_rate_limited", 600], ["email_cooldown", 42]])("passes on %s as 429 with Retry-After and sends nothing", async (reason, seconds) => {
    rpc.mockResolvedValue(ok({ allowed: false, reason, retry_after_seconds: seconds }));
    const res = await post({ email: EMAIL });
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe(String(seconds));
    expect(await res.json()).toEqual({ success: false, error: reason, retryAfterSeconds: seconds });
    expect(deferred).toHaveLength(0);
  });

  it.each([["not json", "{"], ["no e-mail", {}], ["a bad address", { email: "nobody" }], ["an over-long address", { email: `${"a".repeat(250)}@x.invalid` }]])(
    "refuses %s without touching the database", async (_label, body) => {
      const res = await post(body);
      expect(res.status).toBe(400);
      expect(rpc).not.toHaveBeenCalled();
    });

  it("fails closed when the server has no worker secret", async () => {
    vi.stubEnv("NOTIFICATION_WORKER_SECRET", "");
    expect((await post({ email: EMAIL })).status).toBe(500);
    expect(rpc).not.toHaveBeenCalled();
    expect((await submit(CODE)).status).toBe(503);
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("confirmation: opening the link changes nothing", () => {
  it("shows a button and calls no database function (mail scanners that open links confirm nobody)", async () => {
    const res = await get(CODE);
    const html = await res.text();
    expect(res.status).toBe(200);
    expect(html).toMatch(/<form method="post" action="\/api\/subscribers\/verify">/);
    expect(html).toContain(`<input type="hidden" name="token" value="${CODE}">`);
    expect(rpc).not.toHaveBeenCalled();
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
  });

  it.each([["no token", undefined], ["a short one", "abc"], ["markup", `"><script>alert(1)</script>`], ["a legacy 64-character one", "a".repeat(64)]])(
    "refuses %s without reflecting it", async (_label, token) => {
      const res = await get(token);
      const html = await res.text();
      expect(res.status).toBe(400);
      expect(html).not.toContain("<form");
      expect(html).not.toContain("<script>alert");
      expect(rpc).not.toHaveBeenCalled();
    });
});

describe("confirmation: submitting the button", () => {
  it("sends only the hash with the worker secret, and shows the manage link once", async () => {
    rpc.mockResolvedValue(ok({ success: true, unsubscribe_token: UNSUBSCRIBE }));
    const res = await submit(CODE);
    expect(rpc).toHaveBeenCalledWith("confirm_subscription", { p_internal_secret: SECRET, p_token_hash: sha(CODE), p_ip: "198.51.100.8" });
    const html = await res.text();
    expect(res.status).toBe(200);
    expect(html).toContain("Subscription Confirmed");
    expect(html).toContain(`/subscriptions/manage?token=${UNSUBSCRIBE}`);
    expect(html).not.toContain(CODE);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(logged.join("\n")).not.toContain(CODE);
  });

  it("answers invalid, expired and already used codes with one page that reveals nothing", async () => {
    rpc.mockResolvedValue(ok({ success: false, error: "invalid_or_expired", unsubscribe_token: UNSUBSCRIBE }));
    const res = await submit(CODE);
    const html = await res.text();
    expect(res.status).toBe(400);
    expect(html).toContain("Link Expired or Invalid");
    expect(html).not.toContain(UNSUBSCRIBE);
    expect(html).not.toContain("Already Subscribed");
  });

  it("refuses a malformed code without a database call", async () => {
    expect((await submit("short")).status).toBe(400);
    expect((await confirm(new Request("https://example.invalid/api/subscribers/verify", { method: "POST" }))).status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("answers the brute-force limit with 429", async () => {
    rpc.mockResolvedValue(ok({ success: false, error: "rate_limited", retry_after_seconds: 900 }));
    const res = await submit(CODE);
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("900");
  });

  it("answers a database failure with 503 and no detail", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "57014", message: `statement timeout for ${EMAIL}` } });
    const res = await submit(CODE);
    expect(res.status).toBe(503);
    expect(await res.text()).not.toContain("statement timeout");
    expect(logged.join("\n")).not.toContain(EMAIL);
  });
});

describe("source guards", () => {
  const root = process.cwd();
  const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8").replace(/\r\n/g, "\n");
  const sources = (dir: string): string[] => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? sources(`${dir}/${e.name}`) : /\.(ts|tsx|mts|mjs)$/.test(e.name) && !/\.test\./.test(e.name) ? [`${dir}/${e.name}`] : []);

  it("no application or script code calls the functions 0060b closes", () => {
    const hits = [...sources("src"), ...sources("scripts")].filter((f) => /rpc\(\s*["'](subscribe_email|verify_subscriber|check_subscribe_rate_limit)["']/.test(read(f)));
    expect(hits).toEqual([]);
  });

  it("the e-mail sender does not log recipient addresses", () => {
    const logs = read("src/lib/email/resend.ts").split("\n").filter((l) => l.includes("console."));
    expect(logs.length).toBeGreaterThan(0);
    for (const line of logs) expect(line).not.toMatch(/params\.to|item\.to|\.email\b/);
  });

  it("0060a: both functions use the NULL-safe secret check, an empty search_path, and are anon-only", () => {
    const sql = read("supabase/proposed/0060a_subscription_secret_functions.sql");
    expect(sql.match(/if public\.check_internal_secret\('notification_worker', p_internal_secret\) is not true then/g)).toHaveLength(2);
    expect(sql).not.toMatch(/if\s+not\s+public\.check_internal_secret/i);
    expect(sql.match(/set search_path = ''/g)).toHaveLength(3);
    for (const sig of ["request_subscription(text, text, text, text, text)", "confirm_subscription(text, text, text)"]) {
      expect(sql).toContain(`revoke all on function public.${sig} from public, anon, authenticated, service_role;`);
      expect(sql).toContain(`grant execute on function public.${sig} to anon;`);
    }
  });

  it("0060b revokes the three legacy functions from every API role and leaves unsubscribe alone", () => {
    const sql = read("supabase/proposed/0060b_revoke_legacy_subscription_functions.sql").replace(/--.*$/gm, ""); // statements only, not the header comment
    for (const sig of ["subscribe_email(text, text)", "verify_subscriber(text)", "check_subscribe_rate_limit(text, text)"]) {
      expect(sql).toContain(`revoke execute on function public.${sig} from public, anon, authenticated, service_role;`);
    }
    expect(sql).not.toMatch(/revoke[^;]*unsubscribe_subscriber/i);
    expect(sql).not.toMatch(/\bdrop\b/i);
  });
});
