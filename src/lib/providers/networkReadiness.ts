// Phase 5 (operational reliability): local ingestion scripts wait for the network before they start.
//
// WHY. The laptop's Task Scheduler jobs use StartWhenAvailable/WakeToRun. On battery, Windows leaves Modern Standby for a
// few seconds and then hibernates; a missed task launches in that window, is frozen, and resumes hours later before Wi-Fi
// is back. The first request then fails (curl exit 35, "fetch failed") and, because cron_run_log needs the same network,
// the failure is not even recorded (9 Dec 2026 freshness audit, RC5: 7 Dec 0x1 exits, 9 Dec 0x8007042B).
//
// WHAT. waitForNetwork() probes the Supabase URL (any HTTP answer — even 401/404 — proves DNS, TCP and TLS work) with
// bounded backoff (about 8 minutes in all, well inside the 1-hour task limit). If the network never comes up the run is
// recorded in a local file (appendLocalRunRecord) — the only record possible when the database is unreachable — and the
// script exits non-zero, so Task Scheduler's own restart policy and the watchdog still see a failure. Nothing here writes
// to the database.

import { appendFileSync, mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";

/** Waits before each probe: immediate, then 15 s, 30 s, 1 min, 2 min, 4 min (7 min 45 s in all). */
export const NETWORK_WAIT_SCHEDULE_MS = [0, 15_000, 30_000, 60_000, 120_000, 240_000];
const PROBE_TIMEOUT_MS = 10_000;

export interface NetworkWaitResult {
  ready: boolean;
  attempts: number;
  waitedMs: number;
  lastError: string | null;
}

export interface NetworkWaitDeps {
  probe?: (url: string) => Promise<void>;
  sleep?: (ms: number) => Promise<void>;
  schedule?: number[];
  log?: (line: string) => void;
}

async function defaultProbe(url: string): Promise<void> {
  // Any HTTP status means the network path works; only a thrown error (DNS, refused, TLS, timeout) means it does not.
  // Same host and the same public anon key header as every other request the script makes — nothing new leaves the machine.
  const apikey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  await fetch(`${url.replace(/\/+$/, "")}/rest/v1/`, { method: "HEAD", headers: apikey ? { apikey } : {}, signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
}

export async function waitForNetwork(url: string, deps: NetworkWaitDeps = {}): Promise<NetworkWaitResult> {
  const probe = deps.probe ?? defaultProbe;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const schedule = deps.schedule ?? NETWORK_WAIT_SCHEDULE_MS;
  const log = deps.log ?? ((line: string) => console.log(line));
  let waitedMs = 0;
  let lastError: string | null = null;
  for (let i = 0; i < schedule.length; i++) {
    if (schedule[i] > 0) {
      log(`[network] not reachable yet (${lastError}); retrying in ${Math.round(schedule[i] / 1000)}s`);
      await sleep(schedule[i]);
      waitedMs += schedule[i];
    }
    try {
      await probe(url);
      if (i > 0) log(`[network] reachable after ${Math.round(waitedMs / 1000)}s`);
      return { ready: true, attempts: i + 1, waitedMs, lastError: null };
    } catch (err) {
      lastError = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    }
  }
  return { ready: false, attempts: schedule.length, waitedMs, lastError };
}

/** Where local run records go: %LOCALAPPDATA%\PEIC\ingestion-runs.log on Windows, ~/.peic/ingestion-runs.log elsewhere. */
export function localRunLogPath(env: NodeJS.ProcessEnv = process.env): string {
  const base = env.LOCALAPPDATA ? path.join(env.LOCALAPPDATA, "PEIC") : path.join(os.homedir(), ".peic");
  return path.join(base, "ingestion-runs.log");
}

/** Appends one JSON line. Never throws: a local logging failure must not change the run's own outcome. */
export function appendLocalRunRecord(record: Record<string, unknown>, file: string = localRunLogPath()): void {
  try {
    mkdirSync(path.dirname(file), { recursive: true });
    appendFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), ...record })}\n`, "utf8");
  } catch (err) {
    console.error(`[network] could not write the local run record: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/**
 * For local ingestion scripts: waits for the network, and if it never arrives records the failure locally and exits 1.
 * Call at the very start of main(), after the environment is loaded.
 */
export async function ensureNetworkOrExit(jobName: string, deps: NetworkWaitDeps & { exit?: (code: number) => never; url?: string } = {}): Promise<void> {
  const url = deps.url ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url) return; // the script's own configuration check reports this
  const result = await waitForNetwork(url, deps);
  if (result.ready) return;
  const message = `network not reachable after ${result.attempts} attempts over ${Math.round(result.waitedMs / 1000)}s (${result.lastError}) — run abandoned before any fetch or write`;
  console.error(`[${jobName}] ${message}`);
  appendLocalRunRecord({ job: jobName, status: "failure", reason: "network-unavailable", detail: message });
  (deps.exit ?? ((code: number): never => process.exit(code)))(1);
}
