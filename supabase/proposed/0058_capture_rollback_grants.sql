-- READ-ONLY. Run in the target environment IMMEDIATELY BEFORE applying 0058, and keep the output: it is that environment's exact rollback.
-- It prints one GRANT statement per (table, role) for anon and authenticated, rebuilt from the live ACLs (pg_class.relacl), so the rollback matches
-- whatever the project holds today (staging and Production differ). A table with a default (NULL) ACL is listed as such.
select string_agg(stmt, E'\n' order by stmt) as rollback_sql from (
  select format('grant %s on table public.%I to %s;', string_agg(distinct lower(a.privilege_type), ', '), c.relname,
                case a.grantee when 0 then 'public' else (select rolname from pg_roles where oid = a.grantee) end) as stmt
    from pg_class c join pg_namespace n on n.oid = c.relnamespace,
         lateral aclexplode(c.relacl) a
   where n.nspname = 'public' and c.relkind in ('r', 'p')
     and a.grantee in (0, (select oid from pg_roles where rolname = 'anon'), (select oid from pg_roles where rolname = 'authenticated'))
   group by c.relname, a.grantee
  union all
  select format('-- public.%I has the default (NULL) ACL', c.relname)
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('r', 'p') and c.relacl is null
) s;
