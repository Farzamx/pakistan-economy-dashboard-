// Phase 5 — publication-lag freshness model. Real registry entries, real dates from the 9 Dec 2026 freshness audit.
import { describe, expect, it } from "vitest";

import { evaluateFreshness, type ObservationInput } from "./freshnessEngine";
import { getSbpSeriesDefinition, getSeriesDefinition, FX_RESERVES_INDICATOR_KEY } from "./seriesRegistry";
import { evaluateSbpFreshness } from "@/lib/data/sbp";

const obs = (observationPeriod: string | null, extra: Partial<ObservationInput> = {}): ObservationInput => ({
  observationPeriod,
  value: 1,
  releaseDate: null,
  sourceUpdatedAt: null,
  fetchedAt: null,
  vintage: null,
  ...extra,
});
const at = (iso: string) => new Date(`${iso}T12:00:00Z`);
const remittances = getSbpSeriesDefinition("remittances");

describe("publication-lag model — monthly remittances, October 2026 observation (period end 2026-10-31)", () => {
  it("declares the lag and tolerance", () => {
    expect(remittances.publicationLagDays).toBe(12);
    expect(remittances.delayToleranceDays).toBe(10);
  });

  it("current while November has not ended", () => {
    const r = evaluateFreshness(obs("2026-10-31"), remittances, { now: at("2026-11-20") });
    expect(r.state).toBe("current");
    expect(r.expectedPeriodOrDate).toBe("2026-12-13");
  });

  it("awaiting publication — not Delayed — once the current month has started (the 9 Dec audit case)", () => {
    const r = evaluateFreshness(obs("2026-10-31"), remittances, { now: at("2026-12-09") });
    expect(r.state).toBe("awaiting-release");
    expect(r.severity).toBe("healthy");
    expect(r.reasonCode).toBe("awaiting-normal-publication");
    expect(r.expectedDateSource).toBe("publication-lag");
    expect(r.staleAfter).toBe("2026-12-23");
  });

  it("awaiting on the expected publication day itself", () => {
    expect(evaluateFreshness(obs("2026-10-31"), remittances, { now: at("2026-12-13") }).state).toBe("awaiting-release");
  });

  it("delayed after the expected publication date, within tolerance", () => {
    const r = evaluateFreshness(obs("2026-10-31"), remittances, { now: at("2026-12-16") });
    expect(r.state).toBe("delayed-release");
    expect(r.severity).toBe("caution");
  });

  it("delayed on the last tolerated day, stale the day after", () => {
    expect(evaluateFreshness(obs("2026-10-31"), remittances, { now: at("2026-12-23") }).state).toBe("delayed-release");
    const r = evaluateFreshness(obs("2026-10-31"), remittances, { now: at("2026-12-24") });
    expect(r.state).toBe("stale");
    expect(r.severity).toBe("problem");
  });

  it("a newer period known at source is ingestion-lagging even before the expected date", () => {
    const r = evaluateFreshness(obs("2026-10-31"), remittances, { now: at("2026-12-10"), evidence: { knownLatestSourcePeriod: "2026-11-30" } });
    expect(r.state).toBe("ingestion-lagging");
  });

  it("a failed refresh past the expected date is source-unavailable, not stale", () => {
    const r = evaluateFreshness(obs("2026-10-31"), remittances, { now: at("2026-12-16"), evidence: { lastIngestionAttemptFailed: true } });
    expect(r.state).toBe("source-unavailable");
  });

  it("a validation failure is decisive whatever the date", () => {
    const r = evaluateFreshness(obs("2026-10-31", { validationFailed: true, validationFailureReason: "wrong month" }), remittances, { now: at("2026-12-09") });
    expect(r.state).toBe("validation-failed");
  });

  it("a missing observation is never current", () => {
    const r = evaluateFreshness(obs(null), remittances, { now: at("2026-12-09") });
    expect(r.state).not.toBe("current");
    expect(r.state).not.toBe("awaiting-release");
  });

  it("calendar evidence still wins over the estimate", () => {
    const r = evaluateFreshness(obs("2026-10-31"), remittances, { now: at("2026-12-09"), evidence: { calendarNextReleaseDate: "2026-12-10" } });
    expect(r.expectedDateSource).toBe("calendar");
    expect(r.state).toBe("awaiting-release");
  });
});

describe("publication-lag model — other series from the audit", () => {
  it("current account (Oct data, Nov due ~18 Dec) is awaiting on 11 Dec, where the old model said Stale", () => {
    expect(evaluateSbpFreshness("currentAccount", { observationDate: "2026-10-31" } as never, at("2026-12-11")).state).toBe("awaiting-release");
  });

  it("LSM (Sep data) is awaiting on 15 Dec, where the old model said Stale", () => {
    expect(evaluateSbpFreshness("lsm", { observationDate: "2026-09-30" } as never, at("2026-12-15")).state).toBe("awaiting-release");
  });

  it("weekly M2 (27 Nov) is awaiting on 9 Dec, where the old model said Delayed", () => {
    expect(evaluateSbpFreshness("moneySupplyM2", { observationDate: "2026-11-27" } as never, at("2026-12-09")).state).toBe("awaiting-release");
  });

  it("FX reserves at 6 Nov on 9 Dec is genuinely stale", () => {
    const def = getSeriesDefinition(FX_RESERVES_INDICATOR_KEY)!;
    expect(evaluateFreshness(obs("2026-11-06"), def, { now: at("2026-12-09") }).state).toBe("stale");
  });

  it("FX reserves at 4 Dec is awaiting on 11 Dec and current on 10 Dec", () => {
    const def = getSeriesDefinition(FX_RESERVES_INDICATOR_KEY)!;
    expect(evaluateFreshness(obs("2026-12-04"), def, { now: at("2026-12-10") }).state).toBe("current");
    expect(evaluateFreshness(obs("2026-12-04"), def, { now: at("2026-12-17") }).state).toBe("awaiting-release");
  });

  it("as-needed series keep the original model (policy rate held for months is current)", () => {
    const r = evaluateSbpFreshness("policyRate", { observationDate: "2026-10-26" } as never, at("2026-12-11"));
    expect(r.expectedDateSource).not.toBe("publication-lag");
    expect(r.state).toBe("current");
  });

  it("annual fiscal balance keeps the original model", () => {
    expect(getSbpSeriesDefinition("fiscalBalance").publicationLagDays).toBeUndefined();
  });
});
