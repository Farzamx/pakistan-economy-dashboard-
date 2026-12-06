-- PROPOSED — NOT APPLIED to any database. Not in supabase/migrations/. Review: docs/market-snapshot-writes.md.
--
-- Phase 2 of 2: close the open writer. Apply ONLY after
--   1. 0056a is applied, and
--   2. application code that writes through write_market_fallback_snapshot (with NOTIFICATION_WORKER_SECRET) is deployed to Production, and
--   3. a run of the freshness job has been confirmed to update market_fallback_snapshots.captured_at through the new function.
-- Applying it earlier is not dangerous for visitors (savePersistedSnapshot logs a failed write and never throws; reads are untouched), but snapshots would
-- stop refreshing until the new code is live.
--
-- The old function is NOT dropped here, so this phase can be rolled back with one GRANT (0056b_revoke_legacy_market_snapshot_writer_rollback.sql). Drop it in a later cleanup once stable.
-- Only the old writer's EXECUTE changes. The read function, the table, its row level security and every other object are untouched.
--
-- Order: apply BEFORE 0057. Its last check requires signed-in members to execute the read function, which 0057 removes, so after 0057 this script
-- aborts (and changes nothing). service_role keeps EXECUTE on the old writer; nothing in the application uses that.

begin;
set local lock_timeout = '5s';

revoke execute on function public.upsert_market_fallback_snapshot(text, jsonb, text) from public, anon, authenticated;

do $$
begin
  if to_regprocedure('public.write_market_fallback_snapshot(text, text, jsonb, text)') is null then
    raise exception '0056b: apply 0056a first (the secret-checked writer does not exist)';
  end if;
  if has_function_privilege('anon', 'public.upsert_market_fallback_snapshot(text, jsonb, text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.upsert_market_fallback_snapshot(text, jsonb, text)', 'EXECUTE') then
    raise exception '0056b: the open writer is still executable by anon or authenticated';
  end if;
  if exists (select 1 from pg_proc p, aclexplode(p.proacl) a
              where p.oid = 'public.upsert_market_fallback_snapshot(text, jsonb, text)'::regprocedure and a.grantee = 0) then
    raise exception '0056b: PUBLIC still executes the open writer';
  end if;
  if not has_function_privilege('anon', 'public.get_market_fallback_snapshot(text)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.get_market_fallback_snapshot(text)', 'EXECUTE') then
    raise exception '0056b: the fallback READ path must stay executable by anon and authenticated';
  end if;
  if not has_function_privilege('anon', 'public.write_market_fallback_snapshot(text, text, jsonb, text)', 'EXECUTE') then
    raise exception '0056b: apply 0056a first (the secret-checked writer is missing or not executable by anon)';
  end if;
end $$;

commit;
