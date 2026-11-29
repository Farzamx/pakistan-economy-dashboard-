# P0: scheduled workers after the S-1 Production fix

**Verified at:** 2026-11-28 12:06–12:08 UTC. The window covers the fix, 09:15:03 UTC, to 12:07:16 UTC.

**Verdict: PASS (29 Nov 2026, 09:55 UTC; see the first update below).** Earlier verdict, kept for the record: CONDITIONAL PASS (re-checked 13:54 UTC: no change. GitHub `global-markets-freshness` still has not run (9.3 h since its last run; longest observed gap 11.9 h), and the Vercel 18:00 and 20:00 jobs are not yet due.)
- Everything that has run since the fix succeeded, with no authentication or permission errors.
- **GitHub `sync-economic-calendar` is now verified** (see the update below).
- Three requested jobs have **not run yet**: GitHub `global-markets-freshness` (normal GitHub delay) and both evening Vercel jobs (18:00 and 20:00 UTC).

## Update 29 Nov 2026, 09:55 UTC: **PASS**

All four requested jobs have now run naturally since the fix, and every one succeeded. No job was triggered.

The checks were read-only and targeted Production explicitly (`jmephdhyglbsetdthgby`): `cron_run_log` was read as `supabase_read_only_user`, and gateway and Postgres logs were read in two windows (24 h, then the rest).

| Job | Runs since the fix | Result |
|---|---|---|
| GitHub `sync-economic-calendar` (`official-calendar-sync` and the related jobs) | 28 Nov 12:24, 20:28; 29 Nov 01:32, 09:28 | all success |
| GitHub `global-markets-freshness` | 28 Nov 13:56, 21:37; 29 Nov 02:52 | all success ("All 12 indicators fresh") |
| Vercel 18:00 calendar sync | 28 Nov 18:24:23 | success |
| Vercel 20:00 notification-worker safety net | 28 Nov 20:21:42 | success (0 jobs, 0 send failures) |
| Postgres `unauthorized` / `permission denied`, 28 Nov 09:15 to 29 Nov 09:55 | | **0** |
| Database-function calls with a status other than 200/204, same period | | **0** |
| Positive control: database-function calls, 28 Nov 09:15 to 29 Nov 09:15 | 2,047 (1,435 × 200, 612 × 204) | the logs were readable |

**Not authentication failures:** three ingestion **watchdogs** (`netliquidreserves`, `fred`, `pbs-cpi-groups`) logged `failure` on 29 Nov at 09:11. Each says the underlying ingestion has been **stale** since 16 Nov (or 6 Nov), with the alert already sent and suppressed. That staleness predates the fix and is a separate data-freshness issue (see `docs/peic-release-readiness-audit.md`).

Evidence is in `C:\Users\farza\peic-incident-s1-evidence\release-audit\`.

## Update 12:42 UTC: GitHub calendar sync verified

| Check | Result |
|---|---|
| GitHub run | `sync-economic-calendar` 12:24:31 UTC: **completed / success** |
| Secret-protected calls it made | `log_source_health` 204 ×13, `store_cpi_category_breakdown` 200, `store_cpi_monthly_index` 200, `get_pending_notification_jobs` 200, `log_sync_trigger` 204, `log_cron_run` 204 ×10. **All 200/204.** |
| `cron_run_log` since the fix | `official-calendar-sync`, `calendar-gap-detection`, `cpi-pbs-sync`, `trade-balance-sync`, `fx-reserves-sync`, `sbp-actual-value-sync`, `lsm-yoy-sync`, `notification-worker`, `sbp-freshness-audit` and `post-release-verification` all **success**, plus `macro-intelligence-snapshot` |
| Errors since the fix | 0 Postgres `unauthorized` / `permission denied`; 0 non-2xx database-function calls |

**Still outstanding:**
- **GitHub `global-markets-freshness`:** last run 04:34 UTC, 8.4 h ago at 12:58. Its longest gap seen is 11.9 h.
- **Vercel calendar sync:** 18:00 UTC.
- **Vercel notification-worker safety net:** 20:00 UTC.

The same read-only checks below apply.

## Method (read-only)

- **GitHub:** run history read through GitHub's public API.
- **Logs:** Supabase gateway and Postgres logs read with `supabase logs`.
- **Database:** `cron_run_log` read with `db query --read-only`, running as `supabase_read_only_user`, which cannot write.
- **Target:** every database and log call was confirmed as `pak economic intelligence dashboard (jmephdhyglbsetdthgby)`.
- **Not done:** no job was triggered, nothing was changed, and no personal data was read.
- **Evidence:** saved outside the repository in `C:\Users\farza\peic-incident-s1-evidence\p0\`.

## Requested jobs

| Job | Since the fix | Status |
|---|---|---|
| GitHub `sync-economic-calendar` | At 12:08: no run yet (last 03:32:30 UTC). **Ran 12:24:31 UTC: success, verified (see update).** | **Awaiting schedule: GitHub delay, not a failure.** Over its last 99 runs the gap between runs had a median of 5.9 h, a 90th percentile of 8.5 h and a maximum of 12.3 h; 9 of those gaps were longer than the current one. No failed run exists. |
| GitHub `global-markets-freshness` | **No run yet.** Last run 04:34:35 UTC (success), 7.5 h ago. | **Awaiting schedule.** Median gap 6.9 h, max 11.9 h; 40 of 99 gaps were longer than the current one. No failed run exists. |
| Vercel 18:00 UTC calendar sync | not due yet (18:00, usually runs about 18:24) | **Awaiting schedule** |
| Vercel 20:00 UTC notification-worker safety net | not due yet (20:00, usually runs about 20:21). Last run 2026-11-27 20:21:42, success. | **Awaiting schedule** |
| Vercel 10:00 UTC macro-intelligence snapshot (not requested; the only job that ran) | **Ran 10:35:56 UTC: success** | **Verified** |

## The 21 secret-protected functions since the fix

| Function | Calls | HTTP status |
|---|---|---|
| `store_macro_intelligence_snapshot` | 1 (10:35:59) | **200** |
| `log_cron_run` | 1 (10:35:59) | **204** |
| the other 19 | 0 | none (no job has called them yet) |

Both calls came from the Vercel application (`node`, `supabase-js`). They prove that a real worker authenticates with the correct secret under the fixed helper.

## Errors

| Check | Result |
|---|---|
| Postgres log entries containing `unauthorized` or `permission denied` since the fix | **0** |
| Database-function calls with a status other than 200/204 since the fix (all functions) | **0** |
| Other database-function traffic since the fix | 405 calls, all 200/204: public reads (canonical observations, market fallback, weekly and macro intelligence, CPI, cron history) and 72 market-snapshot writes (the expected render-time writer, unrelated to S-1) |

## `cron_run_log` (read-only, at 12:08:00 UTC)

- **Runs since the fix:** one, `macro-intelligence-snapshot` at 10:35:56, **success**. That log row was itself written through `log_cron_run`, a secret-protected function.
- **Latest run of every relevant job: success.**

| Job | Success in last 50 kept | Last run (UTC) | Before / after fix |
|---|---|---|---|
| official-calendar-sync | 50/50 | 28 Nov 03:32 | before |
| sbp-actual-value-sync | 50/50 | 03:33 | before |
| calendar-gap-detection | 50/50 | 03:32 | before |
| notification-worker | 50/50 | 03:33 | before |
| notification-worker-safety-net | 50/50 | 27 Nov 20:21 | before |
| global-markets-freshness | 50/50 | 04:34 | before |
| macro-intelligence-snapshot | 50/50 | **10:35** | **after** |
| revalidate-fx | 50/50 | 03:37 | before |
| sbp-freshness-audit | 50/50 | 03:33 | before |
| lsm-yoy-sync | 50/50 | 03:33 | before |
| trade-balance-sync | 49/50 | 03:33 | before |
| fx-reserves-sync | 48/50 | 03:33 | before |
| cpi-pbs-sync | 46/50 | 03:32 | before |
| post-release-verification | 38/50 | 03:33 | before |
| sbp-ingestion-watchdog | 33/50 | 09:11 | before |

## Comparison with the pre-fix baseline

The success counts are **identical** to the baseline recorded in `docs/post-s1-security-hardening-report.md` §1. The lower counts (`post-release-verification`, `cpi-pbs-sync`, `fx-reserves-sync`, `trade-balance-sync`, the ingestion watchdogs) are unchanged, and they date from before the fix: they are data-freshness and verification alerts, not authentication failures. No new failure appeared after 09:15:03 UTC.

## Still to verify (next natural runs, read-only)

| When | Check |
|---|---|
| After the next GitHub `sync-economic-calendar` run (expected by about 15:50 UTC at the observed maximum gap) | `cron_run_log` gets new `official-calendar-sync`, `sbp-actual-value-sync`, `notification-worker` and related rows with `success`. Calls to `sync_event_actual`, `log_sync_trigger`, `log_source_health` and `get_pending_notification_jobs` return 200/204. |
| After the next GitHub `global-markets-freshness` run (by about 16:30 UTC at the observed maximum) | A new `global-markets-freshness` row with `success` and a `log_cron_run` 204 |
| After 18:30 UTC | A Vercel calendar-sync row (`sync_trigger_log` scheduler `unknown`) with `success` |
| After 20:30 UTC | A new `notification-worker-safety-net` row with `success` |
| Each time | 0 Postgres `unauthorized` / `permission denied`, and 0 non-2xx database-function calls since 09:15:03 |

The same saved queries work for each check: `mon_edge.sql`, `mon_pg.sql`, `p0_non2xx.sql` and `P0_cron.sql`, with the evidence. When all four jobs above have succeeded, the verdict becomes **PASS**.

## Scope confirmation

No job was triggered or replayed. No record, function, grant, migration, secret, workflow, Vercel setting or environment variable was changed. No personal data was accessed. Nothing was committed, pushed, merged or deployed. Branch `feat/seo-growth-engine` at `a1fa370`, `main` at `83b5d50`, 3 stashes intact.
