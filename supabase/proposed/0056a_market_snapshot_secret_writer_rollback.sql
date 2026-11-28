-- PROPOSED rollback of 0056a — NOT APPLIED. Revert the application code to the old writer FIRST (and roll back 0056b if it was applied), then drop the
-- secret-checked writer. Nothing else was created by 0056a.
begin;
set local lock_timeout = '5s';
drop function if exists public.write_market_fallback_snapshot(text, text, jsonb, text);
commit;
