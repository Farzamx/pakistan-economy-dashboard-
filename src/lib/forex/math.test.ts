import { describe, expect, it } from "vitest";
import {
  annualisedVolatility,
  changeOver,
  computeInsights,
  convert,
  divideSeries,
  formatSignedPercent,
  indexSeries,
  inversePercent,
  latestTwo,
  monthsBefore,
  multiplySeries,
  performance,
  validateAgainst,
  rangeSupported,
  sliceRange,
  type FxPoint,
  type QuoteBook,
} from "@/lib/forex/math";
import { PAIRS, forexHref, pairLabel, parsePairParam } from "@/lib/forex/pairs";

const pts = (rows: [string, number][]): FxPoint[] => rows.map(([date, value]) => ({ date, value }));

describe("pair registry", () => {
  it("every direct pair has a Yahoo symbol and every derived pair a formula", () => {
    for (const p of PAIRS) {
      if (p.method === "direct") expect(p.symbol, p.id).toMatch(/=X$/);
      else expect(p.derivedFrom?.formula, p.id).toBeTruthy();
      expect(p.id).toBe(`${p.base}${p.quote}`);
    }
  });

  it("CNY/PKR and CHF/PKR are calculated (Yahoo has no usable direct quote for them)", () => {
    expect(PAIRS.find((p) => p.id === "CNYPKR")?.method).toBe("derived");
    expect(PAIRS.find((p) => p.id === "CHFPKR")?.method).toBe("derived");
  });

  it("reads ?pair= leniently and rejects anything unsupported", () => {
    expect(parsePairParam("usd-pkr")).toBe("USDPKR");
    expect(parsePairParam("EUR/PKR")).toBe("EURPKR");
    expect(parsePairParam(["gbppkr", "x"])).toBe("GBPPKR");
    expect(parsePairParam("btc-pkr")).toBeNull();
    expect(parsePairParam("<script>")).toBeNull();
    expect(parsePairParam(undefined)).toBeNull();
  });

  it("builds canonical links and labels", () => {
    expect(forexHref("USDPKR")).toBe("/forex");
    expect(forexHref("SARPKR")).toBe("/forex?pair=sar-pkr");
    expect(pairLabel("EURGBP")).toBe("EUR/GBP");
  });
});

describe("ranges", () => {
  it("monthsBefore clamps to the end of a shorter month", () => {
    expect(monthsBefore("2026-03-31", 1)).toBe("2026-02-28");
    expect(monthsBefore("2026-12-17", 12)).toBe("2025-12-17");
    expect(monthsBefore("2026-01-15", 2)).toBe("2025-11-15");
  });

  it("sliceRange starts at the last observation on or before the cut-off", () => {
    const s = pts([["2026-10-10", 1], ["2026-11-14", 2], ["2026-11-18", 3], ["2026-12-17", 4]]);
    expect(sliceRange(s, 1).map((p) => p.date)).toEqual(["2026-11-14", "2026-11-18", "2026-12-17"]);
    expect(sliceRange(s, null)).toHaveLength(4);
    expect(sliceRange([], 1)).toEqual([]);
  });

  it("rangeSupported refuses a range the history does not reach back to", () => {
    const yearOfDaily = pts([["2025-12-18", 1], ["2026-12-17", 2]]);
    expect(rangeSupported(yearOfDaily, 12)).toBe(true);
    expect(rangeSupported(yearOfDaily, 60)).toBe(false);
    expect(rangeSupported(pts([["2026-12-17", 1]]), 1)).toBe(false);
  });
});

describe("derivation and change", () => {
  it("divides only on dates both series have", () => {
    const usdPkr = pts([["2026-12-01", 280], ["2026-12-02", 281], ["2026-12-03", 282]]);
    const usdCny = pts([["2026-12-01", 7], ["2026-12-03", 7.05]]);
    const cnyPkr = divideSeries(usdPkr, usdCny);
    expect(cnyPkr.map((p) => p.date)).toEqual(["2026-12-01", "2026-12-03"]);
    expect(cnyPkr[0].value).toBeCloseTo(40, 10);
    expect(cnyPkr[1].value).toBeCloseTo(282 / 7.05, 10);
  });

  it("change is measured first to last observation", () => {
    const c = changeOver(pts([["2026-01-01", 200], ["2026-06-01", 210], ["2026-12-01", 250]]));
    expect(c?.absolute).toBe(50);
    expect(c?.percent).toBeCloseTo(25, 10);
    expect(changeOver(pts([["2026-01-01", 200]]))).toBeNull();
  });

  it("latestTwo gives the previous-period comparison", () => {
    const l = latestTwo(pts([["2026-12-16", 280.1], ["2026-12-17", 280.4]]));
    expect(l?.latest.value).toBe(280.4);
    expect(l?.previous?.value).toBe(280.1);
    expect(latestTwo([])).toBeNull();
  });

  it("the rupee's move is the inverse, not the negative, of the currency's", () => {
    expect(inversePercent(10)).toBeCloseTo(-9.0909, 3);
    expect(inversePercent(-20)).toBeCloseTo(25, 10);
    expect(inversePercent(0)).toBe(0);
  });
});

describe("indexing", () => {
  it("rebases to 100 on the first common date and keeps only shared dates", () => {
    const r = indexSeries({
      a: pts([["2026-01-01", 50], ["2026-01-02", 55], ["2026-01-03", 60]]),
      b: pts([["2026-01-02", 4], ["2026-01-03", 5]]),
    });
    expect(r?.base).toBe("2026-01-02");
    expect(r?.rows.map((x) => x.date)).toEqual(["2026-01-02", "2026-01-03"]);
    expect(r?.rows[0].values).toEqual({ a: 100, b: 100 });
    expect(r?.rows[1].values.a).toBeCloseTo((60 / 55) * 100, 10);
    expect(r?.rows[1].values.b).toBeCloseTo(125, 10);
  });

  it("returns null when the series share no date", () => {
    expect(indexSeries({ a: pts([["2026-01-01", 1]]), b: pts([["2026-01-02", 1]]) })).toBeNull();
  });
});

describe("volatility", () => {
  it("is null with too few returns", () => {
    expect(annualisedVolatility(pts([["2026-01-01", 1], ["2026-01-02", 1.01]]), "daily")).toBeNull();
  });

  it("is zero for a constant growth path and positive for an alternating one", () => {
    const steady = Array.from({ length: 30 }, (_, i) => ({ date: `2026-01-${String(i + 1).padStart(2, "0")}`, value: 100 * 1.001 ** i }));
    expect(annualisedVolatility(steady, "daily")).toBeCloseTo(0, 8);
    const zigzag = Array.from({ length: 30 }, (_, i) => ({ date: `2026-01-${String(i + 1).padStart(2, "0")}`, value: i % 2 ? 101 : 100 }));
    const v = annualisedVolatility(zigzag, "daily")!;
    // log(1.01) ≈ 0.00995 alternating sign → sample sd ≈ 0.01012; × √252 × 100 ≈ 16.07
    expect(v).toBeGreaterThan(15.9);
    expect(v).toBeLessThan(16.2);
    expect(annualisedVolatility(zigzag, "monthly")!).toBeCloseTo((v / Math.sqrt(252)) * Math.sqrt(12), 8);
  });
});

describe("converter", () => {
  const book: QuoteBook = {
    USDPKR: { value: 280, date: "2026-12-17", method: "direct" },
    EURPKR: { value: 300, date: "2026-12-16", method: "direct" },
    SARPKR: { value: 74.6, date: "2026-12-17", method: "direct" },
    CNYPKR: { value: 40, date: "2026-12-17", method: "derived" },
    EURUSD: { value: 1.07, date: "2026-12-17", method: "direct" },
  };

  it("uses a direct quote when the pair exists", () => {
    const c = convert(book, "EUR", "USD", 100)!;
    expect(c.kind).toBe("direct");
    expect(c.result).toBeCloseTo(107, 10);
    expect(c.derived).toBe(false);
    expect(c.asOf).toBe("2026-12-17");
  });

  it("inverts a direct quote for the opposite direction", () => {
    const c = convert(book, "PKR", "USD", 28_000)!;
    expect(c.kind).toBe("inverse");
    expect(c.result).toBeCloseTo(100, 10);
    expect(c.via).toEqual(["USDPKR"]);
  });

  it("crosses through the rupee, flags it derived, and dates it by the OLDER quote", () => {
    const c = convert(book, "EUR", "SAR", 10)!;
    expect(c.kind).toBe("cross");
    expect(c.rate).toBeCloseTo(300 / 74.6, 10);
    expect(c.derived).toBe(true);
    expect(c.asOf).toBe("2026-12-16");
  });

  it("marks a conversion that used a calculated pair as derived", () => {
    const c = convert(book, "CNY", "PKR", 1)!;
    expect(c.kind).toBe("direct");
    expect(c.derived).toBe(true);
    expect(c.explanation).toMatch(/calculated cross rate/);
  });

  it("returns null when no route has data, and 1:1 for the same currency", () => {
    expect(convert(book, "JPY", "PKR", 1)).toBeNull();
    expect(convert(book, "GBP", "EUR", 1)).toBeNull();
    expect(convert(book, "USD", "USD", 5)?.result).toBe(5);
    expect(convert(book, "USD", "PKR", Number.NaN)).toBeNull();
  });
});

describe("insights", () => {
  const year = (end: number) => pts([["2025-12-17", 100], ["2026-12-17", end]]);

  it("ranks the strongest, weakest and largest move, and counts the rupee's direction", () => {
    const perf = [performance("USDPKR", year(102), "daily")!, performance("EURPKR", year(110), "daily")!, performance("JPYPKR", year(85), "daily")!];
    const i = computeInsights(perf);
    expect(i.strongest?.id).toBe("EURPKR");
    expect(i.weakest?.id).toBe("JPYPKR");
    expect(i.largestMove?.id).toBe("JPYPKR");
    expect(i.pkrWeakerAgainst).toBe(2);
    expect(i.pkrStrongerAgainst).toBe(1);
    // too few returns for any volatility ranking
    expect(i.mostVolatile).toBeNull();
  });

  it("does not rank a single currency", () => {
    const i = computeInsights([performance("USDPKR", year(102), "daily")!]);
    expect(i.strongest).toBeNull();
    expect(i.weakest).toBeNull();
    expect(i.largestMove?.id).toBe("USDPKR");
  });
});

describe("formatting", () => {
  it("uses a real minus sign and no sign on zero", () => {
    expect(formatSignedPercent(1.234)).toBe("+1.23%");
    expect(formatSignedPercent(-0.456)).toBe("−0.46%");
    expect(formatSignedPercent(-0.0001)).toBe("0.00%");
  });
});

describe("data-quality gate (G45)", () => {
  // The real failure: the direct USD/PKR history alternates between the right stream (~276) and a wrong one (~268).
  const usd: FxPoint[] = [
    { date: "2026-12-10", value: 267.5 },
    { date: "2026-12-11", value: 276.0 },
    { date: "2026-12-14", value: 268.39 },
    { date: "2026-12-15", value: 276.0 },
    { date: "2026-12-16", value: 266.79 },
    { date: "2026-12-17", value: 275.8 },
    { date: "2026-12-18", value: 276.1 },
  ];
  const sar: FxPoint[] = ["2026-12-10", "2026-12-11", "2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17"].map((date) => ({ date, value: 73.56 }));
  const aed: FxPoint[] = [{ date: "2026-12-10", value: 75.13 }];

  it("keeps only closes that agree with the peg-implied rate, and never alters a value", () => {
    const r = validateAgainst(usd, [multiplySeries(sar, 3.75), multiplySeries(aed, 3.6725)], 0.01);
    expect(r.kept).toEqual([
      { date: "2026-12-11", value: 276.0 },
      { date: "2026-12-15", value: 276.0 },
      { date: "2026-12-17", value: 275.8 },
    ]);
    expect(r.rejected).toBe(3);
    expect(r.unverified).toBe(1); // 18 Dec: no reference that day, so it is not shown
  });

  it("the first reference with the date decides", () => {
    const r = validateAgainst([{ date: "a", value: 100 }], [[{ date: "a", value: 90 }], [{ date: "a", value: 100 }]], 0.01);
    expect(r.kept).toEqual([]);
    expect(r.rejected).toBe(1);
  });

  it("multiplies two series only on shared dates", () => {
    expect(multiplySeries([{ date: "a", value: 2 }, { date: "b", value: 3 }], [{ date: "b", value: 10 }])).toEqual([{ date: "b", value: 30 }]);
  });

  it("USD/PKR is checked against both official pegs, and EUR/PKR against EUR/USD times the same peg-implied rates", () => {
    const usdSpec = PAIRS.find((p) => p.id === "USDPKR")!;
    const eurSpec = PAIRS.find((p) => p.id === "EURPKR")!;
    expect(usdSpec.check?.references.map((r) => [r.source, r.times, r.factor ?? 1])).toEqual([["SARPKR", 3.75, 1], ["AEDPKR", 3.6725, 1]]);
    expect(eurSpec.check?.references.map((r) => [r.source, r.times, r.factor])).toEqual([["EURUSD", "SARPKR", 3.75], ["EURUSD", "AEDPKR", 3.6725]]);
    // only the two pairs measured as contaminated carry a check; the others are shown as published
    expect(PAIRS.filter((p) => p.check).map((p) => p.id)).toEqual(["USDPKR", "EURPKR"]);
  });
});
