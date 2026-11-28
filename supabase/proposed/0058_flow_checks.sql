-- Guest and member table-access checks for 0058 (run BEFORE and AFTER applying it; results must match except the removed write/TRUNCATE
-- privileges). ONE transaction, ROLLED BACK at the end; synthetic identities only; no row is returned, only booleans and counts.
begin;
create temp table r (check_name text, outcome text);
grant insert, select on r to anon, authenticated;

-- guest (anon, no session): public reads work; private tables return no rows; writes are refused (by privilege or by row level security)
set local role anon;
do $$
declare n int; v text;
begin
  select count(*) into n from public.economic_events;                 insert into r values ('guest: read economic_events', case when n >= 0 then 'OK' end);
  select count(*) into n from public.economic_event_series;           insert into r values ('guest: read economic_event_series', case when n >= 0 then 'OK' end);
  begin select count(*) into n from public.subscribers; v := 'rows visible: ' || n; exception when others then v := 'refused ' || sqlstate; end;
  insert into r values ('guest: read subscribers (must be 0 rows or refused)', v);
  begin select count(*) into n from public.internal_secrets; v := 'rows visible: ' || n; exception when others then v := 'refused ' || sqlstate; end;
  insert into r values ('guest: read internal_secrets (must be 0 rows or refused)', v);
  begin insert into public.economic_events (series_id, slug, title, event_date, importance) values (gen_random_uuid(), 'x', 'x', current_date, 'Low'); v := 'INSERTED';
  exception when others then v := 'refused ' || sqlstate; end;
  insert into r values ('guest: insert economic_events (must be refused)', v);
  begin update public.user_preferences set updated_at = now(); v := 'update ran'; exception when others then v := 'refused ' || sqlstate; end;
  insert into r values ('guest: update user_preferences (must be refused or 0 rows)', v);
end $$;
reset role;
insert into r select 'guest: holds TRUNCATE on subscribers (should be false after 0058)', has_table_privilege('anon', 'public.subscribers', 'TRUNCATE')::text;

-- member (authenticated, synthetic user id): own-row access to the four user tables; nothing else
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
do $$
declare n int; v text;
begin
  select count(*) into n from public.user_preferences;                insert into r values ('member: read own user_preferences', 'OK (' || n || ' rows)');
  select count(*) into n from public.user_economic_profile;           insert into r values ('member: read own user_economic_profile', 'OK (' || n || ' rows)');
  select count(*) into n from public.calculation_snapshots;           insert into r values ('member: read own calculation_snapshots', 'OK (' || n || ' rows)');
  select count(*) into n from public.profile_history;                 insert into r values ('member: read own profile_history', 'OK (' || n || ' rows)');
  begin insert into public.user_preferences (user_id) values (auth.uid()); v := 'privilege OK (row inserted)';
  exception when others then v := case when sqlstate = '42501' then 'REFUSED 42501 (privilege)' else 'privilege OK (' || sqlstate || ': later constraint)' end; end;
  insert into r values ('member: insert own user_preferences (privilege must be OK)', v);
  begin select count(*) into n from public.subscribers; v := 'rows visible: ' || n; exception when others then v := 'refused ' || sqlstate; end;
  insert into r values ('member: read subscribers (must be 0 rows or refused)', v);
end $$;
reset role;
insert into r select 'member: holds TRUNCATE on subscribers (should be false after 0058)', has_table_privilege('authenticated', 'public.subscribers', 'TRUNCATE')::text;

select json_agg(json_build_object('check', check_name, 'outcome', outcome)) as results from r;
rollback;
