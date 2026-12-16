// Builds the Debt Tracker payloads used by the page (server-rendered) and the members-only API. Everything is serialisable and reproducible: the estimate
// is recomputed from the stored inputs, whose digest is included so any figure can be traced to the exact data and model version that produced it.

import { createHash } from "node:crypto";
import { DEBT_TRACKER_PROVENANCE } from "@/data/debtTracker";
import { GOVERNMENT_DEBT_PROVENANCE } from "@/data/governmentDebt";
import { debtPerCapita, debtToGdp, externalServicing, history, interestExpense, interestToRevenue, sliceRange, supportedRanges, yoyGrowth, type Range } from "./calculations";
import { HEADLINE_COVERAGE, MEASURES } from "./definitions";
import { estimate, HORIZON_DAYS, MODEL_VERSION, modelInputs, type Estimate, type ModelInputs } from "./estimation";
import { domesticComposition, externalComposition, fiscalContext, fiscalYearRatios, latestOfficial, population, quarterlyObservations, SOURCES } from "./observations";
import { DEBT_EVENTS } from "./timeline";
import { validateDebtData } from "./validation";

export interface Freshness {
  baselineDate: string;
  baselineStatus: string;
  retrievedOn: string;
  daysSinceBaseline: number;
  modelStatus: Estimate["status"];
  /** The latest date up to which the live model will advance before it stops and asks for newer official data. */
  horizonEnd: string;
}

export function inputsDigest(inputs: ModelInputs): string {
  return createHash("sha256").update(JSON.stringify(inputs)).digest("hex");
}

export function overview(now: number = Date.now()) {
  const inputs = modelInputs();
  const e = estimate(inputs, now);
  const b = latestOfficial();
  const freshness: Freshness = {
    baselineDate: b.date,
    baselineStatus: b.status,
    retrievedOn: SOURCES["sbp-easydata"].retrievedOn,
    daysSinceBaseline: Math.floor(e.daysSinceBaseline),
    modelStatus: e.status,
    horizonEnd: new Date(e.baselineInstant + HORIZON_DAYS * 86_400_000 - 1).toISOString().slice(0, 10),
  };
  return {
    generatedAt: now,
    model: { version: MODEL_VERSION, horizonDays: HORIZON_DAYS, inputsDigest: inputsDigest(inputs), inputs },
    estimate: e,
    baseline: {
      date: b.date,
      status: b.status,
      grossPublicBn: b.grossPublic,
      domesticBn: b.domestic,
      externalExclImfBn: b.external,
      imfBn: b.imf,
      externalInclImfBn: b.externalInclImf,
      frdlaBn: b.frdla,
      govDepositsBn: b.govDeposits,
      totalDebtLiabilitiesBn: b.totalDebtLiabilities,
      totalExternalDebtLiabilitiesBn: b.totalExternal,
      pkrPerUsd: b.pkrPerUsd,
      source: b.source,
    },
    indicators: { debtToGdp: debtToGdp(), perCapita: debtPerCapita(b), yoy: yoyGrowth(b), interest: interestExpense(), interestToRevenue: interestToRevenue(), externalServicing: externalServicing() },
    freshness,
  };
}

export type DebtOverview = ReturnType<typeof overview>;

export function historyPayload(range: Range) {
  const all = history();
  const ratios = fiscalYearRatios();
  return {
    range,
    supportedRanges: supportedRanges(all),
    quarterly: sliceRange(all, range),
    debtToGdp: sliceRange(ratios.map((r) => ({ date: r.date, sbpGrossPct: r.grossPublicPct, sbpFrdlaPct: r.frdlaPct, mofPct: r.mofTotalPct })), range),
    interestExpense: fiscalContext().interestExpense,
    units: { stocks: "PKR billion, end of quarter", ratios: "percent of nominal GDP, fiscal-year end", interest: "PKR billion, fiscal year" },
    sources: [SOURCES["sbp-easydata"], SOURCES["mof-adr-fy26"]],
  };
}

/** Everything the page renders, in one serialisable object. */
export function trackerPageData(now: number = Date.now()) {
  const ov = overview(now);
  return {
    ...ov,
    history: historyPayload("all"),
    composition: { domestic: [0, 1, 2].map((i) => domesticComposition(i as 0 | 1 | 2)), external: [0, 1, 2].map((i) => externalComposition(i as 0 | 1 | 2)) },
    fiscal: fiscalContext(),
    events: DEBT_EVENTS,
    measures: MEASURES,
    coverage: HEADLINE_COVERAGE,
    population: population(),
    validation: validateDebtData(),
    sources: Object.values(SOURCES),
    quarterCount: quarterlyObservations().length,
    datasetDigests: { governmentDebt: GOVERNMENT_DEBT_PROVENANCE.rowsSha256, debtTracker: DEBT_TRACKER_PROVENANCE.rowsSha256 },
  };
}

export type TrackerPageData = ReturnType<typeof trackerPageData>;
