// Phase 5 — the admin Data Freshness rows use the same engine as the public badges.
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { buildCanonicalFreshnessRow } from "./systemHealth";
import { FX_RESERVES_INDICATOR_KEY } from "./freshness/seriesRegistry";
import type { PublicationRecord } from "./sourcePublication/publicationStatus";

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

describe("buildCanonicalFreshnessRow — Phase 6 source publication vs ingestion", () => {
  const rec = (over: Partial<PublicationRecord> = {}): PublicationRecord => ({
    indicatorKey: "sbp:currentAccount", sourceName: "sbp-easydata", sourceSeriesKey: "TS_GP_BOP_BPM6SUM_M.P00010", publishedPeriod: "2026-10-31",
    sourceRefreshedOn: "2026-11-17", evidenceMethod: "meta", publishedPeriodFirstSeenAt: "2026-11-17T10:00:00Z", lastCheckedAt: "2026-12-12T09:00:00Z",
    lastCheckOutcome: "ok", lastCheckError: null, lastSuccessfulCheckAt: "2026-12-12T09:00:00Z", consecutiveCheckFailures: 0, ...over,
  });
  const ledger = { latestObservationPeriod: "2026-10-31", vintage: "2026-11-18T03:00:00Z" };
  const now = new Date("2026-12-12T12:00:00Z");

  it("SBP not yet published November: awaiting publication, and the freshness verdict is unchanged", () => {
    const r = buildCanonicalFreshnessRow("currentAccount", "Monthly", ledger, { consecutiveFailures: 0, lastError: null }, now, true, { registryAvailable: true, record: rec() });
    expect(r.publication).toMatchObject({ status: "awaiting-publication", gap: false });
    expect(r.status).toBe("awaiting-publication");
    expect(r.publicationRecord).toMatchObject({ publishedPeriod: "2026-10-31", evidenceMethod: "meta" });
  });

  it("SBP published November, the ledger has October: published-not-ingested, and freshness reads 'delayed' (ingestion lagging)", () => {
    const r = buildCanonicalFreshnessRow("currentAccount", "Monthly", ledger, { consecutiveFailures: 0, lastError: null }, now, true, { registryAvailable: true, record: rec({ publishedPeriod: "2026-11-30" }) });
    expect(r.publication).toMatchObject({ status: "published-not-ingested", gap: true });
    expect(r.freshness?.state).toBe("ingestion-lagging");
    expect(r.status).toBe("delayed");
  });

  it("registry not deployed: publication is null with the reason, everything else exactly as before", () => {
    const withReg = buildCanonicalFreshnessRow("currentAccount", "Monthly", ledger, undefined, now, true, { registryAvailable: false, unavailableReason: "source-publication registry is not deployed (migration 0066)" });
    const without = buildCanonicalFreshnessRow("currentAccount", "Monthly", ledger, undefined, now, true);
    expect(withReg.publication).toBeNull();
    expect(withReg.publicationUnavailableReason).toContain("0066");
    expect(withReg.status).toBe(without.status);
    expect(withReg.freshness).toEqual(without.freshness);
  });
});
