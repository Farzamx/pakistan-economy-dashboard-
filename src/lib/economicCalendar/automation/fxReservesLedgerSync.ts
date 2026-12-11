// Phase 5 (operational reliability): server-side ingestion of SBP's weekly net liquid FX reserves into the ledger.
//
// WHY. The headline FX-reserves figure is read from canonical_observations ("sbp-forex-arch:netLiquidReserves"), and the
// only writer was a weekly Task Scheduler job on the owner's laptop. One missed Monday (hibernation, no network) cost a
// whole week; on 9 Dec the ledger stopped at 6 Nov while SBP had published through 27 Nov (freshness audit RC5/RC7).
// Forex_Arch.xlsx lives on www.sbp.org.pk, which — unlike EasyData — answers cloud hosts, so this step runs inside the
// scheduled sync pipeline (Vercel cron + GitHub Actions) with no dependency on the laptop. The laptop job stays as a
// harmless backstop: both writers go through the same orchestrator and RPCs, which write only changed periods.
//
// OUTCOMES (cron_run_log job "netliquidreserves-ingestion", the job the existing watchdog already monitors; detail is
// prefixed "cloud:" so the run history shows which host wrote it):
//   success  "updated"   new or revised weeks written
//            "unchanged" the ledger already holds everything the file has (the normal case between publications)
//   skipped  "source-unavailable(<kind>)"  SBP timed out / refused / 5xx / 429 after bounded retries. Nothing written,
//            nothing claimed. Not a success: a run of skips leaves the last success ageing, and the watchdog alerts.
//   failure  "invalid-response" (not an XLSX, unparsable, empty, future-dated; never retried) or a ledger/database error
//            ("database-error"; a dropped connection is retried once first). The run is reported red.
// A wrong worker secret is only detectable when something must be written: reads need no secret, so a run with nothing new
// reports "unchanged". The misconfiguration surfaces at the next new week (and log_cron_run, which needs the same secret,
// fails at once, so the watchdog sees no successful runs).
// A concurrent writer (laptop and cloud, or two overlapping triggers) can make one run lose the race for a new period: the
// ledger's partial unique index rejects the second current row. That is detected and the run re-diffs once; the second
// pass finds the period already stored and reports "unchanged". No duplicate canonical row can exist.

import type { SupabaseClient } from "@supabase/supabase-js";

import { ingestOneSeries, type SeriesIngestOutcome } from "@/lib/providers/ingestionOrchestrator";
import { createCloudNetLiquidReservesAdapter, NET_LIQUID_RESERVES_INDICATOR_KEY } from "@/lib/providers/netLiquidReservesAdapter";
import type { ProviderAdapter } from "@/lib/providers/providerAdapter";
import { classifySourceError, isRetryableSourceError, isSourceUnavailable } from "@/lib/providers/sourceFetchError";

/** The job the existing Net Liquid FX Reserves watchdog (ingestionWatchdog.ts) already reads. */
export const FX_RESERVES_LEDGER_JOB_NAME = "netliquidreserves-ingestion";

export type LedgerStepStatus = "success" | "skipped" | "failure";

export interface FxReservesLedgerResult {
  status: LedgerStepStatus;
  /** updated | unchanged | source-unavailable | invalid-response | database-error | not-configured */
  outcome: string;
  detail: string;
  periodsWritten: number;
  latestPeriod: string | null;
}

export interface FxReservesLedgerDeps {
  supabase: SupabaseClient;
  internalSecret: string;
  adapter?: ProviderAdapter;
  runId?: string;
  /** Retry backoff base; small by default so a retry fits inside the pipeline's time budget. */
  retryBaseDelayMs?: number;
}

const DEFAULT_RETRY_BASE_DELAY_MS = 2000;
const UNIQUE_VIOLATION = /duplicate key|unique constraint|23505/i;
const LEDGER_RPC = /get_canonical_observation_history|ingest_raw_observation|resolve_canonical_observation/;
const TRANSIENT_DB = /fetch failed|ECONNRESET|ECONNREFUSED|ETIMEDOUT|timed? ?out|socket hang up|network/i;

function done(status: LedgerStepStatus, outcome: string, detail: string, o?: SeriesIngestOutcome): FxReservesLedgerResult {
  return { status, outcome, detail: `cloud:${outcome}: ${detail}`, periodsWritten: o?.periodsWritten ?? 0, latestPeriod: o?.latestPeriod ?? null };
}

export async function syncFxReservesLedger(deps: FxReservesLedgerDeps): Promise<FxReservesLedgerResult> {
  if (!deps.internalSecret) {
    return done("failure", "not-configured", "the worker secret is not configured — nothing was fetched or written");
  }
  const adapter = deps.adapter ?? createCloudNetLiquidReservesAdapter();
  const runId = deps.runId ?? crypto.randomUUID();
  const run = () =>
    ingestOneSeries(deps.supabase, deps.internalSecret, runId, adapter, NET_LIQUID_RESERVES_INDICATOR_KEY, {
      maxRetries: 2,
      retryBaseDelayMs: deps.retryBaseDelayMs ?? DEFAULT_RETRY_BASE_DELAY_MS,
      isRetryable: isRetryableSourceError,
    });

  // A dropped database connection (Staging validation, 11 Dec: "get_canonical_observation_history failed: TypeError: fetch
  // failed" under two concurrent runs) gets one bounded retry, like a source outage. Any other ledger error is not retried.
  const runWithDbRetry = async (): Promise<SeriesIngestOutcome> => {
    try {
      return await run();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (!(LEDGER_RPC.test(message) && TRANSIENT_DB.test(message))) throw err;
      await new Promise((r) => setTimeout(r, deps.retryBaseDelayMs ?? DEFAULT_RETRY_BASE_DELAY_MS));
      return run();
    }
  };

  let outcome: SeriesIngestOutcome;
  try {
    try {
      outcome = await runWithDbRetry();
    } catch (err) {
      // Lost a race with a concurrent writer for a new period: re-diff once. The period is then already stored.
      if (!UNIQUE_VIOLATION.test(err instanceof Error ? err.message : String(err))) throw err;
      outcome = await runWithDbRetry();
      if (outcome.status === "updated" || outcome.status === "unchanged") {
        return outcomeResult(outcome, " (after a concurrent write of the same period)");
      }
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const isLedgerError = LEDGER_RPC.test(message);
    if (isLedgerError) return done("failure", "database-error", message);
    const kind = classifySourceError(err);
    if (isSourceUnavailable(kind)) return done("skipped", `source-unavailable(${kind})`, `${message} — nothing written; the next scheduled run retries`);
    return done("failure", "invalid-response", message);
  }
  return outcomeResult(outcome, "");
}

function outcomeResult(o: SeriesIngestOutcome, suffix: string): FxReservesLedgerResult {
  if (o.status === "updated") return done("success", "updated", `${o.periodsWritten} week(s) written, latest=${o.latestPeriod ?? "n/a"}${suffix}`, o);
  return done("success", "unchanged", `ledger already current, latest=${o.latestPeriod ?? "n/a"}${suffix}`, o);
}
