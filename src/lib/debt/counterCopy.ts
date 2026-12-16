// Every word the debt counter shows about WHAT the number is and HOW FRESH it is. Client-safe and pure, so the terminology rules are unit-tested:
//   - the estimate is a nowcast (official observation + modelled change up to now), never a real-time measurement and never a forecast;
//   - "Official only" never uses estimate wording;
//   - each timestamp row shows its own timestamp; none is substituted for another; a missing one says so instead of borrowing a neighbour's.

import { dayLabel, pktTimestamp } from "./format";
import type { FreshnessInput, FreshnessStates } from "./freshness";

export type CounterMode = "live" | "official";
export type Tone = "ok" | "warn" | "info";

export interface ServerRefresh {
  /** When the browser last received a server calculation (or, before any refresh, when the server built the page). */
  at: number;
  ok: boolean;
  kind: "page" | "api";
}

const STATUS_WORD: Record<string, string> = { "official-provisional": "provisional", "official-revised": "revised", official: "final" };
export const statusWord = (s: string) => STATUS_WORD[s] ?? s;

/** The small status line above the counter. */
export function statusLine(mode: CounterMode, model: FreshnessStates["model"]): string {
  if (mode === "official") return "Official SBP observation";
  if (model.state === "active") return "Animated model estimate";
  return model.reason === "no-trend" ? "Model estimate unavailable · official figure shown" : "Model estimate stopped · awaiting new SBP data";
}

/** Title and the chip next to it. */
export function headline(mode: CounterMode, model: FreshnessStates["model"], observationStatus: string): { title: string; chip: string } {
  if (mode === "official") return { title: "Pakistan public debt", chip: `Official · SBP · ${statusWord(observationStatus)}` };
  return { title: "Estimated current public debt", chip: model.state === "active" ? "Nowcast · not official" : "Nowcast · stopped" };
}

/** The sentence under the number. */
export function explanation(mode: CounterMode, model: FreshnessStates["model"], f: FreshnessInput, usdNote: string): string {
  const obs = dayLabel(f.observationDate);
  if (mode === "official") {
    return `Gross public debt as published by the State Bank of Pakistan for ${obs} (${statusWord(f.observationStatus)})${usdNote}. This is the latest official observation.`;
  }
  if (model.state === "stopped" && model.reason === "no-trend") {
    return `No official observation a year earlier is available, so no change is modelled: the figure shown is SBP's official ${obs} observation${usdNote}.`;
  }
  if (model.state === "stopped") {
    return `The model has stopped: ${f.horizonDays} days have passed since the official ${obs} observation without a newer SBP quarter being loaded, so the estimate is held at its last value instead of being carried further${usdNote}. It is not a current measurement.`;
  }
  return `This model starts from the latest official State Bank of Pakistan observation (${obs}) and estimates changes between quarterly releases using documented historical trends${usdNote}. It is not a real-time official measurement or a future debt forecast.`;
}

/** The data-status pills: text carries the state (never colour alone). */
export function statePills(states: FreshnessStates): { key: string; text: string; tone: Tone }[] {
  const o = states.official;
  return [
    { key: "baseline", text: "Official baseline available", tone: "ok" },
    states.model.state === "active"
      ? { key: "model", text: "Model estimate active", tone: "ok" }
      : { key: "model", text: "Model estimate stopped", tone: "warn" },
    states.source.state === "successful"
      ? { key: "source", text: "Source data refresh successful", tone: "ok" }
      : { key: "source", text: "Source data refresh delayed", tone: "warn" },
    o.state === "current"
      ? { key: "official", text: `Latest SBP quarter loaded · next ends ${dayLabel(o.nextQuarterEnd)}`, tone: "info" }
      : o.state === "newer-quarter-due"
        ? { key: "official", text: `Newer SBP quarter (${dayLabel(o.nextQuarterEnd)}) may be published`, tone: "info" }
        : { key: "official", text: "Official observation stale", tone: "warn" },
  ];
}

/** The timestamp rows. Each value is the timestamp its label names. */
export function timestampRows(args: { mode: CounterMode; f: FreshnessInput; states: FreshnessStates; calculatedAt: number; refresh: ServerRefresh; modelVersion: string }): [string, string][] {
  const { mode, f, states, calculatedAt, refresh, modelVersion } = args;
  const publication = f.publicationDate
    ? dayLabel(f.publicationDate)
    : f.documentDate
      ? `Not stated by SBP (file dated ${dayLabel(f.documentDate)})`
      : "Not stated by SBP";
  const delayed = states.source.state === "delayed" ? " · refresh delayed" : "";
  const live = mode === "live";
  return [
    ["Official observation", `${dayLabel(f.observationDate)} · ${statusWord(f.observationStatus)} · SBP`],
    ["Source publication", publication],
    ["Last source retrieval", `${dayLabel(f.retrievedOn)} · manual · SHA-256 verified${delayed}`],
    ["Model calculated (server)", live ? pktTimestamp(calculatedAt) : "Not used in this view"],
    ["Last server refresh", refresh.ok ? `${pktTimestamp(refresh.at)}${refresh.kind === "page" ? " · page built" : ""}` : `Failed at ${pktTimestamp(refresh.at)} · will retry`],
    ["Model", live ? `${modelVersion} · ${states.model.state === "active" ? "stops" : "stopped"} ${dayLabel(states.model.stopsOn)}` : "Not applied"],
  ];
}

/** "How the counter moves", in plain steps. Rates are the model's own (PKR or USD billion a day). */
export function movementSteps(args: { f: FreshnessInput; currency: "PKR" | "USD"; ratePerDayBn: number; officialBn: number; pkrPerUsd: number; reduced: boolean; resyncMinutes: number; stopsOn: string }): string[] {
  const { f, currency, ratePerDayBn, officialBn, pkrPerUsd, reduced, resyncMinutes, stopsOn } = args;
  const obs = dayLabel(f.observationDate);
  const fmt = (v: number, d: number) => v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  const perSecond = (ratePerDayBn * 1e9) / 86_400;
  return [
    `It starts from SBP's official figure for ${obs}: ${currency} ${fmt(officialBn, 1)} billion (${statusWord(f.observationStatus)}).`,
    f.hasTrend
      ? `It adds a modelled net change of about ${currency} ${fmt(ratePerDayBn, currency === "PKR" ? 1 : 3)} billion a day (about ${currency} ${fmt(perSecond, 0)} a second): the pace of the latest official year. Domestic debt is measured in rupees, external debt in US dollars valued at SBP's ${obs} rate of ${pkrPerUsd} PKR per USD.`
      : "No official observation a year earlier is available, so no change is added.",
    `Your browser advances that same formula smoothly between server calculations (${reduced ? "every 5 seconds, without animation" : "about 8 times a second"}) and asks the server for a fresh calculation every ${resyncMinutes} minutes.`,
    "The moving digits do not show borrowing being recorded each second. No government source reports debt in real time, and the modelled change is not verified borrowing.",
    `If no newer SBP quarter has been loaded, the model stops on ${dayLabel(stopsOn)}, ${f.horizonDays} days after the official figure. It never estimates debt for a future date.`,
  ];
}
