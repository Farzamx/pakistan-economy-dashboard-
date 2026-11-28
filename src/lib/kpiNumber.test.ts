// KPI display values can carry en-US thousands separators; parsing them with parseFloat silently truncated gold ($3,668.50 -> 3) and the gold page
// showed ₨27 per gram. Found by the staging browser pass on 28 Nov 2026 (docs/staging-browser-market-fx-verification.md).

import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseKpiNumber } from "./kpiNumber";

describe("parseKpiNumber", () => {
  it("reads values with thousands separators correctly", () => {
    expect(parseKpiNumber("3,668.50")).toBe(3668.5);
    expect(parseKpiNumber("12,345,678.9")).toBe(12345678.9);
    expect(parseKpiNumber("-1,234.5")).toBe(-1234.5);
    expect(parseKpiNumber(" 278.84 ")).toBe(278.84);
    expect(parseKpiNumber("31.20")).toBe(31.2);
    expect(parseKpiNumber(42)).toBe(42);
  });

  it("returns NaN for anything that is not a plain number", () => {
    for (const v of ["Data Unavailable", "", "3.1.2", "$3,668", "12%", null, undefined]) expect(parseKpiNumber(v as never), String(v)).toBeNaN();
  });

  it("the gold per-gram / per-tola conversion is right for a separator-formatted price", () => {
    const usdPerOz = parseKpiNumber("3,668.50"), usdPkr = parseKpiNumber("278.84");
    const pkrPerGram = (usdPerOz * usdPkr) / 31.1034768;
    expect(pkrPerGram).toBeGreaterThan(32880); // ~₨32,888 per gram, not ₨27
    expect(pkrPerGram).toBeLessThan(32895);
    expect(pkrPerGram * 11.6638).toBeGreaterThan(383500); // ~₨383,600 per tola, not ₨314
    expect(pkrPerGram * 11.6638).toBeLessThan(383700);
  });

  it("the gold and silver pages parse KPI values with it (never with parseFloat)", () => {
    for (const f of ["src/app/gold-price-pakistan/page.tsx", "src/app/silver-price-pakistan/page.tsx"]) {
      const src = fs.readFileSync(path.resolve(f), "utf8");
      expect(src, f).toMatch(/parseKpiNumber\(/);
      expect(src, f).not.toMatch(/parseFloat\([a-zA-Z.]*\.value\)/);
    }
  });
});
