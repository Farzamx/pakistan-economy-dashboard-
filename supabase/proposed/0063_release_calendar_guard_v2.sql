-- 0063 v2: release-calendar guard — mandatory observation month, per-series lock, structured refusal reasons.
--
-- Purpose
--   On 9 Dec 2026 the application released current-account and remittance events with an observation two months old (wrong
--   publication lag). sync_event_actual accepted it because it never compared the observation with the event it was releasing,
--   and 0049 had silently dropped 0038's title / reference_period derivation. Subscribers were e-mailed mislabelled figures.
--   This script makes the database itself refuse such a release, whatever the application sends:
--
--     sync_event_actual_checked(secret, series_slug, event_date, actual_value, observation_date)  -> jsonb   (NEW)
--       Same inputs as sync_event_actual. Returns {"released": true|false, "reason": ...}; never raises for a refusal.
--       For a monthly "{month}" series:
--         * the observation date is MANDATORY: NULL / empty -> missing_observation_date; unparseable -> invalid_observation_date
--         * its month must equal the event's reference_period month          -> observation_month_mismatch
--         * the same observation month may be released only once per series  -> observation_already_released
--         * the event must exist and still be 'scheduled'                     -> event_not_found / event_not_eligible
--         * title and reference_period follow the observation month (0038 restored)
--       Non-monthly series (weekly FX, SPI, auctions, policy rate) keep today's behaviour: optional observation date, the 180-day
--       stale / 7-day future checks, release of the scheduled row on that date.
--       Concurrency: a transaction-scoped advisory lock keyed on the SERIES serialises releases of one series (see "Locking").
--       Unauthorized callers still get an exception ('unauthorized', 42501), exactly as today.
--
--     sync_event_actual(...) -> boolean   (REPLACED BODY, same signature, owner and grants)
--       Becomes a thin wrapper over the checked function so the application currently in Production gets the same guards without
--       a redeploy. It keeps its historical contract: true = released; false = nothing released; exceptions for unauthorized and for
--       the stale / future / unparseable observation date (the three cases that raised before).
--
-- Locking (why the race is closed)
--   Every release of series S first takes pg_advisory_xact_lock(<namespace>, hashtext(S.id)). The lock is held until the
--   transaction ends, i.e. after the event UPDATE, the successor reconciliation, generate_next_occurrence and the notification
--   trigger have all committed. A second release of S (same event or a different event of the same month) blocks on the lock,
--   then re-reads under READ COMMITTED: it sees the committed 'released' row and refuses (concurrent_duplicate). The duplicate
--   check therefore can never run against a stale snapshot — which a row lock alone does not give, because two DIFFERENT rows of
--   the same month (e.g. the 15 Jan duplicate) do not conflict on FOR UPDATE. Different series hash to different keys and do not
--   wait for each other. Only one advisory lock is taken per call, plus row locks on a single series, so there is no lock-order
--   cycle and no new deadlock path. A hash collision between two series can only make them wait for each other, never skip a check.
--
-- Required before running (checked below)
--   exactly one sync_event_actual overload, (text,text,date,text,text); generate_next_occurrence(uuid,uuid) and
--   check_internal_secret(text,text) exist; check_internal_secret is NULL-safe (0055); economic_events has the columns used.
-- Not done here     no data is changed, no event is released, resumed or corrected, no e-mail is queued. 0064 / 0064b are separate.
-- Order             1. this script   2. deploy the application that calls sync_event_actual_checked (optional: the wrapper already
--                   protects the current application)   3. 0064 historical correction + resume (separate owner decision)
-- Authorization     owner approval, per database. Never `db push`: run this single script.
-- Rollback          0063_release_calendar_guard_v2_rollback.sql (restores the 0049 body, drops the checked function).

begin;
set local lock_timeout = '5s';

do $$
declare
  v_overloads int;
begin
  select count(*) into v_overloads from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'sync_event_actual';
  if v_overloads <> 1 or to_regprocedure('public.sync_event_actual(text, text, date, text, text)') is null then
    raise exception '0063: expected exactly one sync_event_actual(text, text, date, text, text), found % overload(s)', v_overloads;
  end if;
  if to_regprocedure('public.sync_event_actual_checked(text, text, date, text, text)') is not null then
    raise exception '0063: sync_event_actual_checked already exists — this script has been applied';
  end if;
  if to_regprocedure('public.generate_next_occurrence(uuid, uuid)') is null then raise exception '0063: generate_next_occurrence is missing'; end if;
  if to_regprocedure('public.check_internal_secret(text, text)') is null then raise exception '0063: check_internal_secret is missing'; end if;
  if public.check_internal_secret('notification_worker', null) is distinct from false then
    raise exception '0063: check_internal_secret is not NULL-safe: apply 0055 first';
  end if;
  if (select count(*) from information_schema.columns
       where table_schema = 'public' and table_name = 'economic_events'
         and column_name in ('reference_period', 'observation_date', 'title', 'status', 'actual_value', 'previous_value')) <> 6 then
    raise exception '0063: economic_events is missing an expected column';
  end if;
end $$;

create function public.sync_event_actual_checked(
  p_internal_secret text,
  p_series_slug text,
  p_event_date date,
  p_actual_value text,
  p_observation_date text default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_series_id      uuid;
  v_template       text;
  v_monthly        boolean;
  v_obs            date;
  v_obs_month      date;
  v_waited         boolean := false;
  v_event_id       uuid;
  v_event_status   text;
  v_event_ref      date;
  v_new_title      text;
  v_updated        int;
  v_refusal        jsonb;
begin
  if public.check_internal_secret('notification_worker', p_internal_secret) is not true then
    raise exception 'unauthorized' using errcode = '42501';
  end if;

  v_refusal := jsonb_build_object('released', false, 'series_slug', p_series_slug, 'event_date', p_event_date);

  select s.id, s.event_title_template into v_series_id, v_template
    from public.economic_event_series s where s.slug = p_series_slug;
  if v_series_id is null then
    return v_refusal || jsonb_build_object('reason', 'series_not_found');
  end if;
  v_monthly := coalesce(v_template like '%{month}%', false);

  -- Observation date: parse defensively (a bad string is a refusal, not a 500). An empty string counts as missing for a monthly
  -- series and as invalid otherwise (before 0063 ''::date raised for every series).
  if v_monthly and (p_observation_date is null or btrim(p_observation_date) = '') then
    return v_refusal || jsonb_build_object('reason', 'missing_observation_date');
  end if;
  if p_observation_date is not null then
    begin
      v_obs := p_observation_date::date;
    exception when invalid_datetime_format or datetime_field_overflow or invalid_parameter_value then
      return v_refusal || jsonb_build_object('reason', 'invalid_observation_date');
    end;
    if v_obs < (current_date - 180) then
      return v_refusal || jsonb_build_object('reason', 'observation_too_stale', 'observation_date', v_obs);
    end if;
    if v_obs > (current_date + 7) then
      return v_refusal || jsonb_build_object('reason', 'observation_in_future', 'observation_date', v_obs);
    end if;
  end if;

  -- Per-series serialisation (see header). try-then-wait records whether another release of this series was in flight.
  if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtext('public.sync_event_actual'), pg_catalog.hashtext(v_series_id::text)) then
    v_waited := true;
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('public.sync_event_actual'), pg_catalog.hashtext(v_series_id::text));
  end if;

  -- The event on that date (a scheduled row first, if several statuses share the date), row-locked.
  select e.id, e.status, e.reference_period into v_event_id, v_event_status, v_event_ref
    from public.economic_events e
   where e.series_id = v_series_id and e.event_date = p_event_date
   order by (e.status = 'scheduled') desc, e.created_at asc
   limit 1
   for update;

  if v_event_id is null then
    return v_refusal || jsonb_build_object('reason', 'event_not_found');
  end if;
  if v_event_status <> 'scheduled' then
    return v_refusal || jsonb_build_object(
      'reason', case when v_waited and v_event_status = 'released' then 'concurrent_duplicate' else 'event_not_eligible' end,
      'event_status', v_event_status);
  end if;

  if v_monthly then
    v_obs_month := date_trunc('month', v_obs::timestamp)::date;
    if v_event_ref is not null and date_trunc('month', v_event_ref::timestamp)::date <> v_obs_month then
      return v_refusal || jsonb_build_object('reason', 'observation_month_mismatch',
        'expected_period', to_char(v_event_ref, 'YYYY-MM'), 'observation_period', to_char(v_obs_month, 'YYYY-MM'));
    end if;
    if exists (
      select 1 from public.economic_events o
       where o.series_id = v_series_id and o.id <> v_event_id and o.status = 'released'
         and o.observation_date is not null
         and date_trunc('month', o.observation_date::timestamp)::date = v_obs_month
    ) then
      return v_refusal || jsonb_build_object(
        'reason', case when v_waited then 'concurrent_duplicate' else 'observation_already_released' end,
        'observation_period', to_char(v_obs_month, 'YYYY-MM'));
    end if;
    v_new_title := replace(v_template, '{month}', trim(to_char(v_obs_month, 'FMMonth YYYY')));
  end if;

  update public.economic_events
     set actual_value     = p_actual_value,
         status           = 'released',
         data_confidence  = 'confirmed',
         observation_date = coalesce(v_obs, observation_date),
         reference_period = coalesce(v_obs_month, reference_period),
         title            = coalesce(v_new_title, title),
         updated_at       = now()
   where id = v_event_id and status = 'scheduled';
  get diagnostics v_updated = row_count;
  if v_updated <> 1 then
    -- Impossible while the row lock is held; never report success for it.
    raise exception 'sync_event_actual_checked: integrity failure, % rows updated', v_updated using errcode = 'P0001';
  end if;

  -- (0049, unchanged) reconcile the immediate successor's previous_value against the value just released.
  update public.economic_events
     set previous_value = p_actual_value
   where series_id = v_series_id
     and event_date = (select min(x.event_date) from public.economic_events x
                        where x.series_id = v_series_id and x.event_date > p_event_date)
     and previous_value is distinct from p_actual_value;

  perform public.generate_next_occurrence(v_series_id, v_event_id);

  return jsonb_build_object('released', true, 'reason', 'released', 'series_slug', p_series_slug, 'event_date', p_event_date,
    'observation_period', case when v_obs_month is null then null else to_char(v_obs_month, 'YYYY-MM') end);
end;
$$;

revoke all on function public.sync_event_actual_checked(text, text, date, text, text) from public, anon, authenticated, service_role;
-- Same exposure as sync_event_actual today: the server uses the anon key without a session; the worker secret is the gate.
grant execute on function public.sync_event_actual_checked(text, text, date, text, text) to anon;

-- Legacy entry point: same signature, so CREATE OR REPLACE keeps owner and ACL ({postgres=X, anon=X}).
create or replace function public.sync_event_actual(
  p_internal_secret text,
  p_series_slug text,
  p_event_date date,
  p_actual_value text,
  p_observation_date text default null
) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
  v_reason text;
begin
  v_result := public.sync_event_actual_checked(p_internal_secret, p_series_slug, p_event_date, p_actual_value, p_observation_date);
  v_reason := v_result ->> 'reason';
  -- These three raised before 0063; keep raising so existing callers see no behaviour change for them.
  if v_reason = 'invalid_observation_date' then
    raise exception 'observation_date is not a valid date' using errcode = '22007';
  elsif v_reason = 'observation_too_stale' then
    raise exception 'observation_date % is too stale (>180 days before today %)', v_result ->> 'observation_date', current_date;
  elsif v_reason = 'observation_in_future' then
    raise exception 'observation_date % is in the future (>7 days after today %)', v_result ->> 'observation_date', current_date;
  end if;
  return coalesce((v_result ->> 'released')::boolean, false);
end;
$$;

-- Postconditions: ownership, definer, search_path and grants exactly as intended.
do $$
declare
  fn text;
  v_owner text;
begin
  foreach fn in array array['public.sync_event_actual(text, text, date, text, text)',
                            'public.sync_event_actual_checked(text, text, date, text, text)'] loop
    select r.rolname into v_owner from pg_proc p join pg_roles r on r.oid = p.proowner where p.oid = to_regprocedure(fn);
    if v_owner is distinct from 'postgres' and v_owner is distinct from current_user then raise exception '0063: unexpected owner % of %', v_owner, fn; end if;
    if not (select prosecdef from pg_proc where oid = to_regprocedure(fn)) then raise exception '0063: % is not SECURITY DEFINER', fn; end if;
    if (select proconfig from pg_proc where oid = to_regprocedure(fn)) is distinct from array['search_path=""'] then
      raise exception '0063: % has an unexpected search_path', fn;
    end if;
    if not has_function_privilege('anon', fn, 'EXECUTE') then raise exception '0063: anon cannot execute %', fn; end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') and has_function_privilege('authenticated', fn, 'EXECUTE') then
      raise exception '0063: authenticated can execute %', fn;
    end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') and has_function_privilege('service_role', fn, 'EXECUTE') then
      raise exception '0063: service_role can execute %', fn;
    end if;
    if exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                where p.oid = to_regprocedure(fn) and a.grantee = 0) then
      raise exception '0063: PUBLIC holds a privilege on %', fn;
    end if;
  end loop;
end $$;

commit;
