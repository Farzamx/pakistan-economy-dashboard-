// Pure parsers for the Debt Tracker's official sources. No I/O: scripts/buildDebtTracker.ts reads the files (whose SHA-256 is checked first) and passes
// the extracted text here. Every value is taken exactly as printed; a layout the parsers do not recognise throws, so nothing is guessed or filled.
//
// Sources (all preserved in data/sources/government-debt/, see its manifest):
//   - Ministry of Finance, Annual Debt Review FY-26 (Debt Management Office): instrument and creditor composition, interest expense, external debt
//     servicing, government guarantees, international bonds, fiscal context, and the narrative facts used by the debt timeline.
//   - State Bank of Pakistan, Pakistan's Debt and Liabilities - Summary: the end-of-quarter US dollar exchange rate SBP itself prints under the table.

const num = (t: string) => {
  const v = Number(t.replace(/,/g, ""));
  if (!Number.isFinite(v)) throw new Error(`not a number: "${t}"`);
  return v;
};
const N = String.raw`(-?[\d,]+(?:\.\d+)?)`;
const three = `${N} ${N} ${N}`;

/** Fiscal-year ends the MoF review reports, oldest first: FY-24, FY-25, FY-26 -> 2024-06-30 ... */
export type ThreeYears = readonly [number, number, number];

function lineValues(lines: string[], label: RegExp, from = 0, to = lines.length): ThreeYears {
  const re = new RegExp(`^${label.source} ${three}$`);
  const hits = lines.slice(from, to).map((l) => re.exec(l)).filter((m): m is RegExpExecArray => m !== null);
  if (hits.length !== 1) throw new Error(`MoF review: expected exactly one row ${label} with three values between lines ${from}-${to}, found ${hits.length}`);
  const m = hits[0];
  return [num(m[m.length - 3]), num(m[m.length - 2]), num(m[m.length - 1])];
}

function indexOfLine(lines: string[], re: RegExp, from = 0): number {
  for (let i = from; i < lines.length; i++) if (re.test(lines[i])) return i;
  throw new Error(`MoF review: heading ${re} not found`);
}

export interface MofComposition {
  /** Fiscal years as printed in the table headers, e.g. ["FY-24","FY-25","FY-26"]; values below are in that order. */
  years: readonly [string, string, string];
  /** Domestic debt by instrument, PKR billion ("DOMESTIC DEBT" table, source: SBP). */
  domestic: Record<DomesticInstrument, ThreeYears> & { total: ThreeYears };
  /** External public debt by creditor, USD million, IMF included (source: EAD & SBP). */
  external: Record<ExternalCreditor, ThreeYears> & { total: ThreeYears };
  /** Federal interest expense, PKR billion; federal primary balance (surplus positive) and stock-flow adjustments, PKR billion. */
  interestExpense: ThreeYears;
  primaryBalance: ThreeYears;
  stockFlowAdjustment: ThreeYears;
  /** Federal fiscal deficit, PKR billion (positive = deficit). */
  fiscalDeficit: ThreeYears;
  /** Nominal GDP as used by the MoF review, PKR billion. */
  nominalGdp: ThreeYears;
  /** External public debt servicing, USD million: principal repayments, interest, total (B+C). */
  externalServicing: { principal: ThreeYears; interest: ThreeYears; total: ThreeYears };
  /** Outstanding government guarantees (contingent liabilities, NOT public debt), PKR billion. */
  guarantees: { total: ThreeYears; domesticCurrency: ThreeYears; foreignCurrency: ThreeYears };
  /** Net federal revenue for the latest year only, PKR billion (stated in the narrative). */
  netFederalRevenueLatest: number;
  /** International bonds outstanding, as listed in the review's annex. */
  bonds: { type: string; issue: string; maturity: string; faceValue: number; currency: "USD mn" | "CNY bn"; couponPct: number; years: number }[];
}

export const DOMESTIC_INSTRUMENTS = {
  pibs: /Pakistan Investment Bonds \(PIBs\)/,
  sukuk: /Sukuk\/Bai-Muajjal/,
  tbills: /Market Treasury Bills \(MTBs\)/,
  nss: /Unfunded Debt \(NSS\/Prize Bonds\)/,
  sbpSdrLoan: /SBP Loan to GoP against SDR/,
  fcLoans: /Foreign Currency Loans\*/,
  npcOthers: /Naya Pakistan Certificates\/Others/,
} as const;
export type DomesticInstrument = keyof typeof DOMESTIC_INSTRUMENTS;

export const EXTERNAL_CREDITORS = {
  multilateral: /Multilateral/,
  bilateralCountries: /Bilateral \(Countries\)/,
  bilateralDeposits: /Bilateral \(Deposits\)/,
  bonds: /Euro\/Sukuk Bonds/,
  commercial: /Commercial Loans/,
  npcOthers: /NPCs and others/,
  imf: /IMF/,
} as const;
export type ExternalCreditor = keyof typeof EXTERNAL_CREDITORS;

const MONTHS: Record<string, string> = { Jan: "01", Feb: "02", Mar: "03", Apr: "04", May: "05", Jun: "06", Jul: "07", Aug: "08", Sep: "09", Oct: "10", Nov: "11", Dec: "12" };
/** "05-Dec-17" -> "2017-12-05" (two-digit years in this table are all 20xx). */
export function ddMonYY(s: string): string {
  const m = /^(\d{2})-([A-Z][a-z]{2})-(\d{2})$/.exec(s);
  if (!m || !MONTHS[m[2]]) throw new Error(`not a dd-Mon-yy date: "${s}"`);
  return `20${m[3]}-${MONTHS[m[2]]}-${m[1]}`;
}

export function parseMofComposition(text: string): MofComposition {
  const lines = text.split("\n").map((l) => l.trim());

  // Domestic debt by instrument: the table under "(PKR Billion) FY-24 FY-25 FY-26" that ends with "Total Domestic Debt".
  const domHead = indexOfLine(lines, /^\(PKR Billion\) (FY-\d{2}) (FY-\d{2}) (FY-\d{2})$/);
  const years = /^\(PKR Billion\) (FY-\d{2}) (FY-\d{2}) (FY-\d{2})$/.exec(lines[domHead])!.slice(1, 4) as unknown as readonly [string, string, string];
  const domEnd = indexOfLine(lines, /^Total Domestic Debt /, domHead);
  const domestic = Object.fromEntries(Object.entries(DOMESTIC_INSTRUMENTS).map(([k, re]) => [k, lineValues(lines, re, domHead, domEnd + 1)])) as MofComposition["domestic"];
  domestic.total = lineValues(lines, /Total Domestic Debt/, domEnd, domEnd + 1);

  // External public debt by creditor: the first "(USD Million) FY-24 FY-25 FY-26" table.
  const extHead = indexOfLine(lines, /^\(USD Million\) FY-24 FY-25 FY-26$/);
  if (lines[extHead].split(" ").slice(2).join(" ") !== years.join(" ")) throw new Error("MoF review: external table years differ from the domestic table");
  const extEnd = indexOfLine(lines, /^IMF /, extHead);
  const external = Object.fromEntries(Object.entries(EXTERNAL_CREDITORS).map(([k, re]) => [k, lineValues(lines, re, extHead, extEnd + 1)])) as MofComposition["external"];
  external.total = lineValues(lines, /Total Public External Debt/, extHead, extEnd + 1);

  // "ASSESSMENT OF CHANGE IN DEBT STOCK" chart: primary balance (in parentheses = surplus), interest expense, stock-flow adjustment, one line each.
  const pbLine = indexOfLine(lines, /^\(([\d,]+)\) \(([\d,]+)\) \(([\d,]+)\)$/);
  const pb = /^\(([\d,]+)\) \(([\d,]+)\) \(([\d,]+)\)$/.exec(lines[pbLine])!;
  const ie = new RegExp(`^${three}$`).exec(lines[pbLine + 1]);
  const sfa = [lines[pbLine + 2], lines[pbLine + 3], lines[pbLine + 4]];
  if (!ie || !sfa.every((l) => /^[\d,]+$/.test(l)) || !/^Federal P\.B Interest Expense SFA$/.test(lines[pbLine + 6] ?? "")) throw new Error("MoF review: primary balance / interest / SFA chart not in the expected layout");
  const interestExpense: ThreeYears = [num(ie[1]), num(ie[2]), num(ie[3])];
  const primaryBalance: ThreeYears = [num(pb[1]), num(pb[2]), num(pb[3])];
  const stockFlowAdjustment = sfa.map(num) as unknown as ThreeYears;

  // The narrative must state the same latest interest expense and primary surplus as the chart.
  const flat = text.replace(/\s+/g, " ");
  const narrInterest = /Interest Expense: PKR ([\d,]+) billion, against PKR ([\d,]+) billion/.exec(flat);
  if (!narrInterest || num(narrInterest[1]) !== interestExpense[2] || num(narrInterest[2]) !== interestExpense[1]) throw new Error("MoF review: narrative interest expense disagrees with the chart");
  const narrPb = /primary surplus of PKR ([\d,]+) billion/.exec(flat);
  if (!narrPb || num(narrPb[1]) !== primaryBalance[2]) throw new Error("MoF review: narrative primary surplus disagrees with the chart");

  const fiscalDeficit = lineValues(lines, /Federal Fiscal Deficit/);
  const nominalGdp = lineValues(lines, /Nominal GDP \(PKR Bn\)/);
  const nfr = /net federal revenues increased by a further \d+% YoY to PKR ([\d,]+) billion/.exec(flat);
  if (!nfr) throw new Error("MoF review: net federal revenue sentence not found");

  // External financing flows (USD million): repayment row B is printed with a stray minus sign for FY25 ("-9,728"); |B| + C must equal the total.
  const repay = lineValues(lines, /Repayment \(B\)/).map(Math.abs) as unknown as ThreeYears;
  const interest = lineValues(lines, /Interest Servicing \(C\)/);
  const total = lineValues(lines, /Total Debt Servicing \(B\+C\)/);

  const guarantees = {
    total: lineValues(lines, /Outstanding Guarantees/),
    domesticCurrency: lineValues(lines, /- Domestic Currency/),
    foreignCurrency: lineValues(lines, /- Foreign Currency/),
  };

  const bonds: MofComposition["bonds"] = [];
  for (const l of lines) {
    const b = /^(?:I|II|III|IV|V|VI) (Eurobond|International Sukuk) (\d{2}-[A-Z][a-z]{2}-\d{2}) (\d{2}-[A-Z][a-z]{2}-\d{2}) ([\d,]+) ([\d.]+) (\d+)$/.exec(l);
    if (b) bonds.push({ type: b[1], issue: ddMonYY(b[2]), maturity: ddMonYY(b[3]), faceValue: num(b[4]), currency: "USD mn", couponPct: Number(b[5]), years: Number(b[6]) });
    const p = /^I (Panda Bond) (\d{2}-[A-Z][a-z]{2}-\d{2}) (\d{2}-[A-Z][a-z]{2}-\d{2}) ([\d.]+) ([\d.]+) (\d+)$/.exec(l);
    if (p) bonds.push({ type: p[1], issue: ddMonYY(p[2]), maturity: ddMonYY(p[3]), faceValue: Number(p[4]), currency: "CNY bn", couponPct: Number(p[5]), years: Number(p[6]) });
  }
  const usdBondTotal = /^Total ([\d,]+)$/m.exec(lines.slice(indexOfLine(lines, /^Pakistan International Bond Details$/)).join("\n"));
  if (!usdBondTotal) throw new Error("MoF review: international bond total not found");
  const sumUsd = bonds.filter((b) => b.currency === "USD mn").reduce((a, b) => a + b.faceValue, 0);
  if (sumUsd !== num(usdBondTotal[1])) throw new Error(`MoF review: USD bonds sum to ${sumUsd}, table total ${usdBondTotal[1]}`);

  return {
    years,
    domestic,
    external,
    interestExpense,
    primaryBalance,
    stockFlowAdjustment,
    fiscalDeficit,
    nominalGdp,
    externalServicing: { principal: repay, interest, total },
    guarantees,
    netFederalRevenueLatest: num(nfr[1]),
    bonds,
  };
}

/** SBP Summary.pdf: the five quarter-end dates in the header and the "US Dollar, last day average exchange rates" row printed under the table. */
export function parseSbpFxRow(text: string): { date: string; pkrPerUsd: number }[] {
  const flat = text.replace(/\s+/g, " ");
  const header = /((?:[A-Z][a-z]{2}-\d{2} ){4}[A-Z][a-z]{2}-\d{2})/.exec(flat);
  const row = /US Dollar, last day average exchange rates ([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+)/.exec(flat);
  if (!header || !row) throw new Error("Summary.pdf: quarter header or exchange-rate row not found");
  return header[1].split(" ").map((label, i) => {
    const m = /^([A-Z][a-z]{2})-(\d{2})$/.exec(label)!;
    const month = Number(MONTHS[m[1]]);
    const year = 2000 + Number(m[2]);
    const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return { date: `${year}-${MONTHS[m[1]]}-${last}`, pkrPerUsd: Number(row[i + 1]) };
  });
}

/** Returns the evidence strings that do NOT occur in the source text (whitespace-normalised). Used to prove every timeline event is printed in its source. */
export function missingEvidence(text: string, evidence: readonly string[]): string[] {
  const flat = text.replace(/\s+/g, " ");
  return evidence.filter((e) => !flat.includes(e.replace(/\s+/g, " ")));
}
