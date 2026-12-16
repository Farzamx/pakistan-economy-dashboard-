// Debt Tracker supplement end to end: a fresh build from the hash-checked official files must equal the committed src/data/debtTracker.ts byte for byte;
// the parsed values are pinned against the review's printed tables; every timeline event's evidence is printed in its source; the build is read-only.

import { readFileSync } from "node:fs";
import path from "node:path";
import { extractText, getDocumentProxy } from "unpdf";
import { beforeAll, describe, expect, it } from "vitest";
import { buildDebtTracker, DATA_PATH, OWN_MANIFEST } from "./buildDebtTracker";
import { DEBT_TRACKER_PROVENANCE, MOF_DOMESTIC_BY_INSTRUMENT, MOF_EXTERNAL_BY_CREDITOR, MOF_EXTERNAL_SERVICING, MOF_FISCAL, MOF_GUARANTEES, MOF_INTERNATIONAL_BONDS, POPULATION_REFERENCE, SBP_QUARTER_END_FX } from "@/data/debtTracker";
import { missingEvidence, parseMofComposition, parseSbpFxRow } from "@/lib/debt/parsers";
import { DEBT_EVENTS } from "@/lib/debt/timeline";

const ROOT = path.resolve(__dirname, "..");
const lf = (s: string) => s.replace(/\r\n/g, "\n");
let built: Awaited<ReturnType<typeof buildDebtTracker>>;
let mofText = "";
let sbpText = "";

async function pdf(rel: string) {
  const doc = await getDocumentProxy(new Uint8Array(readFileSync(path.join(ROOT, "data/sources/government-debt", rel))));
  return ((await extractText(doc, { mergePages: false })).text as string[]).join("\n");
}

beforeAll(async () => {
  built = await buildDebtTracker(ROOT);
  mofText = await pdf("mof/Annual_Debt_Review_FY26.pdf");
  sbpText = await pdf("sbp/Summary.pdf");
}, 180_000);

describe("build", () => {
  it("a fresh build equals the committed dataset", () => {
    expect(lf(readFileSync(path.join(ROOT, DATA_PATH), "utf8"))).toBe(built.file);
  });

  it("reports only printed-rounding differences, each within the tolerance", () => {
    expect(built.notes).toEqual([
      "domestic instruments FY-24: components sum to 47161, printed total 47160 (printed rounding, +1)",
      "external creditors FY-25: components sum to 91794, printed total 91795 (printed rounding, -1)",
      "domestic instruments FY-26: components sum to 59441.2, printed total 59441 (printed rounding, +0.2)",
    ]);
  });

  it("the build script has no network, database or credential access", () => {
    const src = readFileSync(path.join(ROOT, "scripts/buildDebtTracker.ts"), "utf8");
    expect(src).not.toMatch(/\bfetch\(|supabase|process\.env|SERVICE_ROLE|createClient/i);
  });

  it("the population reference records its hash and quotes the exact figure", () => {
    const m = JSON.parse(readFileSync(path.join(ROOT, OWN_MANIFEST), "utf8")).population;
    expect(m.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(m.quote).toContain("241,499,431");
    expect(POPULATION_REFERENCE.value).toBe(241_499_431);
    expect(DEBT_TRACKER_PROVENANCE.population.sha256).toBe(m.sha256);
  });
});

describe("values pinned to the review's printed tables (Annual Debt Review FY-26)", () => {
  it("domestic debt by instrument, PKR billion", () => {
    expect(MOF_DOMESTIC_BY_INSTRUMENT.total).toEqual([47160, 54471, 59441]);
    expect(MOF_DOMESTIC_BY_INSTRUMENT.pibs).toEqual([28026, 35015, 35299.2]);
    expect(MOF_DOMESTIC_BY_INSTRUMENT.tbills).toEqual([10248, 8756, 10928]);
  });
  it("external public debt by creditor, USD million, IMF included", () => {
    expect(MOF_EXTERNAL_BY_CREDITOR.total).toEqual([86525, 91795, 98075]);
    expect(MOF_EXTERNAL_BY_CREDITOR.imf).toEqual([8378, 9268, 11050]);
    expect(MOF_EXTERNAL_BY_CREDITOR.multilateral).toEqual([39498, 43032, 44621]);
  });
  it("interest expense is not debt servicing, and principal + interest = total servicing", () => {
    expect(MOF_FISCAL.interestExpense).toEqual([8160, 8887, 6948]);
    expect(MOF_EXTERNAL_SERVICING.principal).toEqual([3701, 9728, 11189]); // FY25 printed "-9,728": stored as the repayment amount
    for (let i = 0; i < 3; i++) expect(MOF_EXTERNAL_SERVICING.principal[i] + MOF_EXTERNAL_SERVICING.interest[i]).toBe(MOF_EXTERNAL_SERVICING.total[i]);
  });
  it("guarantees are kept separately and reconcile", () => {
    expect(MOF_GUARANTEES.total).toEqual([3387, 4256, 4283]);
  });
  it("international bonds total USD 5,750 million at face value", () => {
    expect(MOF_INTERNATIONAL_BONDS.filter((b) => b.currency === "USD mn").reduce((a, b) => a + b.faceValue, 0)).toBe(5750);
  });
  it("SBP's quarter-end exchange rates", () => {
    expect(SBP_QUARTER_END_FX.at(-1)).toEqual({ date: "2026-09-30", pkrPerUsd: 277.0447 });
    expect(parseSbpFxRow(sbpText)).toEqual(SBP_QUARTER_END_FX);
  });
});

describe("parsers refuse what they do not recognise", () => {
  it("a changed total stops the build instead of being 'fixed'", () => {
    expect(() => parseMofComposition(mofText.replace("Interest Expense: PKR 6,948 billion", "Interest Expense: PKR 6,949 billion"))).toThrow(/narrative interest expense/);
    expect(() => parseMofComposition(mofText.replace("Total 5,750", "Total 5,751"))).toThrow(/USD bonds sum/);
  });
  it("a missing row throws", () => {
    expect(() => parseMofComposition(mofText.replace(/Bilateral \(Deposits\)[^\n]*\n/, ""))).toThrow(/Bilateral \\\(Deposits\\\)/);
  });
  it("an FX row that is not there throws", () => {
    expect(() => parseSbpFxRow(sbpText.replace("US Dollar, last day average exchange rates", "x"))).toThrow(/exchange-rate row/);
  });
});

describe("timeline", () => {
  it("every event's evidence is printed in its source", () => {
    for (const ev of DEBT_EVENTS) {
      const text = ev.sourceId === "mof-adr-fy26" ? mofText : sbpText;
      expect(missingEvidence(text, ev.evidence), ev.id).toEqual([]);
    }
  });
  it("events are dated, sorted and free of commentary words", () => {
    const dates = DEBT_EVENTS.map((e) => e.date);
    expect([...dates].sort()).toEqual(dates);
    for (const e of DEBT_EVENTS) {
      expect(e.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(`${e.title} ${e.detail}`).not.toMatch(/\b(disaster|crisis|reckless|corrupt|failure|blame|because of the government)\b/i);
    }
  });
});
