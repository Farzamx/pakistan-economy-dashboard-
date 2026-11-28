// Asset ids the Decision Support Lab no longer offers (stock-market removal, 28 Nov 2026; docs/stock-market-feature-removal-report.md).
//
// "psx" (the PSX Index row, priced from the US-listed PAK ETF) and "equities" (the allocation bucket priced from the same ETF) were removed with the
// rest of PEIC's stock-market features. A member's saved investment allocation may still carry a weight under either id. This module drops those
// weights whenever a profile is read, so no tool shows or prices them again. Saved data is not rewritten here; the profile loses the keys the next
// time the member saves it.

export const REMOVED_ALLOCATION_ASSET_IDS = ["psx", "equities"] as const;

const REMOVED = new Set<string>(REMOVED_ALLOCATION_ASSET_IDS);

/** A copy of a saved allocation without the removed stock-market assets. Anything that is not a plain object becomes {}. */
export function withoutRemovedAssets(allocation: unknown): Record<string, number> {
  if (!allocation || typeof allocation !== "object" || Array.isArray(allocation)) return {};
  const out: Record<string, number> = {};
  for (const [id, weight] of Object.entries(allocation as Record<string, unknown>)) {
    if (!REMOVED.has(id) && typeof weight === "number") out[id] = weight;
  }
  return out;
}
