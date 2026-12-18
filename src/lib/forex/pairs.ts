// The currency pairs the Forex Intelligence page can show, and HOW each one is obtained.
//
// Every pair is one of:
//   direct   Yahoo Finance publishes a quote for exactly this pair (e.g. USDPKR=X).
//   derived  Yahoo Finance does not publish a usable quote for the pair, so it is CALCULATED from two direct quotes on the
//            dates both exist (e.g. CNY/PKR = USD/PKR ÷ USD/CNY). The page labels these "calculated cross rate".
//
// Verified against Yahoo's chart endpoint on 17 Dec 2026: CNYPKR=X returns "Not Found" and CHFPKR=X returns a single point,
// so CNY/PKR and CHF/PKR are derived. Every other pair below returned ~1 year of daily and ~10 years of monthly closes.
//
// All Yahoo figures are INDICATIVE market rates. The State Bank of Pakistan's official monthly-average USD/PKR is a separate
// series (see officialUsdPkr in data.ts) and is never mixed into these.

export type CurrencyCode = "PKR" | "USD" | "EUR" | "GBP" | "SAR" | "AED" | "JPY" | "CNY" | "CHF";

export interface CurrencyInfo {
  code: CurrencyCode;
  name: string;
  /** Short plain-language names people search for, used by the global search and the page copy. */
  aliases: string[];
}

export const CURRENCIES: Record<CurrencyCode, CurrencyInfo> = {
  PKR: { code: "PKR", name: "Pakistani rupee", aliases: ["rupee", "pak rupee", "pkr"] },
  USD: { code: "USD", name: "US dollar", aliases: ["dollar", "greenback", "usd"] },
  EUR: { code: "EUR", name: "Euro", aliases: ["euro", "eur"] },
  GBP: { code: "GBP", name: "British pound", aliases: ["pound", "sterling", "gbp"] },
  SAR: { code: "SAR", name: "Saudi riyal", aliases: ["riyal", "saudi riyal", "sar"] },
  AED: { code: "AED", name: "UAE dirham", aliases: ["dirham", "uae dirham", "aed"] },
  JPY: { code: "JPY", name: "Japanese yen", aliases: ["yen", "jpy"] },
  CNY: { code: "CNY", name: "Chinese yuan", aliases: ["yuan", "renminbi", "rmb", "cny"] },
  CHF: { code: "CHF", name: "Swiss franc", aliases: ["franc", "swiss franc", "chf"] },
};

export type PairId =
  | "USDPKR"
  | "EURPKR"
  | "GBPPKR"
  | "SARPKR"
  | "AEDPKR"
  | "JPYPKR"
  | "CNYPKR"
  | "CHFPKR"
  | "EURUSD"
  | "GBPUSD"
  | "EURGBP";

/** Quotes fetched only so a derived pair can be calculated. Never shown as a pair of their own. */
export type HelperId = "USDCNY" | "USDCHF";

export type SourceId = PairId | HelperId;

export type PairMethod = "direct" | "derived";

export interface PairSpec {
  id: PairId;
  base: CurrencyCode;
  quote: CurrencyCode;
  method: PairMethod;
  /** Yahoo symbol for a direct pair. */
  symbol?: string;
  /** For a derived pair: value = numerator ÷ denominator on each date both exist. */
  derivedFrom?: { numerator: SourceId; denominator: SourceId; formula: string };
  /** A pair against the rupee (shown in the PKR comparison) or a major cross between foreign currencies. */
  group: "pkr" | "cross";
  /** Decimals for display: JPY/PKR is ~1.7, GBP/PKR is ~350. */
  decimals: number;
  /** Consistency check every close must pass before it is shown (see QualityCheck). */
  check?: QualityCheck;
}

/**
 * G45 data-quality gate. Yahoo's USD/PKR and EUR/PKR histories interleave two quote streams about 3% apart (measured 17 Dec 2026: 42 of 260
 * daily USD/PKR closes and 15 of 121 monthly ones sit on the wrong stream; the latest quote itself is right). A close is kept only when it agrees,
 * within `tolerance`, with an independent reference on the SAME date: the first reference that has that date decides. A close with no reference
 * that day is left out too (it cannot be verified). Closes are only ever dropped, never adjusted or filled in.
 */
export interface QualityCheck {
  /** Reference value = source × times × (factor ?? 1): times is a fixed official peg or another quote, factor an official peg. */
  references: { source: SourceId; times: number | SourceId; factor?: number; label: string }[];
  /** Largest relative difference accepted, e.g. 0.01 = 1%. */
  tolerance: number;
}

export const PAIRS: readonly PairSpec[] = [
  {
    id: "USDPKR",
    base: "USD",
    quote: "PKR",
    method: "direct",
    symbol: "USDPKR=X",
    group: "pkr",
    decimals: 2,
    // The Saudi riyal (3.75 per US dollar since 1986) and UAE dirham (3.6725 since 1997) are officially pegged to the dollar, and Yahoo's SAR/PKR
    // and AED/PKR histories are clean and agree with each other to within 0.2%: each gives an independent same-day USD/PKR to check against.
    check: {
      references: [
        { source: "SARPKR", times: 3.75, label: "SAR/PKR × 3.75 (riyal peg)" },
        { source: "AEDPKR", times: 3.6725, label: "AED/PKR × 3.6725 (dirham peg)" },
      ],
      tolerance: 0.01,
    },
  },
  {
    id: "EURPKR",
    base: "EUR",
    quote: "PKR",
    method: "direct",
    symbol: "EURPKR=X",
    group: "pkr",
    decimals: 2,
    // Checked against EUR/USD (a clean series) times the peg-implied USD/PKR, so a day on which the direct USD/PKR close was left out can still
    // verify the euro.
    check: {
      references: [
        { source: "EURUSD", times: "SARPKR", factor: 3.75, label: "EUR/USD × SAR/PKR × 3.75" },
        { source: "EURUSD", times: "AEDPKR", factor: 3.6725, label: "EUR/USD × AED/PKR × 3.6725" },
      ],
      tolerance: 0.01,
    },
  },
  { id: "GBPPKR", base: "GBP", quote: "PKR", method: "direct", symbol: "GBPPKR=X", group: "pkr", decimals: 2 },
  { id: "SARPKR", base: "SAR", quote: "PKR", method: "direct", symbol: "SARPKR=X", group: "pkr", decimals: 2 },
  { id: "AEDPKR", base: "AED", quote: "PKR", method: "direct", symbol: "AEDPKR=X", group: "pkr", decimals: 2 },
  { id: "JPYPKR", base: "JPY", quote: "PKR", method: "direct", symbol: "JPYPKR=X", group: "pkr", decimals: 4 },
  {
    id: "CNYPKR",
    base: "CNY",
    quote: "PKR",
    method: "derived",
    derivedFrom: { numerator: "USDPKR", denominator: "USDCNY", formula: "USD/PKR ÷ USD/CNY" },
    group: "pkr",
    decimals: 2,
  },
  {
    id: "CHFPKR",
    base: "CHF",
    quote: "PKR",
    method: "derived",
    derivedFrom: { numerator: "USDPKR", denominator: "USDCHF", formula: "USD/PKR ÷ USD/CHF" },
    group: "pkr",
    decimals: 2,
  },
  { id: "EURUSD", base: "EUR", quote: "USD", method: "direct", symbol: "EURUSD=X", group: "cross", decimals: 4 },
  { id: "GBPUSD", base: "GBP", quote: "USD", method: "direct", symbol: "GBPUSD=X", group: "cross", decimals: 4 },
  { id: "EURGBP", base: "EUR", quote: "GBP", method: "direct", symbol: "EURGBP=X", group: "cross", decimals: 4 },
];

export const HELPER_SYMBOLS: Record<HelperId, string> = {
  USDCNY: "USDCNY=X",
  USDCHF: "USDCHF=X",
};

export const PAIR_BY_ID: ReadonlyMap<PairId, PairSpec> = new Map(PAIRS.map((p) => [p.id, p]));

export const PKR_PAIRS = PAIRS.filter((p) => p.group === "pkr");
export const CROSS_PAIRS = PAIRS.filter((p) => p.group === "cross");

export const DEFAULT_PAIR: PairId = "USDPKR";

export function isPairId(v: unknown): v is PairId {
  return typeof v === "string" && PAIR_BY_ID.has(v as PairId);
}

/** "USD/PKR" */
export function pairLabel(id: PairId): string {
  const p = PAIR_BY_ID.get(id);
  return p ? `${p.base}/${p.quote}` : id;
}

/**
 * Reads a ?pair= value leniently ("usd-pkr", "USD/PKR", "usdpkr") so old links and hand-typed URLs land on the right pair.
 * Returns null for anything that is not a supported pair, and the page then shows the default.
 */
export function parsePairParam(raw: string | string[] | undefined | null): PairId | null {
  const v = Array.isArray(raw) ? raw[0] : raw;
  if (typeof v !== "string") return null;
  const id = v.replace(/[^a-z]/gi, "").toUpperCase();
  return isPairId(id) ? id : null;
}

/** /forex?pair=… for a pair, the canonical way to link to one. */
export function forexHref(id: PairId): string {
  return id === DEFAULT_PAIR ? "/forex" : `/forex?pair=${id.slice(0, 3).toLowerCase()}-${id.slice(3).toLowerCase()}`;
}
