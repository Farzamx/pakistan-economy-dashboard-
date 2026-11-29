-- PROPOSED — NOT APPLIED to Production. Not in supabase/migrations/, so no migration tool picks it up.
-- Review: docs/stock-market-feature-removal-report.md.
--
-- 0059: remove the Pakistan ETF ('pak-etf') from the market-snapshot writer's symbol allow-list.
--
-- Why: PEIC no longer presents, fetches or stores stock-market data (the KSE-100 page, the US-listed Pakistan ETF proxy NYSE: PAK and every
-- stock-market shortcut were removed from the application). write_market_fallback_snapshot (0056a) still accepts 'pak-etf', so a stale or future
-- caller could persist an ETF quote again. After this migration the writer refuses it like any other unknown symbol (22023).
--
-- Order: apply AFTER 0056a (it redefines 0056a's function and refuses to run without it) and AFTER the application code that no longer writes
-- 'pak-etf' is deployed; until then an old deployment's ETF write would be refused and logged (harmless: the write is best-effort).
--
-- What changes:
--   * The function body: the allow-list loses 'pak-etf' (12 symbols remain). Every other line is identical to 0056a: the NULL-safe secret check
--     (`is not true`), the 16 KiB JSON-object bound, the 1-200 character source bound, search_path = '' and the upsert.
--   * Rows: any 'pak-etf' row in market_fallback_snapshots is deleted (a cached ETF quote; none existed on staging or Production on 28 Nov 2026).
-- What does NOT change (each one checked below, or the transaction rolls back):
--   * the owner, SECURITY DEFINER, the configuration (search_path), and the ACL (EXECUTE for anon only): `create or replace` keeps them;
--   * check_internal_secret (the S-1 helper) is not touched: its definition hash is compared before and after;
--   * the other 12 symbols, the read function and every other snapshot row.
--
-- Rollback: supabase/proposed/0059_remove_pak_etf_snapshot_symbol_rollback.sql (restores the 13-symbol allow-list). Deleted 'pak-etf' rows are not
-- restored: the feature that read them no longer exists.

begin;
set local lock_timeout = '5s';

-- Starting state: the writer must be exactly 0056a's definition (or already 0059's, for a re-run). Any other body means someone changed the
-- function outside these migrations; 0059 then refuses rather than silently overwriting it. Fingerprint = md5 of the body with CRs removed
-- (0056a 3da05402…, 0059 ef08e219…; both computed in PGlite from the repository files and matching staging before and after 0059).
do $$
declare
  h text;
begin
  if to_regprocedure('public.write_market_fallback_snapshot(text, text, jsonb, text)') is null then
    raise exception '0059: write_market_fallback_snapshot does not exist — apply 0056a first';
  end if;
  select md5(replace(prosrc, E'\r', '')) into h from pg_proc where oid = 'public.write_market_fallback_snapshot(text, text, jsonb, text)'::regprocedure;
  if h not in ('3da05402c33de1101592a47b8c6051a2', 'ef08e219eb2f0b15df797b8d8ab21c42') then
    raise exception '0059: write_market_fallback_snapshot has an unexpected definition (body md5 %); it is neither 0056a nor 0059 — investigate before applying', h;
  end if;
end $$;

-- What must be identical afterwards.
select set_config('peic.before_0059', (
  select concat_ws('|', r.rolname, p.prosecdef::text, coalesce(array_to_string(p.proconfig, ','), ''), coalesce(p.proacl::text, ''))
    from pg_proc p join pg_roles r on r.oid = p.proowner
   where p.oid = 'public.write_market_fallback_snapshot(text, text, jsonb, text)'::regprocedure
), true);
select set_config('peic.helper_0059', (
  select md5(pg_get_functiondef('public.check_internal_secret(text, text)'::regprocedure))
), true);
select set_config('peic.other_rows_0059', (
  select coalesce(string_agg(symbol_key || '@' || captured_at::text, ',' order by symbol_key), '') from public.market_fallback_snapshots where symbol_key <> 'pak-etf'
), true);

create or replace function public.write_market_fallback_snapshot(
  p_internal_secret text,
  p_symbol_key text,
  p_kpi_json jsonb,
  p_source text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- `is not true`, NOT `not …`: check_internal_secret returns NULL for a NULL secret, and `if not NULL` does not raise (see 0055_check_internal_secret_null_safe.sql).
  if public.check_internal_secret('notification_worker', p_internal_secret) is not true then
    raise exception 'unauthorized' using errcode = '42501';
  end if;
  -- No stock-market symbols (0059): the Pakistan ETF key was removed with PEIC's stock-market features.
  if p_symbol_key is null or p_symbol_key not in (
    'gold', 'silver', 'dxy', 'wti', 'brent', 'natural-gas', 'us10y', 'fed-funds', 'usd-pkr', 'eur-pkr', 'gbp-pkr', 'sar-pkr'
  ) then
    raise exception 'unknown market snapshot symbol' using errcode = '22023';
  end if;
  if p_kpi_json is null or jsonb_typeof(p_kpi_json) <> 'object' or octet_length(p_kpi_json::text) > 16384 then
    raise exception 'snapshot must be a JSON object of at most 16 KiB' using errcode = '22023';
  end if;
  if p_source is null or length(p_source) = 0 or length(p_source) > 200 then
    raise exception 'snapshot source must be 1-200 characters' using errcode = '22023';
  end if;

  insert into public.market_fallback_snapshots (symbol_key, kpi_json, captured_at, source)
  values (p_symbol_key, p_kpi_json, now(), p_source)
  on conflict (symbol_key) do update
    set kpi_json = excluded.kpi_json, captured_at = excluded.captured_at, source = excluded.source;
end;
$$;

delete from public.market_fallback_snapshots where symbol_key = 'pak-etf';

do $$
declare
  fn constant regprocedure := 'public.write_market_fallback_snapshot(text, text, jsonb, text)'::regprocedure;
  src text;
  sym text;
begin
  if current_setting('peic.before_0059') is distinct from (
    select concat_ws('|', r.rolname, p.prosecdef::text, coalesce(array_to_string(p.proconfig, ','), ''), coalesce(p.proacl::text, ''))
      from pg_proc p join pg_roles r on r.oid = p.proowner where p.oid = fn
  ) then
    raise exception '0059: owner, SECURITY DEFINER, configuration or grants of write_market_fallback_snapshot changed';
  end if;
  if current_setting('peic.helper_0059') is distinct from md5(pg_get_functiondef('public.check_internal_secret(text, text)'::regprocedure)) then
    raise exception '0059: check_internal_secret must not change';
  end if;
  select prosrc into src from pg_proc where oid = fn;
  if md5(replace(src, E'\r', '')) <> 'ef08e219eb2f0b15df797b8d8ab21c42' then
    raise exception '0059: the new writer body is not the reviewed 0059 definition';
  end if;
  if src ~ 'pak-etf' then
    raise exception '0059: the allow-list still contains pak-etf';
  end if;
  if src !~ 'check_internal_secret\(''notification_worker'', p_internal_secret\) is not true' then
    raise exception '0059: the NULL-safe secret check is missing';
  end if;
  foreach sym in array array['gold', 'silver', 'dxy', 'wti', 'brent', 'natural-gas', 'us10y', 'fed-funds', 'usd-pkr', 'eur-pkr', 'gbp-pkr', 'sar-pkr'] loop
    if position('''' || sym || '''' in src) = 0 then
      raise exception '0059: symbol % is missing from the allow-list', sym;
    end if;
  end loop;
  if exists (select 1 from public.market_fallback_snapshots where symbol_key = 'pak-etf') then
    raise exception '0059: a pak-etf snapshot row remains';
  end if;
  if current_setting('peic.other_rows_0059') is distinct from (
    select coalesce(string_agg(symbol_key || '@' || captured_at::text, ',' order by symbol_key), '') from public.market_fallback_snapshots
  ) then
    raise exception '0059: rows other than pak-etf changed';
  end if;
  if not has_function_privilege('anon', fn, 'EXECUTE')
     or has_function_privilege('authenticated', fn, 'EXECUTE')
     or has_function_privilege('service_role', fn, 'EXECUTE') then
    raise exception '0059: only anon may execute the writer';
  end if;
end $$;

commit;
