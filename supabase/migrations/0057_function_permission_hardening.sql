-- Migration 0057: function EXECUTE hardening (least privilege). docs/p3-function-permission-hardening-report.md.
--
-- Why: every legitimate caller of these functions (Vercel routes and crons, the Resend webhook, the local ingestion scripts) uses the ANON key with
-- no signed-in session; no code path calls any of them as `authenticated` or with a service-role key (repository call-site map + 90 days of gateway
-- logs: 21,832 worker calls, all server-side supabase-js). The `authenticated` and `service_role` EXECUTE grants are therefore unused attack surface.
--
-- What it does (REVOKE only; nothing is granted; no function body, table, policy or data is touched):
--   A. 15 secret-checked worker functions ........ anon only          (revoke authenticated, service_role)
--   B. 5 notification worker functions ........... anon + authenticated, as the reviewed repository invariant and 0054's post-condition D2 require
--                                                    (revoke service_role only). Removing `authenticated` there is a separate decision: it needs the
--                                                    analyzer rule (src/lib/testUtils/migrationGrantsAnalyzer.ts, rule 7) changed first.
--   C. 13 public read functions .................. anon only          (revoke authenticated, service_role)
--   D. 4 public subscription functions ........... anon only          (revoke authenticated, service_role); they are token / rate-limit protected
--   E. reset_event_to_scheduled .................. owner only         (no application caller; 0 Production calls in 90 days; only a test script)
--   F. create_notification_job_on_release() ...... owner only         (a trigger function: EXECUTE is checked when a trigger is CREATED, not when it fires)
--   G. generate_token() .......................... owner only         (used only as a column default and inside subscribe_email, both of which run as
--                                                    the owner; verified on staging before this was written)
-- Untouched: check_internal_secret and generate_next_occurrence (already owner-only), write_market_fallback_snapshot / upsert_market_fallback_snapshot
-- (migrations 0056a / 0056b), rls_auto_enable() (platform-managed), set_user_*_updated_at() (invoker trigger functions).
--
-- Idempotent: revoking a privilege that is not held is a no-op, so staging (which never had service_role / PUBLIC on these) and Production (which
-- did, from default privileges) both end in the same state. The post-condition block aborts and rolls back unless that exact state holds.
-- Rollback: environment-specific, because the previous grants differ between staging and Production:
--   supabase/rollbacks/0057_function_permission_hardening_rollback_staging.sql
--   supabase/rollbacks/0057_function_permission_hardening_rollback_production.sql
-- STATUS: applied to staging only (see the report). NOT applied to Production. Never `supabase db push` Production.

begin;
set local lock_timeout = '5s';

-- Pre-condition: every function named below exists with exactly this signature (a mismatch aborts instead of silently revoking nothing).
do $$
declare
  sig text;
  missing text[] := '{}';
begin
  foreach sig in array array[
    'public.create_missing_scheduled_event(text, text, date, text, time without time zone, text, text, text, text, date, integer)',
    'public.get_data_integrity_alerts(text, text, integer)',
    'public.ingest_raw_observation(text, text, text, date, numeric, text, text, jsonb, uuid)',
    'public.log_cron_run(text, text, timestamp with time zone, timestamp with time zone, text, text)',
    'public.log_data_integrity_alert(text, uuid, text, date, text, text, text, text, text, text)',
    'public.log_source_health(text, text, text, text, boolean, integer, text, text, boolean, text)',
    'public.log_sync_trigger(text, timestamp with time zone, timestamp with time zone, text, text, text, text, text, jsonb, integer, integer)',
    'public.reconcile_official_calendar(text, text, jsonb)',
    'public.resolve_canonical_observation(text, text, date, numeric, text, text, uuid, text, text, date, timestamp with time zone, timestamp with time zone, text, text, jsonb)',
    'public.resolve_data_integrity_alert(text, uuid, text, text)',
    'public.store_cpi_category_breakdown(text, date, jsonb, text)',
    'public.store_cpi_monthly_index(text, jsonb, text)',
    'public.store_macro_intelligence_snapshot(text, jsonb)',
    'public.store_weekly_intelligence_snapshot(text, jsonb, text, text)',
    'public.sync_event_actual(text, text, date, text, text)',
    'public.get_pending_notification_jobs(text, integer)',
    'public.claim_notification_job_work(text, uuid)',
    'public.get_pending_email_log_batch(text, uuid, integer)',
    'public.record_email_batch_results(text, uuid, jsonb)',
    'public.update_email_delivery_status(text, text, text, text)',
    'public.get_canonical_freshness_summary()',
    'public.get_canonical_observation_history(text, integer)',
    'public.get_canonical_observation_provenance(text, integer)',
    'public.get_cpi_monthly_index_series()',
    'public.get_cron_run_history(text, integer)',
    'public.get_latest_cpi_category_breakdown()',
    'public.get_latest_weekly_intelligence_snapshot()',
    'public.get_market_fallback_snapshot(text)',
    'public.get_publication_lead_stats(integer)',
    'public.get_recent_macro_intelligence_snapshots(integer)',
    'public.get_source_benchmark_stats(integer)',
    'public.get_source_health_summary(integer)',
    'public.get_sync_trigger_history(integer)',
    'public.subscribe_email(text, text)',
    'public.verify_subscriber(text)',
    'public.unsubscribe_subscriber(text)',
    'public.check_subscribe_rate_limit(text, text)',
    'public.reset_event_to_scheduled(text, text, date)',
    'public.create_notification_job_on_release()',
    'public.generate_token()'
  ] loop
    if to_regprocedure(sig) is null then missing := missing || sig; end if;
  end loop;
  if cardinality(missing) > 0 then
    raise exception 'migration 0057: function(s) not found with the expected signature: %', array_to_string(missing, '; ');
  end if;
end $$;

-- A. secret-checked worker functions: anon only.
revoke execute on function public.create_missing_scheduled_event(text, text, date, text, time without time zone, text, text, text, text, date, integer) from authenticated, service_role;
revoke execute on function public.get_data_integrity_alerts(text, text, integer) from authenticated, service_role;
revoke execute on function public.ingest_raw_observation(text, text, text, date, numeric, text, text, jsonb, uuid) from authenticated, service_role;
revoke execute on function public.log_cron_run(text, text, timestamp with time zone, timestamp with time zone, text, text) from authenticated, service_role;
revoke execute on function public.log_data_integrity_alert(text, uuid, text, date, text, text, text, text, text, text) from authenticated, service_role;
revoke execute on function public.log_source_health(text, text, text, text, boolean, integer, text, text, boolean, text) from authenticated, service_role;
revoke execute on function public.log_sync_trigger(text, timestamp with time zone, timestamp with time zone, text, text, text, text, text, jsonb, integer, integer) from authenticated, service_role;
revoke execute on function public.reconcile_official_calendar(text, text, jsonb) from authenticated, service_role;
revoke execute on function public.resolve_canonical_observation(text, text, date, numeric, text, text, uuid, text, text, date, timestamp with time zone, timestamp with time zone, text, text, jsonb) from authenticated, service_role;
revoke execute on function public.resolve_data_integrity_alert(text, uuid, text, text) from authenticated, service_role;
revoke execute on function public.store_cpi_category_breakdown(text, date, jsonb, text) from authenticated, service_role;
revoke execute on function public.store_cpi_monthly_index(text, jsonb, text) from authenticated, service_role;
revoke execute on function public.store_macro_intelligence_snapshot(text, jsonb) from authenticated, service_role;
revoke execute on function public.store_weekly_intelligence_snapshot(text, jsonb, text, text) from authenticated, service_role;
revoke execute on function public.sync_event_actual(text, text, date, text, text) from authenticated, service_role;

-- B. notification worker functions: keep anon + authenticated (repository invariant), remove service_role.
revoke execute on function public.get_pending_notification_jobs(text, integer) from service_role;
revoke execute on function public.claim_notification_job_work(text, uuid) from service_role;
revoke execute on function public.get_pending_email_log_batch(text, uuid, integer) from service_role;
revoke execute on function public.record_email_batch_results(text, uuid, jsonb) from service_role;
revoke execute on function public.update_email_delivery_status(text, text, text, text) from service_role;

-- C. public read functions: anon only.
revoke execute on function public.get_canonical_freshness_summary() from authenticated, service_role;
revoke execute on function public.get_canonical_observation_history(text, integer) from authenticated, service_role;
revoke execute on function public.get_canonical_observation_provenance(text, integer) from authenticated, service_role;
revoke execute on function public.get_cpi_monthly_index_series() from authenticated, service_role;
revoke execute on function public.get_cron_run_history(text, integer) from authenticated, service_role;
revoke execute on function public.get_latest_cpi_category_breakdown() from authenticated, service_role;
revoke execute on function public.get_latest_weekly_intelligence_snapshot() from authenticated, service_role;
revoke execute on function public.get_market_fallback_snapshot(text) from authenticated, service_role;
revoke execute on function public.get_publication_lead_stats(integer) from authenticated, service_role;
revoke execute on function public.get_recent_macro_intelligence_snapshots(integer) from authenticated, service_role;
revoke execute on function public.get_source_benchmark_stats(integer) from authenticated, service_role;
revoke execute on function public.get_source_health_summary(integer) from authenticated, service_role;
revoke execute on function public.get_sync_trigger_history(integer) from authenticated, service_role;

-- D. public subscription functions: anon only.
revoke execute on function public.subscribe_email(text, text) from authenticated, service_role;
revoke execute on function public.verify_subscriber(text) from authenticated, service_role;
revoke execute on function public.unsubscribe_subscriber(text) from authenticated, service_role;
revoke execute on function public.check_subscribe_rate_limit(text, text) from authenticated, service_role;

-- E-G. owner only.
revoke execute on function public.reset_event_to_scheduled(text, text, date) from public, anon, authenticated, service_role;
revoke execute on function public.create_notification_job_on_release() from public, anon, authenticated, service_role;
revoke execute on function public.generate_token() from public, anon, authenticated, service_role;

-- Post-condition: the exact intended state, for every function named above, or nothing is committed.
do $$
declare
  rec record;
  bad text[] := '{}';
  want_anon boolean;
  want_auth boolean;
begin
  for rec in
    select p.oid, p.proname, p.oid::regprocedure::text as sig,
           has_function_privilege('anon', p.oid, 'EXECUTE') as anon,
           has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth,
           has_function_privilege('service_role', p.oid, 'EXECUTE') as svc,
           exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee = 0 and a.privilege_type = 'EXECUTE') as pub
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname in (
       'create_missing_scheduled_event', 'get_data_integrity_alerts', 'ingest_raw_observation', 'log_cron_run', 'log_data_integrity_alert',
       'log_source_health', 'log_sync_trigger', 'reconcile_official_calendar', 'resolve_canonical_observation', 'resolve_data_integrity_alert',
       'store_cpi_category_breakdown', 'store_cpi_monthly_index', 'store_macro_intelligence_snapshot', 'store_weekly_intelligence_snapshot',
       'sync_event_actual', 'get_pending_notification_jobs', 'claim_notification_job_work', 'get_pending_email_log_batch',
       'record_email_batch_results', 'update_email_delivery_status', 'get_canonical_freshness_summary', 'get_canonical_observation_history',
       'get_canonical_observation_provenance', 'get_cpi_monthly_index_series', 'get_cron_run_history', 'get_latest_cpi_category_breakdown',
       'get_latest_weekly_intelligence_snapshot', 'get_market_fallback_snapshot', 'get_publication_lead_stats',
       'get_recent_macro_intelligence_snapshots', 'get_source_benchmark_stats', 'get_source_health_summary', 'get_sync_trigger_history',
       'subscribe_email', 'verify_subscriber', 'unsubscribe_subscriber', 'check_subscribe_rate_limit', 'reset_event_to_scheduled',
       'create_notification_job_on_release', 'generate_token')
  loop
    want_anon := rec.proname not in ('reset_event_to_scheduled', 'create_notification_job_on_release', 'generate_token');
    want_auth := rec.proname in ('get_pending_notification_jobs', 'claim_notification_job_work', 'get_pending_email_log_batch',
                                 'record_email_batch_results', 'update_email_delivery_status');
    if rec.anon is distinct from want_anon or rec.auth is distinct from want_auth or rec.svc or rec.pub then
      bad := bad || format('%s (anon=%s authenticated=%s service_role=%s public=%s)', rec.sig, rec.anon, rec.auth, rec.svc, rec.pub);
    end if;
  end loop;
  if cardinality(bad) > 0 then
    raise exception 'migration 0057: unexpected EXECUTE state: %', array_to_string(bad, '; ');
  end if;
  -- untouched invariants
  if has_function_privilege('anon', 'public.check_internal_secret(text, text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.check_internal_secret(text, text)', 'EXECUTE') then
    raise exception 'migration 0057: check_internal_secret must stay owner-only';
  end if;
end $$;

commit;
