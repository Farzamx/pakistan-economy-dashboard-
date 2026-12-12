// RPC access to the source-publication registry (migration 0066). Used by the SBP runner (script) and by the server
// (admin freshness table, watchdog alerts), so it takes a client and the internal secret instead of creating either.
//
// Deployment order safety: the code may run against a database where 0066 is not applied yet (Production until that
// migration is approved). A missing function is reported as { available: false } and every caller treats that as
// "publication status unknown" — never as an ingestion failure, and never as a reason to stop ingesting.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { SourceCheckOutcome } from "@/lib/sourcePublication/sbpMeta";
import type { ActivePublicationAlert, OpenPublicationAlert, PublicationRecord } from "@/lib/sourcePublication/publicationStatus";

export type RegistryResult<T> = { available: true; value: T } | { available: false; reason: string };

interface RpcError {
  code?: string;
  message: string;
}

/** PostgREST "function not found" (PGRST202) or Postgres "undefined function" (42883): the migration is not applied. */
export function isMissingRegistry(error: RpcError | null | undefined): boolean {
  return !!error && (error.code === "PGRST202" || error.code === "42883");
}

export interface SourceCheckRecordInput {
  indicatorKey: string;
  sourceName: string;
  sourceSeriesKey: string;
  outcome: SourceCheckOutcome;
  publishedPeriod: string | null;
  sourceRefreshedOn: string | null;
  evidenceMethod: "meta" | "data" | null;
  error: string | null;
}

export interface SourceCheckRecordResult {
  previousPublishedPeriod: string | null;
  publishedPeriod: string | null;
  periodChanged: boolean;
}

export async function recordSourceCheck(client: SupabaseClient, secret: string, input: SourceCheckRecordInput): Promise<RegistryResult<SourceCheckRecordResult>> {
  const { data, error } = await client.rpc("record_source_publication_check", {
    p_internal_secret: secret,
    p_indicator_key: input.indicatorKey,
    p_source_name: input.sourceName,
    p_source_series_key: input.sourceSeriesKey,
    p_outcome: input.outcome,
    p_published_period: input.outcome === "ok" ? input.publishedPeriod : null,
    p_source_refreshed_on: input.outcome === "ok" ? input.sourceRefreshedOn : null,
    p_evidence_method: input.outcome === "ok" ? input.evidenceMethod : null,
    p_error: input.outcome === "ok" ? null : input.error,
  });
  if (isMissingRegistry(error)) return { available: false, reason: "source-publication registry is not deployed (migration 0066)" };
  if (error) throw new Error(`record_source_publication_check failed for ${input.indicatorKey}: ${error.message}`);
  const d = (data ?? {}) as { previous_published_period?: string | null; published_period?: string | null; period_changed?: boolean };
  return { available: true, value: { previousPublishedPeriod: d.previous_published_period ?? null, publishedPeriod: d.published_period ?? null, periodChanged: !!d.period_changed } };
}

interface StatusRow {
  indicator_key: string;
  source_name: string;
  source_series_key: string;
  published_period: string | null;
  source_refreshed_on: string | null;
  evidence_method: "meta" | "data" | null;
  published_period_first_seen_at: string | null;
  last_checked_at: string;
  last_check_outcome: SourceCheckOutcome;
  last_check_error: string | null;
  last_successful_check_at: string | null;
  consecutive_check_failures: number;
}

export function toPublicationRecord(r: StatusRow): PublicationRecord {
  return {
    indicatorKey: r.indicator_key,
    sourceName: r.source_name,
    sourceSeriesKey: r.source_series_key,
    publishedPeriod: r.published_period,
    sourceRefreshedOn: r.source_refreshed_on,
    evidenceMethod: r.evidence_method,
    publishedPeriodFirstSeenAt: r.published_period_first_seen_at,
    lastCheckedAt: r.last_checked_at,
    lastCheckOutcome: r.last_check_outcome,
    lastCheckError: r.last_check_error,
    lastSuccessfulCheckAt: r.last_successful_check_at,
    consecutiveCheckFailures: r.consecutive_check_failures,
  };
}

export async function getPublicationRecords(client: SupabaseClient, secret: string): Promise<RegistryResult<PublicationRecord[]>> {
  const { data, error } = await client.rpc("get_source_publication_status", { p_internal_secret: secret });
  if (isMissingRegistry(error)) return { available: false, reason: "source-publication registry is not deployed (migration 0066)" };
  if (error) return { available: false, reason: `registry read failed: ${error.message}` };
  return { available: true, value: ((data ?? []) as StatusRow[]).map(toPublicationRecord) };
}

interface OpenAlertRow {
  id: string;
  indicator_key: string;
  condition: OpenPublicationAlert["condition"];
  severity: OpenPublicationAlert["severity"];
  detail: string;
  opened_at: string;
  last_notified_at: string | null;
  notify_count: number;
  is_new: boolean;
  escalated: boolean;
}

export async function reconcilePublicationAlerts(
  client: SupabaseClient,
  secret: string,
  scope: string[],
  active: ActivePublicationAlert[],
): Promise<RegistryResult<OpenPublicationAlert[]>> {
  const { data, error } = await client.rpc("reconcile_source_publication_alerts", {
    p_internal_secret: secret,
    p_scope: scope,
    p_active: active.map((a) => ({ indicator_key: a.indicatorKey, condition: a.condition, severity: a.severity, detail: a.detail })),
  });
  if (isMissingRegistry(error)) return { available: false, reason: "source-publication registry is not deployed (migration 0066)" };
  if (error) throw new Error(`reconcile_source_publication_alerts failed: ${error.message}`);
  return {
    available: true,
    value: ((data ?? []) as OpenAlertRow[]).map((r) => ({
      id: r.id,
      indicatorKey: r.indicator_key,
      condition: r.condition,
      severity: r.severity,
      detail: r.detail,
      openedAt: r.opened_at,
      lastNotifiedAt: r.last_notified_at,
      notifyCount: r.notify_count,
      isNew: r.is_new,
      escalated: r.escalated,
    })),
  };
}

export async function markPublicationAlertsNotified(client: SupabaseClient, secret: string, ids: string[]): Promise<number> {
  if (ids.length === 0) return 0;
  const { data, error } = await client.rpc("mark_source_publication_alerts_notified", { p_internal_secret: secret, p_ids: ids });
  if (error) throw new Error(`mark_source_publication_alerts_notified failed: ${error.message}`);
  return Number(data ?? 0);
}
