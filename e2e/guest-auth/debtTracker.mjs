// Real-browser + raw-HTTP coverage of the Public Debt Tracker (/debt-tracker) against the ISOLATED local server (see README.md; never a server that uses .env.local).
//
//   PEIC_E2E_BASE=http://localhost:3100 node e2e/guest-auth/debtTracker.mjs 1440 900 debt_desktop_dark dark
//   PEIC_E2E_BASE=http://localhost:3100 node e2e/guest-auth/debtTracker.mjs 390 844 debt_mobile_light light
//
// Guest: the page and both APIs refuse without content. Member: the page renders, the counter is labelled as an estimate and advances, the toggles work,
// Official-only shows SBP's figure, the browser does not poll the API, nothing overflows horizontally, no page errors; reduced motion slows the counter.
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const REPO = path.resolve(import.meta.dirname, "..", "..");
const require = createRequire(path.join(REPO, "package.json"));
const { chromium } = require("playwright-core");
const [w = "1440", h = "900", name = "debt", scheme = "dark"] = process.argv.slice(2);
const BASE = process.env.PEIC_E2E_BASE ?? "http://localhost:3100";
const OUT = path.join(process.env.PEIC_E2E_OUT ?? path.join(os.tmpdir(), "peic-e2e"), name);
fs.mkdirSync(OUT, { recursive: true });
const CHROME = process.env.PEIC_E2E_CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const MEMBER = { email: "member@peic.test", password: "correct-horse-1" };
const PASSWORD_SUBMIT = 'form:has(input[name="password"]) button[type="submit"]';

let ok = 0; const bad = []; const errors = [];
const check = (cond, label) => { if (cond) ok++; else bad.push(label); console.log(`${cond ? "  ok  " : "  FAIL"} ${label}`); };

// ── guest, raw HTTP ──
{
  const r = await fetch(`${BASE}/debt-tracker`, { redirect: "manual" });
  const body = await r.text();
  check(r.status === 307 && new URL(r.headers.get("location"), BASE).pathname === "/login" && new URL(r.headers.get("location"), BASE).searchParams.get("next") === "/debt-tracker",
    `guest GET /debt-tracker -> 307 /login?next=/debt-tracker (got ${r.status} ${r.headers.get("location")})`);
  check(!/85,668|Live estimate|debt-counter/.test(body), "…and the redirect body carries no tracker content");
  for (const p of ["/api/debt/overview", "/api/debt/history?range=5y", "/api/debt/history?range=bogus"]) {
    const a = await fetch(BASE + p, { redirect: "manual" });
    const t = await a.text();
    check(a.status === 401 && /no-store/.test(a.headers.get("cache-control") ?? "") && !/totalBn|grossPublic/.test(t), `guest ${p} -> 401 no-store, no data (got ${a.status})`);
  }
  const forged = await fetch(`${BASE}/api/debt/overview`, { headers: { cookie: "sb-127-auth-token=base64-eyJmb3JnZWQiOnRydWV9" }, redirect: "manual" });
  check(forged.status === 401, `forged session cookie on /api/debt/overview -> 401 (got ${forged.status})`);
}

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
async function memberPage(reducedMotion) {
  const ctx = await browser.newContext({ viewport: { width: +w, height: +h }, colorScheme: scheme, reducedMotion });
  await ctx.addInitScript((s) => { try { localStorage.setItem("dashboard-theme", s); localStorage.setItem("peic-mobile-welcome-dismissed", "1"); sessionStorage.setItem("peic-mobile-welcome-dismissed", "1"); } catch { /* storage blocked */ } }, scheme);
  await ctx.route(/google-analytics\.com|googletagmanager\.com|doubleclick\.net/, (r) => r.abort());
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
  await page.goto(`${BASE}/login?next=${encodeURIComponent("/debt-tracker")}`, { waitUntil: "domcontentloaded", timeout: 240000 });
  await page.locator('input[name="email"]').fill(MEMBER.email); await page.locator('input[name="password"]').fill(MEMBER.password);
  await page.locator(PASSWORD_SUBMIT).click();
  await page.waitForURL((u) => u.pathname === "/debt-tracker", { timeout: 120000, waitUntil: "commit" });
  await page.getByTestId("debt-counter").waitFor({ timeout: 120000 });
  await page.waitForTimeout(1500);
  const b = page.getByRole("button", { name: /Continue on Mobile/i }); if (await b.isVisible().catch(() => false)) { await b.click().catch(() => {}); await page.waitForTimeout(250); }
  return { ctx, page };
}
const value = async (page) => Number(await page.getByTestId("debt-counter").getAttribute("data-value"));

// ── member, motion allowed ──
{
  const { ctx, page } = await memberPage("no-preference");
  const apiCalls = [];
  page.on("request", (r) => { if (r.url().includes("/api/debt/")) apiCalls.push(r.url()); });
  check(/Pakistan Public Debt Tracker/.test(await page.locator("h1").first().innerText()), "member lands on /debt-tracker after login (h1)");
  const head = await page.locator("#debt-counter-title").innerText();
  check(/Estimated/i.test(head) && /live model/i.test(head), "the live counter is labelled 'Estimated · live model'");
  const v1 = await value(page); await page.waitForTimeout(2500); const v2 = await value(page);
  check(v1 > 85_668e9 && v2 > v1, `the counter advances (${v1} -> ${v2}, +${v2 - v1} PKR in 2.5 s)`);
  check((v2 - v1) / 2.5 < 400_000, "…at the modelled rate (< PKR 400,000 a second)");
  await page.screenshot({ path: `${OUT}/member_top.png` });
  await page.screenshot({ path: `${OUT}/member_full.png`, fullPage: true });

  await page.getByRole("radio", { name: "USD" }).click(); await page.waitForTimeout(400);
  const usd = await value(page);
  check(usd > 250e9 && usd < 400e9 && /USD/.test(await page.getByTestId("debt-counter").innerText()), `USD toggle shows the USD estimate (${usd})`);
  await page.getByRole("radio", { name: "PKR" }).click();
  await page.getByRole("radio", { name: "Official only" }).click(); await page.waitForTimeout(400);
  const off = page.getByTestId("debt-counter");
  check((await off.getAttribute("data-mode")) === "official" && /85,668\.2/.test(await off.innerText()), "Official only shows SBP's published 85,668.2 billion");
  check(/Official · SBP · provisional/i.test(await page.locator("#debt-counter-title").innerText()), "…labelled 'Official · SBP · provisional'");
  const o1 = await value(page); await page.waitForTimeout(1500);
  check(o1 === (await value(page)), "…and does not move");
  await page.screenshot({ path: `${OUT}/member_official.png` });
  await page.getByRole("radio", { name: "Live estimate" }).click();

  const overflow = await page.evaluate(() => document.scrollingElement.scrollWidth - window.innerWidth);
  check(overflow <= 1, `no horizontal page overflow (${overflow}px)`);
  for (const id of ["methodology", "sources", "timeline"]) check((await page.locator(`#${id}`).count()) === 1, `#${id} section present`);
  const text = await page.locator("body").innerText();
  for (const s of ["Domestic", "External", "Interest", "Debt-to-GDP", "Not public debt", "Census 2023"]) check(new RegExp(s, "i").test(text), `page mentions "${s}"`);
  check(!/NaN|undefined|Infinity/.test(text), "no NaN / undefined / Infinity rendered");

  // members' own API calls work and are not cached
  const api = await page.evaluate(async () => {
    const a = await fetch("/api/debt/overview", { cache: "no-store" });
    const b = await fetch("/api/debt/history?range=bogus", { cache: "no-store" });
    const c = await fetch("/api/debt/history?range=10y", { cache: "no-store" });
    return { a: a.status, ac: a.headers.get("cache-control"), b: b.status, c: c.status, n: (await c.json()).quarterly?.length };
  });
  check(api.a === 200 && /private/.test(api.ac) && /no-store/.test(api.ac), `member /api/debt/overview -> 200 private, no-store (${api.a} ${api.ac})`);
  check(api.b === 400 && api.c === 200 && api.n > 30, `member history: invalid range 400, 10y 200 with ${api.n} quarters`);

  // no per-second polling: the counter ran for > 5 s of this test; the only /api/debt calls are the three above
  check(apiCalls.length === 3, `the page itself made no /api/debt requests while ticking (saw ${apiCalls.length - 3} extra)`);
  await ctx.close();
}

// ── member, reduced motion ──
{
  const { ctx, page } = await memberPage("reduce");
  const v1 = await value(page); await page.waitForTimeout(2000); const v2 = await value(page);
  check(v1 === v2, "reduced motion: the counter does not tick every frame (unchanged over 2 s)");
  const transitions = await page.locator('[data-testid="debt-counter"] [style*="transition"]').evaluateAll((els) => els.filter((e) => !/none/.test(e.style.transition)).length);
  check(transitions === 0, "reduced motion: no digit roll animation");
  await page.waitForTimeout(4000);
  check((await value(page)) > v2, "reduced motion: still updates, about every 5 s");
  await ctx.close();
}

await browser.close();
check(errors.length === 0, `no page errors (${errors.join(" | ")})`);
console.log(`\n${ok} passed, ${bad.length} failed${bad.length ? `:\n - ${bad.join("\n - ")}` : ""}\nscreenshots: ${OUT}`);
process.exit(bad.length ? 1 : 0);
