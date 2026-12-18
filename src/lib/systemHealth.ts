// System Health diagnostics data (Production Reliability & Institutional
// Upgrade Part 11; Final Production Hardening Parts 5/6/7) — gathers a
// real, current snapshot of every external dependency this dashboard
// relies on. Internal/operational use only; see
// src/app/admin/system-health/page.tsx for the access gate.
//
// Honesty constraint: every field here is either (a) a live, just-executed
// check of the real upstream (with measured latency), (b) genuine
// in-memory health tracking (AI providers), or (c) genuine persisted run
// history (cron_run_log, written by every cron route — see
// cronLogging.ts). Nothing here is fabricated.

import { getSbpIndicator } from "@/lib/data/sbpServer";
import { evaluateSbpFreshness, getAllSbpIndicatorKeys, getSbpIndicatorFrequency, type SbpIndicatorKey, type SbpMetaBase, type Frequency } from "@/lib/data/sbp";
import { evaluateFreshness, type FreshnessResult } from "@/lib/freshness/freshnessEngine";
import { FX_RESERVES_INDICATOR_KEY, getSeriesDefinition } from "@/lib/freshness/seriesRegistry";
import { getCanonicalFreshnessSummary } from "@/lib/data/sbpCanonicalStore";
import { canonicalIndicatorKey } from "@/lib/data/canonicalResolutionConfig";
import { getSpiHistory } from "@/lib/data/spi";
import { getGoldKpi } from "@/lib/data/metals";
import { getUs10yKpi } from "@/lib/data/fred";
import { getGdpKpi } from "@/lib/data/worldBank";
import { getFxRates } from "@/lib/data/fxRates";
import { getNews } from "@/lib/data/news";
import { getProviderHealthSnapshot, type ProviderHealthSnapshot } from "@/lib/openRouterClient";
import { getLatestWeeklyIntelligenceSnapshot } from "@/lib/data/weeklyIntelligence";
import { getCronRunHistory, type CronRunRecord } from "@/lib/cronLogging";
import {
  diagnoseSafely,
  evaluateIngestionHealth,
  MONITORED_INGESTION_JOBS,
  selectIngestionRuns,
  type IngestionDiagnosis,
  type IngestionMonitorJob,
  type IngestionHealth,
} from "@/lib/ingestionWatchdog";
import { checkResendHealth } from "@/lib/email/resend";
import { createPublicDataClient } from "@/lib/supabase/publicDataClient";
import { getSourceHealthSummary, type SourceHealthRecord } from "@/lib/economicCalendar/sourceHealthTracker";
import { getSourceBenchmarkStats, getPublicationLeadStats, computeSourceRankings, generateRecommendations, type SourceBenchmarkStats, type PublicationLeadEntry, type SeriesSourceRanking, type Recommendation } from "@/lib/syncBenchmark";
import { getSyncTriggerHistory, type SyncTriggerRecord } from "@/lib/syncTriggerLog";
import { classifyPublication, type PublicationClassification, type PublicationRecord } from "@/lib/sourcePublication/publicationStatus";
import { getPublicationRecords } from "@/lib/sourcePublication/registryStore";

export type { SourceHealthRecord, SourceBenchmarkStats, PublicationLeadEntry, SeriesSourceRanking, Recommendation, SyncTriggerRecord };

export interface DataSourceCheck {
  name: string;
  status: "ok" | "degraded" | "down" | "unknown";
  detail: string;
  source?: string;
  latestDate?: string;
  latencyMs: number;
  checkedAt: string;
}

async function timed<T>(fn: () => Promise<T>): Promise<{ result: T; latencyMs: number }> {
  const start = Date.now();
  const result = await fn();
  return { result, latencyMs: Date.now() - start };
}

async function checkSbp(): Promise<DataSourceCheck> {
  const checkedAt = new Date().toISOString();
  try {
    const { result, latencyMs } = await timed(() => getSbpIndicator("cpiInflation"));
    const status = result.meta.sourceStatus === "live" || result.meta.sourceStatus === "cache-fresh" ? "ok" : result.meta.sourceStatus === "cache-stale" ? "degraded" : "down";
    return { name: "SBP EasyData", status, detail: `sourceStatus=${result.meta.sourceStatus ?? "unknown"} (checked via CPI Inflation series)`, source: result.kpi.source, latestDate: result.kpi.latestDate, latencyMs, checkedAt };
  } catch (err) {
    return { name: "SBP EasyData", status: "down", detail: err instanceof Error ? err.message : String(err), latencyMs: -1, checkedAt };
  }
}

async function checkPbs(): Promise<DataSourceCheck> {
  const checkedAt = new Date().toISOString();
  try {
    const { result, latencyMs } = await timed(() => getSpiHistory());
    if (!result || result.points.length === 0) return { name: "PBS (SPI + Official Releases)", status: "down", detail: "getSpiHistory() returned null/empty — live fetch or parse failed", latencyMs, checkedAt };
    return { name: "PBS (SPI + Official Releases)", status: "ok", detail: `${result.points.length} SPI points available`, source: result.source, latestDate: result.points.at(-1)?.date, latencyMs, checkedAt };
  } catch (err) {
    return { name: "PBS (SPI + Official Releases)", status: "down", detail: err instanceof Error ? err.message : String(err), latencyMs: -1, checkedAt };
  }
}

async function checkTwelveData(): Promise<DataSourceCheck> {
  const checkedAt = new Date().toISOString();
  try {
    const { result: kpi, latencyMs } = await timed(() => getGoldKpi());
    const status = kpi.sourceStatus === "live" || kpi.sourceStatus === "cache-fresh" ? "ok" : kpi.sourceStatus === "cache-stale" ? "degraded" : "down";
    return { name: "Twelve Data (+ Yahoo Finance secondary)", status, detail: `sourceStatus=${kpi.sourceStatus ?? "unknown"} (checked via Gold)`, source: kpi.source, latestDate: kpi.latestDate, latencyMs, checkedAt };
  } catch (err) {
    return { name: "Twelve Data (+ Yahoo Finance secondary)", status: "down", detail: err instanceof Error ? err.message : String(err), latencyMs: -1, checkedAt };
  }
}

async function checkFred(): Promise<DataSourceCheck> {
  const checkedAt = new Date().toISOString();
  try {
    const { result: kpi, latencyMs } = await timed(() => getUs10yKpi());
    const status = kpi.sourceStatus === "live" || kpi.sourceStatus === "cache-fresh" ? "ok" : kpi.sourceStatus === "cache-stale" ? "degraded" : "down";
    return { name: "FRED (+ Yahoo Finance secondary)", status, detail: `sourceStatus=${kpi.sourceStatus ?? "unknown"} (checked via US 10Y)`, source: kpi.source, latestDate: kpi.latestDate, latencyMs, checkedAt };
  } catch (err) {
    return { name: "FRED (+ Yahoo Finance secondary)", status: "down", detail: err instanceof Error ? err.message : String(err), latencyMs: -1, checkedAt };
  }
}

async function checkWorldBank(): Promise<DataSourceCheck> {
  const checkedAt = new Date().toISOString();
  try {
    const { result: kpi, latencyMs } = await timed(() => getGdpKpi());
    const isFallback = kpi.sourceStatus === "fallback";
    return { name: "World Bank", status: isFallback ? "down" : "ok", detail: isFallback ? "Serving hardcoded fallback" : "Live", source: kpi.source, latestDate: kpi.latestDate, latencyMs, checkedAt };
  } catch (err) {
    return { name: "World Bank", status: "down", detail: err instanceof Error ? err.message : String(err), latencyMs: -1, checkedAt };
  }
}

async function checkYahooFinance(): Promise<DataSourceCheck> {
  const checkedAt = new Date().toISOString();
  try {
    const { result: rates, latencyMs } = await timed(() => getFxRates());
    const isFallback = rates.usdPkr.sourceStatus === "fallback";
    return { name: "Yahoo Finance (Live FX)", status: isFallback ? "down" : "ok", detail: isFallback ? "Serving hardcoded fallback" : `sourceStatus=${rates.usdPkr.sourceStatus ?? "unknown"}`, source: rates.usdPkr.source, latestDate: rates.usdPkr.latestDate, latencyMs, checkedAt };
  } catch (err) {
    return { name: "Yahoo Finance (Live FX)", status: "down", detail: err instanceof Error ? err.message : String(err), latencyMs: -1, checkedAt };
  }
}

async function checkNews(): Promise<DataSourceCheck> {
  const checkedAt = new Date().toISOString();
  try {
    const { result: items, latencyMs } = await timed(() => getNews());
    const sources = new Set(items.map((i) => i.source)).size;
    return { name: "News (9 RSS + PBS sources)", status: items.length > 0 ? "ok" : "down", detail: `${items.length} articles from ${sources} distinct sources`, latencyMs, checkedAt };
  } catch (err) {
    return { name: "News (9 RSS + PBS sources)", status: "down", detail: err instanceof Error ? err.message : String(err), latencyMs: -1, checkedAt };
  }
}

/** Reuses the same RPC the Cron History section already needs (p_limit 1) rather than adding a dedicated ping RPC — a successful response proves Supabase/PostgREST is reachable and the anon key is valid. */
async function checkSupabase(): Promise<DataSourceCheck> {
  const checkedAt = new Date().toISOString();
  try {
    const internalSecret = process.env.NOTIFICATION_WORKER_SECRET;
    if (!internalSecret) return { name: "Supabase", status: "down", detail: "NOTIFICATION_WORKER_SECRET is not configured", latencyMs: -1, checkedAt };
    const start = Date.now();
    const supabase = createPublicDataClient();
    const { error } = await supabase.rpc("read_cron_run_history", { p_internal_secret: internalSecret, p_job_name: null, p_limit: 1 });
    const latencyMs = Date.now() - start;
    if (error) return { name: "Supabase", status: "down", detail: error.message, latencyMs, checkedAt };
    return { name: "Supabase", status: "ok", detail: "RPC round-trip succeeded", latencyMs, checkedAt };
  } catch (err) {
    return { name: "Supabase", status: "down", detail: err instanceof Error ? err.message : String(err), latencyMs: -1, checkedAt };
  }
}

async function checkResend(): Promise<DataSourceCheck> {
  const checkedAt = new Date().toISOString();
  if (!process.env.RESEND_API_KEY) {
    return { name: "Resend", status: "down", detail: "RESEND_API_KEY not configured", latencyMs: -1, checkedAt };
  }
  const health = await checkResendHealth();
  const detail = health.scopeRestricted
    ? "Key is scoped to sending-only (by design) — got a real, valid response confirming connectivity; full domain-level status isn't checkable without sending an actual email."
    : health.ok
      ? "domains.list() round-trip succeeded (no email sent)"
      : (health.error ?? "unknown error");
  return { name: "Resend", status: health.ok ? "ok" : "down", detail, latencyMs: health.latencyMs, checkedAt };
}

// ── Canonical SBP Freshness (Institutional Data Core, Wave 1) ──────────────
//
// Provider-independent by design: this NEVER re-queries SBP EasyData itself
// (which is Cloudflare-blocked from every shared cloud/CI network tested —
// sbpFreshnessAudit.ts's own /meta-based check is blind for exactly this
// reason, confirmed reporting "meta-unavailable" for all 20 indicators). It
// only reports what canonical_observations (migration 0050) actually has,
// and how old that is relative to each indicator's own declared cadence —
// so staleness is detectable even if SBP itself is completely unreachable
// from every network this platform's own infrastructure touches.
//
// Phase 5: the verdict now comes from the same freshness engine and series registry as the public badges (publication-lag
// model), instead of a separate flat "age > SLA days" rule that called every monthly series overdue before its normal
// release date. The admin view adds what the public badge leaves out: the expected publication date, the date it turns
// stale, whether the last ingestion attempt failed (source_health_log), and the engine's own reason.

/** The operator-facing status: the engine's state, collapsed only where two states need the same action. */
export type CanonicalFreshnessStatus = "fresh" | "awaiting-publication" | "delayed" | "stale" | "source-unavailable" | "validation-failed" | "never-ingested" | "ledger-unreadable";

export function canonicalStatusFor(state: FreshnessResult["state"]): CanonicalFreshnessStatus {
  switch (state) {
    case "current":
    case "market-closed":
      return "fresh";
    case "awaiting-release":
      return "awaiting-publication";
    case "delayed-release":
    case "ingestion-lagging":
      return "delayed";
    case "source-unavailable":
      return "source-unavailable";
    case "validation-failed":
      return "validation-failed";
    default:
      return "stale";
  }
}

export interface CanonicalIndicatorFreshness {
  /** An SBP indicator key, or the Forex_Arch headline series ("sbp-forex-arch:netLiquidReserves"). */
  indicatorKey: SbpIndicatorKey | typeof FX_RESERVES_INDICATOR_KEY;
  latestObservationPeriod: string | null;
  /** When the latest observation became current in the ledger (last successful write that changed it). */
  vintage: string | null;
  ageDays: number | null;
  frequency: Frequency;
  status: CanonicalFreshnessStatus;
  /** The engine's own verdict (state, expected publication date, stale-after date, reason). Null when there is no observation to judge. */
  freshness: FreshnessResult | null;
  /**
   * Post-deployment hardening audit finding: an "overdue" status alone
   * doesn't tell an operator WHY — "SBP genuinely hasn't published a newer
   * observation yet" (ingestion is running fine, there's just nothing new)
   * and "our ingestion pipeline is broken" look identical from
   * canonical_observations alone. This cross-references source_health_log
   * (already recorded per-indicator by scripts/ingestSbp.ts) so the two
   * cases render differently instead of requiring an operator to manually
   * check a separate table.
   */
  ingestionStatus: "ok" | "failing" | "unknown";
  lastIngestionError: string | null;
  /**
   * Phase 6: what the SOURCE says it has published, compared with what the ledger holds (src/lib/sourcePublication/).
   * Null when publication is not tracked for this series (FX reserves) or the registry is not deployed / unreadable —
   * the reason is in publicationUnavailableReason.
   */
  publication: PublicationClassification | null;
  publicationRecord: Pick<PublicationRecord, "publishedPeriod" | "sourceRefreshedOn" | "evidenceMethod" | "lastCheckedAt" | "lastCheckOutcome" | "lastCheckError" | "lastSuccessfulCheckAt"> | null;
  publicationUnavailableReason: string | null;
}

/** Source-publication input for one admin row: the registry record (if any) and whether the registry could be read. */
export interface PublicationInput {
  registryAvailable: boolean;
  unavailableReason?: string;
  record?: PublicationRecord;
}

/** Pure: one row of the admin freshness table. Exported for tests. */
export function buildCanonicalFreshnessRow(
  key: SbpIndicatorKey | typeof FX_RESERVES_INDICATOR_KEY,
  frequency: Frequency,
  row: { latestObservationPeriod: string; vintage: string | null } | undefined,
  health: { consecutiveFailures: number; lastError: string | null } | undefined,
  now: Date,
  ledgerReadable = true,
  publicationInput?: PublicationInput,
): CanonicalIndicatorFreshness {
  const ingestionStatus: CanonicalIndicatorFreshness["ingestionStatus"] = !health ? "unknown" : health.consecutiveFailures > 0 ? "failing" : "ok";
  const lastIngestionError = health?.consecutiveFailures ? health.lastError : null;
  const record = publicationInput?.registryAvailable ? publicationInput.record : undefined;
  const publicationRecord = record
    ? { publishedPeriod: record.publishedPeriod, sourceRefreshedOn: record.sourceRefreshedOn, evidenceMethod: record.evidenceMethod, lastCheckedAt: record.lastCheckedAt, lastCheckOutcome: record.lastCheckOutcome, lastCheckError: record.lastCheckError, lastSuccessfulCheckAt: record.lastSuccessfulCheckAt }
    : null;
  const publicationUnavailableReason = !publicationInput
    ? "publication is not tracked for this series"
    : !publicationInput.registryAvailable
      ? (publicationInput.unavailableReason ?? "source-publication registry unavailable")
      : null;
  const base = { indicatorKey: key, frequency, ingestionStatus, lastIngestionError, publicationRecord, publicationUnavailableReason };
  const classify = (engineState: FreshnessResult["state"] | null, ingestedPeriod: string | null): PublicationClassification | null =>
    publicationInput?.registryAvailable
      ? classifyPublication({ record, ingestedPeriod, ingestion: health, engineState, now })
      : null;
  if (!row) {
    // An empty summary usually means the ledger READ failed, not that nothing was ever ingested — say which.
    return { ...base, latestObservationPeriod: null, vintage: null, ageDays: null, status: ledgerReadable ? "never-ingested" : "ledger-unreadable", freshness: null, publication: ledgerReadable ? classify(null, null) : null };
  }
  const evidence = { lastIngestionAttemptFailed: ingestionStatus === "failing" };
  const judge = (ev: typeof evidence & { knownLatestSourcePeriod?: string | null }): FreshnessResult =>
    key === FX_RESERVES_INDICATOR_KEY
      ? evaluateFreshness(
          { observationPeriod: row.latestObservationPeriod, value: null, releaseDate: null, sourceUpdatedAt: null, fetchedAt: null, vintage: row.vintage },
          getSeriesDefinition(FX_RESERVES_INDICATOR_KEY)!,
          { now, evidence: ev },
        )
      : evaluateSbpFreshness(key, { observationDate: row.latestObservationPeriod, lastUpdated: row.vintage } as SbpMetaBase, now, ev);
  // The publication verdict is judged against the ledger alone (is a newer period even due?); the freshness verdict shown
  // in the table additionally knows what the source has published, so a recorded gap reads "ingestion lagging".
  const publication = classify(judge(evidence).state, row.latestObservationPeriod);
  const freshness = judge(publication?.gap ? { ...evidence, knownLatestSourcePeriod: publication.publishedPeriod } : evidence);
  return {
    ...base,
    latestObservationPeriod: row.latestObservationPeriod,
    vintage: row.vintage,
    ageDays: Math.floor((now.getTime() - new Date(row.latestObservationPeriod).getTime()) / 86_400_000),
    status: canonicalStatusFor(freshness.state),
    freshness,
    publication,
  };
}

/** The source-publication registry (migration 0066), read with the internal worker secret. Never throws. */
async function readPublicationRegistry(): Promise<Awaited<ReturnType<typeof getPublicationRecords>>> {
  const secret = process.env.NOTIFICATION_WORKER_SECRET;
  if (!secret) return { available: false, reason: "NOTIFICATION_WORKER_SECRET is not configured" };
  try {
    return await getPublicationRecords(createPublicDataClient(), secret);
  } catch (err) {
    return { available: false, reason: `registry read failed: ${err instanceof Error ? err.message : String(err)}` };
  }
}

async function getCanonicalSbpFreshness(): Promise<CanonicalIndicatorFreshness[]> {
  const [summary, keys, sourceHealth, registry] = await Promise.all([
    getCanonicalFreshnessSummary(),
    Promise.resolve(getAllSbpIndicatorKeys()),
    getSourceHealthSummary(72), // last 3 days — enough margin for a once-daily local runner
    readPublicationRegistry(),
  ]);
  const recordsByKey = new Map(registry.available ? registry.value.map((r) => [r.indicatorKey, r]) : []);
  const publicationFor = (indicatorKey: string): PublicationInput =>
    registry.available ? { registryAvailable: true, record: recordsByKey.get(indicatorKey) } : { registryAvailable: false, unavailableReason: registry.reason };
  const byKey = new Map(summary.map((s) => [s.indicatorKey, s]));
  const healthByKey = new Map(
    sourceHealth.filter((h) => h.sourceName === "sbp-easydata").map((h) => [h.seriesSlug, h]),
  );
  const now = new Date();
  const ledgerReadable = summary.length > 0;

  const rows = keys.map((key) =>
    buildCanonicalFreshnessRow(key, getSbpIndicatorFrequency(key), byKey.get(canonicalIndicatorKey(key)), healthByKey.get(key), now, ledgerReadable, publicationFor(canonicalIndicatorKey(key))),
  );
  // The headline FX-reserves figure is not an EasyData series (SBP Forex_Arch.xlsx, written by the sync pipeline's step 5b
  // and the laptop backstop) — shown here because it is the series that went stale in December 2026.
  rows.push(buildCanonicalFreshnessRow(FX_RESERVES_INDICATOR_KEY, "Weekly", byKey.get(FX_RESERVES_INDICATOR_KEY), undefined, now, ledgerReadable));
  return rows;
}

export interface WeeklyIntelligenceHealth {
  status: "ok" | "overdue" | "never-run";
  lastComputedAt: string | null;
  nextDueAt: string | null;
  daysOverdue: number | null;
}

async function checkWeeklyIntelligence(): Promise<WeeklyIntelligenceHealth> {
  const snapshot = await getLatestWeeklyIntelligenceSnapshot();
  if (!snapshot) return { status: "never-run", lastComputedAt: null, nextDueAt: null, daysOverdue: null };

  const computedAt = new Date(snapshot.computedAt);
  const nextDue = new Date(computedAt.getTime() + 7 * 24 * 60 * 60 * 1000);
  const overdueMs = Date.now() - nextDue.getTime();
  const daysOverdue = overdueMs > 0 ? Math.floor(overdueMs / 86_400_000) : 0;

  return {
    status: overdueMs > 24 * 60 * 60 * 1000 ? "overdue" : "ok", // 1-day grace period past the expected Monday
    lastComputedAt: snapshot.computedAt,
    nextDueAt: nextDue.toISOString(),
    daysOverdue: daysOverdue > 0 ? daysOverdue : null,
  };
}

export interface CronJobInfo {
  /** The job_name(s) logged for this scheduled trigger — see cronLogging.ts call sites. Some routes log more than one logically-distinct job under one HTTP path. */
  jobNames: string[];
  path: string;
  schedule: string;
  description: string;
}

// Static config (mirrors vercel.json) — paired with REAL run history
// (cron_run_log, via getCronRunHistory()) in getSystemHealthSnapshot()
// below. Before Part 5, this list was the only thing this page could show
// for cron jobs at all; "last run"/"last failure" would have had to be
// fabricated since nothing was persisted anywhere.
export const CRON_JOBS: CronJobInfo[] = [
  { jobNames: ["revalidate-fx"], path: "/api/revalidate-fx", schedule: "0 3 * * *  (daily, 03:00 UTC)", description: "Forces an FX rate cache refresh — a freshness floor, not the main mechanism (15min L2 cache already does most of the work)." },
  { jobNames: ["official-calendar-sync", "calendar-gap-detection", "cpi-pbs-sync", "trade-balance-sync", "fx-reserves-sync", "netliquidreserves-ingestion", "sbp-actual-value-sync", "lsm-pbs-sync", "lsm-yoy-sync", "notification-worker", "sbp-freshness-audit", "post-release-verification", "event-triggered-intelligence"], path: "/api/cron/sync-economic-calendar", schedule: "0 7,12,14,18 * * *  (four daily Vercel crons — primary) + */15 * * * *  (GitHub Actions — supplementary; GitHub runs it only ~2-3 times a day)", description: "Scheduler-agnostic sync pipeline: official calendar reconciliation, gap detection, PBS CPI/trade/LSM, SBP Forex_Arch FX reserves (calendar event + ledger, step 5b), SBP EasyData actual-value release (reads the ledger the local runner writes), notification drain, freshness audit, post-release verification. Primary: four daily Vercel crons (07:00, 12:00, 14:00, 18:00 UTC — after the 03:00 UTC local SBP run and around SBP/PBS afternoon publications). GitHub Actions (.github/workflows/sync-economic-calendar.yml, */15) adds runs when GitHub schedules them; overlapping runs are safe (per-series release lock, ledger writes only changed periods). Each trigger logs to sync_trigger_log with its scheduler identity." },
  { jobNames: ["notification-worker-safety-net"], path: "/api/cron/process-notification-jobs", schedule: "0 20 * * *  (daily, 20:00 UTC)", description: "Safety-net sweep for any notification job the calendar sync's inline drain missed." },
  { jobNames: ["weekly-intelligence"], path: "/api/cron/weekly-intelligence", schedule: "0 6 * * 1  (Mondays, 06:00 UTC, Vercel — primary) + 0 12 * * 1  (Mondays, 12:00 UTC, GitHub Actions — safety net)", description: "Computes Health Score + Recession/Default probabilities once, stores the snapshot the homepage reads. Idempotent — a duplicate invocation in the same ISO week is rejected by a DB constraint and logged as 'skipped', not an error. GitHub Actions safety net (.github/workflows/weekly-intelligence.yml) added by PEIC v2.3 after the audit found this was the only cron job without GitHub Actions redundancy." },
  { jobNames: ["sbp-local-ingestion"], path: "npm run ingest:sbp (scripts/ingestSbp.ts)", schedule: "Local machine, Windows Task Scheduler — see docs/local-ingestion-setup.md", description: "Institutional Data Core Wave 1: SBP EasyData is Cloudflare-blocked from Vercel/GitHub Actions/Supabase Edge Functions (confirmed by direct testing), so ingestion runs from a machine that can actually reach it, writing to raw_observations/canonical_observations (migration 0050). The dashboard's render path reads only from canonical_observations — never SBP EasyData directly. Execution environment is explicitly temporary; the command and its logic are unchanged when it moves to a VPS/cron later." },
  { jobNames: ["sbp-publication-check"], path: "npm run ingest:sbp -- --targeted (scripts/ingestSbp.ts)", schedule: "GitHub Actions (.github/workflows/sbp-production-check.yml) 05:37/09:37/13:37/17:37 UTC once activated, or a Windows Task Scheduler host — see docs/sbp-easydata-runner.md", description: "Phase 6: asks SBP EasyData's /meta endpoint what it has published, only for series that can have news, records it in the source-publication registry (migration 0066), and ingests any series SBP has published beyond the ledger. Throttled and stops at the first Cloudflare refusal. Separate job name so it can never keep the sweep's watchdog quiet." },
  { jobNames: ["worldbank-gdp-growth-ingestion"], path: "npm run ingest:worldbank (scripts/ingestWorldBank.ts)", schedule: "Local machine, Windows Task Scheduler, weekly Mondays 08:15 PKT — see docs/local-ingestion-setup.md", description: "Phase 8.3/8.4: World Bank GDP-growth pilot (Pakistan/India/Bangladesh only) via the generic ingestionOrchestrator + worldBankAdapter, writing to the same raw_observations/canonical_observations ledger as SBP. Weekly, not daily — GDP growth is annual data, revised infrequently. Independent Task Scheduler task from SBP's; same laptop, same architecture." },
];

export interface CronJobHistory extends CronJobInfo {
  /** Most recent run across all of this job's jobNames, most recent first. */
  recentRuns: CronRunRecord[];
  lastSuccess: CronRunRecord | null;
  lastFailure: CronRunRecord | null;
}

async function getCronJobsWithHistory(): Promise<CronJobHistory[]> {
  return Promise.all(
    CRON_JOBS.map(async (job) => {
      const runsPerName = await Promise.all(job.jobNames.map((name) => getCronRunHistory(name, 10)));
      const recentRuns = runsPerName.flat().sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime());
      return {
        ...job,
        recentRuns,
        lastSuccess: recentRuns.find((r) => r.status === "success") ?? null,
        lastFailure: recentRuns.find((r) => r.status === "failure") ?? null,
      };
    }),
  );
}

export interface SystemHealthSnapshot {
  dataSources: DataSourceCheck[];
  aiProviders: ProviderHealthSnapshot[];
  weeklyIntelligence: WeeklyIntelligenceHealth;
  cronJobs: CronJobHistory[];
  // Phase 4: Source benchmarking & scheduler intelligence
  sourceHealth: SourceHealthRecord[];
  sourceBenchmarks: SourceBenchmarkStats[];
  sourceRankings: SeriesSourceRanking[];
  publicationLeads: PublicationLeadEntry[];
  recommendations: Recommendation[];
  syncTriggers: SyncTriggerRecord[];
  canonicalSbpFreshness: CanonicalIndicatorFreshness[];
  /** Ingestion-RUN health (did the job complete?) — not data freshness. See ingestionWatchdog.ts. One entry per MONITORED_INGESTION_JOBS. */
  ingestionHealth: IngestionJobHealth[];
  generatedAt: string;
}

export interface IngestionJobHealth {
  job: IngestionMonitorJob;
  health: IngestionHealth;
  /**
   * The job's own run diagnosis (its optional `diagnose` hook — today only the PBS CPI job), or null. The same lines the
   * watchdog puts in its alert; since 0062c restricted run history, this admin-only page is where an operator reads them
   * (scripts/checkCpiLedgerStatus.ts no longer can).
   */
  diagnosis: IngestionDiagnosis | null;
  /** The newest ingestion runs (by finished time, at most RECENT_INGESTION_RUNS) from the same read — no extra query. */
  recentRuns: CronRunRecord[];
}

/** How many of a monitored job's latest ingestion runs the admin page lists. */
export const RECENT_INGESTION_RUNS = 5;

/**
 * Read-only ingestion health for display, for any monitored job. Evaluates
 * the same logic the watchdog uses, but sends nothing and writes nothing.
 */
async function getIngestionHealthFor(job: IngestionMonitorJob): Promise<IngestionJobHealth> {
  const [allIngestionRuns, watchdogRuns] = await Promise.all([
    getCronRunHistory(job.ingestionJobName, 50),
    getCronRunHistory(job.watchdogJobName, 50),
  ]);
  // Same selection as the watchdog (Phase 6): a job shared by several hosts shows only its own host's runs.
  const ingestionRuns = selectIngestionRuns(job, allIngestionRuns);
  const now = new Date();
  const recentRuns = [...ingestionRuns]
    .sort((a, b) => (Date.parse(b.finishedAt) || 0) - (Date.parse(a.finishedAt) || 0))
    .slice(0, RECENT_INGESTION_RUNS);
  return {
    job,
    health: evaluateIngestionHealth(ingestionRuns, watchdogRuns, now, job),
    diagnosis: diagnoseSafely(job, ingestionRuns, now, undefined, job.runFilter ? allIngestionRuns : undefined),
    recentRuns,
  };
}

/**
 * Phase 8.10E: generalized from two hardcoded fields (sbpIngestionHealth,
 * worldBankIngestionHealth) into one collection derived from
 * MONITORED_INGESTION_JOBS, so a newly monitored job (e.g. Net Liquid FX
 * Reserves, Phase 8.10D) appears here automatically rather than requiring a
 * new hardcoded field each time. Exported separately (not inlined into
 * getSystemHealthSnapshot's Promise.all) so it is independently testable
 * without mocking every other live check this module performs.
 */
export async function getIngestionHealthList(): Promise<IngestionJobHealth[]> {
  return Promise.all(
    MONITORED_INGESTION_JOBS.map((job) => getIngestionHealthFor(job)),
  );
}

export async function getSystemHealthSnapshot(): Promise<SystemHealthSnapshot> {
  // Live external checks run in parallel with DB reads — neither group blocks the other.
  const [
    sbp, pbs, twelveData, fred, worldBank, yahoo, news, supabase, resend,
    weeklyIntelligence, cronJobs,
    sourceHealth, sourceBenchmarks, publicationLeads, syncTriggers,
    canonicalSbpFreshness,
    ingestionHealth,
  ] = await Promise.all([
    checkSbp(),
    checkPbs(),
    checkTwelveData(),
    checkFred(),
    checkWorldBank(),
    checkYahooFinance(),
    checkNews(),
    checkSupabase(),
    checkResend(),
    checkWeeklyIntelligence(),
    getCronJobsWithHistory(),
    // Phase 4: DB reads only — no live external HTTP calls
    getSourceHealthSummary(168),          // last 7 days
    getSourceBenchmarkStats(720),         // last 30 days
    getPublicationLeadStats(90),          // last 90 days
    getSyncTriggerHistory(20),
    getCanonicalSbpFreshness(),           // Institutional Data Core Wave 1
    // Read-only evaluation. Deliberately NOT runIngestionWatchdog(): that
    // sends mail and writes a run record, which must never be a side effect of
    // rendering a page. Alerting is driven separately (the Vercel Cron watchdog route).
    getIngestionHealthList(),
  ]);

  // Pure computations from DB data — no I/O
  const sourceRankings = computeSourceRankings(sourceBenchmarks, publicationLeads);
  const recommendations = generateRecommendations(sourceBenchmarks, publicationLeads);

  return {
    dataSources: [sbp, pbs, twelveData, fred, worldBank, yahoo, news, supabase, resend],
    aiProviders: getProviderHealthSnapshot(),
    weeklyIntelligence,
    cronJobs,
    sourceHealth,
    sourceBenchmarks,
    sourceRankings,
    publicationLeads,
    recommendations,
    syncTriggers,
    canonicalSbpFreshness,
    ingestionHealth,
    generatedAt: new Date().toISOString(),
  };
}
