// The landing page's indicator tape must carry the real figures in the server HTML (pre-deployment fixes, 30 Nov 2026). It used to count up from 0 after
// hydration, so the HTML served to crawlers, link previews and visitors without JavaScript read "SBP Policy Rate 0.00%".
import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Kpi } from "@/data/kpiData";
import type { SbpIndicatorResult } from "@/lib/data/sbp";

// LandingPage.tsx imports the data layer at module scope; the builders under test are pure, so the data modules are stubbed out.
vi.mock("@/lib/data/sbpServer", () => ({ getAllSbpIndicators: vi.fn() }));
vi.mock("@/lib/data/fxReserves", () => ({ getNetLiquidReserves: vi.fn() }));
vi.mock("@/lib/data/fxRates", () => ({ getFxRates: vi.fn() }));
vi.mock("@/lib/marketingFonts", () => ({ marketingFontVariables: "" }));

import LiveIndicatorTape, { formatTapeValue, type TapeCell } from "./LiveIndicatorTape";
import { staleSuffix, tapeValue, toCpiTapeCell, toPolicyRateTapeCell, toRemittancesTapeCell, toReservesTapeCell, toUsdPkrTapeCell } from "./LandingPage";

const kpi = (over: Partial<Kpi>): Kpi => ({
  title: "x", value: "11.00", unit: "%", change: "0.00 pp vs 27 Oct 2026", trend: "neutral", glow: "blue", latestDate: "2026-11-27", ...over,
});
const healthy = { severity: "healthy" } as Kpi["freshness"];
const problem = { severity: "problem" } as Kpi["freshness"];
const sbp = (k: Partial<Kpi>, observationDate = "2026-10-31", trend: number[] = []): SbpIndicatorResult =>
  ({ kpi: kpi(k), trend: trend.map((value, i) => ({ date: `d${i}`, value })), meta: { observationDate } }) as unknown as SbpIndicatorResult;

describe("tape values are real numbers or absent, never a placeholder zero", () => {
  it("parses thousands separators instead of truncating them", () => {
    expect(tapeValue("1,234.5")).toBe(1234.5);
    expect(tapeValue("282.15")).toBe(282.15);
    expect(tapeValue(" 21.6 ")).toBe(21.6);
  });

  it("returns null (not 0) for a missing or unparseable value", () => {
    for (const v of ["", "N/A", "—", "abc", null, undefined]) expect(tapeValue(v as string), String(v)).toBeNull();
    expect(tapeValue("0")).toBe(0); // a genuine zero stays a zero
  });

  it("every cell builder leaves the cell out when the value is missing", () => {
    expect(toPolicyRateTapeCell(kpi({ value: "N/A" }))).toBeNull();
    expect(toReservesTapeCell(kpi({ value: "" }))).toBeNull();
    expect(toUsdPkrTapeCell(kpi({ value: "—" }))).toBeNull();
    expect(toCpiTapeCell(sbp({ value: "N/A" }))).toBeNull();
    expect(toRemittancesTapeCell(sbp({ value: "" }))).toBeNull();
  });
});

describe("stale and fallback figures are marked, current ones are not", () => {
  it("marks a freshness problem as stale and a saved fallback as a saved figure", () => {
    expect(staleSuffix(kpi({ freshness: problem }))).toBe(" · stale");
    expect(staleSuffix(kpi({ sourceStatus: "fallback" }))).toBe(" · saved figure");
    expect(staleSuffix(kpi({ freshness: healthy, sourceStatus: "live" }))).toBe("");
  });

  it("puts the marker on the cell's as-of line", () => {
    expect(toReservesTapeCell(kpi({ value: "21.6", unit: "bn", latestDate: "2026-11-06", freshness: problem }))?.asOf).toMatch(/· stale$/);
    expect(toPolicyRateTapeCell(kpi({ freshness: healthy }))?.asOf).not.toMatch(/stale|saved/);
  });
});

describe("server-rendered HTML carries the real figures", () => {
  const cells: TapeCell[] = [
    toCpiTapeCell(sbp({ value: "6.1", change: "+0.5 pp vs Sep 2026", trend: "up", freshness: healthy }))!,
    toPolicyRateTapeCell(kpi({ value: "11.00", freshness: healthy }))!,
    toReservesTapeCell(kpi({ value: "21.6", unit: "bn", change: "+0.1 bn vs 30 Oct '26", latestDate: "2026-11-06", freshness: problem }))!,
    toUsdPkrTapeCell(kpi({ value: "281.40", unit: "PKR", change: "-0.10 vs prev close", latestDate: "2026-11-28", freshness: healthy }))!,
    toRemittancesTapeCell(sbp({ value: "3,412.6", unit: "m", freshness: healthy }, "2026-10-31", Array.from({ length: 13 }, (_, i) => 3000 + i * 30)))!,
  ];
  const html = renderToStaticMarkup(createElement(LiveIndicatorTape, { cells }));

  it("prints every value exactly, with no 0.00 placeholder", () => {
    for (const s of ["6.1%", "11.00%", "21.6bn", "281.40", "3412.6m"]) expect(html, s).toContain(s);
    expect(html).not.toMatch(/>0\.0+%?</);
  });

  it("shows each figure's as-of date and flags the stale one", () => {
    expect(html).toContain("as of ");
    expect(html.match(/· stale/g)?.length).toBe(1);
  });

  it("does not depend on client code to show a value (no hooks, no 'use client')", () => {
    const src = fs.readFileSync(path.join(__dirname, "LiveIndicatorTape.tsx"), "utf8");
    expect(src).not.toMatch(/["']use client["']|useState|useEffect|requestAnimationFrame/);
  });

  it("formats with the cell's own precision", () => {
    expect(formatTapeValue(11, 2, "%")).toBe("11.00%");
    expect(formatTapeValue(281.4, 2, "")).toBe("281.40");
  });

  it("renders nothing misleading for an empty list", () => {
    const empty = renderToStaticMarkup(createElement(LiveIndicatorTape, { cells: [] }));
    expect(empty).not.toContain("mkt-tape-cell");
    expect(empty).not.toContain("as of");
  });
});
