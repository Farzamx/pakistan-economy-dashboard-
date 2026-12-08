-- 0062c: close get_cron_run_history to the API roles. Script 3 of 3. NEEDS AN OWNER DECISION BEFORE PRODUCTION.
--
-- Purpose   Revoke EXECUTE on get_cron_run_history from every API role. The function is NOT dropped (read_cron_run_history from 0062a delegates to
--           it as its owner) and no data changes.
-- Why separate  Two owner-run READ-ONLY scripts (scripts/checkCpiLedgerStatus.ts, scripts/reconcileInflationLedger.ts) read this function with the
--           public key, and their tests deliberately forbid them from holding any secret. After this script their cron-history step fails. Before
--           running it on Production the owner chooses: accept that and use /admin/system-health for run history, OR leave this function open.
-- Required before running   0062a applied (checked below) and the application that calls read_cron_run_history deployed.
-- Order with 0057           as 0062b: the 0057 rollback re-grants this function to anon; re-running 0057 after this script aborts without changes.
-- Authorization             owner approval, per database. Never `db push`: run this single script.
-- Rollback                  0062c_revoke_legacy_cron_history_reader_rollback.sql

begin;
set local lock_timeout = '5s';

do $$
begin
  if to_regprocedure('public.read_cron_run_history(text, text, integer)') is null
     or not has_function_privilege('anon', 'public.read_cron_run_history(text, text, integer)', 'EXECUTE') then
    raise exception '0062c: apply 0062a first';
  end if;
end $$;

revoke execute on function public.get_cron_run_history(text, integer) from public, anon, authenticated, service_role;

do $$
declare
  r text;
begin
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(r, 'public.get_cron_run_history(text, integer)', 'EXECUTE') then
      raise exception '0062c: % can still execute get_cron_run_history', r;
    end if;
  end loop;
  if exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
             where p.oid = 'public.get_cron_run_history(text, integer)'::regprocedure and a.grantee = 0) then
    raise exception '0062c: PUBLIC still holds a privilege on get_cron_run_history';
  end if;
  if not has_function_privilege('anon', 'public.read_cron_run_history(text, text, integer)', 'EXECUTE') then
    raise exception '0062c: anon lost read_cron_run_history';
  end if;
end $$;

commit;
