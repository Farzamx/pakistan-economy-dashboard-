# PEIC final pre-deployment report

5 Dec 2026. Release review of the growth/marketing/SEO/analytics/accessibility work on branch `feat/seo-growth-engine`.

Written for: the owner, to decide whether to release.

## 1. Executive verdict

**READY AFTER OWNER ACTIONS.**

No blocker was found. The review found and fixed real defects (several indicator reading guides described a different series from the one shown, including a reversed fiscal-deficit reading; the ingestion wrapper's network wait would have been skipped under Task Scheduler; gold and silver futures were called "spot"), proved the cause of the homepage hydration error on Production, cleared the last failing test without touching any migration or security assertion, and re-ran every check on a build of the final code.

Before deploying, you need to:
1. **Keep or revert** Google Analytics on the five marketing pages (the release reverses your August 2026 choice).
2. **Switch off the GA4 "browser history events" setting now** (it double-counts navigations on the live site today).
3. **Authorise the deploy** and note the rollback target.

| Where verified | What |
|---|---|
| Locally (laptop, local staging-connected build) | tests, type check, lint, build, 43 pages, no-JS, navigation, analytics with a fake ID, accessibility scans, lab performance, wrapper (fake repository) |
| Staging | the local build reads the staging Supabase project; no separate staging deployment |
| Production | only public read-only requests to the current release `61cc5cd` (page status, stock-page 404s, ticker, the hydration cause) and a read of Task Scheduler on the laptop |
| Not verified | the fix on Vercel's regeneration path, the real GA4 property, member and admin sessions, Production database state (not re-queried), manual keyboard and screen-reader use, field performance |

## 2. Repository and Git state

| Item | Value |
|---|---|
| Branch | `feat/seo-growth-engine` |
| Commits on top of `main` (`61cc5cd`) | `554da4a` (docs, 2 Dec) → `1f16e40` (growth phase) → `0a7cfe5` (review fixes) → the documentation commit that adds this report |
| `main`, local and remote | `61cc5cd` (unchanged) |
| Remote feature branch | `554da4a` (nothing pushed) |
| Stashes | `736eb74`, `67b56fe`, `f681845` (untouched) |
| Working tree after the review | clean |

## 3. Changes reviewed

The 50 files of `1f16e40`: indicator guidance registry (31 pages), public disclaimer (43 pages), "live"/"real-time" wording, accessibility landmarks, the hydration fix, analytics on marketing pages with `contact_clicked` and `cta_clicked`, the ingestion wrapper, changed tests, gold and silver metadata, and eight documents. Item-by-item findings: [peic-final-predeployment-audit.md](peic-final-predeployment-audit.md) §2.

## 4. Additional local fixes (commit `0a7cfe5`, 21 files, +141 / −82)

| Area | Fix |
|---|---|
| Indicator guidance | Fiscal deficit read as a signed balance (higher = smaller deficit); net FDI; money supply as a stock; growth-rate wording for GDP, LSM, private credit; inflation "rises more slowly" rather than falls; core inflation "weighed", not "targeted"; correct sources for energy, US 10-year and metals |
| Wording (pre-existing on Production) | Gold and silver: "international price", "not a local Sarafa Bazaar quote", no "spot"; Methodology: FRED cadence; core-inflation description no longer says the State Bank "targets" it (and is back under 160 characters) |
| Ingestion wrapper | Waits with `ping`, not `timeout`; overridable paths for testing; exit code preserved |
| Accessibility | 9 in-text links underlined; 4 headings `h4` → `h3`; one scroll region focusable and named; lighter labels darkened (site map, data-quality badge, "Developed by" badge) |
| Tests | `migrationGrants` accepts CRLF working copies; guidance pinned to page content; wrapper wait pinned; comments record the proven hydration cause |

Documentation updated: GA4 timing corrected in four documents; the 2 Dec reports marked as superseded in part; the freshness snippet's logon trigger fixed; `PROJECT_CONTEXT.md` updated. New: this report, the audit, readiness checklist, regression and security reports, post-deployment plan, owner checklist.

**Not changed:** economic calculations or values, access-control policy, migrations, RLS, grants, secrets, environment configuration, dependencies.

## 5. Test results

| Check | Result |
|---|---|
| `npx vitest run --testTimeout=30000` | **3,700 / 3,700** (171 files); 106 / 106 in the seven affected files after the last one-line change |
| Security subset | 578 / 578 |
| `tsc --noEmit` | clean except a stale git-ignored generated file (`.next/dev/types`) |
| ESLint | 0 problems in 51 changed files; 25 pre-existing in unchanged files |
| Build (staging-connected, isolation-checked) | exit 0, 293 / 293 pages |
| Pages / status matrix / no-JS / header on 44 routes / navigation | 43 / 25 of 25 / 43 / 0 mismatches / 10 of 10 |
| Analytics (fake ID) | 20 / 20 new; 12 / 12 app-route |
| axe | contrast 172 → 42; in-text links 18 → 0; heading order 6 → 0; scroll regions → 0 |

Full commands and outputs: [peic-regression-test-report.md](peic-regression-test-report.md).

## 6. Remaining test failure

**None.** The `migrationGrants` "guard mutant" failure was the test's own line-ending assumption on Windows (the migration file is LF in Git, CRLF on this laptop). The pattern now accepts both; the analyser gives identical results for either; no migration, assertion or expected permission changed.

## 7. Security findings

No regression. The release touches no security-relevant file; S-1 protections, grants, default-deny routing, auth, private APIs, cron protection and test isolation are covered by passing tests; the stock-market pages stay removed (404 locally and on Production). The code calls only database functions present on Production (static scan, 38 of 38). Detail: [peic-security-regression-report.md](peic-security-regression-report.md).

## 8. Hydration verification

**Cause proven on Production (4 Dec):** Vercel regenerates `/` with server pathname `/index` (`"c":["","index"]` in the page's flight data). The old code expected `"/"` and chose the app header. The fix reads the route tree, which for `/` is the root page in every case.

**Verified locally:** right header on 44 routes, navigation both ways on desktop and mobile without hydration errors, no-JS rendering. **Not verified on Vercel**; that path exists only after a deploy. Check: [peic-post-deployment-verification-plan.md](peic-post-deployment-verification-plan.md) §2.

## 9. Analytics and privacy

Mounted once; no duplicate page views; nothing from the query, fragment or a token is sent; events carry fixed labels only; the site makes no consent claim. **Not verified in the real GA4 property.** Owner decisions: marketing-page measurement, the history-events setting, privacy notice and consent.

## 10. SEO and accessibility

SEO: all 43 pages pass (status, canonical, robots, metadata, structured data, social image, links); same two long descriptions as Production. Accessibility: large automated improvement; 42 contrast findings remain from two app-wide colours (your design decision); manual testing not done.

## 11. Data freshness

Not affected by the release, but urgent. SBP task ended abnormally on 3 Dec (`0x8007042B`) and did not run on 4 Dec; the weekly reserves, FRED and World Bank tasks have failed since 23 Nov. The site labels stale figures (FX reserves "stale", 6 Nov) and never invents values. Nothing was triggered or changed. Steps: [peic-owner-action-checklist.md](peic-owner-action-checklist.md) §C.

## 12. Outstanding owner actions

Before the deploy: A1 analytics on marketing pages, A2 GA4 setting, A3 authorise the deploy, A4 rollback target. After: post-deploy checks, member/admin sign-in. Independent: ingestion tasks, Search Console, contact mailbox, privacy notice, disclaimer legal review, contrast colours, thin pages, pending migrations `0056b`–`0059`. Full list: [peic-owner-action-checklist.md](peic-owner-action-checklist.md).

## 13. Release blockers

None.

## 14. Post-deployment checks

[peic-post-deployment-verification-plan.md](peic-post-deployment-verification-plan.md): deployment commit and alias; 43 pages and status matrix; no-JS; disclaimer and corrected content; **the homepage check at least 15 minutes after the deploy and again the next day**; GA4 DebugView; then freshness over the following days. Rollback: promote the `61cc5cd` deployment (code only; nothing in the database, environment or access rules changes).

## 15. Commit to deploy, if approved

**The tip of `feat/seo-growth-engine`: the documentation commit that adds this report**, whose parent is code commit **`0a7cfe5`**. The documentation commit changes only `docs/` and `PROJECT_CONTEXT.md`, so deploying it ships exactly the code verified in build `rr3` (its `src/` was compared file by file with `0a7cfe5`: identical). The SHA of the documentation commit is given in the hand-over message and by `git log -1` on the branch.

Nothing was pushed, merged or deployed.
