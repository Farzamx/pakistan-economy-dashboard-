# PEIC pre-deployment marketing fixes, SEO accessibility and verification

2 Dec 2026. Branch `feat/seo-growth-engine`, on top of `4d6bae5`. Local only: nothing pushed, merged or deployed.

Written for: the owner, to decide whether to approve deployment.

Companion reports: [data freshness root cause](peic-data-freshness-root-cause.md) · [deployment readiness checklist](peic-deployment-readiness-checklist.md) · [marketing audit](peic-marketing-audit.md).

## 1. Result

**CONDITIONALLY READY.** The code is ready for owner deployment approval. The data is not: SBP daily ingestion last succeeded on 28 Nov and the net liquid reserves series is about three weeks behind, so the Overview and the landing ticker would launch showing "stale" labels. That is an owner action on the laptop, about ten minutes for SBP, and it does not need a code change ([checklist, section 2](peic-deployment-readiness-checklist.md)).

| Area | State |
|---|---|
| Ticker (landing) | fixed and verified |
| Trust pages | public, content corrected |
| Public tier (43 URLs) | verified as guest and Googlebot |
| Sitemap, robots | verified |
| No-JavaScript rendering | **fixed (was broken on 41 of 43 pages)** |
| Page freshness after deploy | **fixed (31 pages would have frozen)** |
| Data freshness | diagnosed; **owner action needed** |
| Performance | no regressions; structural gains; lab numbers noisy |
| Social preview and metadata | done |
| GA4 | verified in a browser; owner steps on deploy day |

## 2. What was wrong, and what changed

### 2.1 Landing ticker showed `0.00` (fixed)

**Cause.** The ticker counted up from 0 after hydration (`useState(animate ? 0 : value)`), so the HTML crawlers, link previews and no-JavaScript visitors received "SBP Policy Rate 0.00%". Missing values were also converted to 0 (`Number.isNaN(value) ? 0 : value`), and `parseFloat` truncated figures with thousands separators.

**Change** (`LiveIndicatorTape.tsx`, `LandingPage.tsx`, `globals.css`):
- The tape is now a server component that prints the real value. The count-up was replaced by a CSS-only fade-and-rise that never changes the number, runs without JavaScript and is switched off under reduced motion.
- A cell with no valid value is **left out**, never shown as 0. Values are parsed with `parseKpiNumber`.
- A figure the freshness engine calls a problem is labelled " · stale"; a stored snapshot is labelled " · saved figure". No economic calculation or source value was changed.
- "Live indicators" on the landing page became "Indicators, kept current" (monthly data is not live).

**Verified.** Server HTML of the built page (Googlebot user agent): five cells with real values, no `0.00` placeholder; with JavaScript disabled the five cells are visible (opacity 1) on desktop and mobile; no console or hydration errors; no horizontal overflow at 390 px. Unit tests cover missing values, stale and saved labels, and no hooks or `"use client"` in the component. On the staging data (snapshots) the cells correctly read, for example, "11.50% … as of 28 Apr · stale".

### 2.2 Methodology, About and Contact were behind login (fixed)

The landing page links to them (Methodology four times, About twice, Contact once), so a visitor clicking "How we calculate it" was sent to sign in. They are now public **by exact name** in `PUBLIC_CONTENT_PATHS`; nothing below them is open, and the default-deny rule is unchanged.

**Methodology** was rewritten (`src/app/methodology/page.tsx`); every operational claim was checked against the code:
- Removed: a visible "TODO" box, and "PEIC checks for new releases every 15 minutes, with tighter 5-minute polling" (the scheduled check can run hours late).
- Added sections: **source hierarchy**, **dates** (reference period vs publication date vs last update), **delays**, **revisions**, **official vs derived vs scenario vs AI-written**, **limitations** (not affiliated, delayed market quotes, no advice), and a path to report a wrong figure.
- Added sources that were missing: Yahoo Finance, Twelve Data, FRED, the fixed SBP and Finance Division reference datasets (checksum-verified).
- The SBP card now says the site reads from PEIC's own database, filled by a daily collection job, and the 12-group CPI breakdown is imported by hand.
- The IMF card says plainly that there is no automated IMF feed.

**About**: the sentence listing the IMF as a source that data is "pulled from" was corrected; it now links to the Methodology and states PEIC is independent. **Landing hero**: "SBP, PBS, IMF and the World Bank" became "SBP, PBS and the World Bank, with IMF references".

**Contact.** The only mechanism is the existing `mailto:feedback.peic@gmail.com` link and a LinkedIn link, both already in the code. **No contact detail was added.** I cannot verify that the mailbox is monitored; the owner should confirm it (checklist, section 2). There is no contact form.

Tests (`trustPages.test.ts`): public by name and not by prefix, in the sitemap, no session code, self canonical, required sections present, no TODO, no 15-minute claim, no automated-IMF claim, only the one existing e-mail address and no phone number, explicit spaces after inline tags.

### 2.3 Unknown URLs: a real 404 (changed policy, strength unchanged)

Previously any unknown path was redirected to sign-in (307). Now the proxy answers **404** with a small static page for a path that matches no route. It is decided by an inventory of every route (`src/lib/routeInventory.ts`: 128 route patterns generated from `src/app`, plus every file under `public/`), and a test fails unless the inventory equals the file system in both directions, so a new route cannot be forgotten.

Design choice worth knowing: the proxy answers the 404 itself rather than letting an "unknown" path through to Next.js, because a difference between how the proxy and Next.js normalise a path (for example `/overview/../budget`) could otherwise reach a members page. The 404 page echoes nothing from the request.

Not weakened: `decideAccess` still returns "allow" only for the named public pages and system routes; the bypass suite (lookalikes, dot segments, encoded slashes, case variants) now expects 404 or the sign-in rule and a new assertion proves none is ever opened. The removed stock pages answer 404.

### 2.4 No-JavaScript rendering (new finding; fixed)

**Finding.** With JavaScript off, **41 of 43 public pages showed only a grey loading skeleton.** The real content was in the HTML, but inside a hidden block that an inline script reveals. Cause: `src/app/loading.tsx` (and `overview/loading.tsx`) makes Next.js wrap every page below it in a Suspense boundary, and the server then emits the skeleton first. Googlebot renders JavaScript and indexes the content, but crawlers and AI assistants that read raw HTML, and any visitor whose script fails, saw nothing.

**Change.** The app-wide loading boundary no longer sits above public pages. The same skeleton component moved to `src/components/AppRouteLoading.tsx` and is re-exported from a one-line `loading.tsx` in each of the 11 members-only sections (`academy`, `admin`, `decision-support-lab`, `download-datasets`, `economic-calendar`, `gdp-breakdown-workshop`, `macro-intelligence`, `provincial-budget`, `settings`, `subscriptions`, `workshop`), so their behaviour is unchanged. `budget` and `comparisons` keep their own. The Overview's own skeleton file was removed (it is prerendered, so the skeleton never served a purpose for cached visits).

**Measured** (all 43 sitemap URLs, JavaScript disabled, desktop viewport):

| | Before | After |
|---|---|---|
| Pages showing a skeleton or under 400 visible characters | **41** | **0** |
| `/` visible text | 0 characters | content and ticker visible |

Guard: `publicRenderBoundary.test.ts` fails if a `loading.tsx` appears above any public page.

### 2.5 Public pages would have frozen at deploy time (new finding; fixed)

31 data pages had no `revalidate` and were served with `Cache-Control: s-maxage=31536000` (a year), so each would show the figures baked in at the deploy until the next deploy. The inflation page already documents and fixes this for itself. All 31 now declare `export const revalidate = 3600` (header verified `s-maxage=3600`). The fixed-dataset debt page and the static trust pages are intentionally left alone.

### 2.6 Smaller fixes
- Public pages linked guests straight to members-only downloads, returning raw JSON: those links are now `nofollow` and say "sign-in required".
- `/site-map` was an orphan: linked from the marketing footer.
- Metadata wording: see section 5.

## 3. Public tier verification (43 URLs)

Local production build connected to staging (never Production), requests with no cookies, redirects not followed. Raw output: `C:\Users\farza\peic-incident-s1-evidence\predeploy-fixes\http_check_final.json`.

| Check | Result |
|---|---|
| Guest status for every sitemap URL | 43 of 43 return 200 |
| Googlebot user agent | 43 of 43 return 200; no login redirect |
| Self canonical (and `og:url`) | 43 of 43 |
| `noindex` | none |
| Exactly one `<h1>` | 43 of 43 |
| JSON-LD | parses on 43 of 43; `WebSite` on all, `FAQPage` and `BreadcrumbList` on the Overview and the 37 indicator pages |
| `og:image` and `twitter:image` | the brand card on 43 of 43 |
| Sitemap | 43 canonical public URLs, nothing protected; `robots.txt` allows `/` and disallows only `/api/` and `/auth/` |
| Internal links from public pages | 44 distinct links return 200; 62 lead to members pages (307 to sign-in, the intended funnel); 0 return 404 |

Status-code matrix (all as required):

| Case | Expected | Got |
|---|---|---|
| Unknown URL, unknown deep path | 404 | 404, 404 |
| Removed stock pages (`/pakistan-stock-market`, `/kse-100-index`, `/pak-etf`) | 404 | 404, 404, 404 |
| Existing public pages (indicator, trust, Overview, landing, site map) | 200 | 200 |
| Protected pages (`/budget`, `/decision-support-lab`, `/admin/system-health`) | authentication | 307 to `/login?redirect=...` |
| Private APIs and files (datasets, admin health, research file, calendar feed, subscribe POST) | 401/403 | 401 |
| Server-to-server route without its secret | 401 | 401 |
| Old consolidated URL `/spi-index-pakistan` | 301 | 301 to `/weekly-inflation-pakistan` |

Mobile (390 px) and desktop (1366 px): no horizontal overflow on the landing, three trust pages, 404 page, an indicator page, the Overview and the site map; no console errors other than the expected 404 resource line on the 404 page and Recharts' chart-size warnings on indicator pages (pre-existing, no visible effect).

## 4. Data freshness

Three imports are stale for one shared cause, the owner's laptop scheduler. Full evidence and repair plan: [data freshness root cause](peic-data-freshness-root-cause.md). Highlights:
- **FRED monthly and net liquid reserves** last ran on 16 Nov. Net liquid reserves is genuinely about three weeks behind; FRED's data impact is small (and US CPI's 12-month change cannot advance for a data reason).
- **PBS CPI groups** was never scheduled; no values are missing yet (October is the latest PBS month).
- **New: SBP daily ingestion** last succeeded 28 Nov; its 1 Dec run ended with `0x8007042B`; its watchdog has failed since 30 Nov. This is the most urgent.
- No import was triggered, no schedule changed, no Production write.

## 5. Social preview and metadata

- **Image.** One static 1200 x 630 PNG, `public/og/peic-share.png` (160 KB), rendered from `scripts/og/peic-share-card.html`. Brand only: the name, the line "Pakistan's key economic indicators, from official sources, with the date of every figure", and five indicator names with no numbers. No logos of other organisations, no endorsements, no data. It lives in `public/` on purpose: an image extension bypasses the access proxy, so link-preview crawlers fetch it without a session, whereas the file-convention `opengraph-image` route would be gated.
- **Wiring.** `SOCIAL_IMAGES` in `seoConfig.ts` is named in the Open Graph and Twitter metadata of the layout and every page that sets its own (a page-level object replaces the layout's). Verified on all 43 URLs.
- **"Live" removed** from every indicator title, description, in-page label and the layout/Overview metadata: markets are delayed quotes, SBP and PBS data are monthly or weekly, GDP is annual. "Real-time" removed from the root and Overview descriptions; "financial markets" removed from the Overview keywords and descriptions (owner decision on stock-market features).
- **Length.** Titles of the 37 indicator pages are now 38–61 characters (14 of the 40 original titles were over 60; now only the landing page at 92, the Overview at 66 and the debt page at 61) and their descriptions 107–159 (the longest was 228; the Overview's is 185 and the landing's 161). No arbitrary limit was forced: the landing title is the owner's tagline and the Overview's is left as is; the new Methodology title is 51 characters.

## 6. Performance

Lab measurement, local build, mobile viewport, 4x CPU slowdown, ~Slow 4G, cold cache, median of 3. **This machine was under heavy OneDrive load, so timings are noisy and directional only.** Before = first build, after = second build.

| Page | FCP before / after (ms) | LCP before / after (ms) | Requests before / after | JS KB before / after |
|---|---|---|---|---|
| `/` | 2664 / 1920 | 4132 / 4948 | 36 / 30 | 416 / 416 |
| `/overview` | 3000 / 2196 | 3112 / 3416 | 31 / 24 | 442 / 442 |
| `/inflation-rate-pakistan` | 1772 / 1872 | 4844 / 2956 | 27 / 27 | 531 / 531 |
| `/pakistan-interest-rate` | 2888 / 2112 | 8988 / 3580 | 28 / 28 | 550 / 550 |
| `/usd-pkr-exchange-rate` | 2580 / 2044 | 5536 / 3264 | 24 / 24 | 486 / 486 |
| `/methodology` | 3480 / 2428 | 3480 / 2656 | 29 / 35 | 154 / 215 |

What can be trusted: CLS is 0 on every page, before and after; transferred JavaScript is identical (the Methodology difference is timing: with network idle both builds load the same 23 scripts, 1,856 KB uncompressed); the landing page and Overview make 6 and 7 fewer requests because the skeleton and sidebar chunk no longer load on public pages. LCP moved both ways (landing and Overview slower, four indicator pages faster) within the noise of this machine; re-measure on an idle machine or in the field before drawing a conclusion.

Investigated, not changed: `/pakistan-interest-rate` is 1.4 MB of HTML uncompressed, but 1.17 MB of that is the chart data embedded for the interactive charts (10,709 dated rows); on the wire it is **149 KB gzip / 81 KB Brotli**. Shrinking it means thinning chart data, which is a product decision (a plan exists in `docs/interest-rate-page-performance.md`).

## 7. Analytics (GA4)

No GA4 setting, property, retention or consent configuration was touched. Verified in a real browser against a local build with a fake measurement ID, with Google's script replaced by an empty local stub, so nothing was sent to Google (`ga_check_final.json`):

| Check | Result |
|---|---|
| First page view, with `?token=...&utm_source=...#frag` in the URL | exactly one, `page_location` = origin + path only |
| GA config | `send_page_view: false` |
| In-app navigation | one page view; referrer = previous origin + path |
| Back and forward | one page view each |
| Query-only change on the same path | no extra page view |
| Custom events | `dataset_download` (dataset id and path only), `chart_interaction` (fixed labels), `internal_nav` (block and paths) |
| Privacy | no query string, token, fragment or `utm_` anywhere in the data layer |
| Duplicates | none |
| Landing to Overview | one page view |

**Gap found (decision needed):** analytics is not loaded on the marketing routes (`/`, `/home`, `/about`, `/contact`, `/methodology`), by an earlier deliberate performance choice. Those pages are not measured. The deploy-day GA4 checklist is in [section 5 of the readiness checklist](peic-deployment-readiness-checklist.md).

## 8. Tests

| Check | Result |
|---|---|
| `tsc --noEmit` | clean (the only message is a stale generated file under `.next/dev/types` for the removed stock page, not source) |
| ESLint on the 123 changed or new files | 0 problems |
| Full Vitest suite (`--testTimeout=30000`) | **3,627 of 3,628 pass.** The one failure, `migrationGrants` "guard mutant" (Windows line endings), is pre-existing and unrelated; it also failed before this work (baseline 3,590 of 3,591) |
| Removal suite (no stock-market features) | passes |
| Access policy, bypass attempts, proxy behaviour | passes (new: 404 for unknown paths, route inventory) |
| Route inventory equals the file system | passes |
| Ticker server render, no placeholder zero, stale labels | passes |
| Trust pages, social preview, metadata wording, render boundary | pass |
| Staging-connected production build | succeeds (293 pages) |
| HTTP, no-JavaScript, browser (desktop and mobile), GA browser | all pass on the final build |

Existing tests changed, each because the behaviour they pin was changed on purpose: `accessPolicy.test.ts`, `assistantRoutes.test.ts` and `researchDatasets.moneyRates.test.ts` (unknown paths are 404 instead of the sign-in rule; the real files and routes keep theirs), `seoTechnical.test.ts` (trust pages use a literal canonical; titles may be template strings), `inflation/pageContract.test.ts` and `policyRate/pageContract.test.ts` (wording of the title and description, and the social image in the metadata). No test was edited merely to turn it green.

## 9. Compliance

Not done: no push, merge or deploy; no migration (0056b, 0057, 0058, 0059 untouched); no Production data, authentication or permission change; no Production job trigger, import, backfill, cron or secret change; no Vercel configuration change; no GA4 change; no Search Console submission; no stock-market feature reintroduced; stashes and `main` untouched; no contact detail invented. Read-only Production access was limited to `cron_run_log` and `canonical_observations` metadata through the read-only wrapper with the target confirmed, and public GET requests.

## 10. Git

One local commit on `feat/seo-growth-engine` directly after `4d6bae5` (see `git log`). `56cdb35` and `4d6bae5` are untouched, `main` is still `83b5d50`, the remote branch is still `a1fa370`, and the three stashes are intact. Nothing was pushed.
