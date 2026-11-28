-- READ-ONLY post-check after 0056b on Production. Expect: old writer anon=false, authenticated=false, public=false (service_role may remain, as
-- 0056b does not change it); new writer anon=true only; read function anon=true; captured_at of the snapshot rows advancing with the cron.
select json_build_object(
  'old_writer', (select json_build_object('anon', has_function_privilege('anon', p.oid, 'EXECUTE'), 'authenticated', has_function_privilege('authenticated', p.oid, 'EXECUTE'),
                 'service_role', has_function_privilege('service_role', p.oid, 'EXECUTE'),
                 'public', exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee = 0))
                 from pg_proc p where p.oid = 'public.upsert_market_fallback_snapshot(text, jsonb, text)'::regprocedure),
  'new_writer_anon', has_function_privilege('anon', 'public.write_market_fallback_snapshot(text, text, jsonb, text)', 'EXECUTE'),
  'read_fn_anon', has_function_privilege('anon', 'public.get_market_fallback_snapshot(text)', 'EXECUTE'),
  'newest_snapshot', (select max(captured_at) from public.market_fallback_snapshots)
) as post_0056b;
