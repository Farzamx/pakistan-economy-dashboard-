// Monitoring of the GitHub-hosted SBP runner (Phase 6, G2): the pieces the generic dead-man's switch
// (src/lib/ingestionWatchdog.ts, job SBP_GITHUB_RUNNER_MONITOR_JOB) plugs in for this one job.
//
// SOURCE OF TRUTH FOR "LAST SUCCESSFUL GITHUB RUN"
//   Production cron_run_log rows with job_name = 'sbp-publication-check', status = 'success' and the exact detail field
//   `runner=github-hosted-production` (written by scripts/ingestSbp.ts at the end of every run that reached the database;
//   PEIC_RUNNER_NAME is set by .github/workflows/sbp-production-check.yml). Read by the Vercel watchdog through
//   read_cron_run_history with VERCEL's copy of the worker secret. Rows from any other runner (a Task Scheduler host, the
//   Staging test runner) never count. When the 50-row window no longer holds that success, the watchdog's own ledger
//   (job 'sbp-github-runner-watchdog', field `last-success=`) carries it forward, exactly as for every other monitored job.
//
// WHY THERE IS A SECOND, INDEPENDENT SOURCE
//   A run whose database credentials are rejected (a wrong worker secret in the GitHub environment) exits BEFORE it can write a
//   row, and so does a schedule that stopped. From cron_run_log alone those two look identical: nothing. The watchdog therefore
//   also reads GitHub's own PUBLIC run history for the workflow (no token, no secret; a public repository's Actions metadata),
//   only when the job is already unhealthy. That source does not depend on the worker secret whose failure it diagnoses, and
//   it can only add an explanation: if GitHub cannot be reached the alert is still sent, with the cause marked unknown.
//
// ACTIVATION
//   The watchdog must not alert before the runner exists in Production. Activation is an explicit owner action: setting the
//   Vercel (Production) environment variable SBP_GITHUB_RUNNER_ACTIVE_SINCE to the ISO time the schedule was switched on.
//   Unset or empty: "not-activated" (evaluated and recorded, never alerted). Set: monitored, with a grace of one threshold
//   (30 h) after that time before a missing first success alerts. A value that cannot be parsed counts as activated with no
//   grace (it fails toward alerting, so a typo cannot silence the watchdog); a value in the future counts as not yet active.

import type { CronRunRecord } from "@/lib/cronLogging";

export const GITHUB_RUNNER_NAME = "github-hosted-production";
export const GITHUB_RUNNER_ACTIVATION_ENV = "SBP_GITHUB_RUNNER_ACTIVE_SINCE";
export const GITHUB_RUNNER_REPOSITORY = "Farzamx/pakistan-economy-dashboard-";
export const GITHUB_RUNNER_WORKFLOW_FILE = "sbp-production-check.yml";
/** Four scheduled ticks a day = one every 6 h; 30 h = five consecutive ticks missed (more than one full day). */
export const GITHUB_RUNNER_EXPECTED_INTERVAL_HOURS = 6;
export const GITHUB_RUNNER_STALE_AFTER_HOURS = 30;

const MS_PER_HOUR = 60 * 60 * 1000;
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/;

/** True for a cron_run_log row written by the GitHub-hosted Production runner (exact `runner=` field, not a substring). */
export function isGithubRunnerRow(run: CronRunRecord): boolean {
  return (run.detail ?? "").split("|").some((part) => part.trim() === `runner=${GITHUB_RUNNER_NAME}`);
}

/** null = not activated (never alert). Otherwise activated; `activeSince` null = no grace period (unparseable value). */
export function githubRunnerActivation(env: Record<string, string | undefined>, now: Date): { activeSince: string | null } | null {
  const raw = (env[GITHUB_RUNNER_ACTIVATION_ENV] ?? "").trim();
  if (raw === "") return null;
  const ms = Date.parse(raw);
  if (!ISO_INSTANT.test(raw) || !Number.isFinite(ms)) return { activeSince: null };
  if (ms > now.getTime()) return null;
  return { activeSince: new Date(ms).toISOString() };
}

export interface GithubWorkflowRun {
  createdAt: string;
  event: string;
  status: string;
  conclusion: string | null;
}

export type GithubRunEvidence = { available: true; runs: GithubWorkflowRun[] } | { available: false; reason: string };

/**
 * GitHub's public run history for the Production workflow on main (newest first, at most 20). Unauthenticated, 5 s timeout,
 * never throws. Only metadata (time, trigger, status, conclusion) is kept; nothing from the response reaches an e-mail verbatim.
 */
export async function fetchGithubRunEvidence(fetchImpl: typeof fetch = fetch): Promise<GithubRunEvidence> {
  const url = `https://api.github.com/repos/${GITHUB_RUNNER_REPOSITORY}/actions/workflows/${GITHUB_RUNNER_WORKFLOW_FILE}/runs?branch=main&per_page=20`;
  try {
    const res = await fetchImpl(url, {
      headers: { accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "peic-ingestion-watchdog" },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return { available: false, reason: `GitHub answered HTTP ${res.status}` };
    const body = (await res.json()) as { workflow_runs?: Array<Record<string, unknown>> };
    if (!Array.isArray(body.workflow_runs)) return { available: false, reason: "GitHub's answer had no run list" };
    const runs = body.workflow_runs
      .map((r) => ({
        createdAt: typeof r.created_at === "string" ? r.created_at : "",
        event: typeof r.event === "string" ? r.event : "",
        status: typeof r.status === "string" ? r.status : "",
        conclusion: typeof r.conclusion === "string" ? r.conclusion : null,
      }))
      .filter((r) => Number.isFinite(Date.parse(r.createdAt)));
    return { available: true, runs };
  } catch (err) {
    return { available: false, reason: err instanceof Error && err.name === "TimeoutError" ? "GitHub did not answer within 5 s" : "GitHub could not be reached" };
  }
}

export type GithubRunnerCondition =
  | "operating"
  | "sbp-key-rejected"
  | "sbp-edge-refusing"
  | "execution-failing"
  | "failing-before-logging"
  | "runs-not-logging"
  | "schedule-stopped"
  | "no-runs-recorded";

/**
 * Pure: why the GitHub runner is (un)healthy, from its own cron_run_log rows (already filtered to this runner) and, when given,
 * GitHub's run history. Classification only; whether an alert is sent is decided by the generic watchdog from the last success.
 */
export function classifyGithubRunner(runs: CronRunRecord[], now: Date, external?: GithubRunEvidence | null): { condition: GithubRunnerCondition; lines: string[] } {
  const windowStart = now.getTime() - GITHUB_RUNNER_STALE_AFTER_HOURS * MS_PER_HOUR;
  const byTime = [...runs].filter((r) => Number.isFinite(Date.parse(r.finishedAt))).sort((a, b) => Date.parse(b.finishedAt) - Date.parse(a.finishedAt));
  const lastSuccess = byTime.find((r) => r.status === "success");
  if (lastSuccess && Date.parse(lastSuccess.finishedAt) >= windowStart) {
    return { condition: "operating", lines: [`The GitHub runner last completed successfully at ${lastSuccess.finishedAt}.`] };
  }

  const recent = byTime.filter((r) => Date.parse(r.finishedAt) >= windowStart);
  const latestFailure = recent.find((r) => r.status === "failure");
  if (latestFailure) {
    const d = latestFailure.detail ?? "";
    if (/credentials-rejected|HTTP 401|rejected the API key/i.test(d)) {
      return { condition: "sbp-key-rejected", lines: ["The runner reaches the database, but SBP rejects the EasyData access credential (HTTP 401).", "Renew it in the EasyData portal and update the copy stored in the sbp-production GitHub environment (and the laptop's copy)."] };
    }
    if (/edge refused|HTTP 403|HTTP 429|source-unavailable|blocked at SBP/i.test(d)) {
      return { condition: "sbp-edge-refusing", lines: ["The runner reaches the database, but SBP's edge refuses its requests (HTTP 403/429).", "Do not re-run in a loop; the laptop sweep from another network keeps the ledger current. If it persists for days, pause the workflow."] };
    }
    return { condition: "execution-failing", lines: [`The runner's latest recorded run failed at ${latestFailure.finishedAt}; read that cron_run_log row for the reason.`] };
  }

  // Nothing recorded in the window: either nothing ran, or runs ended before they could write a row.
  if (!external) {
    return { condition: "no-runs-recorded", lines: ["No GitHub runner run was recorded in the last 30 h. Either the schedule stopped, or runs fail before they can log (for example rejected database credentials in the sbp-production environment).", "Check the workflow's run history in the GitHub Actions tab."] };
  }
  if (!external.available) {
    return { condition: "no-runs-recorded", lines: ["No GitHub runner run was recorded in the last 30 h, and GitHub's run history could not be read to tell why.", "Check the workflow's run history in the GitHub Actions tab: a stopped schedule and rejected database credentials look the same from the database."] };
  }
  const ghRecent = external.runs.filter((r) => Date.parse(r.createdAt) >= windowStart);
  if (ghRecent.length === 0) {
    return { condition: "schedule-stopped", lines: ["GitHub shows no run of the Production workflow in the last 30 h: the schedule is not firing.", "Check that SBP_PRODUCTION_SCHEDULE_ENABLED is still \"true\" and that GitHub has not disabled the scheduled workflow (it does so after 60 days without repository activity)."] };
  }
  const failed = ghRecent.filter((r) => r.conclusion === "failure" || r.conclusion === "startup_failure");
  if (failed.length > 0) {
    return { condition: "failing-before-logging", lines: [`GitHub shows ${failed.length} failed run(s) of the Production workflow in the last 30 h, but none reached the run log.`, "That is the signature of a refused target (the Production guard) or rejected database credentials: check the failed step and the sbp-production environment settings."] };
  }
  return { condition: "runs-not-logging", lines: [`GitHub shows ${ghRecent.length} run(s) in the last 30 h that did not fail, yet none was recorded as a successful runner run.`, "Runs may be skipped, waiting for an approval, or cancelled: check the workflow's run history."] };
}
