// Server-side loader for the Forex Intelligence page.
//
// Market history comes from the existing Yahoo Finance helper (fetchYfHistory), which already caches each request for an hour
// in the Next.js Data Cache. This module adds an in-memory memo of the same length so one render (and every render on the same
// instance within the hour) shares one set of upstream calls. No database table, ingestion job or scheduled task is involved,
// and nothing here writes anywhere.
//
// The official State Bank of Pakistan monthly-average USD/PKR comes from the existing canonical-aware SBP history reader and is
// kept as a SEPARATE series: it is an official monthly average, the Yahoo figures are indicative market closes, and the page
// never blends them.

import "server-only";

import { fetchYfHistory, type YfHistoryPoint } from "@/lib/data/yfinance";
import { getSbpIndicatorHistory } from "@/lib/data/sbpServer";
import { dedupeInFlight, getFresh, setCache } from "@/lib/memoryCache";
import { divideSeries, multiplySeries, validateAgainst, type FxPoint } from "@/lib/forex/math";
import { HELPER_SYMBOLS, PAIRS, type HelperId, type PairId, type SourceId } from "@/lib/forex/pairs";

const TTL_MS = 60 * 60 * 1000;
const CACHE_KEY = "forex-dataset:v2"; // v2: closes pass the data-quality gate
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

export interface PairHistory {
  id: PairId;
  /** ~1 year of daily closes (oldest → newest). Empty when unavailable. */
  daily: FxPoint[];
  /** ~10 years of monthly closes, one per month, dated the first of the month (oldest → newest). Empty when unavailable. */
  monthly: FxPoint[];
  /** Why there is no data, when there is none. */
  unavailableReason: string | null;
  /** The data-quality check this pair's closes passed (pairs.ts QualityCheck), and how many were left out. Null when the pair has no check. */
  quality: PairQuality | null;
}

export interface PairQuality {
  /** How each close was checked, e.g. "SAR/PKR × 3.75 (riyal peg) or AED/PKR × 3.6725 (dirham peg), within 1%". */
  method: string;
  /** Closes kept / disagreeing with the reference / with no reference that day — daily and monthly. */
  daily: { kept: number; rejected: number; unverified: number };
  monthly: { kept: number; rejected: number; unverified: number };
}

export interface OfficialUsdPkr {
  /** SBP monthly-average USD/PKR, oldest → newest. */
  points: FxPoint[];
  source: string;
}

export interface ForexDataset {
  /** When this dataset was assembled (ISO timestamp). The page shows each quote's own date as well. */
  fetchedAt: string;
  pairs: PairHistory[];
  official: OfficialUsdPkr | null;
}

/** Six significant figures: enough for JPY/PKR (1.70642) and GBP/PKR (353.128), and keeps the page payload small. */
function round(v: number): number {
  return Number(v.toPrecision(6));
}

function toPoints(raw: YfHistoryPoint[] | null): FxPoint[] {
  if (!raw) return [];
  const byDate = new Map<string, number>();
  for (const p of raw) if (ISO_DAY.test(p.date) && Number.isFinite(p.close) && p.close > 0) byDate.set(p.date, p.close);
  return [...byDate.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([date, value]) => ({ date, value }));
}

/** Monthly closes keyed by month: Yahoo dates them the 1st, and the current month's bar is the latest close so far. */
function monthly(raw: YfHistoryPoint[] | null): FxPoint[] {
  const byMonth = new Map<string, number>();
  for (const p of toPoints(raw)) byMonth.set(p.date.slice(0, 7), p.value);
  return [...byMonth.entries()].map(([m, value]) => ({ date: `${m}-01`, value }));
}

async function safe(symbol: string, range: "1y" | "10y", interval: "1d" | "1mo"): Promise<YfHistoryPoint[] | null> {
  try {
    return await fetchYfHistory(symbol, range, interval);
  } catch {
    return null;
  }
}

async function loadSource(symbol: string): Promise<{ daily: FxPoint[]; monthly: FxPoint[] }> {
  const [d, m] = await Promise.all([safe(symbol, "1y", "1d"), safe(symbol, "10y", "1mo")]);
  return { daily: toPoints(d), monthly: monthly(m) };
}

async function loadOfficial(): Promise<OfficialUsdPkr | null> {
  try {
    const h = await getSbpIndicatorHistory("usdPkr");
    // The static fallback snapshot carries month LABELS, not dates; such points cannot be placed on a time axis and are dropped
    // rather than given invented dates.
    const points = h.points.filter((p) => ISO_DAY.test(p.date) && Number.isFinite(p.value) && p.value > 0).map((p) => ({ date: p.date, value: round(p.value) }));
    if (points.length < 2) return null;
    return { points, source: h.meta?.source ?? "State Bank of Pakistan" };
  } catch {
    return null;
  }
}

async function build(): Promise<ForexDataset> {
  const direct = PAIRS.filter((p) => p.method === "direct" && p.symbol);
  const helpers = Object.entries(HELPER_SYMBOLS) as [HelperId, string][];

  const [loadedDirect, loadedHelpers, official] = await Promise.all([
    Promise.all(direct.map(async (p) => [p.id, await loadSource(p.symbol!)] as const)),
    Promise.all(helpers.map(async ([id, symbol]) => [id, await loadSource(symbol)] as const)),
    loadOfficial(),
  ]);

  const sources = new Map<SourceId, { daily: FxPoint[]; monthly: FxPoint[] }>([...loadedDirect, ...loadedHelpers]);

  // Data-quality gate (pairs.ts QualityCheck), in PAIRS order so a check can use a pair checked before it. The checked series REPLACES the raw one
  // in `sources`, so every derived pair (CNY/PKR, CHF/PKR) is calculated from checked closes only.
  const quality = new Map<PairId, PairQuality>();
  for (const p of PAIRS) {
    const s = sources.get(p.id);
    if (!p.check || !s) continue;
    const refsFor = (key: "daily" | "monthly") =>
      p.check!.references.map((r) =>
        multiplySeries(multiplySeries(sources.get(r.source)?.[key] ?? [], typeof r.times === "number" ? r.times : (sources.get(r.times)?.[key] ?? [])), r.factor ?? 1),
      );
    const d = validateAgainst(s.daily, refsFor("daily"), p.check.tolerance);
    const m = validateAgainst(s.monthly, refsFor("monthly"), p.check.tolerance);
    // A month's close IS its last daily close, so wherever checked daily closes exist (the last year) they give the month-end close directly; this
    // fills months whose monthly bar was left out, with a checked value, never an estimate.
    const byMonth = new Map(m.kept.map((x) => [x.date.slice(0, 7), x.value]));
    for (const x of d.kept) byMonth.set(x.date.slice(0, 7), x.value);
    const mon = [...byMonth.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, value]) => ({ date: `${k}-01`, value }));
    sources.set(p.id, { daily: d.kept, monthly: mon });
    quality.set(p.id, {
      method: `${p.check.references.map((r) => r.label).join(" or ")}, within ${p.check.tolerance * 100}%`,
      daily: { kept: d.kept.length, rejected: d.rejected, unverified: d.unverified },
      monthly: { kept: mon.length, rejected: m.rejected, unverified: m.unverified },
    });
  }

  const pairs: PairHistory[] = PAIRS.map((p) => {
    let daily: FxPoint[] = [];
    let mon: FxPoint[] = [];
    let reason: string | null = null;
    if (p.method === "direct") {
      const s = sources.get(p.id);
      daily = s?.daily ?? [];
      mon = s?.monthly ?? [];
      if (daily.length === 0 && mon.length === 0)
        reason = quality.has(p.id) ? `No ${p.symbol} close passed the consistency check (${quality.get(p.id)!.method}).` : `Yahoo Finance did not return ${p.symbol} history.`;
    } else if (p.derivedFrom) {
      const n = sources.get(p.derivedFrom.numerator);
      const d = sources.get(p.derivedFrom.denominator);
      daily = n && d ? divideSeries(n.daily, d.daily) : [];
      mon = n && d ? divideSeries(n.monthly, d.monthly) : [];
      if (daily.length === 0 && mon.length === 0) reason = `One of the quotes needed to calculate it (${p.derivedFrom.formula}) is unavailable.`;
    }
    return {
      id: p.id,
      daily: daily.map((x) => ({ date: x.date, value: round(x.value) })),
      monthly: mon.map((x) => ({ date: x.date, value: round(x.value) })),
      unavailableReason: reason,
      quality: quality.get(p.id) ?? null,
    };
  });

  return { fetchedAt: new Date().toISOString(), pairs, official };
}

/**
 * Every pair's daily and monthly history plus the official SBP series. Never throws: a pair whose upstream failed comes back
 * with empty arrays and a reason, and the page shows it as unavailable.
 *
 * A failed fetch is NOT memoised when every pair failed, so a transient outage does not stick for the full hour on this instance.
 */
export async function getForexDataset(): Promise<ForexDataset> {
  const cached = getFresh<ForexDataset>(CACHE_KEY, TTL_MS);
  if (cached) return cached.data;
  return dedupeInFlight(CACHE_KEY, async () => {
    const data = await build();
    if (data.pairs.some((p) => p.daily.length > 0 || p.monthly.length > 0)) setCache(CACHE_KEY, data);
    return data;
  });
}
