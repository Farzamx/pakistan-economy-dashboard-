-- PROPOSED rollback of 0056b — NOT APPLIED. Restores exactly the 0018 grants of the open writer (anon, authenticated).
--
-- WARNING: THIS REOPENS THE VULNERABILITY. After it, anyone holding the public (anon) key can again overwrite the stored market figures the site shows
-- when a live source fails. Use it only if 0056b demonstrably broke something, keep it in force for as short a time as possible, and re-apply 0056b.
-- It changes no data and does not touch service_role, PUBLIC, the secret-checked writer or the read function. Authorization: owner approval.
begin;
set local lock_timeout = '5s';
grant execute on function public.upsert_market_fallback_snapshot(text, jsonb, text) to anon, authenticated;
commit;
