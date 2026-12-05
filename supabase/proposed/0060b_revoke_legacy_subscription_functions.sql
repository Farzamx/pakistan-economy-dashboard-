-- 0060b: close the old public signup and confirmation functions. Script 2 of 2. This is the step that removes the weakness.
--
-- Purpose   Revoke EXECUTE on subscribe_email, verify_subscriber and check_subscribe_rate_limit from every API role. The functions are NOT dropped and
--           no data changes. unsubscribe_subscriber stays open: it backs the unsubscribe link in e-mails and needs that e-mail's secret token.
-- Required before running   0060a applied (checked below) AND the application that calls request_subscription / confirm_subscription is deployed and a
--           signup has been confirmed on it (NOT checkable here). Running this under the old application stops all signups and confirmations.
-- Order with 0057           apply 0057 (and 0056b) BEFORE this script. 0057 expects anon to hold EXECUTE on these three functions and aborts after it.
-- Authorization             owner approval, per database. Never `db push`: run this single script.
-- Rollback                  0060b_revoke_legacy_subscription_functions_rollback.sql
-- Test locally              node supabase/proposed/verify-0060.mjs

begin;
set local lock_timeout = '5s';

do $$
begin
  if to_regprocedure('public.request_subscription(text, text, text, text, text)') is null
     or to_regprocedure('public.confirm_subscription(text, text, text)') is null then
    raise exception '0060b: apply 0060a first';
  end if;
  if not has_function_privilege('anon', 'public.request_subscription(text, text, text, text, text)', 'EXECUTE')
     or not has_function_privilege('anon', 'public.confirm_subscription(text, text, text)', 'EXECUTE') then
    raise exception '0060b: the replacement functions are not executable by anon';
  end if;
end $$;

revoke execute on function public.subscribe_email(text, text) from public, anon, authenticated, service_role;
revoke execute on function public.verify_subscriber(text) from public, anon, authenticated, service_role;
revoke execute on function public.check_subscribe_rate_limit(text, text) from public, anon, authenticated, service_role;

do $$
declare
  fn regprocedure;
  r text;
begin
  foreach fn in array array['public.subscribe_email(text, text)'::regprocedure, 'public.verify_subscriber(text)'::regprocedure,
                            'public.check_subscribe_rate_limit(text, text)'::regprocedure] loop
    foreach r in array array['anon', 'authenticated', 'service_role'] loop
      if has_function_privilege(r, fn, 'EXECUTE') then raise exception '0060b: % can still execute %', r, fn; end if;
    end loop;
    if exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where p.oid = fn and a.grantee = 0) then
      raise exception '0060b: PUBLIC still holds a privilege on %', fn;
    end if;
  end loop;
  if not has_function_privilege('anon', 'public.unsubscribe_subscriber(text)', 'EXECUTE') then
    raise exception '0060b: the unsubscribe link must keep working (anon lost unsubscribe_subscriber)';
  end if;
end $$;

commit;
