# Security incident S-1: NULL secret bypasses the database worker-function guard

**Status: CONFIRMED in Production (27 Nov 2026). OPEN: not yet remediated.**

Prepared from the repository and a local, throwaway PostgreSQL. No Production system was accessed by the preparer. No Production data, permission, migration, log setting or deployment was changed. No e-mail address, token or secret was retrieved or printed.

## 1. What is confirmed, what is suspected, what is unknown

| | Statement | Basis |
|---|---|---|
| **CONFIRMED** | Production's `check_internal_secret('notification_worker', NULL)` returns NULL. | The owner's read-only query, 27 Nov 2026 (`null_secret_bypass = true`) |
| **CONFIRMED (repository)** | 21 distinct functions (some with several overloads) guard with `if not public.check_internal_secret(…)`. A NULL result does not trigger the `raise`, so they execute. All 21 are `GRANT`ed to `anon` and `authenticated`. | Migrations 0011–0053, read in full |
| **CONFIRMED (local reproduction)** | With the repository's own 0011 helper and 0020 `log_cron_run`, acting as `anon` with a NULL secret, a forged row was written. A wrong secret was refused. | `supabase/proposed/verify-0055.mjs` (PGlite, PostgreSQL 18) |
| **CONFIRMED (repository)** | No legitimate caller sends a NULL secret. Callers either refuse to run without `NOTIFICATION_WORKER_SECRET` or send `""`, which is refused today. No SQL definition defaults the parameter. The fix therefore cannot break a legitimate worker. | Code reading of every `p_internal_secret` call site in `src/` and `scripts/`; guarded by `src/lib/internalSecretGuard.test.ts` |
| **NOT YET CONFIRMED** | That Production's 21 function bodies use the same guard and grants as the repository. Production has no migration history; project notes say its schema matches staging. | Query A2 in `supabase/incident/s1_readonly_investigation.sql` answers this read-only |
| **SUSPECTED EXPOSURE (capability, not evidence)** | Anyone with the public anon key, which ships in every browser bundle, could do the following through Supabase's REST API with `{"p_internal_secret": null}`. **There is no evidence yet that anyone did.** | See the attack chain in 3 |
| **UNKNOWN** | Whether the defect was found or used by anyone, and when. | Requires the log and database review in 4–5 |

**Possible exposure window:** from when 0011 reached Production until the fix. 0011 was first committed on **29 Jun 2026**; when it was applied to Production is unknown. That is about five months, far longer than Supabase's log retention, so **most of the window can only be judged from database state, not request logs.**

## 2. Do these first: preserve evidence (before any fix, and today)

Retention is short, so the order matters. Store everything you export encrypted, with access limited to the people handling the incident. Record who exported what and when, and keep a SHA-256 of each file.

1. **Supabase API gateway logs** (Dashboard → Logs → Logs Explorer, source `edge_logs`).
   - Export every request to the 21 function paths (`/rest/v1/rpc/<name>`) for the **whole retention window**. Run one query per day so you don't hit the row limit, and download each result as CSV.
   - The queries are in 6. **Do not export** the `authorization`, `apikey` or `cookie` headers.
   - **Retention depends on your plan** (check Dashboard → Settings → Billing). It is roughly a day on Free and about a week on Pro, so do this first.
2. **Supabase Postgres logs** (source `postgres_logs`). Export every `ERROR` whose message contains `unauthorized`. **Wrong-secret** attempts raise this error, so a burst of them suggests someone probing before discovering the NULL bypass, which itself raises nothing.
3. **A database backup.** Dashboard → Database → Backups: note or download the newest daily backup, or record the point-in-time-recovery position if PITR is on. It is the only copy of pre-fix state. It contains personal data, so handle it accordingly.
4. **Database state.** Run every query in `supabase/incident/s1_readonly_investigation.sql`.
   - The queries are read-only and output counts and system ids only: never e-mail addresses, tokens or secret values.
   - They were checked to run inside a read-only transaction against tables built from the migrations' columns.
   - Export each result as CSV with its run time. **Start with C1 (`cron_run_log`):** `log_cron_run` keeps only 50 rows per job, so forged calls can push out real history.
5. **Legitimate-activity baselines** (to tell real worker calls from others):
   - **GitHub Actions run history** for `sync-economic-calendar.yml` (every 15 min, plus 5-minute release windows), `weekly-intelligence.yml` (Mon 12:00 UTC) and `global-markets-freshness.yml`. Run logs are kept for 90 days by default.
   - **The Vercel cron list** in `vercel.json`: `process-notification-jobs` 20:00 UTC, `weekly-intelligence` Mon 06:00, `macro-intelligence-snapshot` 10:00, `sbp-ingestion-watchdog` 09:00, `sync-economic-calendar` 18:00.
   - **Vercel runtime logs**, whose retention is short.
   - **Resend's sending history:** counts and times only.
6. **Supabase usage** (Dashboard → Reports → API): look for request spikes on `/rest/v1/rpc/*`.

## 3. Affected functions and what an attacker could do with each

Legitimate callers all run **server-side** (Vercel functions, GitHub Actions, local ingestion scripts) using `supabase-js`. No browser ever calls these functions. A call to them with a browser user agent, an `Origin` or `Referer` header, or from a non-cloud IP address is therefore suspicious.

| Function | Impact under the bypass | Trace an attacker would leave in the database | Legitimate caller |
|---|---|---|---|
| `get_pending_email_log_batch` | **Returns subscriber e-mail addresses and unsubscribe tokens** for the job's pending rows | Rows flipped to `status = 'sending'` with `last_attempted_at` (queries B2–B4). A later legitimate reclaim overwrites this after 6 minutes. | `notificationJobWorker.ts` |
| `claim_notification_job_work` | Queues an `email_log` row for **every verified subscriber** on a job, setting up a full-list read; changes job state | `notification_jobs` started or retried at odd times (B1); `email_log` rows created outside worker runs (B4) | same |
| `get_pending_notification_jobs` | Lists pending job ids (needed for the two above) | None (read-only) | same |
| `sync_event_actual` | Sets an event's actual value and status. Marking it `released` **fires the trigger that creates a notification job**, which completes the chain to the full subscriber list. Can publish false figures. | `economic_events.updated_at` / `actual_value` not matching an official release or a sync run (B1, C3) | calendar sync jobs |
| `reset_event_to_scheduled` | Resets an event (repeatable tampering) | `economic_events` changes (C3) | **none in the app** |
| `record_email_batch_results`, `update_email_delivery_status` | Mark e-mails sent, failed or bounced; change subscriber status (can silence subscribers) | Subscriber status changes by day (B5); `email_log` statuses (B2) | worker; Resend webhook |
| `create_missing_scheduled_event`, `reconcile_official_calendar` | Insert or alter calendar events and official dates | C3, C4 | calendar sync |
| `store_weekly_intelligence_snapshot`, `store_macro_intelligence_snapshot` | Publish fabricated "intelligence" content | Off-schedule `computed_at` (C2) | weekly and daily crons |
| `ingest_raw_observation`, `resolve_canonical_observation`, `store_cpi_category_breakdown`, `store_cpi_monthly_index` | Inject or supersede economic data shown on the site | Unexpected providers, domains or times (C7) | ingestion scripts and crons |
| `log_data_integrity_alert`, `resolve_data_integrity_alert`, `get_data_integrity_alerts` | Create, close or read integrity alerts (not personal data) | C6 | integrity job |
| `log_cron_run`, `log_source_health`, `log_sync_trigger` | Forge or flush operational logs (`cron_run_log` keeps only 50 rows per job) | Unknown job or scheduler names (C1, C5) | all crons |

**Full attack chain to the subscriber list, using only the anon key:**
1. Read a public `economic_events` id.
2. Call `sync_event_actual` (NULL secret) to mark it released. The trigger creates the notification job.
3. `get_pending_notification_jobs`, then `claim_notification_job_work` queues every verified subscriber.
4. Repeated `get_pending_email_log_batch` calls return all e-mail addresses and unsubscribe tokens.

A side effect is that real subscribers would then receive an alert e-mail for that event once the 6-minute lease expired. **Unexpected alert e-mails, or alerts for events that were not really released, are therefore themselves a signal (B1).**

## 4. How to read the results

| Signal | Points to |
|---|---|
| `edge_logs` calls to `get_pending_email_log_batch` or `claim_notification_job_work` from anywhere other than the worker's runs (`process-notification-jobs` at 20:00 UTC and the calendar-sync runs that process jobs) | **Possible subscriber-data access.** Escalate. |
| A notification job (B1) for an event with no genuine official release, or created outside a sync run | Possible use of the chain |
| `sending` rows with no provider id (B3) not explained by a logged worker crash | A claim that was not the worker's |
| `postgres_logs` bursts of `unauthorized` | Probing |
| Unknown `job_name`, `scheduler_name` or `auth_method` values; off-schedule snapshots; unexpected data sources | Forged writes |
| None of the above within the retained windows | **No evidence of abuse in the retained period.** This does not rule out abuse earlier in the five-month window. Say so explicitly in any conclusion. |

## 5. Independent review of migration 0055

File: `supabase/proposed/0055_check_internal_secret_null_safe.sql`.

**Reviewer caveat:** prepared and reviewed by the same assistant. A second person should review it before Production.

| Check | Result |
|---|---|
| Fixes the defect | Returns `false` when the key or secret is NULL, and `coalesce(v_value = p_secret, false)` otherwise. All 21 callers' `if not …` guards then fire. **Verified locally.** |
| Preserves legitimate workers | Same signature, return type, `SECURITY DEFINER` and `search_path`. A correct secret still returns true (verified locally). No legitimate caller sends NULL (code reading plus test). |
| Permissions | `CREATE OR REPLACE` keeps the existing ACL. The post-condition proves `anon`, `authenticated` and `service_role` still cannot execute the helper (0054 A). Nothing else is granted or revoked. |
| Ownership | `CREATE OR REPLACE` fails unless run by the function's owner, which fails safe. Query A1 shows the owner; run as that role (normally `postgres` in the SQL editor). |
| Scope | One function body. No table, data, policy, other function or default privilege is touched. |
| Atomicity | Single transaction with `lock_timeout 5s`. The post-condition aborts and rolls everything back if the NULL, wrong-secret or unknown-key cases don't all return false, or if the helper became executable by a client role. |
| Re-runnable | Yes (verified locally). |
| Rollback | Restores the 0011 body; text in the file header. **Rolling back reintroduces the vulnerability.** Only use it if the fix itself breaks something; a missing environment secret is the far likelier cause of a worker failure. |
| Not addressed (follow-ups, separate approval) | `authenticated` has no need to execute the worker functions; `reset_event_to_scheduled` has no caller; the secret comparison is not constant-time; there is no rate limiting on wrong-secret attempts; and all workers share one secret. |

Local proof: `supabase/proposed/verify-0055.mjs`, **39 of 39 pass**. It covers the vulnerability reproduction, the fix, a correct-secret call, owner-only access and re-running. It also covers the separate market-snapshot proposals 0055a/0055b, which are **not part of the incident fix** and can wait.

## 6. Logs Explorer queries (read-only; export results, never the auth headers)

Field names follow Supabase's Logs Explorer schema for `edge_logs` and `postgres_logs`. If your project's schema differs, adjust them in the explorer's schema panel.

```sql
-- L1. Every call to the affected functions (one day at a time; set the time range in the explorer).
select cast(timestamp as datetime) as ts, request.method, request.path, response.status_code,
       h.cf_connecting_ip as ip, h.user_agent, h.x_client_info, h.origin, h.referer
from edge_logs
  cross join unnest(metadata) as m
  cross join unnest(m.request) as request
  cross join unnest(m.response) as response
  cross join unnest(request.headers) as h
where regexp_contains(request.path, r'^/rest/v1/rpc/(get_pending_email_log_batch|claim_notification_job_work|get_pending_notification_jobs|record_email_batch_results|update_email_delivery_status|sync_event_actual|reset_event_to_scheduled|create_missing_scheduled_event|reconcile_official_calendar|store_weekly_intelligence_snapshot|store_macro_intelligence_snapshot|ingest_raw_observation|resolve_canonical_observation|store_cpi_category_breakdown|store_cpi_monthly_index|log_data_integrity_alert|resolve_data_integrity_alert|get_data_integrity_alerts|log_cron_run|log_source_health|log_sync_trigger)$')
order by ts;

-- L2. The same, summarised: who calls what, from where, with which client.
select request.path, response.status_code, h.cf_connecting_ip as ip, h.user_agent, h.x_client_info,
       count(*) as calls, min(cast(timestamp as datetime)) as first_seen, max(cast(timestamp as datetime)) as last_seen
from edge_logs cross join unnest(metadata) as m cross join unnest(m.request) as request
  cross join unnest(m.response) as response cross join unnest(request.headers) as h
where request.path like '/rest/v1/rpc/%'
group by 1, 2, 3, 4, 5 order by calls desc;

-- L3. Wrong-secret attempts (probing) in the Postgres log.
select cast(t.timestamp as datetime) as ts, p.error_severity, t.event_message
from postgres_logs as t cross join unnest(t.metadata) as m cross join unnest(m.parsed) as p
where t.event_message like '%unauthorized%'
order by ts;
```

## 7. Staging verification plan (execute ONLY after explicit approval)

Run on the staging project, in its SQL editor, never with `supabase db push`.

1. **Pre-check:** run queries A1, A2 and A3 on staging and record the `body_md5` values.
2. **Apply** `0055_check_internal_secret_null_safe.sql` and confirm it commits. Its post-condition must pass.
3. **The defect is closed:** `select public.check_internal_secret('notification_worker', null);` must return **false**.
4. **A NULL secret is refused through a real function, as `anon`.** On staging only, a refused call writes nothing:
   ```sql
   set role anon;
   select public.log_cron_run(null, 'S1-STAGING-VERIFY', now(), now(), 'success', 'should be refused');  -- expect ERROR: unauthorized
   reset role;
   ```
5. **The correct secret still works, without ever typing or printing it:**
   ```sql
   select set_config('s1.secret', (select value from public.internal_secrets where key = 'notification_worker'), false);
   set role anon;
   select public.log_cron_run(current_setting('s1.secret'), 'S1-STAGING-VERIFY', now(), now(), 'success', 'correct secret');
   reset role;
   select set_config('s1.secret', '', false);
   delete from public.cron_run_log where job_name = 'S1-STAGING-VERIFY';   -- staging clean-up only
   ```
6. **End to end:** trigger one legitimate job against staging (a Preview or local run configured for staging, if one exists) and confirm it succeeds and logs. Check the staging Postgres log for unexpected `unauthorized` errors.
7. **Confirm scope:** re-run A2. Only the helper's `body_md5` changed (A1); the 21 callers' bodies and all grants are identical.

## 8. Production remediation runbook (execute ONLY after explicit approval)

**Before:**
1. Complete section 2 (evidence preservation).
2. Staging (section 7) has passed.
3. A second person has reviewed 0055.
4. Choose a time away from the release windows (avoid 18:00–20:30 UTC and the 5-minute release windows in `sync-economic-calendar.yml`).

**Apply:**
1. **Pre-checks (read-only):** run A1. The owner should be the role you are connected as, and `null_secret_bypass` should be true. Run A2 (save it) and A3 (the `notification_worker` key exists and is long).
2. **Apply** `0055_check_internal_secret_null_safe.sql` in the Production SQL editor. It is a single transaction, and the post-condition must pass.
3. **Verify (read-only):**
   - A1 must now show `null_secret_bypass = false` and a **new** `body_md5`.
   - A2 must be identical to the saved copy: same functions, same body hashes, same grants.
   - Do **not** call the worker functions on Production to "test" them.
4. **Verify the legitimate workers keep working over the next 24 hours:**
   - new `cron_run_log` rows from the real jobs;
   - the next `sync-economic-calendar` and `global-markets-freshness` GitHub runs succeed;
   - no new `unauthorized` errors in `postgres_logs` from the legitimate callers;
   - the next notification job (if any) completes.

**Rollback:** only if a legitimate worker fails **because of** the fix, which is not expected; check the `NOTIFICATION_WORKER_SECRET` configuration first. Re-create the 0011 body (in the migration header). This **reopens** the vulnerability, so treat any rollback as an emergency decision.

**Record:** add the file to `supabase/migrations/` as applied, and note the date, the applier and both `body_md5` values in this document.

## 9. After the fix

1. **Exposure decision.** Based on 2 and 4, decide whether subscriber e-mail addresses or unsubscribe tokens were, or may have been, accessed.
   - If so, or if it cannot be ruled out for the period without logs, assess your obligations to notify subscribers and any authority under the laws that apply to you. Take legal advice where appropriate.
   - Consider **rotating all unsubscribe tokens.** This invalidates unsubscribe links in already-sent e-mails, so the manage and unsubscribe pages must handle that gracefully.
2. **Data integrity.** If C-queries show forged writes, restore the affected rows from the backup or the official sources, and correct any published figures.
3. **Hardening (separate migrations, each needing approval):**
   - revoke `authenticated` from the worker functions;
   - revoke or drop `reset_event_to_scheduled`;
   - switch guards to `is not true` (already enforced for new migrations by `src/lib/internalSecretGuard.test.ts`);
   - consider per-worker secrets and rate limiting.
4. **Rotate `NOTIFICATION_WORKER_SECRET` only if there is evidence it leaked.** The NULL bypass does not reveal the secret.

## 10. Files

| File | Purpose | State |
|---|---|---|
| `supabase/incident/s1_readonly_investigation.sql` | Read-only investigation queries (A1–C7) | Untracked; not run by the preparer |
| `supabase/proposed/0055_check_internal_secret_null_safe.sql` | The fix | **NOT APPLIED** anywhere |
| `supabase/proposed/verify-0055.mjs` | Local executed proof (39 of 39) | Local only |
| `src/lib/internalSecretGuard.test.ts` | Static guards: fix shape, no unsafe guard after 0054, no null-secret callers | Passes (4 of 4) |
