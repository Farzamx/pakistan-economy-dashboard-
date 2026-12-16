// Builds the Debt Tracker supplement (src/data/debtTracker.ts) from the official files already preserved for the government-debt dataset
// (data/sources/government-debt/, verified against that manifest's SHA-256 first) plus the population reference recorded in
// data/sources/debt-tracker/manifest.json. LOCAL AND READ-ONLY: no network, no database, no credentials. Deterministic.
//
//   npx tsx scripts/buildDebtTracker.ts           write src/data/debtTracker.ts
//   npx tsx scripts/buildDebtTracker.ts --check   exit 1 if the committed file differs from a fresh build
//
// What stops the build: a source whose hash differs from its manifest; a table layout the parsers do not recognise; an accounting identity that fails
// (instrument rows vs the domestic total, creditor rows vs the external total, principal + interest vs total servicing, guarantee split vs total, bond
// face values vs the table total); the review's domestic total disagreeing with the government-debt dataset's Ministry of Finance figures; an exchange-rate
// row that does not cover the SBP quarters. Small printed-rounding differences are tolerated and reported, never "fixed".
//
// Importing this module does nothing: main() runs only when the file is the entry point.

import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { extractText, getDocumentProxy } from "unpdf";
import { loadSources, verifyManifest, DEFAULT_SOURCES as GOV_DEBT_SOURCES } from "./buildGovernmentDebt";
import { parseMofComposition, parseSbpFxRow, type ThreeYears } from "@/lib/debt/parsers";
import { MOF_DEBT_REVIEW, SBP_DEBT_QUARTERLY } from "@/data/governmentDebt";

export const DATA_PATH = "src/data/debtTracker.ts";
export const OWN_MANIFEST = "data/sources/debt-tracker/manifest.json";

/** Printed tables round each row independently; a sum may differ from the printed total by this much (PKR billion or USD million). */
export const ROUNDING_TOLERANCE = 2;

interface PopulationRef {
  id: string;
  institution: string;
  title: string;
  url: string;
  sha256: string;
  bytes: number;
  retrievedOn: string;
  stored: false;
  value: number;
  referenceDate: string;
  coverage: string;
  quote: string;
}

const sha256 = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");

async function pdfText(buf: Buffer): Promise<string> {
  const pdf = await getDocumentProxy(new Uint8Array(buf));
  return ((await extractText(pdf, { mergePages: false })).text as string[]).join("\n");
}

/**
 * The creation date the PDF file records about itself ("D:YYYYMMDDHHmmSS+hh'mm'"), as the calendar date in the file's own time zone. SBP does not print a
 * release date, so this is shown as the file's date (it bounds the publication: SBP cannot have published the file before it was made), never as an official
 * publication date. Returns null if the file records none.
 */
export function pdfDocumentDate(creationDate: unknown): string | null {
  const m = typeof creationDate === "string" ? /^D:(\d{4})(\d{2})(\d{2})/.exec(creationDate) : null;
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

async function pdfCreationDate(buf: Buffer): Promise<string | null> {
  const pdf = await getDocumentProxy(new Uint8Array(buf));
  const info = (await pdf.getMetadata()).info as { CreationDate?: unknown };
  return pdfDocumentDate(info.CreationDate);
}

const FY_END = (fy: string) => `20${fy.slice(3, 5)}-06-30`; // "FY-26" -> "2026-06-30"

function sumCheck(label: string, parts: number[], total: number, notes: string[]): void {
  const s = Math.round(parts.reduce((a, b) => a + b, 0) * 10) / 10;
  const d = Math.round((s - total) * 10) / 10;
  if (Math.abs(d) > ROUNDING_TOLERANCE) throw new Error(`${label}: components sum to ${s}, printed total ${total} (difference ${d})`);
  if (d !== 0) notes.push(`${label}: components sum to ${s}, printed total ${total} (printed rounding, ${d > 0 ? "+" : ""}${d})`);
}

export interface DebtTrackerBuild {
  file: string;
  notes: string[];
}

export async function buildDebtTracker(root = "."): Promise<DebtTrackerBuild> {
  const src = loadSources(path.join(root, GOV_DEBT_SOURCES));
  verifyManifest(src);
  const own = JSON.parse(readFileSync(path.join(root, OWN_MANIFEST), "utf8")) as { population: PopulationRef };
  const pop = own.population;
  if (!(pop.value > 100_000_000 && pop.value < 400_000_000) || !pop.quote.includes(pop.value.toLocaleString("en-US"))) {
    throw new Error("population reference: value outside a plausible range or not printed in its quoted source sentence");
  }

  const mofRef = src.manifest.find((f) => f.path === "mof/Annual_Debt_Review_FY26.pdf");
  const sbpRef = src.manifest.find((f) => f.path === "sbp/Summary.pdf");
  if (!mofRef || !sbpRef) throw new Error("government-debt manifest lacks the MoF review or SBP Summary.pdf");
  const mofText = await pdfText(src.read(mofRef.path));
  const sbpText = await pdfText(src.read(sbpRef.path));
  const sbpDocumentDate = await pdfCreationDate(src.read(sbpRef.path));
  if (sbpDocumentDate && sbpDocumentDate > sbpRef.retrievedOn) throw new Error(`SBP Summary.pdf claims a file date ${sbpDocumentDate} after it was retrieved (${sbpRef.retrievedOn})`);

  const c = parseMofComposition(mofText);
  const fx = parseSbpFxRow(sbpText);
  const notes: string[] = [];

  for (let i = 0; i < 3; i++) {
    const y = c.years[i];
    sumCheck(`domestic instruments ${y}`, Object.entries(c.domestic).filter(([k]) => k !== "total").map(([, v]) => v[i]), c.domestic.total[i], notes);
    sumCheck(`external creditors ${y}`, Object.entries(c.external).filter(([k]) => k !== "total").map(([, v]) => v[i]), c.external.total[i], notes);
    sumCheck(`external servicing ${y}`, [c.externalServicing.principal[i], c.externalServicing.interest[i]], c.externalServicing.total[i], notes);
    sumCheck(`guarantees ${y}`, [c.guarantees.domesticCurrency[i], c.guarantees.foreignCurrency[i]], c.guarantees.total[i], notes);
    // Cross-source: the review's domestic total must equal the MoF series already in the government-debt dataset (same document, other chart).
    const mof = MOF_DEBT_REVIEW.find((r) => r[0] === FY_END(y));
    if (!mof) throw new Error(`government-debt dataset has no MoF row for ${FY_END(y)}`);
    if (Math.abs(mof[2] - c.domestic.total[i]) > 1) throw new Error(`${y}: domestic total ${c.domestic.total[i]} vs government-debt dataset ${mof[2]}`);
  }
  for (const r of [...c.interestExpense, ...c.nominalGdp, ...c.fiscalDeficit]) if (!(r > 0 && r < 1_000_000)) throw new Error(`implausible fiscal value ${r}`);

  // The FX row must cover exactly the quarters SBP prints, and those quarters must exist in the government-debt dataset.
  const quarters = new Set(SBP_DEBT_QUARTERLY.map((q) => q[0]));
  for (const f of fx) {
    if (!quarters.has(f.date)) throw new Error(`SBP FX row date ${f.date} is not a quarter in the government-debt dataset`);
    if (!(f.pkrPerUsd > 50 && f.pkrPerUsd < 1000)) throw new Error(`implausible PKR/USD ${f.pkrPerUsd} at ${f.date}`);
  }

  const t = (v: ThreeYears) => JSON.stringify(v);
  const rows = {
    fiscalYearEnds: c.years.map(FY_END),
    domestic: c.domestic,
    external: c.external,
    interestExpense: c.interestExpense,
    primaryBalance: c.primaryBalance,
    stockFlowAdjustment: c.stockFlowAdjustment,
    fiscalDeficit: c.fiscalDeficit,
    nominalGdp: c.nominalGdp,
    externalServicing: c.externalServicing,
    guarantees: c.guarantees,
    netFederalRevenueLatest: c.netFederalRevenueLatest,
    bonds: c.bonds,
    sbpQuarterEndFx: fx,
    population: { value: pop.value, referenceDate: pop.referenceDate, coverage: pop.coverage },
  };
  const rowsSha256 = sha256(JSON.stringify(rows));
  const block = (o: Record<string, ThreeYears>) => `{\n${Object.entries(o).map(([k, v]) => `    ${k}: ${t(v)},`).join("\n")}\n  }`;

  const file = `// GENERATED by scripts/buildDebtTracker.ts from the official files in data/sources/government-debt/ (hash-checked) and the population reference in
// data/sources/debt-tracker/manifest.json. Do not edit by hand: re-run the build. A test rebuilds this file and compares it byte for byte.
//
// Every array is [${c.years.join(", ")}] in that order (fiscal years ending ${rows.fiscalYearEnds.join(", ")}), exactly as the Ministry of Finance's
// Annual Debt Review FY-26 prints it. PKR billion unless stated; external composition and servicing in USD million. A missing figure is absent, never zero.
// Government guarantees are contingent liabilities and are NOT part of public debt; they are kept here only to be shown separately.

export const DEBT_TRACKER_PROVENANCE = {
  mofReview: { institution: ${JSON.stringify(mofRef.institution)}, title: "Annual Debt Review FY-26", url: ${JSON.stringify(mofRef.url)}, sha256: ${JSON.stringify(mofRef.sha256)}, retrievedOn: ${JSON.stringify(mofRef.retrievedOn)} },
  sbpSummary: { institution: ${JSON.stringify(sbpRef.institution)}, title: "Pakistan's Debt and Liabilities - Summary", url: ${JSON.stringify(sbpRef.url)}, sha256: ${JSON.stringify(sbpRef.sha256)}, retrievedOn: ${JSON.stringify(sbpRef.retrievedOn)}, publicationDate: null, documentDate: ${JSON.stringify(sbpDocumentDate)} },
  population: { institution: ${JSON.stringify(pop.institution)}, title: ${JSON.stringify(pop.title)}, url: ${JSON.stringify(pop.url)}, sha256: ${JSON.stringify(pop.sha256)}, retrievedOn: ${JSON.stringify(pop.retrievedOn)} },
  rowsSha256: ${JSON.stringify(rowsSha256)},
} as const;

export const MOF_FISCAL_YEAR_ENDS = ${JSON.stringify(rows.fiscalYearEnds)} as const;

/** Domestic debt by instrument, PKR billion. Source table: "Domestic Debt" (State Bank of Pakistan via MoF). */
export const MOF_DOMESTIC_BY_INSTRUMENT = ${block(c.domestic as unknown as Record<string, ThreeYears>)} as const;

/** External public debt by creditor, USD million, IMF included. Source table: "External Debt" (Economic Affairs Division & SBP via MoF). */
export const MOF_EXTERNAL_BY_CREDITOR = ${block(c.external as unknown as Record<string, ThreeYears>)} as const;

/** Federal fiscal context, PKR billion: interest expense, primary balance (surplus positive), stock-flow adjustments, fiscal deficit, nominal GDP (MoF vintage). */
export const MOF_FISCAL = {
    interestExpense: ${t(c.interestExpense)},
    primaryBalance: ${t(c.primaryBalance)},
    stockFlowAdjustment: ${t(c.stockFlowAdjustment)},
    fiscalDeficit: ${t(c.fiscalDeficit)},
    nominalGdp: ${t(c.nominalGdp)},
    netFederalRevenueLatest: ${c.netFederalRevenueLatest},
} as const;

/** External public debt servicing, USD million (principal repayments B, interest C, total B+C). */
export const MOF_EXTERNAL_SERVICING = ${block(c.externalServicing as unknown as Record<string, ThreeYears>)} as const;

/** Outstanding government guarantees, PKR billion. CONTINGENT LIABILITIES: not included in public debt. */
export const MOF_GUARANTEES = ${block(c.guarantees as unknown as Record<string, ThreeYears>)} as const;

/** International bonds outstanding at end-June 2026, as listed in the review's annex (source: Bloomberg, via MoF). */
export const MOF_INTERNATIONAL_BONDS = ${JSON.stringify(c.bonds, null, 2).replace(/\n/g, "\n")} as const;

/** End-of-quarter PKR per USD as printed by SBP under its debt summary table ("US Dollar, last day average exchange rates"). */
export const SBP_QUARTER_END_FX = ${JSON.stringify(fx)} as const;

/** National population (${pop.coverage}), ${pop.institution}. Reference date ${pop.referenceDate}. */
export const POPULATION_REFERENCE = { value: ${pop.value}, referenceDate: ${JSON.stringify(pop.referenceDate)}, coverage: ${JSON.stringify(pop.coverage)}, quote: ${JSON.stringify(pop.quote)} } as const;
`;
  return { file, notes };
}

async function main(argv: string[]): Promise<number> {
  const { file, notes } = await buildDebtTracker(".");
  for (const n of notes) console.log(`note: ${n}`);
  if (argv.includes("--check")) {
    const current = readFileSync(DATA_PATH, "utf8");
    if (current !== file) {
      console.error(`${DATA_PATH} differs from a fresh build; run npx tsx scripts/buildDebtTracker.ts`);
      return 1;
    }
    console.log(`${DATA_PATH} is up to date`);
    return 0;
  }
  writeFileSync(DATA_PATH, file);
  console.log(`wrote ${DATA_PATH}`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).then((code) => process.exit(code), (e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
