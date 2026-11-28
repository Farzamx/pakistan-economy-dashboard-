-- S-1 incident: READ-ONLY investigation queries for the Production SQL editor. See docs/security-incident-s1.md.
--
-- SANITIZED COPY of s1_readonly_investigation.sql. Three free-text columns are NOT selected here: notification_jobs.error_message (B1),
-- cron_run_log.detail (second C1 query) and data_integrity_alerts.resolution_note (C6). Free text is written by the application (or, through the
-- S-1 defect, by anyone) and can contain error payloads, upstream responses or other sensitive information, so it is excluded to avoid accidental
-- exposure in exported results. Every other query, its order and its logic are unchanged from the original.
--
-- Rules these queries follow:
--   * SELECT only. No INSERT/UPDATE/DELETE/DDL, no function calls that write, no call to any of the 21 vulnerable worker functions.
--   * They NEVER output subscribers.email, subscribers.unsubscribe_token, subscribers.verification_token, internal_secrets.value, or any API key.
--     Subscriber-level data appears only as COUNTS. Event / job ids are system ids, not personal data.
--   * Run them one at a time (the SQL editor shows the last result), and export each result (CSV) with the time it was run, BEFORE any fix is applied.
-- Optional safety net: run each inside `begin transaction read only; <query>; commit;` (a read-only transaction rejects any write).

-- ═══ A. State of the defect (no secrets output) ═══════════════════════════════════════════════════════════════════════════════════════════════════

-- A1. The helper: owner, SECURITY DEFINER, and a fingerprint of its body (to prove later that the fix changed it, and nothing else did).
select p.oid::regprocedure as fn, pg_get_userbyid(p.proowner) as owner, p.prosecdef as security_definer,
       md5(pg_get_functiondef(p.oid)) as body_md5,
       public.check_internal_secret('notification_worker', null) is null as null_secret_bypass   -- true = vulnerable
  from pg_proc p where p.oid = 'public.check_internal_secret(text, text)'::regprocedure;

-- A2. Which deployed functions call the helper, whether they use the vulnerable `if not` guard, and who can execute them.
select p.oid::regprocedure as fn,
       pg_get_functiondef(p.oid) ~* 'if\s+not\s+public\.check_internal_secret' as vulnerable_guard,
       has_function_privilege('anon', p.oid, 'EXECUTE') as anon_exec,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_exec,
       md5(pg_get_functiondef(p.oid)) as body_md5
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.prokind = 'f' and p.proname <> 'check_internal_secret'
   and pg_get_functiondef(p.oid) ilike '%check_internal_secret(%'
 order by 1;

-- A3. The secret itself: that the key exists and is long (length only; the value is never shown).
select key, length(value) as secret_length, updated_at from public.internal_secrets order by key;

-- ═══ B. Notification pipeline (subscriber e-mail addresses and unsubscribe tokens) ═══════════════════════════════════════════════════════════════════
-- Attack chain that would expose them: sync_event_actual (mark an event 'released') -> trigger creates a notification_jobs row ->
-- claim_notification_job_work (queues an email_log row per VERIFIED subscriber) -> get_pending_email_log_batch (returns e-mail + unsubscribe token and
-- flips the rows to 'sending'). Reads leave no row of their own; the claims and status flips DO leave traces, below.

-- B1. Every notification job, with its event: is each one a genuine, official release? (compare with the official release calendar)
select j.id as job_id, e.slug, e.event_date, e.status as event_status, e.actual_value, e.updated_at as event_updated_at,
       j.status as job_status, j.created_at, j.started_at, j.last_attempted_at, j.completed_at,
       j.emails_total, j.emails_sent, j.emails_failed, j.retry_count
  from public.notification_jobs j left join public.economic_events e on e.id = j.economic_event_id
 order by j.created_at;

-- B2. Per job: e-mail rows by status, attempts, and how many were claimed but never handed to the e-mail provider.
select notification_job_id, email_type, status, count(*) as rows,
       sum(attempt_count) as attempts, count(*) filter (where resend_message_id is null) as no_provider_id,
       min(created_at) as first_created, max(created_at) as last_created,
       min(last_attempted_at) as first_attempt, max(last_attempted_at) as last_attempt
  from public.email_log group by 1, 2, 3 order by first_created;

-- B3. Rows currently claimed ('sending') with no recorded result: a crashed worker, or a claim by someone who was not the worker.
select notification_job_id, count(*) as rows, min(last_attempted_at) as oldest_claim, max(last_attempted_at) as newest_claim,
       count(*) filter (where resend_message_id is null) as never_sent
  from public.email_log where status = 'sending' group by 1 order by oldest_claim;

-- B4. Hourly timeline of e-mail-log activity, to line up against legitimate worker runs (C1, GitHub Actions and Vercel cron history).
select date_trunc('hour', last_attempted_at) as hour, status, count(*) as rows
  from public.email_log where email_type = 'event_alert' group by 1, 2 order by 1 desc limit 500;

-- B5. Subscribers: counts only, by status and by day of last change (an attacker could flip statuses through update_email_delivery_status).
select status, count(*) as subscribers, max(updated_at) as last_change from public.subscribers group by 1 order by 1;
select date_trunc('day', updated_at) as day, status, count(*) as subscribers
  from public.subscribers where updated_at > now() - interval '180 days' group by 1, 2 order by 1 desc, 2;

-- ═══ C. Writes through the other worker functions ═══════════════════════════════════════════════════════════════════════════════════════════════════

-- C1. Cron run log: unknown job names or runs at unexpected times. NOTE: log_cron_run keeps only 50 rows per job, so forged calls could also have
--     pushed real history out. Export this first.
select job_name, count(*) as runs, min(started_at) as first_run, max(started_at) as last_run,
       count(*) filter (where status <> 'success') as non_success
  from public.cron_run_log group by 1 order by 1;
select id, job_name, started_at, finished_at, status from public.cron_run_log order by started_at desc limit 500;

-- C2. Intelligence snapshots: expected weekly (Mon 06:00 UTC, plus event-triggered) and daily (10:00 UTC). Look for off-schedule rows.
select id, computed_at, ai_model_used, health_label from public.weekly_intelligence_snapshots order by computed_at desc limit 200;
select id, computed_at, snapshot_date from public.macro_intelligence_snapshots order by computed_at desc limit 200;

-- C3. Economic events changed recently: does every 'released' event and actual value match the official source and a sync run (C5)?
select slug, event_date, status, actual_value, previous_value, updated_at
  from public.economic_events where updated_at > now() - interval '180 days' order by updated_at desc limit 500;
-- Events marked released "in the future":
select slug, event_date, status, updated_at from public.economic_events where status = 'released' and event_date > current_date;

-- C4. Official dates consumed by the calendar reconciliation: unexpected source domains?
select substring(source_url from '^[a-z]+://[^/]+') as source_domain, count(*), min(created_at), max(created_at)
  from public.economic_event_official_dates group by 1 order by 2 desc;

-- C5. Sync trigger and source-health logs: unknown schedulers, trigger types, auth methods or sources.
select scheduler_name, trigger_type, auth_method, count(*), min(triggered_at), max(triggered_at) from public.sync_trigger_log group by 1, 2, 3 order by 4 desc;
select source_name, source_type, cron_job_name, count(*), min(attempted_at), max(attempted_at) from public.source_health_log group by 1, 2, 3 order by 4 desc;

-- C6. Data-integrity alerts: created or resolved outside the integrity job's runs?
select id, series_slug, event_date, mismatch_type, status, detected_at, resolved_at
  from public.data_integrity_alerts order by detected_at desc limit 300;

-- C7. Observation ledger and CPI tables: unexpected providers, source domains, or write times.
select provider, ingestion_run_id is null as no_run_id, count(*), min(ingested_at), max(ingested_at) from public.raw_observations group by 1, 2 order by 3 desc;
select source_provider, count(*), count(*) filter (where superseded_at is not null) as superseded, min(created_at), max(created_at)
  from public.canonical_observations group by 1 order by 2 desc;
select substring(source_pdf_url from '^[a-z]+://[^/]+') as domain, count(*), min(computed_at), max(computed_at) from public.cpi_category_breakdown group by 1;
select substring(source_url from '^[a-z]+://[^/]+') as domain, count(*), min(computed_at), max(computed_at) from public.cpi_monthly_index group by 1;
