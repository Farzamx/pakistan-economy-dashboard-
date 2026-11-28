-- PROPOSED — NOT APPLIED to any database. docs/table-privilege-hardening-proposal.md.
--
-- Converges the 25 public tables to exactly the table privileges the application uses. Today every table grants anon and authenticated SELECT,
-- INSERT, UPDATE, DELETE and TRUNCATE (plus REFERENCES / TRIGGER / MAINTAIN on Production) from old default privileges. Row level security is on
-- everywhere and its policies are correct, so the REST API cannot reach rows it should not; but TRUNCATE is not subject to row level security, and the
-- broad grants mean a single mistaken policy or a disabled RLS flag would expose a table immediately. This is defence in depth, not a fix for an open
-- path.
--
-- Caller matrix (repository, verified 28 Nov 2026): the app touches exactly six tables directly.
--   anon (server code, anon key, no session) ...... SELECT economic_events, economic_event_series
--   authenticated (signed-in browser client) ...... SELECT/INSERT/UPDATE user_preferences, user_economic_profile; SELECT/INSERT calculation_snapshots,
--                                                    profile_history (src/lib/supabase/{preferences,economicProfile,calculationSnapshots}.ts)
--   every other table is reached only through SECURITY DEFINER functions, which run as the owner and need no client table privilege.
-- Kept deliberately: anon SELECT on economic_event_impact_stats (no current caller, but its row level security policy declares it publicly readable).
-- service_role is NOT changed here (platform tooling may rely on it); review separately.
--
-- Rollback: capture the exact current grants FIRST with supabase/proposed/0058_capture_rollback_grants.sql (read-only; it prints the GRANT statements
-- that recreate today's privileges for anon and authenticated) and store that output as the rollback for that environment.

begin;
set local lock_timeout = '5s';

do $$
declare t text; missing text[] := '{}'; no_rls text[] := '{}';
begin
  foreach t in array array['calculation_snapshots','canonical_observations','cpi_category_breakdown','cpi_monthly_index','cron_run_log','data_integrity_alerts',
    'economic_event_impact_stats','economic_event_official_dates','economic_event_series','economic_events','email_log','internal_secrets',
    'macro_intelligence_snapshots','market_fallback_snapshots','notification_jobs','profile_history','raw_observations','source_health_log',
    'subscribe_attempts','subscribers','sync_trigger_log','user_economic_profile','user_event_subscriptions','user_preferences','weekly_intelligence_snapshots'] loop
    if to_regclass('public.' || t) is null then missing := missing || t;
    elsif not (select relrowsecurity from pg_class where oid = ('public.' || t)::regclass) then no_rls := no_rls || t; end if;
  end loop;
  if cardinality(missing) > 0 then raise exception '0058: missing table(s): %', array_to_string(missing, ', '); end if;
  if cardinality(no_rls) > 0 then raise exception '0058: row level security is off on: %', array_to_string(no_rls, ', '); end if;
end $$;

revoke all on table
  public.calculation_snapshots, public.canonical_observations, public.cpi_category_breakdown, public.cpi_monthly_index, public.cron_run_log,
  public.data_integrity_alerts, public.economic_event_impact_stats, public.economic_event_official_dates, public.economic_event_series,
  public.economic_events, public.email_log, public.internal_secrets, public.macro_intelligence_snapshots, public.market_fallback_snapshots,
  public.notification_jobs, public.profile_history, public.raw_observations, public.source_health_log, public.subscribe_attempts, public.subscribers,
  public.sync_trigger_log, public.user_economic_profile, public.user_event_subscriptions, public.user_preferences, public.weekly_intelligence_snapshots
  from anon, authenticated;

grant select on public.economic_event_series, public.economic_events, public.economic_event_impact_stats to anon;
grant select, insert, update on public.user_preferences, public.user_economic_profile to authenticated;
grant select, insert on public.calculation_snapshots, public.profile_history to authenticated;

do $$
declare r record; bad text[] := '{}'; want text;
begin
  for r in
    select c.relname as t, rl.r as role,
           concat_ws(',', case when has_table_privilege(rl.r, c.oid, 'SELECT') then 'select' end, case when has_table_privilege(rl.r, c.oid, 'INSERT') then 'insert' end,
                     case when has_table_privilege(rl.r, c.oid, 'UPDATE') then 'update' end, case when has_table_privilege(rl.r, c.oid, 'DELETE') then 'delete' end,
                     case when has_table_privilege(rl.r, c.oid, 'TRUNCATE') then 'truncate' end, case when has_table_privilege(rl.r, c.oid, 'REFERENCES') then 'references' end,
                     case when has_table_privilege(rl.r, c.oid, 'TRIGGER') then 'trigger' end) as have
      from pg_class c join pg_namespace n on n.oid = c.relnamespace, (values ('anon'), ('authenticated')) rl(r)
     where n.nspname = 'public' and c.relkind in ('r', 'p')
  loop
    want := case
      when r.role = 'anon' and r.t in ('economic_event_series', 'economic_events', 'economic_event_impact_stats') then 'select'
      when r.role = 'authenticated' and r.t in ('user_preferences', 'user_economic_profile') then 'select,insert,update'
      when r.role = 'authenticated' and r.t in ('calculation_snapshots', 'profile_history') then 'select,insert'
      else '' end;
    if r.have is distinct from want then bad := bad || format('%s/%s has [%s] want [%s]', r.t, r.role, r.have, want); end if;
  end loop;
  if cardinality(bad) > 0 then raise exception '0058: unexpected table privileges: %', array_to_string(bad, '; '); end if;
end $$;

commit;
