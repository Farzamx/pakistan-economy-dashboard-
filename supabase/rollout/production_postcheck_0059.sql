-- READ-ONLY post-check after 0059 on Production (run with --read-only). Expect: writer_has_pak_etf=false, the 12 symbols present, anon=true,
-- authenticated=false, service_role=false, public=false, secdef=true, search_path "", helper md5 f76a92820d3a0faddb788aa5edcb675d, pak_etf_rows=0.
-- Validated against staging on 28 Nov 2026 (after 0059 was applied there at 16:07:49 UTC).
select json_build_object(
  'writer', (select json_build_object(
      'owner', pg_get_userbyid(p.proowner), 'secdef', p.prosecdef, 'config', p.proconfig::text,
      'anon', has_function_privilege('anon', p.oid, 'EXECUTE'), 'authenticated', has_function_privilege('authenticated', p.oid, 'EXECUTE'),
      'service_role', has_function_privilege('service_role', p.oid, 'EXECUTE'),
      'public', exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee = 0),
      'writer_has_pak_etf', p.prosrc ~ 'pak-etf',
      'null_safe_check', p.prosrc ~ 'is not true',
      'missing_symbols', (select coalesce(string_agg(s, ','), '') from unnest(array['gold', 'silver', 'dxy', 'wti', 'brent', 'natural-gas', 'us10y', 'fed-funds',
                          'usd-pkr', 'eur-pkr', 'gbp-pkr', 'sar-pkr']) s where position('''' || s || '''' in p.prosrc) = 0))
    from pg_proc p where p.oid = to_regprocedure('public.write_market_fallback_snapshot(text, text, jsonb, text)')),
  'pak_etf_rows', (select count(*) from public.market_fallback_snapshots where symbol_key = 'pak-etf'),
  'snapshot_rows', (select count(*) from public.market_fallback_snapshots),
  'helper_md5', md5(pg_get_functiondef('public.check_internal_secret(text,text)'::regprocedure))
) as post_0059;
