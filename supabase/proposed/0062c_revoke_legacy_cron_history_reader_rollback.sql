-- Rollback of 0062c: lets the owner-run read-only scripts (and the previous application) read run history with the public key again.
-- THIS REOPENS operations history to anyone holding the public key. Grants anon alone (the only role used after 0057).
-- Authorization: owner approval, per database.
begin;
set local lock_timeout = '5s';
grant execute on function public.get_cron_run_history(text, integer) to anon;
commit;
