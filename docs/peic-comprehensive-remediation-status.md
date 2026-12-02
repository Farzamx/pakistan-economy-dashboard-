# PEIC: comprehensive post-S-1 remediation status

28 Nov 2026, about 13:00 UTC. Branch `feat/seo-growth-engine` (base `a1fa370`). `main` is `83b5d50`, unchanged.

**Production: no changes in this task.** All Production access was read-only, with the target checked on every call.

> **Update, 29 Nov 2026 (about 10:40 UTC): release-readiness audit.** See `docs/peic-release-readiness-audit.md`. Verdict: **READY FOR OWNER APPROVAL**.
> - **P0 is now PASS.** All four natural jobs succeeded; 0 `unauthorized`; 0 failed function calls since the fix.
> - **0059 hardened:** it now refuses an unexpected writer body (PGlite 32/32).
> - **Assistant test timing fixed;** the not-advice label was added to the Recommended Allocation.
> - **Production state (read-only, 29 Nov):** only 0055 applied; 0056a, 0056b, 0057, 0058 and 0059 not applied.
> - **Staging:** 0055, 0056a, 0056b, 0057 and 0059 applied; 0058 not applied.
>
> Section 6 item 6 (P0) is resolved.

> **Update, 28 Nov 2026 (about 17:30 UTC): stock-market features removed.** The KSE-100 page, the US-listed ETF proxy (NYSE: PAK), the PSX asset and equities bucket in the Decision Support Lab, the assistant's PSX routing and 135 knowledge-base entries, the navigation and search shortcuts and the related SEO entries were removed. `/pakistan-stock-market` now answers 404. A new migration, **0059**, drops `pak-etf` from the snapshot writer's allow-list. It was **applied on staging at 16:07:49 UTC**, is prepared for Production (not applied) and passes PGlite 26/26. Full detail: `docs/stock-market-feature-removal-report.md`. The sections below are updated where this changes them.

## 1. Original risks and status

| Risk | Status |
|---|---|
| **S-1** NULL secret bypasses 21 worker functions | **Fixed** on staging and Production (27–28 Nov, migration 0055 v2). Now recorded in repository history (`supabase/migrations/0055_*`) and in staging's history. |
| Anonymous market-snapshot writer (`upsert_market_fallback_snapshot`) | **Fixed on staging** (0056a + code + 0056b). Production: **open** until the rollout below. |
| Snapshot writes unawaited; stale-overwrite race | **Fixed in code** (M1), tested locally (25/25, mutation-checked) and against staging (7/7) |
| Unneeded `authenticated`/`service_role` EXECUTE; unused `reset_event_to_scheduled`; client-callable trigger and token functions | **Fixed on staging** (0057, rollback verified). Production: open. The five notification workers keep `authenticated` (repository invariant; owner decision). |
| Broad table grants including TRUNCATE (behind row level security) | **Prepared** (0058 + capture-rollback + flow checks). Not applied anywhere. |
| Shared secret never rotated | **Planned** (`docs/secret-rotation-plan.md`). Not rotated. |
| Subscriber exposure 29 Jun – 30 Aug (no logs) | **Owner decision memo** (`docs/s1-subscriber-impact-decision-memo.md`) |
| Testing against Production (1 Jul e-mails); CLI linked to Production | **Safeguards added** (script target guard; worker e-mail guard). CLI link: owner action. |

## 2. Tests executed (exact results)

| Suite | Result |
|---|---|
| TypeScript (`tsc --noEmit`) | clean |
| ESLint | 5 errors / 20 warnings, **identical to the baseline**, all in untouched files |
| Full Vitest suite | **3,515 / 3,516** (162 files). The only failure is the known Windows line-ending test `migrationGrants › guard mutant…` (unrelated; `docs/migration-grants-line-ending-failure.md`). |
| Snapshot regression tests | 25/25; 2 mutations caught |
| Secret-guard tests | 7/7 (comment-aware; committed-equals-applied check) |
| Isolation and Production-guard tests | 16/16 (repository isolation policy 10 + new 6) |
| Grants analyzer (`migrationGrants`) | 104/105 (known Windows failure only); accepts 0055 and 0057 |
| Disposable PostgreSQL (PGlite) | `verify-0055.mjs` 39/39; `verify-0055-v2.mjs` 34/34 |
| Isolated production build | compiled; 230 pages; **0** snapshot write attempts during the build |
| HTTP route matrix (guest/member access, sitemap, canonical, redirects) | **573 / 573** |
| Staging: 0056a checks | all pass (§3) |
| Staging: application against the REST API | 7/7 before and 7/7 after 0056b |
| Staging: 0057 suite | 84 probes before and after; diff exactly as intended; subscription and trigger flows unchanged; 176-call worker test as expected |
| Staging: 0057 rollback | 0 effective-privilege differences across 40 functions; re-apply identical |
| Staging: 0058 flow checks (current grants) | run; behave as expected |
| **Stock-market removal (28 Nov, later):** full Vitest suite | **3,588 / 3,589** (164 files; only the known Windows line-ending test fails) |
| Stock-market removal: regression suite, PGlite 0059, staging build HTTP, browser | 56/56 (mutation-checked); 26/26; 146/146; 50/50 |

**Not run:** the GA4 browser check (GA code unchanged since it last passed: 14/14 with the real container); a browser pass of market pages against staging; any real signed-in member session.

## 3. Staging changes (`gtqxrqgwrmcvamhkbpvi`)

| Time (UTC) | Change | Verified |
|---|---|---|
| 12:22:36 | 0056a applied | yes |
| 12:24:59 | 0056b applied | yes |
| 12:24–12:25 | 1 synthetic `pak-etf` row created by the tests, then deleted (0 remain, 11 rows total) | yes |
| 12:30:53 | 0057 applied; rollback tested at 12:32 and 12:33; re-applied | yes |
| 12:34:56 | migration history repaired: 0054 and 0055 recorded (55 rows) | yes |
| 16:07:49 | **0059** applied: `pak-etf` removed from `write_market_fallback_snapshot`'s allow-list. Owner, ACL, `search_path` and the S-1 helper are unchanged. 0 rows deleted (none existed). | yes (pre/post state, rolled-back probe) |

**Not applied on staging:** 0058; secret rotation. 0057 is applied but not recorded in staging's history.

## 4. Rollback status

| Change | Rollback | Tested |
|---|---|---|
| 0056a | `supabase/proposed/0056a_…_rollback.sql` (drop the new function) | PGlite |
| 0056b | `supabase/proposed/0056b_…_rollback.sql` (re-grant; **reopens the old hole**) | PGlite |
| 0057 | `supabase/rollbacks/0057_…_rollback_{staging,production}.sql` | **staging, exact**; Production file generated from today's catalog, not executed |
| 0058 | generated at apply time by `0058_capture_rollback_grants.sql` | capture script run on staging |
| 0059 | `supabase/proposed/0059_…_rollback.sql` (restores the 13-symbol allow-list) | PGlite 26/26 (rollback and re-apply included) |

## 5. Release readiness of `feat/seo-growth-engine`

| Category | Item | State |
|---|---|---|
| **Security blocker** | The branch writes snapshots through `write_market_fallback_snapshot`. **0056a must be applied to Production before this code is released.** Otherwise writes fail: logged, non-fatal, but fallbacks stop refreshing. | blocker on ordering, not on code |
| Security | GA4 URL privacy (code done, verified); **owner action**: turn off GA4 "page changes based on browser history events" | owner |
| Security | Public/member route access: 573/573; default-deny unchanged | ready |
| Security | Worker e-mail guard and script target guard | ready |
| Data integrity | Snapshot durability and ordering | fixed |
| Data integrity | KSE-100 page showed a US-listed ETF proxy | **removed** with every stock-market feature (page answers 404; `docs/stock-market-feature-removal-report.md`) |
| Functional | Preview environment: which Supabase it uses is unverified, so no staging-connected Preview test was possible | owner check |
| SEO | 32 template pages thin; prioritised list exists | deferred |
| Performance | Interest Rate page about 1.4 MB HTML; plan in `docs/interest-rate-page-performance.md` | deferred |

## 6. Remaining risks

1. **Production still has the anonymous snapshot writer, the unneeded function grants, and the broad table grants** until the rollout below.
2. The five notification workers keep `authenticated` EXECUTE (secret-gated).
3. The CLI in this checkout is linked to Production.
4. One shared, unrotated worker secret.
5. Unlogged period, 29 Jun – 30 Aug: an owner decision.
6. ~~**Production scheduled-job verification**~~. **Resolved 29 Nov: P0 = PASS** (`docs/p0-post-s1-worker-verification.md`).
7. **Stale ingestion (pre-existing, data freshness):** `fred-monthly-ingestion` and `netliquidreserves-ingestion` have been stale since 16 Nov, and `pbs-cpi-groups-ingestion` since 6 Nov (watchdogs on 29 Nov).

## 7. Owner decisions

1. Subscriber notification and token rotation (memo).
2. The GA4 enhanced-measurement setting.
3. Whether to drop `authenticated` from the five notification workers (analyzer rule 7).
4. Re-link or unlink the CLI.
5. When to apply 0058 and rotate the secret.
6. Approval of each Production step below.

## 8. Production rollout sequence (each step needs explicit approval)

1. **Read-only pre-checks:** catalog, grants, helper, secret present. Regenerate the 0057 Production rollback if the catalog changed.
2. **0056a** on Production; read-only post-checks (the new function exists; `anon` only; the old writer untouched).
3. **Merge and deploy** the branch (M1 code, GA privacy, SEO Stage 2, safeguards).
4. Observe the next natural `global-markets-freshness` run: `write_market_fallback_snapshot` returns 204 and `captured_at` advances; 0 `unauthorized`.
5. **0056b** on Production; the old writer is refused (verify read-only through the catalog).
6. **0057** on Production in a quiet window; read-only post-checks; observe the natural worker, subscription and calendar runs.
6a. **0059** on Production, any time after steps 2 and 3. It removes `pak-etf` from the writer. Run `supabase/rollout/production_postcheck_0059.sql` after it (`docs/production-rollout-execution-checklist.md` step 8a).
7. **Later, separately:** 0058 (after a real member-session test on staging), secret rotation (`docs/secret-rotation-plan.md`).

**Never:** `supabase db push` against Production; running a rollback as a test on Production.

---

## Update, 2 Dec 2026

- **Risk 7 (stale ingestion) is wider than recorded:** SBP daily ingestion last succeeded on 28 Nov 07:03 UTC and its watchdog has failed on 30 Nov and 1 Dec. The cause is the owner's laptop scheduler, not the code. Diagnosis and repair plan: `docs/peic-data-freshness-root-cause.md`. Nothing was run or changed.
- **Release readiness:** the branch now also fixes the public rendering (content without JavaScript, hourly revalidation, 404 for unknown paths, trust pages, social image). Verified by `tsc`, ESLint, the full test suite, a staging-connected production build, HTTP checks of all 43 public URLs and a browser pass (`docs/peic-predeployment-marketing-fixes.md`).
- **Access boundaries unchanged in strength:** default-deny stays; the only additions are three named pages and a 404 answer for paths that match no route.

---

## Update, 2 Dec 2026 (later): step 3 done

Rollout step 3 (merge and deploy the branch) is complete: `main` and the feature branch are at `61cc5cd`, deployed as `dpl_3JLDnnaRqAErShp6dgjwqXJhMqC9`. **Step 4 is pending**: observe one natural `global-markets-freshness` run (none has occurred since the deploy; the new writer has had no calls yet). 0056b, 0059, 0057 and 0058 are not applied. Details: [Production release report](peic-production-release-report.md).
