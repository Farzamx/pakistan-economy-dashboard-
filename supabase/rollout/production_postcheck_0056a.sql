-- READ-ONLY post-check after 0056a on Production (run with --read-only). Expect: new_writer anon=true, authenticated=false, service_role=false,
-- public=false, secdef=true, search_path ""; old writer UNCHANGED (anon/authenticated/service_role still true until 0056b).
select json_build_object(
  'new_writer', (select json_build_object('signature', p.oid::regprocedure::text, 'owner', pg_get_userbyid(p.proowner), 'secdef', p.prosecdef, 'config', p.proconfig::text,
                 'anon', has_function_privilege('anon', p.oid, 'EXECUTE'), 'authenticated', has_function_privilege('authenticated', p.oid, 'EXECUTE'),
                 'service_role', has_function_privilege('service_role', p.oid, 'EXECUTE'),
                 'public', exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee = 0))
                 from pg_proc p where p.oid = to_regprocedure('public.write_market_fallback_snapshot(text, text, jsonb, text)')),
  'old_writer', (select json_build_object('anon', has_function_privilege('anon', p.oid, 'EXECUTE'), 'authenticated', has_function_privilege('authenticated', p.oid, 'EXECUTE'), 'service_role', has_function_privilege('service_role', p.oid, 'EXECUTE'))
                 from pg_proc p where p.oid = 'public.upsert_market_fallback_snapshot(text, jsonb, text)'::regprocedure),
  'read_fn', (select json_build_object('anon', has_function_privilege('anon', p.oid, 'EXECUTE'), 'authenticated', has_function_privilege('authenticated', p.oid, 'EXECUTE')) from pg_proc p where p.oid = 'public.get_market_fallback_snapshot(text)'::regprocedure),
  'helper_md5', md5(pg_get_functiondef('public.check_internal_secret(text,text)'::regprocedure))
) as post_0056a;
