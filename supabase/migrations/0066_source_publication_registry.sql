-- Migration 0066: source-publication registry (Phase 6).
--
-- PURPOSE. Lets PEIC tell "SBP has not published the next period yet" apart from "SBP published it and PEIC has not ingested
-- it". Until now the only evidence was the ledger itself (canonical_observations) and per-attempt ingestion health
-- (source_health_log); neither says what the SOURCE has published. The SBP EasyData runner (scripts/ingestSbp.ts) records
-- SBP's own published extent here: the /meta endpoint's "Available Upto" and "Last Refresh Date", or the latest observation
-- the /data endpoint served (measured equal to "Available Upto" for every series on 2026-12-12; see
-- docs/sbp-easydata-runner.md).
--
-- WHAT IS STORED, AND WHAT IS DELIBERATELY NOT. Only facts with no other home:
--   source_publication_status  one row per indicator: what the source last said it has published, when PEIC first saw that
--                              period, and the outcome of the latest source check.
--   source_publication_alerts  publication-vs-ingestion alerts with open / last-seen / notified / resolved tracking, so an
--                              alert is raised once, reminded on a fixed interval and closed when its condition clears.
-- NOT stored here (each already has exactly one home): the latest INGESTED period (canonical_observations), ingestion attempts
-- and their errors (source_health_log), frequency / publication lag / tolerance (src/lib/freshness/seriesRegistry.ts), run
-- records (cron_run_log).
--
-- ACCESS. Same pattern as every other worker table since Phase 1: RLS on with no policies, and no table privileges for anon
-- or authenticated, so the tables are reachable only through the SECURITY DEFINER functions below. Each function checks the
-- internal worker secret first and is executable by anon only (the role the runner and the server use with that secret),
-- matching migration 0057's class A. Nothing here is readable or writable by a signed-in member or the public.
--
-- SAFETY. Additive only: two new tables, five new functions. No existing table, function, grant or row is changed.
-- Rollback: supabase/rollbacks/0066_source_publication_registry_down.sql (drops exactly these objects).

begin;

create table if not exists public.source_publication_status (
  indicator_key                  text primary key,
  source_name                    text not null,
  source_series_key              text not null,
  -- The latest period the source says it has published (null until a check succeeds). Never invented: only ever written
  -- from a successful check that returned a parseable date.
  published_period               date,
  -- The source's own refresh date for the series, when it provides one (SBP /meta "Last Refresh Date").
  source_refreshed_on            date,
  -- 'meta' = the source's metadata endpoint; 'data' = the latest observation its data endpoint served.
  evidence_method                text check (evidence_method in ('meta', 'data')),
  -- When PEIC first observed the current published_period (the clock for "published but not ingested").
  published_period_first_seen_at timestamptz,
  last_checked_at                timestamptz not null,
  last_check_outcome             text not null check (last_check_outcome in
                                   ('ok', 'source-unavailable', 'credentials-rejected', 'metadata-unavailable', 'metadata-ambiguous')),
  last_check_error               text,
  last_successful_check_at       timestamptz,
  consecutive_check_failures     integer not null default 0,
  updated_at                     timestamptz not null default now()
);

create table if not exists public.source_publication_alerts (
  id               uuid primary key default gen_random_uuid(),
  indicator_key    text not null,
  condition        text not null check (condition in
                     ('published-not-ingested', 'ingestion-failing', 'source-unavailable', 'publication-overdue')),
  severity         text not null check (severity in ('warning', 'critical')),
  detail           text not null,
  opened_at        timestamptz not null default now(),
  last_seen_at     timestamptz not null default now(),
  last_notified_at timestamptz,
  notify_count     integer not null default 0,
  resolved_at      timestamptz,
  resolution       text
);

-- At most one OPEN alert per (indicator, condition): the deduplication rule, enforced by the database, not by callers.
create unique index if not exists source_publication_alerts_open_uniq
  on public.source_publication_alerts (indicator_key, condition) where resolved_at is null;
create index if not exists source_publication_alerts_opened_idx
  on public.source_publication_alerts (opened_at desc);

-- privileges: none (reached only through the SECURITY DEFINER functions below; RLS on with no policies)
alter table public.source_publication_status enable row level security;
alter table public.source_publication_alerts enable row level security;
revoke all on table public.source_publication_status from public, anon, authenticated;
revoke all on table public.source_publication_alerts from public, anon, authenticated;

-- Records one source check. On success the published period is replaced by what the source said (a change restarts the
-- first-seen clock); on failure the last known published period is KEPT (a publication does not un-happen because a later
-- check failed) and the failure counter grows.
create or replace function public.record_source_publication_check(
  p_internal_secret     text,
  p_indicator_key       text,
  p_source_name         text,
  p_source_series_key   text,
  p_outcome             text,
  p_published_period    date default null,
  p_source_refreshed_on date default null,
  p_evidence_method     text default null,
  p_error               text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_prev public.source_publication_status%rowtype;
  v_ok   boolean := p_outcome = 'ok';
begin
  if public.check_internal_secret('notification_worker', p_internal_secret) is not true then
    raise exception 'unauthorized';
  end if;
  if p_indicator_key is null or p_indicator_key !~ '^[A-Za-z0-9_.:-]{1,100}$' then
    raise exception 'invalid indicator key';
  end if;
  if p_source_name is null or p_source_name !~ '^[a-z0-9-]{1,40}$' then
    raise exception 'invalid source name';
  end if;
  if p_source_series_key is null or p_source_series_key !~ '^[A-Za-z0-9_.-]{1,100}$' then
    raise exception 'invalid source series key';
  end if;
  if p_outcome is null or p_outcome not in ('ok', 'source-unavailable', 'credentials-rejected', 'metadata-unavailable', 'metadata-ambiguous') then
    raise exception 'invalid outcome';
  end if;
  if v_ok and (p_published_period is null or p_evidence_method is null or p_evidence_method not in ('meta', 'data')) then
    raise exception 'a successful check needs a published period and an evidence method';
  end if;
  -- A published period in the future is not a publication; the caller classifies that as metadata-ambiguous.
  if v_ok and p_published_period > (now() at time zone 'utc')::date + 1 then
    raise exception 'published period is in the future';
  end if;

  select * into v_prev from public.source_publication_status where indicator_key = p_indicator_key for update;

  if not found then
    insert into public.source_publication_status (
      indicator_key, source_name, source_series_key, published_period, source_refreshed_on, evidence_method,
      published_period_first_seen_at, last_checked_at, last_check_outcome, last_check_error, last_successful_check_at,
      consecutive_check_failures, updated_at
    ) values (
      p_indicator_key, p_source_name, p_source_series_key,
      case when v_ok then p_published_period end,
      case when v_ok then p_source_refreshed_on end,
      case when v_ok then p_evidence_method end,
      case when v_ok then now() end,
      now(), p_outcome, case when v_ok then null else left(p_error, 500) end,
      case when v_ok then now() end,
      case when v_ok then 0 else 1 end,
      now()
    );
    return jsonb_build_object('previous_published_period', null, 'published_period', case when v_ok then p_published_period end,
                              'period_changed', v_ok);
  end if;

  -- Data-endpoint evidence never moves a known published period BACKWARDS: if the metadata already said a later period is
  -- published and the data endpoint serves an earlier one, the earlier date is not evidence that the later publication
  -- un-happened (it is the "series cannot produce the published period" gap the admin table must keep showing).
  if v_ok and p_evidence_method = 'data' and v_prev.published_period is not null and p_published_period < v_prev.published_period then
    p_published_period := v_prev.published_period;
    p_source_refreshed_on := v_prev.source_refreshed_on;
    p_evidence_method := v_prev.evidence_method;
  end if;

  if v_ok then
    update public.source_publication_status set
      source_name                    = p_source_name,
      source_series_key              = p_source_series_key,
      published_period               = p_published_period,
      source_refreshed_on            = coalesce(p_source_refreshed_on, case when p_published_period = v_prev.published_period then v_prev.source_refreshed_on end),
      evidence_method                = p_evidence_method,
      published_period_first_seen_at = case when v_prev.published_period is distinct from p_published_period
                                            then now() else coalesce(v_prev.published_period_first_seen_at, now()) end,
      last_checked_at                = now(),
      last_check_outcome             = 'ok',
      last_check_error               = null,
      last_successful_check_at       = now(),
      consecutive_check_failures     = 0,
      updated_at                     = now()
    where indicator_key = p_indicator_key;
  else
    update public.source_publication_status set
      last_checked_at            = now(),
      last_check_outcome         = p_outcome,
      last_check_error           = left(p_error, 500),
      consecutive_check_failures = v_prev.consecutive_check_failures + 1,
      updated_at                 = now()
    where indicator_key = p_indicator_key;
  end if;

  return jsonb_build_object('previous_published_period', v_prev.published_period,
                            'published_period', case when v_ok then p_published_period else v_prev.published_period end,
                            'period_changed', v_ok and v_prev.published_period is distinct from p_published_period);
end;
$$;

create or replace function public.get_source_publication_status(p_internal_secret text)
returns table (
  indicator_key text, source_name text, source_series_key text, published_period date, source_refreshed_on date,
  evidence_method text, published_period_first_seen_at timestamptz, last_checked_at timestamptz, last_check_outcome text,
  last_check_error text, last_successful_check_at timestamptz, consecutive_check_failures integer
)
language plpgsql
security definer
set search_path = public
stable
as $$
begin
  if public.check_internal_secret('notification_worker', p_internal_secret) is not true then
    raise exception 'unauthorized';
  end if;
  return query
    select s.indicator_key, s.source_name, s.source_series_key, s.published_period, s.source_refreshed_on, s.evidence_method,
           s.published_period_first_seen_at, s.last_checked_at, s.last_check_outcome, s.last_check_error,
           s.last_successful_check_at, s.consecutive_check_failures
    from public.source_publication_status s
    order by s.indicator_key;
end;
$$;

-- Reconciles the open alerts of the given indicators with the conditions active NOW:
--   p_active = [{"indicator_key": ..., "condition": ..., "severity": ..., "detail": ...}, ...]
-- opens what is new, refreshes what continues (raising severity, never lowering it within one episode), and resolves every
-- open alert of an indicator in p_scope whose condition is no longer active. Indicators outside p_scope are not touched, so
-- a partial evaluation can never close alerts it did not evaluate. Returns the open alerts in scope after reconciliation.
create or replace function public.reconcile_source_publication_alerts(
  p_internal_secret text,
  p_scope           text[],
  p_active          jsonb
)
returns table (
  id uuid, indicator_key text, condition text, severity text, detail text, opened_at timestamptz,
  last_notified_at timestamptz, notify_count integer, is_new boolean, escalated boolean
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item     jsonb;
  v_rank     constant jsonb := '{"warning": 1, "critical": 2}';
  v_new_ids  uuid[] := '{}';
  v_esc_ids  uuid[] := '{}';
  v_id       uuid;
  v_old_sev  text;
begin
  if public.check_internal_secret('notification_worker', p_internal_secret) is not true then
    raise exception 'unauthorized';
  end if;
  if p_scope is null or p_active is null or jsonb_typeof(p_active) <> 'array' then
    raise exception 'scope and active list are required';
  end if;
  if jsonb_array_length(p_active) > 500 or coalesce(array_length(p_scope, 1), 0) > 500 then
    raise exception 'too many entries';
  end if;

  for v_item in select * from jsonb_array_elements(p_active) loop
    if not (v_item->>'indicator_key' = any(p_scope)) then
      raise exception 'active alert outside scope';
    end if;
    if coalesce(v_item->>'severity', '') not in ('warning', 'critical') then
      raise exception 'invalid severity';
    end if;
    select a.id, a.severity into v_id, v_old_sev
      from public.source_publication_alerts a
      where a.indicator_key = v_item->>'indicator_key' and a.condition = v_item->>'condition' and a.resolved_at is null
      for update;
    if v_id is null then
      insert into public.source_publication_alerts (indicator_key, condition, severity, detail)
        values (v_item->>'indicator_key', v_item->>'condition', v_item->>'severity', left(coalesce(v_item->>'detail', ''), 1000))
        returning source_publication_alerts.id into v_id;
      v_new_ids := v_new_ids || v_id;
    else
      if (v_rank->>(v_item->>'severity'))::int > (v_rank->>v_old_sev)::int then
        v_esc_ids := v_esc_ids || v_id;
      end if;
      update public.source_publication_alerts a set
        severity     = case when (v_rank->>(v_item->>'severity'))::int > (v_rank->>a.severity)::int then v_item->>'severity' else a.severity end,
        detail       = left(coalesce(v_item->>'detail', a.detail), 1000),
        last_seen_at = now()
      where a.id = v_id;
    end if;
    v_id := null;
  end loop;

  update public.source_publication_alerts a set resolved_at = now(), resolution = 'condition cleared'
    where a.resolved_at is null
      and a.indicator_key = any(p_scope)
      and not exists (
        select 1 from jsonb_array_elements(p_active) e
        where e->>'indicator_key' = a.indicator_key and e->>'condition' = a.condition
      );

  -- Bounded history: resolved alerts are kept 180 days.
  delete from public.source_publication_alerts a where a.resolved_at < now() - interval '180 days';

  return query
    select a.id, a.indicator_key, a.condition, a.severity, a.detail, a.opened_at, a.last_notified_at, a.notify_count,
           a.id = any(v_new_ids), a.id = any(v_esc_ids)
    from public.source_publication_alerts a
    where a.resolved_at is null and a.indicator_key = any(p_scope)
    order by a.indicator_key, a.condition;
end;
$$;

create or replace function public.mark_source_publication_alerts_notified(p_internal_secret text, p_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  if public.check_internal_secret('notification_worker', p_internal_secret) is not true then
    raise exception 'unauthorized';
  end if;
  update public.source_publication_alerts a set last_notified_at = now(), notify_count = a.notify_count + 1
    where a.id = any(coalesce(p_ids, '{}')) and a.resolved_at is null;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

create or replace function public.get_source_publication_alerts(p_internal_secret text, p_include_resolved_days integer default 0)
returns table (
  id uuid, indicator_key text, condition text, severity text, detail text, opened_at timestamptz, last_seen_at timestamptz,
  last_notified_at timestamptz, notify_count integer, resolved_at timestamptz, resolution text
)
language plpgsql
security definer
set search_path = public
stable
as $$
begin
  if public.check_internal_secret('notification_worker', p_internal_secret) is not true then
    raise exception 'unauthorized';
  end if;
  return query
    select a.id, a.indicator_key, a.condition, a.severity, a.detail, a.opened_at, a.last_seen_at, a.last_notified_at,
           a.notify_count, a.resolved_at, a.resolution
    from public.source_publication_alerts a
    where a.resolved_at is null
       or a.resolved_at > now() - make_interval(days => greatest(0, least(coalesce(p_include_resolved_days, 0), 180)))
    order by a.resolved_at nulls first, a.opened_at desc
    limit 500;
end;
$$;

-- Class A (migration 0057): secret-checked worker functions, executable by anon only.
revoke all on function public.record_source_publication_check(text, text, text, text, text, date, date, text, text) from public, authenticated, service_role;
revoke all on function public.get_source_publication_status(text) from public, authenticated, service_role;
revoke all on function public.reconcile_source_publication_alerts(text, text[], jsonb) from public, authenticated, service_role;
revoke all on function public.mark_source_publication_alerts_notified(text, uuid[]) from public, authenticated, service_role;
revoke all on function public.get_source_publication_alerts(text, integer) from public, authenticated, service_role;
grant execute on function public.record_source_publication_check(text, text, text, text, text, date, date, text, text) to anon;
grant execute on function public.get_source_publication_status(text) to anon;
grant execute on function public.reconcile_source_publication_alerts(text, text[], jsonb) to anon;
grant execute on function public.mark_source_publication_alerts_notified(text, uuid[]) to anon;
grant execute on function public.get_source_publication_alerts(text, integer) to anon;

commit;
