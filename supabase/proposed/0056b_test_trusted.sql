-- 0056b permission test: the TRUSTED ingestion job (the app server: anon key + the worker secret). Run on a LOCAL or STAGING database as postgres, never on
-- Production (this writes, then rolls back). Expected: PASS both before and after 0056b. The secret is read inside the transaction and never printed.
begin;
set local lock_timeout = '5s';

do $$
declare
  v_secret text;
  v_source text;
begin
  select value into v_secret from public.internal_secrets where key = 'notification_worker';
  if coalesce(v_secret, '') = '' then raise exception 'FAIL: this database has no notification_worker secret'; end if;

  set local role anon;
  perform public.write_market_fallback_snapshot(v_secret, 'gold', '{"test":true}'::jsonb, 'permission-test');
  select source into v_source from public.get_market_fallback_snapshot('gold');
  if v_source is distinct from 'permission-test' then raise exception 'FAIL: the trusted write was not readable through the public read function'; end if;
  reset role;
end $$;

select 'PASS: the secret-checked writer works and the public read returns the written row' as result;
rollback;
