// Client-safe live counter arithmetic. No data imports: the browser receives a server estimate (src/lib/debt/estimation.ts) and advances it with the
// SAME linear formula. It never invents a growth rate.

const DAY_MS = 86_400_000;

export interface LiveSnapshot {
  at: number;
  baselineInstant: number;
  totalBn: number;
  totalUsdBn: number;
  ratePkrBnPerDay: number;
  rateUsdBnPerDay: number;
  status: "within-horizon" | "horizon-exceeded" | "baseline-only";
  horizonDays: number;
}

/**
 * The value the browser shows at instant `now`, advanced from a server estimate with the SAME formula (linear in time, capped at the horizon). This is the
 * only arithmetic the client does: it never invents a rate. Returns PKR or USD in units (not billions).
 */
export function advance(e: LiveSnapshot, now: number, currency: "PKR" | "USD"): number {
  const base = currency === "PKR" ? e.totalBn : e.totalUsdBn;
  if (e.status !== "within-horizon") return base * 1e9;
  const rate = currency === "PKR" ? e.ratePkrBnPerDay : e.rateUsdBnPerDay;
  const capEnd = e.baselineInstant + e.horizonDays * DAY_MS;
  const clamp = (x: number, lo: number, hi: number) => Math.min(Math.max(x, lo), hi);
  // The server estimate already includes the days up to e.at (clamped the same way), so only the time after it is added.
  const startT = clamp(e.at, e.baselineInstant, capEnd);
  const t = clamp(now, startT, capEnd);
  return (base + (rate * (t - startT)) / DAY_MS) * 1e9;
}
