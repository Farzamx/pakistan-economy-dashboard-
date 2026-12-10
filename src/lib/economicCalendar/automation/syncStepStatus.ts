// Run status for the sync pipeline's release steps (cron_run_log rows, the cron JSON response and /admin/system-health).
//
// A step FAILS when any of its results is an error. Since Patch v3 that includes a source observation the database rejected
// (missing / invalid / stale / future / wrong month), an unknown series, an unauthorized call, a database timeout, a network
// error and any unexpected database error. It SUCCEEDS on releases, "nothing due", idempotent duplicates, ineligible
// (postponed / cancelled) events and lock contention — lock contention is a deferral: nothing was written and the next
// scheduled run retries it. Every result is tagged with its reason code so the run history says WHICH of these happened.

import type { SyncResult } from "./syncFromSbpEasyData";
import { outcomeClassFailsRun } from "./releaseEventActual";

export type StepStatus = "success" | "failure";

export interface StepOutcome {
  status: StepStatus;
  detail: string;
}

/** `slug:status` or `slug:status(reasonCode)` — the cron_run_log detail element for one result. */
export function resultTag(r: SyncResult): string {
  return `${r.seriesSlug}:${r.status}${r.reasonCode ? `(${r.reasonCode})` : ""}`;
}

function deferredSuffix(results: SyncResult[]): string {
  const busy = results.filter((r) => r.status === "skipped-lock-busy").length;
  return busy > 0 ? ` | deferred (lock busy, next run retries): ${busy}` : "";
}

export function stepOutcome(results: SyncResult[]): StepOutcome {
  const status: StepStatus = results.some((r) => r.status === "error") ? "failure" : "success";
  return { status, detail: results.map(resultTag).join(", ") + deferredSuffix(results) };
}

/** True when the PBS LSM result is a database-side failure (source rejected, timeout, unauthorized, …) that must not be hidden
 *  by the EasyData fallback. A PBS *website* failure carries no outcomeClass and keeps falling back silently, as before. */
function isDatabaseFailure(r: SyncResult): boolean {
  return r.status === "error" && r.outcomeClass !== undefined && outcomeClassFailsRun(r.outcomeClass);
}

/**
 * Step 7 (LSM): PBS is primary, EasyData the fallback. Before Patch v3 the step status depended only on EasyData, so a PBS
 * release the database refused (e.g. a stale observation) or a PBS database timeout was reported as success. Now either
 * fails the step.
 */
export function lsmStepOutcome(pbs: SyncResult, easy: SyncResult): StepOutcome & { reportResult: SyncResult } {
  const pbsFailed = isDatabaseFailure(pbs);
  const status: StepStatus = easy.status === "error" || pbsFailed ? "failure" : "success";
  const detail = `PBS:${resultTag(pbs)}${pbsFailed ? ` [${pbs.detail}]` : ""} → EasyData:${resultTag(easy)}: ${easy.detail}${deferredSuffix([pbs, easy])}`;
  // The result shown in the summary / counted in totalFailed: the PBS failure unless EasyData released the month.
  const reportResult = pbsFailed && easy.status !== "synced" && easy.status !== "error" ? pbs : easy;
  return { status, detail, reportResult };
}
