-- LOCAL TEST FIXTURE ONLY. Calendar tables, trigger and functions exactly as defined in Production before 0063
-- (0049 sync_event_actual, generate_next_occurrence, create_missing_scheduled_event, reset_event_to_scheduled,
-- create_notification_job_on_release), plus check_internal_secret (0055) and the function ACLs Production has.
-- Schema only: no rows, no subscriber data, no secrets. Loaded into a throw-away embedded PostgreSQL by the db tests.

do $r$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
end $r$;
grant usage on schema public to anon, authenticated, service_role;

CREATE TABLE public.internal_secrets (
    key text NOT NULL PRIMARY KEY,
    value text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE public.internal_secrets ENABLE ROW LEVEL SECURITY;

-- FUNCTION: check_internal_secret(text, text)
CREATE FUNCTION public.check_internal_secret(p_key text, p_secret text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_value text;
begin
  if p_key is null or p_secret is null then
    return false;
  end if;
  select value into v_value from public.internal_secrets where key = p_key;
  return coalesce(v_value = p_secret, false);
end;
$$;

-- FUNCTION: create_missing_scheduled_event(text, text, date, text, time without time zone, text, text, text, text, date, integer)
CREATE FUNCTION public.create_missing_scheduled_event(p_internal_secret text, p_series_slug text, p_event_date date, p_event_slug text, p_event_time time without time zone, p_title text, p_importance text DEFAULT 'Medium'::text, p_previous_value text DEFAULT NULL::text, p_description text DEFAULT NULL::text, p_reference_period date DEFAULT NULL::date, p_window_days integer DEFAULT 7) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_series_id      uuid;
  v_existing_count int;
  v_existing_slug  text;
  v_inserted       int;
begin
  if not public.check_internal_secret('notification_worker', p_internal_secret) then
    raise exception 'unauthorized';
  end if;

  select id into v_series_id
    from public.economic_event_series
    where slug = p_series_slug;

  if v_series_id is null then
    return jsonb_build_object(
      'created', false,
      'reason', 'series_not_found',
      'series_slug', p_series_slug
    );
  end if;

  -- Check for any existing event within the tolerance window.
  -- "Exists" means either the exact slug or any row for this series
  -- within ±p_window_days — prevents gap-filling from creating a second
  -- event when the expected date shifted slightly (e.g. seed event on
  -- the 10th vs. rolling-calendar event on the 7th for the same month).
  select count(*), min(slug) into v_existing_count, v_existing_slug
    from public.economic_events
    where series_id  = v_series_id
      and event_date between (p_event_date - p_window_days) and (p_event_date + p_window_days);

  if v_existing_count > 0 then
    return jsonb_build_object(
      'created', false,
      'reason', 'event_exists_in_window',
      'existing_slug', v_existing_slug,
      'window_days', p_window_days
    );
  end if;

  insert into public.economic_events (
    series_id, slug, title, event_date, event_time,
    previous_value, forecast_value, actual_value,
    status, importance, data_confidence, description, reference_period
  ) values (
    v_series_id, p_event_slug, p_title, p_event_date, p_event_time,
    p_previous_value, null, null,
    'scheduled', p_importance, 'estimated',
    coalesce(p_description, 'Auto-created by gap detector — missing event recovered by cron.'),
    p_reference_period
  )
  on conflict (slug) do nothing;

  get diagnostics v_inserted = row_count;

  return jsonb_build_object(
    'created', v_inserted > 0,
    'slug', p_event_slug,
    'event_date', p_event_date
  );
end;
$$;

-- FUNCTION: create_notification_job_on_release()
CREATE FUNCTION public.create_notification_job_on_release() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if new.status = 'released' and old.status is distinct from 'released' then
    insert into public.notification_jobs (economic_event_id)
    values (new.id)
    on conflict (economic_event_id) do nothing;
  end if;
  return new;
end;
$$;

-- FUNCTION: generate_next_occurrence(uuid, uuid)
CREATE FUNCTION public.generate_next_occurrence(p_series_id uuid, p_released_event_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_series record;
  v_released record;
  v_next_date date;
  v_next_time time;
  v_next_reference_period date;
  v_official record;
  v_title text;
  v_slug text;
begin
  select * into v_series from public.economic_event_series where id = p_series_id;
  if v_series.id is null or v_series.recurrence_type = 'manual' then
    return jsonb_build_object('generated', false, 'reason', 'no_recurrence_rule');
  end if;

  select * into v_released from public.economic_events where id = p_released_event_id;

  if v_series.recurrence_type = 'weekly' then
    v_next_date := v_released.event_date + 7;
    v_next_time := v_series.default_event_time;
    v_title := v_series.event_title_template;

  elsif v_series.recurrence_type = 'monthly_lag' then
    if v_released.reference_period is null then
      return jsonb_build_object('generated', false, 'reason', 'missing_reference_period');
    end if;
    v_next_reference_period := (v_released.reference_period + interval '1 month')::date;
    -- Last day of v_next_reference_period's month = (that month + 1 month) - 1 day.
    v_next_date := (((v_next_reference_period + interval '1 month')::date) - 1) + v_series.recurrence_lag_days;
    if extract(dow from v_next_date) = 6 then v_next_date := v_next_date + 2;
    elsif extract(dow from v_next_date) = 0 then v_next_date := v_next_date + 1;
    end if;
    v_next_time := v_series.default_event_time;
    v_title := replace(v_series.event_title_template, '{month}', trim(to_char(v_next_reference_period, 'FMMonth YYYY')));

  elsif v_series.recurrence_type = 'official_calendar' then
    select * into v_official from public.economic_event_official_dates
      where series_id = p_series_id and consumed = false and event_date > v_released.event_date
      order by event_date asc limit 1;
    if v_official.id is null then
      return jsonb_build_object('generated', false, 'reason', 'official_calendar_exhausted');
    end if;
    v_next_date := v_official.event_date;
    v_next_time := coalesce(v_official.event_time, v_series.default_event_time);
    v_title := v_series.event_title_template;
  else
    return jsonb_build_object('generated', false, 'reason', 'unknown_recurrence_type');
  end if;

  v_slug := v_series.event_slug_prefix || '-' || to_char(v_next_date, 'YYYY-MM-DD');

  insert into public.economic_events (series_id, slug, title, event_date, event_time, previous_value, forecast_value, actual_value, status, importance, description, source_url, data_confidence, date_time_classification, reference_period)
  values (
    v_series.id, v_slug, v_title, v_next_date, v_next_time,
    v_released.actual_value, null, null, 'scheduled', v_series.default_importance, v_series.description, v_series.source_url,
    'estimated',
    case when v_series.recurrence_type = 'official_calendar' then 'confirmed' else 'estimated' end,
    v_next_reference_period
  )
  on conflict (slug) do nothing;

  if v_series.recurrence_type = 'official_calendar' then
    update public.economic_event_official_dates set consumed = true where id = v_official.id;
  end if;

  return jsonb_build_object('generated', true, 'slug', v_slug, 'event_date', v_next_date);
end;
$$;

-- FUNCTION: reset_event_to_scheduled(text, text, date)
CREATE FUNCTION public.reset_event_to_scheduled(p_internal_secret text, p_series_slug text, p_event_date date) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_updated_count int;
begin
  if not public.check_internal_secret('notification_worker', p_internal_secret) then
    raise exception 'unauthorized';
  end if;

  update public.economic_events
  set actual_value    = null,
      status          = 'scheduled',
      data_confidence = 'estimated',
      updated_at      = now()
  where series_id = (
      select id from public.economic_event_series where slug = p_series_slug
    )
    and event_date = p_event_date
    and status     = 'released';

  get diagnostics v_updated_count = row_count;
  return v_updated_count > 0;
end;
$$;

-- FUNCTION: sync_event_actual(text, text, date, text, text)
CREATE FUNCTION public.sync_event_actual(p_internal_secret text, p_series_slug text, p_event_date date, p_actual_value text, p_observation_date text DEFAULT NULL::text) RETURNS boolean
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

-- TABLE: economic_event_official_dates
CREATE TABLE public.economic_event_official_dates (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    series_id uuid NOT NULL,
    event_date date NOT NULL,
    event_time time without time zone,
    source_url text,
    consumed boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

-- TABLE: economic_event_series
CREATE TABLE public.economic_event_series (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    slug text NOT NULL,
    title text NOT NULL,
    category text NOT NULL,
    default_importance text NOT NULL,
    cadence text NOT NULL,
    source_name text NOT NULL,
    source_url text,
    automation_tier text NOT NULL,
    reliability_score smallint NOT NULL,
    description text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    is_headline boolean DEFAULT false NOT NULL,
    recurrence_type text DEFAULT 'manual'::text NOT NULL,
    recurrence_anchor_weekday smallint,
    recurrence_lag_days smallint,
    default_event_time time without time zone,
    event_slug_prefix text,
    event_title_template text,
    CONSTRAINT economic_event_series_automation_tier_check CHECK ((automation_tier = ANY (ARRAY['automated'::text, 'semi_automated'::text, 'manual'::text]))),
    CONSTRAINT economic_event_series_cadence_check CHECK ((cadence = ANY (ARRAY['weekly'::text, 'monthly'::text, 'quarterly'::text, 'annual'::text, 'irregular'::text]))),
    CONSTRAINT economic_event_series_category_check CHECK ((category = ANY (ARRAY['Inflation'::text, 'Monetary Policy'::text, 'External Sector'::text, 'Fiscal Sector'::text, 'Real Economy'::text, 'Financial Markets'::text, 'Global Events'::text]))),
    CONSTRAINT economic_event_series_default_importance_check CHECK ((default_importance = ANY (ARRAY['High'::text, 'Medium'::text, 'Low'::text]))),
    CONSTRAINT economic_event_series_recurrence_anchor_weekday_check CHECK (((recurrence_anchor_weekday >= 0) AND (recurrence_anchor_weekday <= 6))),
    CONSTRAINT economic_event_series_recurrence_type_check CHECK ((recurrence_type = ANY (ARRAY['weekly'::text, 'monthly_lag'::text, 'official_calendar'::text, 'manual'::text]))),
    CONSTRAINT economic_event_series_reliability_score_check CHECK (((reliability_score >= 1) AND (reliability_score <= 5)))
);

-- TABLE: economic_events
CREATE TABLE public.economic_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    series_id uuid NOT NULL,
    slug text NOT NULL,
    title text NOT NULL,
    event_date date NOT NULL,
    event_time time without time zone,
    previous_value text,
    forecast_value text,
    actual_value text,
    status text DEFAULT 'scheduled'::text NOT NULL,
    importance text NOT NULL,
    description text,
    source_url text,
    data_confidence text DEFAULT 'estimated'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    date_time_classification text DEFAULT 'estimated'::text NOT NULL,
    reference_period date,
    observation_date date,
    CONSTRAINT economic_events_data_confidence_check CHECK ((data_confidence = ANY (ARRAY['confirmed'::text, 'estimated'::text]))),
    CONSTRAINT economic_events_date_time_classification_check CHECK ((date_time_classification = ANY (ARRAY['confirmed'::text, 'official_date_only'::text, 'estimated'::text, 'manual'::text]))),
    CONSTRAINT economic_events_importance_check CHECK ((importance = ANY (ARRAY['High'::text, 'Medium'::text, 'Low'::text]))),
    CONSTRAINT economic_events_status_check CHECK ((status = ANY (ARRAY['scheduled'::text, 'released'::text, 'postponed'::text, 'cancelled'::text])))
);

-- TABLE: notification_jobs
CREATE TABLE public.notification_jobs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    economic_event_id uuid NOT NULL,
    status text DEFAULT 'queued'::text NOT NULL,
    started_at timestamp with time zone,
    last_attempted_at timestamp with time zone,
    completed_at timestamp with time zone,
    emails_total integer DEFAULT 0 NOT NULL,
    emails_sent integer DEFAULT 0 NOT NULL,
    emails_failed integer DEFAULT 0 NOT NULL,
    retry_count integer DEFAULT 0 NOT NULL,
    error_message text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT notification_jobs_status_check CHECK ((status = ANY (ARRAY['queued'::text, 'processing'::text, 'completed'::text, 'failed'::text, 'partial'::text])))
);

-- CONSTRAINT: economic_event_official_dates economic_event_official_dates_pkey
ALTER TABLE ONLY public.economic_event_official_dates
    ADD CONSTRAINT economic_event_official_dates_pkey PRIMARY KEY (id);

-- CONSTRAINT: economic_event_official_dates economic_event_official_dates_series_id_event_date_key
ALTER TABLE ONLY public.economic_event_official_dates
    ADD CONSTRAINT economic_event_official_dates_series_id_event_date_key UNIQUE (series_id, event_date);

-- CONSTRAINT: economic_event_series economic_event_series_pkey
ALTER TABLE ONLY public.economic_event_series
    ADD CONSTRAINT economic_event_series_pkey PRIMARY KEY (id);

-- CONSTRAINT: economic_event_series economic_event_series_slug_key
ALTER TABLE ONLY public.economic_event_series
    ADD CONSTRAINT economic_event_series_slug_key UNIQUE (slug);

-- CONSTRAINT: economic_events economic_events_pkey
ALTER TABLE ONLY public.economic_events
    ADD CONSTRAINT economic_events_pkey PRIMARY KEY (id);

-- CONSTRAINT: economic_events economic_events_slug_key
ALTER TABLE ONLY public.economic_events
    ADD CONSTRAINT economic_events_slug_key UNIQUE (slug);

-- CONSTRAINT: notification_jobs notification_jobs_economic_event_id_key
ALTER TABLE ONLY public.notification_jobs
    ADD CONSTRAINT notification_jobs_economic_event_id_key UNIQUE (economic_event_id);

-- CONSTRAINT: notification_jobs notification_jobs_pkey
ALTER TABLE ONLY public.notification_jobs
    ADD CONSTRAINT notification_jobs_pkey PRIMARY KEY (id);

-- INDEX: economic_events_canonical_idx
CREATE INDEX economic_events_canonical_idx ON public.economic_events USING btree (series_id, status, observation_date DESC) WHERE (status = 'released'::text);

-- INDEX: economic_events_date_idx
CREATE INDEX economic_events_date_idx ON public.economic_events USING btree (event_date);

-- INDEX: economic_events_series_idx
CREATE INDEX economic_events_series_idx ON public.economic_events USING btree (series_id);

-- INDEX: notification_jobs_status_idx
CREATE INDEX notification_jobs_status_idx ON public.notification_jobs USING btree (status);

-- TRIGGER: economic_events trg_create_notification_job
CREATE TRIGGER trg_create_notification_job AFTER UPDATE ON public.economic_events FOR EACH ROW EXECUTE FUNCTION public.create_notification_job_on_release();

-- FK CONSTRAINT: economic_event_official_dates economic_event_official_dates_series_id_fkey
ALTER TABLE ONLY public.economic_event_official_dates
    ADD CONSTRAINT economic_event_official_dates_series_id_fkey FOREIGN KEY (series_id) REFERENCES public.economic_event_series(id) ON DELETE CASCADE;

-- FK CONSTRAINT: economic_events economic_events_series_id_fkey
ALTER TABLE ONLY public.economic_events
    ADD CONSTRAINT economic_events_series_id_fkey FOREIGN KEY (series_id) REFERENCES public.economic_event_series(id) ON DELETE CASCADE;

-- FK CONSTRAINT: notification_jobs notification_jobs_economic_event_id_fkey
ALTER TABLE ONLY public.notification_jobs
    ADD CONSTRAINT notification_jobs_economic_event_id_fkey FOREIGN KEY (economic_event_id) REFERENCES public.economic_events(id) ON DELETE CASCADE;

-- Production function ACLs (backup 9 Dec 2026)
REVOKE ALL ON FUNCTION public.check_internal_secret(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_missing_scheduled_event(text, text, date, text, time without time zone, text, text, text, text, date, integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.create_missing_scheduled_event(text, text, date, text, time without time zone, text, text, text, text, date, integer) TO anon;
REVOKE ALL ON FUNCTION public.generate_next_occurrence(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reset_event_to_scheduled(text, text, date) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sync_event_actual(text, text, date, text, text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.sync_event_actual(text, text, date, text, text) TO anon;
REVOKE ALL ON FUNCTION public.create_notification_job_on_release() FROM PUBLIC;

-- Tables: Production has legacy GRANT ALL to the API roles, with RLS (SELECT-only policy) as the barrier.
ALTER TABLE public.economic_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.economic_event_series ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Public read events" ON public.economic_events FOR SELECT USING (true);
CREATE POLICY "Public read series" ON public.economic_event_series FOR SELECT USING (true);
GRANT ALL ON public.economic_events, public.economic_event_series, public.notification_jobs, public.economic_event_official_dates TO anon, authenticated, service_role;
