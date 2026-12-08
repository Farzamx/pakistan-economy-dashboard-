-- 0062b: close six of the seven old operations and intelligence read functions to the API roles. Script 2 of 3. This is the step that removes the weakness
-- for them. get_cron_run_history is closed separately by 0062c (two owner-run read-only scripts still read it with the public key).
--
-- Purpose   Revoke EXECUTE on six of the get_* readers listed in 0062a (all but get_cron_run_history) from every API role. The functions are NOT dropped (the read_* twins delegate to
--           them as their owner) and no data changes.
-- Required before running   0062a applied (checked below) AND the application that calls read_* is deployed and its admin and Macro Intelligence pages
--           checked on it (NOT checkable here). Running this under the old application empties those panels (they fail closed, nothing breaks).
-- Order with 0057           apply after 0057. The 0057 rollback re-grants these functions to anon (it restores the pre-0057 grants): after 0062b,
--           do not run the 0057 rollback without re-running this script. Re-running 0057 itself after this script aborts (its post-check expects
--           anon to hold EXECUTE on these), which is safe: it changes nothing.
-- Authorization             owner approval, per database. Never `db push`: run this single script.
-- Rollback                  0062b_revoke_legacy_ops_readers_rollback.sql

begin;
set local lock_timeout = '5s';

do $$
begin
  if to_regprocedure('public.read_cron_run_history(text, text, integer)') is null
     or to_regprocedure('public.read_latest_weekly_intelligence_snapshot(text)') is null
     or to_regprocedure('public.read_recent_macro_intelligence_snapshots(text, integer)') is null then
    raise exception '0062b: apply 0062a first';
  end if;
  if not has_function_privilege('anon', 'public.read_cron_run_history(text, text, integer)', 'EXECUTE')
     or not has_function_privilege('anon', 'public.read_latest_weekly_intelligence_snapshot(text)', 'EXECUTE') then
    raise exception '0062b: the replacement functions are not executable by anon';
  end if;
end $$;

revoke execute on function public.get_sync_trigger_history(integer) from public, anon, authenticated, service_role;
revoke execute on function public.get_source_health_summary(integer) from public, anon, authenticated, service_role;
revoke execute on function public.get_source_benchmark_stats(integer) from public, anon, authenticated, service_role;
revoke execute on function public.get_publication_lead_stats(integer) from public, anon, authenticated, service_role;
revoke execute on function public.get_recent_macro_intelligence_snapshots(integer) from public, anon, authenticated, service_role;
revoke execute on function public.get_latest_weekly_intelligence_snapshot() from public, anon, authenticated, service_role;

do $$
declare
  fn regprocedure;
  r text;
begin
  foreach fn in array array[
    'public.get_sync_trigger_history(integer)'::regprocedure,
    'public.get_source_health_summary(integer)'::regprocedure, 'public.get_source_benchmark_stats(integer)'::regprocedure,
    'public.get_publication_lead_stats(integer)'::regprocedure, 'public.get_recent_macro_intelligence_snapshots(integer)'::regprocedure,
    'public.get_latest_weekly_intelligence_snapshot()'::regprocedure] loop
    foreach r in array array['anon', 'authenticated', 'service_role'] loop
      if has_function_privilege(r, fn, 'EXECUTE') then raise exception '0062b: % can still execute %', r, fn; end if;
    end loop;
    if exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where p.oid = fn and a.grantee = 0) then
      raise exception '0062b: PUBLIC still holds a privilege on %', fn;
    end if;
  end loop;
  -- The twins must still work: they run as their owner, who keeps EXECUTE on the originals.
  if not has_function_privilege('anon', 'public.read_cron_run_history(text, text, integer)', 'EXECUTE') then
    raise exception '0062b: anon lost the secret-checked readers';
  end if;
end $$;

commit;
