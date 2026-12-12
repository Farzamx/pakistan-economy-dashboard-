// Phase 6 pre-production: the ingestion watchdog runs TWICE a day (09:00 and 21:00 UTC) instead of once. These tests pin the
// schedule change to exactly one added vercel.json entry and simulate 30 days of twice-daily runs, with the observed
// production start-time drift (0-25 min) and the 50-row run-log retention, to prove that nothing about alerting changes
// except detection latency: no duplicate alert, reminders still every 72 h, no alert before activation, independent jobs.

import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, vi } from "vitest";
import type { CronRunRecord } from "@/lib/cronLogging";

const getCronRunHistoryMock = vi.hoisted(() => vi.fn());
const logCronRunMock = vi.hoisted(() => vi.fn());
const sendEmailMock = vi.hoisted(() => vi.fn());
const fetchMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/cronLogging", () => ({ getCronRunHistory: getCronRunHistoryMock, logCronRun: logCronRunMock }));
vi.mock("@/lib/email/resend", () => ({ sendEmail: sendEmailMock }));
vi.stubGlobal("fetch", fetchMock);

const { runIngestionWatchdog, SBP_MONITOR_JOB, SBP_GITHUB_RUNNER_MONITOR_JOB } = await import("@/lib/ingestionWatchdog");
const { alertsToNotify } = await import("@/lib/sourcePublication/publicationStatus");
type Job = import("@/lib/ingestionWatchdog").IngestionMonitorJob;

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const HOUR = 3_600_000;
const T0 = new Date("2027-01-04T09:00:00.000Z"); // a 09:00 UTC slot
const RETENTION = 50; // log_cron_run keeps the newest 50 rows per job

/** Deterministic start-time drift within the observed 0..1473 s spread (no Math.random). */
function drift(seed0: number) {
  let seed = seed0;
  return () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return (seed / 2147483648) * 1473 * 1000;
  };
}

function reset() {
  getCronRunHistoryMock.mockReset();
  logCronRunMock.mockReset();
  sendEmailMock.mockReset();
  fetchMock.mockReset();
  logCronRunMock.mockResolvedValue(undefined);
  sendEmailMock.mockResolvedValue({ success: true, id: "m" });
  fetchMock.mockRejectedValue(new Error("network disabled in tests"));
  process.env.ADMIN_EMAIL = "ops@example.com";
  delete process.env.SBP_GITHUB_RUNNER_ACTIVE_SINCE;
}

/**
 * Runs `job`'s watchdog at every 12-hour slot for `days` days, feeding back each row it logs (newest first, trimmed to the
 * retention window) exactly as cron_run_log would. Returns the run indices at which an e-mail went out, and the e-mail keys.
 */
async function simulateTwiceDaily(job: Job, ingestionRows: CronRunRecord[], days: number, seed: number, beforeRun?: (i: number, at: Date) => void) {
  const next = drift(seed);
  const ledger: CronRunRecord[] = [];
  const alertRuns: number[] = [];
  const keys: string[] = [];
  for (let i = 0; i < days * 2; i++) {
    const at = new Date(T0.getTime() + i * 12 * HOUR + next());
    beforeRun?.(i, at);
    getCronRunHistoryMock.mockImplementation(async (name: string) => (name === job.ingestionJobName ? ingestionRows : name === job.watchdogJobName ? ledger.slice(0, RETENTION) : []));
    logCronRunMock.mockClear();
    const before = sendEmailMock.mock.calls.length;
    await runIngestionWatchdog(job, at);
    if (sendEmailMock.mock.calls.length > before) {
      alertRuns.push(i);
      keys.push(sendEmailMock.mock.calls.at(-1)![1] as string);
    }
    const [, , status, detail] = logCronRunMock.mock.calls[0];
    ledger.unshift({ jobName: job.watchdogJobName, startedAt: at.toISOString(), finishedAt: new Date(at.getTime() + 2000).toISOString(), durationMs: 2000, status, detail });
  }
  return { alertRuns, keys, ledger };
}

const success = (job: Job, at: Date): CronRunRecord => ({
  jobName: job.ingestionJobName,
  startedAt: at.toISOString(),
  finishedAt: at.toISOString(),
  durationMs: 1,
  status: "success",
  detail: job.runFilter ? "targeted | runner=github-hosted-production" : null,
});

describe("vercel.json — the only schedule change is a second watchdog run", () => {
  const crons = (JSON.parse(fs.readFileSync(path.join(ROOT, "vercel.json"), "utf8")) as { crons: { path: string; schedule: string }[] }).crons;

  it("the watchdog runs at 09:00 and 21:00 UTC", () => {
    expect(crons.filter((c) => c.path === "/api/cron/sbp-ingestion-watchdog").map((c) => c.schedule)).toEqual(["0 9 * * *", "0 21 * * *"]);
  });

  it("every other cron is exactly as before (none added, removed or moved)", () => {
    expect(crons.filter((c) => c.path !== "/api/cron/sbp-ingestion-watchdog")).toEqual([
      { path: "/api/revalidate-fx", schedule: "0 3 * * *" },
      { path: "/api/cron/sync-economic-calendar", schedule: "0 7 * * *" },
      { path: "/api/cron/sync-economic-calendar", schedule: "0 12 * * *" },
      { path: "/api/cron/sync-economic-calendar", schedule: "0 14 * * *" },
      { path: "/api/cron/sync-economic-calendar", schedule: "0 18 * * *" },
      { path: "/api/cron/process-notification-jobs", schedule: "0 20 * * *" },
      { path: "/api/cron/weekly-intelligence", schedule: "0 6 * * 1" },
      { path: "/api/cron/macro-intelligence-snapshot", schedule: "0 10 * * *" },
    ]);
  });

  it("the stale thresholds are unchanged: laptop SBP 36 h, GitHub runner 30 h (only how soon they are noticed changes)", () => {
    expect(SBP_MONITOR_JOB.staleAfterHours).toBe(36);
    expect(SBP_GITHUB_RUNNER_MONITOR_JOB.staleAfterHours).toBe(30);
  });
});

describe("30 days of twice-daily runs, with drift and 50-row retention", () => {
  it("laptop SBP job, stale throughout: one initial alert, then a reminder every 72 h (every 6th run), never a duplicate", async () => {
    reset();
    const job = SBP_MONITOR_JOB;
    const last = success(job, new Date(T0.getTime() - 40 * HOUR));
    const { alertRuns, keys } = await simulateTwiceDaily(job, [last], 30, 12345);
    expect(alertRuns).toEqual([0, 6, 12, 18, 24, 30, 36, 42, 48, 54]);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys[0]).toBe(`${job.watchdogJobName}-${last.finishedAt}`);
    for (const k of keys.slice(1)) expect(k).toMatch(new RegExp(`^${job.watchdogJobName}-${last.finishedAt}-reminder-after-`));
  });

  it("GitHub runner job, activated and stale throughout: same cadence, never a duplicate", async () => {
    reset();
    process.env.SBP_GITHUB_RUNNER_ACTIVE_SINCE = "2026-12-01T00:00:00Z";
    const job = SBP_GITHUB_RUNNER_MONITOR_JOB;
    const last = success(job, new Date(T0.getTime() - 31 * HOUR));
    const { alertRuns, keys } = await simulateTwiceDaily(job, [last], 30, 777);
    expect(alertRuns).toEqual([0, 6, 12, 18, 24, 30, 36, 42, 48, 54]);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("GitHub runner job, NOT activated: 60 runs, zero e-mails, zero GitHub reads, every row 'skipped'", async () => {
    reset();
    const job = SBP_GITHUB_RUNNER_MONITOR_JOB;
    const { alertRuns, ledger } = await simulateTwiceDaily(job, [], 30, 99);
    expect(alertRuns).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(new Set(ledger.map((r) => r.status))).toEqual(new Set(["skipped"]));
  });

  it("GitHub runner activated mid-way with no run ever succeeding: silent through the 30 h grace, then exactly one alert at the first run past it", async () => {
    reset();
    const job = SBP_GITHUB_RUNNER_MONITOR_JOB;
    let activatedAt: Date | null = null;
    const { alertRuns } = await simulateTwiceDaily(job, [], 10, 4242, (i, at) => {
      if (i === 4) {
        activatedAt = at;
        process.env.SBP_GITHUB_RUNNER_ACTIVE_SINCE = at.toISOString();
      }
    });
    expect(activatedAt).not.toBeNull();
    // Runs 4..6 are within 30 h of activation (0, ~12, ~24 h); run 7 (~36 h) is the first past it.
    expect(alertRuns[0]).toBe(7);
    expect(alertRuns.filter((r) => r < 13)).toEqual([7]); // the next one is the 72 h reminder (run 13)
    expect(alertRuns).toEqual([7, 13, 19]); // then every 72 h

  });

  it("detection latency: a laptop success that goes 36 h stale is alerted within 12 h of crossing, not 24 h", async () => {
    reset();
    const job = SBP_MONITOR_JOB;
    // Last success 30 h before T0: stale (> 36 h) from 6 h after T0; the 21:00 run (T0 + 12 h) catches it.
    const last = success(job, new Date(T0.getTime() - 30 * HOUR));
    const { alertRuns } = await simulateTwiceDaily(job, [last], 2, 5);
    expect(alertRuns[0]).toBe(1);
  });

  it("the two SBP jobs stay independent across the same simulated days", async () => {
    reset();
    process.env.SBP_GITHUB_RUNNER_ACTIVE_SINCE = "2026-12-01T00:00:00Z";
    const ghHealthy = { ...success(SBP_GITHUB_RUNNER_MONITOR_JOB, T0) };
    const gh = await simulateTwiceDaily(SBP_GITHUB_RUNNER_MONITOR_JOB, [ghHealthy], 1, 1); // healthy for the first ~30 h
    expect(gh.alertRuns).toEqual([]);
    reset();
    const laptopStale = success(SBP_MONITOR_JOB, new Date(T0.getTime() - 40 * HOUR));
    const lap = await simulateTwiceDaily(SBP_MONITOR_JOB, [laptopStale], 1, 1);
    expect(lap.alertRuns).toEqual([0]);
  });
});

describe("publication-alert reminders (same route) at a 12-hour cadence", () => {
  it("an open alert is re-sent every 72 h (every 6th run), never on the runs in between", () => {
    const next = drift(31337);
    let lastNotifiedAt: string | null = null;
    const sentRuns: number[] = [];
    for (let i = 0; i < 60; i++) {
      const at = new Date(T0.getTime() + i * 12 * HOUR + next());
      const due = alertsToNotify(
        [{ id: "a", indicatorKey: "sbp:policyRate", condition: "published-not-ingested", severity: "warning", detail: "", openedAt: T0.toISOString(), lastNotifiedAt, notifyCount: sentRuns.length, isNew: i === 0, escalated: false }] as never,
        at,
      );
      if (due.length > 0) {
        sentRuns.push(i);
        lastNotifiedAt = new Date(at.getTime() + 2000).toISOString();
      }
    }
    expect(sentRuns).toEqual([0, 6, 12, 18, 24, 30, 36, 42, 48, 54]);
  });
});
