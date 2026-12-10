#!/usr/bin/env node
// Decides whether a scheduled-job HTTP response is a SUCCESS or a FAILURE for GitHub Actions.
//
//   node scripts/ci/evaluate-cron-response.mjs <kind> <http_code> <body_file>
//     kind: sync-pipeline | global-markets | weekly-intelligence
//   exit 0 = success, exit 1 = failure (the calling step, and so the job and the workflow, fail).
//
// Why: the cron endpoints answer HTTP 200 whenever they ran, even when a pipeline step failed (a database timeout, a rejected
// source observation, a failed e-mail pass). The workflows used to check only the HTTP status, so GitHub reported a green run
// that concealed failed steps. This script reads the body and fails on any failed step. It prints job names, statuses and
// counts only — never the request, headers or secrets (the body itself carries none).
import fs from "node:fs";

const [kind, httpCode, bodyFile] = process.argv.slice(2);
const out = [];
const errors = [];
const warnings = [];
const fail = (m) => errors.push(m);

function finish() {
  for (const w of warnings) console.log(`::warning::${w}`);
  for (const e of errors) console.log(`::error::${e}`);
  for (const l of out) console.log(l);
  const verdict = errors.length ? `FAILURE (${errors.length} problem(s))` : "SUCCESS";
  console.log(`verdict: ${verdict}`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    const md = [`### ${kind}: ${verdict}`, "", ...errors.map((e) => `- ❌ ${e}`), ...warnings.map((w) => `- ⚠️ ${w}`), ...out.map((l) => `- ${l}`)];
    try {
      fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md.join("\n") + "\n");
    } catch {
      console.log("::warning::could not write the job summary");
    }
  }
  process.exit(errors.length ? 1 : 0);
}

if (!["sync-pipeline", "global-markets", "weekly-intelligence"].includes(kind ?? "")) {
  fail(`unknown kind "${kind}" (usage: evaluate-cron-response.mjs <kind> <http_code> <body_file>)`);
  finish();
}
if (httpCode !== "200") {
  fail(`endpoint returned HTTP ${httpCode || "(none)"} (expected 200)`);
  finish();
}
let body;
try {
  body = JSON.parse(fs.readFileSync(bodyFile, "utf8"));
} catch {
  fail("response body is not valid JSON");
  finish();
}
if (body === null || typeof body !== "object" || Array.isArray(body)) {
  fail("response body is not a JSON object");
  finish();
}

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

if (kind === "sync-pipeline") {
  const steps = Array.isArray(body.jobsSummary) ? body.jobsSummary : null;
  const totalFailed = num(body.totalFailed);
  if (!steps && totalFailed === null) {
    fail("response has neither jobsSummary nor totalFailed — cannot confirm the pipeline outcome");
  }
  if (steps) {
    const failed = steps.filter((s) => s && s.status === "failure").map((s) => String(s.jobName));
    const bad = steps.filter((s) => !s || !["success", "failure", "skipped"].includes(s.status));
    for (const f of failed) fail(`pipeline step failed: ${f}`);
    if (bad.length) fail(`${bad.length} pipeline step(s) with an unknown status`);
    if (steps.length === 0) fail("jobsSummary is empty — the pipeline ran no steps");
    out.push(`steps: ${steps.length} (${steps.filter((s) => s?.status === "success").length} success, ${failed.length} failure, ${steps.filter((s) => s?.status === "skipped").length} skipped)`);
  } else {
    warnings.push("response has no jobsSummary (older deployment) — falling back to totalFailed");
  }
  if (totalFailed !== null && totalFailed > 0) fail(`${totalFailed} series sync result(s) reported status "error"`);
  out.push(`series synced: ${num(body.totalSynced) ?? "?"}, failed: ${totalFailed ?? "?"}`);
} else if (kind === "global-markets") {
  const s = body.summary && typeof body.summary === "object" ? body.summary : null;
  if (!s || num(s.checked) === null) {
    fail("response has no summary.checked — cannot confirm the audit outcome");
  } else {
    if (s.checked === 0) fail("the audit checked 0 indicators");
    for (const [k, label] of [["pipelineFailure", "on the static last-resort snapshot (pipeline failure)"], ["serveError", "with a serve error"], ["needsReview", "needing review"]]) {
      const n = num(s[k]) ?? 0;
      if (n > 0) fail(`${n} indicator(s) ${label}`);
    }
    out.push(`checked ${s.checked}: fresh ${s.fresh ?? "?"}, self-healed ${s.selfHealed ?? "?"}, closed ${(num(s.closedWeekend) ?? 0) + (num(s.closedHoliday) ?? 0)}`);
  }
} else if (kind === "weekly-intelligence") {
  if (body.success !== true) fail("response reported success != true");
  else out.push(body.skipped === true ? "already computed this ISO week (primary run succeeded)" : "recomputed by this run");
}
finish();
