select json_build_object(
  'checked_at', now(), 'role', current_user, 'server_version', current_setting('server_version'),
  'helper', (select json_build_object('md5', md5(pg_get_functiondef(p.oid)), 'owner', pg_get_userbyid(p.proowner), 'secdef', p.prosecdef, 'config', p.proconfig::text, 'acl', p.proacl::text,
             'anon', has_function_privilege('anon', p.oid, 'EXECUTE'), 'authenticated', has_function_privilege('authenticated', p.oid, 'EXECUTE'), 'service_role', has_function_privilege('service_role', p.oid, 'EXECUTE'))
             from pg_proc p where p.oid = 'public.check_internal_secret(text,text)'::regprocedure),
  'old_writer', (select json_build_object('exists', true, 'acl', p.proacl::text, 'anon', has_function_privilege('anon', p.oid, 'EXECUTE'), 'authenticated', has_function_privilege('authenticated', p.oid, 'EXECUTE'), 'service_role', has_function_privilege('service_role', p.oid, 'EXECUTE'), 'secdef', p.prosecdef, 'md5', md5(regexp_replace(pg_get_functiondef(p.oid), '\r', '', 'g')))
             from pg_proc p where p.oid = to_regprocedure('public.upsert_market_fallback_snapshot(text, jsonb, text)')),
  'new_writer_exists', to_regprocedure('public.write_market_fallback_snapshot(text, text, jsonb, text)') is not null,
  'read_fn', (select json_build_object('anon', has_function_privilege('anon', p.oid, 'EXECUTE'), 'authenticated', has_function_privilege('authenticated', p.oid, 'EXECUTE')) from pg_proc p where p.oid = 'public.get_market_fallback_snapshot(text)'::regprocedure),
  'secret', (select json_build_object('rows', count(*), 'non_empty', bool_and(length(value) > 0), 'length', max(length(value))) from public.internal_secrets where key = 'notification_worker'),
  'schema_migrations_table', to_regclass('supabase_migrations.schema_migrations') is not null,
  'snapshot_rows', (select count(*) from public.market_fallback_snapshots),
  'snapshot_keys', (select json_agg(symbol_key order by symbol_key) from public.market_fallback_snapshots),
  'callers_md5_lf', (select json_object_agg(p.oid::regprocedure::text, md5(regexp_replace(pg_get_functiondef(p.oid), '\r', '', 'g')))
             from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prokind = 'f' and p.proname <> 'check_internal_secret' and pg_get_functiondef(p.oid) ilike '%check_internal_secret(%')
) as pre;
