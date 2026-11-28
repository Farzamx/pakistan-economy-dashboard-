-- PROPOSED — NOT APPLIED to any database. URGENT REVIEW. See docs/stage-2-operational-verification-report.md, finding S-1.
--
-- The defect (pre-existing since 0011):
--   check_internal_secret(p_key, p_secret) returns `v_value is not null and v_value = p_secret`. For p_secret = NULL that is `true AND NULL` = NULL, not
--   false. Every caller (26 functions across 19 migrations) guards with `if not public.check_internal_secret(…) then raise …`, and `not NULL` is NULL,
--   which an IF treats as "not true", so NOTHING is raised and the function continues. Any caller holding the PUBLIC anon key can therefore pass
--   p_internal_secret = null (PostgREST: {"p_internal_secret": null}) to every anon-executable worker function. Reproduced on the repository's own SQL
--   (0011 helper + 0020 log_cron_run) in a throwaway local PostgreSQL: a NULL secret wrote a forged cron_run_log row; a wrong secret was refused.
--   Among the affected functions, get_pending_email_log_batch returns subscriber e-mail addresses and unsubscribe tokens.
--
-- The fix: make the helper return a real boolean, false for any NULL. One function body; signature, owner, SECURITY DEFINER, search_path and grants are
-- unchanged (CREATE OR REPLACE keeps the existing ACL), and all 26 callers are fixed at once without being touched. A correct secret behaves exactly as
-- before. The post-condition proves the NULL / wrong / right cases and that the helper is still owner-only (0054 A).
--
-- Rollback: re-create the 0011 body (it reintroduces the defect; only if this change itself breaks something):
--   create or replace function public.check_internal_secret(p_key text, p_secret text) returns boolean language plpgsql security definer
--   set search_path = public as $$ declare v_value text; begin select value into v_value from public.internal_secrets where key = p_key;
--   return v_value is not null and v_value = p_secret; end; $$;

begin;
set local lock_timeout = '5s';

create or replace function public.check_internal_secret(p_key text, p_secret text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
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

do $$
begin
  if public.check_internal_secret('notification_worker', null) is distinct from false
     or public.check_internal_secret(null, 'x') is distinct from false
     or public.check_internal_secret('notification_worker', 'definitely-not-the-secret-' || gen_random_uuid()::text) is distinct from false
     or public.check_internal_secret('no-such-key-' || gen_random_uuid()::text, 'x') is distinct from false then
    raise exception '0055: check_internal_secret must return false (never NULL) for NULL, wrong or unknown input';
  end if;
  if has_function_privilege('anon', 'public.check_internal_secret(text, text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.check_internal_secret(text, text)', 'EXECUTE')
     or has_function_privilege('service_role', 'public.check_internal_secret(text, text)', 'EXECUTE') then
    raise exception '0055: check_internal_secret must stay owner-only (0054 A)';
  end if;
end $$;

commit;
