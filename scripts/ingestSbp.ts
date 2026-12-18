// Local Ingestion Runner — Institutional Data Core, Wave 1 (SBP slice).
//
// Why this runs locally: easydata.sbp.org.pk is fronted by Cloudflare
// bot-management, which challenges every request from Vercel, GitHub
// Actions, AND Supabase Edge Functions — confirmed by direct testing (see
// cron_run_log job "network-diag-probe"). This machine has always reached
// SBP EasyData successfully, so it is today's ingestion execution
// environment. This is explicitly temporary: nothing in the logic below is
// Windows-specific (that lives entirely in how the OS schedules `npm run
// ingest:sbp` — see docs/local-ingestion-setup.md). Moving execution to a
// VPS/Linux/Docker/GitHub Actions/cron later means changing WHERE this
// command runs, never what it does.
//
// Flow per indicator:
//   1. Fetch the indicator's full history live from SBP EasyData (reusing
//      sbp.ts's existing fetch/parse logic unchanged via
//      fetchSbpSeriesForIngestion — no parallel parser to drift out of sync).
//   2. Read what's already canonical in Supabase for this indicator (one
//      round trip).
//   3. Diff in memory. Only genuinely new or revised periods get written —
//      an indicator with no real change costs exactly one read round trip
//      and nothing else. This is what makes daily (or twice-daily, or
//      re-run-by-accident) execution safe: unchanged data is never
//      re-inserted, so the ledger never bloats and nothing is ever
//      duplicated (idempotent by construction, reinforced server-side by
//      ingest_raw_observation/resolve_canonical_observation's own
//      unchanged-value short-circuit).
//   4. One indicator's failure (network blip, malformed response, etc.)
//      never aborts the run — it's caught, logged, retried a bounded number
//      of times, and the loop moves on to the next indicator.
//   5. A concise summary is printed and persisted to cron_run_log (the same
//      table/RPC every other scheduled job in this project already uses —
//      visible at /admin/system-health).
//
// Usage: npm run ingest:sbp

import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { getAllSbpIndicatorKeys, fetchSbpSeriesForIngestion, fetchFoodInflationUrbanForIngestion, fetchM2YoyGrowthForIngestion, SERIES_KEYS, type SbpSeries } from "@/lib/data/sbp";
import { getCanonicalFreshnessSummary, getCanonicalSbpHistory } from "@/lib/data/sbpCanonicalStore";
import {
  canonicalIndicatorKey,
  primaryProviderFor,
  FOOD_INFLATION_URBAN_INDICATOR_KEY,
  FOOD_INFLATION_URBAN_PROVIDER_ID,
  M2_YOY_GROWTH_INDICATOR_KEY,
  M2_YOY_GROWTH_PROVIDER_ID,
} from "@/lib/data/canonicalResolutionConfig";
import { logCronRun } from "@/lib/cronLogging";
import { ensureNetworkOrExit } from "@/lib/providers/networkReadiness";
import { enterScript, runIfEntryPoint } from "@/lib/providers/scriptEntry";
import { acquireRunLock, defaultLockPath } from "@/lib/providers/runLock";
import {
  SBP_SOURCE_NAME,
  SourceBlockedError,
  SourceRequestGate,
  TARGETED_REQUEST_SPACING_MS,
  MAX_TARGETED_CHECKS_PER_RUN,
  capTargets,
  isEdgeRefusal,
  recoveryTargets,
  runPublicationChecks,
  selectTargetedChecks,
  type RunnerSeries,
} from "@/lib/sourcePublication/sbpRunPlan";
import { partialFailureField } from "@/lib/sourcePublication/sbpRunCompleteness";
import { fetchSbpMetaRaw } from "@/lib/sourcePublication/sbpMetaFetch";
import { getPublicationRecords, recordSourceCheck } from "@/lib/sourcePublication/registryStore";
import { targetForRef, verifyRunnerTarget } from "@/lib/sourcePublication/runnerTarget";
import type { PublicationRecord } from "@/lib/sourcePublication/publicationStatus";

// The 20 homepage KPI indicators, plus any extra series that are real SBP
// EasyData data rendered on a public page but aren't part of the
// SbpIndicatorKey/CONFIGS union (see sbp.ts's FOOD_INFLATION_URBAN_SERIES_KEY
// comment for why). Production Readiness Audit (Phase 6A.3) finding: Urban
// Food Inflation was still calling SBP EasyData live from
// /pakistan-food-inflation's render path — this generic descriptor is what
// lets one ingestion loop cover both without special-casing the extra series.
export interface IngestibleSeries {
  label: string;
  indicatorKey: string;
  provider: string;
  /** SBP EasyData series key ("{dataset}.{series}") — the /meta and /data path segment. Phase 6. */
  seriesKey?: string;
  // Phase 4 (Observation Contract): declared per-entry rather than inferred
  // inside ingestSeries() below, so that function stays provider-agnostic —
  // a future non-SBP provider entry would supply its own values instead of
  // ingestSeries() guessing at what's "official" for it.
  qualityStatus: string;
  buildSourceReference: (live: SbpSeries) => Record<string, unknown> | null;
  fetch: (sinceDate?: string) => Promise<SbpSeries>;
}

// SBP EasyData's own data endpoint, WITHOUT the api_key query parameter —
// see src/lib/data/sbp.ts's SBP_API_BASE for the authenticated request URL,
// which is never constructed here. This constant exists only to build a
// safe, credential-free provenance reference; it must never gain a query
// string.
const SBP_PUBLIC_ENDPOINT_BASE = "https://easydata.sbp.org.pk/api/v1/series";

/** Structured, non-secret provenance for an SBP EasyData-sourced observation. */
function sbpSourceReference(live: SbpSeries): Record<string, unknown> {
  return { endpoint: `${SBP_PUBLIC_ENDPOINT_BASE}/${live.seriesKey}/data` };
}

// Every ingestible series today is genuinely SBP's own published statistic —
// SBP EasyData IS the State Bank's official statistical release system, so
// "official" is a true fact about the source, not a per-row guess. This is
// NOT the place to invent a finer-grained status (e.g. "preliminary" vs
// "final") that SBP EasyData's response never actually distinguishes.
const SBP_QUALITY_STATUS = "official";

// Production Readiness Audit (Phase 6A.3), section 15: the WRITE side was
// already incremental (diff against existing canonical rows, skip
// unchanged), but the FETCH side wasn't — every run pulled each
// indicator's entire 2016-present history from SBP regardless, which is
// most of why a fully "0 updated" run still took ~29s (21 full-history
// HTTP round trips). This buffer is subtracted from the latest already-
// ingested period to compute a start_date for SBP's own start_date param,
// so a normal run only downloads the last ~2 months — enough to catch a
// late revision to a recently-published period without re-downloading a
// decade of unchanged history every single day. The first run for any
// indicator (no existing canonical rows) still does a full backfill.
const INCREMENTAL_LOOKBACK_DAYS = 60;

function incrementalStartDate(existing: { observationPeriod: string }[]): string | undefined {
  if (existing.length === 0) return undefined; // first run for this indicator — full backfill
  const latest = existing[existing.length - 1].observationPeriod;
  const d = new Date(latest);
  d.setDate(d.getDate() - INCREMENTAL_LOOKBACK_DAYS);
  return d.toISOString().slice(0, 10);
}

// Series keys of the two extra series, as fetched by sbp.ts (FOOD_INFLATION_URBAN_SERIES_KEY / M2_YOY_GROWTH_SERIES_KEY,
// which are module-private there). Pinned by scripts/ingestSbp.test.ts against what the fetchers actually return.
export const EXTRA_SERIES_KEYS = {
  foodInflationUrban: "TS_GP_PT_CPI_M.P00041516",
  moneySupplyM2YoyGrowth: "TS_GP_BAM_M2_W.M000500",
} as const;

function extraSeries(): IngestibleSeries[] {
  return [
    {
      label: "foodInflationUrban",
      indicatorKey: FOOD_INFLATION_URBAN_INDICATOR_KEY,
      provider: FOOD_INFLATION_URBAN_PROVIDER_ID,
      seriesKey: EXTRA_SERIES_KEYS.foodInflationUrban,
      qualityStatus: SBP_QUALITY_STATUS,
      buildSourceReference: sbpSourceReference,
      fetch: fetchFoodInflationUrbanForIngestion,
    },
    {
      label: "moneySupplyM2YoyGrowth",
      indicatorKey: M2_YOY_GROWTH_INDICATOR_KEY,
      provider: M2_YOY_GROWTH_PROVIDER_ID,
      seriesKey: EXTRA_SERIES_KEYS.moneySupplyM2YoyGrowth,
      qualityStatus: SBP_QUALITY_STATUS,
      buildSourceReference: sbpSourceReference,
      fetch: fetchM2YoyGrowthForIngestion,
    },
  ];
}

const JOB_NAME = "sbp-local-ingestion";
const MAX_RETRIES = 2;
const RETRY_BASE_DELAY_MS = 3000;
const VALUE_EPSILON = 1e-9;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getSupabase(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY not set — check .env.local");
  }
  return createClient(url, anonKey);
}

type IndicatorStatus = "unchanged" | "updated" | "failed";

export interface IndicatorOutcome {
  label: string;
  status: IndicatorStatus;
  periodsWritten: number;
  latestPeriod?: string;
  /** The SBP series key the data came from (Phase 6: recorded as publication evidence). */
  seriesKey?: string;
  error?: string;
}

function allIngestibleSeries(): IngestibleSeries[] {
  const main: IngestibleSeries[] = getAllSbpIndicatorKeys().map((key) => ({
    label: key,
    indicatorKey: canonicalIndicatorKey(key),
    provider: primaryProviderFor(key),
    seriesKey: SERIES_KEYS[key],
    qualityStatus: SBP_QUALITY_STATUS,
    buildSourceReference: sbpSourceReference,
    fetch: (sinceDate?: string) => fetchSbpSeriesForIngestion(key, sinceDate),
  }));
  return [...main, ...extraSeries()];
}

/**
 * Bounded retries for one series' /data request. Phase 6: every attempt goes through the run's request gate (spacing +
 * circuit breaker). An edge refusal (HTTP 403/429) is never retried — it trips the breaker so the rest of the run sends
 * nothing more to an edge that has already refused us (measured: once refused, every later request is refused too).
 */
async function fetchWithRetry(series: IngestibleSeries, sinceDate: string | undefined, gate: SourceRequestGate): Promise<SbpSeries> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      return await gate.run(() => series.fetch(sinceDate));
    } catch (err) {
      lastErr = err;
      if (err instanceof SourceBlockedError) break;
      if (isEdgeRefusal(err)) {
        gate.trip(err instanceof Error ? err.message : String(err));
        break;
      }
      if (attempt < MAX_RETRIES) {
        const delay = RETRY_BASE_DELAY_MS * (attempt + 1);
        console.warn(`    retry ${attempt + 1}/${MAX_RETRIES} for ${series.label} in ${delay}ms: ${err instanceof Error ? err.message : String(err)}`);
        await sleep(delay);
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

export async function ingestSeries(
  supabase: SupabaseClient,
  internalSecret: string,
  runId: string,
  series: IngestibleSeries,
  // Phase 6: optional so existing callers and tests are unchanged; a run always passes its own gate.
  gate: SourceRequestGate = new SourceRequestGate(0),
): Promise<IndicatorOutcome> {
  const { label, indicatorKey, provider } = series;

  // Read what's already canonical FIRST — its latest period drives both
  // the incremental fetch window (below) and the unchanged/changed diff.
  const existing = await getCanonicalSbpHistory(indicatorKey, 5000);
  const existingByPeriod = new Map(existing.map((r) => [r.observationPeriod, r]));

  const live = await fetchWithRetry(series, incrementalStartDate(existing), gate);

  const changedPoints = live.history.filter((p) => {
    const prior = existingByPeriod.get(p.date);
    return !prior || Math.abs(prior.value - p.value) > VALUE_EPSILON || prior.unit !== live.unit;
  });

  if (changedPoints.length === 0) {
    return { label, status: "unchanged", periodsWritten: 0, latestPeriod: live.latestDate, seriesKey: live.seriesKey };
  }

  let written = 0;
  for (const point of changedPoints) {
    const { data: rawResult, error: rawError } = await supabase.rpc("ingest_raw_observation", {
      p_internal_secret: internalSecret,
      p_indicator_key: indicatorKey,
      p_provider: provider,
      p_observation_period: point.date,
      p_value: point.value,
      p_unit: live.unit,
      p_series_name: live.seriesName,
      // A faithful per-observation audit record (seriesKey + the exact
      // date/value/unit this row represents), not the full ~120-row SBP
      // response for every single period — that would bloat raw_payload
      // ~120x for no audit benefit, since every period's own row already
      // carries its own value/unit/observation_period as real columns.
      p_raw_payload: { seriesKey: live.seriesKey, observationDate: point.date, observationValue: point.value, unit: live.unit },
      p_ingestion_run_id: runId,
    });
    if (rawError) throw new Error(`ingest_raw_observation failed for ${label}@${point.date}: ${rawError.message}`);

    const { error: canonError } = await supabase.rpc("resolve_canonical_observation", {
      p_internal_secret: internalSecret,
      p_indicator_key: indicatorKey,
      p_observation_period: point.date,
      p_value: point.value,
      p_unit: live.unit,
      p_source_provider: provider,
      p_source_raw_observation_id: (rawResult as { raw_observation_id?: string } | null)?.raw_observation_id ?? null,
      p_series_name: live.seriesName,
      p_confidence: "official",
      // Phase 4 (Observation Contract): genuinely known values only.
      // release_date/source_updated_at stay null -- SBP EasyData's /data
      // endpoint exposes no such fields (see SbpApiResponse), so there is
      // nothing honest to put here. Never inferred from fetch time or the
      // economic calendar.
      p_release_date: null,
      p_source_updated_at: null,
      p_fetched_at: live.lastUpdated,
      p_quality_status: series.qualityStatus,
      p_source_series_id: live.seriesKey,
      p_source_reference: series.buildSourceReference(live),
    });
    if (canonError) throw new Error(`resolve_canonical_observation failed for ${label}@${point.date}: ${canonError.message}`);
    written++;
  }

  return { label, status: "updated", periodsWritten: written, latestPeriod: live.latestDate, seriesKey: live.seriesKey };
}

async function logSourceHealth(supabase: SupabaseClient, internalSecret: string, label: string, outcome: IndicatorOutcome, jobName: string = JOB_NAME): Promise<void> {
  try {
    const { error } = await supabase.rpc("log_source_health", {
      p_internal_secret: internalSecret,
      p_source_name: "sbp-easydata",
      p_source_type: "api",
      p_series_slug: label,
      p_succeeded: outcome.status !== "failed",
      p_latency_ms: null,
      p_observation_date: outcome.latestPeriod ?? null,
      p_error_text: outcome.error ?? null,
      p_is_fallback: false,
      p_cron_job_name: jobName,
    });
    if (error) console.warn(`    [source-health] log failed for ${label}: ${error.message}`);
  } catch (err) {
    console.warn(`    [source-health] log threw for ${label}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

// Production Readiness Audit (Phase 6A.3), section 15: the loop below used
// to be a plain sequential for-loop — 21 indicators x ~1.5s of SBP network
// latency each is ~30s dominated entirely by round-trip time, not payload
// size (confirmed: making the fetch incremental, above, didn't meaningfully
// change wall-clock time — SBP's own per-request latency is the real cost).
// Bounded concurrency (not full 21-way — this project's own audit of the
// canonical-DB read path found that unbounded high concurrency needs
// retries to stay reliable; a modest batch size gets most of the speedup
// with much less concurrent load on both SBP and Supabase).
const INGEST_CONCURRENCY = 5;

async function processWithConcurrency<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  async function worker(): Promise<void> {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

// ── Phase 6: run modes, single-instance lock, run timeout ──────────────────────────────────────────────────────────────
//
//   (no flag)    SWEEP — exactly the run this script always did (every series' /data, incremental, diff-first), plus the
//                latest observation each /data response served recorded as publication evidence (evidence_method='data').
//                Logged as sbp-local-ingestion, which the ingestion watchdog's dead-man's switch watches.
//   --targeted   PUBLICATION CHECK — one /meta request for each series that can have news (selectTargetedChecks), spaced
//                TARGETED_REQUEST_SPACING_MS apart; then /data ingestion only for series SBP has published beyond the
//                ledger (recovery). Logged as sbp-publication-check, so it can never keep the sweep's watchdog quiet.
// Both modes share one lock file per host, so a sweep and a check never overlap on the same machine. ACROSS hosts (the GitHub
// runner and the laptop) nothing serialises them (audited 18 Dec 2026): the canonical ledger is protected by its partial
// unique index (a concurrent second writer of the same new period gets a unique violation, logged as one failed series), but
// raw_observations has no unique constraint, so two hosts ingesting the same NEW period in the same few seconds could each
// append an identical raw audit row. A cross-host lock or a raw-row unique constraint needs a database change (proposed, not
// applied: see the 18 Dec post-rotation evidence). The window is small: the GitHub runner writes only when SBP is ahead of
// the ledger, and both writers are diff-first.

export type RunMode = "sweep" | "targeted";
export const PUBLICATION_CHECK_JOB_NAME = "sbp-publication-check";
/** Hard wall-clock limit for one run, below the scheduled task's own ExecutionTimeLimit. */
export const RUN_TIMEOUT_MS = 25 * 60 * 1000;
export const SBP_RUN_LOCK_NAME = "peic-sbp-easydata-runner.lock";

export function parseRunMode(argv: string[]): RunMode {
  return argv.includes("--targeted") ? "targeted" : "sweep";
}

/**
 * `--only=label1,label2` limits a run to those series (labels as in the run log, e.g. currentAccount). For manual recovery
 * of specific series and for low-cost diagnosis; an unknown label is an error, so a typo can never become a silent no-op.
 */
export function parseOnly(argv: string[], known: string[]): string[] | null {
  const arg = argv.find((a) => a.startsWith("--only="));
  if (!arg) return null;
  const labels = arg.slice("--only=".length).split(",").map((x) => x.trim()).filter(Boolean);
  const unknown = labels.filter((l) => !known.includes(l));
  if (labels.length === 0 || unknown.length > 0) throw new Error(`--only: unknown series ${unknown.join(", ") || "(none given)"}; known: ${known.join(", ")}`);
  return labels;
}

let onlyLabels: string[] | null = null;
function selectedSeries(): IngestibleSeries[] {
  const all = allIngestibleSeries();
  return onlyLabels ? all.filter((s) => onlyLabels!.includes(s.label)) : all;
}

/**
 * Null when the run may proceed: either no expected project is declared (PEIC_EXPECTED_SUPABASE_REF unset: the laptop and
 * manual runs, unchanged), or the declared one is a known project and the environment's URL and anon key belong to it.
 * Otherwise the reason to refuse (never a value). Exported for tests.
 */
export function expectedTargetRefusal(env: Record<string, string | undefined>): string | null {
  const declared = (env.PEIC_EXPECTED_SUPABASE_REF ?? "").trim();
  if (declared === "") return null;
  const target = targetForRef(declared);
  if (!target) return "PEIC_EXPECTED_SUPABASE_REF is not a known PEIC project";
  const verdict = verifyRunnerTarget(env, target);
  return verdict.ok ? null : verdict.reason;
}

/** A short, non-secret label for which host ran this (PEIC_RUNNER_NAME, e.g. "always-on-host" or "laptop"). */
function runnerLabel(): string {
  const raw = process.env.PEIC_RUNNER_NAME ?? "";
  return /^[A-Za-z0-9_.-]{1,40}$/.test(raw) ? raw : "unnamed";
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

async function ingestOne(supabase: SupabaseClient, internalSecret: string, runId: string, s: IngestibleSeries, gate: SourceRequestGate, jobName: string): Promise<IndicatorOutcome> {
  try {
    const outcome = await ingestSeries(supabase, internalSecret, runId, s, gate);
    if (outcome.status === "unchanged") {
      console.log(`  · ${s.label}: no change (latest=${outcome.latestPeriod ?? "n/a"})`);
    } else {
      console.log(`  ✓ ${s.label}: updated — ${outcome.periodsWritten} period(s) written, latest=${outcome.latestPeriod}`);
    }
    await logSourceHealth(supabase, internalSecret, s.label, outcome, jobName);
    return outcome;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const outcome: IndicatorOutcome = { label: s.label, status: "failed", periodsWritten: 0, error: message };
    console.error(`  ✗ ${s.label}: FAILED — ${message}`);
    await logSourceHealth(supabase, internalSecret, s.label, outcome, jobName);
    return outcome;
  }
}

function ingestionSummary(outcomes: IndicatorOutcome[]): string[] {
  const updated = outcomes.filter((o) => o.status === "updated");
  const failed = outcomes.filter((o) => o.status === "failed");
  const lines = [
    `Fetched ${outcomes.length} indicators`,
    `${outcomes.filter((o) => o.status === "unchanged").length} unchanged`,
    `${updated.length} updated`,
    `${failed.length} failed`,
  ];
  if (updated.length > 0) lines.push(`Updated: ${updated.map((o) => o.label).join(", ")}`);
  if (failed.length > 0) lines.push(`Failed: ${failed.map((o) => `${o.label} (${o.error})`).join("; ")}`);
  return lines;
}

/** Sweep: the existing full run, plus /data-served latest observations recorded as publication evidence. */
async function runSweep(supabase: SupabaseClient, internalSecret: string, runId: string, gate: SourceRequestGate): Promise<{ status: "success" | "failure"; lines: string[] }> {
  const series = selectedSeries();
  console.log(`[ingest:sbp] Fetching ${series.length} indicators from SBP EasyData...`);
  console.log("");
  const outcomes = await processWithConcurrency(series, INGEST_CONCURRENCY, (s) => ingestOne(supabase, internalSecret, runId, s, gate, JOB_NAME));

  // Publication evidence from what /data actually served. Recorded after ingestion so it can never delay or block it; a
  // missing registry (migration 0066 not applied) is reported once and otherwise ignored.
  let recorded = 0;
  let registryNote: string | null = null;
  for (const [i, o] of outcomes.entries()) {
    const s = series[i];
    const seriesKey = o.seriesKey ?? s.seriesKey;
    if (o.status === "failed" || !o.latestPeriod || !seriesKey || registryNote) continue;
    try {
      const r = await recordSourceCheck(supabase, internalSecret, {
        indicatorKey: s.indicatorKey, sourceName: SBP_SOURCE_NAME, sourceSeriesKey: seriesKey, outcome: "ok",
        publishedPeriod: o.latestPeriod, sourceRefreshedOn: null, evidenceMethod: "data", error: null,
      });
      if (r.available) recorded++;
      else registryNote = r.reason;
    } catch (err) {
      console.warn(`    [publication] could not record evidence for ${s.label}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const failed = outcomes.filter((o) => o.status === "failed").length;
  const lines = ingestionSummary(outcomes);
  lines.push(registryNote ? `Publication evidence: not recorded (${registryNote})` : `Publication evidence: ${recorded} recorded (data endpoint)`);
  if (gate.blocked) lines.push(`SBP edge refused requests; remaining series were not requested (${gate.blocked})`);
  // Machine-readable partial failure (sbpRunCompleteness.ts): the status stays "success" for a partly failed run, and this
  // field lets the completeness watchdog see it.
  const partial = partialFailureField(outcomes.filter((o) => o.status === "failed").map((o) => o.label), outcomes.length);
  if (partial) lines.push(partial);
  return { status: outcomes.length > 0 && failed === outcomes.length ? "failure" : "success", lines };
}

/** Targeted: /meta checks for series that can have news, then recovery ingestion where SBP is ahead of the ledger. */
async function runTargeted(supabase: SupabaseClient, internalSecret: string, runId: string, gate: SourceRequestGate): Promise<{ status: "success" | "failure"; lines: string[] }> {
  const now = new Date();
  const series = selectedSeries();
  const [summary, registry] = await Promise.all([getCanonicalFreshnessSummary(), getPublicationRecords(supabase, internalSecret)]);
  if (summary.length === 0) {
    // Without the ledger the run cannot tell what is missing; checking anyway would spend SBP requests for nothing.
    return { status: "failure", lines: ["Ledger summary could not be read; no SBP request was made"] };
  }
  if (!registry.available && /unauthorized/i.test(registry.reason)) {
    // The database rejected the worker secret: nothing this run learns could be recorded or ingested. Case 11.
    return { status: "failure", lines: ["Database credentials rejected (worker secret); no SBP request was made"] };
  }
  const ledgerLatest = new Map<string, string | null>(series.map((s) => [s.indicatorKey, summary.find((r) => r.indicatorKey === s.indicatorKey)?.latestObservationPeriod ?? null]));
  const records = new Map<string, PublicationRecord>(registry.available ? registry.value.map((r) => [r.indicatorKey, r]) : []);
  const runnerSeries: RunnerSeries[] = series.filter((s) => s.seriesKey).map((s) => ({ label: s.label, indicatorKey: s.indicatorKey, seriesKey: s.seriesKey! }));
  const { selected: targets, deferred } = capTargets(selectTargetedChecks(runnerSeries, ledgerLatest, records, now));

  console.log(`[ingest:sbp] Publication check: ${targets.length + deferred.length} of ${runnerSeries.length} series can have news; checking ${targets.length} this run (cap ${MAX_TARGETED_CHECKS_PER_RUN})`);
  for (const t of targets) console.log(`  ? ${t.label}: ${t.reason}`);
  for (const t of deferred) console.log(`  … ${t.label}: ${t.reason} — deferred to the next run`);
  console.log("");

  const checks = await runPublicationChecks(targets, { gate, fetchMeta: fetchSbpMetaRaw, record: (input) => recordSourceCheck(supabase, internalSecret, input), today: today() });
  for (const c of checks) {
    const extra = c.recorded?.periodChanged ? " (NEW)" : "";
    console.log(c.check.outcome === "ok" ? `  · ${c.series.label}: SBP published through ${c.check.publishedPeriod}${extra}; ledger ${ledgerLatest.get(c.series.indicatorKey) ?? "empty"}` : `  ✗ ${c.series.label}: ${c.check.outcome} — ${c.check.error}`);
  }

  // Recovery: ingest exactly the series SBP has published beyond the ledger (from this run's checks, or a period already
  // known from an earlier check). Uses the same diff-first ingestSeries as the sweep, through the same gate.
  const toIngest = recoveryTargets(checks, records, ledgerLatest);
  const byKey = new Map(series.map((s) => [s.indicatorKey, s]));
  const outcomes: IndicatorOutcome[] = [];
  for (const t of toIngest) {
    const s = byKey.get(t.indicatorKey)!;
    const published = checks.find((c) => c.series.indicatorKey === t.indicatorKey && c.check.outcome === "ok")?.check.publishedPeriod ?? records.get(t.indicatorKey)?.publishedPeriod ?? null;
    let outcome = await ingestOne(supabase, internalSecret, runId, s, gate, PUBLICATION_CHECK_JOB_NAME);
    // Verify: the recovery only counts if the ledger now reaches the published period.
    if (outcome.status !== "failed" && published && (!outcome.latestPeriod || outcome.latestPeriod < published)) {
      outcome = { ...outcome, status: "failed", error: `SBP metadata says ${published} is published but the data endpoint served only ${outcome.latestPeriod ?? "nothing"}` };
      console.error(`  ✗ ${s.label}: ${outcome.error}`);
      await logSourceHealth(supabase, internalSecret, s.label, outcome, PUBLICATION_CHECK_JOB_NAME);
    }
    outcomes.push(outcome);
  }

  const ok = checks.filter((c) => c.check.outcome === "ok");
  const newly = checks.filter((c) => c.recorded?.periodChanged);
  const unavailable = checks.filter((c) => c.check.outcome === "source-unavailable" || c.check.outcome === "credentials-rejected");
  const unusable = checks.filter((c) => c.check.outcome === "metadata-unavailable" || c.check.outcome === "metadata-ambiguous");
  const lines = [
    `Checked ${checks.length} of ${runnerSeries.length} series`,
    `${ok.length} confirmed`,
    `${newly.length} newly published`,
    `${unavailable.length} source unavailable`,
    `${unusable.length} metadata unusable`,
    `${toIngest.length} recovery ingestion(s)`,
  ];
  if (newly.length > 0) lines.push(`Newly published: ${newly.map((c) => `${c.series.label}=${c.check.publishedPeriod}`).join(", ")}`);
  if (outcomes.length > 0) lines.push(`Recovery: ${outcomes.map((o) => `${o.label} ${o.status}${o.error ? ` (${o.error})` : ""}`).join("; ")}`);
  if (unavailable.length > 0) lines.push(`Unavailable: ${unavailable.map((c) => `${c.series.label} (${c.check.error})`).join("; ")}`);
  if (deferred.length > 0) lines.push(`Deferred to the next run (cap ${MAX_TARGETED_CHECKS_PER_RUN}): ${deferred.map((t) => t.label).join(", ")}`);
  if (unusable.length > 0) lines.push(`Unusable metadata: ${unusable.map((c) => `${c.series.label} (${c.check.error})`).join("; ")}`);
  if (!registry.available) lines.push(`Registry: ${registry.reason}`);
  const registryWriteNote = checks.find((c) => c.registryNote)?.registryNote;
  if (registryWriteNote && registry.available) lines.push(`Registry write: ${registryWriteNote}`);
  // A check run "fails" only when it could not learn anything at all from SBP, or a recovery it attempted failed.
  const nothingLearned = checks.length > 0 && ok.length === 0;
  const recoveryFailed = outcomes.some((o) => o.status === "failed");
  // Machine-readable partial failure (sbpRunCompleteness.ts): checks that did not succeed, plus failed recoveries.
  if (!nothingLearned && !recoveryFailed) {
    const failedLabels = [...new Set(checks.filter((c) => c.check.outcome !== "ok").map((c) => c.series.label))];
    const partial = partialFailureField(failedLabels, checks.length);
    if (partial) lines.push(partial);
  }
  return { status: nothingLearned || recoveryFailed ? "failure" : "success", lines };
}

async function main(): Promise<void> {
  const startedAt = new Date();
  const runId = randomUUID();
  const mode = parseRunMode(process.argv.slice(2));
  const jobName = mode === "targeted" ? PUBLICATION_CHECK_JOB_NAME : JOB_NAME;
  try {
    onlyLabels = parseOnly(process.argv.slice(2), allIngestibleSeries().map((s) => s.label));
  } catch (err) {
    console.error(`[ingest:sbp] ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }

  // Phase 6 (G1): a runner that declares its database (PEIC_EXPECTED_SUPABASE_REF, set by the Production workflow) is held to
  // it HERE as well as in the workflow's own guard step, before the lock, the network wait, any SBP request or any database
  // call. A host that does not declare one (the laptop) is unaffected.
  const targetRefusal = expectedTargetRefusal(process.env);
  if (targetRefusal) {
    console.error(`[ingest:sbp] REFUSED: ${targetRefusal}. No SBP request or database call was made.`);
    process.exit(1);
  }

  const internalSecret = process.env.NOTIFICATION_WORKER_SECRET;
  if (!internalSecret) {
    console.error("[ingest:sbp] NOTIFICATION_WORKER_SECRET is not set — cannot write to Supabase. Check .env.local.");
    process.exit(1);
  }

  // Phase 6: one run per host at a time (shared by both modes). A run that finds the lock held logs "skipped" and exits 0:
  // the other run is doing the work. A lock left by a run killed mid-way (restart, power loss) is stale once its process
  // is gone or it is older than runLock's limit, and is then taken over; the ingestion itself is idempotent.
  const lock = acquireRunLock(defaultLockPath(SBP_RUN_LOCK_NAME));
  if (!lock) {
    console.log("[ingest:sbp] Another SBP runner is in progress on this host — skipping this run.");
    await logCronRun(jobName, startedAt, "skipped", `runner=${runnerLabel()} | another run held the host lock`);
    // exitCode + return, not process.exit(): exiting while the just-used HTTP connection is still closing trips a libuv
    // assertion on Windows (exit 0xC0000409), which Task Scheduler would report as a crash. Measured on Staging, 12 Dec.
    process.exitCode = 0;
    return;
  }
  const releaseAndExit = (code: number): never => {
    lock.release();
    process.exit(code);
  };
  process.once("SIGINT", () => releaseAndExit(130));
  process.once("SIGTERM", () => releaseAndExit(143));
  const timer = setTimeout(() => {
    console.error(`[ingest:sbp] Run exceeded ${RUN_TIMEOUT_MS / 60000} min — stopping.`);
    void logCronRun(jobName, startedAt, "failure", `runner=${runnerLabel()} | ${mode} run timed out after ${RUN_TIMEOUT_MS / 60000} min`).finally(() => releaseAndExit(1));
  }, RUN_TIMEOUT_MS);
  timer.unref();

  // Phase 5: wait for the network before the first request (a task launched in a brief wake from standby otherwise
  // fails unrecorded). After the configuration checks, so a misconfigured run still exits before any network access.
  await ensureNetworkOrExit(jobName);
  const supabase = getSupabase();
  const gate = new SourceRequestGate(mode === "targeted" ? TARGETED_REQUEST_SPACING_MS : 0);

  console.log(`[ingest:sbp] Started — ${mode} run ${runId} — runner=${runnerLabel()} — ${startedAt.toISOString()}`);

  const result = mode === "targeted" ? await runTargeted(supabase, internalSecret, runId, gate) : await runSweep(supabase, internalSecret, runId, gate);
  const durationSec = ((Date.now() - startedAt.getTime()) / 1000).toFixed(1);
  const lines = [...result.lines, ...(onlyLabels ? [`only=${onlyLabels.join(",")}`] : []), `${gate.requests} SBP request(s)`, `Finished in ${durationSec}s`, `runner=${runnerLabel()}`];

  console.log("");
  console.log(`[ingest:sbp] ${lines.join(" | ")}`);

  // Sweep: a run only counts as a full "failure" when every indicator failed — partial success (some updated/unchanged, a
  // few failed) is still a "success" run overall (one bad indicator never aborts the pipeline), with failures in the text.
  await logCronRun(jobName, startedAt, result.status, lines.join(" | "));
  clearTimeout(timer);
  lock.release();
  // Let the event loop drain rather than process.exit() (see the skip path above). The timer is cleared and the signal
  // handlers do not hold the loop open, so the process ends once the idle connections close.
  process.exitCode = result.status === "failure" ? 1 : 0;
}

// Phase F.2b-S: importing this module is inert (ingestSeries and the types stay importable for tests). The job
// starts — and .env.local is loaded — only when this file is the program being executed: the "PEIC SBP Ingestion"
// Task Scheduler task (node + tsx cli + this file, daily 08:00 and at logon), `npm run ingest:sbp` and `npx tsx`
// all qualify. See src/lib/providers/scriptEntry.ts.
runIfEntryPoint({ filename: __filename, requireMain: typeof require !== "undefined" && require.main === module }, () => {
  enterScript("ingest:sbp");
  main().catch((err) => {
    console.error("[ingest:sbp] Fatal error:", err instanceof Error ? (err.stack ?? err.message) : String(err));
    process.exit(1);
  });
});
