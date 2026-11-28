-- PROPOSED rollback of 0056b — NOT APPLIED. Restores exactly the 0018 grants of the open writer (anon, authenticated).
begin;
set local lock_timeout = '5s';
grant execute on function public.upsert_market_fallback_snapshot(text, jsonb, text) to anon, authenticated;
commit;
