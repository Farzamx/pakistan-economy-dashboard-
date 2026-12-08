-- 0062a: server-only versions of the operations and intelligence read functions. ADDITIVE. Script 1 of 2.
--
-- Purpose
--   Seven read functions are executable by the anon role, so anyone holding the public browser key can read operations history, source health and
--   the macro / weekly intelligence snapshots directly, without the members or admin checks the website applies. Every caller of them is server code
--   that uses the anon key without a session (src/lib/supabase/publicDataClient.ts). This script adds a twin of each that also requires the
--   notification worker secret, the same pattern the write functions and 0060a already use. The twins delegate to the existing functions, so the
--   rows and their shape are identical.
--
--     read_cron_run_history(secret, job_name, limit)                   -> get_cron_run_history(job_name, limit)
--     read_sync_trigger_history(secret, limit)                         -> get_sync_trigger_history(limit)
--     read_source_health_summary(secret, since_hours)                  -> get_source_health_summary(since_hours)
--     read_source_benchmark_stats(secret, since_hours)                 -> get_source_benchmark_stats(since_hours)
--     read_publication_lead_stats(secret, since_days)                  -> get_publication_lead_stats(since_days)
--     read_recent_macro_intelligence_snapshots(secret, limit)          -> get_recent_macro_intelligence_snapshots(limit)
--     read_latest_weekly_intelligence_snapshot(secret)                 -> get_latest_weekly_intelligence_snapshot()
--
--   The old functions are NOT touched here, so the deployed application keeps working.
--
-- Required before running (checked below)   the seven functions exist; 0055 applied (check_internal_secret NULL-safe); the notification_worker secret row exists.
-- Order                                     1. this script  2. deploy the application that calls read_*  3. 0062b  4. 0062c (owner decision)
-- Authorization                             owner approval, per database. Never `db push`: run this single script.
-- Rollback                                  0062a_secret_checked_ops_readers_rollback.sql (after rolling the application back)

begin;
set local lock_timeout = '5s';

do $$
begin
  if to_regprocedure('public.get_cron_run_history(text, integer)') is null
     or to_regprocedure('public.get_sync_trigger_history(integer)') is null
     or to_regprocedure('public.get_source_health_summary(integer)') is null
     or to_regprocedure('public.get_source_benchmark_stats(integer)') is null
     or to_regprocedure('public.get_publication_lead_stats(integer)') is null
     or to_regprocedure('public.get_recent_macro_intelligence_snapshots(integer)') is null
     or to_regprocedure('public.get_latest_weekly_intelligence_snapshot()') is null then
    raise exception '0062a: one of the seven read functions is missing';
  end if;
  if to_regprocedure('public.check_internal_secret(text, text)') is null then raise exception '0062a: check_internal_secret is missing'; end if;
  if public.check_internal_secret('notification_worker', null) is distinct from false then
    raise exception '0062a: check_internal_secret is not NULL-safe: apply 0055 first';
  end if;
  if not exists (select 1 from public.internal_secrets where key = 'notification_worker' and length(value) > 0) then
    raise exception '0062a: the notification_worker secret is not set';
  end if;
end $$;

create or replace function public.read_cron_run_history(p_internal_secret text, p_job_name text, p_limit integer)
returns setof public.cron_run_log
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.check_internal_secret('notification_worker', p_internal_secret) is not true then
    raise exception 'unauthorized' using errcode = '42501';
  end if;
  return query select * from public.get_cron_run_history(p_job_name, p_limit);
end;
$$;

create or replace function public.read_sync_trigger_history(p_internal_secret text, p_limit integer)
returns setof public.sync_trigger_log
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.check_internal_secret('notification_worker', p_internal_secret) is not true then
    raise exception 'unauthorized' using errcode = '42501';
  end if;
  return query select * from public.get_sync_trigger_history(p_limit);
end;
$$;

create or replace function public.read_source_health_summary(p_internal_secret text, p_since_hours integer)
returns table(source_name text, source_type text, series_slug text, last_attempted_at timestamp with time zone,
              last_succeeded_at timestamp with time zone, last_observation_date text, last_error text, consecutive_failures integer,
              total_attempts integer, success_rate_pct integer)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.check_internal_secret('notification_worker', p_internal_secret) is not true then
    raise exception 'unauthorized' using errcode = '42501';
  end if;
  return query select * from public.get_source_health_summary(p_since_hours);
end;
$$;

create or replace function public.read_source_benchmark_stats(p_internal_secret text, p_since_hours integer)
returns table(source_name text, source_type text, series_slug text, total_attempts bigint, total_succeeded bigint, total_failed bigint,
              total_fallbacks bigint, success_rate_pct integer, avg_latency_ms numeric, median_latency_ms numeric, p95_latency_ms numeric,
              consecutive_failures integer, last_succeeded_at timestamp with time zone, last_observation_date text, avg_freshness_days numeric)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.check_internal_secret('notification_worker', p_internal_secret) is not true then
    raise exception 'unauthorized' using errcode = '42501';
  end if;
  return query select * from public.get_source_benchmark_stats(p_since_hours);
end;
$$;

create or replace function public.read_publication_lead_stats(p_internal_secret text, p_since_days integer)
returns table(series_slug text, observation_date text, source_name text, source_type text, first_seen_at timestamp with time zone,
              pub_rank integer, lead_hours_vs_slowest numeric)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.check_internal_secret('notification_worker', p_internal_secret) is not true then
    raise exception 'unauthorized' using errcode = '42501';
  end if;
  return query select * from public.get_publication_lead_stats(p_since_days);
end;
$$;

create or replace function public.read_recent_macro_intelligence_snapshots(p_internal_secret text, p_limit integer)
returns setof public.macro_intelligence_snapshots
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.check_internal_secret('notification_worker', p_internal_secret) is not true then
    raise exception 'unauthorized' using errcode = '42501';
  end if;
  return query select * from public.get_recent_macro_intelligence_snapshots(p_limit);
end;
$$;

-- Single row, like the original. With no snapshot yet the result has every field null; the application already treats that as "not available".
create or replace function public.read_latest_weekly_intelligence_snapshot(p_internal_secret text)
returns public.weekly_intelligence_snapshots
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.weekly_intelligence_snapshots;
begin
  if public.check_internal_secret('notification_worker', p_internal_secret) is not true then
    raise exception 'unauthorized' using errcode = '42501';
  end if;
  select * into v_row from public.get_latest_weekly_intelligence_snapshot();
  return v_row;
end;
$$;

revoke all on function public.read_cron_run_history(text, text, integer) from public, anon, authenticated, service_role;
revoke all on function public.read_sync_trigger_history(text, integer) from public, anon, authenticated, service_role;
revoke all on function public.read_source_health_summary(text, integer) from public, anon, authenticated, service_role;
revoke all on function public.read_source_benchmark_stats(text, integer) from public, anon, authenticated, service_role;
revoke all on function public.read_publication_lead_stats(text, integer) from public, anon, authenticated, service_role;
revoke all on function public.read_recent_macro_intelligence_snapshots(text, integer) from public, anon, authenticated, service_role;
revoke all on function public.read_latest_weekly_intelligence_snapshot(text) from public, anon, authenticated, service_role;
-- The app server calls with the anon key and no session; the secret is what authorizes it (same as 0060a).
grant execute on function public.read_cron_run_history(text, text, integer) to anon;
grant execute on function public.read_sync_trigger_history(text, integer) to anon;
grant execute on function public.read_source_health_summary(text, integer) to anon;
grant execute on function public.read_source_benchmark_stats(text, integer) to anon;
grant execute on function public.read_publication_lead_stats(text, integer) to anon;
grant execute on function public.read_recent_macro_intelligence_snapshots(text, integer) to anon;
grant execute on function public.read_latest_weekly_intelligence_snapshot(text) to anon;

do $$
declare
  fn regprocedure;
begin
  foreach fn in array array[
    'public.read_cron_run_history(text, text, integer)'::regprocedure, 'public.read_sync_trigger_history(text, integer)'::regprocedure,
    'public.read_source_health_summary(text, integer)'::regprocedure, 'public.read_source_benchmark_stats(text, integer)'::regprocedure,
    'public.read_publication_lead_stats(text, integer)'::regprocedure, 'public.read_recent_macro_intelligence_snapshots(text, integer)'::regprocedure,
    'public.read_latest_weekly_intelligence_snapshot(text)'::regprocedure] loop
    if not has_function_privilege('anon', fn, 'EXECUTE') then raise exception '0062a: anon cannot execute %', fn; end if;
    if has_function_privilege('authenticated', fn, 'EXECUTE') or has_function_privilege('service_role', fn, 'EXECUTE') then
      raise exception '0062a: % is executable by authenticated or service_role', fn;
    end if;
    if exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where p.oid = fn and a.grantee = 0) then
      raise exception '0062a: PUBLIC holds a privilege on %', fn;
    end if;
  end loop;
end $$;

commit;
