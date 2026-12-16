// Official observations for the Debt Tracker, assembled from the two generated, hash-checked datasets:
//   src/data/governmentDebt.ts  (SBP quarterly debt stocks, SBP fiscal-year debt-to-GDP, MoF Annual Debt Review totals)
//   src/data/debtTracker.ts     (MoF composition, interest, servicing, guarantees, bonds; SBP quarter-end FX; PBS population)
// Every record carries its source, period and status. Nothing is interpolated, filled or converted here.

import { debtProvenance, debtQuarters, debtRatios, mofReview, type DebtQuarter } from "@/lib/governmentDebt/dataset";
import {
  DEBT_TRACKER_PROVENANCE,
  MOF_DOMESTIC_BY_INSTRUMENT,
  MOF_EXTERNAL_BY_CREDITOR,
  MOF_EXTERNAL_SERVICING,
  MOF_FISCAL,
  MOF_FISCAL_YEAR_ENDS,
  MOF_GUARANTEES,
  MOF_INTERNATIONAL_BONDS,
  POPULATION_REFERENCE,
  SBP_QUARTER_END_FX,
} from "@/data/debtTracker";

export type ObservationStatus = "official" | "official-provisional" | "official-revised";

export interface SourceRef {
  id: "sbp-easydata" | "sbp-summary" | "mof-adr-fy26" | "pbs-census-2023";
  institution: string;
  title: string;
  url: string;
  retrievedOn: string;
  sha256: string;
}

export const SOURCES: Record<SourceRef["id"], SourceRef> = (() => {
  const gov = debtProvenance().sources;
  const easy = gov.find((s) => s.path.startsWith("easydata/"))!;
  return {
    "sbp-easydata": { id: "sbp-easydata", institution: easy.institution, title: "Pakistan's Debt and Liabilities Summary (EasyData TS_GP_BAM_PKDLP_Q)", url: "https://easydata.sbp.org.pk/", retrievedOn: easy.retrievedOn, sha256: easy.sha256 },
    "sbp-summary": { id: "sbp-summary", ...DEBT_TRACKER_PROVENANCE.sbpSummary },
    "mof-adr-fy26": { id: "mof-adr-fy26", ...DEBT_TRACKER_PROVENANCE.mofReview },
    "pbs-census-2023": { id: "pbs-census-2023", ...DEBT_TRACKER_PROVENANCE.population },
  };
})();

export interface QuarterObservation extends DebtQuarter {
  status: ObservationStatus;
  /** External debt including the IMF, PKR billion (SBP II + III). */
  externalInclImf: number;
  /** SBP's own quarter-end PKR per USD, where SBP prints it (latest five quarters); null otherwise. */
  pkrPerUsd: number | null;
  source: SourceRef;
}

const statusOf = (flag: DebtQuarter["flag"]): ObservationStatus => (flag === "P" ? "official-provisional" : flag === "R" ? "official-revised" : "official");
const fxByDate = new Map<string, number>(SBP_QUARTER_END_FX.map((f) => [f.date, f.pkrPerUsd]));

/** SBP quarterly stocks, oldest first (PKR billion, end of quarter). */
export function quarterlyObservations(): QuarterObservation[] {
  return debtQuarters().map((q) => ({
    ...q,
    status: statusOf(q.flag),
    externalInclImf: q.external + q.imf,
    pkrPerUsd: fxByDate.get(q.date) ?? null,
    source: SOURCES["sbp-easydata"],
  }));
}

/** The latest official quarter: the baseline of the live model. */
export function latestOfficial(): QuarterObservation {
  const q = quarterlyObservations();
  return q[q.length - 1];
}

/** The observation exactly one year before `date`, or null when SBP did not publish that quarter. */
export function yearEarlier(date: string): QuarterObservation | null {
  const target = `${Number(date.slice(0, 4)) - 1}${date.slice(4)}`;
  return quarterlyObservations().find((q) => q.date === target) ?? null;
}

export interface FiscalYearRatio {
  date: string;
  grossPublicPct: number;
  frdlaPct: number;
  domesticPct: number;
  gdp: number;
  source: SourceRef;
  /** The MoF figure for the same year where the review reports one (different GDP vintage; never merged with SBP's). */
  mofTotalPct: number | null;
}

export function fiscalYearRatios(): FiscalYearRatio[] {
  const mof = mofReview();
  return debtRatios().map((r) => ({
    date: r.date,
    grossPublicPct: r.grossPublicPct,
    frdlaPct: r.frdlaPct,
    domesticPct: r.domesticPct,
    gdp: r.gdp,
    source: SOURCES["sbp-easydata"],
    mofTotalPct: mof.find((m) => m.date === r.date)?.totalPct ?? null,
  }));
}

export const DOMESTIC_LABELS: Record<Exclude<keyof typeof MOF_DOMESTIC_BY_INSTRUMENT, "total">, string> = {
  pibs: "Pakistan Investment Bonds (PIBs)",
  tbills: "Market Treasury Bills",
  sukuk: "Ijarah Sukuk / Bai-Muajjal",
  nss: "National Savings & prize bonds",
  sbpSdrLoan: "SBP on-lending against SDR",
  fcLoans: "Domestic foreign-currency loans",
  npcOthers: "Naya Pakistan Certificates / other",
};

export const EXTERNAL_LABELS: Record<Exclude<keyof typeof MOF_EXTERNAL_BY_CREDITOR, "total">, string> = {
  multilateral: "Multilateral (World Bank, ADB, AIIB, IsDB…)",
  bilateralCountries: "Bilateral loans",
  bilateralDeposits: "Bilateral deposits",
  imf: "IMF",
  commercial: "Commercial loans",
  bonds: "Eurobonds & international Sukuk",
  npcOthers: "Naya Pakistan Certificates / other",
};

export interface CompositionItem {
  key: string;
  label: string;
  value: number;
  sharePct: number;
}
export interface Composition {
  date: string; // fiscal-year end
  unit: "PKR billion" | "USD million";
  total: number;
  items: CompositionItem[];
  source: SourceRef;
  sourceTable: string;
}

const compose = <K extends string>(rows: Record<K | "total", readonly number[]>, labels: Record<K, string>, i: number, unit: Composition["unit"], table: string): Composition => {
  const total = rows.total[i];
  const items = (Object.keys(labels) as K[])
    .map((k) => ({ key: k, label: labels[k], value: rows[k][i], sharePct: (rows[k][i] / total) * 100 }))
    .sort((a, b) => b.value - a.value);
  return { date: MOF_FISCAL_YEAR_ENDS[i], unit, total, items, source: SOURCES["mof-adr-fy26"], sourceTable: table };
};

/** Domestic debt by instrument for each fiscal year the review reports (index 0..2 = FY24..FY26). */
export const domesticComposition = (i: 0 | 1 | 2 = 2) => compose(MOF_DOMESTIC_BY_INSTRUMENT, DOMESTIC_LABELS, i, "PKR billion", "Domestic Debt (instrument table)");
/** External public debt by creditor (USD million, IMF included). */
export const externalComposition = (i: 0 | 1 | 2 = 2) => compose(MOF_EXTERNAL_BY_CREDITOR, EXTERNAL_LABELS, i, "USD million", "External Debt (creditor table)");

export interface FiscalYearValue {
  date: string;
  value: number;
}
const series = (v: readonly number[]): FiscalYearValue[] => v.map((value, i) => ({ date: MOF_FISCAL_YEAR_ENDS[i], value }));

/** Fiscal context from the MoF review (PKR billion unless stated). */
export function fiscalContext() {
  return {
    interestExpense: series(MOF_FISCAL.interestExpense),
    primaryBalance: series(MOF_FISCAL.primaryBalance),
    fiscalDeficit: series(MOF_FISCAL.fiscalDeficit),
    nominalGdpMof: series(MOF_FISCAL.nominalGdp),
    netFederalRevenue: { date: MOF_FISCAL_YEAR_ENDS[2], value: MOF_FISCAL.netFederalRevenueLatest },
    externalServicingUsdMn: {
      principal: series(MOF_EXTERNAL_SERVICING.principal),
      interest: series(MOF_EXTERNAL_SERVICING.interest),
      total: series(MOF_EXTERNAL_SERVICING.total),
    },
    guarantees: series(MOF_GUARANTEES.total),
    source: SOURCES["mof-adr-fy26"],
  };
}

export const internationalBonds = () => MOF_INTERNATIONAL_BONDS;
export const population = () => ({ ...POPULATION_REFERENCE, source: SOURCES["pbs-census-2023"] });
export const mofTotals = () => mofReview();
