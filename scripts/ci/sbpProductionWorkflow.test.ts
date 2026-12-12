// Phase 6 (G1): the Production SBP workflow's safety properties, pinned from the YAML itself, plus a real run of the guard
// script with dead credentials. No GitHub, no SBP, no database: the guard is exercised only on its refusal path.

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import yaml from "js-yaml";
import { describe, expect, it } from "vitest";
import { isolatedChildEnv } from "../../src/lib/testUtils/productionIsolation";
import { SUPABASE_PROJECT_REFS } from "../../src/lib/sourcePublication/runnerTarget";
import { GITHUB_RUNNER_NAME, GITHUB_RUNNER_REPOSITORY, GITHUB_RUNNER_WORKFLOW_FILE } from "../../src/lib/sourcePublication/githubRunnerMonitor";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const WF_DIR = path.join(ROOT, ".github", "workflows");
const PROD_FILE = path.join(WF_DIR, "sbp-production-check.yml");
const STAGING_FILE = path.join(WF_DIR, "sbp-runner-staging-test.yml");

type Step = { name?: string; uses?: string; run?: string; shell?: string; env?: Record<string, string>; with?: Record<string, unknown> };
type Job = { if?: string; "runs-on"?: string; "timeout-minutes"?: number; environment?: string; env?: Record<string, string>; steps: Step[] };
type Workflow = { name: string; on: Record<string, unknown>; permissions: unknown; concurrency: { group: string; "cancel-in-progress": boolean }; jobs: Record<string, Job> };

const raw = fs.readFileSync(PROD_FILE, "utf8");
const wf = yaml.load(raw) as Workflow;
/** The workflow without its comment lines: the header comments name the triggers it deliberately does NOT use. */
const code = raw.split(/\r?\n/).filter((l) => !/^\s*#/.test(l)).join("\n");
const jobs = Object.values(wf.jobs);
const job = jobs[0];
const stepIndex = (re: RegExp) => job.steps.findIndex((s) => re.test(s.run ?? ""));

describe("SBP Production workflow — triggers and branch restriction", () => {
  it("is the file the watchdog reads GitHub's run history for", () => {
    expect(path.basename(PROD_FILE)).toBe(GITHUB_RUNNER_WORKFLOW_FILE);
  });

  it("triggers only on schedule and workflow_dispatch (never pull_request, pull_request_target, push or workflow_run)", () => {
    expect(Object.keys(wf.on).sort()).toEqual(["schedule", "workflow_dispatch"]);
    expect(code).not.toMatch(/pull_request|workflow_run|^\s*push:/m);
  });

  it("schedule: exactly 05:37, 09:37, 13:37 and 17:37 UTC", () => {
    expect(wf.on.schedule).toEqual([{ cron: "37 5 * * *" }, { cron: "37 9 * * *" }, { cron: "37 13 * * *" }, { cron: "37 17 * * *" }]);
  });

  it("manual execution: workflow_dispatch with one optional string input, `only`, defaulting to empty", () => {
    expect(wf.on.workflow_dispatch).toEqual({ inputs: { only: expect.objectContaining({ required: false, default: "", type: "string" }) } });
  });

  it("the job runs only in this repository, only from main, and a schedule only when the owner's switch is on", () => {
    expect(jobs).toHaveLength(1);
    const cond = (job.if ?? "").replace(/\s+/g, " ").trim();
    expect(cond).toBe(
      `github.repository == '${GITHUB_RUNNER_REPOSITORY}' && github.ref == 'refs/heads/main' && (github.event_name == 'workflow_dispatch' || (github.event_name == 'schedule' && vars.SBP_PRODUCTION_SCHEDULE_ENABLED == 'true'))`,
    );
  });

  it("uses the sbp-production environment (its own branch rule = main only, set by the owner) — never the Staging one", () => {
    expect(job.environment).toBe("sbp-production");
  });
});

describe("SBP Production workflow — runner, concurrency, permissions", () => {
  it("windows-latest, 30-minute job timeout", () => {
    expect(job["runs-on"]).toBe("windows-latest");
    expect(job["timeout-minutes"]).toBe(30);
  });

  it("shares the single-instance concurrency group with the Staging test workflow and never cancels a run in progress", () => {
    expect(wf.concurrency).toEqual({ group: "sbp-easydata-runner", "cancel-in-progress": false });
    expect((yaml.load(fs.readFileSync(STAGING_FILE, "utf8")) as Workflow).concurrency).toEqual(wf.concurrency);
  });

  it("read-only repository token, checkout without persisted credentials, actions pinned to full commit SHAs", () => {
    expect(wf.permissions).toEqual({ contents: "read" });
    const uses = job.steps.filter((s) => s.uses);
    expect(uses.length).toBeGreaterThan(0);
    for (const s of uses) expect(s.uses, s.name).toMatch(/^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/);
    expect(job.steps.find((s) => s.uses?.startsWith("actions/checkout@"))?.with).toMatchObject({ "persist-credentials": false });
  });

  it("npm ci runs with lifecycle scripts disabled", () => {
    expect(job.steps.some((s) => /npm ci --ignore-scripts/.test(s.run ?? ""))).toBe(true);
    expect(code).not.toMatch(/npm (install|i)\b/);
  });
});

describe("SBP Production workflow — Production guard and secrets", () => {
  it("declares the runner name the watchdog counts, and the Production ref the script re-checks", () => {
    expect(job.env).toEqual({ PEIC_RUNNER_NAME: GITHUB_RUNNER_NAME, PEIC_EXPECTED_SUPABASE_REF: SUPABASE_PROJECT_REFS.production });
  });

  it("the guard step runs verifyRunnerTarget --target=production BEFORE the ingestion step, and nothing before it touches SBP or the database", () => {
    const guard = stepIndex(/scripts\/verifyRunnerTarget\.ts --target=production/);
    const ingest = stepIndex(/scripts\/ingestSbp\.ts/);
    expect(guard).toBeGreaterThan(-1);
    expect(ingest).toBeGreaterThan(guard);
    expect(job.steps[guard].run).toMatch(/exit \$LASTEXITCODE/);
    for (const s of job.steps.slice(0, guard)) expect(s.run ?? "", s.name).not.toMatch(/ingestSbp|curl|Invoke-WebRequest|supabase/i);
  });

  it("only the guard and the ingestion step receive secrets, and only the four runner values — never a service-role key", () => {
    const expected = {
      NEXT_PUBLIC_SUPABASE_URL: "${{ secrets.NEXT_PUBLIC_SUPABASE_URL }}",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "${{ secrets.NEXT_PUBLIC_SUPABASE_ANON_KEY }}",
      NOTIFICATION_WORKER_SECRET: "${{ secrets.NOTIFICATION_WORKER_SECRET }}",
      SBP_EASYDATA_API_KEY: "${{ secrets.SBP_EASYDATA_API_KEY }}",
    };
    const withSecrets = job.steps.filter((s) => JSON.stringify(s).includes("secrets."));
    expect(withSecrets.map((s) => job.steps.indexOf(s))).toEqual([stepIndex(/verifyRunnerTarget/), stepIndex(/ingestSbp/)]);
    for (const s of withSecrets) expect(s.env).toEqual(expected);
    expect(code).not.toMatch(/SERVICE_ROLE|SERVICE_KEY|GITHUB_TOKEN|secrets\.GITHUB/);
    expect(code).not.toMatch(/set -x|Set-PSDebug|echo .*secrets\.|Write-(Host|Output) .*secrets\./i);
  });

  it("the manual `only` input reaches the shell through an environment variable and is validated, never interpolated into a script", () => {
    for (const s of job.steps) expect(s.run ?? "", s.name).not.toContain("${{");
    const validate = job.steps.find((s) => s.env?.REQUESTED_ONLY !== undefined);
    expect(validate?.env?.REQUESTED_ONLY).toBe("${{ inputs.only }}");
    expect(validate?.run).toContain("'^[A-Za-z0-9]+(,[A-Za-z0-9]+){0,5}$'");
    expect(stepIndex(/REQUESTED_ONLY/)).toBeLessThan(stepIndex(/ingestSbp/));
  });

  it("runs the targeted mode only (6-series cap, 2.5 s spacing and 403/429 stop come with it; no full sweep from GitHub)", () => {
    const run = job.steps[stepIndex(/ingestSbp/)].run!;
    for (const call of run.match(/scripts\/ingestSbp\.ts[^}\n]*/g) ?? []) expect(call).toContain("--targeted");
    expect(run.match(/scripts\/ingestSbp\.ts/g)).toHaveLength(2); // with and without --only
  });

  it("sends no e-mail: no mail provider or notification route is referenced", () => {
    expect(code).not.toMatch(/resend|sendEmail|smtp|\/api\/(cron|notifications)/i);
  });
});

describe("Staging test workflow — guard unchanged (Phase 6 G1 must not weaken it)", () => {
  const stg = yaml.load(fs.readFileSync(STAGING_FILE, "utf8")) as Workflow;
  const sjob = Object.values(stg.jobs)[0];

  it("still runs only on a push of the request file to the Phase 6 branch, in the sbp-runner environment", () => {
    expect(stg.on).toEqual({ push: { branches: ["feat/phase6-sbp-autonomous-ingestion"], paths: [".github/sbp-runner-staging-test/request.txt"] } });
    expect(sjob.if).toBe("github.ref == 'refs/heads/feat/phase6-sbp-autonomous-ingestion'");
    expect(sjob.environment).toBe("sbp-runner");
  });

  it("still pins the Staging URL and ref, and still refuses before either run", () => {
    expect(sjob.env).toMatchObject({ STAGING_URL: `https://${SUPABASE_PROJECT_REFS.staging}.supabase.co`, STAGING_REF: SUPABASE_PROJECT_REFS.staging });
    const guard = sjob.steps.findIndex((s) => /Refuse anything that is not Staging/.test(s.name ?? ""));
    const firstRun = sjob.steps.findIndex((s) => /ingestSbp/.test(s.run ?? ""));
    expect(guard).toBeGreaterThan(-1);
    expect(firstRun).toBeGreaterThan(guard);
    expect(sjob.steps[guard].run).toMatch(/\$claims\.ref -ne \$env:STAGING_REF -or \$claims\.role -ne 'anon'/);
  });
});

describe("guard script — real process, dead credentials", () => {
  const TSX_CLI = path.join(ROOT, "node_modules", "tsx", "dist", "cli.mjs");
  const runGuard = (args: string[], extra: Record<string, string> = {}) =>
    spawnSync(process.execPath, [TSX_CLI, path.join(ROOT, "scripts", "verifyRunnerTarget.ts"), ...args], {
      cwd: ROOT,
      encoding: "utf8",
      timeout: 120_000,
      env: isolatedChildEnv(ROOT, process.env, extra),
    });

  it("refuses a non-Production environment with exit code 1, prints the reason and never a value", () => {
    const env = isolatedChildEnv(ROOT);
    const r = runGuard(["--target=production"]);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/REFUSED: .+\. No SBP request or database call was made\./);
    for (const name of ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "NOTIFICATION_WORKER_SECRET", "SBP_EASYDATA_API_KEY"]) {
      const v = env[name];
      if (v && v.length > 8) expect(r.stdout + r.stderr, name).not.toContain(v);
    }
  }, 120_000);

  it("refuses a missing or unknown --target (including inherited property names)", () => {
    for (const args of [[], ["--target=preview"], ["--target=constructor"], ["--target=__proto__"]]) {
      const r = runGuard(args);
      expect(r.status, args.join(" ")).toBe(1);
      expect(r.stderr).toMatch(/--target must be one of: production, staging/);
    }
  }, 240_000);
});
