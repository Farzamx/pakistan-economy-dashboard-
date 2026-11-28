-- PROPOSED — NOT APPLIED to any database. Not in supabase/migrations/, so no migration tool picks it up. Review: docs/market-snapshot-writes.md.
--
-- Phase 1 of 2 (ADDITIVE, migration 0056a): a secret-checked writer for market_fallback_snapshots, next to the existing open one.
--
-- Why: upsert_market_fallback_snapshot (0018) is SECURITY DEFINER, EXECUTE-granted to anon and authenticated, and accepts any key and any JSON, so anyone
-- holding the public anon key (shipped in every browser bundle) can overwrite or add fallback rows that visitors then see as "cache-stale" data.
--
-- Design
--   * New name (not an overload), so PostgREST never has to choose between two signatures.
--   * Gate: check_internal_secret('notification_worker', …): the same secret and check log_cron_run already uses from the very same cron route, so no new
--     secret or environment variable is needed. check_internal_secret is owner-only (0054); this function is SECURITY DEFINER, so it runs as its owner.
--   * Least privilege: EXECUTE for `anon` ONLY. The only caller is the server (createPublicDataClient: anon key, no session). Not `authenticated` (no
--     signed-in code path writes snapshots), not `service_role` (unused by this app), never PUBLIC. Supabase's DEFAULT PRIVILEGES hand EXECUTE on every
--     new function in `public` to anon, authenticated and service_role; `revoke … from public` alone does NOT remove those, so they are revoked by name.
--   * Input bounds: a fixed symbol allow-list (the 13 keys the app writes), a JSON object of at most 16 KiB, a source label of at most 200 characters.
--   * search_path = '' with schema-qualified names (no object resolution through a caller-controlled path).
--   * Phase 1 changes NOTHING existing: the old function keeps its grants, so Production keeps working while code is rolled out. Phase 2 (0056b) revokes
--     the old function only after the new code is deployed and verified.
--   * The post-condition block aborts (and rolls back) unless every property above holds, including that the function's OWNER can write the table and
--     execute check_internal_secret (otherwise the gate or the insert would fail at runtime).
--
-- Rollback: supabase/proposed/0056a_market_snapshot_secret_writer_rollback.sql (revert the application code first).

begin;
set local lock_timeout = '5s';

-- Record the existing functions' grants, so the post-condition can prove this file changed none of them (whether or not 0056b ran before a re-run).
select set_config('peic.before_0056a', (
  select string_agg(fn || ':' || r || ':' || has_function_privilege(r, fn, 'EXECUTE')::text, ',' order by fn, r)
    from unnest(array['public.upsert_market_fallback_snapshot(text, jsonb, text)', 'public.get_market_fallback_snapshot(text)']) as fn,
         unnest(array['anon', 'authenticated']) as r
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

revoke all on function public.write_market_fallback_snapshot(text, text, jsonb, text) from public, anon, authenticated, service_role;
grant execute on function public.write_market_fallback_snapshot(text, text, jsonb, text) to anon;

do $$
declare
  fn constant regprocedure := 'public.write_market_fallback_snapshot(text, text, jsonb, text)'::regprocedure;
  owner_role name;
begin
  select r.rolname into owner_role from pg_proc p join pg_roles r on r.oid = p.proowner where p.oid = fn;
  if not (select prosecdef from pg_proc where oid = fn) then
    raise exception '0056a: write_market_fallback_snapshot must be SECURITY DEFINER';
  end if;
  if not has_table_privilege(owner_role, 'public.market_fallback_snapshots', 'INSERT')
     or not has_table_privilege(owner_role, 'public.market_fallback_snapshots', 'UPDATE') then
    raise exception '0056a: the function owner (%) cannot write market_fallback_snapshots', owner_role;
  end if;
  if not has_function_privilege(owner_role, 'public.check_internal_secret(text, text)', 'EXECUTE') then
    raise exception '0056a: the function owner (%) cannot execute check_internal_secret', owner_role;
  end if;
  if not has_function_privilege('anon', fn, 'EXECUTE') then
    raise exception '0056a: anon must be able to execute the new writer (the server calls it with the anon key)';
  end if;
  if has_function_privilege('authenticated', fn, 'EXECUTE') or has_function_privilege('service_role', fn, 'EXECUTE') then
    raise exception '0056a: only anon may execute the new writer (authenticated / service_role still can)';
  end if;
  if exists (select 1 from pg_proc p, aclexplode(p.proacl) a where p.oid = fn and a.grantee = 0) then
    raise exception '0056a: PUBLIC must not execute the new writer';
  end if;
  -- Phase 1 is additive: the existing functions' grants are exactly what they were when this file started.
  if current_setting('peic.before_0056a') is distinct from (
    select string_agg(f || ':' || r || ':' || has_function_privilege(r, f, 'EXECUTE')::text, ',' order by f, r)
      from unnest(array['public.upsert_market_fallback_snapshot(text, jsonb, text)', 'public.get_market_fallback_snapshot(text)']) as f,
           unnest(array['anon', 'authenticated']) as r
  ) then
    raise exception '0056a: phase 1 must not change the existing snapshot functions';
  end if;
  if not has_function_privilege('anon', 'public.get_market_fallback_snapshot(text)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.get_market_fallback_snapshot(text)', 'EXECUTE') then
    raise exception '0056a: the fallback READ path must be executable by anon and authenticated';
  end if;
end $$;

commit;
