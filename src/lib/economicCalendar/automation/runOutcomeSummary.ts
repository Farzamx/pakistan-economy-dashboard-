// Reads a sync-pipeline cron_run_log `detail` (written by syncStepStatus.ts: "slug:status(reasonCode), …") back into the
// monitoring categories the admin pages show. Pure, no schema change: the detail string is the only stored form.

export type RunOutcomeCategory =
  | "released"
  | "no_new_release"
  | "duplicate_refused"
  | "source_rejected"
  | "lock_contention"
  | "database_timeout"
  | "unexpected_failure";

export const RUN_OUTCOME_LABEL: Record<RunOutcomeCategory, string> = {
  released: "released",
  no_new_release: "no new release",
  duplicate_refused: "duplicate refused",
  source_rejected: "invalid / stale / future source",
  lock_contention: "lock contention (deferred)",
  database_timeout: "database timeout",
  unexpected_failure: "failure",
};

/** Severity order for display: failures first. */
export const RUN_OUTCOME_ORDER: RunOutcomeCategory[] = [
  "unexpected_failure",
  "database_timeout",
  "source_rejected",
  "lock_contention",
  "duplicate_refused",
  "released",
  "no_new_release",
];

const SOURCE_REASONS = new Set([
  "missing_observation_date",
  "invalid_observation_date",
  "observation_too_stale",
  "observation_in_future",
  "observation_month_mismatch",
]);

// slug:status or slug:status(reason) — slug and status are [a-z0-9-]; reason is [a-z_:]
const TAG = /([a-z0-9][a-z0-9-]*):(synced|error|skipped-[a-z-]+)(?:\(([a-z_:]+)\))?/g;

export function categorize(status: string, reasonCode: string | undefined): RunOutcomeCategory {
  if (status === "synced") return "released";
  if (status === "skipped-already-released") return "duplicate_refused";
  if (status === "skipped-lock-busy") return "lock_contention";
  if (status === "error") {
    if (reasonCode && SOURCE_REASONS.has(reasonCode)) return "source_rejected";
    if (reasonCode?.startsWith("database_timeout")) return "database_timeout";
    return "unexpected_failure";
  }
  return "no_new_release";
}

/** The cron_run_log job names written by the release steps of the sync pipeline (syncPipeline.ts steps 3–7). */
export const RELEASE_STEP_JOBS = ["cpi-pbs-sync", "trade-balance-sync", "fx-reserves-sync", "sbp-actual-value-sync", "lsm-pbs-sync", "lsm-yoy-sync"] as const;

export interface SeriesAttempt {
  slug: string;
  status: string;
  reasonCode?: string;
  category: RunOutcomeCategory;
  at: string;
  jobName: string;
}

/**
 * The latest attempt per series slug across release-step runs (any order in; newest wins). Within one LSM detail
 * ("PBS:lsm-yoy:… → EasyData:lsm-yoy:…") the LAST tag is the final word for that run, except that a failing tag is never
 * overwritten by a non-failing one from the same run (a PBS database failure must stay visible).
 */
export function latestAttemptPerSeries(runs: { jobName: string; startedAt: string; detail: string | null }[]): Map<string, SeriesAttempt> {
  const out = new Map<string, SeriesAttempt>();
  const sorted = [...runs].sort((a, b) => (Date.parse(b.startedAt) || 0) - (Date.parse(a.startedAt) || 0));
  for (const run of sorted) {
    const thisRun = new Map<string, SeriesAttempt>();
    for (const m of (run.detail ?? "").matchAll(TAG)) {
      const a: SeriesAttempt = { slug: m[1], status: m[2], reasonCode: m[3], category: categorize(m[2], m[3]), at: run.startedAt, jobName: run.jobName };
      const prev = thisRun.get(a.slug);
      if (prev && prev.status === "error" && a.status !== "error") continue;
      thisRun.set(a.slug, a);
    }
    for (const [slug, a] of thisRun) if (!out.has(slug)) out.set(slug, a);
  }
  return out;
}

/** Counts per category found in a run detail; empty when the detail carries no per-series tags (other jobs). */
export function summarizeRunDetail(detail: string | null): Partial<Record<RunOutcomeCategory, number>> {
  const out: Partial<Record<RunOutcomeCategory, number>> = {};
  if (!detail) return out;
  for (const m of detail.matchAll(TAG)) {
    const c = categorize(m[2], m[3]);
    out[c] = (out[c] ?? 0) + 1;
  }
  return out;
}
