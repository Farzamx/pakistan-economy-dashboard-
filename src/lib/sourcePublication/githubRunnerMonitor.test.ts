// Phase 6 (G2): the pieces specific to monitoring the GitHub-hosted SBP runner. Pure; fetch is always injected.

import { describe, it, expect, vi } from "vitest";
import type { CronRunRecord } from "@/lib/cronLogging";
import {
  GITHUB_RUNNER_NAME,
  GITHUB_RUNNER_ACTIVATION_ENV,
  GITHUB_RUNNER_STALE_AFTER_HOURS,
  GITHUB_RUNNER_EXPECTED_INTERVAL_HOURS,
  isGithubRunnerRow,
  githubRunnerActivation,
  fetchGithubRunEvidence,
  classifyGithubRunner,
} from "./githubRunnerMonitor";

const NOW = new Date("2026-12-20T12:00:00.000Z");
const HOUR = 3_600_000;
const iso = (hoursAgo: number) => new Date(NOW.getTime() - hoursAgo * HOUR).toISOString();
const row = (hoursAgo: number, status: CronRunRecord["status"], detail: string | null = `targeted | runner=${GITHUB_RUNNER_NAME}`): CronRunRecord => ({
  jobName: "sbp-publication-check",
  startedAt: iso(hoursAgo),
  finishedAt: iso(hoursAgo),
  durationMs: 1,
  status,
  detail,
});

describe("constants", () => {
  it("four ticks a day (6 h) and a 30 h threshold, i.e. five consecutive ticks lost before an alert", () => {
    expect(GITHUB_RUNNER_EXPECTED_INTERVAL_HOURS).toBe(6);
    expect(GITHUB_RUNNER_STALE_AFTER_HOURS).toBe(30);
    expect(GITHUB_RUNNER_NAME).toBe("github-hosted-production");
    expect(GITHUB_RUNNER_ACTIVATION_ENV).toBe("SBP_GITHUB_RUNNER_ACTIVE_SINCE");
  });
});

describe("isGithubRunnerRow — exact field match", () => {
  it("matches the exact runner field anywhere in the detail", () => {
    expect(isGithubRunnerRow(row(1, "success"))).toBe(true);
    expect(isGithubRunnerRow(row(1, "success", "runner=github-hosted-production"))).toBe(true);
    expect(isGithubRunnerRow(row(1, "failure", "x |  runner=github-hosted-production  | y"))).toBe(true);
  });
  it("rejects other runners, prefixes/suffixes and absent detail", () => {
    for (const d of [null, "", "runner=github-hosted-staging-test", "runner=github-hosted-production-x", "xrunner=github-hosted-production", "note: runner=github-hosted-production was not used", "runner=FARZAM-PC"]) {
      expect(isGithubRunnerRow(row(1, "success", d)), String(d)).toBe(false);
    }
  });
});

describe("githubRunnerActivation", () => {
  const act = (v: string | undefined) => githubRunnerActivation({ [GITHUB_RUNNER_ACTIVATION_ENV]: v }, NOW);
  it("unset, empty or blank → not activated", () => {
    expect(act(undefined)).toBeNull();
    expect(act("")).toBeNull();
    expect(act("  ")).toBeNull();
  });
  it("a past ISO instant → activated since that instant (normalized)", () => {
    expect(act("2026-12-15T05:37:00Z")).toEqual({ activeSince: "2026-12-15T05:37:00.000Z" });
    expect(act("2026-12-15T10:37+05:00")).toEqual({ activeSince: "2026-12-15T05:37:00.000Z" });
  });
  it("a future instant → not yet activated", () => {
    expect(act("2026-12-21T00:00:00Z")).toBeNull();
  });
  it("anything unparseable or without a zone → activated with NO grace (fails toward alerting)", () => {
    for (const v of ["true", "yes", "2026-12-15", "2026-12-15T05:37:00", "15/12/2026", "2026-13-45T99:99:00Z"]) {
      expect(act(v), v).toEqual({ activeSince: null });
    }
  });
  it("reads only its own variable", () => {
    expect(githubRunnerActivation({ OTHER: "2026-12-15T05:37:00Z" }, NOW)).toBeNull();
  });
});

describe("fetchGithubRunEvidence — unauthenticated, bounded, never throws", () => {
  it("requests the Production workflow's runs on main with no credential", async () => {
    const f = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ workflow_runs: [] }) }));
    await fetchGithubRunEvidence(f as unknown as typeof fetch);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.github.com/repos/Farzamx/pakistan-economy-dashboard-/actions/workflows/sbp-production-check.yml/runs?branch=main&per_page=20");
    expect(Object.keys(init.headers as Record<string, string>).map((k) => k.toLowerCase())).not.toContain("authorization");
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("keeps only time, trigger, status and conclusion, and drops runs without a valid time", async () => {
    const f = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        workflow_runs: [
          { created_at: iso(2), event: "schedule", status: "completed", conclusion: "success", head_commit: { message: "x" }, actor: { login: "y" } },
          { created_at: "not a date", event: "schedule", status: "completed", conclusion: "failure" },
          { event: "workflow_dispatch", status: "queued", conclusion: null },
        ],
      }),
    }));
    expect(await fetchGithubRunEvidence(f as unknown as typeof fetch)).toEqual({ available: true, runs: [{ createdAt: iso(2), event: "schedule", status: "completed", conclusion: "success" }] });
  });

  it("an HTTP error, a malformed body or a network failure → unavailable with a short reason", async () => {
    expect(await fetchGithubRunEvidence((async () => ({ ok: false, status: 403, json: async () => ({}) })) as unknown as typeof fetch)).toEqual({ available: false, reason: "GitHub answered HTTP 403" });
    expect(await fetchGithubRunEvidence((async () => ({ ok: true, status: 200, json: async () => ({}) })) as unknown as typeof fetch)).toEqual({ available: false, reason: "GitHub's answer had no run list" });
    expect(await fetchGithubRunEvidence((async () => { throw new Error("ECONNRESET"); }) as unknown as typeof fetch)).toEqual({ available: false, reason: "GitHub could not be reached" });
    const timeout = Object.assign(new Error("t"), { name: "TimeoutError" });
    expect(await fetchGithubRunEvidence((async () => { throw timeout; }) as unknown as typeof fetch)).toEqual({ available: false, reason: "GitHub did not answer within 5 s" });
  });
});

describe("classifyGithubRunner — the six owner-facing conditions", () => {
  it("operating: a success inside 30 h, even after later failures", () => {
    expect(classifyGithubRunner([row(1, "failure"), row(29, "success")], NOW).condition).toBe("operating");
  });
  it("a success older than 30 h is not operating", () => {
    expect(classifyGithubRunner([row(31, "success")], NOW).condition).toBe("no-runs-recorded");
  });
  it("auth-type failure at SBP, edge refusal, other execution failure", () => {
    expect(classifyGithubRunner([row(2, "failure", "credentials-rejected")], NOW).condition).toBe("sbp-key-rejected");
    expect(classifyGithubRunner([row(2, "failure", "HTTP 429 | stopped")], NOW).condition).toBe("sbp-edge-refusing");
    expect(classifyGithubRunner([row(2, "failure", "something else")], NOW).condition).toBe("execution-failing");
  });
  it("the NEWEST recent failure decides", () => {
    expect(classifyGithubRunner([row(20, "failure", "HTTP 403"), row(2, "failure", "credentials-rejected")], NOW).condition).toBe("sbp-key-rejected");
  });
  it("no rows: schedule stopped / failing before logging / runs not logging / unknown", () => {
    expect(classifyGithubRunner([], NOW, { available: true, runs: [] }).condition).toBe("schedule-stopped");
    expect(classifyGithubRunner([], NOW, { available: true, runs: [{ createdAt: iso(5), event: "schedule", status: "completed", conclusion: "failure" }] }).condition).toBe("failing-before-logging");
    expect(classifyGithubRunner([], NOW, { available: true, runs: [{ createdAt: iso(5), event: "schedule", status: "completed", conclusion: "skipped" }] }).condition).toBe("runs-not-logging");
    expect(classifyGithubRunner([], NOW, { available: false, reason: "x" }).condition).toBe("no-runs-recorded");
    expect(classifyGithubRunner([], NOW, null).condition).toBe("no-runs-recorded");
    expect(classifyGithubRunner([], NOW).condition).toBe("no-runs-recorded");
  });
  it("lines never contain a URL or a secret-shaped word", () => {
    const all = [
      classifyGithubRunner([row(2, "failure", "credentials-rejected")], NOW),
      classifyGithubRunner([row(2, "failure", "HTTP 403")], NOW),
      classifyGithubRunner([row(2, "failure", "x")], NOW),
      classifyGithubRunner([], NOW, { available: true, runs: [] }),
      classifyGithubRunner([], NOW, { available: true, runs: [{ createdAt: iso(5), event: "schedule", status: "completed", conclusion: "failure" }] }),
      classifyGithubRunner([], NOW, { available: true, runs: [{ createdAt: iso(5), event: "schedule", status: "completed", conclusion: "cancelled" }] }),
      classifyGithubRunner([], NOW, { available: false, reason: "x" }),
      classifyGithubRunner([], NOW),
    ];
    for (const c of all) {
      const text = c.lines.join(" ");
      expect(text).not.toMatch(/https?:\/\//);
      expect(text, c.condition).not.toMatch(/sk-|api[_-]?key|secret|password|bearer|authorization/i);
    }
  });
});
