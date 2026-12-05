-- 0056b permission test: the ANONYMOUS caller. Run on a LOCAL or STAGING database as postgres, never on Production (use rollout/production_postcheck_0056b.sql
-- there). Expected: before 0056b it FAILS, after 0056b it returns one PASS row. Everything happens in one transaction that is rolled back.
begin;
set local lock_timeout = '5s';

do $$
begin
  if has_function_privilege('anon', 'public.upsert_market_fallback_snapshot(text, jsonb, text)', 'EXECUTE') then
    raise exception 'FAIL: anon still holds EXECUTE on the old writer';
  end if;
  set local role anon;

  begin
    perform public.upsert_market_fallback_snapshot('gold', '{"test":true}'::jsonb, 'permission-test');
    raise exception 'FAIL: anon executed the old writer';
  exception when insufficient_privilege then null;
  end;

  begin
    perform public.write_market_fallback_snapshot(null, 'gold', '{"test":true}'::jsonb, 'permission-test');
    raise exception 'FAIL: the new writer accepted a NULL secret';
  exception when insufficient_privilege then null;
  end;

  begin
    perform public.write_market_fallback_snapshot('not-the-secret', 'gold', '{"test":true}'::jsonb, 'permission-test');
    raise exception 'FAIL: the new writer accepted a wrong secret';
  exception when insufficient_privilege then null;
  end;

  -- Either refusal is correct: no table privilege at all (after 0058), or row-level security hiding every row (before it).
  begin
    if (select count(*) from public.market_fallback_snapshots) <> 0 then raise exception 'FAIL: anon can read the table directly'; end if;
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.market_fallback_snapshots (symbol_key, kpi_json, source) values ('permission-test', '{}'::jsonb, 'permission-test');
    raise exception 'FAIL: anon inserted into the table';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.market_fallback_snapshots set source = 'permission-test';
    if found then raise exception 'FAIL: anon updated the table'; end if;
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.market_fallback_snapshots;
    if found then raise exception 'FAIL: anon deleted from the table'; end if;
  exception when insufficient_privilege then null;
  end;

  -- The public read path stays open.
  perform * from public.get_market_fallback_snapshot('gold');
  reset role;
end $$;

select 'PASS: anon cannot write market snapshots and can still read them' as result;
rollback;
