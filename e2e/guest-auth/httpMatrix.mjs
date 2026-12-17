// Raw-HTTP matrix against the ISOLATED local server (Supabase = the loopback mock): every page and route handler that exists, as a guest, with a forged session and
// with a valid session; plus framework headers and data endpoints. No browser, so nothing here can be "helped" by client-side code.
//   PEIC_E2E_BASE=http://localhost:3100 node e2e/guest-auth/httpMatrix.mjs
import fs from "node:fs";
import path from "node:path";
import { ADMIN_TEST_USER_ID } from "./constants.mjs";

const BASE = process.env.PEIC_E2E_BASE ?? "http://localhost:3100";
const APP = path.resolve(import.meta.dirname, "..", "..", "src", "app");
function collect(dir = APP, parts = []) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name.startsWith("@") || e.name.startsWith("_")) continue;
      const group = /^\(.*\)$/.test(e.name);
      const seg = group ? null : /^\[\[?\.\.\./.test(e.name) ? "x/y" : /^\[.+\]$/.test(e.name) ? "x" : e.name;
      out.push(...collect(full, seg === null ? parts : [...parts, seg]));
    } else if (e.name === "page.tsx" || e.name === "route.ts") out.push({ kind: e.name === "page.tsx" ? "page" : "handler", url: "/" + parts.join("/") });
  }
  return out;
}
const ROUTES = collect();
const ROOT_REDIRECTS = new Set(["/home"]); // G.44: a permanent (308) redirect to "/" (G.25 to G.43: "/" and "/home" both went to /overview)
const OPEN_PAGES = new Set(["/", "/overview", "/login", "/signup", "/forgot-password", "/reset-password", "/privacy", "/terms", "/pakistan-government-debt", "/methodology", "/about", "/forex"]); // G.41: Government Debt, Methodology, About; G45: Forex
const OPEN_HANDLERS = new Set(["/api/admin/diagnostics", "/api/admin/global-markets-freshness", "/api/admin/health", "/api/admin/sbp-freshness", "/api/assistant", "/api/assistant/translate", "/api/cron/global-markets-freshness", "/api/cron/macro-intelligence-snapshot", "/api/cron/process-notification-jobs", "/api/cron/sbp-ingestion-watchdog", "/api/cron/sync-economic-calendar", "/api/cron/weekly-intelligence", "/api/revalidate-fx", "/api/subscribers/unsubscribe", "/api/subscribers/verify", "/api/webhooks/resend", "/auth/callback"]);

let ok = 0; const bad = [];
const check = (c, l) => { if (c) ok++; else bad.push(l); };
const b64u = (o) => Buffer.from(typeof o === "string" ? o : JSON.stringify(o)).toString("base64url");
const now = () => Math.floor(Date.now() / 1000);
const USER = { id: "11111111-1111-4111-8111-111111111111", aud: "authenticated", role: "authenticated", email: "member@peic.test" };
const sessionCookie = (token) => `sb-127-auth-token=base64-${b64u({ access_token: token, token_type: "bearer", expires_in: 3600, expires_at: now() + 3600, refresh_token: "mock-refresh", user: USER })}`;
const GOOD = sessionCookie(`${b64u({ alg: "HS256" })}.${b64u({ sub: USER.id, exp: now() + 3600 })}.mocksig`);
const FORGED = sessionCookie(`${b64u({ alg: "HS256" })}.${b64u({ sub: USER.id, exp: now() + 3600 })}.forged`);
const get = (p, init = {}) => fetch(BASE + p, { redirect: "manual", ...init });
const loc = (r) => { const l = r.headers.get("location"); return l ? new URL(l, BASE) : null; };

// 1. GUEST, every page
const pages = ROUTES.filter((r) => r.kind === "page");
let guestRedirects = 0, guestOpen = 0, leaks = 0, guestRoot = 0;
for (const p of pages) {
  const r = await get(p.url); const text = await r.text();
  if (ROOT_REDIRECTS.has(p.url)) { const l0 = loc(r); check(r.status === 308 && l0?.pathname === "/" && l0.search === "" && (text === "/" || text === "") && r.headers.get("cache-control") === "no-store", `guest ${p.url} -> ${r.status} ${l0?.pathname}${l0?.search} (wanted 308 /)`); guestRoot++; continue; }
  if (OPEN_PAGES.has(p.url)) { check(r.status === 200, `guest open page ${p.url} -> ${r.status}`); guestOpen++; continue; }
  const l = loc(r);
  const good = r.status === 307 && l?.pathname === "/login" && l.searchParams.get("next") === p.url && !l.searchParams.has("redirect");
  check(good, `guest ${p.url} -> ${r.status} ${l?.pathname}${l?.search}`);
  if (good) guestRedirects++;
  // Next writes the redirect target as the body of a 307; that is the ONLY thing allowed in it (no page content), and the response must not be cacheable.
  if (text !== (l ? l.pathname + l.search : "") || r.headers.get("cache-control") !== "no-store") { leaks++; check(false, `guest ${p.url}: body is not just the redirect target, or the response is cacheable`); }
}
console.log(`pages: ${pages.length} | open (200): ${guestOpen} | /home redirects to /: ${guestRoot} | guest redirected to /login?next=<page>: ${guestRedirects} | bodies/caching problems: ${leaks}`);

// 2. GUEST, every route handler
const handlers = ROUTES.filter((r) => r.kind === "handler");
const ok401 = [], openOnes = [];
for (const h of handlers) {
  const r = await get(h.url); const t = await r.text();
  if (OPEN_HANDLERS.has(h.url)) { openOnes.push(`${h.url}=${r.status}`); check(!(r.status === 401 && t.includes("login_required")) && !(r.status === 307 && (loc(r)?.searchParams.has("next") || loc(r)?.searchParams.has("redirect"))), `open handler ${h.url} must not be gated by login (${r.status})`); continue; }
  check(r.status === 401 && t.includes("login_required"), `guest ${h.url} -> ${r.status} (wanted 401 login_required)`);
  if (r.status === 401) ok401.push(h.url);
}
console.log(`handlers: ${handlers.length} | members-only answered 401 to a guest: ${ok401.length} | open by design: ${openOnes.length}`);
console.log("  open handlers (status without a session):", openOnes.map((x) => x.replace("/api/", "")).join(" "));

// 3. framework headers / credentials do not help a guest
const variants = [{ rsc: "1" }, { rsc: "1", "next-router-prefetch": "1" }, { "x-nextjs-data": "1" }, { "x-middleware-prefetch": "1" }, { "x-middleware-subrequest": "proxy:proxy:proxy:proxy:proxy" }, { authorization: "Bearer anything" }, { "x-forwarded-host": "www.pakeconintel.com" }, { cookie: "peic_after_auth=/overview" }, { cookie: "sb-127-auth-token=" }];
let hdrOk = 0;
for (const h of variants) for (const p of ["/budget", "/pakistan-bond-yields?_rsc=abc", "/download-datasets", "/budget.rsc"]) { const r = await get(p, { headers: h }); const good = r.status === 307 && loc(r)?.pathname === "/login"; check(good, `guest + ${JSON.stringify(h)} ${p} -> ${r.status}`); if (good) hdrOk++; }
for (const m of ["POST", "PUT", "DELETE", "PATCH", "OPTIONS"]) { const r = await get("/pakistan-interest-rate", { method: m, body: ["POST", "PUT", "PATCH"].includes(m) ? "{}" : undefined }); check(r.status === 307 && loc(r)?.pathname === "/login", `guest ${m} /pakistan-interest-rate -> ${r.status}`); }
console.log(`framework/credential header variants refused: ${hdrOk}/${variants.length * 4}`);

// 4. a forged / unreadable session is a guest
for (const p of ["/budget", "/pakistan-bond-yields", "/download-datasets"]) { const r = await get(p, { headers: { cookie: FORGED } }); check(r.status === 307 && loc(r)?.pathname === "/login", `forged session ${p} -> ${r.status}`); }
{ const r = await get("/api/datasets/sbp-policy-rate", { headers: { cookie: FORGED } }); check(r.status === 401, `forged session API -> ${r.status}`); }
{ const r = await get("/budget", { headers: { cookie: "sb-127-auth-token=base64-@@@not-json" } }); check(r.status === 307, `garbled session cookie -> ${r.status}`); }
console.log("forged / garbled sessions: refused");

// 5. a valid session opens the protected pages and data routes
const memberPages = ["/fed-funds-rate", "/pakistan-core-inflation", "/pakistan-food-inflation", "/budget/where-does-tax-money-go", "/budget/debt-servicing-vs-defence", "/budget", "/pakistan-bond-yields", "/download-datasets", "/macro-intelligence", "/comparisons", "/inflation-rate-pakistan", "/economic-calendar", "/decision-support-lab", "/pakistan-interest-rate"];
let memberOk = 0;
for (const p of memberPages) { const r = await get(p, { headers: { cookie: GOOD } }); check(r.status === 200, `member ${p} -> ${r.status}`); if (r.status === 200) memberOk++; }
for (const p of ["/api/datasets/sbp-policy-rate", "/api/comparisons/series?a=x&b=y"]) { const r = await get(p, { headers: { cookie: GOOD } }); check(r.status !== 401 && r.status !== 307, `member ${p} reaches the route (${r.status})`); }
console.log(`member pages opened (200): ${memberOk}/${memberPages.length}`);
// A members-only response that is served must be private and uncacheable (the proxy sets it), whatever the page or route sets for itself; open pages keep theirs.
{
  let privOk = 0; const checked = [...memberPages, "/inflation-rate-pakistan", "/contact", "/api/datasets/sbp-policy-rate", "/economic-calendar/feed.ics"];
  for (const p of checked) { const r = await get(p, { headers: { cookie: GOOD } }); await r.text(); const cc = r.headers.get("cache-control") || ""; const ok = /private/.test(cc) && /no-store/.test(cc); check(ok, `member ${p}: cache-control "${cc}"`); if (ok) privOk++; }
  console.log(`member responses private + no-store: ${privOk}/${checked.length}`);
  for (const p of ["/", "/overview", "/privacy", "/pakistan-government-debt", "/methodology", "/about", "/forex"]) { const r = await get(p, { headers: { cookie: GOOD } }); await r.text(); check(!/no-store/.test(r.headers.get("cache-control") || ""), `open page ${p} for a member is not forced to no-store ("${r.headers.get("cache-control")}")`); }
}
// The former public pages (indicators, markets, trust pages, site map) are members-only now: a guest is sent to sign in and a member opens them.
{
  let n = 0; for (const p of ["/inflation-rate-pakistan", "/pakistan-kibor-rates", "/foreign-exchange-reserves-pakistan", "/pakistan-external-debt", "/contact", "/site-map", "/debt-tracker"]) {
    const g = await get(p); const l = loc(g); const m = await get(p, { headers: { cookie: GOOD } }); await m.text();
    const ok = g.status === 307 && l?.pathname === "/login" && l.searchParams.get("next") === p && m.status === 200; check(ok, `former public page ${p}: guest ${g.status} ${l?.pathname}${l?.search}, member ${m.status}`); if (ok) n++;
  }
  console.log(`former public pages now members-only: ${n}/7`);
}
// G.41: the three restored information pages, as a guest, a forged session and a member. Each is real server-rendered content with its own canonical, no
// noindex, a shareable (not private) cache policy, and nothing from the members-only Debt Tracker. The tracker and its APIs stay closed, also to a forged session.
{
  let n = 0;
  for (const p of ["/pakistan-government-debt", "/methodology", "/about"]) {
    for (const [who, headers] of [["guest", {}], ["forged", { cookie: FORGED }]]) {
      const r = await get(p, { headers }); const t = await r.text(); const cc = r.headers.get("cache-control") || "";
      const canon = (t.match(/<link rel="canonical" href="([^"]+)"/) || [])[1];
      const robotsMeta = (t.match(/<meta name="robots" content="([^"]+)"/) || [])[1] || "";
      const h1 = /<h1[^>]*>/.test(t);
      const good = r.status === 200 && canon === `https://www.pakeconintel.com${p}` && !/noindex/.test(robotsMeta) && !/noindex/.test(r.headers.get("x-robots-tag") || "") && h1 && !/private/.test(cc)
        && !/pdt-trend|estimatedNow|ratePerSecond|Estimated current public debt/.test(t) && !/name="password"/.test(t);
      check(good, `G41 ${who} ${p}: ${r.status} canonical=${canon} robots="${robotsMeta}" cache="${cc}" h1=${h1}`); if (good) n++;
    }
  }
  console.log(`G41 restored public pages (guest + forged session): ${n}/6`);
  for (const [who, headers] of [["guest", {}], ["forged", { cookie: FORGED }]]) {
    const r = await get("/debt-tracker", { headers }); const l = loc(r); await r.text();
    check(r.status === 307 && l?.pathname === "/login" && l.searchParams.get("next") === "/debt-tracker" && r.headers.get("cache-control") === "no-store", `G41 ${who} /debt-tracker -> ${r.status} ${l?.pathname}${l?.search}`);
    for (const api of ["/api/debt/overview", "/api/debt/history"]) { const a = await get(api, { headers }); const at = await a.text(); check(a.status === 401 && at.includes("login_required") && !/grossPublic|estimate/i.test(at), `G41 ${who} ${api} -> ${a.status}`); }
  }
  console.log("G41 debt tracker and both debt APIs: closed to guests and forged sessions");
}
// G45: /forex is public (owner decision); the four former per-currency pages answer a permanent 308 to /forex?pair=<pair> for everyone (next.config, before
// the proxy), and /forex itself is real server-rendered content with one canonical (query dropped), shareable caching and nothing from a session.
{
  let n = 0;
  for (const [old, pair] of [["/usd-pkr-exchange-rate", "usd-pkr"], ["/eur-to-pkr-exchange-rate", "eur-pkr"], ["/gbp-to-pkr-exchange-rate", "gbp-pkr"], ["/sar-to-pkr-exchange-rate", "sar-pkr"]]) {
    for (const [who, headers] of [["guest", {}], ["member", { cookie: GOOD }], ["forged", { cookie: FORGED }]]) {
      const r = await get(old, { headers }); const l = loc(r); await r.text();
      const ok = r.status === 308 && l?.pathname === "/forex" && l.searchParams.get("pair") === pair && [...l.searchParams.keys()].length === 1;
      check(ok, `G45 ${who} ${old} -> ${r.status} ${l?.pathname}${l?.search}`); if (ok) n++;
    }
  }
  console.log(`G45 former currency pages -> 308 /forex?pair=… (guest, member, forged): ${n}/12`);
  let m = 0;
  for (const [who, p, headers] of [["guest", "/forex", {}], ["guest", "/forex?pair=eur-pkr", {}], ["forged", "/forex", { cookie: FORGED }], ["member", "/forex", { cookie: GOOD }]]) {
    const r = await get(p, { headers }); const t = await r.text(); const cc = r.headers.get("cache-control") || "";
    const canon = [...t.matchAll(/<link rel="canonical" href="([^"]+)"/g)].map((x) => x[1]);
    const robotsMeta = (t.match(/<meta name="robots" content="([^"]+)"/) || [])[1] || "";
    const ok = r.status === 200 && canon.length === 1 && canon[0] === "https://www.pakeconintel.com/forex" && !/noindex/.test(robotsMeta) && /<h1[^>]*>/.test(t) && !/private/.test(cc)
      && /id="converter"/.test(t) && !/member@peic\.test|11111111-1111-4111-8111-111111111111|access_token|refresh_token/.test(t);
    check(ok, `G45 ${who} ${p}: ${r.status} canonical=${JSON.stringify(canon)} robots="${robotsMeta}" cache="${cc}"`); if (ok) m++;
  }
  console.log(`G45 /forex public page (guest, query, forged, member): ${m}/4`);
}
const metaTarget = async (q, name = "next") => { const r = await get(`/login?${name}=` + q, { headers: { cookie: GOOD } }); const t = await r.text(); return { form: /name="password"/.test(t), to: r.headers.get("location") ?? (t.match(/http-equiv="refresh" content="[0-9]+;url=([^"]+)"/) || [])[1] }; }; // a 307 (redirect before streaming) or the streamed meta refresh
{ const m = await metaTarget("%2Fbudget"); check(!m.form && m.to === "/budget", `signed-in member visiting /login?next=/budget is sent on to /budget, no form (${m.to})`); }
{ const m = await metaTarget("%2Fbudget", "redirect"); check(!m.form && m.to === "/budget", `the legacy /login?redirect=/budget (old e-mails, bookmarks) still works (${m.to})`); }
{ const m = await metaTarget("https%3A%2F%2Fevil.example"); check(!m.form && m.to === "/overview", `member + external redirect value is sent to /overview, not off-site (${m.to})`); }

// 5b. the site root (G.44): "/" is the public landing page (200, one canonical, the same HTML for a guest, a member and a forged session, nothing private);
// "/home" is a permanent redirect (308) to "/" for everyone, never forwards the query string, and "/" itself is never redirected (no loop, no chain).
{
  const HOME_URL = "https://www.pakeconintel.com"; // the root's canonical as Next.js renders it (bare origin); the sitemap lists the same string
  const strip = (t) => t.replace(/nonce="[^"]*"/g, "");
  let n = 0; const bodies = [];
  for (const [p, cookie, who] of [["/", null, "guest"], ["/?utm_source=x", null, "guest+utm"], ["/?code=abc&error=x", null, "guest+code"], ["/", GOOD, "member"], ["/", FORGED, "forged"]]) {
    const r = await get(p, cookie ? { headers: { cookie } } : {}); const t = await r.text(); const cc = r.headers.get("cache-control") || "";
    const canon = [...t.matchAll(/<link rel="canonical" href="([^"]+)"/g)].map((m) => m[1]);
    const title = (t.match(/<title>([^<]*)<\/title>/) || [])[1] || "";
    const ld = [...t.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => m[1]).join("\n");
    const ok = r.status === 200 && !r.headers.get("location") && canon.length === 1 && canon[0] === HOME_URL && /^PEIC — Pakistan(&#x27;|'|&#39;)s Economy, In Numbers You Can Act On$/.test(title)
      && !/private/.test(cc) && !/noindex/.test((t.match(/<meta name="robots" content="([^"]+)"/) || [])[1] || "") && /id="access"/.test(t) && /data-testid="access-open"/.test(t)
      && /Not affiliated with, or endorsed by/.test(ld) && !/GovernmentOrganization/.test(ld)
      && !/member@peic\.test|11111111-1111-4111-8111-111111111111|data-state="member"|access_token|refresh_token/.test(t)
      && !/href="\/(contact|site-map|home)"|\?section=/.test(t) && !/Free to use\./.test(t);
    check(ok, `G44 ${who} ${p}: ${r.status} canonical=${JSON.stringify(canon)} title="${title}" cache="${cc}"`); if (ok) n++;
    if (p === "/") bodies.push([who, strip(t)]);
  }
  // The landing page's HTML does not depend on who asks (the signed-in header is decided in the browser).
  const [g0] = bodies; for (const [who, b] of bodies.slice(1)) check(b === g0[1], `G44 "/" HTML for ${who} is identical to the guest's (${b.length} vs ${g0[1].length} bytes)`);
  console.log(`G44 landing page "/" (guest, query variants, member, forged): ${n}/5; identical HTML across guest/member/forged: ${bodies.length === 3}`);
  let m = 0;
  for (const [p, cookie] of [["/home", null], ["/home?token=t&next=https://evil.example", null], ["/home?utm_source=x", null], ["/home/", null], ["//home", null], ["/home", GOOD], ["/home", FORGED]]) {
    let r = await get(p, cookie ? { headers: { cookie } } : {}); let hops = 0;
    // Next itself normalises "/home/" and "//home" with a 308 to "/home" before the proxy sees the request; follow that one hop, then the proxy answers
    if ((p === "/home/" || p === "//home") && r.status === 308 && loc(r)?.pathname === "/home") { const nx = loc(r); await r.text(); r = await get(nx.pathname + nx.search, cookie ? { headers: { cookie } } : {}); hops++; }
    const l = loc(r); const t = await r.text();
    const ok = r.status === 308 && l?.origin === BASE && l.pathname === "/" && l.search === "" && l.hash === "" && r.headers.get("cache-control") === "no-store" && !/In Numbers You Can Act On/.test(t);
    check(ok, `G44 ${p} (${cookie ? "cookie" : "guest"}) -> ${r.status} ${l?.href} (hops ${hops})`); if (ok) m++;
    if (ok) { const f = await get("/", cookie ? { headers: { cookie } } : {}); await f.text(); check(f.status === 200, `G44 ${p}: the target "/" answers 200 (no loop)`); }
  }
  console.log(`G44 /home -> / (308, query dropped; guest, member, forged): ${m}/7`);
}
// 5b2. G44: every internal link on the five public pages answers directly: 200 (public) or, for a members-only page, the sign-in redirect. Never a redirect hop
// (/home, /?section=), never a 404. The marketing pages link to no members-only /contact or /site-map, and every members-only link a guest can follow is labelled.
{
  const seen = new Map(); let pagesChecked = 0; const unlabeled = [];
  for (const page of ["/", "/overview", "/pakistan-government-debt", "/methodology", "/about", "/privacy", "/terms", "/forex"]) {
    const full = await (await get(page)).text(); pagesChecked++;
    // The app pages' header carries the complete navigation, where a members-only link opens the sign-in dialog (G.20); the label rule applies to the page
    // content, which on the government debt page starts at its breadcrumb (DataPageShell; the app shell renders no <main> landmark in the server HTML).
    const crumb = full.indexOf('aria-label="Breadcrumb"');
    const content = page === "/pakistan-government-debt" || page === "/forex"; // G45: /forex is a public app page like Government Debt
    const t = content && crumb > 0 ? full.slice(crumb) : full;
    const isMarketing = ["/", "/methodology", "/about", "/privacy", "/terms"].includes(page);
    if (isMarketing) check(!/href="\/(contact|site-map|home)(["#?])|href="\/\?section=/.test(t), `G44 ${page}: no link to /contact, /site-map, /home or /?section=`);
    for (const a of t.matchAll(/<a\b([^>]*)>/g)) {
      const attrs = a[1]; const href = (attrs.match(/href="([^"]+)"/) || [])[1];
      if (!href || !href.startsWith("/") || href.startsWith("//")) continue;
      const path = href.split("#")[0].split("?")[0] || "/";
      if (!seen.has(path)) { const r = await get(path); await r.text(); const l = loc(r); seen.set(path, { status: r.status, to: l ? l.pathname : null }); }
      const res = seen.get(path);
      const members = res.status === 307 && res.to === "/login";
      check(res.status === 200 || members, `G44 ${page} links ${href} -> ${res.status} ${res.to ?? ""}`);
      // A members-only link on a public content page must say so (lock + "free account required", nofollow), unless it sits in the inert product preview,
      // or is the Lab's calculator list (labelled by its note), or is in the app header (members-only links there open the sign-in dialog).
      if (members && content && !/data-members-only="true"/.test(attrs) && !/rel="nofollow"/.test(attrs)) unlabeled.push(`${page} ${href}`);
      if (members && isMarketing && !/data-members-only="true"|rel="nofollow"/.test(attrs) && !/^\/(settings\/preferences)$/.test(path)) unlabeled.push(`${page} ${href}`);
    }
  }
  console.log(`G44 link check: ${pagesChecked} pages, ${seen.size} distinct internal destinations, unlabeled members-only links: ${JSON.stringify(unlabeled)}`);
  for (const u of unlabeled) check(false, `G44 unlabeled members-only link: ${u}`);
}
// 5b3. G44.1: the 404 page (guest, member, forged) is a real 404, links only to public pages (no /site-map), and each link answers 200 for a guest.
{
  let n = 0;
  for (const [who, cookie] of [["guest", null], ["member", GOOD], ["forged", FORGED]]) {
    const r = await get("/no-such-page-g441", cookie ? { headers: { cookie } } : {}); const t = await r.text();
    const hrefs = [...t.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
    const ok = r.status === 404 && JSON.stringify(hrefs) === JSON.stringify(["/", "/overview", "/pakistan-government-debt", "/methodology", "/about"]) && !/site-map/.test(t);
    check(ok, `G44.1 404 for ${who}: ${r.status} links=${JSON.stringify(hrefs)}`); if (ok) n++;
  }
  for (const h of ["/", "/overview", "/pakistan-government-debt", "/methodology", "/about"]) { const r = await get(h); await r.text(); check(r.status === 200, `G44.1 404 link ${h} -> ${r.status}`); }
  console.log(`G44.1 404 page (guest, member, forged): ${n}/3`);
}
// 5c. image-extension probes: the proxy matcher skips files ending in svg/png/jpg/jpeg/gif/webp/ico, so a guest must not be able to reach a members-only page or handler by
// appending one (dynamic routes accept any segment text). Every such request must be a 404 or a refusal, never a 200 with content.
{
  const bases = ["/inflation-rate-pakistan", "/budget/psdp", "/budget/where-does-tax-money-go", "/comparisons/x", "/academy/glossary/x", "/workshop/x", "/api/datasets/all", "/api/datasets/all", "/api/comparisons/series", "/economic-calendar/event/x", "/provincial-budget/punjab", "/download-datasets"];
  const suffixes = [".png", ".svg", ".ico", ".webp", "%2Epng", "/x.png", ";.png", "/..%2Fbudget.svg"];
  let bad2 = 0, tried = 0;
  for (const b0 of bases) for (const sfx of suffixes) {
    const r = await get(b0 + sfx); const t = await r.text(); tried++;
    const leaked = r.status === 200 && t.length > 2000; if (leaked) { bad2++; check(false, `image-extension probe ${b0}${sfx} -> 200 with ${t.length} bytes`); }
  }
  check(bad2 === 0, "no image-extension probe returned page content to a guest");
  console.log(`image-extension probes (guest): ${tried - bad2}/${tried} gave no content`);
}

// 6. server-to-server and e-mail-link routes keep their own authentication
for (const p of ["/api/cron/weekly-intelligence", "/api/cron/sync-economic-calendar", "/api/revalidate-fx", "/api/admin/health"]) { const r = await get(p); check(r.status === 401 && !(await r.text()).includes("login_required"), `${p} without its secret -> ${r.status} (own 401, not the login gate)`); }
{ const r = await get("/api/subscribers/verify"); check(r.status === 400, `/api/subscribers/verify without a token -> ${r.status} (its own 400)`); }
{ const r = await get("/api/subscribers/unsubscribe"); check(r.status === 400, `/api/subscribers/unsubscribe without a token -> ${r.status} (its own 400)`); }
{ const r = await get("/api/subscribers/subscribe", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "x@y.test" }) }); check(r.status === 401, `/api/subscribers/subscribe as a guest -> ${r.status}`); }
{ const r = await fetch(BASE + "/api/webhooks/resend", { method: "POST", body: "{}" }); check([400, 401, 403].includes(r.status), `webhook unsigned -> ${r.status}`); }
{ const r = await fetch(BASE + "/api/assistant", { method: "POST", headers: { origin: "https://evil.example", "content-type": "application/json" }, body: "{}" }); check(r.status === 403, `assistant foreign origin -> ${r.status}`); }

// 7. sitemap, robots
const sm = await (await get("/sitemap.xml")).text(); const locs = [...sm.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
const SITE = "https://www.pakeconintel.com";
check(JSON.stringify([...locs].sort()) === JSON.stringify([SITE, `${SITE}/overview`, `${SITE}/privacy`, `${SITE}/terms`, `${SITE}/pakistan-government-debt`, `${SITE}/methodology`, `${SITE}/about`, `${SITE}/forex`].sort()) && new Set(locs).size === locs.length && !locs.some((u) => /debt-tracker|\/api\//.test(u)), `sitemap lists exactly the open pages ${JSON.stringify(locs)}`);
console.log("sitemap:", JSON.stringify(locs));

// 8. session lifecycle (refresh) and the administrator check
// The isolated build's ADMIN_USER_ID is ADMIN_TEST_USER_ID (constants.mjs). The mock reads the user id, the e-mail and the confirmed flag out of the token it signed, so a
// test can present an administrator, an unconfirmed administrator, an ordinary member, or an impostor who registered the administrator's e-mail address (another id).
const tokenFor = (email, exp, { sub = USER.id, confirmed = true } = {}) => `${b64u({ alg: "HS256" })}.${b64u({ sub, email, exp, confirmed })}.mocksig`;
const cookieWith = (token, expiresAt, refresh = "mock-refresh") => `sb-127-auth-token=base64-${b64u({ access_token: token, token_type: "bearer", expires_in: 3600, expires_at: expiresAt, refresh_token: refresh, user: USER })}`;
{ // expired access token + a valid refresh token: the proxy refreshes the session and hands the browser a new cookie
  const c = cookieWith(tokenFor("member@peic.test", now() - 100), now() - 100);
  const r = await get("/budget", { headers: { cookie: c } }); const sc = r.headers.get("set-cookie") || "";
  check(r.status === 200 && /sb-127-auth-token/.test(sc), `expired access token + valid refresh token: the session is refreshed (${r.status}, new session cookie: ${/sb-127-auth-token/.test(sc)})`);
}
{ // expired access token + a refresh token Supabase does not know: a guest
  const c = cookieWith(tokenFor("member@peic.test", now() - 100), now() - 100, "revoked-refresh");
  const r = await get("/budget", { headers: { cookie: c } }); const a = await get("/api/datasets/sbp-policy-rate", { headers: { cookie: c } });
  check(r.status === 307 && loc(r)?.pathname === "/login" && a.status === 401, `expired access token + revoked refresh token: refused (page ${r.status}, API ${a.status})`);
}
{ // administrator: signed in + CONFIRMED e-mail + user id equal to ADMIN_USER_ID
  const exp = now() + 3600;
  const who = {
    admin: cookieWith(tokenFor("boss@peic.test", exp, { sub: ADMIN_TEST_USER_ID }), exp),
    unconfirmedAdmin: cookieWith(tokenFor("boss@peic.test", exp, { sub: ADMIN_TEST_USER_ID, confirmed: false }), exp),
    // someone who registered the administrator's e-mail address (the old check would have let this account in) but has a different id
    impostor: cookieWith(tokenFor("boss@peic.test", exp, { sub: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" }), exp),
    member: GOOD,
  };
  const body = async (p, cookie) => { const r = await get(p, cookie ? { headers: { cookie } } : {}); return { status: r.status, text: r.status === 307 ? "" : await r.text(), loc: loc(r) }; };
  // The words "could not be found" are serialised into EVERY page's data payload (the layout's not-found boundary), and a streamed notFound() is drawn by the browser, so
  // neither is a usable marker in raw HTML. What distinguishes the denied response is the payload's NEXT_HTTP_ERROR_FALLBACK;404 marker, and that none of the page's own
  // VISIBLE content is present. The administrator's pages show their heading, or (with the mock's empty database) their own "Error loading series" state.
  const visible = (html) => html.replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<style[\s\S]*?<\/style>/g, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const ADMIN_CONTENT = /System Health|Sync Status|Internal diagnostics|Error loading series/;
  const DENIED_MARKER = /NEXT_HTTP_ERROR_FALLBACK;404/;
  const isAdminPage = (t) => ADMIN_CONTENT.test(visible(t)) && !DENIED_MARKER.test(t);
  const notFound = (t) => DENIED_MARKER.test(t) && !ADMIN_CONTENT.test(visible(t));
  for (const p of ["/admin/system-health", "/admin/sync-status"]) {
    const g = await body(p); check(g.status === 307 && g.loc?.pathname === "/login" && g.loc.searchParams.get("next") === p && !g.loc.searchParams.has("redirect"), `guest ${p} -> /login?next=${p} (${g.status})`);
    for (const [name, label] of [["member", "ordinary registered user"], ["unconfirmedAdmin", "administrator with an UNCONFIRMED e-mail"], ["impostor", "user with the administrator's e-mail but another id"]]) {
      const r = await body(p, who[name]); check(notFound(r.text), `${label}: ${p} shows the not-found page and no admin content`);
    }
    const a = await body(p, who.admin); check(a.status === 200 && isAdminPage(a.text), `the confirmed administrator opens ${p} (${a.status}, the page's own content is shown and it is not the not-found page: ${isAdminPage(a.text)})`);
    check(!a.text.includes(ADMIN_TEST_USER_ID), `${p} does not print the administrator's id in the page`);
  }
}
console.log("session refresh and administrator checks done");

console.log(`\nchecks passed: ${ok}; failed: ${bad.length}`); bad.slice(0, 40).forEach((b) => console.log("  FAIL:", b));
process.exit(bad.length ? 1 : 0);
