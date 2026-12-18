import { describe, it, expect, vi, beforeEach } from "vitest";
import type { CronRunRecord } from "@/lib/cronLogging";

const getCronRunHistoryMock = vi.fn();
const logCronRunMock = vi.fn();
const sendEmailMock = vi.fn();
vi.mock("@/lib/cronLogging", () => ({ getCronRunHistory: getCronRunHistoryMock, logCronRun: logCronRunMock }));
vi.mock("@/lib/email/resend", () => ({ sendEmail: sendEmailMock }));
vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network disabled in tests")));

const { describeIncompleteRuns, failedSeriesOf, isCompleteSbpRun, partialFailureField } = await import("@/lib/sourcePublication/sbpRunCompleteness");
const { runIngestionWatchdog, SBP_COMPLETE_SWEEP_MONITOR_JOB, SBP_COMPLETE_GITHUB_MONITOR_JOB, SBP_MONITOR_JOB } = await import("@/lib/ingestionWatchdog");

const NOW = new Date("2026-12-20T09:15:00Z");
const row = (jobName: string, finishedAt: string, detail: string, status: CronRunRecord["status"] = "success"): CronRunRecord => ({ jobName, startedAt: finishedAt, finishedAt, durationMs: 1000, status, detail });

// Real detail strings as Production logged them (laptop c233325 sweep; GitHub run #23, 18 Dec 2026).
const CLEAN_SWEEP = "Fetched 22 indicators | 22 unchanged | 0 updated | 0 failed | 1 SBP request(s) | Finished in 7.1s | runner=unnamed";
const PARTIAL_SWEEP_OLD = "Fetched 22 indicators | 18 unchanged | 2 updated | 2 failed | Updated: reer, lsm | Failed: exports (fetch failed); imports (SBP returned 500) | Finished in 9.0s | runner=unnamed";
const PARTIAL_SWEEP_NEW = `${PARTIAL_SWEEP_OLD} | partial-failure=2/22:exports,imports`;
const CLEAN_GITHUB = "Checked 6 of 22 series | 6 confirmed | 1 newly published | 0 source unavailable | 0 metadata unusable | 0 recovery ingestion(s) | Newly published: currentAccount=2026-11-30 | 6 SBP request(s) | Finished in 15.9s | runner=github-hosted-production";
const PARTIAL_GITHUB = "Checked 6 of 22 series | 2 confirmed | 0 newly published | 4 source unavailable | 0 metadata unusable | 0 recovery ingestion(s) | Unavailable: lsm (SBP returned 403); reer (not requested); exports (not requested); imports (not requested) | partial-failure=4/6:lsm,reer,exports,imports | 2 SBP request(s) | runner=github-hosted-production";

describe("partialFailureField", () => {
  it("names the failed series only when some, not all, failed", () => {
    expect(partialFailureField([], 22)).toBeNull();
    expect(partialFailureField(["a", "b"], 2)).toBeNull(); // all failed: the status already says failure
    expect(partialFailureField(["exports", "imports"], 22)).toBe("partial-failure=2/22:exports,imports");
  });
});

describe("isCompleteSbpRun", () => {
  it("a success with every counter at zero is complete; failure and skipped never are", () => {
    expect(isCompleteSbpRun(row("sbp-local-ingestion", "2026-12-18T03:00:00Z", CLEAN_SWEEP))).toBe(true);
    expect(isCompleteSbpRun(row("sbp-publication-check", "2026-12-18T16:31:37Z", CLEAN_GITHUB))).toBe(true);
    expect(isCompleteSbpRun(row("sbp-local-ingestion", "2026-12-18T03:00:00Z", CLEAN_SWEEP, "failure"))).toBe(false);
    expect(isCompleteSbpRun(row("sbp-local-ingestion", "2026-12-18T03:00:00Z", "another run held the host lock", "skipped"))).toBe(false);
  });

  it("detects partial failure from the new field AND from older rows that only carry the counters (laptop c233325)", () => {
    expect(isCompleteSbpRun(row("sbp-local-ingestion", "2026-12-18T03:00:00Z", PARTIAL_SWEEP_NEW))).toBe(false);
    expect(isCompleteSbpRun(row("sbp-local-ingestion", "2026-12-18T03:00:00Z", PARTIAL_SWEEP_OLD))).toBe(false);
    expect(isCompleteSbpRun(row("sbp-publication-check", "2026-12-18T16:31:37Z", PARTIAL_GITHUB))).toBe(false);
    expect(isCompleteSbpRun(row("sbp-publication-check", "2026-12-18T16:31:37Z", "Checked 1 of 22 series | 1 confirmed | 0 source unavailable | 1 metadata unusable | runner=github-hosted-production"))).toBe(false);
    expect(isCompleteSbpRun(row("sbp-publication-check", "2026-12-18T16:31:37Z", "Checked 2 of 22 series | 2 confirmed | 0 source unavailable | 0 metadata unusable | 1 recovery ingestion(s) | Recovery: remittances failed (x) | runner=github-hosted-production"))).toBe(false);
  });

  it("does not mistake '0 failed' or a series label containing digits for a failure", () => {
    expect(isCompleteSbpRun(row("sbp-local-ingestion", "2026-12-18T03:00:00Z", "Fetched 22 indicators | 20 unchanged | 2 updated | 0 failed | Updated: tbillYield3m, pibYield3y"))).toBe(true);
  });
});

describe("failedSeriesOf", () => {
  it("reads the labels from the new field, or from the Failed/Unavailable/Recovery fields of older rows", () => {
    expect(failedSeriesOf(row("x", "2026-12-18T03:00:00Z", PARTIAL_SWEEP_NEW))).toEqual(["exports", "imports"]);
    expect(failedSeriesOf(row("x", "2026-12-18T03:00:00Z", PARTIAL_SWEEP_OLD))).toEqual(["exports", "imports"]);
    expect(failedSeriesOf(row("x", "2026-12-18T03:00:00Z", "Recovery: remittances failed (x); lsm updated"))).toEqual(["remittances"]);
  });
});

describe("completeness watchdogs (generic dead-man's switch on the last COMPLETE run)", () => {
  beforeEach(() => {
    getCronRunHistoryMock.mockReset();
    logCronRunMock.mockReset().mockResolvedValue(undefined);
    sendEmailMock.mockReset().mockResolvedValue({ success: true, id: "msg_1" });
    process.env.ADMIN_EMAIL = "ops@example.com";
    process.env.SBP_GITHUB_RUNNER_ACTIVE_SINCE = "2026-12-13T11:37:30Z";
  });

  it("the ordinary SBP job stays healthy through daily partial failures, the completeness job alerts and names the failing series", async () => {
    const sweeps = [
      row("sbp-local-ingestion", "2026-12-17T03:00:10Z", CLEAN_SWEEP),
      row("sbp-local-ingestion", "2026-12-18T03:00:10Z", PARTIAL_SWEEP_NEW),
      row("sbp-local-ingestion", "2026-12-19T03:00:10Z", PARTIAL_SWEEP_NEW),
      row("sbp-local-ingestion", "2026-12-20T03:00:10Z", PARTIAL_SWEEP_OLD),
    ];
    getCronRunHistoryMock.mockImplementation(async (job: string) => (job === "sbp-local-ingestion" ? sweeps : []));
    const plain = await runIngestionWatchdog(SBP_MONITOR_JOB, NOW);
    expect(plain.health.state).toBe("healthy");
    const complete = await runIngestionWatchdog(SBP_COMPLETE_SWEEP_MONITOR_JOB, NOW);
    expect(complete.health.state).toBe("stale"); // last complete sweep 17 Dec 03:00, 78 h > 48 h
    expect(complete.alertSent).toBe(true);
    expect(complete.diagnosis?.summary).toBe("partial-failures:exports,imports");
    const text = sendEmailMock.mock.calls[0][0].text as string;
    expect(text).toContain("exports, imports");
    expect(logCronRunMock.mock.calls.at(-1)![0]).toBe("sbp-ingestion-completeness-watchdog");
  });

  it("one incomplete sweep between complete ones does not alert (48 h tolerance)", async () => {
    getCronRunHistoryMock.mockImplementation(async (job: string) =>
      job === "sbp-local-ingestion" ? [row("sbp-local-ingestion", "2026-12-19T03:00:10Z", CLEAN_SWEEP), row("sbp-local-ingestion", "2026-12-20T03:00:10Z", PARTIAL_SWEEP_NEW)] : [],
    );
    const r = await runIngestionWatchdog(SBP_COMPLETE_SWEEP_MONITOR_JOB, NOW);
    expect(r.health.state).toBe("healthy");
    expect(sendEmailMock).not.toHaveBeenCalled();
  });

  it("the GitHub completeness job counts only complete runs of the GitHub runner, never the laptop's", async () => {
    const runs = [
      row("sbp-publication-check", "2026-12-18T16:31:37Z", CLEAN_GITHUB),
      row("sbp-publication-check", "2026-12-19T12:00:00Z", CLEAN_GITHUB.replace("runner=github-hosted-production", "runner=laptop")),
      row("sbp-publication-check", "2026-12-19T13:00:00Z", PARTIAL_GITHUB),
      row("sbp-publication-check", "2026-12-20T07:00:00Z", PARTIAL_GITHUB),
    ];
    getCronRunHistoryMock.mockImplementation(async (job: string) => (job === "sbp-publication-check" ? runs : []));
    const r = await runIngestionWatchdog(SBP_COMPLETE_GITHUB_MONITOR_JOB, NOW);
    expect(r.health.lastSuccessAt).toBe("2026-12-18T16:31:37Z");
    expect(r.health.state).toBe("stale"); // 40.7 h > 30 h
    expect(r.diagnosis?.summary).toBe("partial-failures:lsm,reer,exports,imports");
  });

  it("describeIncompleteRuns explains a host that is not running at all", () => {
    expect(describeIncompleteRuns([], { now: NOW, staleAfterHours: 48 }).summary).toBe("no-runs");
  });
});

describe("describeIncompleteRuns — wording relative to the LAST COMPLETE run (18 Dec 2026 wording fix)", () => {
  const opts = { now: NOW, staleAfterHours: 48 }; // NOW = 2026-12-20T09:15Z
  const sweep = (at: string, detail: string, status: CronRunRecord["status"] = "success") => row("sbp-local-ingestion", at, detail, status);

  it("never completed: runs exist, none complete — says so, without inventing a past success", () => {
    const d = describeIncompleteRuns([sweep("2026-12-19T03:00:10Z", "Fetched 22 indicators | 0 unchanged | 0 updated | 22 failed", "failure")], opts);
    expect(d.summary).toBe("never-complete");
    expect(d.lines[0]).toBe("No run in the recorded history completed with every series succeeding.");
    expect(d.lines[1]).toMatch(/1 run\(s\) failed outright or were skipped/);
  });

  it("stale-complete: a complete run exists but is older than 48 h and nothing has run since (the Staging case seen on 18 Dec)", () => {
    const d = describeIncompleteRuns([sweep("2026-12-12T12:45:42Z", CLEAN_SWEEP)], opts);
    expect(d.summary).toBe("stale-complete");
    expect(d.lines[0]).toBe("The last complete run (every series succeeded) finished 2026-12-12T12:45:42Z, 7d 20h ago. That is older than the 48h threshold.");
    expect(d.lines[1]).toMatch(/^No run has finished since then/);
    // The old text claimed no recent run had completed and implied there was no complete run at all.
    expect(d.lines.join(" ")).not.toMatch(/No recent run completed/);
  });

  it("stale-complete with later outright failures counts them, and still names the last complete run", () => {
    const d = describeIncompleteRuns([sweep("2026-12-17T03:00:10Z", CLEAN_SWEEP), sweep("2026-12-19T03:00:10Z", "x", "failure"), sweep("2026-12-20T03:00:10Z", "lock held", "skipped")], opts);
    expect(d.summary).toBe("stale-complete");
    expect(d.lines[0]).toContain("2026-12-17T03:00:10Z, 3d 6h ago");
    expect(d.lines[1]).toMatch(/^Since then, 2 run\(s\) failed outright or were skipped/);
  });

  it("recent-complete: within 48 h — says so, and mentions later partial runs without changing the summary", () => {
    const ok = describeIncompleteRuns([sweep("2026-12-19T03:00:10Z", CLEAN_SWEEP)], opts);
    expect(ok.summary).toBe("recent-complete");
    expect(ok.lines).toEqual(["The last complete run (every series succeeded) finished 2026-12-19T03:00:10Z, 30h ago. That is within the 48h threshold."]);
    const withPartial = describeIncompleteRuns([sweep("2026-12-19T03:00:10Z", CLEAN_SWEEP), sweep("2026-12-20T03:00:10Z", PARTIAL_SWEEP_NEW)], opts);
    expect(withPartial.summary).toBe("recent-complete");
    expect(withPartial.lines[1]).toBe("1 later run(s) completed with some series failing: exports, imports.");
  });

  it("partial runs OLDER than the last complete run are not reported as current failures", () => {
    const d = describeIncompleteRuns([sweep("2026-12-10T03:00:10Z", PARTIAL_SWEEP_NEW), sweep("2026-12-12T03:00:10Z", CLEAN_SWEEP)], opts);
    expect(d.summary).toBe("stale-complete");
    expect(d.lines.join(" ")).not.toMatch(/exports/);
  });

  it("the threshold and alert decision are unchanged: 48 h sweep, 30 h GitHub", () => {
    expect(SBP_COMPLETE_SWEEP_MONITOR_JOB.staleAfterHours).toBe(48);
    expect(SBP_COMPLETE_GITHUB_MONITOR_JOB.staleAfterHours).toBe(30);
  });
});
