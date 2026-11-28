# S-1 Production remediation report: migration 0055 v2

28 Nov 2026 (UTC) · authorised by the owner for Production, **0055 v2 only**.

**Result: the NULL-secret bypass is CLOSED in Production** (applied 09:15:03 UTC).
- All post-checks passed.
- The 21 worker functions and every permission are unchanged.
- A natural, scheduled worker authenticated successfully after the fix.
- 90 days of retained logs were exported first. They show **no evidence** of unauthorised use of the affected functions in that period.

Labels used throughout:
- **VERIFIED (Production):** observed on Production.
- **STAGING:** from the staging run.
- **INFERRED:** reasoned, not observed.
- **NOT VERIFIED.**

## 1. Production identity (VERIFIED)

| Check | Evidence |
|---|---|
| Live site → database | The public JavaScript bundle of `www.pakeconintel.com` references only `jmephdhyglbsetdthgby.supabase.co` (fetched 28 Nov) |
| Management API | Ref `jmephdhyglbsetdthgby`, name "pak economic intelligence dashboard", ap-south-1, `ACTIVE_HEALTHY`, created 2026-06-25 |
| Not staging | Staging is `gtqxrqgwrmcvamhkbpvi` (`peic_staging`, PostgreSQL 17.11). Production reports PostgreSQL **17.6**. |
| Per-call guard | Every database call went through a wrapper. It hard-codes `--remote=jmephdhyglbsetdthgby`, rejects any other target flag, and refuses SQL containing the staging ref. Each call's CLI target line was checked to read `pak economic intelligence dashboard (jmephdhyglbsetdthgby)` before its output was accepted. |
| Role | `postgres` (`current_user`, recorded in the read-only checks), via Supabase CLI 3.1.0 `db query --remote` |

## 2. Evidence preservation (done before the migration)

All evidence is stored **outside the repository** in `C:\Users\farza\peic-incident-s1-evidence\`, because it contains client IP addresses.

| Item | Status |
|---|---|
| **API gateway logs** | **VERIFIED, exported.** Every call to the 21 affected functions over the **full retained window: 30 Aug 2026 07:54 → 28 Nov 2026 08:56 UTC**. Retention is a rolling 90 days; the oldest retained log is about 30 Aug. 90 daily files, 21,832 calls, 0 errors, SHA-256 per file in `production-logs/MANIFEST.json` (manifest `be546d1c…`). |
| **Postgres logs** | **VERIFIED, exported.** Every entry containing `unauthorized` over the same window (90 files). |
| Redaction (applied before writing) | Query strings removed. Any hex run of 32+ characters replaced (covers the 64-character worker secret and the 48-character unsubscribe tokens). API-key prefix, key hash and authorization fields never selected. Verified: 0 files contain a 32+ hex run; 0 contain key or authorization fields. |
| Truncation | Two days (5 Sep, 6 Nov) hit the 1,000-row query cap on ingestion bursts. Re-queried for the 7 sensitive functions: counts **identical** to the export (12 and 18), so no notification or subscriber calls are missing. |
| **Platform backup** | **NONE AVAILABLE.** `backups: []`, PITR off (apparently the Free plan). No backup ID exists. The migration changes **no data**, only one function body. The exact pre-migration definition was saved as the object-level recovery point (`pre-migration/check_internal_secret.pre-0055.definition.sql`, SHA-256 `52377b5b…`). |
| GitHub Actions history | **VERIFIED, saved** (`legit-activity/`): sync-economic-calendar (last 100 runs, from 4 Nov, all successful), global-markets-freshness (100, from 30 Oct), weekly-intelligence (all 19, from 20 Jul), sbp-connectivity-probe (1), cpi-pbs-runner-probe (0) |
| Vercel cron times | **Schedule saved** (`vercel.json`). Vercel's own execution logs were **not** exported (very short retention on this plan). The gateway logs show the resulting database calls instead. |
| **Unavailable evidence** | Everything before about 30 Aug 2026: roughly **29 Jun – 30 Aug**, the first ~2 months of the exposure window, which began when 0011 was applied. Request bodies are never logged, so the gateway logs cannot show whether a call carried a NULL, wrong or correct secret. |

A first export attempt failed on a script quoting error and wrote no data (its manifest is kept as `MANIFEST.failed-first-attempt.json`). The re-run is the one reported.

## 3. What the 90 days of logs show (VERIFIED facts; INFERRED conclusion)

- **All 21,832 calls** to the affected functions: user agent `node`, client `supabase-js/2.108.2`, method POST, i.e. **server-side code**. There were no browser, curl or GET calls.
- **Calls from Pakistani consumer networks** (LINKdotNET, Jazz/PMCL, Nexlinx, PTCL; 4,510 calls on 38 days): **only** `ingest_raw_observation`, `resolve_canonical_observation`, `log_source_health` and `log_cron_run`. This is the pattern of the owner's local ingestion scripts. **None** touched any notification or subscriber function.
- **Every call to the notification and subscriber functions** came from AWS networks (the Vercel application):
  - `get_pending_email_log_batch`: 42
  - `claim_notification_job_work`: 42
  - `record_email_batch_results`: 41
  - `get_pending_notification_jobs`: 690
  - `update_email_delivery_status`: 275
  - `sync_event_actual`: 42
  - `reset_event_to_scheduled`: **0**
- **All 42 subscriber-list reads match the legitimate worker:** each had a job claim within 2 minutes, a delivery-result record within 10 minutes, and an event release (`sync_event_actual`) within the preceding 24 hours. **There is no unexplained read.**
- **Wrong-secret attempts: none.** The single Postgres entry containing "unauthorized" (4 Sep 05:39 UTC) is the logged text of a migration being applied, not an authentication failure.
- **Non-success responses:** one `log_cron_run` 504 (gateway timeout, 14 Sep, from AWS).

**Conclusion (INFERRED):** within the retained 90 days, there is **no evidence** that anyone other than PEIC's own server code called the affected functions, including the subscriber-data path.

**Limitations:**
- An attacker using `supabase-js` from AWS would look similar. The pairing analysis argues strongly against it but cannot exclude it absolutely.
- The **first ~2 months of the exposure window are not covered by any retained log.**

## 4. Pre-migration state (VERIFIED, read-only)

Queries A1, A2 and A3 were run **verbatim** from `supabase/incident/s1_readonly_investigation.sql`, each in a read-only transaction. One supplementary read-only catalog query captured the definition, argument names and per-role privileges. Checked at 07:43:39 UTC.

| Item | Production value |
|---|---|
| Signature / args / returns / language | `check_internal_secret(text,text)` / `{p_key,p_secret}` / boolean / plpgsql. **Matches v2.** |
| Owner / SECURITY DEFINER / `search_path` | `postgres` / true / `{search_path=public}` |
| Permissions | `{postgres=X/postgres}`. `anon`, `authenticated`, `service_role` and PUBLIC cannot execute it. |
| **Defect** | `null_secret_bypass = true` |
| Fingerprint | `450108a11c1853fff42ff8897155457c` (the body contains CR line endings). With CRs removed: `4e25c24e…`, **identical to staging**. The normalised logic equals the repository's 0011 body. |
| Secret (A3) | `notification_worker`: 1 row, length **64**, last updated 2026-06-29 (never rotated). Value never shown. |
| Callers (A2) | **21** distinct functions; all 21 use `if not public.check_internal_secret`; all executable by `anon` and `authenticated`; all bodies fingerprinted |

## 5. Migration (VERIFIED)

| | |
|---|---|
| File | `supabase/proposed/0055_check_internal_secret_null_safe_v2.sql`, SHA-256 `3fbcfb5b…bcbd8`. Re-checked immediately before applying; contains no project ref. |
| Applied | **2026-11-28 09:15:03 UTC**, on its own, as `postgres`, target confirmed as Production |
| Result | **Committed** (exit 0). v2 aborts on any failed post-condition, so its NULL, wrong and unknown-key checks returned false, the helper stayed owner-only, and **the existing secret returned true**. |

## 6. Post-migration verification (VERIFIED, read-only)

| Field | Before | After |
|---|---|---|
| **`null_secret_bypass`** | true | **false** |
| **Body md5** | `450108a1…` (CRLF) | **`f76a92820d3a0faddb788aa5edcb675d`**, identical to staging after its migration |
| Deployed definition (SHA-256) | `52377b5b…` | **`76d352b5…`**, byte-identical to staging after its migration |
| Signature, args, returns, language | as in 4 | **unchanged** |
| Owner, SECURITY DEFINER, `search_path` | `postgres`, true, `public` | **unchanged** |
| Permissions | `{postgres=X/postgres}` | **unchanged** |
| Execute: `anon`, `authenticated`, `service_role`, PUBLIC | all false | **all false** |
| 21 callers (A2: body md5, `anon`/`authenticated` EXECUTE, guard text) | recorded | **21 of 21 identical**. The A2 output file is byte-identical (SHA-256 `d1b95da5…`). |

**Helper results** (called by the owner inside a read-only transaction; the secret was compared inside the database and never returned):

| Input | Result |
|---|---|
| NULL secret | **false** |
| NULL key | **false** |
| NULL key and NULL secret | **false** |
| Wrong secret | **false** |
| Empty secret | **false** |
| Unknown key | **false** |
| Correct secret | **true** |

**Not run on Production, as instructed:** no worker function was called with a missing or wrong secret. The rejection of bad secrets by all 21 callers was proved on **STAGING** (168 calls, 0 unexpected outcomes) against the same function bodies, which differ only in line endings.

## 7. Natural worker monitoring (VERIFIED)

Window: 09:15:03 → 11:33 UTC. Nothing was triggered.

| Observation | Result |
|---|---|
| **Vercel `macro-intelligence-snapshot` cron** (scheduled 10:00 UTC, ran 10:35:59 UTC) | `store_macro_intelligence_snapshot` → **200**, `log_cron_run` → **204**. **A legitimate worker authenticated with the correct secret under the fixed helper.** |
| Postgres `unauthorized` / `permission denied` since the fix | **0** |
| Public read traffic since the fix | 284 RPC reads, all **200** (canonical observations, market fallback, weekly and macro intelligence, CPI, cron history) |
| GitHub `sync-economic-calendar` and `global-markets-freshness` | **No run since the fix yet.** Last runs were 03:32 and 04:34 UTC; GitHub is delaying these schedules to about every 7 hours. **NOT VERIFIED post-fix.** Their database calls use the same code path that just succeeded. |
| Notification worker (Vercel 20:00 UTC) and calendar sync (Vercel 18:00 UTC) | **Not yet run. NOT VERIFIED.** |

**To finish the monitoring later** (read-only): re-run the saved query `mon_edge.sql` (all calls to the 21 functions since 09:15:03 UTC, by status) after 20:30 UTC. Every call should be 200 or 204, and `mon_pg.sql` should return no rows.

## 8. Deviations and unexpected behaviour

1. **No platform backup exists** for Production; an object-level recovery point was used instead (see 2). This was not a stop condition, and the migration touches no data.
2. **The first log-export attempt failed** on a script quoting error and wrote no data. The re-run completed fully.
3. **Production function bodies use CRLF line endings**, as predicted, so the raw pre-migration fingerprint differed from staging's. Logic was compared after normalisation and matched exactly. After the migration, Production's helper is LF and identical to staging's.
4. **Market snapshot writes:** about 56 render-time `upsert_market_fallback_snapshot` writes since the fix. This is **expected**: that is the separate, still-open write path, fixed in code on `feat/seo-growth-engine` but not released. It was not touched (outside this authorisation).
5. No other database object was changed. No secret, GitHub, GA4, Vercel or deployment change was made.

## 9. Remaining security concerns (not addressed by 0055; each needs its own decision)

1. **The first ~2 months of exposure (29 Jun – 30 Aug) have no retained logs.** Database-state checks (queries B and C in the investigation file) are the only remaining evidence for that period; they are not yet run.
2. **The market-snapshot writer** `upsert_market_fallback_snapshot` is still executable by `anon` with any key or JSON (proposals 0055a/0055b, not applied).
3. **Worker functions are still granted to `authenticated`**, which no code path needs. `reset_event_to_scheduled` has no caller at all (0 calls in 90 days).
4. **One shared secret** for every worker, never rotated since 29 Jun. There is no evidence it leaked (the bypass never revealed it), so rotation is optional.
5. **The broad legacy table grants** recorded on 14 Nov are still in place.
6. **Notification obligations:** based on the 90-day evidence there is no indication subscriber data was accessed, but the earlier period cannot be checked from logs. Whether to notify anyone is the owner's decision, with legal advice where appropriate.
7. **Commit the migration file.** 0055 v2 should be committed into `supabase/migrations/` as applied (not done; nothing committed, per instructions).

## 10. Git and scope confirmation

- **Git:** branch `feat/seo-growth-engine` at `a1fa370`, `main` at `83b5d50`, 3 stashes intact. Nothing committed, pushed, merged or deployed.
- **Production changes:** exactly one, the body of `public.check_internal_secret(text, text)`. No unsubscribe token rotated, no subscriber e-mail or token exported, no subscriber record touched.
