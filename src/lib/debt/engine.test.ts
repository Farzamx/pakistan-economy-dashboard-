// The Debt Tracker engine: definitions, the live model (reproducibility, baseline identity, horizon, FX handling, client/server agreement), derived
// indicators, ranges, formatting and validation of incoming observations.

import { describe, expect, it } from "vitest";
import { SBP_DEBT_QUARTERLY } from "@/data/governmentDebt";
import { debtPerCapita, debtToGdp, externalServicing, history, interestExpense, interestToRevenue, isRange, rangeStart, sliceRange, supportedRanges, yoyGrowth } from "./calculations";
import { HEADLINE_COVERAGE, headlineMeasure, MEASURES } from "./definitions";
import { endOfDayPkt, estimate, HORIZON_DAYS, MODEL_VERSION, modelInputs, type ModelInputs } from "./estimation";
import { billions, dayLabel, fiscalYear, fullDigits, pct, pktTimestamp, UNAVAILABLE } from "./format";
import { advance } from "./live";
import { domesticComposition, externalComposition, latestOfficial, quarterlyObservations } from "./observations";
import { inputsDigest, overview } from "./overview";
import { validateDebtData, validateIncoming } from "./validation";

const DAY = 86_400_000;
const inputs = modelInputs();
const base = endOfDayPkt(inputs.baseline.date);

describe("definitions", () => {
  it("exactly one headline measure: gross public debt", () => {
    expect(headlineMeasure().id).toBe("grossPublicDebt");
  });
  it("total debt and liabilities, total external debt and guarantees are never part of public debt", () => {
    for (const id of ["totalDebtLiabilities", "totalExternalDebtLiabilities", "guarantees"]) expect(MEASURES.find((m) => m.id === id)!.partOfPublicDebt).toBe(false);
    expect(HEADLINE_COVERAGE.excludes.join(" ")).toMatch(/guarantees/i);
  });
});

describe("official baseline", () => {
  it("is SBP's latest quarter, with its provisional flag", () => {
    const last = SBP_DEBT_QUARTERLY.at(-1)!;
    const b = latestOfficial();
    expect(b.date).toBe(last[0]);
    expect(b.grossPublic).toBe(last[4]);
    expect(b.status).toBe("official-provisional");
    expect(b.pkrPerUsd).toBe(277.0447);
  });
  it("domestic + external + IMF = gross public debt within SBP's rounding, every quarter", () => {
    for (const q of quarterlyObservations()) expect(Math.abs(q.domestic + q.external + q.imf - q.grossPublic)).toBeLessThan(0.151);
  });
});

describe("live model", () => {
  it("equals the official figure at the baseline instant and before it", () => {
    for (const t of [base, base - 30 * DAY]) {
      const e = estimate(inputs, t);
      expect(e.totalBn).toBeCloseTo(inputs.baseline.grossPublic, 6);
      expect(e.daysApplied).toBe(0);
    }
  });
  it("is reproducible: same inputs and instant give the same estimate and digest", () => {
    const t = base + 40 * DAY;
    expect(estimate(inputs, t)).toEqual(estimate(structuredClone(inputs), t));
    expect(inputsDigest(inputs)).toBe(inputsDigest(structuredClone(inputs)));
    expect(inputsDigest({ ...inputs, horizonDays: 1 })).not.toBe(inputsDigest(inputs));
  });
  it("rates come from the official year: domestic in PKR, external in USD", () => {
    const p = inputs.prior!;
    const days = (Date.parse(inputs.baseline.date) - Date.parse(p.date)) / DAY;
    const e = estimate(inputs, base + DAY);
    expect(e.domesticRatePkrBnPerDay).toBeCloseTo((inputs.baseline.domestic - p.domestic) / days, 9);
    const usd0 = (inputs.baseline.externalExclImf + inputs.baseline.imf) / inputs.baseline.pkrPerUsd;
    const usdP = (p.externalExclImf + p.imf) / p.pkrPerUsd;
    expect(e.externalRateUsdBnPerDay).toBeCloseTo((usd0 - usdP) / days, 9);
  });
  it("values external debt at the baseline exchange rate (no FX forecast)", () => {
    const e = estimate(inputs, base + 50 * DAY);
    expect(e.externalPkrBn / e.externalUsdBn).toBeCloseTo(inputs.baseline.pkrPerUsd, 9);
  });
  it("a different FX rate at the prior date changes the USD trend, not the baseline", () => {
    const alt: ModelInputs = { ...inputs, prior: { ...inputs.prior!, pkrPerUsd: inputs.prior!.pkrPerUsd * 1.1 } };
    expect(estimate(alt, base).totalBn).toBeCloseTo(inputs.baseline.grossPublic, 6);
    expect(estimate(alt, base + 10 * DAY).externalRateUsdBnPerDay).not.toBeCloseTo(estimate(inputs, base + 10 * DAY).externalRateUsdBnPerDay, 6);
  });
  it("stops at the horizon and says so", () => {
    const a = estimate(inputs, base + HORIZON_DAYS * DAY);
    const b = estimate(inputs, base + (HORIZON_DAYS + 90) * DAY);
    expect(b.status).toBe("horizon-exceeded");
    expect(b.totalBn).toBeCloseTo(a.totalBn, 6);
  });
  it("with no observation a year earlier, shows the official baseline only", () => {
    const e = estimate({ ...inputs, prior: null }, base + 60 * DAY);
    expect(e.status).toBe("baseline-only");
    expect(e.totalBn).toBeCloseTo(inputs.baseline.grossPublic, 6);
    expect(e.ratePkrBnPerDay).toBe(0);
  });
  it("the band brackets the estimate's starting point and widens with time", () => {
    const e1 = estimate(inputs, base + 10 * DAY);
    const e2 = estimate(inputs, base + 60 * DAY);
    expect(e2.band.highBn - e2.band.lowBn).toBeGreaterThan(e1.band.highBn - e1.band.lowBn);
    expect(e2.band.lowBn).toBeLessThanOrEqual(e2.totalBn);
    expect(e2.band.highBn).toBeGreaterThanOrEqual(e2.totalBn);
  });
  it("the browser's advance() reproduces the server estimate at any later instant (PKR and USD)", () => {
    const at = base + 20 * DAY;
    const s = estimate(inputs, at);
    const snap = { ...s, horizonDays: HORIZON_DAYS };
    for (const later of [at + 1000, at + 3 * DAY, base + (HORIZON_DAYS + 5) * DAY]) {
      const server = estimate(inputs, later);
      expect(advance(snap, later, "PKR") / 1e9).toBeCloseTo(server.totalBn, 4);
      expect(advance(snap, later, "USD") / 1e9).toBeCloseTo(server.totalUsdBn, 6);
    }
    expect(advance(snap, at - 5000, "PKR") / 1e9).toBeCloseTo(s.totalBn, 6); // never runs backwards before its own snapshot
  });
  it("model version is recorded", () => {
    expect(estimate(inputs, base).modelVersion).toBe(MODEL_VERSION);
  });
});

describe("indicators", () => {
  it("debt per person uses the census population and never claims personal liability", () => {
    const d = debtPerCapita();
    expect(d.value).toBeCloseTo((latestOfficial().grossPublic * 1e9) / 241_499_431, 3);
    expect(d.basis).toBe("peic-calculated");
  });
  it("year-on-year growth compares the same quarter", () => {
    const y = yoyGrowth();
    const b = latestOfficial();
    const p = quarterlyObservations().find((q) => q.date === `${Number(b.date.slice(0, 4)) - 1}${b.date.slice(4)}`)!;
    expect(y.value).toBeCloseTo((b.grossPublic / p.grossPublic - 1) * 100, 9);
  });
  it("debt-to-GDP is SBP's published ratio for the latest fiscal year", () => {
    const d = debtToGdp();
    expect(d.basis).toBe("published");
    expect(d.period).toBe("2026-06-30");
    expect(d.value).toBeCloseTo(68.5876, 3);
  });
  it("interest expense, interest-to-revenue and external servicing", () => {
    expect(interestExpense().value).toBe(6948);
    expect(interestToRevenue().value).toBeCloseTo((6948 / 10520) * 100, 9);
    const s = externalServicing();
    expect(s.principal + s.interest).toBe(s.value);
  });
  it("composition shares sum to ~100% of the table's own total", () => {
    for (const c of [domesticComposition(), externalComposition(), domesticComposition(0), externalComposition(1)]) {
      expect(Math.abs(c.items.reduce((a, i) => a + i.sharePct, 0) - 100)).toBeLessThan(0.01 + (2 / c.total) * 100);
    }
  });
});

describe("history and ranges", () => {
  const h = history();
  it("year-on-year growth is null where SBP did not publish the quarter a year earlier", () => {
    expect(h[0].yoyPct).toBeNull();
    expect(h.find((x) => x.date === "2010-09-30")!.yoyPct).toBeNull();
    expect(h.at(-1)!.yoyPct).not.toBeNull();
  });
  it("offers only ranges the data supports", () => {
    expect(supportedRanges(h)).toEqual(["1y", "3y", "5y", "10y", "all"]);
    expect(supportedRanges([{ date: "2025-09-30" }, { date: "2026-09-30" }])).toEqual(["1y", "all"]);
    expect(supportedRanges([{ date: "2026-09-30" }])).toEqual([]);
  });
  it("slices by range from the latest observation", () => {
    expect(sliceRange(h, "1y").map((x) => x.date)).toEqual(["2025-09-30", "2025-12-31", "2026-03-31", "2026-06-30", "2026-09-30"]);
    expect(rangeStart("5y", "2026-09-30", "2009-06-30")).toBe("2021-09-30");
    expect(sliceRange(h, "all")).toHaveLength(h.length);
    expect(isRange("2y")).toBe(false);
    expect(isRange("10y")).toBe(true);
  });
});

describe("formatting", () => {
  it("never shows a missing value as zero", () => {
    expect(fullDigits(null)).toBe(UNAVAILABLE);
    expect(billions(undefined)).toBe(UNAVAILABLE);
    expect(pct(Number.NaN)).toBe(UNAVAILABLE);
  });
  it("full digits truncate (never overstate) and group by thousands", () => {
    expect(fullDigits(85_668_192_993_000.9)).toBe("85,668,192,993,000");
    expect(billions(85668.19299)).toBe("85,668.2");
  });
  it("dates and PKT time", () => {
    expect(dayLabel("2026-09-30")).toBe("30 Sep 2026");
    expect(fiscalYear("2026-06-30")).toBe("FY26");
    expect(fiscalYear("2026-09-30")).toBe("FY27");
    expect(pktTimestamp(Date.parse("2026-12-16T09:05:00Z"))).toBe("16 Dec 2026, 14:05 PKT");
  });
});

describe("validation", () => {
  it("the stored data has no errors; the provisional quarter and SBP/MoF gaps are reported", () => {
    const v = validateDebtData();
    expect(v.filter((i) => i.severity === "error")).toEqual([]);
    expect(v.some((i) => i.check === "provisional")).toBe(true);
    expect(v.some((i) => i.check === "sbp-vs-mof" && i.message.includes("2026-06-30"))).toBe(true);
    expect(v.some((i) => i.check === "unusual-change" && i.message.startsWith("2010-06-30"))).toBe(false); // annual gap, not a quarter
  });
  const existing = quarterlyObservations().map((q) => ({ date: q.date, grossPublic: q.grossPublic }));
  const good = { date: "2026-12-31", domestic: 58000, external: 25000, imf: 3000, grossPublic: 86000, unit: "Billion PKR" };
  it("accepts a new quarter, flags an unusual jump, and recognises duplicates and revisions", () => {
    expect(validateIncoming(existing, good)).toMatchObject({ accept: true, kind: "new" });
    expect(validateIncoming(existing, { ...good, domestic: 70000, grossPublic: 98000 }).issues.some((i) => i.check === "unusual-change")).toBe(true);
    const last = quarterlyObservations().at(-1)!;
    expect(validateIncoming(existing, { date: last.date, domestic: last.domestic, external: last.external, imf: last.imf, grossPublic: last.grossPublic, unit: "Billion PKR" }).kind).toBe("duplicate");
    expect(validateIncoming(existing, { date: last.date, domestic: last.domestic + 10, external: last.external, imf: last.imf, grossPublic: last.grossPublic + 10, unit: "Billion PKR" }).kind).toBe("revision");
  });
  it("rejects invalid units, malformed or negative values, non-quarter dates and broken identities", () => {
    for (const bad of [
      { ...good, unit: "Million PKR" },
      { ...good, domestic: -5, grossPublic: 27995 },
      { ...good, imf: Number.NaN },
      { ...good, date: "2026-11-30" },
      { ...good, grossPublic: 90000 },
    ]) expect(validateIncoming(existing, bad)).toMatchObject({ accept: false, kind: "rejected" });
  });
});

describe("overview payload", () => {
  it("includes the model inputs, their digest and freshness", () => {
    const o = overview(base + 30 * DAY);
    expect(o.model.inputsDigest).toBe(inputsDigest(o.model.inputs));
    expect(o.freshness.baselineDate).toBe(inputs.baseline.date);
    expect(o.freshness.modelStatus).toBe("within-horizon");
    expect(JSON.parse(JSON.stringify(o)).estimate.totalBn).toBeCloseTo(o.estimate.totalBn, 9);
  });
});
