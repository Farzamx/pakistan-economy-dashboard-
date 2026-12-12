-- Rollback for migration 0066 (source-publication registry). Drops exactly the objects 0066 created and nothing else.
-- The runner and the server treat a missing registry as "publication status unknown" and keep ingesting, so this is safe
-- to run while either is deployed. Recorded publication checks and alert history are lost (they can be re-observed).
begin;
drop function if exists public.get_source_publication_alerts(text, integer);
drop function if exists public.mark_source_publication_alerts_notified(text, uuid[]);
drop function if exists public.reconcile_source_publication_alerts(text, text[], jsonb);
drop function if exists public.get_source_publication_status(text);
drop function if exists public.record_source_publication_check(text, text, text, text, text, date, date, text, text);
drop table if exists public.source_publication_alerts;
drop table if exists public.source_publication_status;
commit;
