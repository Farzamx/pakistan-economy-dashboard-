-- 0060a: newsletter signup and confirmation, server-only versions. ADDITIVE. Script 1 of 2.
--
-- Do not publish this file before 0060b is applied to Production.
--
-- Purpose
--   request_subscription()  records a signup request and says whether the app should send a confirmation e-mail. The app creates the confirmation code and
--                           passes only its SHA-256 hash, so no code ever leaves (or is stored by) the database. Rate limits are inside the function.
--   confirm_subscription()  consumes a code (by its hash): single use, 24 hour expiry, failed attempts limited per address of origin.
--   trigger                 unsubscribe, bounce and complaint discard any outstanding confirmation code.
--
-- Both functions require the notification worker secret. The old functions are NOT touched here, so the deployed application keeps working.
--
-- Required before running (checked below)   subscribers and subscribe_attempts exist; 0055 applied; the notification_worker secret row exists.
-- Order                                     1. this script  2. deploy the application that calls these functions, check a signup  3. 0060b
-- Authorization                             owner approval, per database. Never `db push`: run this single script.
-- Rollback                                  0060a_subscription_secret_functions_rollback.sql (after rolling the application back)
-- Test locally                              node supabase/proposed/verify-0060.mjs

begin;
set local lock_timeout = '5s';

do $$
begin
  if to_regclass('public.subscribers') is null or to_regclass('public.subscribe_attempts') is null then
    raise exception '0060a: subscribers / subscribe_attempts are missing';
  end if;
  if to_regprocedure('public.check_internal_secret(text, text)') is null then raise exception '0060a: check_internal_secret is missing'; end if;
  if public.check_internal_secret('notification_worker', null) is distinct from false then
    raise exception '0060a: check_internal_secret is not NULL-safe: apply 0055 first';
  end if;
  if not exists (select 1 from public.internal_secrets where key = 'notification_worker' and length(value) > 0) then
    raise exception '0060a: the notification_worker secret is not set';
  end if;
end $$;

alter table public.subscribers add column if not exists verification_token_hash text;
alter table public.subscribers add column if not exists verification_expires_at timestamptz;
create unique index if not exists subscribers_verification_token_hash_idx on public.subscribers (verification_token_hash);

create or replace function public.request_subscription(p_internal_secret text, p_email text, p_token_hash text, p_ip text, p_source text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(trim(p_email));
  v_ip text := coalesce(nullif(left(p_ip, 64), ''), 'unknown');
  v_last timestamptz;
  v_day_count int;
  v_id uuid;
  v_status text;
  v_send boolean := false;
begin
  if public.check_internal_secret('notification_worker', p_internal_secret) is not true then
    raise exception 'unauthorized' using errcode = '42501';
  end if;
  if v_email is null or length(v_email) > 254 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    return jsonb_build_object('allowed', false, 'reason', 'invalid_email');
  end if;
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'token hash must be 64 hexadecimal characters' using errcode = '22023';
  end if;

  -- One request at a time per origin and per address, so parallel calls cannot slip past the counts below.
  perform pg_advisory_xact_lock(hashtextextended('subscribe-ip:' || v_ip, 0));
  perform pg_advisory_xact_lock(hashtextextended('subscribe-email:' || v_email, 0));

  delete from public.subscribe_attempts where created_at < now() - interval '24 hours';

  -- The limits are applied before, and independently of, whatever is stored about the address: they reveal nothing about it.
  if (select count(*) from public.subscribe_attempts where ip_address = v_ip and created_at > now() - interval '10 minutes') >= 5 then
    return jsonb_build_object('allowed', false, 'reason', 'ip_rate_limited', 'retry_after_seconds', 600);
  end if;
  select max(created_at) into v_last from public.subscribe_attempts where email = v_email and created_at > now() - interval '60 seconds';
  if v_last is not null then
    return jsonb_build_object('allowed', false, 'reason', 'email_cooldown',
      'retry_after_seconds', greatest(ceil(extract(epoch from (v_last + interval '60 seconds' - now())))::int, 1));
  end if;
  select count(*) into v_day_count from public.subscribe_attempts where email = v_email;
  insert into public.subscribe_attempts (ip_address, email) values (v_ip, v_email);
  -- At most 5 confirmation e-mails per address per day. Past that the answer looks the same and nothing is sent.
  if v_day_count >= 5 then
    return jsonb_build_object('allowed', true, 'send', false);
  end if;

  select id, status into v_id, v_status from public.subscribers where email = v_email for update;

  if v_id is null then
    insert into public.subscribers (email, status, verification_token_hash, verification_expires_at, verification_sent_at, source)
      values (v_email, 'pending_verification', p_token_hash, now() + interval '24 hours', now(), left(p_source, 100))
      on conflict (email) do nothing;
    v_send := found;
  elsif v_status in ('pending_verification', 'unsubscribed') then
    -- The status is left as it is: an unsubscribed address stays unsubscribed until its owner confirms. The newest code replaces any older one.
    update public.subscribers
      set verification_token_hash = p_token_hash, verification_expires_at = now() + interval '24 hours',
          verification_token = null, verification_sent_at = now(), updated_at = now()
      where id = v_id;
    v_send := true;
  end if;
  -- verified, bounced, complained: nothing changes and nothing is sent.

  return jsonb_build_object('allowed', true, 'send', v_send);
end;
$$;

create or replace function public.confirm_subscription(p_internal_secret text, p_token_hash text, p_ip text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- Failed confirmations are counted in subscribe_attempts under a separate origin key, so they never use up the signup allowance.
  v_ip text := 'confirm:' || coalesce(nullif(left(p_ip, 64), ''), 'unknown');
  v_id uuid;
  v_status text;
  v_expires timestamptz;
  v_unsubscribe_token text;
begin
  if public.check_internal_secret('notification_worker', p_internal_secret) is not true then
    raise exception 'unauthorized' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('subscribe-ip:' || v_ip, 0));
  if (select count(*) from public.subscribe_attempts where ip_address = v_ip and created_at > now() - interval '15 minutes') >= 10 then
    return jsonb_build_object('success', false, 'error', 'rate_limited', 'retry_after_seconds', 900);
  end if;

  if p_token_hash is not null then
    select id, status, verification_expires_at, unsubscribe_token into v_id, v_status, v_expires, v_unsubscribe_token
      from public.subscribers where verification_token_hash = p_token_hash for update;
  end if;

  if v_id is null or v_expires is null or v_expires <= now() or v_status not in ('pending_verification', 'unsubscribed') then
    insert into public.subscribe_attempts (ip_address, email) values (v_ip, '');
    return jsonb_build_object('success', false, 'error', 'invalid_or_expired');
  end if;

  update public.subscribers
    set status = 'verified', verified_at = now(), unsubscribed_at = null,
        verification_token_hash = null, verification_expires_at = null, verification_token = null, updated_at = now()
    where id = v_id;

  return jsonb_build_object('success', true, 'unsubscribe_token', v_unsubscribe_token);
end;
$$;

-- Leaving the list (or a bounce or complaint) cancels every outstanding confirmation code, including a legacy plaintext one.
create or replace function public.discard_subscriber_verification()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status in ('unsubscribed', 'bounced', 'complained') and new.status is distinct from old.status then
    new.verification_token := null;
    new.verification_token_hash := null;
    new.verification_expires_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists subscribers_discard_verification on public.subscribers;
create trigger subscribers_discard_verification before update of status on public.subscribers
  for each row execute function public.discard_subscriber_verification();

revoke all on function public.request_subscription(text, text, text, text, text) from public, anon, authenticated, service_role;
revoke all on function public.confirm_subscription(text, text, text) from public, anon, authenticated, service_role;
revoke all on function public.discard_subscriber_verification() from public, anon, authenticated, service_role;
-- The app server calls with the anon key and no session; the secret is what authorizes it.
grant execute on function public.request_subscription(text, text, text, text, text) to anon;
grant execute on function public.confirm_subscription(text, text, text) to anon;

do $$
declare
  fn regprocedure;
begin
  foreach fn in array array['public.request_subscription(text, text, text, text, text)'::regprocedure, 'public.confirm_subscription(text, text, text)'::regprocedure] loop
    if not has_function_privilege('anon', fn, 'EXECUTE') then raise exception '0060a: anon cannot execute %', fn; end if;
    if has_function_privilege('authenticated', fn, 'EXECUTE') or has_function_privilege('service_role', fn, 'EXECUTE') then
      raise exception '0060a: % is executable by authenticated or service_role', fn;
    end if;
    if exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where p.oid = fn and a.grantee = 0) then
      raise exception '0060a: PUBLIC holds a privilege on %', fn;
    end if;
  end loop;
  if has_function_privilege('anon', 'public.discard_subscriber_verification()', 'EXECUTE') then
    raise exception '0060a: anon can execute the trigger function';
  end if;
end $$;

commit;
