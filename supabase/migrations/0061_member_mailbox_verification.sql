-- Migration 0061: opt-in mailbox verification for existing members, established by PEIC's own password-reset flow.
--
-- Why: the Google account-linking guard (src/app/auth/callback/route.ts) refuses Google sign-in for an account whose e-mail identity was never verified
-- (pre-registration takeover). Existing members were auto-confirmed while "Confirm email" was off, so Supabase's identity-level email_verified flag is false
-- for them and no supported Supabase operation sets it later. A password reset completed through PEIC's own "Forgot password" page proves control of the
-- mailbox NOW and replaces any password a pre-registrant set (Supabase also ends every other session of the account). This migration records that proof in a
-- place members cannot touch, so the guard can accept it in place of the identity flag.
--
-- Flow (src/app/auth/actions.ts updatePassword, server side, with the member's own reset session):
--   1. peic_begin_mailbox_verification(secret)    BEFORE the password change: checks the session is a fresh PEIC recovery session and the account has no
--                                                  foothold; stores a fingerprint of the CURRENT password hash for this session.
--   2. supabase.auth.updateUser({ password })     Supabase replaces the password and ends every other session.
--   3. peic_confirm_mailbox_verification(secret)  AFTER it: repeats every check, requires the step-1 row for THIS session, requires the password hash to differ
--                                                  from the fingerprint (proof, in the database, that the password really changed), requires that no other
--                                                  session survives; then records (user, current address).
--   4. global sign-out (unchanged).
--
-- Objects (all new; nothing existing is altered):
--   * schema peic_private: not exposed through the Data API; no USAGE for anon / authenticated / service_role.
--   * peic_private.member_mailbox_verifications   one row per user (user, normalised address, time, revoked_at).
--   * peic_private.mailbox_verification_attempts  short-lived step-1 rows (session id, password-hash fingerprint); deleted by step 3 or after 1 hour.
--   * peic_private.recovery_context()             shared checks; not executable by any API role.
--   * public.peic_begin_mailbox_verification(text), public.peic_confirm_mailbox_verification(text), public.peic_mailbox_verified(text)
--       SECURITY DEFINER, search_path '', EXECUTE for authenticated only. Each refuses a missing, empty or wrong secret first.
--   The secret is the existing 'notification_worker' entry checked by public.check_internal_secret (NULL-safe since 0055); the app holds it only in the
--   server environment (NOTIFICATION_WORKER_SECRET). No secret value appears in this file.
--
-- Nothing an API caller sends is trusted except the secret: user, session, address, method and times come from the JWT PostgREST verified and from the
-- auth tables. user_metadata / app_metadata are never read.
--
-- Members who never reset their password are unaffected: no row exists for them and password login is unchanged. No existing row of any table is changed.
-- Production has no migration-history table: apply with `supabase db query --remote=<ref> -f <this file>`; NEVER `supabase db push`.
--
-- Rollback (safe at any time; the app treats a missing function as "not verified", so the Google guard refuses exactly as before 0061):
--   begin;
--   drop function if exists public.peic_mailbox_verified(text);
--   drop function if exists public.peic_confirm_mailbox_verification(text);
--   drop function if exists public.peic_begin_mailbox_verification(text);
--   drop function if exists peic_private.recovery_context();
--   drop table if exists peic_private.mailbox_verification_attempts;
--   drop table if exists peic_private.member_mailbox_verifications;
--   drop schema if exists peic_private;
--   commit;
-- Revoking one member's verification (owner action):
--   update peic_private.member_mailbox_verifications set revoked_at = now() where user_id = '<uuid>';

begin;
set local lock_timeout = '5s';

create schema if not exists peic_private;

create table if not exists peic_private.member_mailbox_verifications (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  email       text not null check (email = lower(btrim(email)) and email <> ''),
  verified_at timestamptz not null default now(),
  method      text not null default 'password-recovery' check (method = 'password-recovery'),
  revoked_at  timestamptz
);

create table if not exists peic_private.mailbox_verification_attempts (
  session_id    uuid primary key,
  user_id       uuid not null references auth.users(id) on delete cascade,
  password_fp   text not null,
  created_at    timestamptz not null default now()
);

-- privileges: none (private schema peic_private: no API role may touch these tables; only the SECURITY DEFINER functions below read and write them)
-- RLS on with no policy: even a future accidental grant exposes no row. (Not FORCE: the table owner, i.e. the SECURITY DEFINER functions, must work.)
alter table peic_private.member_mailbox_verifications enable row level security;
alter table peic_private.mailbox_verification_attempts enable row level security;

-- Shared checks. Status codes (fixed text, never user data):
--   ok, no-session, not-recovery, stale, account-state, pending-email, phone, mfa, identities
create or replace function peic_private.recovery_context(out o_code text, out o_uid uuid, out o_sid uuid, out o_email text)
language plpgsql
stable
set search_path = ''
as $$
declare
  v_claims  jsonb;
  v_sess_at timestamptz;
  v_methods text[];
  v_rec_at  timestamptz;
  v_user    record;
begin
  o_code := 'no-session';
  -- Identity and session come only from the JWT PostgREST verified (signed by Supabase Auth).
  begin
    v_claims := auth.jwt();
    o_uid := nullif(v_claims->>'sub', '')::uuid;
    o_sid := nullif(v_claims->>'session_id', '')::uuid;
  exception when others then
    o_uid := null; o_sid := null;
    return;
  end;
  if v_claims is null or o_uid is null or o_sid is null or coalesce(v_claims->>'role', '') <> 'authenticated' then
    o_uid := null; o_sid := null;
    return;
  end if;

  select s.created_at into v_sess_at from auth.sessions s where s.id = o_sid and s.user_id = o_uid;
  if not found then
    return;
  end if;

  -- PEIC's PKCE reset flow records exactly one method, 'recovery'. Password, OAuth, magic link and admin-generated links record others ('otp' for the last two).
  -- A token refresh keeps the original row, so the original time is what is checked below.
  select array_agg(distinct a.authentication_method order by a.authentication_method),
         min(a.created_at) filter (where a.authentication_method = 'recovery')
    into v_methods, v_rec_at
    from auth.mfa_amr_claims a where a.session_id = o_sid;
  if v_methods is distinct from array['recovery']::text[]
     or not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(v_claims->'amr') = 'array' then v_claims->'amr' else '[]'::jsonb end) e
                    where e->>'method' = 'recovery') then
    o_code := 'not-recovery';
    return;
  end if;
  if v_rec_at is null or v_rec_at < now() - interval '15 minutes' or v_sess_at < now() - interval '15 minutes'
     or v_rec_at > now() + interval '1 minute' or v_sess_at > now() + interval '1 minute' then
    o_code := 'stale';
    return;
  end if;

  select u.email, u.phone, u.email_change, u.email_change_token_new, u.email_change_token_current, u.deleted_at, u.is_anonymous, u.banned_until
    into v_user from auth.users u where u.id = o_uid;
  if not found then
    return;
  end if;
  o_email := lower(btrim(coalesce(v_user.email, '')));
  if o_email = '' or v_user.deleted_at is not null or coalesce(v_user.is_anonymous, false)
     or (v_user.banned_until is not null and v_user.banned_until > now())
     or lower(btrim(coalesce(v_claims->>'email', ''))) <> o_email then
    o_code := 'account-state';
    return;
  end if;
  if coalesce(v_user.email_change, '') <> '' or coalesce(v_user.email_change_token_new, '') <> '' or coalesce(v_user.email_change_token_current, '') <> '' then
    o_code := 'pending-email';
    return;
  end if;
  if coalesce(v_user.phone, '') <> '' or exists (select 1 from auth.identities i where i.user_id = o_uid and i.provider = 'phone') then
    o_code := 'phone';
    return;
  end if;
  if exists (select 1 from auth.mfa_factors f where f.user_id = o_uid) then
    o_code := 'mfa';
    return;
  end if;
  if not exists (select 1 from auth.identities i where i.user_id = o_uid)
     or exists (select 1 from auth.identities i where i.user_id = o_uid
                and (i.provider not in ('email', 'google') or lower(btrim(coalesce(i.identity_data->>'email', ''))) <> o_email)) then
    o_code := 'identities';
    return;
  end if;
  o_code := 'ok';
end;
$$;

-- Step 1 (before the password change). Returns 'ready' or a status code; 'denied' for a missing, empty or wrong secret.
create or replace function public.peic_begin_mailbox_verification(p_internal_secret text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  c  record;
  fp text;
begin
  if p_internal_secret is null or btrim(p_internal_secret) = ''
     or public.check_internal_secret('notification_worker', p_internal_secret) is not true then
    return 'denied';
  end if;
  select * into c from peic_private.recovery_context();
  if c.o_code <> 'ok' then
    return c.o_code;
  end if;
  select md5(coalesce(u.encrypted_password, '')) into fp from auth.users u where u.id = c.o_uid;
  delete from peic_private.mailbox_verification_attempts where created_at < now() - interval '1 hour';
  insert into peic_private.mailbox_verification_attempts (session_id, user_id, password_fp, created_at)
  values (c.o_sid, c.o_uid, fp, now())
  on conflict (session_id) do update set password_fp = excluded.password_fp, created_at = excluded.created_at
    where peic_private.mailbox_verification_attempts.user_id = excluded.user_id;
  return 'ready';
end;
$$;

-- Step 3 (after the password change). Status codes: verified, already-verified, denied, no-attempt, password-unchanged, other-sessions, or a
-- recovery_context code. Writes a verification row only on 'verified'.
create or replace function public.peic_confirm_mailbox_verification(p_internal_secret text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  c        record;
  a        record;
  fp       text;
  existing record;
begin
  if p_internal_secret is null or btrim(p_internal_secret) = ''
     or public.check_internal_secret('notification_worker', p_internal_secret) is not true then
    return 'denied';
  end if;
  select * into c from peic_private.recovery_context();
  if c.o_code <> 'ok' then
    return c.o_code;
  end if;
  select t.password_fp, t.created_at into a
    from peic_private.mailbox_verification_attempts t where t.session_id = c.o_sid and t.user_id = c.o_uid;
  if not found or a.created_at < now() - interval '15 minutes' then
    return 'no-attempt';
  end if;
  select md5(coalesce(u.encrypted_password, '')) into fp from auth.users u where u.id = c.o_uid;
  if fp is null or fp = a.password_fp then
    return 'password-unchanged';
  end if;
  -- A password change in a recovery session makes Supabase end every other session of the account (a pre-registrant's included). A survivor: refuse.
  if exists (select 1 from auth.sessions s where s.user_id = c.o_uid and s.id <> c.o_sid) then
    return 'other-sessions';
  end if;

  delete from peic_private.mailbox_verification_attempts where session_id = c.o_sid;
  select m.email, m.revoked_at into existing from peic_private.member_mailbox_verifications m where m.user_id = c.o_uid;
  if found and existing.email = c.o_email and existing.revoked_at is null then
    return 'already-verified';
  end if;
  insert into peic_private.member_mailbox_verifications as m (user_id, email, verified_at, method, revoked_at)
  values (c.o_uid, c.o_email, now(), 'password-recovery', null)
  on conflict (user_id) do update set email = excluded.email, verified_at = excluded.verified_at, method = excluded.method, revoked_at = null;
  return 'verified';
end;
$$;

-- True only for the signed-in user, when a non-revoked record exists for the account's CURRENT address and no e-mail change is pending.
-- An e-mail change therefore invalidates the record without any trigger on auth.users.
create or replace function public.peic_mailbox_verified(p_internal_secret text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
begin
  if p_internal_secret is null or btrim(p_internal_secret) = ''
     or public.check_internal_secret('notification_worker', p_internal_secret) is not true then
    return false;
  end if;
  begin
    v_uid := auth.uid();
  exception when others then
    return false;
  end;
  if v_uid is null or coalesce(auth.jwt()->>'role', '') <> 'authenticated' then
    return false;
  end if;
  return exists (
    select 1
      from peic_private.member_mailbox_verifications m
      join auth.users u on u.id = m.user_id
     where m.user_id = v_uid
       and m.revoked_at is null
       and u.deleted_at is null
       and m.email = lower(btrim(coalesce(u.email, '')))
       and coalesce(u.email_change, '') = ''
       and coalesce(u.email_change_token_new, '') = ''
  );
end;
$$;

-- The schema, tables and helper are unreachable for every API role (explicit revokes, whatever a project's default privileges hand out); the three entry
-- points are executable by authenticated only.
revoke all on schema peic_private from public, anon, authenticated, service_role;
revoke all on table peic_private.member_mailbox_verifications from public, anon, authenticated, service_role;
revoke all on table peic_private.mailbox_verification_attempts from public, anon, authenticated, service_role;
revoke all on function peic_private.recovery_context() from public, anon, authenticated, service_role;
revoke all on function public.peic_begin_mailbox_verification(text) from public, anon, authenticated, service_role;
revoke all on function public.peic_confirm_mailbox_verification(text) from public, anon, authenticated, service_role;
revoke all on function public.peic_mailbox_verified(text) from public, anon, authenticated, service_role;
grant execute on function public.peic_begin_mailbox_verification(text) to authenticated;
grant execute on function public.peic_confirm_mailbox_verification(text) to authenticated;
grant execute on function public.peic_mailbox_verified(text) to authenticated;

-- Post-conditions: fail the whole transaction if any privilege is wider than intended or a bad secret is accepted.
do $$
declare
  f text;
  r text;
begin
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if has_schema_privilege(r, 'peic_private', 'USAGE')
       or has_table_privilege(r, 'peic_private.member_mailbox_verifications', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
       or has_table_privilege(r, 'peic_private.mailbox_verification_attempts', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
       or has_function_privilege(r, 'peic_private.recovery_context()', 'EXECUTE') then
      raise exception '0061: peic_private objects must not be reachable by %', r;
    end if;
  end loop;
  foreach f in array array['public.peic_begin_mailbox_verification(text)', 'public.peic_confirm_mailbox_verification(text)', 'public.peic_mailbox_verified(text)'] loop
    if has_function_privilege('anon', f, 'EXECUTE') or has_function_privilege('service_role', f, 'EXECUTE')
       or not has_function_privilege('authenticated', f, 'EXECUTE') then
      raise exception '0061: % must be executable by authenticated only', f;
    end if;
  end loop;
  if public.peic_begin_mailbox_verification(null) <> 'denied'
     or public.peic_begin_mailbox_verification('') <> 'denied'
     or public.peic_begin_mailbox_verification('wrong-' || gen_random_uuid()::text) <> 'denied'
     or public.peic_confirm_mailbox_verification(null) <> 'denied'
     or public.peic_confirm_mailbox_verification('  ') <> 'denied'
     or public.peic_confirm_mailbox_verification('wrong-' || gen_random_uuid()::text) <> 'denied'
     or public.peic_mailbox_verified(null) is not false
     or public.peic_mailbox_verified('') is not false
     or public.peic_mailbox_verified('wrong-' || gen_random_uuid()::text) is not false then
    raise exception '0061: a missing, empty or wrong secret must be refused';
  end if;
end $$;

commit;
