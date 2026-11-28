-- READ-ONLY. Run in the target environment IMMEDIATELY BEFORE applying 0058, and keep the output: it is that environment's exact rollback.
-- The output first REVOKES every privilege anon and authenticated hold on each public table (so nothing 0058 granted survives a rollback), then
-- re-GRANTs exactly what they hold now, rebuilt from the live ACLs (pg_class.relacl). Staging and Production differ, so capture each separately.
-- A table with a default (NULL) ACL is flagged: a NULL ACL cannot be recreated literally (PostgreSQL would need the table's owner defaults).
-- Verified in a disposable database: supabase/proposed/verify-0058.mjs.
select string_agg(stmt, E'\n' order by ord, stmt) as rollback_sql from (
  select 1 as ord, format('revoke all on table public.%I from anon, authenticated;', c.relname) as stmt
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('r', 'p')
  union all
  select 2, format('grant %s on table public.%I to %s;', string_agg(distinct lower(a.privilege_type), ', '), c.relname,
                   case a.grantee when 0 then 'public' else (select rolname from pg_roles where oid = a.grantee) end)
    from pg_class c join pg_namespace n on n.oid = c.relnamespace,
         lateral aclexplode(c.relacl) a
   where n.nspname = 'public' and c.relkind in ('r', 'p')
     and a.grantee in (0, (select oid from pg_roles where rolname = 'anon'), (select oid from pg_roles where rolname = 'authenticated'))
   group by c.relname, a.grantee
  union all
  select 3, format('-- public.%I has the default (NULL) ACL', c.relname)
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('r', 'p') and c.relacl is null
) s;
