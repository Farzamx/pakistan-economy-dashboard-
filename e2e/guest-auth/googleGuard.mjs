// Real-browser (Chromium) checks of the Google account-linking guard (docs/google-signin.md, section 8), against the ISOLATED local server whose Supabase is the
// loopback mock (mockAuth.mjs). NOT part of `npm test`; same three steps as README.md. Nothing here talks to a real Supabase project or to Google: the browser that
// "pressed the Google button" is simulated by a sign-up (it stores the PKCE verifier exactly as the button does) plus the single-use marker cookie, and the mock
// answers the code exchange with four kinds of user (Google only, verified e-mail + Google, UNVERIFIED e-mail + Google, no identity information).
//
//   PEIC_E2E_BASE=http://localhost:3100 node e2e/guest-auth/googleGuard.mjs [width height name]
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const REPO = path.resolve(import.meta.dirname, "..", "..");
const require = createRequire(path.join(REPO, "package.json"));
const { chromium } = require("playwright-core");
const [w = "1440", h = "900", name = "google_guard"] = process.argv.slice(2);
const BASE = process.env.PEIC_E2E_BASE ?? "http://localhost:3100";
const OUT = path.join(process.env.PEIC_E2E_OUT ?? path.join(os.tmpdir(), "peic-e2e"), name);
fs.mkdirSync(OUT, { recursive: true });
const CHROME = process.env.PEIC_E2E_CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const MEMBER = { email: "member@peic.test", password: "correct-horse-1" };
const MOCK_BASE = `http://127.0.0.1:${process.env.PEIC_E2E_MOCK_PORT ?? "54329"}`;
const PASSWORD_SUBMIT = 'form:has(input[name="password"]) button[type="submit"]';

let ok = 0; const bad = []; const errors = [];
const check = (cond, label) => { if (cond) ok++; else bad.push(label); console.log(`${cond ? "  ok  " : "  FAIL"} ${label}`); };
const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const newCtx = async () => {
  const ctx = await browser.newContext({ viewport: { width: +w, height: +h }, colorScheme: "dark", reducedMotion: "reduce" });
  await ctx.addInitScript(() => { try { localStorage.setItem("dashboard-theme", "dark"); localStorage.setItem("peic-mobile-welcome-dismissed", "1"); } catch { /* storage blocked */ } });
  await ctx.route(/google-analytics\.com|googletagmanager\.com|doubleclick\.net/, (r) => r.abort());
  return ctx;
};
const pathOf = (page) => new URL(page.url()).pathname;
const sessionCookies = async (ctx) => (await ctx.cookies()).filter((c) => /^sb-.*-auth-token(\.\d+)?$/.test(c.name) && c.value);
async function fillSubmit(page, fields) {
  for (const [n, value] of Object.entries(fields)) await page.locator(`input[name="${n}"]`).fill(value);
  await page.locator(PASSWORD_SUBMIT).click();
}

{ // 7d. Google account-linking guard (G.24): the callback judges the user the exchange returns, before any protected page. The mock returns four kinds of user.
  // A browser that "pressed the Google button" is simulated by: a sign-up (which stores the PKCE verifier, as the Google button does) + the single-use marker cookie.
  const googleReturn = async (code, { marker = "google", dest = "/budget" } = {}) => {
    const ctx = await newCtx(); const page = await ctx.newPage(); page.on("pageerror", (e) => errors.push(String(e).slice(0, 160)));
    await page.goto(`${BASE}/signup?redirect=${encodeURIComponent(dest)}`, { waitUntil: "domcontentloaded", timeout: 240000 }); await page.waitForTimeout(1200);
    await fillSubmit(page, { email: "new@peic.test", password: "a-long-password-1", confirmPassword: "a-long-password-1" });
    await page.waitForURL((u) => u.pathname === "/login", { timeout: 60000, waitUntil: "commit" }); await page.waitForTimeout(1200);
    if (marker) await ctx.addCookies([{ name: "peic_oauth", value: marker, url: BASE, httpOnly: true, sameSite: "Lax" }]);
    await page.goto(`${BASE}/auth/callback?code=${code}`, { waitUntil: "domcontentloaded", timeout: 240000 });
    await page.waitForLoadState("networkidle", { timeout: 60000 }).catch(() => {}); await page.waitForTimeout(1500);
    return { ctx, page };
  };
  const logouts = async () => (await (await fetch(`${MOCK_BASE}/__mock/logouts`)).json());
  const cookieNames = async (ctx) => (await ctx.cookies()).map((c) => c.name);

  // unsafe: unverified e-mail identity + Google (user_metadata says email_verified true: ignored)
  const before = (await logouts()).length;
  let { ctx, page } = await googleReturn("mock-google-unverified-email-code");
  check(pathOf(page) === "/login" && /error=google-needs-verification/.test(page.url()), "guard: unverified e-mail identity + Google is sent to /login?error=google-needs-verification");
  check(!/budget/.test(page.url()), "…and not to the page the member asked for");
  check((await sessionCookies(ctx)).length === 0, "…with no session cookie in the browser");
  const names = await cookieNames(ctx);
  check(!names.includes("peic_after_auth") && !names.includes("peic_oauth") && !names.some((n) => /code-verifier/.test(n)), "…and the remembered destination, the Google marker and the PKCE verifier are cleared");
  const notice = page.getByTestId("login-notice-google-needs-verification");
  const noticeText = ((await notice.innerText().catch(() => "")) || "");
  check(await notice.isVisible().catch(() => false) && /ownership of that email has not been verified/i.test(noticeText), "…and the login page explains that the existing account's e-mail must be verified before Google sign-in can be used");
  check(!/@|identity|provider|supabase|token|google-needs/i.test(noticeText.replace(/Google sign-in/g, "")), "…without any address, identity or provider detail");
  check((await page.locator('input[name="email"]').isEnabled()) && (await page.locator('input[name="password"]').isEnabled()) && (await page.getByTestId("google-signin-button").count()) >= 0, "…and the password form stays usable");
  const lo = await logouts();
  check(lo.length === before + 1 && lo[lo.length - 1] === "local", `the refused session was revoked with LOCAL scope (${lo.slice(before).join(",") || "none"})`);
  await page.screenshot({ path: `${OUT}/google_needs_verification_notice.png` });
  // password login still works for the same browser right after the refusal
  await page.locator('input[name="email"]').fill(MEMBER.email); await page.locator('input[name="password"]').fill(MEMBER.password); await page.locator(PASSWORD_SUBMIT).click();
  await page.waitForURL((u) => u.pathname !== "/login", { timeout: 60000, waitUntil: "commit" }); await page.waitForTimeout(1500);
  check(pathOf(page) !== "/login" && (await sessionCookies(ctx)).length >= 1, "…and the member can sign in with the password straight afterwards");
  // replay of the same callback URL: no marker and no verifier any more
  await page.goto(`${BASE}/auth/callback?code=mock-google-unverified-email-code`, { waitUntil: "domcontentloaded", timeout: 240000 }); await page.waitForTimeout(1200);
  await ctx.close();
  const c2 = await newCtx(); const p2 = await c2.newPage();
  await p2.goto(`${BASE}/auth/callback?code=mock-google-unverified-email-code`, { waitUntil: "domcontentloaded", timeout: 240000 }); await p2.waitForTimeout(1200);
  check(pathOf(p2) === "/login" && /error=auth-callback-failed/.test(p2.url()) && (await sessionCookies(c2)).length === 0, "a replayed or forged callback (no PKCE verifier in this browser) gets no session");
  await c2.close();
  // forged marker value
  ({ ctx, page } = await googleReturn("mock-google-unverified-email-code", { marker: "yes" }));
  check(pathOf(page) === "/login" && /error=google-needs-verification/.test(page.url()) && (await sessionCookies(ctx)).length === 0, "an account that carries a Google identity is judged even when the Google marker cookie is missing or forged");
  await ctx.close();

  // safe: Google only, and verified e-mail identity + Google
  for (const [code, label] of [["mock-google-only-code", "Google-only user"], ["mock-google-verified-email-code", "verified e-mail identity + Google"]]) {
    ({ ctx, page } = await googleReturn(code));
    await page.waitForURL((u) => u.pathname === "/budget", { timeout: 60000, waitUntil: "commit" }).catch(() => {}); await page.waitForTimeout(1500);
    check(pathOf(page) === "/budget" && (await sessionCookies(ctx)).length >= 1, `guard: ${label} is allowed and lands on the page asked for`);
    check(!(await cookieNames(ctx)).includes("peic_oauth") && !(await cookieNames(ctx)).includes("peic_after_auth"), "…and the one-use cookies are used up");
    await ctx.close();
  }
  // unknown: no identity list at all -> fail safe with the generic failure notice
  const b2 = (await logouts()).length;
  ({ ctx, page } = await googleReturn("mock-google-no-identities-code"));
  check(pathOf(page) === "/login" && /error=google-failed/.test(page.url()) && (await sessionCookies(ctx)).length === 0, "guard: missing identity information fails safe (no session, google-failed notice)");
  check((await logouts()).slice(b2).includes("local") && !(await logouts()).slice(b2).includes("global"), "…revoked with local scope only");
  await ctx.close();
  // the e-mail confirmation link of an ordinary account is untouched by the guard
  const c3 = await newCtx(); const p3 = await c3.newPage();
  await p3.goto(`${BASE}/signup?redirect=${encodeURIComponent("/budget")}`, { waitUntil: "domcontentloaded", timeout: 240000 }); await p3.waitForTimeout(1200);
  await fillSubmit(p3, { email: "new@peic.test", password: "a-long-password-1", confirmPassword: "a-long-password-1" });
  await p3.waitForURL((u) => u.pathname === "/login", { timeout: 60000, waitUntil: "commit" }); await p3.waitForTimeout(1000);
  await p3.goto(`${BASE}/auth/callback?code=mock-valid-code`, { waitUntil: "domcontentloaded", timeout: 240000 });
  await p3.waitForURL((u) => u.pathname === "/budget", { timeout: 120000, waitUntil: "commit" }).catch(() => {}); await p3.waitForTimeout(1000);
  check(pathOf(p3) === "/budget" && (await sessionCookies(c3)).length >= 1, "guard: an ordinary e-mail confirmation link (no Google identity) is unaffected");
  await c3.close();
}

await browser.close();
console.log(`\n${ok} passed, ${bad.length} failed`);
if (errors.length) console.log("page errors:", errors.slice(0, 5));
if (bad.length) { console.log("FAILED:\n - " + bad.join("\n - ")); process.exit(1); }
