// Post-Release Verification System — production-hardening audit, 2026-07-18.
//
// Root cause this exists to cover: sync_event_actual()'s own
// `WHERE status = 'scheduled'` guard (migration 0027) means a release can
// only transition scheduled -> released ONCE. That guard is exactly right —
// it's what makes a release tamper-evident — but it also means nothing in
// this system previously re-checked a released value against its official
// source after the fact. If any bug ever wrote a wrong or premature
// actual_value, there was no automated way to even notice.
//
// This module re-fetches the official source for every event released
// within the last VERIFICATION_WINDOW_HOURS and compares it against what's
// stored. On a mismatch it:
//   - NEVER writes to economic_events — there is no code path here that can;
//     it only ever calls read-only fetch functions and logDataIntegrityAlert.
//   - Creates/refreshes a data_integrity_alerts row (migration 0041) for a
//     human to review. The released value stays authoritative regardless.
//
// Which events are "recently released" (correction, 2026-12-10): selection is
// by the RELEASE TIME — notification_jobs.created_at, written exactly once by
// the 0007 trigger on the scheduled -> released transition and read through
// the secret-guarded read_recent_release_times (proposed 0065). It used to be
// economic_events.updated_at, which any later edit moves: retitling two
// remittances events released in November/December made them look newly
// released and re-ran the checks against them. If the reader is unavailable
// (0065 not applied, secret missing) the old updated_at selection is used and
// says so in the log; the own-period comparison below keeps that fallback from
// raising false alerts for edited historical releases.
//
// What a release is compared with (same correction): the official value for
// the event's OWN period — its reference_period month (monthly series) or its
// observation date (as-needed / weekly series) — never simply the series'
// latest observation. A month published after the release is not evidence that
// the release was wrong. The period check compares the stored observation with
// the event's reference_period and still rejects data newer than the series'
// publication lag permits; events with no reference_period keep the full
// lag rule against event_date (see checkReleasedPeriod).
//
// Coverage: a genuine value-level re-derivation is implemented for the 10
// series with a single, independently-callable, side-effect-free fetch
// function (the 7 SBP EasyData SYNC_TARGETS + SPI + LSM + FX Reserves).
// trade-balance/exports-release/imports-release share one PBS Excel-parsing
// function that isn't yet factored out into an independent read-only call
// (see syncTradeBalanceFromPbs.ts) — these get a source-health check instead
// of a value diff, honestly reported as such rather than silently skipped.
//
// Runs as a new step in the sync pipeline (syncPipeline.ts), so it benefits
// from the same 15-minute cadence as everything else — no separate schedule
// to maintain.

import { createPublicDataClient } from "@/lib/supabase/publicDataClient";
import { getSbpIndicator, getSbpIndicatorForPeriod, getSbpIndicatorHistory, type SbpPeriodGranularity } from "@/lib/data/sbp";
import { getSpiHistoryFresh, formatSpiWowActual } from "@/lib/data/spi";
import { fetchFxReservesRowFresh } from "@/lib/economicCalendar/automation/syncFxReservesFromSbpExcel";
import { computeLsmYoY } from "@/lib/economicCalendar/automation/lsmSync";
import { SYNC_TARGETS } from "@/lib/economicCalendar/automation/syncFromSbpEasyData";
import { validateObservationPeriod, type PeriodValidationConfig } from "@/lib/economicCalendar/observationPeriodValidator";
import { SERIES_PUBLICATION_META } from "@/lib/economicCalendar/seriesPublicationConfig";
import { logDataIntegrityAlert, type MismatchType } from "@/lib/economicCalendar/dataIntegrityAlerts";

const VERIFICATION_WINDOW_HOURS = 48;

export type VerificationStatus = "match" | "mismatch" | "unverifiable" | "not-implemented";

/** How the events were chosen: by their recorded release time, or (reader unavailable) by updated_at. */
export type ReleaseSelection = "release-time" | "updated-at-fallback";

export interface VerificationEntry {
  eventId: string;
  seriesSlug: string;
  eventDate: string;
  status: VerificationStatus;
  detail: string;
  durationMs: number;
  selection?: ReleaseSelection;
}

export interface ReleasedEventRow {
  id: string;
  event_date: string;
  actual_value: string;
  observation_date: string | null;
  /** First day of the month the event reports on (monthly series, migration 0013); null for others. */
  reference_period: string | null;
  previous_value: string | null;
  updated_at: string;
  economic_event_series: { slug: string } | { slug: string }[];
}

const EVENT_COLUMNS =
  "id, event_date, actual_value, observation_date, reference_period, previous_value, updated_at, economic_event_series!inner(slug)";

function unwrapSlug(series: ReleasedEventRow["economic_event_series"]): string | null {
  const row = Array.isArray(series) ? series[0] : series;
  return row?.slug ?? null;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** "YYYY-MM" of the month `lagMonths` before `eventDate`'s month — the newest period a release on that date may carry. */
function latestPermittedMonth(eventDate: string, lagMonths: number): string {
  const d = new Date(`${eventDate}T00:00:00Z`);
  const total = d.getUTCFullYear() * 12 + d.getUTCMonth() - lagMonths;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
}

/**
 * Period consistency of a released event. Pure.
 *
 *  1. A stored observation_date (or reference_period) that is not a real "YYYY-MM-DD" date is invalid.
 *  2. Monthly series with a reference_period — the event's own, explicitly recorded period:
 *       a. the observation must fall in that month (a stale or wrong period alerts), and
 *       b. publication lag: the observation may not be NEWER than the series' lag permits for the event date (data
 *          released before it could have been published alerts). An older period is not re-judged here: the
 *          reference_period states which month the event reports, and (a) has already checked the data against it.
 *          Re-applying today's lag rule to that would flag every event whose calendar slot was later relabelled
 *          (the 0064 remittances corrections) although the data and its label agree.
 *  3. Every other series (weekly, as-needed, or monthly without a reference_period): the full publication-lag rule
 *     against event_date (validateObservationPeriod), exactly as before.
 */
export function checkReleasedPeriod(
  row: Pick<ReleasedEventRow, "observation_date" | "reference_period" | "event_date">,
  rules: PeriodValidationConfig,
): { valid: true } | { valid: false; reason: string } {
  const obs = row.observation_date;
  if (obs === null) return { valid: true };
  if (!isValidIsoDate(obs)) return { valid: false, reason: `Stored observation_date "${obs}" is not a valid YYYY-MM-DD date.` };

  if (rules.cadence === "monthly" && row.reference_period !== null) {
    const ref = row.reference_period;
    if (!isValidIsoDate(ref)) return { valid: false, reason: `Stored reference_period "${ref}" is not a valid YYYY-MM-DD date.` };
    if (obs.slice(0, 7) !== ref.slice(0, 7)) {
      return { valid: false, reason: `Stored observation_date (${obs}) is not in the event's own reference period (${ref.slice(0, 7)}).` };
    }
    const lagMonths = rules.lagMonths ?? 1;
    const newest = latestPermittedMonth(row.event_date, lagMonths);
    if (obs.slice(0, 7) > newest) {
      return {
        valid: false,
        reason:
          `Stored observation_date (${obs}) is newer than the publication lag permits for event_date ${row.event_date} ` +
          `(lag=${lagMonths}mo: newest permitted period ${newest}).`,
      };
    }
    return { valid: true };
  }

  const lag = validateObservationPeriod(obs, row.event_date, rules);
  if (!lag.valid) {
    return { valid: false, reason: `Stored observation_date (${obs}) is no longer period-valid for event_date ${row.event_date}: ${lag.reason}` };
  }
  return { valid: true };
}

/**
 * The observation the event reports on: its reference_period month for monthly series, its stored observation_date otherwise.
 * Null when neither is known — the caller then compares with the latest observation, as before.
 */
export function ownPeriodOf(
  row: Pick<ReleasedEventRow, "observation_date" | "reference_period">,
  rules: PeriodValidationConfig | undefined,
): { period: string; granularity: SbpPeriodGranularity } | null {
  const monthly = rules?.cadence === "monthly";
  if (monthly && row.reference_period && isValidIsoDate(row.reference_period)) return { period: row.reference_period, granularity: "month" };
  if (row.observation_date && isValidIsoDate(row.observation_date)) {
    return { period: row.observation_date, granularity: monthly ? "month" : "day" };
  }
  return null;
}

type ReverifyResult =
  | { freshValue: string; freshObservationDate: string | null }
  | { unverifiable: string }
  | { missingPeriod: string; latestObservationDate: string | null }
  | null;

async function reverifyValue(event: ReleasedEventRow, seriesSlug: string): Promise<ReverifyResult> {
  const rules = SERIES_PUBLICATION_META[seriesSlug]?.periodValidation;
  const own = ownPeriodOf(event, rules);

  // ── SBP EasyData family (7 series) ────────────────────────────────────────
  // Reads canonical_observations (migration 0050) instead of calling SBP
  // EasyData live — Production Readiness Audit (Phase 6A.3/post-deployment
  // hardening) found this always failed from Vercel/GitHub Actions
  // (Cloudflare-blocked) and silently returned "unverifiable" on every
  // pass. The canonical DB is the same data this verification pass is
  // trying to re-derive from anyway; a 48h re-check window doesn't need
  // sub-daily freshness, only correctness, which canonical_observations
  // already has (see the Phase 6A.3 audit's per-indicator correctness check).
  const target = SYNC_TARGETS[seriesSlug];
  if (target) {
    if (own) {
      let lookup;
      try {
        lookup = await getSbpIndicatorForPeriod(target.indicatorKey, own.period, own.granularity);
      } catch (err) {
        return { unverifiable: `Canonical SBP data unavailable on re-check (${err instanceof Error ? err.message : String(err)}) — cannot verify this pass.` };
      }
      if (lookup.status === "missing") {
        return { missingPeriod: own.granularity === "month" ? own.period.slice(0, 7) : own.period, latestObservationDate: lookup.latestObservationDate };
      }
      return { freshValue: target.format(lookup.kpiValue, event.previous_value), freshObservationDate: lookup.observationDate };
    }
    // No period recorded on the event: compare with the latest observation (the original behaviour).
    const indicator = await getSbpIndicator(target.indicatorKey);
    if (indicator.meta.source !== "SBP EasyData") {
      return { unverifiable: "Canonical SBP data unavailable on re-check — serving fallback, cannot verify this pass." };
    }
    const freshValue = target.format(indicator.kpi.value, event.previous_value);
    return { freshValue, freshObservationDate: indicator.meta.observationDate };
  }

  // ── SPI (dedicated PBS source) ────────────────────────────────────────────
  if (seriesSlug === "spi-weekly-inflation-release") {
    const spi = await getSpiHistoryFresh();
    if (!spi || spi.points.length === 0) {
      return { unverifiable: "Live PBS SPI fetch failed or returned no points on re-check." };
    }
    const point = spi.points.find((p) => p.date === event.event_date);
    if (!point) {
      // PBS's own feed no longer carries this week's point (rolled off the
      // trailing window) — not evidence of a wrong value, just can't re-check.
      return { unverifiable: `PBS SPI feed no longer carries a point for ${event.event_date} (trailing-window feed, not a full archive).` };
    }
    return { freshValue: formatSpiWowActual(point.wowPct), freshObservationDate: point.date };
  }

  // ── LSM (EasyData-derived YoY) ─────────────────────────────────────────────
  if (seriesSlug === "large-scale-manufacturing-lsm-growth") {
    const history = await getSbpIndicatorHistory("lsm");
    if (history.meta.sourceStatus === "fallback") {
      return { unverifiable: "SBP EasyData LSM series is serving a fallback snapshot on re-check." };
    }
    // YoY for the event's own month: the history as it stood when that month was the newest point.
    let points = history.points;
    if (own) {
      const month = own.period.slice(0, 7);
      const cut = points.findLastIndex((p) => p.date.slice(0, 7) === month);
      if (cut === -1) {
        return { missingPeriod: month, latestObservationDate: points[points.length - 1]?.date ?? null };
      }
      points = points.slice(0, cut + 1);
    }
    const computation = computeLsmYoY(points);
    if (!computation.ok) {
      return { unverifiable: `LSM re-check could not compute YoY: ${computation.error}` };
    }
    return { freshValue: computation.actualValue, freshObservationDate: computation.obsDate };
  }

  // ── FX Reserves (SBP Forex_Arch.xlsx) ─────────────────────────────────────
  if (seriesSlug === "sbp-foreign-exchange-reserves") {
    try {
      const row = await fetchFxReservesRowFresh();
      // The re-fetch returns the newest week only. A later week is not this release's observation, so it cannot confirm or contradict it.
      if (event.observation_date && row.weekEndingDate !== event.observation_date) {
        return {
          unverifiable: `Forex_Arch.xlsx now leads with week ending ${row.weekEndingDate}; the released week ${event.observation_date} can no longer be re-checked from it.`,
        };
      }
      return { freshValue: `$${row.netSbpReservesBn.toFixed(1)}B`, freshObservationDate: row.weekEndingDate };
    } catch (err) {
      return { unverifiable: `Forex_Arch.xlsx re-fetch failed: ${err instanceof Error ? err.message : String(err)}` };
    }
  }

  // No independently-callable read-only fetch exists yet for this series
  // (trade-balance/exports-release/imports-release share one PBS Excel
  // parse embedded in syncTradeBalanceFromPbs.ts — see module header).
  return null;
}

interface ReleaseTimeRow {
  economic_event_id: string;
  released_at: string;
}

/**
 * Release times (notification_jobs.created_at) at or after `since`, through the secret-guarded reader (proposed 0065).
 * Null when the reader cannot be used — the caller then falls back to the updated_at selection.
 */
async function readRecentReleaseTimes(supabase: ReturnType<typeof createPublicDataClient>, since: string): Promise<Map<string, string> | null> {
  const internalSecret = process.env.NOTIFICATION_WORKER_SECRET;
  if (!internalSecret) {
    console.warn("[PostReleaseVerification] NOTIFICATION_WORKER_SECRET not configured — selecting releases by updated_at (fallback).");
    return null;
  }
  try {
    const { data, error } = await supabase.rpc("read_recent_release_times", { p_internal_secret: internalSecret, p_since: since });
    if (error) {
      console.warn(`[PostReleaseVerification] read_recent_release_times unavailable (${error.message}) — selecting releases by updated_at (fallback).`);
      return null;
    }
    const times = new Map<string, string>();
    for (const r of (data ?? []) as ReleaseTimeRow[]) times.set(r.economic_event_id, r.released_at);
    return times;
  } catch (err) {
    console.warn(`[PostReleaseVerification] read_recent_release_times threw (${err instanceof Error ? err.message : String(err)}) — selecting releases by updated_at (fallback).`);
    return null;
  }
}

/**
 * Re-verifies every event released within the last VERIFICATION_WINDOW_HOURS
 * against its official source. Read-only against economic_events — the only
 * write this function (or anything it calls) can perform is
 * logDataIntegrityAlert, which never touches economic_events.
 */
export async function verifyRecentReleases(): Promise<VerificationEntry[]> {
  const supabase = createPublicDataClient();
  const windowStart = new Date(Date.now() - VERIFICATION_WINDOW_HOURS * 60 * 60 * 1000).toISOString();

  const releaseTimes = await readRecentReleaseTimes(supabase, windowStart);
  const selection: ReleaseSelection = releaseTimes ? "release-time" : "updated-at-fallback";

  let rows: unknown[] | null;
  let error: { message: string } | null;
  if (releaseTimes) {
    if (releaseTimes.size === 0) return [];
    ({ data: rows, error } = await supabase
      .from("economic_events")
      .select(EVENT_COLUMNS)
      .eq("status", "released")
      .in("id", [...releaseTimes.keys()])
      .neq("economic_event_series.slug", "_verify_test_sync"));
    // Newest release first, by the recorded release time.
    rows?.sort((a, b) =>
      (releaseTimes.get((b as ReleasedEventRow).id) ?? "").localeCompare(releaseTimes.get((a as ReleasedEventRow).id) ?? ""),
    );
  } else {
    ({ data: rows, error } = await supabase
      .from("economic_events")
      .select(EVENT_COLUMNS)
      .eq("status", "released")
      .gte("updated_at", windowStart)
      .neq("economic_event_series.slug", "_verify_test_sync")
      .order("updated_at", { ascending: false }));
  }

  if (error || !rows) {
    console.error(`[PostReleaseVerification] Failed to list recently-released events: ${error?.message ?? "unknown error"}`);
    return [];
  }

  const entries: VerificationEntry[] = [];

  for (const rawRow of rows as ReleasedEventRow[]) {
    const entryMs = Date.now();
    const seriesSlug = unwrapSlug(rawRow.economic_event_series);
    if (!seriesSlug || rawRow.actual_value === null) continue;
    const push = (status: VerificationStatus, detail: string) =>
      entries.push({ eventId: rawRow.id, seriesSlug, eventDate: rawRow.event_date, status, detail, durationMs: Date.now() - entryMs, selection });

    try {
      // Period consistency: the stored observation must belong to the event's own
      // period and respect the series' publication lag (see checkReleasedPeriod).
      const pubMeta = SERIES_PUBLICATION_META[seriesSlug];
      if (rawRow.observation_date && pubMeta?.periodValidation) {
        const periodCheck = checkReleasedPeriod(rawRow, pubMeta.periodValidation);
        if (!periodCheck.valid) {
          await logDataIntegrityAlert({
            economicEventId: rawRow.id,
            seriesSlug,
            eventDate: rawRow.event_date,
            releasedActualValue: rawRow.actual_value,
            releasedObservationDate: rawRow.observation_date,
            mismatchType: "period",
            detail: periodCheck.reason,
          });
          push("mismatch", "Period-consistency check failed — see data_integrity_alerts.");
          continue;
        }
      }

      const result = await reverifyValue(rawRow, seriesSlug);
      if (result === null) {
        push("not-implemented", "No independent read-only re-fetch implemented for this series yet.");
        continue;
      }
      if ("unverifiable" in result) {
        push("unverifiable", result.unverifiable);
        continue;
      }
      if ("missingPeriod" in result) {
        // The official source (live, not a fallback) no longer carries the period this event was released for.
        const detail =
          `Released actual_value "${rawRow.actual_value}" (obs ${rawRow.observation_date ?? "unknown"}) reports ${result.missingPeriod}, ` +
          `but the official source has no observation for that period (latest ${result.latestObservationDate ?? "unknown"}). ` +
          `Requires manual review; the released value has NOT been changed.`;
        await logDataIntegrityAlert({
          economicEventId: rawRow.id,
          seriesSlug,
          eventDate: rawRow.event_date,
          releasedActualValue: rawRow.actual_value,
          releasedObservationDate: rawRow.observation_date,
          freshObservationDate: result.latestObservationDate,
          mismatchType: "observation_date",
          detail,
        });
        push("mismatch", detail);
        continue;
      }

      if (result.freshValue === rawRow.actual_value) {
        push("match", `Fresh source value for the event's own period matches released actual_value (${result.freshValue}).`);
        continue;
      }

      // Genuine mismatch: the released value no longer matches what the
      // official source reports FOR THE SAME PERIOD. This is deliberately NOT
      // written back — sync_event_actual()'s own guard would reject it anyway
      // (the event is no longer 'scheduled'), and a provisional-vs-revised
      // figure is exactly the kind of judgment call that needs a human, not an
      // auto-correct. Log and alert only.
      const mismatchType: MismatchType = "value";
      const detail =
        `Released actual_value "${rawRow.actual_value}" (obs ${rawRow.observation_date ?? "unknown"}) no longer matches ` +
        `the official source's value "${result.freshValue}" for the same period (obs ${result.freshObservationDate ?? "unknown"}). ` +
        `This may be a genuine source revision (common for provisional BoP/GDP data) or a data-integrity issue — ` +
        `requires manual review; the released value has NOT been changed.`;
      await logDataIntegrityAlert({
        economicEventId: rawRow.id,
        seriesSlug,
        eventDate: rawRow.event_date,
        releasedActualValue: rawRow.actual_value,
        releasedObservationDate: rawRow.observation_date,
        freshValue: result.freshValue,
        freshObservationDate: result.freshObservationDate,
        mismatchType,
        detail,
      });
      push("mismatch", detail);
    } catch (err) {
      push("unverifiable", `Verification threw: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return entries;
}
