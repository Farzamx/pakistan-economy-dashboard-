-- Rollback of 0060a. Roll the application back FIRST: after this, an application that calls the new functions cannot take signups.
-- Refuses to run while 0060b is in force (that would leave no signup path at all): roll 0060b back first.
-- The two added columns and their index are left in place (nullable, unused by the old code), so no data is destroyed.
-- Authorization: owner approval, per database.
begin;
set local lock_timeout = '5s';

do $$
begin
  if not has_function_privilege('anon', 'public.subscribe_email(text, text)', 'EXECUTE') then
    raise exception '0060a rollback: 0060b is still applied: run its rollback first';
  end if;
end $$;

drop trigger if exists subscribers_discard_verification on public.subscribers;
drop function if exists public.discard_subscriber_verification();
drop function if exists public.request_subscription(text, text, text, text, text);
drop function if exists public.confirm_subscription(text, text, text);

commit;
