// Phase 5 — the admin Data Freshness rows use the same engine as the public badges.
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { buildCanonicalFreshnessRow } from "./systemHealth";
import { FX_RESERVES_INDICATOR_KEY } from "./freshness/seriesRegistry";

const at = (iso: string) => new Date(`${iso}T12:00:00Z`);

describe("admin data-freshness rows", () => {
  it("remittances (Oct) on 9 Dec: awaiting publication, with the expected and stale-after dates", () => {
    const r = buildCanonicalFreshnessRow("remittances", "Monthly", { latestObservationPeriod: "2026-10-31", vintage: "2026-11-10T13:41:00Z" }, { consecutiveFailures: 0, lastError: null }, at("2026-12-09"));
    expect(r.status).toBe("awaiting-publication");
    expect(r.freshness?.expectedPeriodOrDate).toBe("2026-12-13");
    expect(r.freshness?.staleAfter).toBe("2026-12-23");
    expect(r.ingestionStatus).toBe("ok");
  });

  it("a failing ingestion past the expected date is source-unavailable, with the error", () => {
    const r = buildCanonicalFreshnessRow("remittances", "Monthly", { latestObservationPeriod: "2026-10-31", vintage: null }, { consecutiveFailures: 2, lastError: "fetch failed" }, at("2026-12-16"));
    expect(r.status).toBe("source-unavailable");
    expect(r.lastIngestionError).toBe("fetch failed");
  });

  it("FX reserves at 6 Nov on 9 Dec is stale (the December incident)", () => {
    const r = buildCanonicalFreshnessRow(FX_RESERVES_INDICATOR_KEY, "Weekly", { latestObservationPeriod: "2026-11-06", vintage: null }, undefined, at("2026-12-09"));
    expect(r.status).toBe("stale");
  });

  it("no ledger row: never-ingested when the ledger was readable, ledger-unreadable when the read failed", () => {
    expect(buildCanonicalFreshnessRow("remittances", "Monthly", undefined, undefined, at("2026-12-09"), true).status).toBe("never-ingested");
    expect(buildCanonicalFreshnessRow("remittances", "Monthly", undefined, undefined, at("2026-12-09"), false).status).toBe("ledger-unreadable");
  });
});
