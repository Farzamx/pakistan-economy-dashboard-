-- 0065: server-only reader of WHEN each calendar event was released. ADDITIVE. One script.
--
-- Purpose
--   Post-release verification (src/lib/economicCalendar/automation/postReleaseVerification.ts) re-checks every event released in the last
--   48 hours. It used to find them by economic_events.updated_at, which moves on ANY edit: a retitle, a date correction or a metadata repair
--   of an event released weeks ago made it look newly released and re-ran the checks against it. economic_events has no release-time column.
--   The release transition itself is recorded, exactly once, by the 0007 trigger create_notification_job_on_release(): when status becomes
--   'released' it inserts notification_jobs(economic_event_id) (one row per event, `on conflict do nothing`), so notification_jobs.created_at
--   is the moment of release and is never touched by later edits of the event.
--
--   notification_jobs has row level security with no policies, so the anon-key server client cannot read it. This function returns only
--   (event id, release time) pairs for releases at or after p_since, and only to a caller holding the notification worker secret — the same
--   guard as the 0062a readers. No other column of notification_jobs is exposed.
--
--     read_recent_release_times(secret, since) -> (economic_event_id uuid, released_at timestamptz), newest first, at most 500 rows
--
-- Without this function the application falls back to the old updated_at selection (and logs that it did), so it is safe to deploy the
-- application before or after this script.
--
-- Required before running (checked below)   notification_jobs and check_internal_secret exist; 0055 applied (NULL-safe helper).
-- Authorization                             owner approval, per database. Never `db push`: run this single script.
-- Rollback                                  0065_read_recent_release_times_rollback.sql (the application then falls back by itself).

begin;
set local lock_timeout = '5s';

do $$
begin
  if to_regclass('public.notification_jobs') is null then raise exception '0065: notification_jobs is missing'; end if;
  if to_regprocedure('public.check_internal_secret(text, text)') is null then raise exception '0065: check_internal_secret is missing'; end if;
  if public.check_internal_secret('notification_worker', null) is distinct from false then
    raise exception '0065: check_internal_secret is not NULL-safe: apply 0055 first';
  end if;
end $$;

create or replace function public.read_recent_release_times(p_internal_secret text, p_since timestamptz)
returns table(economic_event_id uuid, released_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if public.check_internal_secret('notification_worker', p_internal_secret) is not true then
    raise exception 'unauthorized' using errcode = '42501';
  end if;
  if p_since is null then
    raise exception 'p_since is required' using errcode = '22004';
  end if;
  return query
    select j.economic_event_id, j.created_at
    from public.notification_jobs j
    where j.created_at >= p_since
    order by j.created_at desc
    limit 500;
end;
$$;

revoke all on function public.read_recent_release_times(text, timestamptz) from public, anon, authenticated, service_role;
-- The app server calls with the anon key and no session; the secret is what authorizes it (same as 0060a / 0062a).
grant execute on function public.read_recent_release_times(text, timestamptz) to anon;

do $$
declare
  fn regprocedure := 'public.read_recent_release_times(text, timestamptz)'::regprocedure;
begin
  if not has_function_privilege('anon', fn, 'EXECUTE') then raise exception '0065: anon cannot execute %', fn; end if;
  if has_function_privilege('authenticated', fn, 'EXECUTE') or has_function_privilege('service_role', fn, 'EXECUTE') then
    raise exception '0065: % is executable by authenticated or service_role', fn;
  end if;
  if exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where p.oid = fn and a.grantee = 0) then
    raise exception '0065: PUBLIC holds a privilege on %', fn;
  end if;
end $$;

commit;
