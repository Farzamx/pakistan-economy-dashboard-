-- Rollback of 0065. Safe in any order with the application: without the function, post-release verification falls back to selecting
-- releases by updated_at (and logs that it did). No data is touched.
-- Authorization: owner approval, per database.
begin;
set local lock_timeout = '5s';

drop function if exists public.read_recent_release_times(text, timestamptz);

commit;
