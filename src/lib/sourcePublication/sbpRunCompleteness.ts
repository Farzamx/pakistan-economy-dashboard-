// Partial-failure reporting for the SBP runners (18 Dec 2026, post-rotation audit finding B4).
//
// THE GAP
//   cron_run_log.status only allows 'success' | 'failure' | 'skipped' (migration 0020; changing it is a schema change). Both SBP
//   modes log 'success' when SOME series failed: the sweep fails only when EVERY series failed, the targeted check only when no
//   check succeeded or a recovery failed. The watchdogs key on the last 'success', so a run in which, say, 5 of 22 series failed
//   every day for a week never alerted; the failures were visible only in the free-text detail.
//
// THE FIX (no schema change)
//   1. Every run now writes an explicit, machine-readable `partial-failure=<n>/<total>:<labels>` field when some, but not all,
//      of its series failed (scripts/ingestSbp.ts). Status semantics are unchanged.
//   2. isCompleteSbpRun() decides from a row whether a run was COMPLETE: a 'success' with no failed series. It reads the new
//      field AND the counters both modes have always written ("| 3 failed |", "| 2 source unavailable |", "| 1 metadata
//      unusable |", "Recovery: x failed"), so it also judges rows from hosts still running older code (the laptop, c233325).
//   3. Two extra watchdog jobs (src/lib/ingestionWatchdog.ts) monitor the age of the last COMPLETE run, one per host, with the
//      generic dead-man's switch: same episode, alert-once and 72 h reminder logic, their own watchdog ledgers.

import type { CronRunRecord } from "@/lib/cronLogging";

export const PARTIAL_FAILURE_FIELD = "partial-failure=";

/** The detail field for a run where some, not all, series failed; null when none failed or all failed (status covers that). */
export function partialFailureField(failedLabels: string[], total: number): string | null {
  const n = failedLabels.length;
  if (n === 0 || total <= 0 || n >= total) return null;
  return `${PARTIAL_FAILURE_FIELD}${n}/${total}:${failedLabels.join(",")}`;
}

function fields(detail: string | null | undefined): string[] {
  return (detail ?? "").split("|").map((p) => p.trim());
}

/** The integer in an exact `<n> <suffix>` field (e.g. "3 failed"), or null when the row has no such field. */
function counter(parts: string[], suffix: string): number | null {
  const re = new RegExp(`^(\\d+) ${suffix}$`);
  for (const p of parts) {
    const m = re.exec(p);
    if (m) return Number(m[1]);
  }
  return null;
}

/** Labels of the series a row says failed, as far as the row tells (best effort, for alert text only). */
export function failedSeriesOf(run: CronRunRecord): string[] {
  const parts = fields(run.detail);
  const pf = parts.find((p) => p.startsWith(PARTIAL_FAILURE_FIELD));
  if (pf) {
    const labels = pf.slice(PARTIAL_FAILURE_FIELD.length).split(":")[1] ?? "";
    return labels.split(",").map((s) => s.trim()).filter(Boolean);
  }
  const out = new Set<string>();
  for (const p of parts) {
    for (const prefix of ["Failed: ", "Unavailable: ", "Unusable metadata: "]) {
      if (!p.startsWith(prefix)) continue;
      for (const item of p.slice(prefix.length).split(";")) {
        const label = item.trim().split(/[\s(]/)[0];
        if (label) out.add(label);
      }
    }
    if (p.startsWith("Recovery: ")) {
      for (const item of p.slice("Recovery: ".length).split(";")) {
        const [label, status] = item.trim().split(/\s+/);
        if (label && status === "failed") out.add(label);
      }
    }
  }
  return [...out];
}

/**
 * True for a run that completed with NO failed series: status 'success', no partial-failure field, and every failure
 * counter the row carries at zero. A 'failure' or 'skipped' row is never complete.
 */
export function isCompleteSbpRun(run: CronRunRecord): boolean {
  if (run.status !== "success") return false;
  const parts = fields(run.detail);
  if (parts.some((p) => p.startsWith(PARTIAL_FAILURE_FIELD))) return false;
  for (const suffix of ["failed", "source unavailable", "metadata unusable"]) {
    const n = counter(parts, suffix);
    if (n !== null && n > 0) return false;
  }
  return failedSeriesOf(run).length === 0;
}

/** For the completeness watchdogs' diagnosis: what the most recent incomplete runs reported. Pure. */
/** Whole hours or days+hours, for diagnosis text (kept local: ingestionWatchdog imports this module). */
function age(ms: number): string {
  const h = Math.max(0, Math.floor(ms / 3_600_000));
  return h < 48 ? `${h}h` : `${Math.floor(h / 24)}d ${h % 24}h`;
}

/**
 * For the completeness watchdogs' diagnosis. Pure. Describes the job relative to its LAST COMPLETE run, so the text matches
 * the state the evaluator computes from that same run (it never contradicts a complete run that exists in the history):
 *   no-runs            nothing on record at all;
 *   never-complete     runs on record, none of them complete;
 *   stale-complete     a complete run exists but is older than the threshold, and no partial run has completed since;
 *   partial-failures:… runs completed after the last complete one (or with none ever), with some series failing;
 *   recent-complete    the last complete run is within the threshold.
 * `history` is bounded (cron_run_log keeps 50 rows per job), so "never" means "not in the recorded history".
 */
export function describeIncompleteRuns(
  runs: CronRunRecord[],
  opts: { now: Date; staleAfterHours: number },
  max = 3,
): { summary: string; lines: string[] } {
  const recent = [...runs]
    .filter((r) => Number.isFinite(Date.parse(r.finishedAt)))
    .sort((a, b) => Date.parse(b.finishedAt) - Date.parse(a.finishedAt));
  if (recent.length === 0) {
    return { summary: "no-runs", lines: ["No run of this job is on record. If the ordinary 'stale' alert for the same job also fired, the host is not running at all and this alert adds nothing."] };
  }
  const lastComplete = recent.find(isCompleteSbpRun) ?? null;
  const since = lastComplete ? recent.filter((r) => Date.parse(r.finishedAt) > Date.parse(lastComplete.finishedAt)) : recent;
  const partialSince = since.filter((r) => r.status === "success" && !isCompleteSbpRun(r));
  const otherSince = since.length - partialSince.length; // failed outright or skipped
  const threshold = `${opts.staleAfterHours}h`;
  const completeLine = lastComplete
    ? `The last complete run (every series succeeded) finished ${lastComplete.finishedAt}, ${age(opts.now.getTime() - Date.parse(lastComplete.finishedAt))} ago.`
    : "No run in the recorded history completed with every series succeeding.";

  if (lastComplete && opts.now.getTime() - Date.parse(lastComplete.finishedAt) <= opts.staleAfterHours * 3_600_000) {
    return {
      summary: "recent-complete",
      lines: [
        `${completeLine} That is within the ${threshold} threshold.`,
        ...(partialSince.length > 0 ? [`${partialSince.length} later run(s) completed with some series failing: ${[...new Set(partialSince.flatMap(failedSeriesOf))].join(", ") || "(not named in the log)"}.`] : []),
      ],
    };
  }
  if (partialSince.length > 0) {
    const shown = partialSince.slice(0, max);
    const series = new Set(shown.flatMap(failedSeriesOf));
    return {
      summary: `partial-failures:${[...series].slice(0, 6).join(",") || "unknown"}`,
      lines: [
        lastComplete ? `${completeLine} That is older than the ${threshold} threshold.` : completeLine,
        `Runs since then are completing, but some series fail in every run:`,
        ...shown.map((r) => `  ${r.finishedAt}: ${failedSeriesOf(r).join(", ") || "(failed series not named in the log)"}`),
        "The other series are ingested normally; the failing ones keep serving their last ingested values.",
      ],
    };
  }
  const tail =
    otherSince > 0
      ? `Since then, ${otherSince} run(s) failed outright or were skipped, and none completed. See the ordinary 'stale' alert for this job.`
      : "No run has finished since then: the host is probably not running. See the ordinary 'stale' alert for this job.";
  return lastComplete
    ? { summary: "stale-complete", lines: [`${completeLine} That is older than the ${threshold} threshold.`, tail] }
    : { summary: "never-complete", lines: [completeLine, tail] };
}
