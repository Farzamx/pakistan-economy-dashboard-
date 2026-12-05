-- 0056b permission test: a SIGNED-IN member. Run on a LOCAL or STAGING database as postgres, never on Production. Expected: before 0056b it FAILS, after
-- 0056b it returns one PASS row. Everything happens in one transaction that is rolled back.
-- (Whether a member may execute the READ function is not asserted: 0057 deliberately removes it, and the app reads with the anon role.)
begin;
set local lock_timeout = '5s';

do $$
begin
  if has_function_privilege('authenticated', 'public.upsert_market_fallback_snapshot(text, jsonb, text)', 'EXECUTE') then
    raise exception 'FAIL: authenticated still holds EXECUTE on the old writer';
  end if;
  set local role authenticated;

  begin
    perform public.upsert_market_fallback_snapshot('gold', '{"test":true}'::jsonb, 'permission-test');
    raise exception 'FAIL: authenticated executed the old writer';
  exception when insufficient_privilege then null;
  end;

  begin
    perform public.write_market_fallback_snapshot('not-the-secret', 'gold', '{"test":true}'::jsonb, 'permission-test');
    raise exception 'FAIL: authenticated executed the secret-checked writer';
  exception when insufficient_privilege then null;
  end;

  -- Either refusal is correct: no table privilege at all (after 0058), or row-level security hiding every row (before it).
  begin
    if (select count(*) from public.market_fallback_snapshots) <> 0 then raise exception 'FAIL: authenticated can read the table directly'; end if;
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.market_fallback_snapshots (symbol_key, kpi_json, source) values ('permission-test', '{}'::jsonb, 'permission-test');
    raise exception 'FAIL: authenticated inserted into the table';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.market_fallback_snapshots set source = 'permission-test';
    if found then raise exception 'FAIL: authenticated updated the table'; end if;
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.market_fallback_snapshots;
    if found then raise exception 'FAIL: authenticated deleted from the table'; end if;
  exception when insufficient_privilege then null;
  end;
  reset role;
end $$;

select 'PASS: a signed-in member cannot write market snapshots' as result;
rollback;
