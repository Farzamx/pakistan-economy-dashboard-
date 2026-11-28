/**
 * Parses a KPI display value ("3,668.50", "278.84", "-1,234.5") as a number. Some providers format values with en-US thousands separators
 * (src/lib/data/metals.ts, src/lib/data/yfinance.ts), and parseFloat("3,668.50") is 3, not 3668.5: the gold page showed ₨27 per gram instead of about
 * ₨32,900 because of it. Returns NaN for anything that is not a plain number once separators and spaces are removed (e.g. "Data Unavailable").
 */
export function parseKpiNumber(value: string | number | null | undefined): number {
  if (typeof value === "number") return value;
  if (typeof value !== "string") return NaN;
  const cleaned = value.replace(/[,\s]/g, "");
  return /^[-+]?(\d+(\.\d*)?|\.\d+)$/.test(cleaned) ? Number(cleaned) : NaN;
}
