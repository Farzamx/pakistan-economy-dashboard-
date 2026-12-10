-- Rollback of 0063 v2: restores sync_event_actual to its 0049 body (the definition in Production before 0063) and drops
-- sync_event_actual_checked.
--
-- Run ONLY after the application that calls sync_event_actual_checked has been rolled back (otherwise every release falls back
-- to the legacy RPC through the helper's compatibility path, which is safe but loses the structured reasons).
-- WARNING: this removes the database guard. While rolled back, a wrong application lag can again release a mislabelled or
-- duplicate monthly event — keep the affected events paused (status 'postponed') until 0063 is re-applied.
-- No data is changed. CREATE OR REPLACE keeps the owner and ACL of sync_event_actual.

begin;
set local lock_timeout = '5s';

do $$
begin
  if to_regprocedure('public.sync_event_actual(text, text, date, text, text)') is null then
    raise exception '0063 rollback: sync_event_actual(text, text, date, text, text) is missing';
  end if;
end $$;

CREATE OR REPLACE FUNCTION public.sync_event_actual(p_internal_secret text, p_series_slug text, p_event_date date, p_actual_value text, p_observation_date text DEFAULT NULL::text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_series_id  uuid;
  v_event_id   uuid;
  v_updated_count int;
BEGIN
  IF NOT public.check_internal_secret('notification_worker', p_internal_secret) THEN
    RAISE EXCEPTION 'unauthorized';
  END IF;

  IF p_observation_date IS NOT NULL THEN
    IF p_observation_date::date < (current_date - INTERVAL '180 days') THEN
      RAISE EXCEPTION 'observation_date % is too stale (>180 days before today %)',
        p_observation_date, current_date;
    END IF;
    IF p_observation_date::date > (current_date + INTERVAL '7 days') THEN
      RAISE EXCEPTION 'observation_date % is in the future (>7 days after today %)',
        p_observation_date, current_date;
    END IF;
  END IF;

  SELECT id INTO v_series_id
  FROM public.economic_event_series
  WHERE slug = p_series_slug;

  UPDATE public.economic_events
  SET actual_value     = p_actual_value,
      status           = 'released',
      data_confidence  = 'confirmed',
      observation_date = COALESCE(p_observation_date::date, observation_date),
      updated_at       = now()
  WHERE series_id = v_series_id
    AND event_date = p_event_date
    AND status     = 'scheduled'
  RETURNING id INTO v_event_id;

  GET DIAGNOSTICS v_updated_count = ROW_COUNT;

  IF v_updated_count > 0 THEN
    -- Reconcile the immediate successor's previous_value against the value
    -- that was JUST released — closes the drift class this migration's
    -- backfill (above) fixes retroactively. Normally a no-op (the successor
    -- doesn't exist yet, and generate_next_occurrence() below creates it
    -- with the correct value); only has an effect when a successor was
    -- already pre-created and this release corrects a previously-wrong
    -- actual_value (e.g. after reset_event_to_scheduled + re-release).
    UPDATE public.economic_events
    SET previous_value = p_actual_value
    WHERE series_id = v_series_id
      AND event_date = (
        SELECT MIN(event_date) FROM public.economic_events
        WHERE series_id = v_series_id AND event_date > p_event_date
      )
      AND previous_value IS DISTINCT FROM p_actual_value;

    PERFORM public.generate_next_occurrence(v_series_id, v_event_id);
  END IF;

  RETURN v_updated_count > 0;
END;
$$;

drop function if exists public.sync_event_actual_checked(text, text, date, text, text);

do $$
begin
  if to_regprocedure('public.sync_event_actual_checked(text, text, date, text, text)') is not null then
    raise exception '0063 rollback: sync_event_actual_checked still exists';
  end if;
  if (select proconfig from pg_proc where oid = to_regprocedure('public.sync_event_actual(text, text, date, text, text)'))
       is distinct from array['search_path=public'] then
    raise exception '0063 rollback: unexpected search_path on sync_event_actual';
  end if;
  if not has_function_privilege('anon', 'public.sync_event_actual(text, text, date, text, text)', 'EXECUTE') then
    raise exception '0063 rollback: anon lost EXECUTE on sync_event_actual';
  end if;
end $$;

commit;
