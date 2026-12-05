-- Rollback of 0060b: lets the previous application sign people up and confirm them again. THIS REOPENS THE WEAKNESS; use only with the previous
-- application deployed, and only for as long as needed. Grants anon alone: it is the only role the application ever used for these functions.
-- Authorization: owner approval, per database.
begin;
set local lock_timeout = '5s';
grant execute on function public.subscribe_email(text, text) to anon;
grant execute on function public.verify_subscriber(text) to anon;
grant execute on function public.check_subscribe_rate_limit(text, text) to anon;
commit;
