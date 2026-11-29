-- PROPOSED rollback of 0059 — NOT APPLIED to Production. Restores 0056a's 13-symbol allow-list (with 'pak-etf') on write_market_fallback_snapshot.
-- Everything else about the function (owner, SECURITY DEFINER, search_path, grants, the NULL-safe secret check, the bounds) is unchanged by both
-- 0059 and this file; the post-condition proves it. Rows deleted by 0059 (a cached ETF quote) are not restored: nothing reads them any more.
-- Only needed if 0059 itself misbehaves; re-adding the symbol does not bring the removed stock-market feature back.

begin;
set local lock_timeout = '5s';

-- Starting state: exactly 0059's body (or already 0056a's, for a re-run); anything else is refused (fingerprints as in 0059).
do $$
declare
  h text;
begin
  if to_regprocedure('public.write_market_fallback_snapshot(text, text, jsonb, text)') is null then
    raise exception '0059 rollback: write_market_fallback_snapshot does not exist — nothing to roll back';
  end if;
  select md5(replace(prosrc, E'\r', '')) into h from pg_proc where oid = 'public.write_market_fallback_snapshot(text, text, jsonb, text)'::regprocedure;
  if h not in ('ef08e219eb2f0b15df797b8d8ab21c42', '3da05402c33de1101592a47b8c6051a2') then
    raise exception '0059 rollback: write_market_fallback_snapshot has an unexpected definition (body md5 %) — investigate before rolling back', h;
  end if;
end $$;

select set_config('peic.before_0059r', (
  select concat_ws('|', r.rolname, p.prosecdef::text, coalesce(array_to_string(p.proconfig, ','), ''), coalesce(p.proacl::text, ''))
    from pg_proc p join pg_roles r on r.oid = p.proowner
   where p.oid = 'public.write_market_fallback_snapshot(text, text, jsonb, text)'::regprocedure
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
  if p_symbol_key is null or p_symbol_key not in (
    'gold', 'silver', 'dxy', 'wti', 'brent', 'natural-gas', 'us10y', 'fed-funds', 'pak-etf', 'usd-pkr', 'eur-pkr', 'gbp-pkr', 'sar-pkr'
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

do $$
begin
  if current_setting('peic.before_0059r') is distinct from (
    select concat_ws('|', r.rolname, p.prosecdef::text, coalesce(array_to_string(p.proconfig, ','), ''), coalesce(p.proacl::text, ''))
      from pg_proc p join pg_roles r on r.oid = p.proowner
     where p.oid = 'public.write_market_fallback_snapshot(text, text, jsonb, text)'::regprocedure
  ) then
    raise exception '0059 rollback: owner, SECURITY DEFINER, configuration or grants changed';
  end if;
  if (select md5(replace(prosrc, E'\r', '')) from pg_proc where oid = 'public.write_market_fallback_snapshot(text, text, jsonb, text)'::regprocedure)
     <> '3da05402c33de1101592a47b8c6051a2' then
    raise exception '0059 rollback: the restored body is not exactly 0056a''s definition';
  end if;
end $$;

commit;
