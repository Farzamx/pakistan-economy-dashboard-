// Single entry point for releasing a calendar event's actual value (every automated sync calls this).
//
// It calls the database function sync_event_actual_checked (migration 0063 v2), which re-checks the release inside the
// database — mandatory observation month for monthly series, same month never released twice, only 'scheduled' events,
// per-series lock — and says WHY it refused. Before 0063 is applied the function does not exist; the helper then falls
// back to the legacy boolean sync_event_actual so a deploy can safely precede the migration (a refusal is then reported
// as "legacy_refused" because the old function cannot say why).
//
// Contract
//   released  -> the event was released by THIS call (exactly one notification job was queued by the DB trigger).
//   refused   -> nothing was written; `reason` is a fixed machine-readable code (never contains secrets or SQL text).
//   error     -> the call failed (unauthorized, network, unexpected DB error). Never treated as released or as a refusal.
// The worker secret is passed through only; it is never logged or returned.

import type { SupabaseClient } from "@supabase/supabase-js";

export type ReleaseRefusalReason =
  | "series_not_found"
  | "event_not_found"
  | "event_not_eligible"
  | "missing_observation_date"
  | "invalid_observation_date"
  | "observation_too_stale"
  | "observation_in_future"
  | "observation_month_mismatch"
  | "observation_already_released"
  | "concurrent_duplicate"
  | "legacy_refused";

export type ReleaseOutcome =
  | { kind: "released"; observationPeriod: string | null }
  | {
      kind: "refused";
      reason: ReleaseRefusalReason;
      eventStatus?: string;
      expectedPeriod?: string;
      observationPeriod?: string;
    }
  | { kind: "error"; reason: "unauthorized" | "database_error" | "unexpected_response"; message: string };

export interface ReleaseArgs {
  p_internal_secret: string;
  p_series_slug: string;
  p_event_date: string;
  p_actual_value: string;
  p_observation_date: string | null;
}

const KNOWN_REASONS: ReadonlySet<string> = new Set<ReleaseRefusalReason>([
  "series_not_found",
  "event_not_found",
  "event_not_eligible",
  "missing_observation_date",
  "invalid_observation_date",
  "observation_too_stale",
  "observation_in_future",
  "observation_month_mismatch",
  "observation_already_released",
  "concurrent_duplicate",
]);

interface RpcError {
  code?: string;
  message?: string;
}

/** PostgREST / Postgres codes meaning "function sync_event_actual_checked does not exist yet" (0063 not applied). */
function isMissingFunction(err: RpcError): boolean {
  return err.code === "PGRST202" || err.code === "42883";
}

function classifyError(err: RpcError): ReleaseOutcome {
  const unauthorized = err.code === "42501" || /\bunauthorized\b/i.test(err.message ?? "");
  return {
    kind: "error",
    reason: unauthorized ? "unauthorized" : "database_error",
    // Postgres messages from these functions never contain the secret; keep only the first line, bounded.
    message: (err.message ?? "unknown database error").split("\n")[0].slice(0, 300),
  };
}

type RpcCaller = Pick<SupabaseClient, "rpc">;

export async function releaseEventActual(supabase: RpcCaller, args: ReleaseArgs): Promise<ReleaseOutcome> {
  const { data, error } = await supabase.rpc("sync_event_actual_checked", args);

  if (error) {
    if (!isMissingFunction(error)) return classifyError(error);
    // 0063 not applied yet: same guarantees as before this change, without reasons.
    const legacy = await supabase.rpc("sync_event_actual", args);
    if (legacy.error) return classifyError(legacy.error);
    return legacy.data === true ? { kind: "released", observationPeriod: null } : { kind: "refused", reason: "legacy_refused" };
  }

  const r = (data ?? {}) as Record<string, unknown>;
  if (r.released === true) {
    return { kind: "released", observationPeriod: typeof r.observation_period === "string" ? r.observation_period : null };
  }
  if (r.released === false && typeof r.reason === "string" && KNOWN_REASONS.has(r.reason)) {
    return {
      kind: "refused",
      reason: r.reason as ReleaseRefusalReason,
      ...(typeof r.event_status === "string" ? { eventStatus: r.event_status } : {}),
      ...(typeof r.expected_period === "string" ? { expectedPeriod: r.expected_period } : {}),
      ...(typeof r.observation_period === "string" ? { observationPeriod: r.observation_period } : {}),
    };
  }
  // Never turn an unrecognised answer into a success or a quiet skip.
  return { kind: "error", reason: "unexpected_response", message: "sync_event_actual_checked returned an unrecognised result" };
}

/** One-line, operator-facing explanation of a refusal (goes to cron logs / admin result detail; no secrets). */
export function describeRefusal(o: Extract<ReleaseOutcome, { kind: "refused" }>, eventDate: string): string {
  switch (o.reason) {
    case "observation_month_mismatch":
      return `Database refused ${eventDate}: observation month ${o.observationPeriod ?? "?"} does not match the event's period ${o.expectedPeriod ?? "?"}.`;
    case "observation_already_released":
      return `Database refused ${eventDate}: ${o.observationPeriod ?? "this"} observation month is already released for this series.`;
    case "concurrent_duplicate":
      return `Database refused ${eventDate}: a concurrent run released it first.`;
    case "event_not_eligible":
      return `Database refused ${eventDate}: event is ${o.eventStatus ?? "not scheduled"}.`;
    case "event_not_found":
      return `Database refused ${eventDate}: no event on that date.`;
    case "missing_observation_date":
      return `Database refused ${eventDate}: monthly release without an observation date.`;
    case "invalid_observation_date":
      return `Database refused ${eventDate}: observation date is not a valid date.`;
    case "observation_too_stale":
      return `Database refused ${eventDate}: observation date is more than 180 days old.`;
    case "observation_in_future":
      return `Database refused ${eventDate}: observation date is in the future.`;
    case "series_not_found":
      return `Database refused ${eventDate}: unknown series.`;
    case "legacy_refused":
      return "Event already released or not found at call time.";
  }
}
