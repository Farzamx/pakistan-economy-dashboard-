-- 0063c (PROPOSED — NOT APPLIED ANYWHERE): bounded wait on the per-series release lock -> 'lock_busy' refusal.
--
-- Why (demonstrated incompatibility, Patch v3, 10 Dec 2026)
--   0063 v2 waits for the per-series advisory lock without a bound of its own. The application calls it with the anon key, whose
--   statement_timeout is 3 s on Staging and Production, while the authenticator role's lock_timeout is 8 s. A wait longer than
--   3 s therefore always ends as SQLSTATE 57014 "canceling statement due to statement timeout" — the same error a slow query gives.
--   The application cannot tell contention from a database timeout, so Patch v3 correctly reports it as a database timeout (a
--   failed run). With this change the function itself stops waiting after 1.5 s and returns {"released": false, "reason":
--   "lock_busy"}; Patch v3 already maps that answer to the distinct 'skipped-lock-busy' status (deferred, next run retries).
--
-- What changes
--   Only the lock-acquisition block of sync_event_actual_checked (see the DB test, which diffs pg_get_functiondef against v2):
--   the blocking pg_advisory_xact_lock runs with a transaction-local lock_timeout of 1.5 s, the previous value is restored, and
--   lock_not_available (55P03) becomes the refusal. Every other check, the release UPDATE, successor previous_value,
--   generate_next_occurrence, the concurrent_duplicate semantics, owner, SECURITY DEFINER, search_path and grants are unchanged.
--   The legacy wrapper sync_event_actual is not changed: a lock_busy refusal is "false" to it (nothing released), never a raise.
--
-- Not done here     no data change, no release, no e-mail. Does not touch 0064 / 0064b.
-- Order             after 0063 v2; independent of the application deploy (Patch v3 understands both answers).
-- Authorization     owner approval, per database. Never `db push`: run this single script. Back up first.
-- Rollback          0063c_release_lock_busy_rollback.sql (restores the exact 0063 v2 body).

begin;
set local lock_timeout = '5s';

do $$
declare
  v_def text;
begin
  if to_regprocedure('public.sync_event_actual_checked(text, text, date, text, text)') is null then
    raise exception '0063c: sync_event_actual_checked is missing — apply 0063 v2 first';
  end if;
  v_def := pg_get_functiondef(to_regprocedure('public.sync_event_actual_checked(text, text, date, text, text)'));
  if position('''lock_busy''' in v_def) > 0 then
    raise exception '0063c: already applied (the function already returns lock_busy)';
  end if;
  -- The live body must be exactly the 0063 v2 body that Production and Staging run (md5 of prosrc, verified 9 Dec 2026).
  -- (The replace() only normalises the local test harness's clock function; it is a no-op on a real database.)
  if (select md5(replace(p.prosrc, 'public._test_today()', 'current' || '_date')) from pg_proc p
       where p.oid = to_regprocedure('public.sync_event_actual_checked(text, text, date, text, text)'))
     is distinct from 'f945d749fc59dc6386f5acbc636d0845' then
    raise exception '0063c: sync_event_actual_checked is not the expected 0063 v2 body — stop and investigate';
  end if;
end $$;

create or replace function public.sync_event_actual_checked(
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
  v_lock_timeout   text;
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
    -- 0063c: bounded wait. 1.5 s is well inside the API role's statement_timeout (3 s for anon), so contention ends as a
    -- 'lock_busy' refusal (nothing written; the next scheduled run retries) instead of a generic statement timeout.
    v_lock_timeout := pg_catalog.current_setting('lock_timeout');
    perform pg_catalog.set_config('lock_timeout', '1500ms', true);
    begin
      perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('public.sync_event_actual'), pg_catalog.hashtext(v_series_id::text));
    exception when lock_not_available then
      perform pg_catalog.set_config('lock_timeout', v_lock_timeout, true);
      return v_refusal || jsonb_build_object('reason', 'lock_busy');
    end;
    perform pg_catalog.set_config('lock_timeout', v_lock_timeout, true);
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

-- Postconditions: ownership, definer, search_path and grants exactly as intended.
do $$
declare
  fn text;
  v_owner text;
begin
  if (select md5(replace(p.prosrc, 'public._test_today()', 'current' || '_date')) from pg_proc p
       where p.oid = to_regprocedure('public.sync_event_actual_checked(text, text, date, text, text)'))
     is distinct from 'e1eea27d10d5bdc5276eb6ae1210b17a' then
    raise exception '0063c: the new body is not the reviewed 0063c body';
  end if;
  foreach fn in array array['public.sync_event_actual(text, text, date, text, text)',
                            'public.sync_event_actual_checked(text, text, date, text, text)'] loop
    select r.rolname into v_owner from pg_proc p join pg_roles r on r.oid = p.proowner where p.oid = to_regprocedure(fn);
    if v_owner is distinct from 'postgres' and v_owner is distinct from current_user then raise exception '0063c: unexpected owner % of %', v_owner, fn; end if;
    if not (select prosecdef from pg_proc where oid = to_regprocedure(fn)) then raise exception '0063c: % is not SECURITY DEFINER', fn; end if;
    if (select proconfig from pg_proc where oid = to_regprocedure(fn)) is distinct from array['search_path=""'] then
      raise exception '0063c: % has an unexpected search_path', fn;
    end if;
    if not has_function_privilege('anon', fn, 'EXECUTE') then raise exception '0063c: anon cannot execute %', fn; end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') and has_function_privilege('authenticated', fn, 'EXECUTE') then
      raise exception '0063c: authenticated can execute %', fn;
    end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') and has_function_privilege('service_role', fn, 'EXECUTE') then
      raise exception '0063c: service_role can execute %', fn;
    end if;
    if exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                where p.oid = to_regprocedure(fn) and a.grantee = 0) then
      raise exception '0063c: PUBLIC holds a privilege on %', fn;
    end if;
  end loop;
end $$;

commit;
