// The Debt Tracker's live estimate: a transparent, reproducible model of the public debt stock between official quarterly observations.
//
// Pakistan does not publish its debt stock continuously. SBP publishes it quarterly (end of quarter, with a lag), so any "live" figure is a model.
// This one is deliberately simple and is fully determined by stored official inputs, the model version and the time asked about:
//
//   baseline B       the latest official quarter-end stock (SBP): domestic D0, external excl. IMF E0, IMF M0, and SBP's own quarter-end PKR/USD rate X0
//   trend            the change over the latest official year (same quarter a year earlier to the baseline quarter, so seasonal swings cancel):
//                      domestic, in PKR:                         rD = (D0 - D-1y) / days
//                      external + IMF, in US dollars:            rU = ((E0+M0)/X0 - (E-1y+M-1y)/X-1y) / days
//                    The external trend is measured in dollars so that past exchange-rate moves are not projected forward as borrowing.
//   estimate at t    domestic(t) = D0 + rD * d;  externalUSD(t) = (E0+M0)/X0 + rU * d;  externalPKR(t) = externalUSD(t) * X0;  total = sum
//                    d = days since the end of the baseline quarter (00:00 PKT the next day), capped at HORIZON_DAYS.
//   valuation        external debt is valued at the baseline exchange rate X0: the model makes NO exchange-rate forecast.
//   band             the lowest and highest quarter-on-quarter daily change in gross public debt over the latest four quarters, applied to the same d.
//
// Not modelled (each can move actual debt materially): new or unscheduled borrowing, unscheduled repayments, exchange-rate revaluation, new IMF arrangements,
// restructuring, guarantees being called, cash-balance management (the September 2026 quarter, for example, fell as the government drew down deposits),
// and statistical reclassification. Interest is NOT added on top: interest is part of the fiscal deficit, whose financing is already in the observed trend.
// Adding it again would double-count.

import { latestOfficial, quarterlyObservations, yearEarlier, type QuarterObservation } from "./observations";

export const MODEL_VERSION = "pdt-trend-yoy-1";
/** After this many days the estimate stops moving and is labelled stale until a newer official quarter is loaded. */
export const HORIZON_DAYS = 183;
const DAY_MS = 86_400_000;
const PKT_OFFSET_MS = 5 * 3_600_000;

export interface ModelInputs {
  modelVersion: string;
  baseline: { date: string; domestic: number; externalExclImf: number; imf: number; grossPublic: number; pkrPerUsd: number; status: QuarterObservation["status"] };
  prior: { date: string; domestic: number; externalExclImf: number; imf: number; pkrPerUsd: number } | null;
  /** Quarter-on-quarter daily changes in gross public debt over the latest four quarters (PKR billion per day), oldest first. */
  recentQuarterlyDailyChanges: number[];
  horizonDays: number;
}

export type ModelStatus = "within-horizon" | "horizon-exceeded" | "baseline-only";

export interface Estimate {
  modelVersion: string;
  /** The instant the estimate is for (ms since epoch). */
  at: number;
  /** Instant the baseline stock refers to: end of the baseline quarter (00:00 PKT on the following day). */
  baselineInstant: number;
  daysSinceBaseline: number;
  /** Days actually applied (capped at the horizon, never negative). */
  daysApplied: number;
  status: ModelStatus;
  domesticBn: number;
  externalUsdBn: number;
  externalPkrBn: number;
  totalBn: number;
  totalUsdBn: number;
  /** Model rates, for the client to advance the same formula: PKR billion per day (total, valued at the baseline rate) and USD billion per day. */
  ratePkrBnPerDay: number;
  rateUsdBnPerDay: number;
  domesticRatePkrBnPerDay: number;
  externalRateUsdBnPerDay: number;
  pkrPerUsd: number;
  band: { lowBn: number; highBn: number };
  /** The accrual since the baseline, PKR billion (estimate minus official baseline). */
  accrualBn: number;
}

const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);

/** End of an ISO quarter-end date in Pakistan time: 00:00 PKT on the next day. */
export const endOfDayPkt = (iso: string) => Date.parse(`${iso}T00:00:00Z`) + DAY_MS - PKT_OFFSET_MS;

/** Gathers the stored official inputs. Pure given the generated datasets. */
export function modelInputs(): ModelInputs {
  const b = latestOfficial();
  if (b.pkrPerUsd === null) throw new Error(`no SBP exchange rate printed for the baseline quarter ${b.date}`);
  const p = yearEarlier(b.date);
  const q = quarterlyObservations();
  const i = q.findIndex((x) => x.date === b.date);
  const recent: number[] = [];
  for (let k = Math.max(1, i - 3); k <= i; k++) recent.push((q[k].grossPublic - q[k - 1].grossPublic) / daysBetween(q[k - 1].date, q[k].date));
  return {
    modelVersion: MODEL_VERSION,
    baseline: { date: b.date, domestic: b.domestic, externalExclImf: b.external, imf: b.imf, grossPublic: b.grossPublic, pkrPerUsd: b.pkrPerUsd, status: b.status },
    prior: p && p.pkrPerUsd !== null ? { date: p.date, domestic: p.domestic, externalExclImf: p.external, imf: p.imf, pkrPerUsd: p.pkrPerUsd } : null,
    recentQuarterlyDailyChanges: recent,
    horizonDays: HORIZON_DAYS,
  };
}

/** The model. Pure and deterministic: the same inputs and instant always give the same estimate. */
export function estimate(inputs: ModelInputs, at: number): Estimate {
  const { baseline: b, prior: p } = inputs;
  const baselineInstant = endOfDayPkt(b.date);
  const daysSinceBaseline = (at - baselineInstant) / DAY_MS;
  const daysApplied = Math.min(Math.max(daysSinceBaseline, 0), inputs.horizonDays);
  const status: ModelStatus = !p ? "baseline-only" : daysSinceBaseline > inputs.horizonDays ? "horizon-exceeded" : "within-horizon";

  const extUsd0 = (b.externalExclImf + b.imf) / b.pkrPerUsd;
  let rD = 0;
  let rU = 0;
  if (p) {
    const days = daysBetween(p.date, b.date);
    rD = (b.domestic - p.domestic) / days;
    rU = (extUsd0 - (p.externalExclImf + p.imf) / p.pkrPerUsd) / days;
  }
  const domesticBn = b.domestic + rD * daysApplied;
  const externalUsdBn = extUsd0 + rU * daysApplied;
  const externalPkrBn = externalUsdBn * b.pkrPerUsd;
  // Anchored to SBP's printed gross figure (its components can differ from it by rounding), so the model shows exactly the official value at the baseline.
  const accrualBn = rD * daysApplied + rU * daysApplied * b.pkrPerUsd;
  const totalBn = b.grossPublic + accrualBn;
  const changes = inputs.recentQuarterlyDailyChanges;
  const lo = changes.length ? Math.min(...changes) : 0;
  const hi = changes.length ? Math.max(...changes) : 0;
  return {
    modelVersion: inputs.modelVersion,
    at,
    baselineInstant,
    daysSinceBaseline,
    daysApplied,
    status,
    domesticBn,
    externalUsdBn,
    externalPkrBn,
    totalBn,
    totalUsdBn: totalBn / b.pkrPerUsd,
    ratePkrBnPerDay: rD + rU * b.pkrPerUsd,
    rateUsdBnPerDay: rD / b.pkrPerUsd + rU,
    domesticRatePkrBnPerDay: rD,
    externalRateUsdBnPerDay: rU,
    pkrPerUsd: b.pkrPerUsd,
    band: { lowBn: b.grossPublic + lo * daysApplied, highBn: b.grossPublic + hi * daysApplied },
    accrualBn,
  };
}
