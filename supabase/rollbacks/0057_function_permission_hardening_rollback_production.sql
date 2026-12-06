-- ROLLBACK of migration 0057 for PRODUCTION (jmephdhyglbsetdthgby) ONLY. Restores exactly the EXECUTE grants these 40 functions held before 0057,
-- as captured from the production catalog at 2026-11-28 11:4x UTC (read-only catalog). The previous grants differ between staging and Production, so each environment has its own file.
-- Re-opens the unneeded grants that 0057 removed (no secret-check bypass: S-1 stays fixed). Not a routine test against Production.
-- Generated from the catalog; 121 grants.
--
-- WARNING (read before running): this file re-grants subscribe_email, verify_subscriber and check_subscribe_rate_limit to anon. If migration 0060b
-- has been applied, running this file UNDOES 0060b and reopens the legacy newsletter verification-token weakness (subscribe_email returns the
-- verification token to any caller holding the public key). After 0060b, do not run this file as is: remove those three grants from it, or
-- re-apply 0060b immediately afterwards. It does not touch 0056b (the old market writer stays closed). Before 0060b it is safe to use.
begin;
set local lock_timeout = '5s';
grant execute on function public.create_missing_scheduled_event(text, text, date, text, time without time zone, text, text, text, text, date, integer) to anon, authenticated, service_role;
grant execute on function public.get_data_integrity_alerts(text, text, integer) to anon, authenticated, service_role;
grant execute on function public.ingest_raw_observation(text, text, text, date, numeric, text, text, jsonb, uuid) to anon, authenticated, service_role;
grant execute on function public.log_cron_run(text, text, timestamp with time zone, timestamp with time zone, text, text) to anon, authenticated, service_role;
grant execute on function public.log_data_integrity_alert(text, uuid, text, date, text, text, text, text, text, text) to anon, authenticated, service_role;
grant execute on function public.log_source_health(text, text, text, text, boolean, integer, text, text, boolean, text) to anon, authenticated, service_role;
grant execute on function public.log_sync_trigger(text, timestamp with time zone, timestamp with time zone, text, text, text, text, text, jsonb, integer, integer) to anon, authenticated, service_role;
grant execute on function public.reconcile_official_calendar(text, text, jsonb) to anon, authenticated, service_role;
grant execute on function public.resolve_canonical_observation(text, text, date, numeric, text, text, uuid, text, text, date, timestamp with time zone, timestamp with time zone, text, text, jsonb) to anon, authenticated, service_role;
grant execute on function public.resolve_data_integrity_alert(text, uuid, text, text) to anon, authenticated, service_role;
grant execute on function public.store_cpi_category_breakdown(text, date, jsonb, text) to anon, authenticated, service_role;
grant execute on function public.store_cpi_monthly_index(text, jsonb, text) to anon, authenticated, service_role;
grant execute on function public.store_macro_intelligence_snapshot(text, jsonb) to anon, authenticated, service_role;
grant execute on function public.store_weekly_intelligence_snapshot(text, jsonb, text, text) to anon, authenticated, service_role;
grant execute on function public.sync_event_actual(text, text, date, text, text) to anon, authenticated, service_role;
grant execute on function public.get_pending_notification_jobs(text, integer) to anon, authenticated, service_role;
grant execute on function public.claim_notification_job_work(text, uuid) to anon, authenticated, service_role;
grant execute on function public.get_pending_email_log_batch(text, uuid, integer) to anon, authenticated, service_role;
grant execute on function public.record_email_batch_results(text, uuid, jsonb) to anon, authenticated, service_role;
grant execute on function public.update_email_delivery_status(text, text, text, text) to anon, authenticated, service_role;
grant execute on function public.get_canonical_freshness_summary() to anon, authenticated, service_role;
grant execute on function public.get_canonical_observation_history(text, integer) to anon, authenticated, service_role;
grant execute on function public.get_canonical_observation_provenance(text, integer) to anon, authenticated, service_role;
grant execute on function public.get_cpi_monthly_index_series() to anon, authenticated, service_role;
grant execute on function public.get_cron_run_history(text, integer) to anon, authenticated, service_role;
grant execute on function public.get_latest_cpi_category_breakdown() to anon, authenticated, service_role;
grant execute on function public.get_latest_weekly_intelligence_snapshot() to anon, authenticated, service_role;
grant execute on function public.get_market_fallback_snapshot(text) to anon, authenticated, service_role;
grant execute on function public.get_publication_lead_stats(integer) to anon, authenticated, service_role;
grant execute on function public.get_recent_macro_intelligence_snapshots(integer) to anon, authenticated, service_role;
grant execute on function public.get_source_benchmark_stats(integer) to anon, authenticated, service_role;
grant execute on function public.get_source_health_summary(integer) to anon, authenticated, service_role;
grant execute on function public.get_sync_trigger_history(integer) to anon, authenticated, service_role;
grant execute on function public.subscribe_email(text, text) to anon, authenticated, service_role;
grant execute on function public.verify_subscriber(text) to anon, authenticated, service_role;
grant execute on function public.unsubscribe_subscriber(text) to anon, authenticated, service_role;
grant execute on function public.check_subscribe_rate_limit(text, text) to anon, authenticated, service_role;
grant execute on function public.reset_event_to_scheduled(text, text, date) to anon, authenticated, service_role;
grant execute on function public.create_notification_job_on_release() to public, anon, authenticated, service_role;
grant execute on function public.generate_token() to anon, authenticated, service_role;
commit;
