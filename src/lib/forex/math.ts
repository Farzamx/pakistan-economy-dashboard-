// Pure calculations for the Forex Intelligence page. No I/O, no dates from the clock: every function takes the observations it
// works on, so each result can be checked against a fixture. Nothing here invents a value — a calculation that lacks the data it
// needs returns null and the page says so.

import { CURRENCIES, PAIRS, PAIR_BY_ID, type CurrencyCode, type PairId, type PairMethod } from "@/lib/forex/pairs";

export interface FxPoint {
  /** "YYYY-MM-DD" */
  date: string;
  value: number;
}

// ───────────────────────────── ranges ─────────────────────────────

export type RangeId = "1M" | "3M" | "6M" | "1Y" | "5Y" | "MAX";

export interface RangeSpec {
  id: RangeId;
  label: string;
  /** Months back from the latest observation; null = everything available. */
  months: number | null;
  /** Which history the range is drawn from: ~1 year of daily closes, or ~10 years of monthly closes. */
  resolution: "daily" | "monthly";
}

export const RANGES: readonly RangeSpec[] = [
  { id: "1M", label: "1M", months: 1, resolution: "daily" },
  { id: "3M", label: "3M", months: 3, resolution: "daily" },
  { id: "6M", label: "6M", months: 6, resolution: "daily" },
  { id: "1Y", label: "1Y", months: 12, resolution: "daily" },
  { id: "5Y", label: "5Y", months: 60, resolution: "monthly" },
  { id: "MAX", label: "Max", months: null, resolution: "monthly" },
];

export const RANGE_BY_ID: ReadonlyMap<RangeId, RangeSpec> = new Map(RANGES.map((r) => [r.id, r]));

/** ISO date `months` calendar months before `iso` (day clamped to the target month's length). */
export function monthsBefore(iso: string, months: number): string {
  const y = Number(iso.slice(0, 4));
  const m = Number(iso.slice(5, 7)) - 1;
  const d = Number(iso.slice(8, 10));
  const total = y * 12 + m - months;
  const ty = Math.floor(total / 12);
  const tm = total - ty * 12;
  const last = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate();
  return `${String(ty).padStart(4, "0")}-${String(tm + 1).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}

/**
 * The observations inside a range ending at the series' latest point. The start is the last observation ON OR BEFORE the cut-off
 * date (so "1M" compares with the rate a month ago, not the first rate after it), or the first observation if none precedes it.
 */
export function sliceRange(points: readonly FxPoint[], months: number | null): FxPoint[] {
  if (points.length === 0) return [];
  if (months === null) return points.slice();
  const cutoff = monthsBefore(points[points.length - 1].date, months);
  let start = 0;
  for (let i = 0; i < points.length; i++) {
    if (points[i].date <= cutoff) start = i;
    else break;
  }
  return points.slice(start);
}

/**
 * Whether a history actually covers a range: its first observation must be within ~6% of the range length of the cut-off
 * (a few days for 1M, a quarter for 5Y). A range the data cannot honestly fill is not offered.
 */
export function rangeSupported(points: readonly FxPoint[], months: number | null): boolean {
  if (points.length < 2) return false;
  if (months === null) return true;
  const cutoff = monthsBefore(points[points.length - 1].date, months);
  const slackDays = Math.max(5, Math.round(months * 30.4 * 0.06));
  return daysBetween(points[0].date, cutoff) >= -slackDays;
}

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

// ───────────────────────────── derivation ─────────────────────────────

/** numerator ÷ denominator on every date both series have. Dates present in only one are dropped, never filled. */
export function divideSeries(numerator: readonly FxPoint[], denominator: readonly FxPoint[]): FxPoint[] {
  const den = new Map(denominator.map((p) => [p.date, p.value]));
  const out: FxPoint[] = [];
  for (const p of numerator) {
    const d = den.get(p.date);
    if (d === undefined || !Number.isFinite(d) || d === 0 || !Number.isFinite(p.value)) continue;
    out.push({ date: p.date, value: p.value / d });
  }
  return out;
}

/** a × b on every date both series have (b may be a constant, e.g. an official peg). */
export function multiplySeries(a: readonly FxPoint[], b: readonly FxPoint[] | number): FxPoint[] {
  if (typeof b === "number") return a.filter((p) => Number.isFinite(p.value)).map((p) => ({ date: p.date, value: p.value * b }));
  const m = new Map(b.map((p) => [p.date, p.value]));
  const out: FxPoint[] = [];
  for (const p of a) {
    const v = m.get(p.date);
    if (v === undefined || !Number.isFinite(v) || !Number.isFinite(p.value)) continue;
    out.push({ date: p.date, value: p.value * v });
  }
  return out;
}

export interface ValidationResult {
  kept: FxPoint[];
  /** Closes that disagreed with the reference by more than the tolerance. */
  rejected: number;
  /** Closes with no reference on their date (cannot be verified, so not shown). */
  unverified: number;
}

/**
 * Keeps a close only when it agrees, within `tolerance`, with a reference value on the same date. References are tried in order and the first one
 * with that date decides. Never adjusts or fills a value: a close is either kept as published or left out.
 */
export function validateAgainst(series: readonly FxPoint[], references: readonly (readonly FxPoint[])[], tolerance: number): ValidationResult {
  const maps = references.map((r) => new Map(r.map((p) => [p.date, p.value])));
  const kept: FxPoint[] = [];
  let rejected = 0;
  let unverified = 0;
  for (const p of series) {
    const ref = maps.map((m) => m.get(p.date)).find((v) => v !== undefined && Number.isFinite(v) && v > 0);
    if (ref === undefined) unverified++;
    else if (Math.abs(p.value / ref - 1) <= tolerance) kept.push(p);
    else rejected++;
  }
  return { kept, rejected, unverified };
}

// ───────────────────────────── change ─────────────────────────────

export interface Change {
  from: FxPoint;
  to: FxPoint;
  absolute: number;
  /** Percent, e.g. 1.25 for +1.25 %. */
  percent: number;
}

export function changeOver(points: readonly FxPoint[]): Change | null {
  if (points.length < 2) return null;
  const from = points[0];
  const to = points[points.length - 1];
  if (from.value === 0) return null;
  return { from, to, absolute: to.value - from.value, percent: (to.value / from.value - 1) * 100 };
}

/** The latest observation and the one before it (the "previous period" comparison). */
export function latestTwo(points: readonly FxPoint[]): { latest: FxPoint; previous: FxPoint | null } | null {
  if (points.length === 0) return null;
  return { latest: points[points.length - 1], previous: points.length > 1 ? points[points.length - 2] : null };
}

/**
 * If a currency's price in rupees changes by p %, the rupee's price in that currency changes by (1 / (1 + p/100) − 1) × 100 %.
 * A 10 % rise in USD/PKR is a 9.09 % fall in the rupee against the dollar — not 10 %.
 */
export function inversePercent(percent: number): number {
  return (1 / (1 + percent / 100) - 1) * 100;
}

// ───────────────────────────── indexed ─────────────────────────────

/**
 * Rebases several series to 100 on the first date ALL of them have, so their paths can share one axis. Only dates every series has
 * are kept. Returns null when they share no date.
 */
export function indexSeries(series: Record<string, readonly FxPoint[]>): { base: string; rows: { date: string; values: Record<string, number> }[] } | null {
  const keys = Object.keys(series);
  if (keys.length === 0) return null;
  const maps = keys.map((k) => new Map(series[k].map((p) => [p.date, p.value])));
  const common = series[keys[0]].map((p) => p.date).filter((d) => maps.every((m) => m.has(d)));
  if (common.length === 0) return null;
  const base = common[0];
  const baseValues = maps.map((m) => m.get(base)!);
  if (baseValues.some((v) => v === 0)) return null;
  return {
    base,
    rows: common.map((date) => ({
      date,
      values: Object.fromEntries(keys.map((k, i) => [k, (maps[i].get(date)! / baseValues[i]) * 100])),
    })),
  };
}

// ───────────────────────────── volatility ─────────────────────────────

export const MIN_RETURNS_FOR_VOLATILITY = 15;

/**
 * Annualised volatility, in percent: the sample standard deviation of log returns × √(periods per year).
 * Daily closes use 252 trading days, monthly closes 12. Null with fewer than MIN_RETURNS_FOR_VOLATILITY returns — a standard
 * deviation of a handful of moves is noise, not a measurement.
 */
export function annualisedVolatility(points: readonly FxPoint[], resolution: "daily" | "monthly"): number | null {
  const r: number[] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1].value;
    const b = points[i].value;
    if (a > 0 && b > 0) r.push(Math.log(b / a));
  }
  if (r.length < MIN_RETURNS_FOR_VOLATILITY) return null;
  const mean = r.reduce((s, x) => s + x, 0) / r.length;
  const variance = r.reduce((s, x) => s + (x - mean) ** 2, 0) / (r.length - 1);
  return Math.sqrt(variance) * Math.sqrt(resolution === "daily" ? 252 : 12) * 100;
}

/** Rolling annualised volatility over a trailing window, one value per observation once the window is full. */
export function rollingVolatility(points: readonly FxPoint[], window: number, resolution: "daily" | "monthly"): FxPoint[] {
  const out: FxPoint[] = [];
  for (let i = window; i < points.length; i++) {
    const v = annualisedVolatility(points.slice(i - window, i + 1), resolution);
    if (v !== null) out.push({ date: points[i].date, value: v });
  }
  return out;
}

// ───────────────────────────── converter ─────────────────────────────

export interface Quote {
  /** PKR per one unit of the currency, or the cross rate for a non-PKR pair. */
  value: number;
  date: string;
  method: PairMethod;
}

/** The latest usable quote for every pair, keyed by pair id. A pair with no data is simply absent. */
export type QuoteBook = Partial<Record<PairId, Quote>>;

export type ConversionKind = "same" | "direct" | "inverse" | "cross";

export interface Conversion {
  rate: number;
  result: number;
  kind: ConversionKind;
  /** The pairs that were used, in order. */
  via: PairId[];
  /** The OLDEST date among the quotes used — the conversion is only as fresh as its stalest input. */
  asOf: string | null;
  /** True when any quote used was itself calculated (CNY/PKR, CHF/PKR) or the conversion went through the rupee. */
  derived: boolean;
  /** Plain-language description of how the rate was obtained. */
  explanation: string;
}

function findPair(base: CurrencyCode, quote: CurrencyCode): PairId | null {
  const p = PAIRS.find((x) => x.base === base && x.quote === quote);
  return p ? p.id : null;
}

function pkrPer(book: QuoteBook, c: CurrencyCode): { value: number; quote: Quote; id: PairId } | null {
  if (c === "PKR") return null;
  const id = findPair(c, "PKR");
  const q = id ? book[id] : undefined;
  return id && q ? { value: q.value, quote: q, id } : null;
}

/**
 * Converts `amount` of `from` into `to`, preferring (1) a direct quote for the pair, (2) the inverse of a direct quote for the
 * opposite pair, (3) a cross through the rupee (from→PKR→to). Returns null when no route has data.
 */
export function convert(book: QuoteBook, from: CurrencyCode, to: CurrencyCode, amount: number): Conversion | null {
  if (!Number.isFinite(amount)) return null;
  if (from === to) return { rate: 1, result: amount, kind: "same", via: [], asOf: null, derived: false, explanation: "Same currency." };

  const directId = findPair(from, to);
  const direct = directId ? book[directId] : undefined;
  if (directId && direct) {
    const derived = direct.method === "derived";
    return {
      rate: direct.value,
      result: amount * direct.value,
      kind: "direct",
      via: [directId],
      asOf: direct.date,
      derived,
      explanation: derived
        ? `${CURRENCIES[from].code}/${CURRENCIES[to].code} is a calculated cross rate (${PAIR_BY_ID.get(directId)?.derivedFrom?.formula}).`
        : `Direct ${CURRENCIES[from].code}/${CURRENCIES[to].code} quote.`,
    };
  }

  const inverseId = findPair(to, from);
  const inverse = inverseId ? book[inverseId] : undefined;
  if (inverseId && inverse && inverse.value !== 0) {
    const derived = inverse.method === "derived";
    return {
      rate: 1 / inverse.value,
      result: amount / inverse.value,
      kind: "inverse",
      via: [inverseId],
      asOf: inverse.date,
      derived,
      explanation: `1 ÷ the ${derived ? "calculated" : "direct"} ${CURRENCIES[to].code}/${CURRENCIES[from].code} rate.`,
    };
  }

  const a = pkrPer(book, from);
  const b = pkrPer(book, to);
  if (from === "PKR" || to === "PKR" || !a || !b || b.value === 0) return null;
  const rate = a.value / b.value;
  return {
    rate,
    result: amount * rate,
    kind: "cross",
    via: [a.id, b.id],
    asOf: a.quote.date < b.quote.date ? a.quote.date : b.quote.date,
    derived: true,
    explanation: `Calculated through the rupee: ${from}/PKR ÷ ${to}/PKR.`,
  };
}

// ───────────────────────────── insights ─────────────────────────────

export interface PairPerformance {
  id: PairId;
  /** % change of the currency's price in rupees over the range. Positive = the currency gained against the rupee. */
  percent: number;
  /** % change of the rupee against that currency (inverse). */
  pkrPercent: number;
  volatility: number | null;
  from: FxPoint;
  to: FxPoint;
}

export interface Insights {
  strongest: PairPerformance | null;
  weakest: PairPerformance | null;
  largestMove: PairPerformance | null;
  mostVolatile: PairPerformance | null;
  /** How many currencies the rupee fell against / rose against over the range. */
  pkrWeakerAgainst: number;
  pkrStrongerAgainst: number;
  count: number;
}

export function performance(id: PairId, points: readonly FxPoint[], resolution: "daily" | "monthly"): PairPerformance | null {
  const c = changeOver(points);
  if (!c) return null;
  return { id, percent: c.percent, pkrPercent: inversePercent(c.percent), volatility: annualisedVolatility(points, resolution), from: c.from, to: c.to };
}

/** Rankings across the given performances. With fewer than two currencies there is nothing to rank, so every ranking is null. */
export function computeInsights(perf: readonly PairPerformance[]): Insights {
  const n = perf.length;
  const sorted = [...perf].sort((a, b) => b.percent - a.percent);
  const withVol = perf.filter((p) => p.volatility !== null);
  return {
    strongest: n >= 2 ? sorted[0] : null,
    weakest: n >= 2 ? sorted[n - 1] : null,
    largestMove: n >= 1 ? [...perf].sort((a, b) => Math.abs(b.percent) - Math.abs(a.percent))[0] : null,
    mostVolatile: withVol.length >= 2 ? [...withVol].sort((a, b) => (b.volatility ?? 0) - (a.volatility ?? 0))[0] : null,
    pkrWeakerAgainst: perf.filter((p) => p.percent > 0).length,
    pkrStrongerAgainst: perf.filter((p) => p.percent < 0).length,
    count: n,
  };
}

// ───────────────────────────── formatting ─────────────────────────────

/** "+1.23%" / "−0.45%" with a real minus sign. */
export function formatSignedPercent(v: number, decimals = 2): string {
  const s = Math.abs(v).toFixed(decimals);
  if (Number(s) === 0) return `0.${"0".repeat(decimals)}%`;
  return `${v > 0 ? "+" : "−"}${s}%`;
}

export function formatRate(v: number, decimals: number): string {
  return v.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

export function formatSignedRate(v: number, decimals: number): string {
  const s = formatRate(Math.abs(v), decimals);
  if (Number(Math.abs(v).toFixed(decimals)) === 0) return formatRate(0, decimals);
  return `${v > 0 ? "+" : "−"}${s}`;
}
