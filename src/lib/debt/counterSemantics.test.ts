// Counter semantics: official observation vs nowcast vs forecast; the five timestamps are never substituted; freshness states and the 183-day stop;
// "Official only"; currency; missing data. (Browser behaviour over time, refresh failures and reduced motion: e2e/guest-auth/debtTracker.mjs.)

import { describe, expect, it } from "vitest";
import { pdfDocumentDate } from "../../../scripts/buildDebtTracker";
import { DEBT_TRACKER_PROVENANCE } from "@/data/debtTracker";
import { explanation, headline, movementSteps, statePills, statusLine, timestampRows, type ServerRefresh } from "./counterCopy";
import { endOfDayPkt, estimate, HORIZON_DAYS, modelInputs } from "./estimation";
import { freshnessAt, nextQuarterEnd, PUBLICATION_ALLOWANCE_DAYS, type FreshnessInput, type FreshnessStates } from "./freshness";
import { advance } from "./live";
import { overview } from "./overview";

const DAY = 86_400_000;
const T = (iso: string) => Date.parse(iso);
const NOW = T("2026-12-16T09:00:00Z");
const inputs = modelInputs();
const capEnd = endOfDayPkt(inputs.baseline.date) + HORIZON_DAYS * DAY;
const f: FreshnessInput = overview(NOW).freshness.input;

describe("source facts behind the counter (audited 16 Dec 2026)", () => {
  it("official observation: SBP, 30 Sep 2026, provisional, PKR 85,668.19299 bn", () => {
    expect(f.observationDate).toBe("2026-09-30");
    expect(f.observationStatus).toBe("official-provisional");
    expect(f.institution).toBe("State Bank of Pakistan");
    expect(inputs.baseline.grossPublic).toBe(85668.19299);
  });
  it("SBP prints no release date; the file's own date (12 Nov 2026) is kept separately and precedes the retrieval (27 Nov 2026)", () => {
    expect(f.publicationDate).toBeNull();
    expect(f.documentDate).toBe("2026-11-12");
    expect(DEBT_TRACKER_PROVENANCE.sbpSummary.documentDate).toBe("2026-11-12");
    expect(f.retrievedOn).toBe("2026-11-27");
    expect(f.documentDate! <= f.retrievedOn).toBe(true);
    expect(f.retrievalMethod).toMatch(/manual/);
  });
  it("reads the PDF creation date literally (no time-zone shift), or reports none", () => {
    expect(pdfDocumentDate("D:20261112142615+05'00'")).toBe("2026-11-12");
    expect(pdfDocumentDate("D:20260930231212Z00'00'")).toBe("2026-09-30");
    expect(pdfDocumentDate(undefined)).toBeNull();
    expect(pdfDocumentDate("12 Nov 2026")).toBeNull();
  });
  it("the server calculation instant is the instant asked for, not the retrieval or observation date", () => {
    const o = overview(NOW);
    expect(o.freshness.calculatedAt).toBe(NOW);
    expect(o.estimate.at).toBe(NOW);
    expect(o.freshness.horizonEnd).toBe("2027-04-01");
  });
});

describe("freshness states", () => {
  it("next quarter end", () => {
    expect(nextQuarterEnd("2026-09-30")).toBe("2026-12-31");
    expect(nextQuarterEnd("2026-12-31")).toBe("2027-03-31");
    expect(nextQuarterEnd("2027-03-31")).toBe("2027-06-30");
    expect(nextQuarterEnd("2027-06-30")).toBe("2027-09-30");
  });
  it("16 Dec 2026: no newer quarter can exist yet; source refresh successful; model active", () => {
    const s = freshnessAt(f, NOW);
    expect(s.official).toEqual({ state: "current", nextQuarterEnd: "2026-12-31", expectedBy: "2027-03-31" });
    expect(s.source.state).toBe("successful");
    expect(s.model).toEqual({ state: "active", reason: null, stopsOn: "2027-04-01" });
  });
  it("after the next quarter ends: a newer SBP quarter may be published (normal, not stale)", () => {
    const s = freshnessAt(f, T("2027-01-15T00:00:00Z"));
    expect(s.official.state).toBe("newer-quarter-due");
    expect(s.source.state).toBe("successful");
  });
  it(`${PUBLICATION_ALLOWANCE_DAYS} days after the next quarter ends: official observation stale, source refresh delayed`, () => {
    const justBefore = endOfDayPkt("2027-03-31") - 1;
    expect(freshnessAt(f, justBefore).official.state).toBe("newer-quarter-due");
    const s = freshnessAt(f, endOfDayPkt("2027-03-31"));
    expect(s.official.state).toBe("stale");
    expect(s.source.state).toBe("delayed");
  });
  it("a retrieval after the newer quarter became due is a successful refresh even if SBP has not published (the observation is still stale)", () => {
    const s = freshnessAt({ ...f, retrievedOn: "2027-04-05" }, T("2027-04-10T00:00:00Z"));
    expect(s.source.state).toBe("successful");
    expect(s.official.state).toBe("stale");
  });
  it("183-day stop: active up to the horizon instant, stopped right after, same rule as the model", () => {
    expect(freshnessAt(f, capEnd).model.state).toBe("active");
    expect(estimate(inputs, capEnd).status).toBe("within-horizon");
    expect(freshnessAt(f, capEnd + 1).model).toMatchObject({ state: "stopped", reason: "horizon" });
    expect(estimate(inputs, capEnd + 1).status).toBe("horizon-exceeded");
  });
  it("after the stop the number does not keep rising (server and browser)", () => {
    const a = estimate(inputs, capEnd + 1).totalBn;
    const b = estimate(inputs, capEnd + 90 * DAY).totalBn;
    expect(b).toBe(a);
    const snap = { ...estimate(inputs, capEnd - DAY), horizonDays: HORIZON_DAYS };
    expect(advance(snap, capEnd + 1, "PKR")).toBe(advance(snap, capEnd + 30 * DAY, "PKR"));
  });
  it("no observation a year earlier: model stopped for lack of a trend, never a substitute rate", () => {
    expect(freshnessAt({ ...f, hasTrend: false }, NOW).model).toMatchObject({ state: "stopped", reason: "no-trend" });
    expect(estimate({ ...inputs, prior: null }, NOW).ratePkrBnPerDay).toBe(0);
  });
});

const active: FreshnessStates = freshnessAt(f, NOW);
const stoppedH: FreshnessStates = freshnessAt(f, capEnd + DAY);
const noTrend: FreshnessStates = freshnessAt({ ...f, hasTrend: false }, NOW);
const allEstimateCopy = (s: FreshnessStates) => [statusLine("live", s.model), headline("live", s.model, f.observationStatus).title, headline("live", s.model, f.observationStatus).chip, explanation("live", s.model, f, "")];

describe("terminology: official observation vs nowcast vs forecast", () => {
  it("the estimate is called an estimate / nowcast and is never called live, updating or real-time", () => {
    for (const s of [active, stoppedH, noTrend]) {
      const [status, title, chip] = allEstimateCopy(s);
      for (const t of [status, title, chip]) expect(t).not.toMatch(/\blive\b|updating|real[- ]time/i);
      expect(`${status} ${title} ${chip}`).toMatch(/estimate|nowcast/i);
    }
    expect(headline("live", active.model, f.observationStatus)).toEqual({ title: "Estimated current public debt", chip: "Nowcast · not official" });
  });
  it("the running estimate explains itself with the required disclaimer", () => {
    expect(explanation("live", active.model, f, "")).toBe(
      "This model starts from the latest official State Bank of Pakistan observation (30 Sep 2026) and estimates changes between quarterly releases using documented historical trends. It is not a real-time official measurement or a future debt forecast.",
    );
  });
  it("'forecast' only ever appears negated", () => {
    const texts = [...allEstimateCopy(active), ...allEstimateCopy(stoppedH), ...movementSteps({ f, currency: "PKR", ratePerDayBn: 18.9, officialBn: 85668.2, pkrPerUsd: 277.0447, reduced: false, resyncMinutes: 15, stopsOn: "2027-04-01" })];
    for (const t of texts) if (/forecast|future date/i.test(t)) expect(t).toMatch(/\b(not|never)\b[^.]*\b(forecast|future date)/i);
  });
  it("a stopped model says so and is not presented as current", () => {
    expect(statusLine("live", stoppedH.model)).toBe("Model estimate stopped · awaiting new SBP data");
    expect(headline("live", stoppedH.model, f.observationStatus).chip).toBe("Nowcast · stopped");
    expect(explanation("live", stoppedH.model, f, "")).toMatch(/has stopped.*183 days.*not a current measurement/);
    expect(statusLine("live", noTrend.model)).toMatch(/unavailable · official figure shown/);
  });
  it("'Official only' never uses estimate or model wording and names SBP and the status", () => {
    const o = [statusLine("official", active.model), headline("official", active.model, f.observationStatus).title, headline("official", active.model, f.observationStatus).chip, explanation("official", active.model, f, "")];
    for (const t of o) expect(t).not.toMatch(/estimat|model|nowcast/i);
    expect(headline("official", active.model, "official-provisional").chip).toBe("Official · SBP · provisional");
    expect(headline("official", active.model, "official").chip).toBe("Official · SBP · final");
    expect(headline("official", active.model, "official-revised").chip).toBe("Official · SBP · revised");
  });
  it("the USD note is carried into the explanation", () => {
    expect(explanation("live", active.model, f, "; converted at SBP's 30 Sep 2026 rate of 277.0447 PKR per USD")).toMatch(/277\.0447 PKR per USD\. It is not/);
  });
});

describe("status pills", () => {
  it("normal state", () => {
    expect(statePills(active).map((p) => [p.text, p.tone])).toEqual([
      ["Official baseline available", "ok"],
      ["Model estimate active", "ok"],
      ["Source data refresh successful", "ok"],
      ["Latest SBP quarter loaded · next ends 31 Dec 2026", "info"],
    ]);
  });
  it("after the stop / when overdue", () => {
    const late = freshnessAt(f, T("2027-04-10T00:00:00Z"));
    expect(statePills(late).map((p) => [p.text, p.tone])).toEqual([
      ["Official baseline available", "ok"],
      ["Model estimate stopped", "warn"],
      ["Source data refresh delayed", "warn"],
      ["Official observation stale", "warn"],
    ]);
    expect(statePills(freshnessAt(f, T("2027-01-15T00:00:00Z")))[3].text).toBe("Newer SBP quarter (31 Dec 2026) may be published");
  });
});

describe("timestamps are never substituted", () => {
  const calc = T("2026-12-16T09:00:00Z");
  const ok: ServerRefresh = { at: T("2026-12-16T09:15:30Z"), ok: true, kind: "api" };
  const rows = (o: Partial<Parameters<typeof timestampRows>[0]> = {}) => Object.fromEntries(timestampRows({ mode: "live", f, states: active, calculatedAt: calc, refresh: ok, modelVersion: "pdt-trend-yoy-1", ...o }));
  it("each row shows its own timestamp", () => {
    expect(rows()).toEqual({
      "Official observation": "30 Sep 2026 · provisional · SBP",
      "Source publication": "Not stated by SBP (file dated 12 Nov 2026)",
      "Last source retrieval": "27 Nov 2026 · manual · SHA-256 verified",
      "Model calculated (server)": "16 Dec 2026, 14:00 PKT",
      "Last server refresh": "16 Dec 2026, 14:15 PKT",
      Model: "pdt-trend-yoy-1 · stops 1 Apr 2027",
    });
  });
  it("the server calculation and the refresh are independent inputs (a failed refresh keeps the old calculation time)", () => {
    const r = rows({ refresh: { at: T("2026-12-16T10:00:00Z"), ok: false, kind: "api" } });
    expect(r["Model calculated (server)"]).toBe("16 Dec 2026, 14:00 PKT");
    expect(r["Last server refresh"]).toBe("Failed at 16 Dec 2026, 15:00 PKT · will retry");
  });
  it("before any refresh, the page build is named as such", () => {
    expect(rows({ refresh: { at: calc, ok: true, kind: "page" } })["Last server refresh"]).toBe("16 Dec 2026, 14:00 PKT · page built");
  });
  it("a stated publication date is used; with no file date either, it says not stated (never borrows the retrieval date)", () => {
    expect(rows({ f: { ...f, publicationDate: "2026-11-20" } })["Source publication"]).toBe("20 Nov 2026");
    expect(rows({ f: { ...f, documentDate: null } })["Source publication"]).toBe("Not stated by SBP");
  });
  it("delayed refresh and a stopped model are visible in the rows", () => {
    const late = freshnessAt(f, T("2027-04-10T00:00:00Z"));
    const r = rows({ states: late });
    expect(r["Last source retrieval"]).toBe("27 Nov 2026 · manual · SHA-256 verified · refresh delayed");
    expect(r.Model).toBe("pdt-trend-yoy-1 · stopped 1 Apr 2027");
  });
  it("'Official only' shows no model calculation", () => {
    const r = rows({ mode: "official" });
    expect(r["Model calculated (server)"]).toBe("Not used in this view");
    expect(r.Model).toBe("Not applied");
    expect(r["Official observation"]).toBe("30 Sep 2026 · provisional · SBP");
  });
});

describe("how the counter moves: figures are the model's own", () => {
  const e = estimate(inputs, NOW);
  it("PKR: the rate shown is the model rate, per day and per second", () => {
    const s = movementSteps({ f, currency: "PKR", ratePerDayBn: e.ratePkrBnPerDay, officialBn: inputs.baseline.grossPublic, pkrPerUsd: 277.0447, reduced: false, resyncMinutes: 15, stopsOn: "2027-04-01" });
    expect(s[0]).toBe("It starts from SBP's official figure for 30 Sep 2026: PKR 85,668.2 billion (provisional).");
    const perSecond = Math.round((e.ratePkrBnPerDay * 1e9) / 86_400).toLocaleString("en-US");
    expect(s[1]).toContain(`about PKR ${e.ratePkrBnPerDay.toFixed(1)} billion a day (about PKR ${perSecond} a second)`);
    expect(s[2]).toMatch(/about 8 times a second.*every 15 minutes/);
    expect(s[3]).toMatch(/do not show borrowing being recorded each second.*not verified borrowing/);
    expect(s[4]).toMatch(/stops on 1 Apr 2027, 183 days after/);
  });
  it("USD: the USD model rate; reduced motion is described", () => {
    const s = movementSteps({ f, currency: "USD", ratePerDayBn: e.rateUsdBnPerDay, officialBn: inputs.baseline.grossPublic / 277.0447, pkrPerUsd: 277.0447, reduced: true, resyncMinutes: 15, stopsOn: "2027-04-01" });
    expect(s[0]).toMatch(/USD 309\.2 billion/);
    expect(s[1]).toContain(`USD ${e.rateUsdBnPerDay.toFixed(3)} billion a day`);
    expect(s[2]).toMatch(/every 5 seconds, without animation/);
  });
  it("no trend: says so instead of a rate", () => {
    expect(movementSteps({ f: { ...f, hasTrend: false }, currency: "PKR", ratePerDayBn: 0, officialBn: 1, pkrPerUsd: 1, reduced: false, resyncMinutes: 15, stopsOn: "2027-04-01" })[1]).toMatch(/no change is added/);
  });
});

describe("financial integrity of what the counter shows", () => {
  it("at the baseline instant the estimate equals the published figure exactly, in PKR and USD", () => {
    const e = estimate(inputs, endOfDayPkt(inputs.baseline.date));
    expect(e.totalBn).toBe(inputs.baseline.grossPublic);
    expect(e.totalUsdBn).toBe(inputs.baseline.grossPublic / inputs.baseline.pkrPerUsd);
  });
  it("PKR and USD are the same quantity at the same rate, at every instant", () => {
    for (const t of [NOW, NOW + 40 * DAY, capEnd + DAY]) {
      const e = estimate(inputs, t);
      expect(e.totalUsdBn * e.pkrPerUsd).toBeCloseTo(e.totalBn, 6);
      expect(e.rateUsdBnPerDay * e.pkrPerUsd).toBeCloseTo(e.ratePkrBnPerDay, 9);
    }
  });
  it("the modelled change is the rate times the days applied (no interest or other add-on)", () => {
    const e = estimate(inputs, NOW);
    expect(e.accrualBn).toBeCloseTo(e.ratePkrBnPerDay * e.daysApplied, 6);
    expect(e.totalBn - inputs.baseline.grossPublic).toBeCloseTo(e.accrualBn, 6);
  });
  it("the estimate never runs past 'now' (it is not evaluated for a future date)", () => {
    const o = overview(NOW);
    expect(o.estimate.at).toBe(NOW);
    expect(o.freshness.calculatedAt).toBe(NOW);
  });
});
