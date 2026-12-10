// Failure propagation of the scheduled GitHub workflows, tested end-to-end on their REAL step scripts.
//
// Each workflow's `run:` block is taken from the YAML, GitHub expressions are substituted with fixed test values, and the
// script runs exactly as GitHub runs it (bash --noprofile --norc -eo pipefail) against a local fake endpoint that answers
// with controlled responses: a healthy run, a deliberately failed pipeline step, error statuses, malformed bodies, an
// unreachable host. The step's exit code is what decides the job's (and the workflow's) conclusion on GitHub.
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import yaml from "js-yaml";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isolatedChildEnv } from "../../src/lib/testUtils/productionIsolation";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const WF = (f: string) => path.join(ROOT, ".github", "workflows", f);
const SECRET = "dead-wf-test-cron-secret-7f3a9c"; // synthetic dead value; must never appear in any output

function findBash(): string | null {
  if (process.platform !== "win32") return "bash";
  const c = [process.env.T_GIT_BASH, "C:/Program Files/Git/bin/bash.exe", "C:/Program Files/Git/usr/bin/bash.exe", "F:/Git/bin/bash.exe", "F:/Git/usr/bin/bash.exe"];
  return c.find((p) => p && fs.existsSync(p)) ?? null;
}
const BASH = findBash();

type Reply = { status: number; body: string };
let reply: Reply = { status: 200, body: "{}" };
let lastAuth: string | undefined;
let server: http.Server;
let base = "";

beforeAll(async () => {
  server = http.createServer((req, res) => {
    lastAuth = req.headers.authorization;
    res.writeHead(reply.status, { "content-type": "application/json" });
    res.end(reply.body);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

interface Job { "runs-on": string; defaults?: { run?: { shell?: string } }; steps: { name: string; uses?: string; run?: string; if?: string; "continue-on-error"?: unknown; with?: Record<string, unknown> }[]; "continue-on-error"?: unknown; if?: string }
const load = (f: string) => yaml.load(fs.readFileSync(WF(f), "utf8")) as { on: unknown; jobs: Record<string, Job> };

// Async spawn: the fake endpoint lives in this process, so the event loop must stay free while the step runs.
async function runStep(file: string, r: Reply | null, appUrl = base) {
  if (r) reply = r;
  lastAuth = undefined;
  const job = Object.values(load(file).jobs)[0];
  const script = job.steps.find((s) => s.run)!.run!
    .replace(/\$\{\{\s*github\.run_id\s*\}\}/g, "1234")
    .replace(/\$\{\{\s*github\.event_name\s*\}\}/g, "schedule")
    .replace(/\$\{\{\s*github\.workflow\s*\}\}/g, "test-workflow");
  expect(script).not.toMatch(/\$\{\{/); // every expression substituted
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "peic-wf-"));
  fs.mkdirSync(path.join(work, "scripts", "ci"), { recursive: true }); // what the sparse checkout provides
  fs.copyFileSync(path.join(ROOT, "scripts", "ci", "evaluate-cron-response.mjs"), path.join(work, "scripts", "ci", "evaluate-cron-response.mjs"));
  fs.writeFileSync(path.join(work, "step.sh"), script);
  const summary = path.join(work, "summary.md");
  const sep = process.platform === "win32" ? ";" : ":";
  const extra = process.platform === "win32" ? [path.dirname(BASH!), path.resolve(path.dirname(BASH!), "..", "mingw64", "bin"), path.resolve(path.dirname(BASH!), "..", "..", "mingw64", "bin")] : [];
  const res = await new Promise<{ status: number | null; stdout: string; stderr: string }>((resolve) => {
    // Allow-listed OS variables only, every credential dead (isolatedChildEnv asserts it); APP_URL is the loopback stand-in.
    const env = isolatedChildEnv(ROOT, process.env, { APP_URL: appUrl, CRON_SECRET: SECRET, TRIGGER_TYPE: "scheduled", GITHUB_STEP_SUMMARY: summary });
    const inheritedPath = Object.entries(env).find(([k]) => k.toUpperCase() === "PATH")?.[1] ?? "";
    for (const k of Object.keys(env)) if (k.toUpperCase() === "PATH") delete env[k];
    env.PATH = [path.dirname(process.execPath), ...extra, inheritedPath].join(sep);
    const p: ChildProcessWithoutNullStreams = spawn(BASH!, ["--noprofile", "--norc", "-eo", "pipefail", "step.sh"], { cwd: work, stdio: "pipe", env });
    let stdout = "", stderr = "";
    p.stdout.on("data", (d: Buffer) => (stdout += d));
    p.stderr.on("data", (d: Buffer) => (stderr += d));
    const t = setTimeout(() => p.kill(), 60_000);
    p.on("close", (status: number | null) => { clearTimeout(t); resolve({ status, stdout, stderr }); });
  });
  const out = `${res.stdout}${res.stderr}`;
  const sum = fs.existsSync(summary) ? fs.readFileSync(summary, "utf8") : "";
  fs.rmSync(work, { recursive: true, force: true });
  return { code: res.status, out, summary: sum };
}

const STEPS_OK = ["official-calendar-sync", "calendar-gap-detection", "cpi-pbs-sync", "trade-balance-sync", "fx-reserves-sync", "sbp-actual-value-sync", "lsm-yoy-sync", "notification-worker", "sbp-freshness-audit", "post-release-verification", "event-triggered-intelligence"]
  .map((jobName) => ({ jobName, status: "success" }));
const syncBody = (over: Record<string, unknown> = {}) => JSON.stringify({ ok: true, failedSteps: [], jobsSummary: STEPS_OK, totalSynced: 3, totalFailed: 0, summary: "ok", ...over });

const WORKFLOWS = ["sync-economic-calendar.yml", "global-markets-freshness.yml", "weekly-intelligence.yml"];

describe("workflow structure: nothing can mask a failure", () => {
  it.each(WORKFLOWS)("%s: explicit bash (pipefail), no continue-on-error, no conditional or later step after the verdict", (f) => {
    const wf = load(f);
    for (const job of Object.values(wf.jobs)) {
      expect(job.defaults?.run?.shell).toBe("bash");
      expect(job["continue-on-error"]).toBeUndefined();
      expect(job.if).toBeUndefined();
      for (const s of job.steps) {
        expect(s["continue-on-error"], s.name).toBeUndefined();
        expect(s.if, s.name).toBeUndefined();
      }
      const last = job.steps[job.steps.length - 1];
      expect(last.run).toMatch(/node scripts\/ci\/evaluate-cron-response\.mjs \S+ "\$\{http_code\}" body\.json\s*$/); // the verdict is the final command
      expect(job.steps[0].uses).toMatch(/^actions\/checkout@[0-9a-f]{40}$/); // pinned to a commit (the YAML comment names the version)
      expect(job.steps[0].with).toMatchObject({ "sparse-checkout": "scripts/ci", "persist-credentials": false });
    }
    expect(fs.readFileSync(WF(f), "utf8")).not.toMatch(/set -x|echo .*CRON_SECRET\}/);
  });

  it.each(WORKFLOWS)("%s: triggers are unchanged from the base commit (no new deploy or push trigger)", (f) => {
    const base = execFileSync("git", ["show", `a7ab5bd:.github/workflows/${f}`], { cwd: ROOT, encoding: "utf8" });
    expect(load(f).on).toEqual((yaml.load(base) as { on: unknown }).on);
  });
});

describe.skipIf(!BASH)("real step scripts against a controlled endpoint", () => {
  it("sync: a healthy pipeline -> exit 0; the secret is sent as a header and never printed", async () => {
    const r = await runStep("sync-economic-calendar.yml", { status: 200, body: syncBody() });
    expect(r.out).toContain("verdict: SUCCESS");
    expect(r.code).toBe(0);
    expect(lastAuth).toBe(`Bearer ${SECRET}`);
    expect(r.out + r.summary).not.toContain(SECRET);
  });

  it("sync: ONE deliberately failed required step -> exit 1 (job and workflow fail), named in an error annotation", async () => {
    const steps = STEPS_OK.map((s) => (s.jobName === "cpi-pbs-sync" ? { ...s, status: "failure" } : s));
    const r = await runStep("sync-economic-calendar.yml", { status: 200, body: syncBody({ ok: false, failedSteps: ["cpi-pbs-sync"], jobsSummary: steps }) });
    expect(r.code).toBe(1);
    expect(r.out).toContain("::error::pipeline step failed: cpi-pbs-sync");
    expect(r.summary).toContain("❌ pipeline step failed: cpi-pbs-sync");
    // all the LATER steps succeeded — they cannot turn the run green
    expect(steps.slice(steps.findIndex((s) => s.jobName === "cpi-pbs-sync") + 1).every((s) => s.status === "success")).toBe(true);
  });

  it("sync: series sync errors (e.g. a rejected source observation) -> exit 1", async () => {
    expect((await runStep("sync-economic-calendar.yml", { status: 200, body: syncBody({ totalFailed: 2 }) })).code).toBe(1);
  });

  it("sync: skipped optional steps are not failures -> exit 0", async () => {
    const steps = STEPS_OK.map((s) => (s.jobName === "event-triggered-intelligence" ? { ...s, status: "skipped" } : s));
    expect((await runStep("sync-economic-calendar.yml", { status: 200, body: syncBody({ jobsSummary: steps }) })).code).toBe(0);
  });

  it.each([
    ["HTTP 500", { status: 500, body: "{\"error\":\"x\"}" }],
    ["HTTP 401 (wrong secret)", { status: 401, body: "Unauthorized" }],
    ["HTTP 504 gateway timeout", { status: 504, body: "" }],
    ["malformed body", { status: 200, body: "<html>oops" }],
    ["body without any outcome", { status: 200, body: "{\"ranAt\":\"x\"}" }],
    ["empty step list", { status: 200, body: syncBody({ jobsSummary: [] }) }],
    ["unknown step status", { status: 200, body: syncBody({ jobsSummary: [{ jobName: "x", status: "weird" }] }) }],
  ])("sync: %s -> exit non-zero", async (_n, r) => {
    expect((await runStep("sync-economic-calendar.yml", r)).code).not.toBe(0);
  });

  it("sync: an older deployment without jobsSummary -> decided by totalFailed, with a warning", async () => {
    const ok = await runStep("sync-economic-calendar.yml", { status: 200, body: JSON.stringify({ totalSynced: 1, totalFailed: 0 }) });
    expect(ok.code).toBe(0);
    expect(ok.out).toContain("::warning::response has no jobsSummary");
    expect((await runStep("sync-economic-calendar.yml", { status: 200, body: JSON.stringify({ totalSynced: 1, totalFailed: 1 }) })).code).toBe(1);
  });

  it("sync: unreachable endpoint -> curl's exit code fails the step", async () => {
    const r = await runStep("sync-economic-calendar.yml", null, "http://127.0.0.1:9"); // discard port: connection refused
    expect(r.code).not.toBe(0);
    expect(r.out).toMatch(/::error::curl failed/);
  });

  it("sync: missing APP_URL -> exit 1 before any request", async () => {
    const r = await runStep("sync-economic-calendar.yml", null, "");
    expect(r.code).toBe(1);
    expect(r.out).toContain("APP_URL is empty");
  });

  const gm = (over: Record<string, number>) => JSON.stringify({ summary: { checked: 12, fresh: 12, closedWeekend: 0, closedHoliday: 0, selfHealed: 0, needsReview: 0, pipelineFailure: 0, serveError: 0, ...over }, entries: [] });
  it.each([
    ["all fresh", gm({}), 0],
    ["one on the static snapshot (pipeline failure)", gm({ fresh: 11, pipelineFailure: 1 }), 1],
    ["one serve error", gm({ fresh: 11, serveError: 1 }), 1],
    ["one needing review", gm({ fresh: 11, needsReview: 1 }), 1],
    ["nothing checked", gm({ checked: 0, fresh: 0 }), 1],
  ])("global markets: %s -> exit %d", async (_n, body, code) => {
    expect((await runStep("global-markets-freshness.yml", { status: 200, body })).code).toBe(code);
  });

  it.each([
    ["recomputed", JSON.stringify({ success: true }), 0],
    ["already computed this week", JSON.stringify({ success: true, skipped: true }), 0],
    ["success=false", JSON.stringify({ success: false, error: "x" }), 1],
  ])("weekly intelligence: %s -> exit %d", async (_n, body, code) => {
    expect((await runStep("weekly-intelligence.yml", { status: 200, body })).code).toBe(code);
  });
});
