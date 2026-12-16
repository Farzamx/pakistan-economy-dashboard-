// Derived indicators. Each says what it is computed from; a missing input gives null (shown as "Unavailable"), never zero.
// "Published" values are copied from a source; "PEIC-calculated" values are arithmetic on published values of the same period and definition.

import { fiscalContext, fiscalYearRatios, latestOfficial, population, quarterlyObservations, yearEarlier, type QuarterObservation } from "./observations";

export type Basis = "published" | "peic-calculated";

export interface Indicator {
  id: string;
  label: string;
  value: number | null;
  unit: "PKR" | "PKR billion" | "USD million" | "percent";
  period: string; // ISO date the value refers to
  basis: Basis;
  derivation: string;
  sourceIds: string[];
}

/** Public debt per person: the latest official gross public debt divided by the census population. Not an amount any person owes. */
export function debtPerCapita(q: QuarterObservation = latestOfficial()): Indicator {
  const p = population();
  return {
    id: "debt-per-capita",
    label: "Public debt per person",
    value: p.value > 0 ? (q.grossPublic * 1e9) / p.value : null,
    unit: "PKR",
    period: q.date,
    basis: "peic-calculated",
    derivation: `Gross public debt at ${q.date} (SBP) ÷ population ${p.value.toLocaleString("en-US")} (PBS Census 2023, ${p.coverage}). The population is not projected to ${q.date.slice(0, 4)}, so this overstates the per-person figure slightly.`,
    sourceIds: ["sbp-easydata", "pbs-census-2023"],
  };
}

/** Year-on-year growth of gross public debt (same quarter a year earlier). */
export function yoyGrowth(q: QuarterObservation = latestOfficial()): Indicator {
  const p = yearEarlier(q.date);
  return {
    id: "yoy-growth",
    label: "Annual growth in public debt",
    value: p ? (q.grossPublic / p.grossPublic - 1) * 100 : null,
    unit: "percent",
    period: q.date,
    basis: "peic-calculated",
    derivation: p ? `Gross public debt ${q.date} ÷ ${p.date} − 1 (SBP).` : "No observation a year earlier.",
    sourceIds: ["sbp-easydata"],
  };
}

/** The latest fiscal-year debt-to-GDP ratio as SBP publishes it (gross public debt / nominal GDP). */
export function debtToGdp(): Indicator {
  const r = fiscalYearRatios().at(-1)!;
  return {
    id: "debt-to-gdp",
    label: "Public debt to GDP",
    value: r.grossPublicPct,
    unit: "percent",
    period: r.date,
    basis: "published",
    derivation: `SBP: gross public debt at end-June ÷ nominal GDP for the fiscal year (PKR ${Math.round(r.gdp).toLocaleString("en-US")} bn, PBS revised estimate).${r.mofTotalPct !== null ? ` The Ministry of Finance publishes ${r.mofTotalPct.toFixed(1)}% for the same date, using its own GDP estimate.` : ""}`,
    sourceIds: ["sbp-easydata", "mof-adr-fy26"],
  };
}

export function interestExpense(): Indicator {
  const f = fiscalContext().interestExpense.at(-1)!;
  return { id: "interest", label: "Federal interest expense", value: f.value, unit: "PKR billion", period: f.date, basis: "published", derivation: "Ministry of Finance, Annual Debt Review FY-26 (federal government, fiscal year).", sourceIds: ["mof-adr-fy26"] };
}

/** Interest expense as a share of net federal revenue: both from the same review and fiscal year. */
export function interestToRevenue(): Indicator {
  const f = fiscalContext();
  const ie = f.interestExpense.find((x) => x.date === f.netFederalRevenue.date);
  return {
    id: "interest-to-revenue",
    label: "Interest as a share of net federal revenue",
    value: ie && f.netFederalRevenue.value > 0 ? (ie.value / f.netFederalRevenue.value) * 100 : null,
    unit: "percent",
    period: f.netFederalRevenue.date,
    basis: "peic-calculated",
    derivation: `Federal interest expense ÷ net federal revenue, both FY${f.netFederalRevenue.date.slice(2, 4)} as stated in the MoF review.`,
    sourceIds: ["mof-adr-fy26"],
  };
}

export function externalServicing(): Indicator & { principal: number; interest: number } {
  const s = fiscalContext().externalServicingUsdMn;
  const i = s.total.length - 1;
  return {
    id: "external-servicing",
    label: "External public debt servicing",
    value: s.total[i].value,
    principal: s.principal[i].value,
    interest: s.interest[i].value,
    unit: "USD million",
    period: s.total[i].date,
    basis: "published",
    derivation: "Principal repayments plus interest on external public debt, fiscal year (MoF review annex: Finance Division, SBP, EAD). Includes IMF balance-of-payments flows.",
    sourceIds: ["mof-adr-fy26"],
  };
}

export interface HistoryPoint {
  date: string;
  grossPublic: number;
  domestic: number;
  externalInclImf: number;
  status: QuarterObservation["status"];
  /** Year-on-year growth, percent; null where SBP did not publish the quarter a year earlier. */
  yoyPct: number | null;
}

export function history(): HistoryPoint[] {
  const q = quarterlyObservations();
  const byDate = new Map(q.map((x) => [x.date, x]));
  return q.map((x) => {
    const p = byDate.get(`${Number(x.date.slice(0, 4)) - 1}${x.date.slice(4)}`);
    return { date: x.date, grossPublic: x.grossPublic, domestic: x.domestic, externalInclImf: x.externalInclImf, status: x.status, yoyPct: p ? (x.grossPublic / p.grossPublic - 1) * 100 : null };
  });
}

export const RANGES = ["1y", "3y", "5y", "10y", "all"] as const;
export type Range = (typeof RANGES)[number];
export const isRange = (v: unknown): v is Range => typeof v === "string" && (RANGES as readonly string[]).includes(v);

/** Ranges that actual observations support: a range is offered only if the series starts at or before its start date. */
export function supportedRanges(points: { date: string }[]): Range[] {
  if (points.length < 2) return [];
  const first = points[0].date;
  const last = points[points.length - 1].date;
  const years: Record<Exclude<Range, "all">, number> = { "1y": 1, "3y": 3, "5y": 5, "10y": 10 };
  const out: Range[] = (Object.keys(years) as Exclude<Range, "all">[]).filter((r) => `${Number(last.slice(0, 4)) - years[r]}${last.slice(4)}` >= first);
  return [...out, "all"];
}

export function rangeStart(range: Range, last: string, first: string): string {
  if (range === "all") return first;
  const y = { "1y": 1, "3y": 3, "5y": 5, "10y": 10 }[range];
  return `${Number(last.slice(0, 4)) - y}${last.slice(4)}`;
}

export function sliceRange<T extends { date: string }>(points: T[], range: Range): T[] {
  if (!points.length) return [];
  const start = rangeStart(range, points[points.length - 1].date, points[0].date);
  return points.filter((p) => p.date >= start);
}
