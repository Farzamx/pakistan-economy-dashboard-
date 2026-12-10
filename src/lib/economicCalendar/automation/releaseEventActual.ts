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
  /** The series lock was held by another release and the wait limit expired (Postgres 55P03, or a future DB "lock_busy"). */
  | "lock_busy"
  | "legacy_refused";

/** Which wait expired. lock = lock_timeout (55P03 is classified as the lock_busy refusal instead); statement = statement_timeout
 *  (57014; the wait may have been on the series lock — Postgres does not say); connection = the HTTP connection to the API could
 *  not be established in time, or PostgREST could not get a pool connection (PGRST003); request = the request was aborted by its
 *  own timeout; gateway = an HTTP 504/522/524 from the API gateway. */
export type DatabaseTimeoutKind = "statement" | "connection" | "request" | "gateway";

export type ReleaseErrorReason = "unauthorized" | "database_timeout" | "network_error" | "database_error" | "unexpected_response";

export type ReleaseOutcome =
  | { kind: "released"; observationPeriod: string | null }
  | {
      kind: "refused";
      reason: ReleaseRefusalReason;
      eventStatus?: string;
      expectedPeriod?: string;
      observationPeriod?: string;
      /** Postgres / PostgREST code when the refusal was derived from an error (lock_busy from 55P03). */
      code?: string;
    }
  | {
      kind: "error";
      reason: ReleaseErrorReason;
      /** Bounded first line of the error message; never contains the secret, a host or a connection string. */
      message: string;
      /** Postgres SQLSTATE / PostgREST code / fetch cause code (e.g. 57014, PGRST003, UND_ERR_CONNECT_TIMEOUT), when known. */
      code?: string;
      timeoutKind?: DatabaseTimeoutKind;
    };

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
  "lock_busy",
]);

interface RpcError {
  code?: string;
  message?: string;
  details?: string | null;
  hint?: string | null;
}

/** PostgREST / Postgres codes meaning "function sync_event_actual_checked does not exist yet" (0063 not applied). */
function isMissingFunction(err: RpcError): boolean {
  return err.code === "PGRST202" || err.code === "42883";
}

/** Fetch-level causes (undici / Node) that mean "could not reach the API in time". Read from `details`, never copied out. */
const CONNECT_TIMEOUT_CODE = /\b(UND_ERR_CONNECT_TIMEOUT|UND_ERR_HEADERS_TIMEOUT|UND_ERR_BODY_TIMEOUT|ETIMEDOUT)\b/;
const CONNECT_TIMEOUT_NAME = /\b(ConnectTimeoutError|HeadersTimeoutError|BodyTimeoutError)\b/;
const NETWORK_CAUSE = /\b(UND_ERR_[A-Z_]+|ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|EPIPE|ENETUNREACH|EHOSTUNREACH|UND_ERR_SOCKET)\b/;

/** First line only, bounded. Postgres / PostgREST messages from these functions never contain the secret. */
function safeMessage(m: string | undefined, fallback: string): string {
  return (m || fallback).split("\n")[0].slice(0, 300);
}

/**
 * Maps a failed RPC to an outcome. Exported for tests. Order matters: specific codes first, generic database_error last —
 * a code we do not recognise is NEVER reported as a timeout.
 */
export function classifyRpcError(err: RpcError, httpStatus?: number): ReleaseOutcome {
  const code = err.code || undefined;
  const msg = err.message ?? "";
  const diag = `${msg}\n${err.details ?? ""}\n${err.hint ?? ""}`;

  if (code === "42501" || /\bunauthorized\b/i.test(msg)) {
    return { kind: "error", reason: "unauthorized", code, message: safeMessage(msg, "unauthorized") };
  }
  // lock_timeout expired while waiting for a lock (here: the per-series release lock or the event row). Nothing was written.
  if (code === "55P03") {
    return { kind: "refused", reason: "lock_busy", code };
  }
  // statement_timeout (the API role's limit; 3 s for anon on Supabase). The wait may have been on the series lock, but Postgres
  // does not say, so this stays a failure, not a lock_busy deferral.
  if (code === "57014") {
    return { kind: "error", reason: "database_timeout", timeoutKind: "statement", code, message: safeMessage(msg, "statement timeout") };
  }
  if (code === "PGRST003") {
    return { kind: "error", reason: "database_timeout", timeoutKind: "connection", code, message: safeMessage(msg, "timed out acquiring a database connection") };
  }
  if (httpStatus === 504 || httpStatus === 522 || httpStatus === 524) {
    return { kind: "error", reason: "database_timeout", timeoutKind: "gateway", code: code ?? `HTTP ${httpStatus}`, message: `HTTP ${httpStatus} from the API gateway` };
  }
  // supabase-js turns a failed fetch into { message: "<Name>: <message>", details: "...Caused by: ... (<cause code>)", code: "" }.
  if (!code) {
    if (/^AbortError\b/.test(msg) || /aborted/i.test(err.hint ?? "")) {
      return { kind: "error", reason: "database_timeout", timeoutKind: "request", code: "ABORT", message: "request aborted by its timeout" };
    }
    const timeout = diag.match(CONNECT_TIMEOUT_CODE) ?? diag.match(CONNECT_TIMEOUT_NAME);
    if (timeout) {
      return { kind: "error", reason: "database_timeout", timeoutKind: "connection", code: timeout[1], message: "could not connect to the database API in time" };
    }
    const net = diag.match(NETWORK_CAUSE);
    if (net || /fetch failed/i.test(msg)) {
      return { kind: "error", reason: "network_error", code: net?.[1], message: "network error reaching the database API" };
    }
  }
  return { kind: "error", reason: "database_error", code, message: safeMessage(msg, "unknown database error") };
}

type RpcCaller = Pick<SupabaseClient, "rpc">;

export async function releaseEventActual(supabase: RpcCaller, args: ReleaseArgs): Promise<ReleaseOutcome> {
  // Every automated caller releases a value it read from a source, so it always has the source's observation date. A missing
  // one is a source defect for EVERY series — the database (0063 v2) only insists on it for monthly series, so weekly series
  // are checked here. Nothing is sent and nothing is written.
  if (args.p_observation_date == null || args.p_observation_date.trim() === "") {
    return { kind: "refused", reason: "missing_observation_date" };
  }
  // One call, never retried here (a POST RPC is also never retried by supabase-js): an ambiguous failure is left to the next
  // scheduled run, where the database guard makes a second attempt at an already-released month a harmless refusal.
  const res = await supabase.rpc("sync_event_actual_checked", args);
  const { data, error } = res;

  if (error) {
    if (!isMissingFunction(error)) return classifyRpcError(error, res.status);
    // 0063 not applied yet: same guarantees as before this change, without reasons.
    const legacy = await supabase.rpc("sync_event_actual", args);
    if (legacy.error) return classifyRpcError(legacy.error, legacy.status);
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
    case "lock_busy":
      return `Deferred ${eventDate}: another release held this series' lock until the wait limit expired; nothing was written and the next scheduled run will retry.`;
    case "legacy_refused":
      return `Database refused ${eventDate}: event already released or not found at call time (pre-0063 function; no reason given).`;
  }
}

// ── Shared result handling (every caller maps a non-release through this) ─────────────────────────────────────────────

/** SyncResult statuses a non-release can produce (a subset of SyncResult["status"]; kept here to avoid an import cycle). */
export type NonReleaseStatus = "error" | "skipped-db-guard" | "skipped-already-released" | "skipped-lock-busy";

/**
 * What a non-release means for monitoring. `failsRun` = the pipeline step (and its cron_run_log row) is a failure.
 *   duplicate         the month is already released — idempotent, expected, never an incident
 *   event_ineligible  the event is postponed / cancelled / already released — expected, nothing to publish
 *   event_not_found   no event row on that date at call time (deleted / moved between read and release) — expected
 *   legacy_refused    pre-0063 boolean refusal; the old function cannot say why — treated as before (not a failure)
 *   lock_busy         contention on the per-series release lock — deferred, the next run retries; not a failure
 *   source_rejected   the source observation is missing / invalid / stale / future / the wrong month — FAILS the run
 *   configuration_error  the series slug is unknown to the database — FAILS the run
 *   unauthorized / database_timeout / network_error / database_error — infrastructure — FAILS the run
 */
export type OutcomeClass =
  | "duplicate"
  | "event_ineligible"
  | "event_not_found"
  | "legacy_refused"
  | "lock_busy"
  | "source_rejected"
  | "configuration_error"
  | "unauthorized"
  | "database_timeout"
  | "network_error"
  | "database_error";

export interface NonReleaseResult {
  status: NonReleaseStatus;
  detail: string;
  outcomeClass: OutcomeClass;
  /** The refusal reason or error reason (with the timeout kind for timeouts), e.g. observation_too_stale, database_timeout:statement. */
  reasonCode: string;
}

/** The documented mapping, one row per refusal reason / error reason. Tests pin every row. */
export const REFUSAL_MAPPING: Readonly<Record<ReleaseRefusalReason, { status: NonReleaseStatus; outcomeClass: OutcomeClass }>> = {
  observation_already_released: { status: "skipped-already-released", outcomeClass: "duplicate" },
  concurrent_duplicate: { status: "skipped-already-released", outcomeClass: "duplicate" },
  event_not_eligible: { status: "skipped-db-guard", outcomeClass: "event_ineligible" },
  event_not_found: { status: "skipped-db-guard", outcomeClass: "event_not_found" },
  legacy_refused: { status: "skipped-db-guard", outcomeClass: "legacy_refused" },
  lock_busy: { status: "skipped-lock-busy", outcomeClass: "lock_busy" },
  missing_observation_date: { status: "error", outcomeClass: "source_rejected" },
  invalid_observation_date: { status: "error", outcomeClass: "source_rejected" },
  observation_too_stale: { status: "error", outcomeClass: "source_rejected" },
  observation_in_future: { status: "error", outcomeClass: "source_rejected" },
  observation_month_mismatch: { status: "error", outcomeClass: "source_rejected" },
  series_not_found: { status: "error", outcomeClass: "configuration_error" },
};

export const ERROR_MAPPING: Readonly<Record<ReleaseErrorReason, OutcomeClass>> = {
  unauthorized: "unauthorized",
  database_timeout: "database_timeout",
  network_error: "network_error",
  database_error: "database_error",
  unexpected_response: "database_error",
};

/** True when this outcome class makes the pipeline step a failure. */
export function outcomeClassFailsRun(c: OutcomeClass): boolean {
  return !(c === "duplicate" || c === "event_ineligible" || c === "event_not_found" || c === "legacy_refused" || c === "lock_busy");
}

/**
 * Structured operational event (one JSON line; Vercel runtime logs). Never contains the secret, values, hosts or SQL text —
 * only the series, the event date, the class and the code.
 */
function emitOperationalEvent(level: "warn" | "error", event: string, fields: Record<string, string | undefined>): void {
  const line = JSON.stringify({ event, ...fields });
  if (level === "error") console.error(`[release] ${line}`);
  else console.warn(`[release] ${line}`);
}

/**
 * Maps every non-release outcome to the SyncResult fields a caller pushes. Callers spread the result:
 *   results.push({ seriesSlug, ...nonReleaseResult(outcome, eventDate, seriesSlug), durationMs, ... })
 * A release is not handled here (callers build their own "synced" result with the value).
 */
export function nonReleaseResult(
  outcome: Exclude<ReleaseOutcome, { kind: "released" }>,
  eventDate: string,
  seriesSlug?: string,
): NonReleaseResult {
  if (outcome.kind === "refused") {
    const m = REFUSAL_MAPPING[outcome.reason];
    const base = describeRefusal(outcome, eventDate);
    const tag = outcome.code ? ` [${outcome.code}]` : "";
    let detail: string;
    switch (m.outcomeClass) {
      case "source_rejected":
        detail = `Source observation rejected (${outcome.reason}): ${base}`;
        emitOperationalEvent("error", "release_source_rejected", { series: seriesSlug, eventDate, reason: outcome.reason });
        break;
      case "configuration_error":
        detail = `Configuration error (${outcome.reason}): ${base}`;
        emitOperationalEvent("error", "release_configuration_error", { series: seriesSlug, eventDate, reason: outcome.reason });
        break;
      case "lock_busy":
        detail = `${base}${tag}`;
        emitOperationalEvent("warn", "release_lock_busy", { series: seriesSlug, eventDate, code: outcome.code });
        break;
      case "duplicate":
        detail = `Already released (${outcome.reason}): ${base}`;
        break;
      default:
        detail = base;
    }
    return { status: m.status, detail, outcomeClass: m.outcomeClass, reasonCode: outcome.reason };
  }

  const outcomeClass = ERROR_MAPPING[outcome.reason];
  const tag = outcome.code ? ` [${outcome.code}]` : "";
  let detail: string;
  switch (outcome.reason) {
    case "database_timeout":
      detail = `Database timeout (${outcome.timeoutKind ?? "unknown"})${tag} on ${eventDate}: ${outcome.message}`;
      break;
    case "network_error":
      detail = `Network error${tag} on ${eventDate}: ${outcome.message}`;
      break;
    case "unauthorized":
      detail = `Unauthorized${tag} on ${eventDate}: the worker secret was rejected by the database.`;
      break;
    case "unexpected_response":
      detail = `Unexpected database response on ${eventDate}: ${outcome.message}`;
      break;
    default:
      detail = `Database error${tag} on ${eventDate}: ${outcome.message}`;
  }
  const reasonCode = outcome.reason === "database_timeout" ? `database_timeout:${outcome.timeoutKind ?? "unknown"}` : outcome.reason;
  emitOperationalEvent("error", "release_infrastructure_failure", { series: seriesSlug, eventDate, reason: reasonCode, code: outcome.code });
  return { status: "error", detail, outcomeClass, reasonCode };
}
