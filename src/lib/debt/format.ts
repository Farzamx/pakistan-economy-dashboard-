// Formatting for the Debt Tracker. Pure; safe in server and client code. A missing value formats as "Unavailable", never as zero.

export const UNAVAILABLE = "Unavailable";
const ok = (v: number | null | undefined): v is number => typeof v === "number" && Number.isFinite(v);

/** A whole number of rupees (or dollars) with comma separators: 85668192993000 -> "85,668,192,993,000". Rounds toward zero so the counter never overstates. */
export function fullDigits(v: number | null | undefined): string {
  if (!ok(v)) return UNAVAILABLE;
  return Math.trunc(v).toLocaleString("en-US");
}

/** Billions as printed by the sources, e.g. 85668.19299 -> "85,668.2". */
export function billions(v: number | null | undefined, dp = 1): string {
  if (!ok(v)) return UNAVAILABLE;
  return v.toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });
}

/** Trillions from billions: 85668.19 -> "85.67". */
export function trillions(vBillion: number | null | undefined, dp = 2): string {
  if (!ok(vBillion)) return UNAVAILABLE;
  return (vBillion / 1000).toFixed(dp);
}

export function pct(v: number | null | undefined, dp = 1): string {
  if (!ok(v)) return UNAVAILABLE;
  return `${v.toFixed(dp)}%`;
}

export function signedPct(v: number | null | undefined, dp = 1): string {
  if (!ok(v)) return UNAVAILABLE;
  return `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(dp)}%`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-09-30" -> "30 Sep 2026" */
export function dayLabel(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}
/** "2026-09-30" -> "Sep 2026" */
export function monthLabel(iso: string): string {
  return `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
}
/** "2026-06-30" -> "FY26" */
export function fiscalYear(iso: string): string {
  const y = Number(iso.slice(0, 4));
  const m = Number(iso.slice(5, 7));
  return `FY${String((m >= 7 ? y + 1 : y) % 100).padStart(2, "0")}`;
}

/** Date and time in Pakistan Standard Time (UTC+5, no daylight saving): "16 Dec 2026, 14:05 PKT". */
export function pktTimestamp(ms: number): string {
  const d = new Date(ms + 5 * 3600_000);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${hh}:${mm} PKT`;
}
