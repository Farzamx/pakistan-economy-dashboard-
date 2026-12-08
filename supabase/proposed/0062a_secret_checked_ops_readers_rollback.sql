-- Rollback of 0062a. Roll the application back FIRST: after this, an application that calls read_* shows the operations and intelligence panels as
-- unavailable. Refuses to run while 0062b or 0062c is in force (that would leave no working read path): roll those back first. No data is touched.
-- Authorization: owner approval, per database.
begin;
set local lock_timeout = '5s';

do $$
begin
  if not has_function_privilege('anon', 'public.get_sync_trigger_history(integer)', 'EXECUTE') then
    raise exception '0062a rollback: 0062b is still applied: run its rollback first';
  end if;
  if not has_function_privilege('anon', 'public.get_cron_run_history(text, integer)', 'EXECUTE') then
    raise exception '0062a rollback: 0062c is still applied: run its rollback first';
  end if;
end $$;

drop function if exists public.read_cron_run_history(text, text, integer);
drop function if exists public.read_sync_trigger_history(text, integer);
drop function if exists public.read_source_health_summary(text, integer);
drop function if exists public.read_source_benchmark_stats(text, integer);
drop function if exists public.read_publication_lead_stats(text, integer);
drop function if exists public.read_recent_macro_intelligence_snapshots(text, integer);
drop function if exists public.read_latest_weekly_intelligence_snapshot(text);

commit;
