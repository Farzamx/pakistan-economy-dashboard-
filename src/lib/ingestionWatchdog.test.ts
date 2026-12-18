// Multi-provider dead-man's switch tests — Phase 8.6. Fully mocked: no
// Supabase, no live SBP/World Bank request, no real email. Time is
// injected rather than faked globally, so these are deterministic and
// independent of the machine clock.

import { describe, it, expect, vi } from "vitest";
import type { CronRunRecord } from "@/lib/cronLogging";

const getCronRunHistoryMock = vi.hoisted(() => vi.fn());
const logCronRunMock = vi.hoisted(() => vi.fn());
const sendEmailMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/cronLogging", () => ({
  getCronRunHistory: getCronRunHistoryMock,
  logCronRun: logCronRunMock,
}));
vi.mock("@/lib/email/resend", () => ({ sendEmail: sendEmailMock }));
// Phase 6: the GitHub runner job may read GitHub's public run history. No test in this file may reach the network.
const fetchMock = vi.hoisted(() => vi.fn());
vi.stubGlobal("fetch", fetchMock);

const {
  evaluateIngestionHealth,
  runIngestionWatchdog,
  SBP_MONITOR_JOB,
  WORLD_BANK_MONITOR_JOB,
  NET_LIQUID_RESERVES_MONITOR_JOB,
  FRED_MONITOR_JOB,
  YAHOO_GOLD_MONITOR_JOB,
  PBS_CPI_GROUPS_MONITOR_JOB,
  SBP_GITHUB_RUNNER_MONITOR_JOB,
  SBP_COMPLETE_SWEEP_MONITOR_JOB,
  SBP_COMPLETE_GITHUB_MONITOR_JOB,
  MONITORED_INGESTION_JOBS,
  REMINDER_INTERVAL_HOURS,
} = await import("@/lib/ingestionWatchdog");

/** Activates the GitHub runner job (SBP_GITHUB_RUNNER_ACTIVE_SINCE) long enough ago that no grace period applies. */
function activateGithubRunner(since = "2026-01-01T00:00:00Z") {
  process.env.SBP_GITHUB_RUNNER_ACTIVE_SINCE = since;
}
/** A row as `job` would count it: the GitHub runner job only counts rows tagged runner=github-hosted-production. */
function asJobRow(job: { runFilter?: unknown }, row: CronRunRecord): CronRunRecord {
  return job.runFilter ? { ...row, detail: [row.detail, "runner=github-hosted-production"].filter(Boolean).join(" | ") } : row;
}

const NOW = new Date("2026-08-12T12:00:00.000Z");
const HOUR = 60 * 60 * 1000;

function run(jobName: string, overrides: Partial<CronRunRecord> & { finishedAt: string }): CronRunRecord {
  return {
    jobName,
    startedAt: overrides.finishedAt,
    durationMs: 1000,
    status: "success",
    detail: null,
    ...overrides,
  };
}

/** A success `hours` before NOW, for the given ingestion job. */
function successAgo(jobName: string, hours: number): CronRunRecord {
  return run(jobName, { finishedAt: new Date(NOW.getTime() - hours * HOUR).toISOString() });
}

/** Routes each job name to its own history, mirroring the real per-job-scoped read pattern. */
function mockHistories(byJobName: Record<string, CronRunRecord[]>) {
  getCronRunHistoryMock.mockImplementation(async (jobName: string) => byJobName[jobName] ?? []);
}

function resetAll() {
  getCronRunHistoryMock.mockReset();
  logCronRunMock.mockReset();
  sendEmailMock.mockReset();
  logCronRunMock.mockResolvedValue(undefined);
  sendEmailMock.mockResolvedValue({ success: true, id: "msg_1" });
  process.env.ADMIN_EMAIL = "ops@example.com";
  // Default: the GitHub runner is NOT activated (as in Production today). Tests that need it call activateGithubRunner().
  delete process.env.SBP_GITHUB_RUNNER_ACTIVE_SINCE;
  fetchMock.mockReset();
  fetchMock.mockRejectedValue(new Error("network disabled in tests"));
}

describe("A. registry", () => {
  it("contains exactly nine monitored jobs: SBP, World Bank, Net Liquid FX Reserves, FRED, Yahoo Gold, (Phase F.2f) PBS CPI groups, (Phase 6) the SBP GitHub runner and (18 Dec 2026) the two SBP completeness monitors", () => {
    expect(MONITORED_INGESTION_JOBS).toHaveLength(9);
    expect(MONITORED_INGESTION_JOBS).toEqual([SBP_MONITOR_JOB, WORLD_BANK_MONITOR_JOB, NET_LIQUID_RESERVES_MONITOR_JOB, FRED_MONITOR_JOB, YAHOO_GOLD_MONITOR_JOB, PBS_CPI_GROUPS_MONITOR_JOB, SBP_GITHUB_RUNNER_MONITOR_JOB, SBP_COMPLETE_SWEEP_MONITOR_JOB, SBP_COMPLETE_GITHUB_MONITOR_JOB]);
  });

  it("only the PBS CPI job, the GitHub runner job and the completeness monitors have a diagnosis hook: every other job is wired exactly as before", () => {
    expect(MONITORED_INGESTION_JOBS.filter((j) => j.diagnose).map((j) => j.watchdogJobName)).toEqual(["pbs-cpi-groups-ingestion-watchdog", "sbp-github-runner-watchdog", "sbp-ingestion-completeness-watchdog", "sbp-github-runner-completeness-watchdog"]);
  });

  it("Phase 6: only the GitHub runner job and the completeness monitors use the new hooks; the six earlier jobs have none", () => {
    const hooked = new Set([SBP_GITHUB_RUNNER_MONITOR_JOB, SBP_COMPLETE_SWEEP_MONITOR_JOB, SBP_COMPLETE_GITHUB_MONITOR_JOB]);
    for (const job of MONITORED_INGESTION_JOBS.filter((j) => !hooked.has(j))) {
      expect(job.runFilter, job.label).toBeUndefined();
      expect(job.activation, job.label).toBeUndefined();
      expect(job.externalEvidence, job.label).toBeUndefined();
      expect(job.recordRecovery, job.label).toBeUndefined();
    }
  });

  it("every job has a unique ingestionJobName, except the completeness monitors, which re-read an SBP job's rows through a runFilter", () => {
    const primary = MONITORED_INGESTION_JOBS.filter((j) => j !== SBP_COMPLETE_SWEEP_MONITOR_JOB && j !== SBP_COMPLETE_GITHUB_MONITOR_JOB);
    const names = primary.map((j) => j.ingestionJobName);
    expect(new Set(names).size).toBe(names.length);
    expect(SBP_COMPLETE_SWEEP_MONITOR_JOB.ingestionJobName).toBe(SBP_MONITOR_JOB.ingestionJobName);
    expect(SBP_COMPLETE_GITHUB_MONITOR_JOB.ingestionJobName).toBe(SBP_GITHUB_RUNNER_MONITOR_JOB.ingestionJobName);
    expect(SBP_COMPLETE_SWEEP_MONITOR_JOB.runFilter).toBeDefined();
    expect(SBP_COMPLETE_GITHUB_MONITOR_JOB.runFilter).toBeDefined();
  });

  it("every job has a unique watchdogJobName, distinct from every ingestionJobName", () => {
    const watchdogNames = MONITORED_INGESTION_JOBS.map((j) => j.watchdogJobName);
    const ingestionNames = MONITORED_INGESTION_JOBS.map((j) => j.ingestionJobName);
    expect(new Set(watchdogNames).size).toBe(watchdogNames.length);
    for (const w of watchdogNames) expect(ingestionNames).not.toContain(w);
  });

  it("SBP values are unchanged from the pre-Phase-8.6 constants", () => {
    expect(SBP_MONITOR_JOB.ingestionJobName).toBe("sbp-local-ingestion");
    expect(SBP_MONITOR_JOB.watchdogJobName).toBe("sbp-ingestion-watchdog");
    expect(SBP_MONITOR_JOB.expectedIntervalHours).toBe(24);
    expect(SBP_MONITOR_JOB.staleAfterHours).toBe(36);
  });

  it("World Bank cadence matches the actual Phase 8.4 weekly schedule (168h)", () => {
    expect(WORLD_BANK_MONITOR_JOB.ingestionJobName).toBe("worldbank-gdp-growth-ingestion");
    expect(WORLD_BANK_MONITOR_JOB.watchdogJobName).toBe("worldbank-ingestion-watchdog");
    expect(WORLD_BANK_MONITOR_JOB.expectedIntervalHours).toBe(168);
  });

  it("World Bank's threshold is the confirmed, evidence-based value (216h = 168h interval + 48h buffer), not SBP's 36h or a naive copy", () => {
    expect(WORLD_BANK_MONITOR_JOB.staleAfterHours).toBe(216);
    expect(WORLD_BANK_MONITOR_JOB.staleAfterHours).not.toBe(SBP_MONITOR_JOB.staleAfterHours);
    expect(WORLD_BANK_MONITOR_JOB.staleAfterHours).toBeGreaterThan(WORLD_BANK_MONITOR_JOB.expectedIntervalHours);
    expect(WORLD_BANK_MONITOR_JOB.staleAfterHours).toBeLessThan(WORLD_BANK_MONITOR_JOB.expectedIntervalHours * 2); // must fire before a second consecutive miss
  });

  it("Net Liquid FX Reserves matches the actual Phase 8.10C weekly schedule (168h) and job names", () => {
    expect(NET_LIQUID_RESERVES_MONITOR_JOB.ingestionJobName).toBe("netliquidreserves-ingestion");
    expect(NET_LIQUID_RESERVES_MONITOR_JOB.watchdogJobName).toBe("netliquidreserves-ingestion-watchdog");
    expect(NET_LIQUID_RESERVES_MONITOR_JOB.expectedIntervalHours).toBe(168);
  });

  it("Net Liquid FX Reserves reuses World Bank's exact, already-evidenced weekly threshold (same cadence, same scheduler mechanics) rather than a freshly invented number", () => {
    expect(NET_LIQUID_RESERVES_MONITOR_JOB.staleAfterHours).toBe(216);
    expect(NET_LIQUID_RESERVES_MONITOR_JOB.staleAfterHours).toBe(WORLD_BANK_MONITOR_JOB.staleAfterHours);
    expect(NET_LIQUID_RESERVES_MONITOR_JOB.expectedIntervalHours).toBe(WORLD_BANK_MONITOR_JOB.expectedIntervalHours);
    expect(NET_LIQUID_RESERVES_MONITOR_JOB.staleAfterHours).not.toBe(SBP_MONITOR_JOB.staleAfterHours);
  });

  it("FRED matches the actual Phase 8.14 weekly schedule (168h) and job names — ingestionJobName exactly matches ingestFred.ts's cron_run_log JOB_NAME", () => {
    expect(FRED_MONITOR_JOB.ingestionJobName).toBe("fred-monthly-ingestion");
    expect(FRED_MONITOR_JOB.watchdogJobName).toBe("fred-ingestion-watchdog");
    expect(FRED_MONITOR_JOB.expectedIntervalHours).toBe(168);
  });

  it("FRED reuses World Bank's/Net Liquid FX Reserves' exact, already-evidenced weekly threshold (same cadence, same scheduler mechanics, confirmed live in Phase 8.14) rather than a freshly invented number or a blind copy of SBP's 36h", () => {
    expect(FRED_MONITOR_JOB.staleAfterHours).toBe(216);
    expect(FRED_MONITOR_JOB.staleAfterHours).toBe(WORLD_BANK_MONITOR_JOB.staleAfterHours);
    expect(FRED_MONITOR_JOB.staleAfterHours).toBe(NET_LIQUID_RESERVES_MONITOR_JOB.staleAfterHours);
    expect(FRED_MONITOR_JOB.expectedIntervalHours).toBe(WORLD_BANK_MONITOR_JOB.expectedIntervalHours);
    expect(FRED_MONITOR_JOB.staleAfterHours).not.toBe(SBP_MONITOR_JOB.staleAfterHours);
  });

  it("FRED's watchdogJobName is unique and cannot collide with SBP/World Bank/Net Liquid FX Reserves", () => {
    const allWatchdogNames = MONITORED_INGESTION_JOBS.map((j) => j.watchdogJobName);
    expect(allWatchdogNames.filter((n) => n === FRED_MONITOR_JOB.watchdogJobName)).toHaveLength(1);
  });

  it("B/C/D. Yahoo Gold matches the actual Phase 8.18 genuinely-monthly schedule (744h = 31 days) and job names — ingestionJobName exactly matches ingestYahooGold.ts's cron_run_log JOB_NAME", () => {
    expect(YAHOO_GOLD_MONITOR_JOB.ingestionJobName).toBe("yahoo-gold-monthly-ingestion");
    expect(YAHOO_GOLD_MONITOR_JOB.watchdogJobName).toBe("yahoo-gold-monthly-ingestion-watchdog");
    expect(YAHOO_GOLD_MONITOR_JOB.expectedIntervalHours).toBe(744);
  });

  it("E. Yahoo Gold's threshold (912h = 744h interval + 168h/7-day buffer) is freshly derived — no prior monthly-SCHEDULED job exists to reuse from — but follows the identical method (interval + buffer, fire before a second miss) every other threshold in this file already uses, not SBP's unrelated 36h", () => {
    expect(YAHOO_GOLD_MONITOR_JOB.staleAfterHours).toBe(912);
    expect(YAHOO_GOLD_MONITOR_JOB.staleAfterHours).not.toBe(SBP_MONITOR_JOB.staleAfterHours);
    expect(YAHOO_GOLD_MONITOR_JOB.staleAfterHours).not.toBe(WORLD_BANK_MONITOR_JOB.staleAfterHours); // deliberately NOT a copy — different schedule kind (monthly vs weekly)
    expect(YAHOO_GOLD_MONITOR_JOB.staleAfterHours).toBeGreaterThan(YAHOO_GOLD_MONITOR_JOB.expectedIntervalHours);
    expect(YAHOO_GOLD_MONITOR_JOB.staleAfterHours).toBeLessThan(YAHOO_GOLD_MONITOR_JOB.expectedIntervalHours * 2); // must fire before a second consecutive miss (1488h)
  });

  it("Yahoo Gold's watchdogJobName is unique and cannot collide with any other monitored job", () => {
    const allWatchdogNames = MONITORED_INGESTION_JOBS.map((j) => j.watchdogJobName);
    expect(allWatchdogNames.filter((n) => n === YAHOO_GOLD_MONITOR_JOB.watchdogJobName)).toHaveLength(1);
  });

  it("O. commandHint reflects the real package.json script and contains no credential-shaped value", () => {
    expect(YAHOO_GOLD_MONITOR_JOB.commandHint).toBe("npm run ingest:yahoogold");
    expect(YAHOO_GOLD_MONITOR_JOB.commandHint).not.toMatch(/key|token|secret|password|bearer/i);
  });
});

describe("B. evaluator — provider-independent behavior", () => {
  it("treats a recent successful run as healthy, for any job", () => {
    resetAll();
    const h = evaluateIngestionHealth([successAgo(SBP_MONITOR_JOB.ingestionJobName, 2)], [], NOW, SBP_MONITOR_JOB);
    expect(h.state).toBe("healthy");
    expect(h.ageMs).toBe(2 * HOUR);
    expect(h.expectedCadenceHours).toBe(24);
    expect(h.staleAfterHours).toBe(36);
  });

  it("treats an unchanged-data run as a success — the pipeline still worked (SBP)", () => {
    resetAll();
    const unchanged = run(SBP_MONITOR_JOB.ingestionJobName, {
      finishedAt: new Date(NOW.getTime() - 3 * HOUR).toISOString(),
      detail: "Fetched 22 indicators | 22 unchanged | 0 updated | 0 failed",
    });
    expect(evaluateIngestionHealth([unchanged], [], NOW, SBP_MONITOR_JOB).state).toBe("healthy");
  });

  it("treats a '3 unchanged' World Bank run as healthy too — ingestion health is not data freshness", () => {
    resetAll();
    const unchanged = run(WORLD_BANK_MONITOR_JOB.ingestionJobName, {
      finishedAt: new Date(NOW.getTime() - 3 * HOUR).toISOString(),
      detail: "Fetched 3 World Bank series | 3 unchanged | 0 updated | 0 failed",
    });
    expect(evaluateIngestionHealth([unchanged], [], NOW, WORLD_BANK_MONITOR_JOB).state).toBe("healthy");
  });

  it("marks a successful run older than the job's own window as stale — SBP", () => {
    resetAll();
    const h = evaluateIngestionHealth([successAgo(SBP_MONITOR_JOB.ingestionJobName, 37)], [], NOW, SBP_MONITOR_JOB);
    expect(h.state).toBe("stale");
  });

  it("marks a successful run older than the job's own window as stale — World Bank (uses 216h, not SBP's 36h)", () => {
    resetAll();
    // 40h old would be "stale" under SBP's threshold but must be "healthy" under World Bank's 216h — proves the evaluator uses the PASSED-IN job's own threshold, not a shared constant.
    const healthyUnderWb = evaluateIngestionHealth([successAgo(WORLD_BANK_MONITOR_JOB.ingestionJobName, 40)], [], NOW, WORLD_BANK_MONITOR_JOB);
    expect(healthyUnderWb.state).toBe("healthy");

    const staleUnderWb = evaluateIngestionHealth([successAgo(WORLD_BANK_MONITOR_JOB.ingestionJobName, 217)], [], NOW, WORLD_BANK_MONITOR_JOB);
    expect(staleUnderWb.state).toBe("stale");
  });

  it("stays healthy exactly at each job's own threshold boundary", () => {
    resetAll();
    expect(evaluateIngestionHealth([successAgo(SBP_MONITOR_JOB.ingestionJobName, 36)], [], NOW, SBP_MONITOR_JOB).state).toBe("healthy");
    expect(evaluateIngestionHealth([successAgo(WORLD_BANK_MONITOR_JOB.ingestionJobName, 216)], [], NOW, WORLD_BANK_MONITOR_JOB).state).toBe("healthy");
  });

  it("goes stale exactly one unit past each job's own threshold boundary", () => {
    resetAll();
    expect(evaluateIngestionHealth([successAgo(SBP_MONITOR_JOB.ingestionJobName, 36.001)], [], NOW, SBP_MONITOR_JOB).state).toBe("stale");
    expect(evaluateIngestionHealth([successAgo(WORLD_BANK_MONITOR_JOB.ingestionJobName, 216.001)], [], NOW, WORLD_BANK_MONITOR_JOB).state).toBe("stale");
  });

  it("reports never-run when no successful run exists, for any job", () => {
    resetAll();
    const failed = run(WORLD_BANK_MONITOR_JOB.ingestionJobName, { finishedAt: new Date(NOW.getTime() - HOUR).toISOString(), status: "failure" });
    const h = evaluateIngestionHealth([failed], [], NOW, WORLD_BANK_MONITOR_JOB);
    expect(h.state).toBe("never-run");
    expect(h.lastSuccessAt).toBeNull();
    expect(h.ageMs).toBeNull();
  });

  it("ignores failed and skipped runs when finding the last success", () => {
    resetAll();
    const recentFailure = run(SBP_MONITOR_JOB.ingestionJobName, { finishedAt: new Date(NOW.getTime() - HOUR).toISOString(), status: "failure" });
    const oldSuccess = successAgo(SBP_MONITOR_JOB.ingestionJobName, 40);
    expect(evaluateIngestionHealth([oldSuccess, recentFailure], [], NOW, SBP_MONITOR_JOB).state).toBe("stale");
  });

  it("derives the episode key from the last success so recovery starts a new episode", () => {
    resetAll();
    const a = evaluateIngestionHealth([successAgo(SBP_MONITOR_JOB.ingestionJobName, 50)], [], NOW, SBP_MONITOR_JOB);
    const b = evaluateIngestionHealth([successAgo(SBP_MONITOR_JOB.ingestionJobName, 50), successAgo(SBP_MONITOR_JOB.ingestionJobName, 1)], [], NOW, SBP_MONITOR_JOB);
    expect(a.episodeKey).not.toBe(b.episodeKey);
  });

  it("the evaluator does not IMPORT any freshness-engine module (no data-cadence coupling) — prose comments explaining the boundary are fine, an import statement would not be", async () => {
    const source = await import("node:fs/promises").then((fs) => fs.readFile(new URL("./ingestionWatchdog.ts", import.meta.url), "utf-8"));
    const importLines = source.split("\n").filter((line) => /^\s*import\b/.test(line));
    for (const line of importLines) {
      expect(line).not.toMatch(/freshnessEngine|seriesRegistry/);
    }
  });
});

describe("C. job isolation", () => {
  it("SBP and World Bank are evaluated independently from the same MONITORED_INGESTION_JOBS pass", async () => {
    resetAll();
    mockHistories({
      [SBP_MONITOR_JOB.ingestionJobName]: [successAgo(SBP_MONITOR_JOB.ingestionJobName, 2)],
      [WORLD_BANK_MONITOR_JOB.ingestionJobName]: [successAgo(WORLD_BANK_MONITOR_JOB.ingestionJobName, 300)], // stale under WB's own threshold
    });

    const results = await Promise.all(MONITORED_INGESTION_JOBS.map((job) => runIngestionWatchdog(job, NOW)));

    const sbpResult = results.find((r) => r.job.ingestionJobName === SBP_MONITOR_JOB.ingestionJobName)!;
    const wbResult = results.find((r) => r.job.ingestionJobName === WORLD_BANK_MONITOR_JOB.ingestionJobName)!;
    expect(sbpResult.health.state).toBe("healthy");
    expect(wbResult.health.state).toBe("stale");
  });

  it("one job's evaluation reads ONLY its own ingestion + watchdog history, never the other job's", async () => {
    resetAll();
    const calls: string[] = [];
    getCronRunHistoryMock.mockImplementation(async (jobName: string) => {
      calls.push(jobName);
      return [];
    });
    await runIngestionWatchdog(WORLD_BANK_MONITOR_JOB, NOW);
    expect(calls).toEqual([WORLD_BANK_MONITOR_JOB.ingestionJobName, WORLD_BANK_MONITOR_JOB.watchdogJobName]);
    expect(calls).not.toContain(SBP_MONITOR_JOB.ingestionJobName);
    expect(calls).not.toContain(SBP_MONITOR_JOB.watchdogJobName);
  });
});

describe("D. deduplication", () => {
  it("1. SBP failure alerts", async () => {
    resetAll();
    mockHistories({ [SBP_MONITOR_JOB.ingestionJobName]: [successAgo(SBP_MONITOR_JOB.ingestionJobName, 40)] });
    const result = await runIngestionWatchdog(SBP_MONITOR_JOB, NOW);
    expect(result.health.state).toBe("stale");
    expect(result.alertSent).toBe(true);
    expect(sendEmailMock).toHaveBeenCalledTimes(1);
  });

  it("2. repeated SBP failure does not alert again", async () => {
    resetAll();
    const lastSuccess = successAgo(SBP_MONITOR_JOB.ingestionJobName, 40);
    mockHistories({ [SBP_MONITOR_JOB.ingestionJobName]: [lastSuccess] });
    await runIngestionWatchdog(SBP_MONITOR_JOB, NOW);
    const firstDetail = logCronRunMock.mock.calls[0][3] as string;

    const priorWatchdogRun = run(SBP_MONITOR_JOB.watchdogJobName, { finishedAt: NOW.toISOString(), status: "failure", detail: firstDetail });
    sendEmailMock.mockClear();
    mockHistories({ [SBP_MONITOR_JOB.ingestionJobName]: [lastSuccess], [SBP_MONITOR_JOB.watchdogJobName]: [priorWatchdogRun] });

    const second = await runIngestionWatchdog(SBP_MONITOR_JOB, new Date(NOW.getTime() + HOUR));
    expect(second.health.alertAlreadySent).toBe(true);
    expect(second.alertSent).toBe(false);
    expect(sendEmailMock).not.toHaveBeenCalled();
  });

  it("3. SBP recovery creates a new episode and re-enables alerting", async () => {
    resetAll();
    const oldEpisode = successAgo(SBP_MONITOR_JOB.ingestionJobName, 200);
    const staleAlert = run(SBP_MONITOR_JOB.watchdogJobName, { finishedAt: NOW.toISOString(), status: "failure", detail: `state=stale | alerted-for=${oldEpisode.finishedAt}` });

    // Recovers, then goes stale again — a NEW episode.
    const recovery = successAgo(SBP_MONITOR_JOB.ingestionJobName, 40);
    mockHistories({ [SBP_MONITOR_JOB.ingestionJobName]: [oldEpisode, recovery], [SBP_MONITOR_JOB.watchdogJobName]: [staleAlert] });

    const result = await runIngestionWatchdog(SBP_MONITOR_JOB, NOW);
    expect(result.health.state).toBe("stale");
    expect(result.health.alertAlreadySent).toBe(false); // old marker was for a DIFFERENT episode
    expect(result.alertSent).toBe(true);
  });

  it("4. World Bank failure alerts independently", async () => {
    resetAll();
    mockHistories({ [WORLD_BANK_MONITOR_JOB.ingestionJobName]: [successAgo(WORLD_BANK_MONITOR_JOB.ingestionJobName, 220)] });
    const result = await runIngestionWatchdog(WORLD_BANK_MONITOR_JOB, NOW);
    expect(result.health.state).toBe("stale");
    expect(result.alertSent).toBe(true);
  });

  it("5. an SBP failure does not suppress World Bank's alert", async () => {
    resetAll();
    // SBP already alerted for its own episode.
    const sbpEpisode = successAgo(SBP_MONITOR_JOB.ingestionJobName, 40);
    const sbpAlert = run(SBP_MONITOR_JOB.watchdogJobName, { finishedAt: NOW.toISOString(), status: "failure", detail: `state=stale | alerted-for=${sbpEpisode.finishedAt}` });
    mockHistories({
      [SBP_MONITOR_JOB.ingestionJobName]: [sbpEpisode],
      [SBP_MONITOR_JOB.watchdogJobName]: [sbpAlert],
      [WORLD_BANK_MONITOR_JOB.ingestionJobName]: [successAgo(WORLD_BANK_MONITOR_JOB.ingestionJobName, 220)],
    });

    const wbResult = await runIngestionWatchdog(WORLD_BANK_MONITOR_JOB, NOW);
    expect(wbResult.health.alertAlreadySent).toBe(false);
    expect(wbResult.alertSent).toBe(true);
  });

  it("6. a World Bank failure does not suppress SBP's alert", async () => {
    resetAll();
    const wbEpisode = successAgo(WORLD_BANK_MONITOR_JOB.ingestionJobName, 220);
    const wbAlert = run(WORLD_BANK_MONITOR_JOB.watchdogJobName, { finishedAt: NOW.toISOString(), status: "failure", detail: `state=stale | alerted-for=${wbEpisode.finishedAt}` });
    mockHistories({
      [WORLD_BANK_MONITOR_JOB.ingestionJobName]: [wbEpisode],
      [WORLD_BANK_MONITOR_JOB.watchdogJobName]: [wbAlert],
      [SBP_MONITOR_JOB.ingestionJobName]: [successAgo(SBP_MONITOR_JOB.ingestionJobName, 40)],
    });

    const sbpResult = await runIngestionWatchdog(SBP_MONITOR_JOB, NOW);
    expect(sbpResult.health.alertAlreadySent).toBe(false);
    expect(sbpResult.alertSent).toBe(true);
  });

  it("7. both fail independently — two alerts, one per job", async () => {
    resetAll();
    mockHistories({
      [SBP_MONITOR_JOB.ingestionJobName]: [successAgo(SBP_MONITOR_JOB.ingestionJobName, 40)],
      [WORLD_BANK_MONITOR_JOB.ingestionJobName]: [successAgo(WORLD_BANK_MONITOR_JOB.ingestionJobName, 220)],
    });

    const [sbpResult, wbResult] = await Promise.all([
      runIngestionWatchdog(SBP_MONITOR_JOB, NOW),
      runIngestionWatchdog(WORLD_BANK_MONITOR_JOB, NOW),
    ]);

    expect(sbpResult.alertSent).toBe(true);
    expect(wbResult.alertSent).toBe(true);
    expect(sendEmailMock).toHaveBeenCalledTimes(2);
  });

  it("8. never-run deduplicates using episodeKey='never', scoped per job", async () => {
    resetAll();
    mockHistories({}); // no history for either job
    await runIngestionWatchdog(WORLD_BANK_MONITOR_JOB, NOW);
    const detail = logCronRunMock.mock.calls[0][3] as string;
    expect(detail).toContain("alerted-for=never");

    const priorNeverRunAlert = run(WORLD_BANK_MONITOR_JOB.watchdogJobName, { finishedAt: NOW.toISOString(), status: "failure", detail });
    sendEmailMock.mockClear();
    mockHistories({ [WORLD_BANK_MONITOR_JOB.watchdogJobName]: [priorNeverRunAlert] });
    const second = await runIngestionWatchdog(WORLD_BANK_MONITOR_JOB, new Date(NOW.getTime() + HOUR));
    expect(second.health.alertAlreadySent).toBe(true);
    expect(sendEmailMock).not.toHaveBeenCalled();
  });

  it("9. a failed email send retries on the next invocation (no marker written)", async () => {
    resetAll();
    sendEmailMock.mockResolvedValue({ success: false, error: "smtp down" });
    mockHistories({ [WORLD_BANK_MONITOR_JOB.ingestionJobName]: [successAgo(WORLD_BANK_MONITOR_JOB.ingestionJobName, 220)] });

    await runIngestionWatchdog(WORLD_BANK_MONITOR_JOB, NOW);

    const detail = logCronRunMock.mock.calls[0][3] as string;
    expect(detail).not.toContain("alerted-for=");
    expect(detail).toContain("no-alert");
  });

  it("10. duplicate invocation for the same job/episode is bounded by the existing marker-check + Resend-idempotency-key protection (unchanged race profile)", async () => {
    resetAll();
    mockHistories({ [WORLD_BANK_MONITOR_JOB.ingestionJobName]: [successAgo(WORLD_BANK_MONITOR_JOB.ingestionJobName, 220)] });

    const [first, second] = await Promise.all([
      runIngestionWatchdog(WORLD_BANK_MONITOR_JOB, NOW),
      runIngestionWatchdog(WORLD_BANK_MONITOR_JOB, NOW),
    ]);
    // Both see no prior marker (mocked history never changes mid-flight, matching the app-level race this already had for SBP) --
    // but both share the SAME idempotency key, which is the existing, unchanged Resend-level protection against an actual duplicate send reaching the recipient twice.
    expect(sendEmailMock).toHaveBeenCalledTimes(2);
    const [firstArgs, firstKey] = sendEmailMock.mock.calls[0];
    const [secondArgs, secondKey] = sendEmailMock.mock.calls[1];
    expect(firstKey).toBe(secondKey);
    expect(firstKey).toBe(`${WORLD_BANK_MONITOR_JOB.watchdogJobName}-${first.health.episodeKey}`);
    expect(secondKey).toBe(`${WORLD_BANK_MONITOR_JOB.watchdogJobName}-${second.health.episodeKey}`);
    expect(firstArgs.subject).toBe(secondArgs.subject);
  });

  it("idempotency key incorporates job identity — SBP and World Bank alerts for a coincidentally-identical episodeKey never collide", async () => {
    resetAll();
    // 220h ago is stale under BOTH jobs' own thresholds (SBP: 36h, World Bank: 216h) — needed so both alerts actually fire from the same shared timestamp.
    const sameTimestamp = new Date(NOW.getTime() - 220 * HOUR).toISOString();
    mockHistories({
      [SBP_MONITOR_JOB.ingestionJobName]: [run(SBP_MONITOR_JOB.ingestionJobName, { finishedAt: sameTimestamp })],
      [WORLD_BANK_MONITOR_JOB.ingestionJobName]: [run(WORLD_BANK_MONITOR_JOB.ingestionJobName, { finishedAt: sameTimestamp })],
    });
    await runIngestionWatchdog(SBP_MONITOR_JOB, NOW);
    await runIngestionWatchdog(WORLD_BANK_MONITOR_JOB, NOW);

    const sbpKey = sendEmailMock.mock.calls[0][1] as string;
    const wbKey = sendEmailMock.mock.calls[1][1] as string;
    expect(sbpKey).not.toBe(wbKey);
    expect(sbpKey).toContain(SBP_MONITOR_JOB.watchdogJobName);
    expect(wbKey).toContain(WORLD_BANK_MONITOR_JOB.watchdogJobName);
  });
});

describe("E. security", () => {
  it("never places secrets, URLs or credentials in the alert or the run log — SBP", async () => {
    resetAll();
    process.env.SBP_EASYDATA_API_KEY = "SUPER-SECRET-KEY";
    mockHistories({ [SBP_MONITOR_JOB.ingestionJobName]: [successAgo(SBP_MONITOR_JOB.ingestionJobName, 40)] });

    await runIngestionWatchdog(SBP_MONITOR_JOB, NOW);

    const [emailArgs] = sendEmailMock.mock.calls[0];
    const emailBlob = JSON.stringify(emailArgs);
    const logBlob = String(logCronRunMock.mock.calls[0][3]);
    for (const blob of [emailBlob, logBlob]) {
      expect(blob).not.toContain("SUPER-SECRET-KEY");
      expect(blob).not.toContain("api_key");
      expect(blob).not.toContain("easydata.sbp.org.pk");
    }
  });

  it("never places World Bank source data or Supabase credentials in the alert or the run log", async () => {
    resetAll();
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "FAKE-ANON-KEY-VALUE";
    process.env.NOTIFICATION_WORKER_SECRET = "FAKE-INTERNAL-SECRET";
    mockHistories({ [WORLD_BANK_MONITOR_JOB.ingestionJobName]: [successAgo(WORLD_BANK_MONITOR_JOB.ingestionJobName, 220)] });

    await runIngestionWatchdog(WORLD_BANK_MONITOR_JOB, NOW);

    const [emailArgs] = sendEmailMock.mock.calls[0];
    const emailBlob = JSON.stringify(emailArgs);
    const logBlob = String(logCronRunMock.mock.calls[0][3]);
    for (const blob of [emailBlob, logBlob]) {
      expect(blob).not.toContain("FAKE-ANON-KEY-VALUE");
      expect(blob).not.toContain("FAKE-INTERNAL-SECRET");
      expect(blob).not.toContain("api.worldbank.org");
    }
  });

  it("never reads process.env directly for anything except ADMIN_EMAIL (no provider credential is read by this module)", async () => {
    const source = await import("node:fs/promises").then((fs) => fs.readFile(new URL("./ingestionWatchdog.ts", import.meta.url), "utf-8"));
    const envReads = [...source.matchAll(/process\.env\.(\w+)/g)].map((m) => m[1]);
    expect(new Set(envReads)).toEqual(new Set(["ADMIN_EMAIL"]));
  });

  it("skips alerting when no recipient is configured, without throwing, for any job", async () => {
    resetAll();
    delete process.env.ADMIN_EMAIL;
    mockHistories({ [WORLD_BANK_MONITOR_JOB.ingestionJobName]: [successAgo(WORLD_BANK_MONITOR_JOB.ingestionJobName, 220)] });

    const result = await runIngestionWatchdog(WORLD_BANK_MONITOR_JOB, NOW);
    expect(result.alertSent).toBe(false);
    expect(result.reason).toContain("ADMIN_EMAIL");
    expect(sendEmailMock).not.toHaveBeenCalled();
    process.env.ADMIN_EMAIL = "ops@example.com";
  });

  it("records each job's own run under that job's own watchdogJobName, never under its ingestionJobName or another job's watchdogJobName", async () => {
    resetAll();
    mockHistories({ [WORLD_BANK_MONITOR_JOB.ingestionJobName]: [successAgo(WORLD_BANK_MONITOR_JOB.ingestionJobName, 2)] });
    await runIngestionWatchdog(WORLD_BANK_MONITOR_JOB, NOW);
    expect(logCronRunMock.mock.calls[0][0]).toBe(WORLD_BANK_MONITOR_JOB.watchdogJobName);
    expect(logCronRunMock.mock.calls[0][0]).not.toBe(WORLD_BANK_MONITOR_JOB.ingestionJobName);
    expect(logCronRunMock.mock.calls[0][0]).not.toBe(SBP_MONITOR_JOB.watchdogJobName);
  });
});

describe("F. Net Liquid FX Reserves — Phase 8.10D dedicated coverage", () => {
  it("1. healthy weekly ingestion", async () => {
    resetAll();
    mockHistories({ [NET_LIQUID_RESERVES_MONITOR_JOB.ingestionJobName]: [successAgo(NET_LIQUID_RESERVES_MONITOR_JOB.ingestionJobName, 2)] });
    const result = await runIngestionWatchdog(NET_LIQUID_RESERVES_MONITOR_JOB, NOW);
    expect(result.health.state).toBe("healthy");
    expect(result.alertSent).toBe(false);
  });

  it("2. stale weekly ingestion (past the 216h threshold)", async () => {
    resetAll();
    mockHistories({ [NET_LIQUID_RESERVES_MONITOR_JOB.ingestionJobName]: [successAgo(NET_LIQUID_RESERVES_MONITOR_JOB.ingestionJobName, 220)] });
    const result = await runIngestionWatchdog(NET_LIQUID_RESERVES_MONITOR_JOB, NOW);
    expect(result.health.state).toBe("stale");
    expect(result.alertSent).toBe(true);
    expect(sendEmailMock).toHaveBeenCalledTimes(1);
  });

  it("3. never-run state", async () => {
    resetAll();
    mockHistories({});
    const result = await runIngestionWatchdog(NET_LIQUID_RESERVES_MONITOR_JOB, NOW);
    expect(result.health.state).toBe("never-run");
    expect(result.health.lastSuccessAt).toBeNull();
    expect(result.alertSent).toBe(true); // never-run is alertable, same as the other two jobs
  });

  it("4. a failed recent run does not mask an old successful run", async () => {
    resetAll();
    const oldSuccess = successAgo(NET_LIQUID_RESERVES_MONITOR_JOB.ingestionJobName, 220);
    const recentFailure = run(NET_LIQUID_RESERVES_MONITOR_JOB.ingestionJobName, { finishedAt: new Date(NOW.getTime() - 1 * HOUR).toISOString(), status: "failure" });
    mockHistories({ [NET_LIQUID_RESERVES_MONITOR_JOB.ingestionJobName]: [oldSuccess, recentFailure] });
    const result = await runIngestionWatchdog(NET_LIQUID_RESERVES_MONITOR_JOB, NOW);
    // A failure 1h ago must not be mistaken for a success -- the 220h-old
    // success is still the last GENUINE success, correctly reported stale.
    expect(result.health.state).toBe("stale");
    expect(result.health.lastSuccessAt).toBe(oldSuccess.finishedAt);
  });

  it("5. alert deduplication — repeated stale checks during the same episode do not re-alert", async () => {
    resetAll();
    const lastSuccess = successAgo(NET_LIQUID_RESERVES_MONITOR_JOB.ingestionJobName, 220);
    mockHistories({ [NET_LIQUID_RESERVES_MONITOR_JOB.ingestionJobName]: [lastSuccess] });
    await runIngestionWatchdog(NET_LIQUID_RESERVES_MONITOR_JOB, NOW);
    const firstDetail = logCronRunMock.mock.calls[0][3] as string;

    const priorWatchdogRun = run(NET_LIQUID_RESERVES_MONITOR_JOB.watchdogJobName, { finishedAt: NOW.toISOString(), status: "failure", detail: firstDetail });
    sendEmailMock.mockClear();
    mockHistories({ [NET_LIQUID_RESERVES_MONITOR_JOB.ingestionJobName]: [lastSuccess], [NET_LIQUID_RESERVES_MONITOR_JOB.watchdogJobName]: [priorWatchdogRun] });

    const second = await runIngestionWatchdog(NET_LIQUID_RESERVES_MONITOR_JOB, new Date(NOW.getTime() + HOUR));
    expect(second.health.alertAlreadySent).toBe(true);
    expect(second.alertSent).toBe(false);
    expect(sendEmailMock).not.toHaveBeenCalled();
  });

  it("6. recovery creates a new alert episode", async () => {
    resetAll();
    const oldEpisode = successAgo(NET_LIQUID_RESERVES_MONITOR_JOB.ingestionJobName, 400);
    const staleAlert = run(NET_LIQUID_RESERVES_MONITOR_JOB.watchdogJobName, { finishedAt: NOW.toISOString(), status: "failure", detail: `state=stale | alerted-for=${oldEpisode.finishedAt}` });
    const recovery = successAgo(NET_LIQUID_RESERVES_MONITOR_JOB.ingestionJobName, 220); // recovered, then went stale again -- a NEW episode
    mockHistories({ [NET_LIQUID_RESERVES_MONITOR_JOB.ingestionJobName]: [oldEpisode, recovery], [NET_LIQUID_RESERVES_MONITOR_JOB.watchdogJobName]: [staleAlert] });

    const result = await runIngestionWatchdog(NET_LIQUID_RESERVES_MONITOR_JOB, NOW);
    expect(result.health.state).toBe("stale");
    expect(result.health.alertAlreadySent).toBe(false); // old marker was for a DIFFERENT episode
    expect(result.alertSent).toBe(true);
  });

  it("7. missing ADMIN_EMAIL remains safe (no throw, alert simply skipped)", async () => {
    resetAll();
    delete process.env.ADMIN_EMAIL;
    mockHistories({ [NET_LIQUID_RESERVES_MONITOR_JOB.ingestionJobName]: [successAgo(NET_LIQUID_RESERVES_MONITOR_JOB.ingestionJobName, 220)] });

    const result = await runIngestionWatchdog(NET_LIQUID_RESERVES_MONITOR_JOB, NOW);
    expect(result.alertSent).toBe(false);
    expect(result.reason).toContain("ADMIN_EMAIL");
    expect(sendEmailMock).not.toHaveBeenCalled();
    process.env.ADMIN_EMAIL = "ops@example.com";
  });

  it("8. no SBP/World Bank/Net Liquid FX secrets appear in alert or log output", async () => {
    resetAll();
    process.env.SBP_EASYDATA_API_KEY = "SUPER-SECRET-SBP-KEY";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "FAKE-ANON-KEY";
    mockHistories({ [NET_LIQUID_RESERVES_MONITOR_JOB.ingestionJobName]: [successAgo(NET_LIQUID_RESERVES_MONITOR_JOB.ingestionJobName, 220)] });

    await runIngestionWatchdog(NET_LIQUID_RESERVES_MONITOR_JOB, NOW);

    const [emailArgs] = sendEmailMock.mock.calls[0];
    const emailBlob = JSON.stringify(emailArgs);
    const logBlob = String(logCronRunMock.mock.calls[0][3]);
    for (const blob of [emailBlob, logBlob]) {
      expect(blob).not.toContain("SUPER-SECRET-SBP-KEY");
      expect(blob).not.toContain("FAKE-ANON-KEY");
      expect(blob).not.toContain("sbp.org.pk");
      expect(blob).not.toContain("worldbank.org");
    }
  });

  it("job isolation: a Net Liquid FX episode never suppresses or is suppressed by World Bank's or SBP's", async () => {
    resetAll();
    const nlrEpisode = successAgo(NET_LIQUID_RESERVES_MONITOR_JOB.ingestionJobName, 220);
    const wbEpisode = successAgo(WORLD_BANK_MONITOR_JOB.ingestionJobName, 220);
    const wbAlert = run(WORLD_BANK_MONITOR_JOB.watchdogJobName, { finishedAt: NOW.toISOString(), status: "failure", detail: `state=stale | alerted-for=${wbEpisode.finishedAt}` });
    mockHistories({
      [NET_LIQUID_RESERVES_MONITOR_JOB.ingestionJobName]: [nlrEpisode],
      [WORLD_BANK_MONITOR_JOB.ingestionJobName]: [wbEpisode],
      [WORLD_BANK_MONITOR_JOB.watchdogJobName]: [wbAlert],
    });

    const nlrResult = await runIngestionWatchdog(NET_LIQUID_RESERVES_MONITOR_JOB, NOW);
    expect(nlrResult.health.alertAlreadySent).toBe(false);
    expect(nlrResult.alertSent).toBe(true);
  });
});

describe("G. FRED — Phase 8.14 dedicated coverage", () => {
  it("A/F. FRED monitor job exists and evaluates a healthy weekly ingestion as healthy", async () => {
    resetAll();
    mockHistories({ [FRED_MONITOR_JOB.ingestionJobName]: [successAgo(FRED_MONITOR_JOB.ingestionJobName, 2)] });
    const result = await runIngestionWatchdog(FRED_MONITOR_JOB, NOW);
    expect(result.health.state).toBe("healthy");
    expect(result.alertSent).toBe(false);
  });

  it("G. an old successful run (past the 216h threshold) is correctly reported stale", async () => {
    resetAll();
    mockHistories({ [FRED_MONITOR_JOB.ingestionJobName]: [successAgo(FRED_MONITOR_JOB.ingestionJobName, 220)] });
    const result = await runIngestionWatchdog(FRED_MONITOR_JOB, NOW);
    expect(result.health.state).toBe("stale");
    expect(result.alertSent).toBe(true);
    expect(sendEmailMock).toHaveBeenCalledTimes(1);
  });

  it("H. never-run state", async () => {
    resetAll();
    mockHistories({});
    const result = await runIngestionWatchdog(FRED_MONITOR_JOB, NOW);
    expect(result.health.state).toBe("never-run");
    expect(result.health.lastSuccessAt).toBeNull();
    expect(result.alertSent).toBe(true); // never-run is alertable, same as every other job
  });

  it("I. a failed recent run does not mask an old successful run", async () => {
    resetAll();
    const oldSuccess = successAgo(FRED_MONITOR_JOB.ingestionJobName, 220);
    const recentFailure = run(FRED_MONITOR_JOB.ingestionJobName, { finishedAt: new Date(NOW.getTime() - 1 * HOUR).toISOString(), status: "failure" });
    mockHistories({ [FRED_MONITOR_JOB.ingestionJobName]: [oldSuccess, recentFailure] });
    const result = await runIngestionWatchdog(FRED_MONITOR_JOB, NOW);
    expect(result.health.state).toBe("stale");
    expect(result.health.lastSuccessAt).toBe(oldSuccess.finishedAt);
  });

  it("J. alert deduplication — repeated stale checks during the same episode do not re-alert", async () => {
    resetAll();
    const lastSuccess = successAgo(FRED_MONITOR_JOB.ingestionJobName, 220);
    mockHistories({ [FRED_MONITOR_JOB.ingestionJobName]: [lastSuccess] });
    await runIngestionWatchdog(FRED_MONITOR_JOB, NOW);
    const firstDetail = logCronRunMock.mock.calls[0][3] as string;

    const priorWatchdogRun = run(FRED_MONITOR_JOB.watchdogJobName, { finishedAt: NOW.toISOString(), status: "failure", detail: firstDetail });
    sendEmailMock.mockClear();
    mockHistories({ [FRED_MONITOR_JOB.ingestionJobName]: [lastSuccess], [FRED_MONITOR_JOB.watchdogJobName]: [priorWatchdogRun] });

    const second = await runIngestionWatchdog(FRED_MONITOR_JOB, new Date(NOW.getTime() + HOUR));
    expect(second.health.alertAlreadySent).toBe(true);
    expect(second.alertSent).toBe(false);
    expect(sendEmailMock).not.toHaveBeenCalled();
  });

  it("K. recovery creates a new alert episode", async () => {
    resetAll();
    const oldEpisode = successAgo(FRED_MONITOR_JOB.ingestionJobName, 400);
    const staleAlert = run(FRED_MONITOR_JOB.watchdogJobName, { finishedAt: NOW.toISOString(), status: "failure", detail: `state=stale | alerted-for=${oldEpisode.finishedAt}` });
    const recovery = successAgo(FRED_MONITOR_JOB.ingestionJobName, 220); // recovered, then went stale again -- a NEW episode
    mockHistories({ [FRED_MONITOR_JOB.ingestionJobName]: [oldEpisode, recovery], [FRED_MONITOR_JOB.watchdogJobName]: [staleAlert] });

    const result = await runIngestionWatchdog(FRED_MONITOR_JOB, NOW);
    expect(result.health.state).toBe("stale");
    expect(result.health.alertAlreadySent).toBe(false); // old marker was for a DIFFERENT episode
    expect(result.alertSent).toBe(true);
  });

  it("L. missing ADMIN_EMAIL remains safe (no throw, alert simply skipped)", async () => {
    resetAll();
    delete process.env.ADMIN_EMAIL;
    mockHistories({ [FRED_MONITOR_JOB.ingestionJobName]: [successAgo(FRED_MONITOR_JOB.ingestionJobName, 220)] });

    const result = await runIngestionWatchdog(FRED_MONITOR_JOB, NOW);
    expect(result.alertSent).toBe(false);
    expect(result.reason).toContain("ADMIN_EMAIL");
    expect(sendEmailMock).not.toHaveBeenCalled();
    process.env.ADMIN_EMAIL = "ops@example.com";
  });

  it("M. no FRED/SBP/World Bank/Net Liquid FX secrets appear in alert or log output", async () => {
    resetAll();
    process.env.FRED_API_KEY = "SUPER-SECRET-FRED-KEY";
    process.env.SBP_EASYDATA_API_KEY = "SUPER-SECRET-SBP-KEY";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "FAKE-ANON-KEY";
    mockHistories({ [FRED_MONITOR_JOB.ingestionJobName]: [successAgo(FRED_MONITOR_JOB.ingestionJobName, 220)] });

    await runIngestionWatchdog(FRED_MONITOR_JOB, NOW);

    const [emailArgs] = sendEmailMock.mock.calls[0];
    const emailBlob = JSON.stringify(emailArgs);
    const logBlob = String(logCronRunMock.mock.calls[0][3]);
    for (const blob of [emailBlob, logBlob]) {
      expect(blob).not.toContain("SUPER-SECRET-FRED-KEY");
      expect(blob).not.toContain("SUPER-SECRET-SBP-KEY");
      expect(blob).not.toContain("FAKE-ANON-KEY");
      expect(blob).not.toContain("stlouisfed.org");
      expect(blob).not.toContain("sbp.org.pk");
    }
  });

  it("N. job isolation: a FRED episode never suppresses or is suppressed by SBP's, World Bank's, or Net Liquid FX Reserves'", async () => {
    resetAll();
    const fredEpisode = successAgo(FRED_MONITOR_JOB.ingestionJobName, 220);
    const nlrEpisode = successAgo(NET_LIQUID_RESERVES_MONITOR_JOB.ingestionJobName, 220);
    const nlrAlert = run(NET_LIQUID_RESERVES_MONITOR_JOB.watchdogJobName, { finishedAt: NOW.toISOString(), status: "failure", detail: `state=stale | alerted-for=${nlrEpisode.finishedAt}` });
    mockHistories({
      [FRED_MONITOR_JOB.ingestionJobName]: [fredEpisode],
      [NET_LIQUID_RESERVES_MONITOR_JOB.ingestionJobName]: [nlrEpisode],
      [NET_LIQUID_RESERVES_MONITOR_JOB.watchdogJobName]: [nlrAlert],
    });

    const fredResult = await runIngestionWatchdog(FRED_MONITOR_JOB, NOW);
    expect(fredResult.health.alertAlreadySent).toBe(false);
    expect(fredResult.alertSent).toBe(true);
  });

  it("O. the generic watchdog route (sbp-ingestion-watchdog/route.ts) discovers FRED automatically via MONITORED_INGESTION_JOBS — no route change needed", () => {
    expect(MONITORED_INGESTION_JOBS).toContain(FRED_MONITOR_JOB);
  });
});

describe("H. Yahoo Gold — Phase 8.18 dedicated coverage", () => {
  it("A/F. registry contains Gold exactly once, and a healthy recent monthly run evaluates healthy", async () => {
    resetAll();
    expect(MONITORED_INGESTION_JOBS.filter((j) => j === YAHOO_GOLD_MONITOR_JOB)).toHaveLength(1);
    mockHistories({ [YAHOO_GOLD_MONITOR_JOB.ingestionJobName]: [successAgo(YAHOO_GOLD_MONITOR_JOB.ingestionJobName, 2)] });
    const result = await runIngestionWatchdog(YAHOO_GOLD_MONITOR_JOB, NOW);
    expect(result.health.state).toBe("healthy");
    expect(result.alertSent).toBe(false);
  });

  it("G. an old successful run (past the 912h threshold) is correctly reported stale", async () => {
    resetAll();
    mockHistories({ [YAHOO_GOLD_MONITOR_JOB.ingestionJobName]: [successAgo(YAHOO_GOLD_MONITOR_JOB.ingestionJobName, 920)] });
    const result = await runIngestionWatchdog(YAHOO_GOLD_MONITOR_JOB, NOW);
    expect(result.health.state).toBe("stale");
    expect(result.alertSent).toBe(true);
    expect(sendEmailMock).toHaveBeenCalledTimes(1);
  });

  it("H. never-run state", async () => {
    resetAll();
    mockHistories({});
    const result = await runIngestionWatchdog(YAHOO_GOLD_MONITOR_JOB, NOW);
    expect(result.health.state).toBe("never-run");
    expect(result.health.lastSuccessAt).toBeNull();
    expect(result.alertSent).toBe(true); // never-run is alertable, same as every other job
  });

  it("I. a failed recent run does not mask an old successful run", async () => {
    resetAll();
    const oldSuccess = successAgo(YAHOO_GOLD_MONITOR_JOB.ingestionJobName, 920);
    const recentFailure = run(YAHOO_GOLD_MONITOR_JOB.ingestionJobName, { finishedAt: new Date(NOW.getTime() - 1 * HOUR).toISOString(), status: "failure" });
    mockHistories({ [YAHOO_GOLD_MONITOR_JOB.ingestionJobName]: [oldSuccess, recentFailure] });
    const result = await runIngestionWatchdog(YAHOO_GOLD_MONITOR_JOB, NOW);
    expect(result.health.state).toBe("stale");
    expect(result.health.lastSuccessAt).toBe(oldSuccess.finishedAt);
  });

  it("J. alert deduplication — repeated stale checks during the same episode do not re-alert", async () => {
    resetAll();
    const lastSuccess = successAgo(YAHOO_GOLD_MONITOR_JOB.ingestionJobName, 920);
    mockHistories({ [YAHOO_GOLD_MONITOR_JOB.ingestionJobName]: [lastSuccess] });
    await runIngestionWatchdog(YAHOO_GOLD_MONITOR_JOB, NOW);
    const firstDetail = logCronRunMock.mock.calls[0][3] as string;

    const priorWatchdogRun = run(YAHOO_GOLD_MONITOR_JOB.watchdogJobName, { finishedAt: NOW.toISOString(), status: "failure", detail: firstDetail });
    sendEmailMock.mockClear();
    mockHistories({ [YAHOO_GOLD_MONITOR_JOB.ingestionJobName]: [lastSuccess], [YAHOO_GOLD_MONITOR_JOB.watchdogJobName]: [priorWatchdogRun] });

    const second = await runIngestionWatchdog(YAHOO_GOLD_MONITOR_JOB, new Date(NOW.getTime() + HOUR));
    expect(second.health.alertAlreadySent).toBe(true);
    expect(second.alertSent).toBe(false);
    expect(sendEmailMock).not.toHaveBeenCalled();
  });

  it("K. recovery creates a new alert episode", async () => {
    resetAll();
    const oldEpisode = successAgo(YAHOO_GOLD_MONITOR_JOB.ingestionJobName, 1500);
    const staleAlert = run(YAHOO_GOLD_MONITOR_JOB.watchdogJobName, { finishedAt: NOW.toISOString(), status: "failure", detail: `state=stale | alerted-for=${oldEpisode.finishedAt}` });
    const recovery = successAgo(YAHOO_GOLD_MONITOR_JOB.ingestionJobName, 920); // recovered, then went stale again -- a NEW episode
    mockHistories({ [YAHOO_GOLD_MONITOR_JOB.ingestionJobName]: [oldEpisode, recovery], [YAHOO_GOLD_MONITOR_JOB.watchdogJobName]: [staleAlert] });

    const result = await runIngestionWatchdog(YAHOO_GOLD_MONITOR_JOB, NOW);
    expect(result.health.state).toBe("stale");
    expect(result.health.alertAlreadySent).toBe(false); // old marker was for a DIFFERENT episode
    expect(result.alertSent).toBe(true);
  });

  it("L. job isolation: a Yahoo Gold episode never suppresses or is suppressed by SBP's, World Bank's, Net Liquid FX Reserves', or FRED's", async () => {
    resetAll();
    const goldEpisode = successAgo(YAHOO_GOLD_MONITOR_JOB.ingestionJobName, 920);
    const fredEpisode = successAgo(FRED_MONITOR_JOB.ingestionJobName, 220);
    const fredAlert = run(FRED_MONITOR_JOB.watchdogJobName, { finishedAt: NOW.toISOString(), status: "failure", detail: `state=stale | alerted-for=${fredEpisode.finishedAt}` });
    mockHistories({
      [YAHOO_GOLD_MONITOR_JOB.ingestionJobName]: [goldEpisode],
      [FRED_MONITOR_JOB.ingestionJobName]: [fredEpisode],
      [FRED_MONITOR_JOB.watchdogJobName]: [fredAlert],
    });

    const goldResult = await runIngestionWatchdog(YAHOO_GOLD_MONITOR_JOB, NOW);
    expect(goldResult.health.alertAlreadySent).toBe(false);
    expect(goldResult.alertSent).toBe(true);
  });

  it("M. missing ADMIN_EMAIL remains safe (no throw, alert simply skipped)", async () => {
    resetAll();
    delete process.env.ADMIN_EMAIL;
    mockHistories({ [YAHOO_GOLD_MONITOR_JOB.ingestionJobName]: [successAgo(YAHOO_GOLD_MONITOR_JOB.ingestionJobName, 920)] });

    const result = await runIngestionWatchdog(YAHOO_GOLD_MONITOR_JOB, NOW);
    expect(result.alertSent).toBe(false);
    expect(result.reason).toContain("ADMIN_EMAIL");
    expect(sendEmailMock).not.toHaveBeenCalled();
    process.env.ADMIN_EMAIL = "ops@example.com";
  });

  it("N. no Yahoo/FRED/SBP/World Bank/Net Liquid FX secrets appear in alert or log output", async () => {
    resetAll();
    process.env.SBP_EASYDATA_API_KEY = "SUPER-SECRET-SBP-KEY";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "FAKE-ANON-KEY";
    mockHistories({ [YAHOO_GOLD_MONITOR_JOB.ingestionJobName]: [successAgo(YAHOO_GOLD_MONITOR_JOB.ingestionJobName, 920)] });

    await runIngestionWatchdog(YAHOO_GOLD_MONITOR_JOB, NOW);

    const [emailArgs] = sendEmailMock.mock.calls[0];
    const emailBlob = JSON.stringify(emailArgs);
    const logBlob = String(logCronRunMock.mock.calls[0][3]);
    for (const blob of [emailBlob, logBlob]) {
      expect(blob).not.toContain("SUPER-SECRET-SBP-KEY");
      expect(blob).not.toContain("FAKE-ANON-KEY");
      expect(blob).not.toContain("query1.finance.yahoo.com");
      expect(blob).not.toContain("stlouisfed.org");
    }
  });

  it("P. the generic watchdog route discovers Yahoo Gold automatically via MONITORED_INGESTION_JOBS — no route change needed", () => {
    expect(MONITORED_INGESTION_JOBS).toContain(YAHOO_GOLD_MONITOR_JOB);
  });
});

// Phase 21 (C1) — repeat the alert every 72h while ONE failure episode continues.
describe("I. reminders — Phase 21 C1", () => {
  const JOB = SBP_MONITOR_JOB;
  /** A watchdog row recording an alert for `episodeKey`, finished `hoursAgo` before NOW. */
  function alertRow(episodeKey: string, hoursAgo: number, extra = ""): CronRunRecord {
    return run(JOB.watchdogJobName, {
      finishedAt: new Date(NOW.getTime() - hoursAgo * HOUR).toISOString(),
      status: "failure",
      detail: `job=${JOB.ingestionJobName} | state=stale | alerted-for=${episodeKey}${extra}`,
    });
  }
  /** One ingestion success long enough ago to be stale; episodeKey is its finishedAt. */
  const staleSuccess = () => successAgo(JOB.ingestionJobName, 200);

  it("A. initial alert: no prior alert -> a plain (non-reminder) alert with the unchanged pre-reminder idempotency key", async () => {
    resetAll();
    const success = staleSuccess();
    mockHistories({ [JOB.ingestionJobName]: [success] });
    const result = await runIngestionWatchdog(JOB, NOW);

    expect(result.alertSent).toBe(true);
    expect(result.reason).toBe("alert sent");
    expect(result.health.reminderDue).toBe(false); // nothing to remind about yet
    const [email, key] = sendEmailMock.mock.calls[0];
    expect(email.subject).not.toMatch(/^Reminder/);
    expect(email.text).not.toContain("Reminder:");
    expect(key).toBe(`${JOB.watchdogJobName}-${success.finishedAt}`);
    expect(logCronRunMock.mock.calls[0][3]).not.toContain("reminder-after=");
  });

  it("B. suppressed at every point before the interval has elapsed (1h, 24h, 48h, 70h)", async () => {
    for (const hoursSinceAlert of [1, 24, 48, 70]) {
      resetAll();
      const success = staleSuccess();
      mockHistories({
        [JOB.ingestionJobName]: [success],
        [JOB.watchdogJobName]: [alertRow(success.finishedAt, hoursSinceAlert)],
      });
      const result = await runIngestionWatchdog(JOB, NOW);
      expect(result.alertSent, `${hoursSinceAlert}h`).toBe(false);
      expect(result.health.reminderDue, `${hoursSinceAlert}h`).toBe(false);
      expect(result.reason).toBe("already alerted for this episode — suppressed");
      expect(sendEmailMock).not.toHaveBeenCalled();
    }
  });

  it("C. reminder is sent once 72h have passed since the last alert, as a clearly marked reminder", async () => {
    resetAll();
    const success = staleSuccess();
    const prior = alertRow(success.finishedAt, 72);
    mockHistories({ [JOB.ingestionJobName]: [success], [JOB.watchdogJobName]: [prior] });
    const result = await runIngestionWatchdog(JOB, NOW);

    expect(result.health.alertAlreadySent).toBe(true);
    expect(result.health.reminderDue).toBe(true);
    expect(result.alertSent).toBe(true);
    expect(result.reason).toBe("reminder sent");
    const [email] = sendEmailMock.mock.calls[0];
    expect(email.subject).toMatch(/^Reminder — PEIC: SBP ingestion stale/);
    expect(email.text).toContain(`Last alert sent ${prior.finishedAt}`);
    expect(email.text).toContain("every 72h");
    // Still the same safe, credential-free content as the initial alert.
    expect(email.text).toContain("Last successful run");
  });

  it("D. the 72h boundary tolerates the cron's own timing: due at 71h, not due a hair before", async () => {
    // The watchdog is a once-a-day cron that logs its row a few seconds after it starts, so the third daily run sees slightly UNDER 72h.
    // Without the 1h tolerance this would silently become a 96h cadence (see test H).
    resetAll();
    const success = staleSuccess();
    const justUnder = new Date(NOW.getTime() - (71 * HOUR - 1)).toISOString();
    const exactly = new Date(NOW.getTime() - 71 * HOUR).toISOString();
    const mk = (finishedAt: string) => [run(JOB.watchdogJobName, { finishedAt, status: "failure", detail: `alerted-for=${success.finishedAt}` })];

    mockHistories({ [JOB.ingestionJobName]: [success], [JOB.watchdogJobName]: mk(justUnder) });
    expect((await runIngestionWatchdog(JOB, NOW)).alertSent).toBe(false);

    mockHistories({ [JOB.ingestionJobName]: [success], [JOB.watchdogJobName]: mk(exactly) });
    expect((await runIngestionWatchdog(JOB, NOW)).alertSent).toBe(true);
  });

  it("E. the reminder interval is measured from the MOST RECENT alert, not the first", async () => {
    resetAll();
    const success = staleSuccess();
    // First alert 150h ago, a reminder 30h ago -> only 30h since the last one: suppressed.
    mockHistories({
      [JOB.ingestionJobName]: [success],
      [JOB.watchdogJobName]: [alertRow(success.finishedAt, 150), alertRow(success.finishedAt, 30)],
    });
    const result = await runIngestionWatchdog(JOB, NOW);
    expect(result.health.lastAlertAt).toBe(new Date(NOW.getTime() - 30 * HOUR).toISOString());
    expect(result.alertSent).toBe(false);
  });

  it("F. idempotency keys: deterministic within one reminder interval, distinct for each successive reminder, distinct from the initial alert", async () => {
    resetAll();
    const success = staleSuccess();
    const initialKey = `${JOB.watchdogJobName}-${success.finishedAt}`;

    // Two invocations in the same interval see the same last alert -> same key (provider-level dedupe).
    const alert1 = alertRow(success.finishedAt, 72);
    mockHistories({ [JOB.ingestionJobName]: [success], [JOB.watchdogJobName]: [alert1] });
    await Promise.all([runIngestionWatchdog(JOB, NOW), runIngestionWatchdog(JOB, NOW)]);
    const [, k1a] = sendEmailMock.mock.calls[0];
    const [, k1b] = sendEmailMock.mock.calls[1];
    expect(k1a).toBe(k1b);
    expect(k1a).toBe(`${initialKey}-reminder-after-${alert1.finishedAt}`);

    // That reminder is logged at NOW; the NEXT one (72h later) is anchored to that row -> a different key.
    sendEmailMock.mockClear();
    const reminder1Row = run(JOB.watchdogJobName, {
      finishedAt: NOW.toISOString(),
      status: "failure",
      detail: `alerted-for=${success.finishedAt} | reminder-after=${alert1.finishedAt}`,
    });
    mockHistories({ [JOB.ingestionJobName]: [success], [JOB.watchdogJobName]: [alert1, reminder1Row] });
    await runIngestionWatchdog(JOB, new Date(NOW.getTime() + 72 * HOUR));
    const [, k2] = sendEmailMock.mock.calls[0];
    expect(k2).toBe(`${initialKey}-reminder-after-${reminder1Row.finishedAt}`);
    expect(new Set([initialKey, k1a, k2]).size).toBe(3);
  });

  it("G. a reminder writes the same alert marker (so it suppresses the next 72h) plus an audit field; a suppressed run writes neither", async () => {
    resetAll();
    const success = staleSuccess();
    const prior = alertRow(success.finishedAt, 80);
    mockHistories({ [JOB.ingestionJobName]: [success], [JOB.watchdogJobName]: [prior] });
    await runIngestionWatchdog(JOB, NOW);
    const detail = logCronRunMock.mock.calls[0][3] as string;
    expect(detail).toContain(`alerted-for=${success.finishedAt}`);
    expect(detail).toContain(`reminder-after=${prior.finishedAt}`);

    // Replaying that row as history -> the next hour's check is suppressed.
    sendEmailMock.mockClear();
    const reminderRow = run(JOB.watchdogJobName, { finishedAt: NOW.toISOString(), status: "failure", detail });
    mockHistories({ [JOB.ingestionJobName]: [success], [JOB.watchdogJobName]: [prior, reminderRow] });
    const next = await runIngestionWatchdog(JOB, new Date(NOW.getTime() + HOUR));
    expect(next.alertSent).toBe(false);
    expect(sendEmailMock).not.toHaveBeenCalled();
    expect(logCronRunMock.mock.calls[1][3]).not.toContain("alerted-for=");
    expect(logCronRunMock.mock.calls[1][3]).not.toContain("reminder-after=");
  });

  it("H. simulated daily cron over 12 days: alerts land on days 0, 3, 6, 9 — NOT every 4th day despite the run being logged seconds after it starts", async () => {
    resetAll();
    const success = successAgo(JOB.ingestionJobName, 40); // already stale on day 0
    const rows: CronRunRecord[] = [];
    const alertDays: number[] = [];
    const DAY = 24 * HOUR;
    for (let day = 0; day < 12; day++) {
      const runNow = new Date(NOW.getTime() + day * DAY); // cron fires at the same time daily
      mockHistories({ [JOB.ingestionJobName]: [success], [JOB.watchdogJobName]: [...rows] });
      sendEmailMock.mockClear();
      logCronRunMock.mockClear();
      await runIngestionWatchdog(JOB, runNow);
      if (sendEmailMock.mock.calls.length > 0) alertDays.push(day);
      // logCronRun runs after the send; the DB stamps finished_at a few seconds after the run began.
      const [, , status, detail] = logCronRunMock.mock.calls[0];
      rows.unshift(run(JOB.watchdogJobName, { finishedAt: new Date(runNow.getTime() + 3000).toISOString(), status, detail }));
    }
    expect(alertDays).toEqual([0, 3, 6, 9]);
  });

  it("I. recovery: once ingestion succeeds again no reminder is sent, however long ago the last alert was", async () => {
    resetAll();
    const old = staleSuccess();
    const recovery = successAgo(JOB.ingestionJobName, 2);
    mockHistories({
      [JOB.ingestionJobName]: [old, recovery],
      [JOB.watchdogJobName]: [alertRow(old.finishedAt, 500)],
    });
    const result = await runIngestionWatchdog(JOB, NOW);
    expect(result.health.state).toBe("healthy");
    expect(result.health.reminderDue).toBe(false);
    expect(result.alertSent).toBe(false);
    expect(sendEmailMock).not.toHaveBeenCalled();
  });

  it("J. a NEW failure after recovery is an initial alert (not a reminder), even if the previous episode's alert is itself >72h old", async () => {
    resetAll();
    const old = successAgo(JOB.ingestionJobName, 400);
    const recovery = successAgo(JOB.ingestionJobName, 40); // recovered, then failed again
    mockHistories({
      [JOB.ingestionJobName]: [old, recovery],
      [JOB.watchdogJobName]: [alertRow(old.finishedAt, 300)],
    });
    const result = await runIngestionWatchdog(JOB, NOW);
    expect(result.health.alertAlreadySent).toBe(false);
    expect(result.alertSent).toBe(true);
    expect(result.reason).toBe("alert sent");
    expect(sendEmailMock.mock.calls[0][0].subject).not.toMatch(/^Reminder/);
    expect(sendEmailMock.mock.calls[0][1]).toBe(`${JOB.watchdogJobName}-${recovery.finishedAt}`);
  });

  it("K. a failed reminder send writes no marker and is retried on the next invocation with the same key", async () => {
    resetAll();
    const success = staleSuccess();
    const prior = alertRow(success.finishedAt, 80);
    mockHistories({ [JOB.ingestionJobName]: [success], [JOB.watchdogJobName]: [prior] });
    sendEmailMock.mockResolvedValue({ success: false, error: "resend down" });

    const first = await runIngestionWatchdog(JOB, NOW);
    expect(first.alertSent).toBe(false);
    expect(first.reason).toBe("reminder failed: resend down");
    const failedDetail = logCronRunMock.mock.calls[0][3] as string;
    expect(failedDetail).not.toContain("alerted-for=");

    // The failed attempt's row doesn't count as an alert, so the next run is still due.
    sendEmailMock.mockResolvedValue({ success: true, id: "msg_2" });
    const failedRow = run(JOB.watchdogJobName, { finishedAt: NOW.toISOString(), status: "failure", detail: failedDetail });
    mockHistories({ [JOB.ingestionJobName]: [success], [JOB.watchdogJobName]: [prior, failedRow] });
    const retry = await runIngestionWatchdog(JOB, new Date(NOW.getTime() + 24 * HOUR));
    expect(retry.alertSent).toBe(true);
    expect(sendEmailMock.mock.calls[0][1]).toBe(sendEmailMock.mock.calls[1][1]);
  });

  it("L. never-run episodes also remind every 72h", async () => {
    resetAll();
    const priorNever = run(JOB.watchdogJobName, {
      finishedAt: new Date(NOW.getTime() - 72 * HOUR).toISOString(),
      status: "failure",
      detail: "state=never-run | alerted-for=never",
    });
    mockHistories({ [JOB.watchdogJobName]: [priorNever] });
    const result = await runIngestionWatchdog(JOB, NOW);
    expect(result.health.state).toBe("never-run");
    expect(result.alertSent).toBe(true);
    expect(sendEmailMock.mock.calls[0][0].subject).toMatch(/^Reminder — PEIC: SBP ingestion has never completed successfully/);
    expect(sendEmailMock.mock.calls[0][1]).toBe(`${JOB.watchdogJobName}-never-reminder-after-${priorNever.finishedAt}`);

    resetAll();
    mockHistories({ [JOB.watchdogJobName]: [{ ...priorNever, finishedAt: new Date(NOW.getTime() - 24 * HOUR).toISOString() }] });
    expect((await runIngestionWatchdog(JOB, NOW)).alertSent).toBe(false);
  });

  it("M. missing ADMIN_EMAIL on a due reminder: skipped without throwing, no marker, nothing sent", async () => {
    resetAll();
    delete process.env.ADMIN_EMAIL;
    const success = staleSuccess();
    mockHistories({ [JOB.ingestionJobName]: [success], [JOB.watchdogJobName]: [alertRow(success.finishedAt, 80)] });
    const result = await runIngestionWatchdog(JOB, NOW);
    expect(result.alertSent).toBe(false);
    expect(result.reason).toContain("ADMIN_EMAIL");
    expect(sendEmailMock).not.toHaveBeenCalled();
    expect(logCronRunMock.mock.calls[0][3]).not.toContain("alerted-for=");
    process.env.ADMIN_EMAIL = "ops@example.com";
  });

  it("N. job isolation: another job's recent alert neither triggers nor suppresses this job's reminder", async () => {
    resetAll();
    const sbpSuccess = successAgo(SBP_MONITOR_JOB.ingestionJobName, 200);
    const wbSuccess = successAgo(WORLD_BANK_MONITOR_JOB.ingestionJobName, 300);
    const wbRecentAlert = run(WORLD_BANK_MONITOR_JOB.watchdogJobName, {
      finishedAt: new Date(NOW.getTime() - 1 * HOUR).toISOString(),
      status: "failure",
      detail: `alerted-for=${wbSuccess.finishedAt}`,
    });
    mockHistories({
      [SBP_MONITOR_JOB.ingestionJobName]: [sbpSuccess],
      [SBP_MONITOR_JOB.watchdogJobName]: [alertRow(sbpSuccess.finishedAt, 80)],
      [WORLD_BANK_MONITOR_JOB.ingestionJobName]: [wbSuccess],
      [WORLD_BANK_MONITOR_JOB.watchdogJobName]: [wbRecentAlert],
    });
    const sbp = await runIngestionWatchdog(SBP_MONITOR_JOB, NOW);
    const wb = await runIngestionWatchdog(WORLD_BANK_MONITOR_JOB, NOW);
    expect(sbp.alertSent).toBe(true); // SBP's own 80h-old alert -> reminder due
    expect(wb.alertSent).toBe(false); // World Bank's own 1h-old alert -> still suppressed
  });

  it("O. evaluator: reminderDue is false when healthy or when no alert was ever sent; lastAlertAt is the latest of several; works on the exported constant", () => {
    resetAll();
    expect(REMINDER_INTERVAL_HOURS).toBe(72);

    const stale = staleSuccess();
    const noAlert = evaluateIngestionHealth([stale], [], NOW, JOB);
    expect(noAlert.lastAlertAt).toBeNull();
    expect(noAlert.reminderDue).toBe(false);

    const healthy = successAgo(JOB.ingestionJobName, 2);
    const healthyWithOldAlert = evaluateIngestionHealth([healthy], [alertRow(healthy.finishedAt, 500)], NOW, JOB);
    expect(healthyWithOldAlert.state).toBe("healthy");
    expect(healthyWithOldAlert.reminderDue).toBe(false);

    const latest = alertRow(stale.finishedAt, 10);
    const several = evaluateIngestionHealth([stale], [alertRow(stale.finishedAt, 300), latest, alertRow(stale.finishedAt, 100)], NOW, JOB);
    expect(several.lastAlertAt).toBe(latest.finishedAt);
  });

  it("P. security: a reminder's email and run-log row carry no secrets or provider URLs", async () => {
    resetAll();
    process.env.SBP_EASYDATA_API_KEY = "SUPER-SECRET-REMINDER-KEY";
    process.env.NOTIFICATION_WORKER_SECRET = "FAKE-INTERNAL-SECRET";
    const success = staleSuccess();
    mockHistories({ [JOB.ingestionJobName]: [success], [JOB.watchdogJobName]: [alertRow(success.finishedAt, 80)] });
    await runIngestionWatchdog(JOB, NOW);

    const blobs = [JSON.stringify(sendEmailMock.mock.calls[0]), String(logCronRunMock.mock.calls[0][3])];
    for (const blob of blobs) {
      expect(blob).not.toContain("SUPER-SECRET-REMINDER-KEY");
      expect(blob).not.toContain("FAKE-INTERNAL-SECRET");
      expect(blob).not.toContain("easydata.sbp.org.pk");
      expect(blob).not.toContain("api_key");
    }
  });

  it("Q. email sent but the run-log write is lost: the next invocation re-sends with the IDENTICAL key (at-least-once; never a missed alert) — initial alert and reminder", async () => {
    // logCronRun is best-effort and never throws, so a lost write just means no marker row exists next time.
    resetAll();
    const success = staleSuccess();

    // Initial alert: sent, row lost.
    mockHistories({ [JOB.ingestionJobName]: [success] });
    const first = await runIngestionWatchdog(JOB, NOW);
    expect(first.alertSent).toBe(true);
    // Next invocation sees the same (marker-less) history -> alerts again, same key, so Resend can dedupe inside its window.
    const second = await runIngestionWatchdog(JOB, new Date(NOW.getTime() + HOUR));
    expect(second.alertSent).toBe(true);
    expect(sendEmailMock.mock.calls[0][1]).toBe(sendEmailMock.mock.calls[1][1]);
    expect(sendEmailMock.mock.calls[1][0].subject).not.toMatch(/^Reminder/); // still an initial alert, not misreported as a reminder

    // Reminder: sent, row lost -> next invocation repeats it, anchored to the same previous alert -> same key.
    resetAll();
    const prior = alertRow(success.finishedAt, 80);
    mockHistories({ [JOB.ingestionJobName]: [success], [JOB.watchdogJobName]: [prior] });
    await runIngestionWatchdog(JOB, NOW);
    await runIngestionWatchdog(JOB, new Date(NOW.getTime() + HOUR));
    expect(sendEmailMock).toHaveBeenCalledTimes(2);
    expect(sendEmailMock.mock.calls[0][1]).toBe(sendEmailMock.mock.calls[1][1]);
    expect(sendEmailMock.mock.calls[0][1]).toBe(`${JOB.watchdogJobName}-${success.finishedAt}-reminder-after-${prior.finishedAt}`);
  });

  it("R. daily cron with the OBSERVED production start-time spread (09:11:34-09:36:07, 25 min): reminders still land on every third run for 30 days", async () => {
    resetAll();
    const success = successAgo(JOB.ingestionJobName, 40);
    const DAY = 24 * HOUR;
    // Deterministic pseudo-random offsets spanning exactly the observed 0..1473s spread (no Math.random: tests must be reproducible).
    let seed = 12345;
    const nextOffsetMs = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return (seed / 2147483648) * 1473 * 1000;
    };
    const rows: CronRunRecord[] = [];
    const alertDays: number[] = [];
    for (let day = 0; day < 30; day++) {
      const runNow = new Date(NOW.getTime() + day * DAY + nextOffsetMs());
      mockHistories({ [JOB.ingestionJobName]: [success], [JOB.watchdogJobName]: [...rows] });
      sendEmailMock.mockClear();
      logCronRunMock.mockClear();
      await runIngestionWatchdog(JOB, runNow);
      if (sendEmailMock.mock.calls.length > 0) alertDays.push(day);
      const [, , status, detail] = logCronRunMock.mock.calls[0];
      rows.unshift(run(JOB.watchdogJobName, { finishedAt: new Date(runNow.getTime() + 2000).toISOString(), status, detail }));
    }
    expect(alertDays).toEqual([0, 3, 6, 9, 12, 15, 18, 21, 24, 27]);
  });

  it("S. the reminder logic is identical for every monitored job (each uses its own history, interval is job-independent)", async () => {
    for (const job of MONITORED_INGESTION_JOBS) {
      resetAll();
      activateGithubRunner(); // no effect on jobs without an activation hook
      const stale = asJobRow(job, successAgo(job.ingestionJobName, job.staleAfterHours + 100));
      const mk = (hoursAgo: number) =>
        run(job.watchdogJobName, {
          finishedAt: new Date(NOW.getTime() - hoursAgo * HOUR).toISOString(),
          status: "failure",
          detail: `alerted-for=${stale.finishedAt}`,
        });

      mockHistories({ [job.ingestionJobName]: [stale], [job.watchdogJobName]: [mk(48)] });
      expect((await runIngestionWatchdog(job, NOW)).alertSent, `${job.label} @48h`).toBe(false);

      mockHistories({ [job.ingestionJobName]: [stale], [job.watchdogJobName]: [mk(73)] });
      const due = await runIngestionWatchdog(job, NOW);
      expect(due.alertSent, `${job.label} @73h`).toBe(true);
      expect(sendEmailMock.mock.calls.at(-1)![1]).toBe(`${job.watchdogJobName}-${stale.finishedAt}-reminder-after-${mk(73).finishedAt}`);
    }
  });
});

// Phase 23 — carry the last known success forward from the watchdog's own record
// once the bounded (50-row) ingestion history no longer contains any success.
describe("J. success-history carry-forward — Phase 23", () => {
  const JOB = SBP_MONITOR_JOB;
  const iso = (hoursFromNow: number) => new Date(NOW.getTime() + hoursFromNow * HOUR).toISOString();
  const failureAgo = (hours: number) => run(JOB.ingestionJobName, { finishedAt: iso(-hours), status: "failure" });
  /** A full 50-row ingestion window containing only failures — the last success has been trimmed away. */
  const fullFailureWindow = () => Array.from({ length: 50 }, (_, i) => failureAgo(i + 1));
  /** A watchdog row exactly as runIngestionWatchdog writes it. */
  const wdRow = (hoursAgo: number, detail: string | null, jobName = JOB.watchdogJobName) =>
    run(jobName, { finishedAt: iso(-hoursAgo), status: "failure", detail });
  const detailWith = (lastSuccess: string, reason = "no-alert (already alerted for this episode — suppressed)") =>
    `job=${JOB.ingestionJobName} | state=stale | last-success=${lastSuccess} | age=10d 0h | ${reason}`;

  it("A. a success that has fallen out of the 50-row window is still found via the watchdog's record (not 'never-run')", () => {
    resetAll();
    const lastSuccess = iso(-240); // 10 days ago, long gone from the ingestion window
    const health = evaluateIngestionHealth(fullFailureWindow(), [wdRow(24, detailWith(lastSuccess))], NOW, JOB);
    expect(health.state).toBe("stale");
    expect(health.lastSuccessAt).toBe(lastSuccess);
    expect(health.lastSuccessSource).toBe("watchdog-record");
    expect(health.ageMs).toBe(240 * HOUR);
    expect(health.episodeKey).toBe(lastSuccess);
  });

  it("A2. the alert for that situation says 'stale', not 'never completed successfully'", async () => {
    resetAll();
    const lastSuccess = iso(-240);
    mockHistories({ [JOB.ingestionJobName]: fullFailureWindow(), [JOB.watchdogJobName]: [wdRow(24, detailWith(lastSuccess))] });
    const result = await runIngestionWatchdog(JOB, NOW);
    expect(result.alertSent).toBe(true);
    const [email, key] = sendEmailMock.mock.calls[0];
    expect(email.subject).toMatch(/stale — no successful run in 10d/);
    expect(email.subject).not.toMatch(/never completed/);
    expect(key).toBe(`${JOB.watchdogJobName}-${lastSuccess}`);
    // And the row it logs keeps the carried value, so the chain continues tomorrow.
    expect(logCronRunMock.mock.calls[0][3]).toContain(`last-success=${lastSuccess}`);
  });

  it("A3. a carried success inside the threshold keeps the job healthy", () => {
    resetAll();
    const recent = iso(-10);
    const health = evaluateIngestionHealth(fullFailureWindow(), [wdRow(2, detailWith(recent, "healthy"))], NOW, JOB);
    expect(health.state).toBe("healthy");
    expect(health.lastSuccessSource).toBe("watchdog-record");
  });

  it("B. complete history is unchanged: the ingestion run wins, and an older carried value is ignored", () => {
    resetAll();
    const real = iso(-5);
    const health = evaluateIngestionHealth(
      [run(JOB.ingestionJobName, { finishedAt: real })],
      [wdRow(30, detailWith(iso(-200)))],
      NOW,
      JOB,
    );
    expect(health.lastSuccessAt).toBe(real);
    expect(health.lastSuccessSource).toBe("ingestion-history");
    expect(health.state).toBe("healthy");
  });

  it("B2. with no watchdog record at all, behaviour is exactly the pre-carry-forward behaviour", () => {
    resetAll();
    const h = evaluateIngestionHealth([successAgo(JOB.ingestionJobName, 40)], [], NOW, JOB);
    expect(h.state).toBe("stale");
    expect(h.lastSuccessSource).toBe("ingestion-history");
    expect(evaluateIngestionHealth([], [], NOW, JOB).state).toBe("never-run");
  });

  it("C. the newest valid timestamp wins across both sources, whatever order the rows arrive in", () => {
    resetAll();
    // Carried value NEWER than the only success still in the window.
    const olderIngestion = iso(-100);
    const newerCarried = iso(-30);
    const h1 = evaluateIngestionHealth([run(JOB.ingestionJobName, { finishedAt: olderIngestion })], [wdRow(10, detailWith(newerCarried))], NOW, JOB);
    expect(h1.lastSuccessAt).toBe(newerCarried);
    expect(h1.lastSuccessSource).toBe("watchdog-record");

    // Several carried values: the newest is chosen, not the first or last row.
    const rows = [wdRow(5, detailWith(iso(-90))), wdRow(10, detailWith(iso(-20))), wdRow(15, detailWith(iso(-60)))];
    for (const order of [rows, [...rows].reverse(), [rows[1], rows[0], rows[2]]]) {
      expect(evaluateIngestionHealth(fullFailureWindow(), order, NOW, JOB).lastSuccessAt).toBe(iso(-20));
    }

    // An ingestion success newer than every carried value wins.
    const newestIngestion = iso(-3);
    const h2 = evaluateIngestionHealth([run(JOB.ingestionJobName, { finishedAt: newestIngestion })], [wdRow(10, detailWith(iso(-20)))], NOW, JOB);
    expect(h2.lastSuccessAt).toBe(newestIngestion);
    expect(h2.lastSuccessSource).toBe("ingestion-history");
  });

  it("C2. a tie keeps the ingestion row's own string (so an existing alert marker still matches)", () => {
    resetAll();
    const ingestionString = "2026-08-10T09:00:00.000+00:00";
    const carriedSameInstant = "2026-08-10T09:00:00.000Z";
    const h = evaluateIngestionHealth(
      [run(JOB.ingestionJobName, { finishedAt: ingestionString })],
      [wdRow(5, detailWith(carriedSameInstant))],
      NOW,
      JOB,
    );
    expect(h.lastSuccessAt).toBe(ingestionString);
    expect(h.lastSuccessSource).toBe("ingestion-history");
  });

  it("D. missing and malformed carried timestamps are ignored safely (they never create a success)", () => {
    resetAll();
    const bad = [
      wdRow(1, null), // no detail at all
      wdRow(2, ""), // empty detail
      wdRow(3, `job=${JOB.ingestionJobName} | state=stale | age=3d 0h`), // field absent
      wdRow(4, detailWith("never")), // the literal the watchdog writes when there is none
      wdRow(5, detailWith("garbage")),
      wdRow(6, detailWith("2026-08-10")), // date only, not a full timestamp
      wdRow(7, detailWith("2026-13-45T99:99:99Z")), // right shape, impossible instant
      wdRow(8, detailWith("")), // empty value
      wdRow(9, `last-success=${iso(-50)}extra`), // trailing junk
    ];
    const h = evaluateIngestionHealth(fullFailureWindow(), bad, NOW, JOB);
    expect(h.state).toBe("never-run");
    expect(h.lastSuccessAt).toBeNull();
    expect(h.lastSuccessSource).toBeNull();
    expect(h.episodeKey).toBe("never");
  });

  it("D2. one malformed row does not hide a valid one next to it", () => {
    resetAll();
    const valid = iso(-72);
    const h = evaluateIngestionHealth(fullFailureWindow(), [wdRow(1, detailWith("garbage")), wdRow(2, detailWith(valid)), wdRow(3, null)], NOW, JOB);
    expect(h.lastSuccessAt).toBe(valid);
  });

  it("D3. a future-dated carried value cannot silence an outage; small clock skew is tolerated", () => {
    resetAll();
    const farFuture = iso(48);
    const hFuture = evaluateIngestionHealth(fullFailureWindow(), [wdRow(1, detailWith(farFuture))], NOW, JOB);
    expect(hFuture.state).toBe("never-run"); // ignored, NOT "healthy for two more days"

    const slightlyAhead = iso(0.5); // 30 min ahead: ingestion-host clock skew
    const hSkew = evaluateIngestionHealth(fullFailureWindow(), [wdRow(1, detailWith(slightlyAhead))], NOW, JOB);
    expect(hSkew.lastSuccessAt).toBe(slightlyAhead);

    // A bad future value does not displace a good older one.
    const good = iso(-60);
    const hBoth = evaluateIngestionHealth(fullFailureWindow(), [wdRow(1, detailWith(farFuture)), wdRow(2, detailWith(good))], NOW, JOB);
    expect(hBoth.lastSuccessAt).toBe(good);
  });

  it("D4. only the FIRST last-success field of a row counts, so later free text (e.g. a provider error) cannot spoof one", () => {
    resetAll();
    const real = iso(-100);
    const spoof = iso(-1);
    const detail = `job=x | state=stale | last-success=${real} | age=4d 4h | no-alert (alert failed: boom | last-success=${spoof})`;
    expect(evaluateIngestionHealth(fullFailureWindow(), [wdRow(1, detail)], NOW, JOB).lastSuccessAt).toBe(real);
  });

  it("D5. another job's watchdog ledger is never read", () => {
    resetAll();
    const other = wdRow(1, detailWith(iso(-5)), WORLD_BANK_MONITOR_JOB.watchdogJobName);
    expect(evaluateIngestionHealth(fullFailureWindow(), [other], NOW, JOB).state).toBe("never-run");
  });

  it("D6. an ingestion success row with an unusable timestamp is not evidence of health", () => {
    resetAll();
    const broken = run(JOB.ingestionJobName, { finishedAt: "not-a-date" });
    const h = evaluateIngestionHealth([broken], [], NOW, JOB);
    expect(h.state).toBe("never-run");
    expect(h.lastSuccessAt).toBeNull();
  });

  it("E. a genuinely never-successful job stays never-run and still alerts as such", async () => {
    resetAll();
    mockHistories({ [JOB.ingestionJobName]: fullFailureWindow(), [JOB.watchdogJobName]: [wdRow(24, detailWith("never"))] });
    const result = await runIngestionWatchdog(JOB, NOW);
    expect(result.health.state).toBe("never-run");
    expect(result.health.lastSuccessSource).toBeNull();
    expect(result.alertSent).toBe(true);
    expect(sendEmailMock.mock.calls[0][0].subject).toMatch(/has never completed successfully/);
    expect(sendEmailMock.mock.calls[0][1]).toBe(`${JOB.watchdogJobName}-never`);
  });

  it("F. the episode key and reminder cadence stay stable for 60 days of failures, long after the success leaves the 50-row window", async () => {
    resetAll();
    const DAY = 24 * HOUR;
    const lastSuccess = new Date(NOW.getTime() - 40 * HOUR).toISOString(); // stale on day 0
    let ingestion: CronRunRecord[] = [run(JOB.ingestionJobName, { finishedAt: lastSuccess })];
    let watchdog: CronRunRecord[] = [];
    const keys = new Set<string>();
    const sources = new Set<string | null>();
    const alertDays: number[] = [];
    const subjects: string[] = [];
    let windowLostSuccessOnDay: number | null = null;

    for (let day = 0; day < 60; day++) {
      const runNow = new Date(NOW.getTime() + day * DAY);
      // The laptop is on and failing: logon + 08:00 triggers, each with retries -> several failure rows a day. The real
      // retention trim (newest 50 per job) is applied to both ledgers.
      for (let k = 0; k < 4; k++) {
        ingestion.unshift(run(JOB.ingestionJobName, { finishedAt: new Date(runNow.getTime() - (k + 1) * 60_000).toISOString(), status: "failure" }));
      }
      ingestion = ingestion.slice(0, 50);
      if (windowLostSuccessOnDay === null && !ingestion.some((r) => r.status === "success")) windowLostSuccessOnDay = day;

      mockHistories({ [JOB.ingestionJobName]: ingestion, [JOB.watchdogJobName]: watchdog });
      sendEmailMock.mockClear();
      logCronRunMock.mockClear();
      const result = await runIngestionWatchdog(JOB, runNow);

      keys.add(result.health.episodeKey);
      sources.add(result.health.lastSuccessSource);
      if (sendEmailMock.mock.calls.length > 0) {
        alertDays.push(day);
        subjects.push(sendEmailMock.mock.calls[0][0].subject);
      }
      const [, , status, detail] = logCronRunMock.mock.calls[0];
      watchdog.unshift(run(JOB.watchdogJobName, { finishedAt: new Date(runNow.getTime() + 2000).toISOString(), status, detail }));
      watchdog = watchdog.slice(0, 50);
    }

    // The scenario genuinely exercised the problem: the success really did leave the window.
    expect(windowLostSuccessOnDay).not.toBeNull();
    expect(windowLostSuccessOnDay!).toBeLessThan(20);
    expect(ingestion.some((r) => r.status === "success")).toBe(false);

    expect([...keys]).toEqual([lastSuccess]); // ONE episode throughout
    expect(sources.has("watchdog-record")).toBe(true);
    expect(alertDays).toEqual(Array.from({ length: 20 }, (_, i) => i * 3)); // initial on day 0, then every third day, no extra alerts
    expect(subjects[0]).not.toMatch(/^Reminder/);
    for (const s of subjects.slice(1)) expect(s).toMatch(/^Reminder — /);
    for (const s of subjects) expect(s).not.toMatch(/never completed/);
  });

  it("G. recovery after a carried episode ends it; the next failure is a NEW episode with an initial alert", async () => {
    resetAll();
    const oldSuccess = iso(-400);
    const oldAlert = wdRow(80, `${detailWith(oldSuccess)} | alerted-for=${oldSuccess}`);

    // Recovery: a fresh success appears in the ingestion history.
    const recovery = iso(-2);
    mockHistories({
      [JOB.ingestionJobName]: [run(JOB.ingestionJobName, { finishedAt: recovery }), ...fullFailureWindow().slice(0, 49)],
      [JOB.watchdogJobName]: [oldAlert],
    });
    const healthy = await runIngestionWatchdog(JOB, NOW);
    expect(healthy.health.state).toBe("healthy");
    expect(healthy.health.lastSuccessAt).toBe(recovery); // newer than the carried 400h-old value
    expect(healthy.health.lastSuccessSource).toBe("ingestion-history");
    expect(healthy.alertSent).toBe(false);
    expect(sendEmailMock).not.toHaveBeenCalled();

    // It later goes stale again: a different episode key, and an INITIAL alert (not a reminder).
    const later = new Date(NOW.getTime() + 60 * HOUR);
    const rows = [wdRow(0, detailWith(recovery, "healthy"))];
    mockHistories({
      [JOB.ingestionJobName]: [run(JOB.ingestionJobName, { finishedAt: recovery })],
      [JOB.watchdogJobName]: [...rows, oldAlert],
    });
    const again = await runIngestionWatchdog(JOB, later);
    expect(again.health.state).toBe("stale");
    expect(again.health.episodeKey).toBe(recovery);
    expect(again.health.episodeKey).not.toBe(oldSuccess);
    expect(again.health.alertAlreadySent).toBe(false); // the old episode's marker does not carry over
    expect(again.alertSent).toBe(true);
    expect(sendEmailMock.mock.calls[0][0].subject).not.toMatch(/^Reminder/);
    expect(sendEmailMock.mock.calls[0][1]).toBe(`${JOB.watchdogJobName}-${recovery}`);
  });

  it("H. identical behaviour for every monitored job", () => {
    for (const job of MONITORED_INGESTION_JOBS) {
      resetAll();
      activateGithubRunner(); // no effect on jobs without an activation hook
      const lastSuccess = iso(-(job.staleAfterHours + 50));
      const window = Array.from({ length: 50 }, (_, i) => run(job.ingestionJobName, { finishedAt: iso(-(i + 1)), status: "failure" }));
      const ledger = [
        run(job.watchdogJobName, {
          finishedAt: iso(-24),
          status: "failure",
          detail: `job=${job.ingestionJobName} | state=stale | last-success=${lastSuccess} | age=x | no-alert (...)`,
        }),
      ];
      const h = evaluateIngestionHealth(window, ledger, NOW, job);
      expect(h.state, job.label).toBe("stale");
      expect(h.lastSuccessAt, job.label).toBe(lastSuccess);
      expect(h.lastSuccessSource, job.label).toBe("watchdog-record");
    }
  });

  it("I. security: carry-forward adds no secret, URL or credential to the email or run log", async () => {
    resetAll();
    process.env.SBP_EASYDATA_API_KEY = "SUPER-SECRET-CARRY-KEY";
    mockHistories({ [JOB.ingestionJobName]: fullFailureWindow(), [JOB.watchdogJobName]: [wdRow(24, detailWith(iso(-240)))] });
    await runIngestionWatchdog(JOB, NOW);
    for (const blob of [JSON.stringify(sendEmailMock.mock.calls[0]), String(logCronRunMock.mock.calls[0][3])]) {
      expect(blob).not.toContain("SUPER-SECRET-CARRY-KEY");
      expect(blob).not.toContain("easydata.sbp.org.pk");
      expect(blob).not.toContain("api_key");
    }
  });
});

// Phase 6 (G2) — the GitHub-hosted SBP runner watchdog (SBP_GITHUB_RUNNER_MONITOR_JOB). Same generic engine as every job
// above; these pin what is specific to it: the 30 h threshold, runner-only rows, inactive suppression, the activation grace,
// duplicate prevention, explicit auto-resolution, the GitHub public-history evidence, and laptop independence.
describe("K. GitHub runner watchdog — Phase 6 G2", () => {
  const GH = SBP_GITHUB_RUNNER_MONITOR_JOB;
  const iso = (hoursFromNow: number) => new Date(NOW.getTime() + hoursFromNow * HOUR).toISOString();
  const ghRow = (hoursAgo: number, status: CronRunRecord["status"] = "success", detail = "targeted | runner=github-hosted-production") =>
    run(GH.ingestionJobName, { finishedAt: iso(-hoursAgo), status, detail });
  const ledgerRow = (hoursAgo: number, status: CronRunRecord["status"], detail: string) => run(GH.watchdogJobName, { finishedAt: iso(-hoursAgo), status, detail });
  const githubAnswers = (runs: Array<{ created_at: string; event?: string; status?: string; conclusion: string | null }>) =>
    fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => ({ workflow_runs: runs.map((r) => ({ event: "schedule", status: "completed", ...r })) }) });
  const lastLog = () => logCronRunMock.mock.calls.at(-1)!;

  it("identity: its own job name (= the script's publication-check job), its own ledger, 6 h cadence, 30 h threshold", () => {
    expect(GH.ingestionJobName).toBe("sbp-publication-check");
    expect(GH.watchdogJobName).toBe("sbp-github-runner-watchdog");
    expect(GH.expectedIntervalHours).toBe(6);
    expect(GH.staleAfterHours).toBe(30);
    expect(GH.watchdogJobName).not.toBe(SBP_MONITOR_JOB.watchdogJobName);
    expect(GH.ingestionJobName).not.toBe(SBP_MONITOR_JOB.ingestionJobName);
    expect(GH.commandHint).not.toMatch(/key|token|secret|password|bearer/i);
  });

  it("30-hour threshold: a runner success 29 h ago is healthy, 30 h exactly is healthy, 31 h ago is stale", () => {
    resetAll();
    activateGithubRunner();
    expect(evaluateIngestionHealth([ghRow(29)], [], NOW, GH).state).toBe("healthy");
    expect(evaluateIngestionHealth([ghRow(30)], [], NOW, GH).state).toBe("healthy");
    expect(evaluateIngestionHealth([ghRow(31)], [], NOW, GH).state).toBe("stale");
  });

  it("counts only rows written by runner=github-hosted-production: laptop/Staging/look-alike rows on the same job name are ignored", async () => {
    resetAll();
    activateGithubRunner();
    mockHistories({
      [GH.ingestionJobName]: [
        ghRow(1, "success", "targeted | runner=FARZAM-LAPTOP"),
        ghRow(2, "success", "targeted | runner=github-hosted-staging-test"),
        ghRow(3, "success", "targeted | runner=github-hosted-production-fake"),
        ghRow(4, "success", null as unknown as string),
      ],
    });
    const r = await runIngestionWatchdog(GH, NOW);
    expect(r.health.state).toBe("never-run");
    expect(r.health.lastSuccessAt).toBeNull();
  });

  it("inactive suppression: not activated → state not-activated, no e-mail, no GitHub read, logged as skipped — even with no run ever recorded", async () => {
    resetAll();
    mockHistories({});
    const r = await runIngestionWatchdog(GH, NOW);
    expect(r.health.state).toBe("not-activated");
    expect(r.alertSent).toBe(false);
    expect(sendEmailMock).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    const [jobName, , status, detail] = lastLog();
    expect(jobName).toBe(GH.watchdogJobName);
    expect(status).toBe("skipped");
    expect(detail).toContain("state=not-activated");
    expect(detail).toContain("no-alert (not activated — no alert)");
  });

  it("inactive suppression also holds for an old stale success, an empty value and a future activation time", async () => {
    for (const value of [undefined, "", "   ", iso(+48)]) {
      resetAll();
      if (value !== undefined) process.env.SBP_GITHUB_RUNNER_ACTIVE_SINCE = value;
      mockHistories({ [GH.ingestionJobName]: [ghRow(500)] });
      const r = await runIngestionWatchdog(GH, NOW);
      expect(r.health.state, String(value)).toBe("not-activated");
      expect(sendEmailMock, String(value)).not.toHaveBeenCalled();
    }
  });

  it("activation grace: activated 10 h ago with no run yet → activating, no e-mail, logged as success", async () => {
    resetAll();
    activateGithubRunner(iso(-10));
    mockHistories({});
    const r = await runIngestionWatchdog(GH, NOW);
    expect(r.health.state).toBe("activating");
    expect(sendEmailMock).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(lastLog()[2]).toBe("success");
  });

  it("after the grace (activated 31 h ago, still no runner success) → never-run alert, with the GitHub evidence in the diagnosis", async () => {
    resetAll();
    activateGithubRunner(iso(-31));
    githubAnswers([]); // GitHub shows no run at all in the window
    mockHistories({});
    const r = await runIngestionWatchdog(GH, NOW);
    expect(r.health.state).toBe("never-run");
    expect(r.alertSent).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(r.diagnosis?.summary).toBe("schedule-stopped");
    expect(sendEmailMock.mock.calls[0][0].text).toContain("the schedule is not firing");
    expect(sendEmailMock.mock.calls[0][1]).toBe(`${GH.watchdogJobName}-never`);
  });

  it("an unparseable activation value fails toward alerting (monitored, no grace) — a typo cannot silence the watchdog", async () => {
    resetAll();
    process.env.SBP_GITHUB_RUNNER_ACTIVE_SINCE = "yes please";
    mockHistories({});
    const r = await runIngestionWatchdog(GH, NOW);
    expect(r.health.state).toBe("never-run");
    expect(r.alertSent).toBe(true);
  });

  it("stale after 30 h: alert once, then the alerted-for marker suppresses a duplicate on the next tick", async () => {
    resetAll();
    activateGithubRunner();
    const last = ghRow(31);
    mockHistories({ [GH.ingestionJobName]: [last] });
    const first = await runIngestionWatchdog(GH, NOW);
    expect(first.alertSent).toBe(true);
    expect(sendEmailMock).toHaveBeenCalledTimes(1);
    expect(sendEmailMock.mock.calls[0][1]).toBe(`${GH.watchdogJobName}-${last.finishedAt}`);
    const [, , status, detail] = lastLog();
    expect(status).toBe("failure");
    expect(detail).toContain(`alerted-for=${last.finishedAt}`);

    // Next tick (1 h later): the ledger now holds the alert row → suppressed, no second e-mail.
    sendEmailMock.mockClear();
    const later = new Date(NOW.getTime() + HOUR);
    mockHistories({ [GH.ingestionJobName]: [last], [GH.watchdogJobName]: [run(GH.watchdogJobName, { finishedAt: NOW.toISOString(), status, detail })] });
    const second = await runIngestionWatchdog(GH, later);
    expect(second.alertSent).toBe(false);
    expect(second.reason).toBe("already alerted for this episode — suppressed");
    expect(sendEmailMock).not.toHaveBeenCalled();
  });

  it("auto-resolution: the first healthy tick after an alerted episode sends nothing and records resolved-episode=<key> was-alerted", async () => {
    resetAll();
    activateGithubRunner();
    const oldSuccess = iso(-40);
    const alertedRow = ledgerRow(2, "failure", `job=${GH.ingestionJobName} | state=stale | last-success=${oldSuccess} | age=1d 14h | alerted-for=${oldSuccess} | diag=schedule-stopped`);
    mockHistories({ [GH.ingestionJobName]: [ghRow(1), ghRow(40)], [GH.watchdogJobName]: [alertedRow] });
    const r = await runIngestionWatchdog(GH, NOW);
    expect(r.health.state).toBe("healthy");
    expect(r.alertSent).toBe(false);
    expect(sendEmailMock).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    const [, , status, detail] = lastLog();
    expect(status).toBe("success");
    expect(detail).toContain(`resolved-episode=${oldSuccess} was-alerted`);
    expect(detail).toContain("diag=operating");
  });

  it("auto-resolution is recorded once: a healthy tick after a healthy tick adds no resolved-episode field", async () => {
    resetAll();
    activateGithubRunner();
    const healthyRow = ledgerRow(6, "success", `job=${GH.ingestionJobName} | state=healthy | last-success=${iso(-7)} | age=0h | no-alert (healthy — no alert)`);
    mockHistories({ [GH.ingestionJobName]: [ghRow(1)], [GH.watchdogJobName]: [healthyRow] });
    await runIngestionWatchdog(GH, NOW);
    expect(lastLog()[3]).not.toContain("resolved-episode=");
  });

  it("a recovered never-run episode that was never alerted (still in grace) resolves without was-alerted", async () => {
    resetAll();
    activateGithubRunner();
    const neverRow = ledgerRow(6, "failure", `job=${GH.ingestionJobName} | state=never-run | last-success=never | age=never | no-alert (ADMIN_EMAIL not configured — alert skipped)`);
    mockHistories({ [GH.ingestionJobName]: [ghRow(1)], [GH.watchdogJobName]: [neverRow] });
    await runIngestionWatchdog(GH, NOW);
    const detail = lastLog()[3] as string;
    expect(detail).toContain("resolved-episode=never");
    expect(detail).not.toContain("was-alerted");
  });

  it("a new failure after recovery is a new episode: a fresh alert, not a suppressed repeat of the old one", async () => {
    resetAll();
    activateGithubRunner();
    const oldSuccess = iso(-100);
    const recovered = ghRow(35);
    mockHistories({
      [GH.ingestionJobName]: [recovered, ghRow(100)],
      [GH.watchdogJobName]: [ledgerRow(60, "failure", `job=${GH.ingestionJobName} | state=stale | last-success=${oldSuccess} | age=x | alerted-for=${oldSuccess}`)],
    });
    const r = await runIngestionWatchdog(GH, NOW);
    expect(r.health.episodeKey).toBe(recovered.finishedAt);
    expect(r.alertSent).toBe(true);
    expect(sendEmailMock.mock.calls[0][1]).toBe(`${GH.watchdogJobName}-${recovered.finishedAt}`);
  });

  it("distinguishes the failure kinds from recorded rows: SBP key rejected, SBP edge refusing, generic execution failure", async () => {
    const cases: Array<[string, string]> = [
      ["targeted | runner=github-hosted-production | credentials-rejected (HTTP 401)", "sbp-key-rejected"],
      ["targeted | runner=github-hosted-production | stopped: HTTP 403 edge refused", "sbp-edge-refusing"],
      ["targeted | runner=github-hosted-production | stopped: HTTP 429", "sbp-edge-refusing"],
      ["targeted | runner=github-hosted-production | ledger write failed", "execution-failing"],
    ];
    for (const [detail, expected] of cases) {
      resetAll();
      activateGithubRunner();
      mockHistories({ [GH.ingestionJobName]: [ghRow(2, "failure", detail), ghRow(40)] });
      const r = await runIngestionWatchdog(GH, NOW);
      expect(r.health.state, detail).toBe("stale");
      expect(r.diagnosis?.summary, detail).toBe(expected);
    }
  });

  it("distinguishes, with no recorded run, a stopped schedule / runs failing before they log (auth) / runs that did not fail / unknown", async () => {
    const recent = iso(-3);
    const cases: Array<[() => void, string]> = [
      [() => githubAnswers([]), "schedule-stopped"],
      [() => githubAnswers([{ created_at: iso(-200), conclusion: "success" }]), "schedule-stopped"],
      [() => githubAnswers([{ created_at: recent, conclusion: "failure" }]), "failing-before-logging"],
      [() => githubAnswers([{ created_at: recent, conclusion: "startup_failure" }]), "failing-before-logging"],
      [() => githubAnswers([{ created_at: recent, conclusion: "cancelled" }]), "runs-not-logging"],
      [() => fetchMock.mockResolvedValue({ ok: false, status: 403, json: async () => ({}) }), "no-runs-recorded"],
      [() => fetchMock.mockRejectedValue(new Error("offline")), "no-runs-recorded"],
    ];
    for (const [arrange, expected] of cases) {
      resetAll();
      activateGithubRunner();
      arrange();
      mockHistories({ [GH.ingestionJobName]: [ghRow(40)] });
      const r = await runIngestionWatchdog(GH, NOW);
      expect(r.diagnosis?.summary, expected).toBe(expected);
      expect(r.alertSent, expected).toBe(true); // the evidence only explains; it never decides whether to alert
    }
  });

  it("an evidence hook that throws cannot break or silence the watchdog", async () => {
    resetAll();
    activateGithubRunner();
    const job = { ...GH, externalEvidence: async () => { throw new Error("boom"); } };
    mockHistories({ [GH.ingestionJobName]: [ghRow(40)] });
    const r = await runIngestionWatchdog(job, NOW);
    expect(r.alertSent).toBe(true);
    expect(r.diagnosis?.summary).toBe("no-runs-recorded");
  });

  it("the GitHub read is unauthenticated: no Authorization header and no credential in the URL", async () => {
    resetAll();
    activateGithubRunner();
    process.env.GITHUB_TOKEN = "ghp_SHOULD-NEVER-BE-SENT";
    githubAnswers([]);
    mockHistories({});
    await runIngestionWatchdog(GH, NOW);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("https://api.github.com/repos/Farzamx/pakistan-economy-dashboard-/actions/workflows/sbp-production-check.yml/runs?branch=main&per_page=20");
    const headers = Object.fromEntries(Object.entries((init as RequestInit).headers as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
    expect(headers.authorization).toBeUndefined();
    expect(JSON.stringify(fetchMock.mock.calls)).not.toContain("ghp_SHOULD-NEVER-BE-SENT");
    delete process.env.GITHUB_TOKEN;
  });

  it("the alert e-mail and the run-log row carry no URL, credential or secret-shaped value", async () => {
    resetAll();
    activateGithubRunner();
    process.env.SBP_EASYDATA_API_KEY = "SUPER-SECRET-GH-KEY";
    process.env.NOTIFICATION_WORKER_SECRET = "SUPER-SECRET-WORKER";
    githubAnswers([{ created_at: iso(-3), conclusion: "failure" }]);
    mockHistories({});
    await runIngestionWatchdog(GH, NOW);
    for (const blob of [JSON.stringify(sendEmailMock.mock.calls[0]), String(lastLog()[3])]) {
      expect(blob).not.toContain("SUPER-SECRET");
      expect(blob).not.toMatch(/https?:\/\//);
      expect(blob).not.toMatch(/sk-|api[_-]?key|secret|password|bearer|authorization/i);
    }
  });

  it("laptop independence: GitHub stale + laptop healthy, and laptop stale + GitHub healthy, each alert only for itself", async () => {
    resetAll();
    activateGithubRunner();
    mockHistories({
      [SBP_MONITOR_JOB.ingestionJobName]: [successAgo(SBP_MONITOR_JOB.ingestionJobName, 2)],
      [GH.ingestionJobName]: [ghRow(40)],
    });
    const [laptopOk, ghStale] = await Promise.all([runIngestionWatchdog(SBP_MONITOR_JOB, NOW), runIngestionWatchdog(GH, NOW)]);
    expect(laptopOk.health.state).toBe("healthy");
    expect(laptopOk.alertSent).toBe(false);
    expect(ghStale.health.state).toBe("stale");
    expect(ghStale.alertSent).toBe(true);

    resetAll();
    activateGithubRunner();
    mockHistories({
      [SBP_MONITOR_JOB.ingestionJobName]: [successAgo(SBP_MONITOR_JOB.ingestionJobName, 40)],
      [GH.ingestionJobName]: [ghRow(1)],
    });
    const [laptopStale, ghOk] = await Promise.all([runIngestionWatchdog(SBP_MONITOR_JOB, NOW), runIngestionWatchdog(GH, NOW)]);
    expect(laptopStale.health.state).toBe("stale");
    expect(laptopStale.alertSent).toBe(true);
    expect(ghOk.health.state).toBe("healthy");
    expect(sendEmailMock).toHaveBeenCalledTimes(1);
    expect(sendEmailMock.mock.calls[0][1]).toMatch(new RegExp(`^${SBP_MONITOR_JOB.watchdogJobName}-`));
  });

  it("laptop regression: the laptop SBP job is unchanged (same names, 24 h / 36 h, no new hooks, no GitHub read, no recovery field)", async () => {
    expect(SBP_MONITOR_JOB.ingestionJobName).toBe("sbp-local-ingestion");
    expect(SBP_MONITOR_JOB.watchdogJobName).toBe("sbp-ingestion-watchdog");
    expect(SBP_MONITOR_JOB.expectedIntervalHours).toBe(24);
    expect(SBP_MONITOR_JOB.staleAfterHours).toBe(36);
    expect(SBP_MONITOR_JOB.commandHint).toBe("npm run ingest:sbp");
    resetAll();
    activateGithubRunner();
    const old = successAgo(SBP_MONITOR_JOB.ingestionJobName, 50);
    mockHistories({
      [SBP_MONITOR_JOB.ingestionJobName]: [successAgo(SBP_MONITOR_JOB.ingestionJobName, 1)],
      [SBP_MONITOR_JOB.watchdogJobName]: [run(SBP_MONITOR_JOB.watchdogJobName, { finishedAt: iso(-2), status: "failure", detail: `job=sbp-local-ingestion | state=stale | last-success=${old.finishedAt} | age=2d 2h | alerted-for=${old.finishedAt}` })],
    });
    const r = await runIngestionWatchdog(SBP_MONITOR_JOB, NOW);
    expect(r.health.state).toBe("healthy");
    expect(fetchMock).not.toHaveBeenCalled();
    const [jobName, , status, detail] = lastLog();
    expect(jobName).toBe("sbp-ingestion-watchdog");
    expect(status).toBe("success");
    expect(detail).toBe(`job=sbp-local-ingestion | state=healthy | last-success=${iso(-1)} | age=1h | no-alert (healthy — no alert)`);
  });

  it("laptop regression: a laptop job never reports not-activated/activating, whatever SBP_GITHUB_RUNNER_ACTIVE_SINCE says", async () => {
    for (const value of [undefined, iso(-1)]) {
      resetAll();
      if (value) activateGithubRunner(value);
      mockHistories({});
      const r = await runIngestionWatchdog(SBP_MONITOR_JOB, NOW);
      expect(r.health.state).toBe("never-run");
      expect(r.alertSent).toBe(true);
    }
  });
});
