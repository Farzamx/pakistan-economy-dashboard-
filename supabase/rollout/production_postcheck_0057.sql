-- READ-ONLY post-check after 0057 on Production: EXECUTE per role for every function (compare with the expected state in 0057's post-condition).
select json_agg(json_build_object('fn', p.oid::regprocedure::text, 'anon', has_function_privilege('anon', p.oid, 'EXECUTE'),
       'authenticated', has_function_privilege('authenticated', p.oid, 'EXECUTE'), 'service_role', has_function_privilege('service_role', p.oid, 'EXECUTE'),
       'public', exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee = 0)) order by 1) as post_0057
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prokind in ('f', 'p');
