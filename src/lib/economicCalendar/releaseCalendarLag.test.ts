// Release-calendar remediation (2026-12-09) — regression tests for the worker-remittances and
// current-account-balance publication lag. Before the fix both series used lagMonths=2, so the sync
// accepted the PREVIOUS month's observation for each new event (October 2026 remittances were released
// as "Worker Remittances (November 2026)" on 2026-12-09). Every date below is a real event or ledger date.
import { describe, expect, it } from "vitest";
import { validateObservationPeriod } from "@/lib/economicCalendar/observationPeriodValidator";
import { SERIES_PUBLICATION_META } from "@/lib/economicCalendar/seriesPublicationConfig";
import { expectedReleaseDate } from "@/lib/economicCalendar/automation/detectCalendarGaps";

const cfg = (slug: string) => {
  const pv = SERIES_PUBLICATION_META[slug]?.periodValidation;
  if (!pv) throw new Error(`no periodValidation for ${slug}`);
  return pv;
};
const REMIT = "worker-remittances";
const CA = "current-account-balance";

describe("publication lag configuration", () => {
  it("remittances and current account use a one-month lag", () => {
    expect(cfg(REMIT)).toEqual({ cadence: "monthly", lagMonths: 1 });
    expect(cfg(CA)).toEqual({ cadence: "monthly", lagMonths: 1 });
  });
  it("LSM keeps its genuine two-month lag (September data published mid-November)", () => {
    expect(cfg("large-scale-manufacturing-lsm-growth").lagMonths).toBe(2);
  });
});

describe("October -> November transition (remittances)", () => {
  it("the 9/10 December event refuses October data (the 2026-12-09 incident)", () => {
    expect(validateObservationPeriod("2026-10-31", "2026-12-09", cfg(REMIT)).valid).toBe(false);
    expect(validateObservationPeriod("2026-10-31", "2026-12-10", cfg(REMIT)).valid).toBe(false);
  });
  it("the December event accepts November data once SBP publishes it", () => {
    expect(validateObservationPeriod("2026-11-30", "2026-12-10", cfg(REMIT)).valid).toBe(true);
  });
  it("replays the earlier mislabelled releases: each would now have been refused", () => {
    // 2026-10-09 'September' event got August data; 2026-11-09 'October' event got September data.
    expect(validateObservationPeriod("2026-08-31", "2026-10-09", cfg(REMIT)).valid).toBe(false);
    expect(validateObservationPeriod("2026-09-30", "2026-11-09", cfg(REMIT)).valid).toBe(false);
  });
});

describe("November -> December transition (year rollover)", () => {
  it("the 11 January 2027 remittances event expects December 2026", () => {
    expect(validateObservationPeriod("2026-12-31", "2027-01-11", cfg(REMIT)).valid).toBe(true);
    expect(validateObservationPeriod("2026-11-30", "2027-01-11", cfg(REMIT)).valid).toBe(false);
  });
  it("the 16 December current-account event expects November, not October", () => {
    expect(validateObservationPeriod("2026-10-31", "2026-12-16", cfg(CA)).valid).toBe(false);
    expect(validateObservationPeriod("2026-11-30", "2026-12-16", cfg(CA)).valid).toBe(true);
  });
  it("current-account September/November 2026 mislabels would have been refused", () => {
    expect(validateObservationPeriod("2026-07-31", "2026-09-16", cfg(CA)).valid).toBe(false);
    expect(validateObservationPeriod("2026-09-30", "2026-11-16", cfg(CA)).valid).toBe(false);
  });
});

describe("release date versus observation date", () => {
  it("validation result names the expected observation month, not the release month", () => {
    const r = validateObservationPeriod("2026-10-31", "2026-12-10", cfg(REMIT));
    expect(r.expectedPeriod).toMatch(/Nov 2026/);
    expect(r.actualPeriod).toMatch(/Oct 2026/);
  });
});

describe("gap detector agrees with the DB rolling calendar", () => {
  // generate_next_occurrence dates an event at reference-month-end + recurrence_lag_days
  // (remittances 9, current account 16). The gap detector must land in the same month so its
  // +/-7-day window de-duplicates against the chain instead of creating a second event.
  it("remittances: November observation -> 10 December", () => {
    expect(expectedReleaseDate(2026, 11, cfg(REMIT).lagMonths!, 10).toISOString().slice(0, 10)).toBe("2026-12-10");
  });
  it("current account: November observation -> 15 December (chain: 16 December)", () => {
    expect(expectedReleaseDate(2026, 11, cfg(CA).lagMonths!, 15).toISOString().slice(0, 10)).toBe("2026-12-15");
  });
  it("year rollover: December observation -> January", () => {
    expect(expectedReleaseDate(2026, 12, cfg(REMIT).lagMonths!, 10).toISOString().slice(0, 10)).toBe("2027-01-10");
  });
});

describe("missing source observation", () => {
  it("when the source still only has October, the December event stays scheduled (validator refuses)", () => {
    // The sync treats valid=false as a hard skip: no write, no notification; it retries on the next run.
    const r = validateObservationPeriod("2026-10-31", "2026-12-10", cfg(REMIT));
    expect(r.valid).toBe(false);
    expect(r.reason).toMatch(/Nov 2026|Oct 2026/);
  });
});
