-- Migration 0055: check_internal_secret returns FALSE (never NULL) for a NULL key or secret. Fixes S-1 (docs/security-incident-s1.md).
--
-- STATUS: ALREADY APPLIED by hand, outside the migration tool, to both projects. Re-running it is safe: CREATE OR REPLACE of one function body plus
-- self-verifying post-conditions; verified to be re-runnable (local PGlite, supabase/proposed/verify-0055-v2.mjs).
--   * staging    (gtqxrqgwrmcvamhkbpvi): 2026-11-28 07:22:41 UTC  (docs/s1-staging-remediation-report.md)
--   * Production (jmephdhyglbsetdthgby): 2026-11-28 09:15:03 UTC  (docs/s1-production-remediation-report.md)
--   * Deployed helper fingerprint on both: md5(pg_get_functiondef) = f76a92820d3a0faddb788aa5edcb675d
--   * Source: supabase/proposed/0055_check_internal_secret_null_safe_v2.sql, SHA-256 3fbcfb5b4cfeacfb2e6b8d254eaead3357cdc20e24e12a173e5395558b7bcbd8.
--     Everything from "begin;" to the end of this file is byte-identical to that file (only this header differs).
-- Production has no migration-history table: NEVER run `supabase db push` against Production.
--
-- The defect: check_internal_secret returned `v_value is not null and v_value = p_secret`, which is NULL (not false) for a NULL secret; every caller
-- guards with an IF that does not fire on NULL, so a NULL secret was accepted by all 21 secret-checked worker functions (callers granted to anon).
-- The fix: return false for a NULL key or secret, otherwise coalesce(v_value = p_secret, false). Signature, owner, SECURITY DEFINER, search_path and
-- grants are unchanged (CREATE OR REPLACE keeps the ACL); the 21 callers are fixed without being touched. Post-conditions: NULL / wrong / unknown
-- input returns false, the existing notification_worker secret returns true (compared in place, never output), and the helper stays owner-only.
--
-- Rollback (reintroduces S-1; only if this change itself breaks something): re-create the 0011 body, see the v2 proposal header.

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
declare
  v_current text;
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
  -- The existing secret must still pass, so legitimate workers keep authenticating. It stays in this local variable: it is not returned, logged,
  -- or included in any message (the messages below are constant text).
  select value into v_current from public.internal_secrets where key = 'notification_worker';
  if v_current is null then
    raise exception '0055: the notification_worker secret was not found; legitimate workers could not authenticate';
  end if;
  if public.check_internal_secret('notification_worker', v_current) is not true then
    raise exception '0055: the existing notification_worker secret no longer passes check_internal_secret';
  end if;
  v_current := null;
end $$;

commit;
