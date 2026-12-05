# PEIC growth phase: final report

2 Dec 2026. Production `www.pakeconintel.com` runs `61cc5cd` and was **not touched** (read-only requests and read-only queries only). All changes below are on branch `feat/seo-growth-engine`, local, **not pushed, merged or deployed**.

Written for: the project owner.

**Superseded in part (4 Dec 2026).** A pre-deployment review found and fixed further defects, proved the homepage cause and re-ran every check. For release decisions use [peic-final-predeployment-report.md](peic-final-predeployment-report.md); the numbers below are the 2 Dec record.

Labels: **[V]** verified · **[L]** implemented locally and tested · **[R]** recommendation · **[O]** owner action · **[N]** not accessible or not tested.

Documents: [growth and marketing](peic-growth-marketing-audit.md) · [Search Console](peic-search-console-audit.md) · [content and SEO](peic-content-seo-audit.md) · [analytics and conversion](peic-analytics-conversion-audit.md) · [technical quality](peic-technical-quality-audit.md) · [data freshness](peic-data-freshness-action-plan.md) · [30/60/90 roadmap](peic-growth-roadmap-30-60-90.md).

## 1. Baseline **[V]**

| Item | Value |
|---|---|
| Repository, branch | `C:\ECONOMY DASHBOARD\pakistan-economy-dashboard`, `feat/seo-growth-engine`, HEAD `554da4a` (docs on top of `61cc5cd`) |
| Production release | `61cc5cd`, deployment `dpl_3JLDnnaRqAErShp6dgjwqXJhMqC9` (2 Dec 2026) |
| `main`, remote branch | `main` = `61cc5cd`; remote `feat/seo-growth-engine` = `554da4a` (via `git ls-remote`, nothing fetched into refs) |
| Stashes | 3, intact: `736eb74`, `67b56fe`, `f681845` |
| Public pages, sitemap | 43 and 43 (landing, Overview, site map, 3 trust pages, 37 indicator pages) |
| Analytics | `PrivacyGoogleAnalytics` + `AnalyticsListener`; before: app routes only |
| Known data problems | Net liquid reserves about four weeks stale; FRED and World Bank weekly tasks not run since 16–23 Nov; SBP recovered 2 Dec |
| Open Production approvals | Migrations 0056b, 0057, 0058, 0059 unapplied; a natural `global-markets-freshness` run is still to be observed |
| Earlier reports | `peic-marketing-audit.md`, `peic-growth-roadmap.md`, `peic-production-release-report.md` (their open items are carried into the roadmap) |

## 2. Findings in short

1. **Homepage hydration error (#418)** [V]: cause isolated to the chrome decision using the URL string; fixed locally by using the route tree [L]. The Vercel-specific trigger was not reproducible locally; a post-deploy check is specified [O/R].
2. **Search Console** [N]: no access. Technical observation shows no blocking error; URL-level action list and owner checklist written.
3. **Content** [V]: 25 of 43 pages were thin or missing context; guidance, methodology, limitations and a disclaimer are now on all indicator pages [L]. Grades after: 7 A, 26 B, 7 C, 3 D.
4. **Honesty of wording** [V]: 12 pages called delayed data "live" or "real-time"; corrected [L] and guarded by a test.
5. **Accessibility** [V]: the skip link had no target on every page but the Overview and indicator pages had no `<main>`; fixed [L]. Colour contrast (172 elements) and in-text link styling remain [R].
6. **Analytics** [V]: marketing pages were unmeasured; now measured once, with two fixed-label events [L]. The GA4 history-events setting is still an owner step [O].
7. **Data freshness** [V]: the weekly tasks lack the network condition, retries and logon trigger that the SBP task has; owner steps and a logging wrapper written [L][O].
8. **Trust**: public disclaimer written and implemented [L]; contact mailbox still unconfirmed [O]; no legal review [O].

## 3. Changes made locally **[L]**

| Area | Change | Main files |
|---|---|---|
| Hydration | Marketing versus app chrome from the route tree | `src/components/ConditionalAppChrome.tsx` (+ `conditionalAppChrome.test.ts`) |
| Indicator guidance | Registry of how to read a rise or fall, methodology and limitations for the 31 template pages; template renders it | `src/lib/indicatorProfiles.ts`, `src/components/seo/SeoPageLayout.tsx` |
| Disclaimer | One component; short form on all 43 pages; full text at `/methodology#disclaimer` | `src/components/PublicDisclaimer.tsx`, `SeoPageLayout`, `DataPageShell`, `ExplorePlatform`, `MarketingFooter`, three custom pages, site map, `methodology/page.tsx` |
| Wording | "Live" and "real-time" removed from public indicator copy and the dashboard button (three languages); gold, silver and USD/PKR titles and descriptions made accurate | 20 page files, `src/lib/i18n/translations/{en,ur,rm}.ts` |
| Accessibility | `<main id="main-content">` on the shared layouts and the site map; focusable, named scroll regions on the landing strip and the Methodology table | five layouts, `site-map/page.tsx`, `LiveIndicatorTape.tsx`, `methodology/page.tsx` |
| Analytics | Mounted once in `ConditionalAppChrome`; `contact_clicked`, `cta_clicked` with fixed labels | `ConditionalAppChrome.tsx`, `AppShell.tsx`, `events.ts`, `AnalyticsListener.tsx`, `Hero.tsx`, `MarketingFooter.tsx`, `about`, `contact` |
| Ingestion | Owner-run logging wrapper (not registered, not run) | `ops/ingestion-wrapper/run-ingestion.cmd` |
| Documents | Eight new documents; `PROJECT_CONTEXT.md` and `peic-growth-roadmap.md` updated | `docs/`, `PROJECT_CONTEXT.md` |

Tests changed because they pinned the old behaviour: `downloadDatasetsShortcut.test.ts` (path list became a segment list) and `pageLocation.test.ts` (analytics now mounted in `ConditionalAppChrome`, not `AppShell`). New tests: `conditionalAppChrome.test.ts`, `growthPhase.test.ts` (profiles, disclaimer, events, wording guard on all 37 indicator pages, accessibility, wrapper).

Not changed: any economic calculation or source value, access control, authentication, the database, secrets, GA4, Search Console or Vercel settings; no stock-market feature was added.

## 4. Tests and checks (exact results)

| Check | Result |
|---|---|
| `tsc --noEmit` | clean (only the known stale generated file under `.next/dev/types`) |
| ESLint on the 39 changed or new TypeScript files | 0 problems |
| Full Vitest suite, `--testTimeout=30000` | **3,692 of 3,693 pass.** The one failure is the documented baseline `migrationGrants` "guard mutant" (Windows line endings), which failed before this work. An earlier run of this phase had a second failure, `cpiIngestionSchedule.test.ts` (`ops/scheduled-tasks` may hold only the one task definition), caused by my new wrapper; I moved the wrapper to `ops/ingestion-wrapper/` instead of changing the test |
| Staging-connected production build (293 pages) | succeeded; **not Production** |
| HTTP: 43 URLs as guest and Googlebot, status matrix (404 unknown and removed stock pages, 307 protected, 401 private APIs and files, 301 old URLs) | all pass |
| Server HTML of 44 routes | right chrome on every route; exactly one `<main>` each; disclaimer and Methodology link on 43 of 43 |
| JavaScript disabled | 43 of 43 pages show content |
| Client navigation landing → overview → back → methodology, desktop and mobile | right chrome at each step; no hydration or React error |
| Analytics (local build, fake ID, stubbed script) | 20 of 20 new checks; 12 of 12 unchanged app-route checks; the 5 assertions that said "marketing pages are unmeasured" fail by design |
| axe accessibility, 15 page types × 2 viewports | landmark, skip-link, banner findings gone; contrast and link styling remain |
| Lab performance (live site and local) | JavaScript +5 KB on the landing page; CLS 0; LCP differences within noise |

Evidence files are under `C:\Users\farza\peic-incident-s1-evidence\growth-phase\` (outside the repository).

## 5. Remaining risks

1. The hydration fix is verified for correctness of the decision, **not yet on Vercel's regeneration path** (not reproducible locally).
2. Analytics on marketing pages adds a small script load; its real-user effect is unmeasured [N].
3. Colour contrast (172 elements) and in-text link styling remain; a token-level design change.
4. Net liquid reserves, FRED and World Bank remain stale until the owner acts.
5. No privacy notice, no consent decision, no legal review of the disclaimer.
6. No Search Console or GA4 data: every growth decision is still evidence-light.
7. Three grade D pages (EUR, GBP, Henry Hub) are a decision, not a fix.

## 6. Owner actions **[O]**

In priority order (full detail in the linked documents):
1. Review and approve deploying this branch (then I run the post-deploy checks, including the 15-minute regeneration check on `/`).
2. Switch off GA4 "Page changes based on browser history events" (`docs/ga4-owner-action-guide.md`). *Corrected 4 Dec 2026: do this now; the release live since 2 Dec already sends its own page views.*
3. Search Console: verify, submit `sitemap.xml`, inspect four URLs (`peic-search-console-audit.md` §4).
4. Harden and refresh the ingestion tasks (`peic-data-freshness-action-plan.md` §5).
5. Confirm the contact mailbox is monitored.
6. Decide the privacy notice and consent position, and the thin-page options.

## 7. Git state

Branch `feat/seo-growth-engine`. HEAD was `554da4a` at the start. The work is committed as **one local commit** on top of it (see `git log -1`); the working tree is clean afterwards. Nothing was pushed, merged or deployed; `main`, `56cdb35`, `4d6bae5`, `61cc5cd`, `554da4a` and the three stashes are untouched.
