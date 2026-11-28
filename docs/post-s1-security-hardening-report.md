# Post-S-1 security hardening assessment (Production)

28 Nov 2026, 11:44–12:30 UTC.

**Assessment only.** No migration, permission change, secret rotation, job execution, data export or deployment was made. Every Production database query used the CLI's `--read-only` mode, which runs as `supabase_read_only_user` and cannot write. Each call's target was checked to be `pak economic intelligence dashboard (jmephdhyglbsetdthgby)`. Subscriber data appears only as counts.

**Evidence** is stored outside the repository in `C:\Users\farza\peic-incident-s1-evidence\hardening\`:
- `catalog.json`: all 46 functions, with their properties and grants
- `callers.json`
- `permissions_matrix.md`
- `tables_privileges.json`, `policies.json`
- `market_snapshots_rows.json`, `upsert_callers_7d.ndjson`
- `historical/` (20 query results)

Labels used:
- **VERIFIED:** observed on Production.
- **INFERRED:** reasoned, not observed.
- **NOT YET VERIFIED:** the event has not happened yet.

## Summary

| Area | Finding | Severity |
|---|---|---|
| S-1 fix | Still in place: helper md5 `f76a9282…` on Production and staging | — |
| Market-snapshot writer | `upsert_market_fallback_snapshot` is SECURITY DEFINER and executable by `anon`, `authenticated` and `service_role`, with no secret check. Anyone with the public key can overwrite the fallback prices visitors see when live sources fail. **No forged rows today** (12 legitimate rows). | **High** (integrity of displayed data) |
| Worker grants | All 21 secret-checked workers and every public function are also granted to `authenticated` and `service_role`. **No code path needs either**: every caller uses the anon key without a session. | Medium (defence in depth) |
| Unused exposed function | `reset_event_to_scheduled`: no application caller, 0 Production calls in 90 days; only `scripts/verify_sync_hardening.mjs` uses it | Medium |
| Table grants | All 25 tables: `anon` and `authenticated` hold SELECT/INSERT/UPDATE/DELETE/**TRUNCATE**. Row-level security is on everywhere and the policies are correct, so the API cannot reach rows. TRUNCATE bypasses row-level security, but the API does not expose it. | Medium (defence in depth) |
| Shared secret | One secret (`notification_worker`, 64 characters, set 29 Jun, never rotated) for all 21 workers. The helper checks a single value, so rotation has **no overlap** today. | Low–Medium |
| Historical exposure | No evidence of exploitation in persistent state for 29 Jun – 30 Aug, or in the 90 days of logs. Subscriber base: **8** (7 verified, 1 unsubscribed). | see §5 |
| Process | Production is used for testing: a verification script e-mailed 4 real subscribers on 1 Jul, and a local process writes market snapshots to Production | Medium |
| Migration history | Production has no migration history table; staging records only 0001–0053. Committing 0055 is safe, but a repository test must be adjusted first (verified). | Low |

## 1. Scheduled-worker monitoring after the fix (09:15:03 UTC)

| Worker | Status at 11:44 UTC | Evidence |
|---|---|---|
| Vercel `macro-intelligence-snapshot` (10:00) | **VERIFIED success**: ran 10:35:59; `store_macro_intelligence_snapshot` 200, `log_cron_run` 204 | gateway logs |
| GitHub `sync-economic-calendar` | **NOT YET VERIFIED.** No run since the fix; last run 03:32 UTC. GitHub delays this schedule to about every 6–7 h. | GitHub API |
| GitHub `global-markets-freshness` | **NOT YET VERIFIED.** No run since the fix; last run 04:34 UTC (about every 7 h) | GitHub API |
| Vercel calendar sync (18:00) | **NOT YET VERIFIED**: due later today | — |
| Vercel notification worker safety net (20:00) | **NOT YET VERIFIED**: due later today | — |
| Errors since the fix | **0** `unauthorized` / `permission denied` in the Postgres logs | Postgres logs |

**Pre-fix baseline (VERIFIED, `cron_run_log`, last 50 runs per job):**
- All calendar, notification and markets jobs were succeeding: `notification-worker` 50/50, `notification-worker-safety-net` 50/50, `official-calendar-sync` 50/50, `global-markets-freshness` 50/50, `sbp-actual-value-sync` 50/50.
- The ingestion watchdogs report many "failure" runs, for example `worldbank-ingestion-watchdog` 25/50. These are stale-data alerts that existed before the fix and are unrelated to it.

**How to complete the check after 20:30 UTC** (read-only; `mon_edge.sql` and `mon_pg.sql` are saved with the evidence): every call to the 21 functions since 09:15:03 must be 200 or 204, and the Postgres query must return no rows. In `cron_run_log`, the 18:00 and 20:00 runs and the next GitHub runs should appear with `status = 'success'`.

## 2. Market-snapshot writer

### Current state (VERIFIED)

| Property | Value |
|---|---|
| Signature | `public.upsert_market_fallback_snapshot(text, jsonb, text)` |
| Owner | `postgres` |
| Security | **SECURITY DEFINER**, `search_path=public` |
| EXECUTE | PUBLIC **no**; `anon` **yes**; `authenticated` **yes**; `service_role` **yes** |
| Secret check / input validation | **none**: any key, any JSON |
| Application caller | `savePersistedSnapshot()` in `src/lib/marketFallbackSnapshot.ts` (anon key, no session). It is called from `resolveWithPersistedFallback()` (gold, silver, DXY, WTI, Brent, natural gas, US 10-year, Fed funds, PAK ETF) and from `fxRates.persistFxSnapshots()` (4 FX pairs). |
| Production behaviour (`main` 83b5d50) | Writes on **page renders, builds and ISR revalidation**: **4,431 writes in the last 7 days**, all from server code (Vercel on AWS), plus **24 from a Pakistani consumer network**, i.e. a local process running with the Production environment. No other callers. |
| Table content | **12 rows**, all legitimate symbols. Sources Yahoo Finance and FRED, sizes 247–295 bytes, all refreshed today. There is no `pak-etf` row. **No junk or forged keys.** |
| Does a legitimate caller need direct execution? | **Today yes** (the app writes as `anon`). After the branch change (`a1fa370`), only the CRON_SECRET-authenticated freshness job writes, and it can use a secret-checked function instead. |

### Replacement readiness

- **`supabase/proposed/0055a_market_snapshot_write_function.sql`** (secret-checked `write_market_fallback_snapshot`, `anon` only, NULL-safe `is not true`, 13-symbol allow-list, ≤16 KiB, `search_path=''`) and **`0055b_…`** (revoke the old writer) were verified locally: 39/39 checks in `verify-0055.mjs`. **Not tested on staging.**
- **They must be renumbered** `0056a`/`0056b`, because 0055 is now the applied helper fix.
- **The application code that calls the new function is not written.**

### Defects in the branch's write path (`a1fa370`, not released)

1. **Unawaited writes.** `resolveWithPersistedFallback()` and `persistFxSnapshots()` call `savePersistedSnapshot()` with `void`. Now that the cron is the only writer, Vercel can freeze the function once the response is sent, and writes still in flight can be lost.
2. **Stale overwrite.** For each symbol the audit first resolves the *served* (cached) value, then the *live* one, and both writes race. The older value can land last.
3. **Low cadence.** The "hourly" GitHub job actually runs about 3.5 times a day, so after `a1fa370` the fallbacks refresh about every 7 hours (12 h at worst). That is acceptable for a last-resort fallback but must be documented.

**Fix (code only):** inside `withSnapshotWrites()`, keep a per-symbol promise chain, so writes happen in call order and the last call wins, and await every pending write before resolving. Add tests for ordering and for completion before the job's response.

### Staged plan (each stage needs approval; no stage applied)

| Stage | Action | Where | Verify | Rollback |
|---|---|---|---|---|
| M1 | Fix defects 1–2; switch `savePersistedSnapshot()` to `write_market_fallback_snapshot(NOTIFICATION_WORKER_SECRET, …)`; renumber the proposals to 0056a/0056b | branch, local tests | unit tests; local PGlite harness | revert commit |
| M2 | Apply **0056a** (additive: new function, old one untouched) | staging, then Production | post-conditions; anon with secret writes, without secret refused; old writer still works | `0056a_rollback.sql` (drop the new function) |
| M3 | Release the code (needs merge and deploy approval). **Only after M2.** Otherwise writes fail, which is logged but non-fatal. | Production | gateway logs show `write_market_fallback_snapshot` 204 from the cron; `captured_at` advances | Vercel instant rollback; the old writer still works |
| M4 | Apply **0056b** (revoke the old writer from PUBLIC, `anon`, `authenticated`) | staging, then Production | 0 calls to the old path; reads intact; next cron writes | `0056b_rollback.sql` (re-grant) |
| M5 | Later: drop the old function | both | — | re-create from 0018 |

## 3. Worker and function permissions matrix (VERIFIED from the Production catalog and repository call sites)

**Every legitimate caller** (Vercel routes, crons, the Resend webhook and the local ingestion scripts) uses the **anon key with no session**. No code uses a service-role key. No signed-in (`authenticated`) code path calls any of these functions.

| Function | R/W | Secret check | anon | authenticated | service_role | PUBLIC | Legitimate callers (all use the anon key) | Required | Recommended least privilege |
|---|---|---|---|---|---|---|---|---|---|
| `check_subscribe_rate_limit(text,text)` | write | no | yes | yes | yes | no | api/subscribers/subscribe/route | anon (public by design, token/rate-limit protected) | anon only (revoke authenticated, service_role) |
| `claim_notification_job_work(text,uuid)` | write | yes | yes | yes | yes | no | notifications/notificationJobWorker | anon + internal secret | anon only (revoke authenticated, service_role) |
| `create_missing_scheduled_event(text,text,date,text,time,text,text,text,text,date,integer)` | write | yes | yes | yes | yes | no | economicCalendar/automation/detectCalendarGaps | anon + internal secret | anon only (revoke authenticated, service_role) |
| `create_notification_job_on_release()` | write | no | yes | yes | yes | yes | **none** | none (trigger function, cannot be called directly) | revoke PUBLIC/anon/authenticated (hygiene, no behaviour change) |
| `generate_token()` | read | no | yes | yes | yes | no | **none** (column default and inside `subscribe_email`, both run as owner) | none for clients | revoke anon/authenticated (**verify on staging first**) |
| `get_canonical_freshness_summary()` | read | no | yes | yes | yes | no | data/sbpCanonicalStore, scripts | anon (public read) | anon only (revoke authenticated, service_role) |
| `get_canonical_observation_history(text,integer)` | read | no | yes | yes | yes | no | data/sbpCanonicalStore, providers/ingestionOrchestrator, scripts | anon (public read) | anon only (revoke authenticated, service_role) |
| `get_canonical_observation_provenance(text,integer)` | read | no | yes | yes | yes | no | data/*CanonicalStore, freshness/canonicalProvenanceStore, scripts | anon (public read) | anon only (revoke authenticated, service_role) |
| `get_cpi_monthly_index_series()` | read | no | yes | yes | yes | no | data/cpiMonthlyIndex | anon (public read) | anon only (revoke authenticated, service_role) |
| `get_cron_run_history(text,integer)` | read | no | yes | yes | yes | no | cronLogging, systemHealth, scripts | anon (public read; operational metadata) | anon only (revoke authenticated, service_role) |
| `get_data_integrity_alerts(text,text,integer)` | read | yes | yes | yes | yes | no | economicCalendar/dataIntegrityAlerts | anon + internal secret | anon only (revoke authenticated, service_role) |
| `get_latest_cpi_category_breakdown()` | read | no | yes | yes | yes | no | data/cpiCategoryBreakdown | anon (public read) | anon only (revoke authenticated, service_role) |
| `get_latest_weekly_intelligence_snapshot()` | read | no | yes | yes | yes | no | data/weeklyIntelligence | anon (public read) | anon only (revoke authenticated, service_role) |
| `get_market_fallback_snapshot(text)` | read | no | yes | yes | yes | no | marketFallbackSnapshot | anon (public read) | anon only (revoke authenticated, service_role) |
| `get_pending_email_log_batch(text,uuid,integer)` | write | yes | yes | yes | yes | no | notifications/notificationJobWorker | anon + internal secret | anon only (revoke authenticated, service_role) |
| `get_pending_notification_jobs(text,integer)` | read | yes | yes | yes | yes | no | notifications/notificationJobWorker | anon + internal secret | anon only (revoke authenticated, service_role) |
| `get_publication_lead_stats(integer)` | read | no | yes | yes | yes | no | syncBenchmark | anon (public read; operational metadata) | anon only (revoke authenticated, service_role) |
| `get_recent_macro_intelligence_snapshots(integer)` | read | no | yes | yes | yes | no | data/macroIntelligenceSnapshots | anon (public read) | anon only (revoke authenticated, service_role) |
| `get_source_benchmark_stats(integer)` | read | no | yes | yes | yes | no | syncBenchmark | anon (public read; operational metadata) | anon only (revoke authenticated, service_role) |
| `get_source_health_summary(integer)` | read | no | yes | yes | yes | no | economicCalendar/sourceHealthTracker | anon (public read; operational metadata) | anon only (revoke authenticated, service_role) |
| `get_sync_trigger_history(integer)` | read | no | yes | yes | yes | no | syncTriggerLog | anon (public read; operational metadata) | anon only (revoke authenticated, service_role) |
| `ingest_raw_observation(text,text,text,date,numeric,text,text,jsonb,uuid)` | write | yes | yes | yes | yes | no | providers/ingestionOrchestrator, scripts/ingestSbp | anon + internal secret | anon only (revoke authenticated, service_role) |
| `log_cron_run(text,text,timestamptz,timestamptz,text,text)` | write | yes | yes | yes | yes | no | cronLogging | anon + internal secret | anon only (revoke authenticated, service_role) |
| `log_data_integrity_alert(text,uuid,text,date,text,text,text,text,text,text)` | write | yes | yes | yes | yes | no | economicCalendar/dataIntegrityAlerts | anon + internal secret | anon only (revoke authenticated, service_role) |
| `log_source_health(text,text,text,text,boolean,integer,text,text,boolean,text)` | write | yes | yes | yes | yes | no | economicCalendar/sourceHealthTracker, scripts/ingestSbp | anon + internal secret | anon only (revoke authenticated, service_role) |
| `log_sync_trigger(text,timestamptz,timestamptz,text,text,text,text,text,jsonb,integer,integer)` | write | yes | yes | yes | yes | no | syncTriggerLog | anon + internal secret | anon only (revoke authenticated, service_role) |
| `reconcile_official_calendar(text,text,jsonb)` | write | yes | yes | yes | yes | no | economicCalendar/automation/syncOfficialCalendars | anon + internal secret | anon only (revoke authenticated, service_role) |
| `record_email_batch_results(text,uuid,jsonb)` | write | yes | yes | yes | yes | no | notifications/notificationJobWorker | anon + internal secret | anon only (revoke authenticated, service_role) |
| **`reset_event_to_scheduled(text,text,date)`** | write | yes | yes | yes | yes | no | **test script only** (`scripts/verify_sync_hardening.mjs`); 0 Production calls in 90 days | none in Production | **revoke anon and authenticated (unused exposed function)** |
| `resolve_canonical_observation(…15 args…)` | write | yes | yes | yes | yes | no | providers/ingestionOrchestrator, scripts/ingestSbp | anon + internal secret | anon only (revoke authenticated, service_role) |
| `resolve_data_integrity_alert(text,uuid,text,text)` | write | yes | yes | yes | yes | no | economicCalendar/dataIntegrityAlerts | anon + internal secret | anon only (revoke authenticated, service_role) |
| `rls_auto_enable()` | — | no | yes | yes | yes | yes | Supabase-managed event-trigger function | none (cannot be called directly) | **leave as is** (platform-managed) |
| `store_cpi_category_breakdown(text,date,jsonb,text)` | write | yes | yes | yes | yes | no | data/cpiCategoryBreakdown | anon + internal secret | anon only (revoke authenticated, service_role) |
| `store_cpi_monthly_index(text,jsonb,text)` | write | yes | yes | yes | yes | no | data/cpiMonthlyIndex | anon + internal secret | anon only (revoke authenticated, service_role) |
| `store_macro_intelligence_snapshot(text,jsonb)` | write | yes | yes | yes | yes | no | data/macroIntelligenceSnapshots | anon + internal secret | anon only (revoke authenticated, service_role) |
| `store_weekly_intelligence_snapshot(text,jsonb,text,text)` | write | yes | yes | yes | yes | no | data/weeklyIntelligence | anon + internal secret | anon only (revoke authenticated, service_role) |
| `subscribe_email(text,text)` | write | no | yes | yes | yes | no | notifications/subscribers | anon (public by design, token/rate-limit protected) | anon only (revoke authenticated, service_role) |
| `sync_event_actual(text,text,date,text,text)` | write | yes | yes | yes | yes | no | 6 calendar sync modules; scripts/verify_sync_hardening | anon + internal secret | anon only (revoke authenticated, service_role) |
| `unsubscribe_subscriber(text)` | write | no | yes | yes | yes | no | notifications/subscribers | anon (public by design, token-protected) | anon only (revoke authenticated, service_role) |
| `update_email_delivery_status(text,text,text,text)` | write | yes | yes | yes | yes | no | api/webhooks/resend/route | anon + internal secret | anon only (revoke authenticated, service_role) |
| **`upsert_market_fallback_snapshot(text,jsonb,text)`** | write | **no** | yes | yes | yes | no | marketFallbackSnapshot | anon (today, unauthenticated) | **replace with secret-checked writer, then revoke all client roles (§2)** |
| `verify_subscriber(text)` | write | no | yes | yes | yes | no | notifications/subscribers | anon (public by design, token-protected) | anon only (revoke authenticated, service_role) |

Not client-executable (correct as is):
- `check_internal_secret(text,text)`: owner only.
- `generate_next_occurrence(uuid,uuid)`: owner only (R4b, 14 Nov).
- `set_user_*_updated_at()`: invoker trigger functions.

**Caveat (not an assumption-based revoke).** "No authenticated caller" is established from the repository's call sites and the client each file creates. Before revoking, staging must confirm that a signed-in browser session never calls these functions. The gateway logs can also check this: their client header identifies browser calls, and none of the 21,832 worker calls came from a browser.

**Stronger long-term option (larger change):** move the workers to a server-only **service-role key** and revoke `anon` from every secret-checked writer, so the public key can no longer reach them at all. This needs a new Vercel environment variable and changes to the local scripts. Out of scope for now.

## 4. Shared-secret rotation plan (nothing rotated)

**Where the secret lives:**
1. The `public.internal_secrets` row `notification_worker` (the only key).
2. Vercel environment variable `NOTIFICATION_WORKER_SECRET` (Production; whether Preview has its own staging value is for the owner to confirm in the dashboard; values were not read).
3. The owner's local `.env.local`, used by `scripts/ingest*.ts`.

**Not used by** GitHub Actions: they call Vercel routes with `CRON_SECRET`.

**Users:** every call site that passes `p_internal_secret` (about 30, covering the 21 functions). Five route families:
- the cron routes (calendar sync, notification worker, macro and weekly intelligence, watchdogs, freshness);
- the Resend webhook;
- the integrity alerts;
- cron logging;
- the local ingestion scripts.

**Overlap today: not supported.** `check_internal_secret` compares one stored value, so any change breaks callers holding the old value until they are updated.

| Option | Steps | Interruption |
|---|---|---|
| **A. Overlap (zero-downtime)**, recommended if rotating | 1) Migration: helper also accepts a second row `notification_worker_next` when `p_key = 'notification_worker'` (NULL-safe; staging first). 2) Insert the new value as `notification_worker_next`, generated locally (`openssl rand -hex 32`), never printed. 3) Update the Vercel env and redeploy; update `.env.local`. 4) Verify: the next natural runs succeed, with 0 `unauthorized`. 5) Promote: set `notification_worker` to the new value, delete `_next`. 6) Optional: revert the helper to single-slot. | none |
| B. Simple cutover | Update the database row and the Vercel env together in a quiet window, then redeploy | Calls in flight in the gap fail (they are logged and retried on the next run). Avoid 09:00–10:45, 18:00–20:45 UTC and the release windows in `sync-economic-calendar.yml`. |

**Retiring the old value:** after promotion the old value no longer exists anywhere in the database. Check the next 24 h of logs: 0 `unauthorized` from legitimate callers. Any `unauthorized` from an unexpected source then indicates someone holding the old value.

**Recommendation:** rotation is **optional**. S-1 never revealed the secret, and there is no evidence of a leak. Do it after §2/§3, using option A.

## 5. Historical exposure (29 Jun – 30 Aug: persistent state only; read-only, no personal data)

| Evidence | Finding | Classification |
|---|---|---|
| Notification jobs (B1) | 84 jobs since 29 Jun (42 before 30 Aug), **all `completed`**, 2–7 recipients each, 414 e-mails | consistent with normal operation |
| Late jobs (B1) | 16 jobs created 1–31 days after their event date. The three inside the logged period (1 Sep, 3 Sep, 20 Oct) were each preceded within seconds by `sync_event_actual` from the Vercel application, i.e. catch-up syncs. The pre-30-Aug ones cluster on 2–3 Jul and 17 Jul: the first backfills after launch. | suspicious **indicators**, explained as legitimate (INFERRED for pre-30-Aug) |
| Test event job (B1, C3) | `_verify-test-sync-event-a` (event date 1970-01-01, defined by migration 0027) produced a job on **1 Jul 17:15 UTC that e-mailed 4 real subscribers**, 3 minutes before migration 0027 was committed | **process failure** (testing against Production), not exploitation |
| E-mail log (B2, B3) | 394 event-alert rows, all `sent`/`delivered`, **all with a provider id**. **0 rows stuck in `sending`**, i.e. no claims that were never sent. | no trace of foreign claims |
| Subscribers (B5) | 8 in total: 7 verified, 1 unsubscribed (26 Jul). Status changes on 29 Jun, 4 Jul, 6 Jul, 26 Jul, 6 Sep, 28 Sep and 21 Nov. | **upper bound of exposure: 8 e-mail addresses and tokens** |
| Calendar (C3, C4) | 140 events changed in 180 days (99 released, 24 scheduled, 17 cancelled); **0 released with a future date**. Official dates came only from `sbp.org.pk` (29 Jun). | no sign of tampering |
| Worker logs (C1, C5) | 30 job names, all traceable to the repository. `network-diag-probe` (7 Aug) comes from `scripts/ingestSbp.ts`. `verify-migration-0025` (1 Jul 15:51) is a one-off verification run (INFERRED; not in the repository). Sync triggers: only `github-actions` and the Vercel cron, both `bearer-cron-secret`. **Limitation:** `cron_run_log` keeps only 50 runs per job, so June–August cron history is gone. | no unknown writers |
| Intelligence snapshots (C2) | Weekly: Mondays 06:xx, plus GitHub-delayed Mondays and one event-triggered run (29 Oct). Macro: always in the 10:00 hour. | on schedule |
| Data ledger (C6, C7) | Only known providers (SBP EasyData, FRED, PBS SDMX, SBP Forex archive, World Bank, Yahoo) and domains (`pbs.gov.pk`). 10 open integrity alerts, all value-mismatch monitoring. | no injected data found |

**Conclusion:** no evidence of exploitation. The attack chain needed to read subscriber data would have left jobs for unreleased events, extra e-mail claims or e-mails to subscribers; none appear beyond the explained 1 Jul test.

**Limitations:**
- A *read* of pending rows during a legitimate job leaves no separate trace.
- Logs before 30 Aug are gone.

So exposure of the 8 subscribers' addresses and tokens **cannot be ruled out absolutely** for 29 Jun – 30 Aug. **Whether that requires notification is the owner's decision** (legal advice where appropriate).

## 6. Migration history

| Fact | Status |
|---|---|
| Production `supabase_migrations.schema_migrations` | **does not exist** (never `db push`ed). Nothing replays automatically. |
| Staging history | records **0001–0053** only; 0054 and 0055 were applied by hand |
| 0055 v2 on both | applied; helper md5 `f76a9282…` on both |
| 0055 v2 re-application | safe: `CREATE OR REPLACE` plus self-verifying post-conditions; re-run verified locally (PGlite) |
| Test impact of adding it to `supabase/migrations/` | **verified by a temporary copy:** `internalSecretGuard` would **fail**, because v2's header *comment* quotes the unsafe `if not …` pattern. `migrationGrants` is unaffected (only its existing Windows line-ending failure). |

**Controlled plan** (needs commit approval; staging repair needs approval):
1. Add `supabase/migrations/0055_check_internal_secret_null_safe.sql`. Its SQL statements are byte-identical to v2. Its header records "APPLIED: staging 2026-11-28 07:22:41Z, Production 09:15:03Z" and the v2 SHA-256.
2. Make `internalSecretGuard.test.ts` ignore SQL comments, and point its helper check at the committed migration.
3. Rename the snapshot proposals to `0056a`/`0056b`.
4. Staging only: `supabase migration repair --status applied 0054 0055`. This writes only the history table, so a future `db push` will not re-run them (harmless either way).
5. Production: keep the rule **never `supabase db push`**. Baselining Production's history is a separate, deliberate decision.

## 7. Remaining risks

1. The anonymous market-snapshot writer can falsify the fallback prices shown to visitors.
2. Client roles hold unneeded EXECUTE on every function, and broad table privileges including TRUNCATE (blocked only by row-level security, or by not being exposed through the API).
3. An unused but anon-executable writer (`reset_event_to_scheduled`).
4. A single, never-rotated secret shared by all workers.
5. Production is used for testing and local development: real subscribers were e-mailed by a test, and local processes write to Production.
6. Operational metadata (cron history, sync and source-health statistics) is readable by anyone. Low sensitivity.
7. Possible exposure of 8 subscribers' data during 29 Jun – 30 Aug, which no remaining evidence can rule in or out.
8. The branch's market-snapshot write path has durability and ordering defects; these must be fixed before Stage 2 is released.

## 8. Priority-ordered remediation plan

| # | Action | Type | Approval needed |
|---|---|---|---|
| P0 | Complete worker monitoring after 20:30 UTC today (read-only) | check | none (read-only) |
| P1 | Market-snapshot writer: stages M1–M4 (§2) | code + 2 migrations + release | code commit; staging apply; Production apply (×2); merge and deploy |
| P1 | Revoke `anon`/`authenticated` from `reset_event_to_scheduled`; revoke `authenticated` (and `service_role`) from all other functions in §3; hygiene revoke on the trigger function | 1 migration (`0057`) | staging apply, then Production apply |
| P2 | Fix the `a1fa370` write durability and ordering (part of M1) | code | commit |
| P2 | Commit 0055 into history; adjust test; rename proposals; repair staging history | repo + staging metadata | commit; staging `migration repair` |
| P2 | Owner decision on subscriber notification and token rotation for the unlogged period | decision | owner (legal advice as appropriate) |
| P3 | Revoke the broad table grants (keep only what row-level security policies and the app need: `economic_*` SELECT for `anon`; user tables for `authenticated`) | migration (R1–R3 from 14 Nov) | staging, then Production |
| P3 | Secret rotation, option A (§4) | migration + env + redeploy | staging and Production; Vercel env change |
| P3 | Stop testing against Production: separate local and dev environment, and guard scripts from e-mailing real subscribers | process + code | owner |
| P3 | Consider a service-role key for workers and removing `anon` from secret-checked writers | design | owner |

## 9. Approval requirements (exact)

| Change | Staging | Production |
|---|---|---|
| 0056a (new secret-checked snapshot writer) | apply and verify (anon with/without secret, old writer intact, reads) | apply only after staging passes; read-only post-checks |
| Code release using the new writer | Preview against staging, if available | merge and deploy approval, only after 0056a is on Production |
| 0056b (revoke the old writer) | apply and verify | apply only after the released code is observed writing through the new function |
| 0057 (grant tightening) | apply; run the full 21-function test as on 28 Nov, plus a signed-in-session smoke test | apply in a quiet window; monitor the next natural runs |
| Migration-history commit and staging `migration repair` | repair the history only | none (no history table) |
| Secret rotation | option A on staging first | coordinated with a Vercel env change and redeploy |
| Table-grant revocation | apply and verify app reads and writes as guest and member | apply; monitor |

**Repository state:** branch `feat/seo-growth-engine` at `a1fa370`, `main` at `83b5d50`, 3 stashes intact. Nothing committed or pushed. The only new repository file is this report.
