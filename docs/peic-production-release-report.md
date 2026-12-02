# PEIC Production release report: 2 Dec 2026

Release `61cc5cd` pushed, merged to `main` and deployed to Production on 2 Dec 2026. Written for: the owner.

Status labels: **completed** (done), **verified** (checked with evidence), **pending** (not yet possible or not yet happened), **not tested**.

## 1. Identifiers

| Item | Value |
|---|---|
| Release commit (audited, not amended) | `61cc5cd0f509f7ed6bb5da4b4858c3f3f739e5c7`, parent `4d6bae5` |
| Remote feature branch `feat/seo-growth-engine` | `a1fa370` → `61cc5cd` (normal push) |
| `main` | `83b5d50` → `61cc5cd` (fast-forward, normal push; no merge commit, no force) |
| Production deployment | `dpl_3JLDnnaRqAErShp6dgjwqXJhMqC9`, `pakistan-economy-dashboard-e1evdbrlu-farzam-arif-s-projects.vercel.app` |
| Created / Ready | 2 Dec 2026 07:57:52Z / 08:01:41Z |
| Aliases | `www.pakeconintel.com`, `pakeconintel.com`, `pakistan-economy-dashboard.vercel.app` |
| Vercel project | `pakistan-economy-dashboard` (`prj_Z5REsBvJRibTvVy0ZJrBxAFr64bM`), the only project in the team |
| Rollback target | `dpl_FbwHrsWGeCUnybtu4ANVZjVviSGS` (`83b5d50`) |
| Stashes | 3, intact (`736eb74`, `67b56fe`, `f681845`) |

This report was committed to the feature branch only; `main` stays at the deployed commit `61cc5cd`.

## 2. Starting state (verified)

Clean working tree on `feat/seo-growth-engine` at `61cc5cd`; after `git fetch`, `origin/main` was `83b5d50` and the remote feature branch `a1fa370`, both unchanged since the audit; `61cc5cd` and its ancestors (`4d6bae5`, `56cdb35`, `39b808e`, `e3ad8e1`, `3f62d37`, `1590380`, `a1fa370`, `83b5d50`) present; the branch was 10 commits ahead of `main` and fast-forwardable. No uncommitted files, so no extra commit was created.

Nothing in `.github/workflows`, `vercel.json` or `supabase/` applies migrations on a push, and Production has no migration-history table, so adding migration files under `supabase/migrations/` (0055, 0057) did not change the database.

## 3. Pre-release checks (verified on the exact committed tree)

- `tsc --noEmit`: clean (only a stale generated file for the removed stock page).
- Full suite: **3,627 of 3,628 pass.** The one failure is the documented baseline `migrationGrants` "guard mutant" (Windows line endings). No test was changed to obtain this result.
- Earlier on the same source: ESLint clean on 126 files; staging-connected production build (293 pages); 43-URL HTTP, no-JavaScript, browser and analytics checks.
- Release contents confirmed present: stock-market removal and its guard test (the only remaining "equities" text is generic educational Q&A and the Lab's removal notes), the translation fix and test, the Lab profile fix and test, the server-rendered ticker, the three public trust pages, the 404 policy, the social image, the render-boundary and revalidation fixes.
- Production `0056a` re-checked read-only: new writer `anon`-only, security definer, owner postgres; legacy writer untouched; `check_internal_secret` hash prefix `f76a9282` as recorded.

## 4. Production smoke tests on `www.pakeconintel.com` (verified, evidence in `peic-incident-s1-evidence\production-release\`)

| Check | Result |
|---|---|
| 43 sitemap URLs, guest and Googlebot | 43 of 43 return 200 |
| Self canonical, no `noindex`, one `<h1>`, JSON-LD valid, `og:image` and `twitter:image` | 43 of 43 |
| Unknown URL, removed stock pages (`/pakistan-stock-market`, `/kse-100-index`, `/pak-etf`, `/pakistan-etf`) | 404 |
| Protected pages | 307 to `/login?redirect=...` |
| Private APIs, research file, calendar feed, subscribe POST, cron without secret | 401 |
| `/og/peic-share.png` | 200, `image/png` |
| `robots.txt` | allows `/`; disallows `/api/` and `/auth/` only; names the sitemap |
| Sitemap | 43 canonical public URLs; 0 mention stock, KSE, PSX or ETF |
| Links from public pages | 0 return 404; 62 lead to sign-in (intended) |
| No-JavaScript rendering | 0 of 43 pages show a skeleton |
| Desktop and mobile | no horizontal overflow on landing, trust pages, 404, indicator page, Overview, site map |
| Academy stock-market category | **not testable as a guest** (members route, guest is redirected); covered by the removal test suite |

## 5. SEO, indexing and sitemap

Verified as above. **Pending (owner):** Search Console verification and sitemap submission. I did not submit it (no access from here). Manual steps: Search Console, add the property (domain by DNS TXT, or URL-prefix), Sitemaps, enter `sitemap.xml`, Submit; then URL Inspection on `/`, `/overview` and one indicator page.

## 6. Ticker and data freshness

- **Verified:** the live landing page server HTML shows real values: CPI 9.7% (as of 30 Nov), policy rate 12.00% (as of 26 Oct), PKR/USD 276.18 (2 Dec, interbank), FX reserves 21.6B USD (**as of 6 Nov · stale**), remittances 3.9B USD (Oct 2026). No `0.00` placeholder, visible with JavaScript off, no zero for missing values, stale labelled. Nothing is described as real-time.
- **SBP daily ingestion recovered before the deploy:** `sbp-local-ingestion` succeeded on 2 Dec 07:50Z and the watchdog is green again (it had failed 30 Nov and 1 Dec). I did not run it. The scheduled task itself still shows its last result as `0x8007042B`, so the owner appears to have run it by hand.
- **Still stale:** net liquid reserves (the reserves cell above), FRED and World Bank: their weekly tasks last ran 16–23 Nov; next scheduled 7 Dec. Owner steps: [data freshness report, section 6](peic-data-freshness-root-cause.md). Nothing was run or edited by me; the stale labels are left visible.
- Not tested: the Overview's own per-indicator freshness badges on Production (the page is open but long; the landing ticker and the HTTP checks passed).

## 7. Decision Support Lab and security

- **Verified:** S-1 helper hash unchanged; unauthenticated cron call gets 401; private APIs 401; no 401/403/404/500 on Production RPC calls and no `unauthorized` or `permission denied` lines in the Postgres log since the deploy; no migration, grant or function change.
- **Not tested on Production:** the Lab's four-asset display, absence of `psx`/`equities` keys, profile isolation and the illustrative-allocation disclaimer need a signed-in member and I did not use or inspect real members' accounts. They were verified on staging with a temporary member on 29 Nov and are guarded by the removal test suite in this release.

## 8. Natural scheduled job (pending)

The new code writes market snapshots only inside the authenticated `global-markets-freshness` job (never while rendering), through `write_market_fallback_snapshot`. **No natural run has happened since the deploy**: the last logged run was 1 Dec 23:31Z (these runs are spaced 5–19 hours apart), so there is no new-writer call in the logs yet. The legacy writer was called 180 times in the past 12 hours, the last at 13:07Z; those calls came from the **old** code, consistent with my fetching the previous deployment during diagnosis (the old code writes during page rendering). I never triggered the job.

How to confirm (read-only), after the next natural run: `cron_run_log` shows a new `global-markets-freshness` success; `market_fallback_snapshots.captured_at` advances; API logs show `/rest/v1/rpc/write_market_fallback_snapshot` with status 204 and no calls to `upsert_market_fallback_snapshot`; no `unauthorized` lines. **Until then I cannot say `0056b` is ready for separate approval.**

## 9. GA4 (pending, owner action)

I have no access to the GA4 property, so I did not change or inspect any setting and I am not claiming it is done. **Manual action:** Admin, Data streams, the web stream, Enhanced measurement (gear icon), switch **"Page changes based on browser history events" off**; change nothing else. Then follow section 5 of the [readiness checklist](peic-deployment-readiness-checklist.md) in DebugView. Until it is off, in-app navigations may be counted twice.

Verified on the live site without sending anything to Google (Google's script replaced by a local stub): first page view origin + path only, one page view per navigation, back and forward, no extra view for a query-only change, `dataset_download`, `chart_interaction` and `internal_nav` carry fixed labels only, no token or query anywhere, no duplicates (17 of 17). **Not measured:** the landing, About, Contact and Methodology pages (analytics is not loaded there).

## 10. New finding: hydration mismatch on `/` (pre-existing, not fixed)

On the live landing page the browser reports React error #418. Cause found: when Vercel **regenerates** `/` at runtime, the server renders the app header around the marketing page (`ConditionalAppChrome` does not see `/` as a marketing path); the browser then re-renders correctly, so visitors end up on the right page, but the HTML (and a JavaScript-off visitor) shows the app header above the hero, and the console logs the error. The build-time copy is correct, `/home` is correct, and the **previous** deployment `83b5d50` behaves the same after regeneration, so this is **not caused by this release**. I did not change code for it: it would be new, unaudited code, and the cause of the pathname difference on Vercel is not proven. Suggested follow-up: make the marketing/app choice independent of `usePathname()` on the server (for example per-route layouts), test on a Preview, then ship.

Side effects of the diagnosis: Vercel created temporary share links on two deployments (the previous Production one and the Preview) to let me read them; they expire after 23 hours.

## 11. Remaining approvals (nothing applied)

`0056b`, `0059`, `0057`, `0058`: not applied, not authorised by this release. Order unchanged: after a natural run is verified, `0056b`; then `0059`; `0057` in a quiet window; `0058` later with the secret rotation. No `supabase db push`, grant change or secret rotation was done.

## 12. Outstanding work

- Owner: weekly ingestion tasks (reserves, FRED, World Bank) and Task Scheduler hardening; GA4 setting; Search Console; contact mailbox `feedback.peic@gmail.com` confirmed as monitored (I cannot verify it; no claim of email support is made).
- Engineering: the `/` hydration fix above; GA coverage of marketing pages (decision); public disclaimer; thin indicator pages.
- Not claimed: real-time data, comprehensive market coverage, verified email support, analytics coverage of the marketing pages.

## 13. Verdict

**The release is live and verified for its public behaviour, with three open items:** a natural market-job run to observe, the GA4 setting, and the pre-existing `/` hydration mismatch. No security or access-control regression was found.
