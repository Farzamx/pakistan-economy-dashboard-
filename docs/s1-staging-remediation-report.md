# S-1 staging remediation report: migration 0055 v2

28 Nov 2026 (UTC) · authorised by the owner for **STAGING ONLY**.

**Result: VERIFIED on staging. Production untouched.** 0055 v2 was applied to staging, closing the NULL-secret bypass there. Legitimate workers still authenticate, and no unintended change was found.

Each result is labelled **Verified**, **Failed** or **Not tested**.

## 1. Staging identity (Verified)

| Check | Evidence |
|---|---|
| Project | Ref `gtqxrqgwrmcvamhkbpvi`, name **`peic_staging`**, region ap-south-1, `ACTIVE_HEALTHY`, created 2026-11-13 (Supabase Management API project list, filtered to this ref) |
| Not Production | Production's ref is `jmephdhyglbsetdthgby`, confirmed independently on 14 Nov from the live site's public bundle. Different ref, different name; staging runs PostgreSQL **17.11**, Production 17.6. |
| Target guard | Every database call went through a wrapper. It hard-codes `--remote=gtqxrqgwrmcvamhkbpvi`, rejects any other target flag, and refuses any SQL file containing the Production ref. The CLI echoed `peic_staging (gtqxrqgwrmcvamhkbpvi)` on every call. |
| CLI label | The CLI prints "· production" after the staging project's name. That is the **staging project's own default branch** in Supabase branching, not PEIC Production. |
| Connection | Supabase CLI 3.1.0 (pinned; the version used for the 14 Nov staging and Production work), `db query --remote` over the Management API, running as `postgres` |

## 2. Recovery point (deviation: no platform backup)

**Not available.** Supabase reports no backups and point-in-time recovery off for staging (`backups: null`, `pitr_enabled: false`); the project appears to be on the Free plan.

0055 changes **one function body and no data**. In place of a platform backup, an **object-level recovery point** was captured before applying: the exact deployed definition of `check_internal_secret`, shown below. It is byte-identical in content to the repository's 0011 body.

```sql
-- pre-0055 (fingerprint md5(pg_get_functiondef) = 4e25c24ec04201cea4baa5f4f275d6bf)
CREATE OR REPLACE FUNCTION public.check_internal_secret(p_key text, p_secret text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_value text;
begin
  select value into v_value from public.internal_secrets where key = p_key;
  return v_value is not null and v_value = p_secret;
end;
$function$
```

**Restoring it reopens the vulnerability. It was NOT used.**

## 3. Pre-migration verification (Phase 1, read-only transaction; Verified)

| Item | Staging value |
|---|---|
| Helper signature | `check_internal_secret(text,text)`, args `{p_key,p_secret}`, returns `boolean`, `plpgsql`. **Matches the migration.** |
| Owner / SECURITY DEFINER / `search_path` | `postgres` / true / `{search_path=public}` |
| Permissions | `{postgres=X/postgres}`: owner only. `anon`, `authenticated`, `service_role` and PUBLIC cannot execute it. |
| Defect present | `check_internal_secret('notification_worker', NULL) IS NULL` returned **true**, so staging was vulnerable |
| `notification_worker` secret | 1 row, non-empty, length 64. **The value was never selected out.** No other keys. |
| Callers | **21** distinct functions, one version each. All 21 use the vulnerable `if not` guard, all SECURITY DEFINER owned by `postgres`, all executable by `anon` and `authenticated`. Per-function fingerprints recorded. |

## 4. Migration application (Phase 2; Verified)

| | |
|---|---|
| File | `supabase/proposed/0055_check_internal_secret_null_safe_v2.sql`, SHA-256 `3fbcfb5b4cfeacfb2e6b8d254eaead3357cdc20e24e12a173e5395558b7bcbd8` (checked just before applying; LF line endings; mentions no project ref) |
| Applied | 2026-11-28 07:22:41 UTC, on its own, as `postgres` |
| Result | **Committed** (exit 0). v2's post-condition raises and aborts on any failure, so committing means all of its checks passed: NULL, wrong and unknown input return false; the helper is owner-only; **the existing secret returns true**. |

## 5. Post-migration fingerprint (Verified)

Taken in a read-only transaction at 07:25:34 UTC. **Exactly two values changed, both intended.**

| Field | Before | After |
|---|---|---|
| **body md5** | `4e25c24ec04201cea4baa5f4f275d6bf` | **`f76a92820d3a0faddb788aa5edcb675d`** |
| **null_secret_bypass** | true | **false** |
| Signature, args, return type, language | as in 3 | same |
| Owner, SECURITY DEFINER, `search_path` | `postgres`, true, `public` | same |
| Permissions | `{postgres=X/postgres}` | same |
| Execute: `anon`, `authenticated`, `service_role`, PUBLIC | all false | all false |
| Secret (non-empty, length) | true, 64 | same |
| The 21 callers (body md5, grants, owner, SECURITY DEFINER) | recorded | **21 of 21 identical** |

The deployed definition after the migration matches v2 exactly (SHA-256 of the definition text `76d352b5…`):

```sql
  if p_key is null or p_secret is null then
    return false;
  end if;
  select value into v_value from public.internal_secrets where key = p_key;
  return coalesce(v_value = p_secret, false);
```

## 6. Security verification (Phase 3; Verified)

**Method:**
- Every function was called the way the API calls it: `SET ROLE anon` and `SET ROLE authenticated`, inside one transaction **rolled back at the end**.
- Each call ran in a sub-transaction that was **always undone**, so even a call that got past the guard left no trace.
- The secret went into a transaction-local setting inside the database and was never returned. Error text was redacted before it was recorded.
- No e-mail can be sent: e-mail is sent only by the application, never by the database.

### Helper results (run as the owner)
| Input | Expected | Result |
|---|---|---|
| NULL secret | false | **false** |
| NULL key (with the real secret) / NULL key and NULL secret | false | **false / false** |
| Wrong secret (random) | false | **false** |
| Empty secret `''` | false | **false** |
| Unknown key (with the real secret's value) | false | **false** |
| Correct `notification_worker` secret | true | **true** |

### Helper access
| Role | Direct call |
|---|---|
| `anon` | **refused, 42501** |
| `authenticated` | **refused, 42501** |
| `service_role` | **refused, 42501** |

### All 21 worker functions (168 calls)
| Role | NULL secret | Empty secret | Wrong secret | Correct secret |
|---|---|---|---|---|
| `anon` | 21/21 **rejected** (`unauthorized`) | 21/21 **rejected** | 21/21 **rejected** | 21/21 **passed the guard** |
| `authenticated` | 21/21 **rejected** | 21/21 **rejected** | 21/21 **rejected** | 21/21 **passed the guard** |

**Unexpected outcomes: 0.**

Functions covered: `claim_notification_job_work`, `create_missing_scheduled_event`, `get_data_integrity_alerts`, `get_pending_email_log_batch`, `get_pending_notification_jobs`, `ingest_raw_observation`, `log_cron_run`, `log_data_integrity_alert`, `log_source_health`, `log_sync_trigger`, `reconcile_official_calendar`, `record_email_batch_results`, `reset_event_to_scheduled`, `resolve_canonical_observation`, `resolve_data_integrity_alert`, `store_cpi_category_breakdown`, `store_cpi_monthly_index`, `store_macro_intelligence_snapshot`, `store_weekly_intelligence_snapshot`, `sync_event_actual`, `update_email_delivery_status`.

With the correct secret, 13 functions ran to completion and were undone. The other 8 got past the guard and then stopped on a NOT NULL constraint, because the test passes NULL for every non-secret argument; that still proves authentication succeeded. The 8 were the log writers, the two observation-ledger functions, both intelligence-snapshot writers and `log_data_integrity_alert`.

### Legitimate worker, committed end to end
- **Write:** as `anon`, with the correct secret, `log_cron_run(…, 'S1-STAGING-VERIFY', …)` committed. It was read back through `get_cron_run_history`: 1 row.
- **Write (market snapshot):** `upsert_market_fallback_snapshot('s1-staging-verify', …)` committed and was read back through `get_market_fallback_snapshot`.
- **Guard:** a pre-check aborted if any record with these test labels already existed.
- **Clean-up:** deleted exactly 1 + 1 test records; a re-check confirmed 0 remain.

### Existing read paths used by public pages (as `anon`)
`get_market_fallback_snapshot`, `select economic_events`, `select economic_event_series`, `get_cron_run_history` and `get_recent_macro_intelligence_snapshots`: **all OK.**

### Note on the first Phase 3 attempt
The first attempt failed on a defect in my test script: `service_role` had not been granted access to the temporary results table. The error aborted the transaction, so nothing persisted (it was a fully rolled-back transaction regardless), and the error text contained no secret. After the grant was fixed, the re-run completed. That is the run reported above.

## 7. Regression verification (Phase 4)

| Area | Staging-level check | Repository unit tests (local, mocked; no database) |
|---|---|---|
| Internal-secret guards | All 21 functions, as above: **Verified** | `internalSecretGuard` 4/4 |
| Notification worker | `get_pending_notification_jobs`, `claim_notification_job_work`, `get_pending_email_log_batch`, `record_email_batch_results` and `update_email_delivery_status` reject bad secrets and accept the correct one: **Verified**. Full worker run against staging: **Not tested** (no staging deployment runs the worker; it was not triggered, so no e-mails could be sent). | none exist |
| Cron logging | Committed `log_cron_run` with read-back: **Verified** | covered indirectly (`ingestionWatchdog` 111/111) |
| Market snapshot reads and writes | Read: **Verified**. Write through the existing open writer, with clean-up: **Verified**. (That writer is unaffected by 0055 and still open; that is the separate snapshot remediation.) | `marketFallbackSnapshot` 12/12 alone |
| Calendar synchronisation | `sync_event_actual`, `create_missing_scheduled_event`, `reconcile_official_calendar` and `reset_event_to_scheduled` reject bad secrets and accept the correct one: **Verified**. A real sync run against staging: **Not tested**. | `economicCalendarData` 7/7, `syncFxReservesFromSbpExcel` 9/9 |
| Intelligence snapshots | Both writers pass the guard with the correct secret and reject bad ones; the macro read path works: **Verified** | `macroIntelligenceSnapshots` 10/10, macro cron route 7/7, watchdog cron route 15/15 |
| Access policies | Not affected by a database-function change | `accessPolicy` 77/77, `accessSurfaces` 23/23, `adminAccess` 34/34 alone, isolation 35/35 + 10/10 |

**Unit-test totals:** 455 of 459 in one batch, then the 3 timed-out files re-run alone: **50 of 50**.

**Remaining failures:**
- **3 timeouts (environmental, not a regression).** `adminAccess` "ADMIN_USER_ID is read in exactly one source file", `internalSecretGuard` "no application caller sends a literal null secret" and `marketFallbackSnapshot` "withSnapshotWrites is called only by the authenticated cron route" took 15–17 s under the parallel batch, against Vitest's 5 s limit. Alone they take **0.58 s, 0.28 s and 0.23 s and pass**. They are local static source scans, unrelated to the database change.
- **1 known Windows failure.** `migrationGrants` "guard mutant: the known-table existence check moved…" is the pre-existing line-ending issue (`docs/migration-grants-line-ending-failure.md`). It is unrelated to 0055.

## 8. Not tested

- An actual application worker run (notification worker, calendar sync, intelligence cron) **against staging**. The GitHub and Vercel schedules point at Production, and none were triggered.
- Behaviour through Supabase's REST API with real `anon` and `authenticated` tokens. This test used `SET ROLE` inside the database, which is the same permission check PostgREST relies on, but not the HTTP layer.
- A platform-level staging backup (none exists; see 2).

## 9. Production

**Production was not touched.**
- No SQL was run against Production.
- No Production migration, permission, data, setting, secret, GitHub Actions setting, GA4 setting or deployment was changed.
- The only Management API calls that could see beyond staging were the project list, used to confirm staging's identity. Production appeared in it as a second project the login can see; it was not queried.

**Every database call made, all to `gtqxrqgwrmcvamhkbpvi`:**

| Step | Result |
|---|---|
| Connectivity probe | read-only |
| Phase 1 pre-check | read-only |
| 0055 v2 | committed |
| Phase 3, first attempt | aborted; nothing persisted |
| Phase 3 re-run | rolled back |
| Legitimate write with read-back | committed test records |
| Clean-up | deleted those test records only |
| Clean-up check | read-only |
| Post-migration fingerprint | read-only |

**Git:** branch `feat/seo-growth-engine` at `a1fa370`, `main` at `83b5d50`, 3 stashes intact. Nothing committed or pushed.

## 10. Next step (requires separate Production authorisation)

Follow the Production runbook in `docs/security-incident-s1.md` section 8, using v2:
1. Preserve evidence first (section 2 of that document).
2. Read-only pre-checks (A1–A3).
3. Apply v2.
4. Read-only post-checks: the bypass returns false, the helper fingerprint changed, and the callers and permissions are unchanged.
5. Watch the next natural worker runs.

**Expected Production fingerprint difference.** Production's function bodies were recorded on 14 Nov as containing Windows (CRLF) line endings, so Production's pre-migration fingerprint may differ from staging's `4e25c24e…`. Compare logic, not the hash.
