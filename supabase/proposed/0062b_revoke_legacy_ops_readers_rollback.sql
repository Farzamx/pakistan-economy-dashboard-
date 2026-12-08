-- Rollback of 0062b: lets the previous application read these panels again. THIS REOPENS THE WEAKNESS; use only with the previous application
-- deployed, and only for as long as needed. Grants anon alone: after 0057 it is the only role the application uses for these functions.
-- Authorization: owner approval, per database.
begin;
set local lock_timeout = '5s';
grant execute on function public.get_sync_trigger_history(integer) to anon;
grant execute on function public.get_source_health_summary(integer) to anon;
grant execute on function public.get_source_benchmark_stats(integer) to anon;
grant execute on function public.get_publication_lead_stats(integer) to anon;
grant execute on function public.get_recent_macro_intelligence_snapshots(integer) to anon;
grant execute on function public.get_latest_weekly_intelligence_snapshot() to anon;
commit;
