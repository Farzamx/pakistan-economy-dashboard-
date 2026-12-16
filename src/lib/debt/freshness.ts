// Data-freshness states for the Debt Tracker. Client-safe (no data imports): the server computes them when it renders, and the counter re-evaluates them
// as time passes, so a state such as "model stopped" changes at the right moment even if the page was served from cache.
//
// Three concepts are kept apart everywhere:
//   official observation  the latest debt stock SBP actually published (a measurement, with its observation date and provisional/final status)
//   current estimate      a NOWCAST: that observation plus a modelled change since, up to today; never a newly published figure
//   forecast              a figure for a FUTURE date. The tracker makes no forecast; the estimate never runs past "now".
//
// And five timestamps are never substituted for one another:
//   observation date      the quarter-end the official figure describes (SBP)
//   publication date      when SBP released it. SBP does not print one; the file's own creation date is shown instead, labelled as such
//   source retrieval      when PEIC downloaded the official files (manual, SHA-256 verified when the dataset is built)
//   model calculation     the instant the SERVER computed the estimate the counter is advancing from
//   server refresh        when the browser last asked the server for a fresh calculation, and whether that worked

const DAY_MS = 86_400_000;
const PKT_OFFSET_MS = 5 * 3_600_000;

/**
 * PEIC's allowance for SBP to publish a quarter after it ends, before the official figure is called stale. It is a PEIC threshold, not an SBP commitment.
 * The latest SBP file (quarter ending 30 Sep 2026) is dated 12 Nov 2026, 43 days after the quarter ended. With 90 days, the next quarter becomes overdue
 * at about the same time as the model's own 183-day stop.
 */
export const PUBLICATION_ALLOWANCE_DAYS = 90;

/** End of an ISO date in Pakistan time: 00:00 PKT on the following day. */
export const endOfDayPkt = (iso: string) => Date.parse(`${iso}T00:00:00Z`) + DAY_MS - PKT_OFFSET_MS;

const addDays = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/** The quarter end after an ISO quarter-end date ("2026-09-30" -> "2026-12-31"). */
export function nextQuarterEnd(iso: string): string {
  const y = Number(iso.slice(0, 4));
  const m = Number(iso.slice(5, 7));
  const next = m >= 12 ? { y: y + 1, m: 3 } : { y, m: m + 3 };
  const lastDay = new Date(Date.UTC(next.y, next.m, 0)).getUTCDate();
  return `${next.y}-${String(next.m).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
}

export interface FreshnessInput {
  observationDate: string;
  observationStatus: string;
  institution: string;
  /** SBP's own release date. null: SBP does not print one. */
  publicationDate: string | null;
  /** The creation date recorded in SBP's file, shown only as the file's date (it bounds the publication from below). */
  documentDate: string | null;
  retrievedOn: string;
  retrievalMethod: string;
  /** Instant the estimate starts from (00:00 PKT after the observation date) and how long it may run. */
  baselineInstant: number;
  horizonDays: number;
  /** False when the official data has no observation a year earlier, so there is no trend to apply (official figure only). */
  hasTrend: boolean;
}

export type OfficialState = "current" | "newer-quarter-due" | "stale";
export type SourceState = "successful" | "delayed";
export type ModelState = "active" | "stopped";

export interface FreshnessStates {
  official: { state: OfficialState; nextQuarterEnd: string; expectedBy: string };
  source: { state: SourceState; retrievedOn: string };
  model: { state: ModelState; reason: "horizon" | "no-trend" | null; stopsOn: string };
}

/** The freshness states at instant `now`. Pure. */
export function freshnessAt(f: FreshnessInput, now: number): FreshnessStates {
  const nq = nextQuarterEnd(f.observationDate);
  const expectedBy = addDays(nq, PUBLICATION_ALLOWANCE_DAYS);
  const official: OfficialState = now < endOfDayPkt(nq) ? "current" : now < endOfDayPkt(expectedBy) ? "newer-quarter-due" : "stale";
  // Delayed: a newer quarter should have been published by now, and PEIC has not checked the source since it became due.
  const source: SourceState = now >= endOfDayPkt(expectedBy) && f.retrievedOn < expectedBy ? "delayed" : "successful";
  const capEnd = f.baselineInstant + f.horizonDays * DAY_MS;
  const stopsOn = new Date(capEnd - 1 + PKT_OFFSET_MS).toISOString().slice(0, 10);
  const model: FreshnessStates["model"] = !f.hasTrend
    ? { state: "stopped", reason: "no-trend", stopsOn }
    : now > capEnd // same rule as estimate(): daysSinceBaseline > horizonDays
      ? { state: "stopped", reason: "horizon", stopsOn }
      : { state: "active", reason: null, stopsOn };
  return { official: { state: official, nextQuarterEnd: nq, expectedBy }, source: { state: source, retrievedOn: f.retrievedOn }, model };
}
