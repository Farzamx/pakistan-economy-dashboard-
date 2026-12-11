import { NextResponse } from "next/server";
import { runSyncPipeline } from "@/lib/economicCalendar/automation/syncPipeline";
import { detectTriggerMeta } from "@/lib/economicCalendar/automation/schedulerMeta";
import { logSyncTrigger } from "@/lib/syncTriggerLog";
import { isAuthorizedCronRequest } from "@/lib/auth/cronAuth";

// Scheduler-agnostic sync endpoint — Phase 4 (Part 1).
//
// This route is a thin HTTP adapter. It has three responsibilities:
//   1. Authenticate the caller (CRON_SECRET bearer token).
//   2. Detect which scheduler triggered this invocation from request headers.
//   3. Call the scheduler-agnostic sync pipeline (syncPipeline.ts) and log
//      the trigger metadata.
//
// The sync pipeline itself (syncPipeline.ts) has no knowledge of HTTP,
// schedulers, or this route — it can be called from any context.
//
// Supported schedulers (all send Authorization: Bearer ${CRON_SECRET}):
//   • Vercel Cron             (sends x-vercel-deployment-id)
//   • GitHub Actions          (send x-github-run-id / x-github-workflow)
//   • Railway Cron            (User-Agent contains "railway")
//   • Render Cron             (sends x-render-origin-region)
//   • EasyCron / cron-job.org (User-Agent pattern)
//   • GitLab Scheduled        (sends x-gitlab-event)
//   • Any HTTP scheduler      (set x-scheduler-name: <name> to self-identify)
//
// maxDuration is Vercel-specific; other platforms ignore it.
export const maxDuration = 300;

export async function GET(request: Request) {
  // ── Authentication ─────────────────────────────────────────────────────────
  if (!isAuthorizedCronRequest(request)) {
    return new NextResponse("Unauthorized", { status: 401 });
  }

  const triggeredAt = new Date();
  const meta = detectTriggerMeta(request.headers);

  // ── Run the sync pipeline ─────────────────────────────────────────────────
  const result = await runSyncPipeline(meta);

  // ── Log the trigger (best-effort internally — logSyncTrigger swallows its
  // own errors and never throws — but MUST be awaited here: on Vercel, the
  // function's execution context can be frozen/recycled the instant
  // NextResponse.json(...) is returned, so a fire-and-forget `void` call
  // risked silently losing sync_trigger_log entries, especially on this
  // route's every-15-minutes GitHub Actions cadence. Production-hardening
  // audit, 2026-07-18.
  await logSyncTrigger({
    triggeredAt,
    finishedAt: new Date(),
    schedulerName: meta.schedulerName,
    triggerType: meta.triggerType,
    schedulerVersion: meta.schedulerVersion,
    requestId: meta.requestId,
    authMethod: meta.authMethod,
    jobsSummary: result.jobsSummary,
    totalSynced: result.totalSynced,
    totalFailed: result.totalFailed,
  });

  // Per-step outcome (job name + status only; details stay in cron_run_log). The HTTP status stays 200 whenever the pipeline
  // ran — Vercel cron and other schedulers keep their behaviour — and the GitHub workflow fails the run from these fields
  // (scripts/ci/evaluate-cron-response.mjs), so a failed step can no longer hide behind a green run.
  const jobsSummary = result.jobsSummary.map((j) => ({ jobName: j.jobName, status: j.status }));
  const failedSteps = jobsSummary.filter((j) => j.status === "failure").map((j) => j.jobName);

  return NextResponse.json({
    ok: failedSteps.length === 0 && result.totalFailed === 0,
    failedSteps,
    jobsSummary,
    ranAt: result.triggeredAt,
    scheduler: meta.schedulerName,
    durationMs: result.totalDurationMs,
    totalSynced: result.totalSynced,
    totalFailed: result.totalFailed,
    officialCalendars: result.officialCalendars,
    gapDetection: result.gapDetection,
    cpiPbsResults: result.cpiPbsResults,
    tradeBalanceResults: result.tradeBalanceResults,
    fxReservesResult: result.fxReservesResult,
    fxReservesLedger: result.fxReservesLedger,
    results: result.syncResults,
    lsmResult: result.lsmResult,
    notifications: result.notifications,
    freshnessAudit: result.freshnessAudit,
    postReleaseVerification: result.postReleaseVerification,
    summary: result.summary,
  });
}
