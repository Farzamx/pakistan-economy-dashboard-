// SBP runner planning (Phase 6): which series to check for publication, how fast to ask SBP, and when to stop asking.
//
// REQUEST BUDGET. Measured 2026-12-12 from the ingestion laptop: after ~28 requests in a few minutes SBP's Cloudflare
// edge began answering 403 to EVERY request, including ones that had just succeeded (docs/sbp-easydata-runner.md). The
// runner therefore:
//   - asks SBP only about series that can have news (in their publication window, as-needed series, or not checked for
//     CHECK_REFRESH_HOURS), at most one /meta request per series per run, spaced by the gate's minimum interval;
//   - fetches /data in a targeted run only for series whose published period is ahead of the ledger (recovery);
//   - stops sending ANY request for the rest of the run after the first 403/429 (circuit breaker), recording the
//     remaining series as not checked rather than hammering an edge that has already refused us.
// No proxying, header rotation or other technique to get around the edge is used or intended: a block is reported as
// source-unavailable and retried on a later run.

import { evaluateFreshness, type FreshnessState } from "@/lib/freshness/freshnessEngine";
import { getSeriesDefinition } from "@/lib/freshness/seriesRegistry";
import type { PublicationRecord } from "@/lib/sourcePublication/publicationStatus";
import { classifySbpMetaResponse, classifyTransportFailure, type SourceCheckResult } from "@/lib/sourcePublication/sbpMeta";
import type { RegistryResult, SourceCheckRecordInput, SourceCheckRecordResult } from "@/lib/sourcePublication/registryStore";

export const SBP_SOURCE_NAME = "sbp-easydata";
/** A series not checked successfully for this long is re-checked even outside its publication window. */
export const CHECK_REFRESH_HOURS = 20;
/** Minimum spacing between SBP requests in a targeted run. */
export const TARGETED_REQUEST_SPACING_MS = 2_500;

export class SourceBlockedError extends Error {
  constructor(readonly reason: string) {
    super(`not requested: SBP refused an earlier request in this run (${reason}); no further requests are sent this run`);
    this.name = "SourceBlockedError";
  }
}

/** Serialises SBP requests with a minimum spacing and carries the run's circuit breaker. */
export class SourceRequestGate {
  private last = -Infinity;
  private chain: Promise<void> = Promise.resolve();
  private blockedReason: string | null = null;
  requests = 0;

  constructor(
    private readonly minSpacingMs: number,
    private readonly sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
    private readonly now: () => number = Date.now,
  ) {}

  get blocked(): string | null {
    return this.blockedReason;
  }

  /** Opens the breaker: every later request in this run is refused without touching the network. */
  trip(reason: string): void {
    if (!this.blockedReason) this.blockedReason = reason;
  }

  /** Runs one request through the gate. Throws SourceBlockedError without calling `fn` once the breaker is open. */
  async run<T>(fn: () => Promise<T>): Promise<T> {
    const turn = this.chain.then(async () => {
      if (this.blockedReason) throw new SourceBlockedError(this.blockedReason);
      const wait = this.last + this.minSpacingMs - this.now();
      if (wait > 0) await this.sleep(wait);
      if (this.blockedReason) throw new SourceBlockedError(this.blockedReason);
      this.last = this.now();
      this.requests++;
    });
    // The next caller waits for this one's slot, not for its whole request: spacing applies to request starts.
    this.chain = turn.catch(() => undefined);
    await turn;
    return fn();
  }
}

/** True for an error that means SBP's edge refused the request (HTTP 403/429), as thrown by fetchSbpSeries. */
export function isEdgeRefusal(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /\breturned (403|429)\b/.test(msg);
}

export interface RunnerSeries {
  label: string;
  indicatorKey: string;
  seriesKey: string;
}

export interface CheckTarget extends RunnerSeries {
  reason: string;
  engineState: FreshnessState | null;
  /**
   * When the registry last recorded a check of this series (any outcome), or null when it never has. This is the persistent
   * rotation state: it lives in source_publication_status, so it survives across runs and hosts with no extra storage.
   */
  lastCheckedAt?: string | null;
}

function hoursSince(iso: string | null | undefined, now: Date): number {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? (now.getTime() - t) / 3_600_000 : Infinity;
}

/** The freshness engine's verdict for the ledger's latest period, without source evidence. Null when it cannot judge. */
export function ledgerEngineState(indicatorKey: string, ledgerLatest: string | null, now: Date): FreshnessState | null {
  const def = getSeriesDefinition(indicatorKey);
  if (!def || !ledgerLatest) return null;
  return evaluateFreshness({ observationPeriod: ledgerLatest, value: null, releaseDate: null, sourceUpdatedAt: null, fetchedAt: null, vintage: null }, def, { now }).state;
}

/**
 * The rotation key for a recorded check time: the value itself when it is a parseable instant not in the future, otherwise
 * null (= "never checked", the oldest possible). A missing, malformed or future timestamp therefore makes a series MORE likely
 * to be checked this run, never starves it; the check then records a sane database-clock time that heals the record.
 */
function usableCheckTime(iso: string | null | undefined, now: Date): string | null {
  const ms = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(ms) && ms <= now.getTime() ? iso! : null;
}

/** Series worth one /meta request in a targeted run, with the reason. Everything else costs nothing this run. */
export function selectTargetedChecks(
  series: RunnerSeries[],
  ledgerLatest: Map<string, string | null>,
  records: Map<string, PublicationRecord>,
  now: Date,
): CheckTarget[] {
  const out: CheckTarget[] = [];
  for (const s of series) {
    const latest = ledgerLatest.get(s.indicatorKey) ?? null;
    const engineState = ledgerEngineState(s.indicatorKey, latest, now);
    const record = records.get(s.indicatorKey);
    const cadence = getSeriesDefinition(s.indicatorKey)?.cadence;
    let reason: string | null = null;
    if (!record) reason = "never checked";
    else if (record.publishedPeriod && (!latest || latest < record.publishedPeriod)) reason = "published period not yet in the ledger";
    else if (cadence === "as-needed") reason = "as-needed series (can publish on any day)";
    else if (engineState && engineState !== "current" && engineState !== "market-closed") reason = `in its publication window (${engineState})`;
    else if (!record.lastSuccessfulCheckAt) reason = "never checked successfully";
    else if (hoursSince(record.lastSuccessfulCheckAt, now) >= CHECK_REFRESH_HOURS) reason = `not checked successfully for ${CHECK_REFRESH_HOURS}+ h`;
    if (reason) out.push({ ...s, reason, engineState, lastCheckedAt: usableCheckTime(record?.lastCheckedAt, now) });
  }
  return out;
}

/**
 * At most this many series are checked per targeted run. Each costs one /meta request plus, when SBP published something
 * new, one /data request with up to MAX_RETRIES retries on transient errors: worst case 6 x (1 + 3) = 24 requests, below the
 * ~28-request burst that got SBP's edge to block this host on 12 Dec. Typical runs check far fewer.
 */
export const MAX_TARGETED_CHECKS_PER_RUN = 6;

function targetPriority(t: CheckTarget): number {
  if (t.reason === "published period not yet in the ledger") return 0; // known missing data first
  if (t.reason.startsWith("in its publication window")) return 1;
  if (t.reason.startsWith("as-needed")) return 2;
  if (t.reason === "never checked") return 3;
  return 4; // routine re-checks
}

/**
 * Of the MAX_TARGETED_CHECKS_PER_RUN slots, this many are reserved for ROTATION: the series whose last recorded check is
 * oldest (never checked = oldest), whatever their reason. Before 18 Dec 2026 the cap was filled strictly by priority, and
 * the six series that are permanently "in their publication window" or "as-needed" took every slot of every run: a
 * simulation on Production's registry (and runs #22/#23) showed 16 of 22 series were never re-checked. With 3 rotation
 * slots every eligible series is checked at least once every ceil(22 / 3) = 8 runs (two days at four runs a day), while
 * known-missing data and series in their window keep the other slots.
 */
export const ROTATION_SLOTS_PER_RUN = 3;

/** Milliseconds since epoch of the last recorded check; -Infinity for never (or unparseable), so it sorts as the oldest. */
function lastCheckedMs(t: CheckTarget): number {
  const ms = t.lastCheckedAt ? Date.parse(t.lastCheckedAt) : NaN;
  return Number.isFinite(ms) ? ms : -Infinity;
}

/**
 * Splits the targets into this run's checks (at most `max`) and the deferred rest. Deferred series are NOT requested and NOT
 * recorded — nothing is said about them — and are picked up by a later run. Order of filling:
 *   1. every "published period not yet in the ledger" target (known missing data, needs recovery), oldest check first;
 *   2. "publication window" / "as-needed" targets up to `max - rotationSlots` selections, by priority then oldest check;
 *   3. the remaining slots to the OLDEST-checked targets of any reason (rotation), so no eligible series can be starved.
 * Ties keep the series order, so the selection is deterministic.
 */
export function capTargets(
  targets: CheckTarget[],
  max = MAX_TARGETED_CHECKS_PER_RUN,
  rotationSlots = ROTATION_SLOTS_PER_RUN,
): { selected: CheckTarget[]; deferred: CheckTarget[] } {
  const indexed = targets.map((t, i) => ({ t, i, p: targetPriority(t), age: lastCheckedMs(t) }));
  type Item = (typeof indexed)[number];
  const byPriorityThenAge = (a: Item, b: Item) => a.p - b.p || a.age - b.age || a.i - b.i;
  const byAgeThenPriority = (a: Item, b: Item) => a.age - b.age || a.p - b.p || a.i - b.i;

  const chosen = new Set<Item>();
  const take = (items: Item[], limit: number) => {
    for (const x of items) {
      if (chosen.size >= limit) break;
      chosen.add(x);
    }
  };
  take(indexed.filter((x) => x.p === 0).sort(byPriorityThenAge), max);
  const priorityLimit = Math.max(chosen.size, max - Math.max(0, rotationSlots));
  take(indexed.filter((x) => !chosen.has(x) && (x.p === 1 || x.p === 2)).sort(byPriorityThenAge), priorityLimit);
  take(indexed.filter((x) => !chosen.has(x)).sort(byAgeThenPriority), max);

  const selected = indexed.filter((x) => chosen.has(x)).sort(byPriorityThenAge).map((x) => x.t);
  const deferred = indexed.filter((x) => !chosen.has(x)).sort(byPriorityThenAge).map((x) => x.t);
  return { selected, deferred };
}

export interface PublicationCheckResult {
  series: RunnerSeries;
  check: SourceCheckResult;
  /** null when the registry is not deployed; otherwise what the registry recorded. */
  recorded: SourceCheckRecordResult | null;
  registryNote?: string;
}

export interface PublicationCheckDeps {
  gate: SourceRequestGate;
  fetchMeta: (seriesKey: string) => Promise<{ status: number; body: string }>;
  record: (input: SourceCheckRecordInput) => Promise<RegistryResult<SourceCheckRecordResult>>;
  today: string;
}

/** One /meta check per target, through the gate, each recorded in the registry. Never throws for a source failure. */
export async function runPublicationChecks(targets: RunnerSeries[], deps: PublicationCheckDeps): Promise<PublicationCheckResult[]> {
  const results: PublicationCheckResult[] = [];
  for (const s of targets) {
    let check: SourceCheckResult;
    try {
      const res = await deps.gate.run(() => deps.fetchMeta(s.seriesKey));
      check = classifySbpMetaResponse(res.status, res.body, deps.today);
    } catch (err) {
      check = err instanceof SourceBlockedError
        ? { outcome: "source-unavailable", publishedPeriod: null, sourceRefreshedOn: null, error: err.message, stopRequests: true }
        : classifyTransportFailure(err);
    }
    if (check.stopRequests) deps.gate.trip(check.error ?? "edge refusal");
    let recorded: SourceCheckRecordResult | null = null;
    let registryNote: string | undefined;
    try {
      const r = await deps.record({
        indicatorKey: s.indicatorKey,
        sourceName: SBP_SOURCE_NAME,
        sourceSeriesKey: s.seriesKey,
        outcome: check.outcome,
        publishedPeriod: check.publishedPeriod,
        sourceRefreshedOn: check.sourceRefreshedOn,
        evidenceMethod: check.outcome === "ok" ? "meta" : null,
        error: check.error,
      });
      if (r.available) recorded = r.value;
      else registryNote = r.reason;
    } catch (err) {
      registryNote = err instanceof Error ? err.message : String(err);
    }
    results.push({ series: s, check, recorded, registryNote });
  }
  return results;
}

/** Targeted recovery: series whose source-published period is ahead of the ledger. */
export function recoveryTargets(checks: PublicationCheckResult[], records: Map<string, PublicationRecord>, ledgerLatest: Map<string, string | null>): RunnerSeries[] {
  const out = new Map<string, RunnerSeries>();
  for (const c of checks) {
    const published = c.check.outcome === "ok" ? c.check.publishedPeriod : (records.get(c.series.indicatorKey)?.publishedPeriod ?? null);
    const latest = ledgerLatest.get(c.series.indicatorKey) ?? null;
    if (published && (!latest || latest < published)) out.set(c.series.indicatorKey, c.series);
  }
  return [...out.values()];
}
