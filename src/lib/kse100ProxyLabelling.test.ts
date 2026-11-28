// The Pakistan stock market page shows a US-listed ETF (NYSE: PAK) because live KSE-100 data needs a PSX licence (docs/kse100-data-integrity-review.md).
// These checks keep the proxy from being presented as the index: wording only, no market value or data source is asserted or changed here.

import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const src = fs.readFileSync(path.resolve("src/app/pakistan-stock-market/page.tsx"), "utf8");

describe("KSE-100 page: the ETF proxy is never presented as the index", () => {
  it("the metadata description says the only live figure is a US-listed ETF proxy, not the index", () => {
    const description = src.match(/const DESCRIPTION =\s*"([^"]+)"/)?.[1] ?? "";
    expect(description).toMatch(/US-listed ETF proxy \(NYSE: PAK\), not the index/);
  });

  it("the KPI label for the ETF value says it is a proxy and not the KSE-100", () => {
    expect(src).toMatch(/kpiLabel=\{pakEtf \? "US-listed Pakistan ETF \(NYSE: PAK\) — proxy, not the KSE-100"/);
    expect(src).toMatch(/not the KSE-100 itself/); // the source note
  });

  it("no chart is labelled 'live' when no chart is rendered", () => {
    expect(src).toMatch(/chartData=\{null\}/);
    expect(src).not.toMatch(/chartTitle="[^"]*Live Chart/);
  });

  it("the ETF value is never shown under the plain 'KSE-100 Index' label", () => {
    // 'KSE-100 Index' is used only for the no-data state, where the value is "Data Unavailable".
    expect(src).toMatch(/kpiLabel=\{pakEtf \? "[^"]+" : "KSE-100 Index"\}/);
    expect(src).toMatch(/kpiValue=\{pakEtf \? `\$\$\{pakEtf\.value\}` : "Data Unavailable"\}/);
  });
});
