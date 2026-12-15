import { NextResponse } from "next/server";
import { MEMBERS_ONLY_CACHE_CONTROL, requireMemberApi } from "@/lib/auth/requireMemberApi";
import { fetchComparisonSeries, mergeSeries } from "@/lib/comparisons/comparisonData";
import { validateComparisonCompatibility } from "@/lib/comparisons/comparisonCompatibility";
import { ALL_SERIES_OPTIONS } from "@/lib/comparisons/seriesOptions";
import type { SeriesProviderId } from "@/lib/comparisons/comparisonRegistry";

// G.28: returns a member's data or acts for a member: rendered per request and never kept in a shared cache (src/lib/renderPolicy.ts).
export const dynamic = "force-dynamic";

const VALID_IDS = new Set(ALL_SERIES_OPTIONS.map((o) => o.id));

function isValidId(value: string | null): value is SeriesProviderId {
  return value !== null && VALID_IDS.has(value as SeriesProviderId);
}

// Powers the free-form "Indicator Selector" (compare any two available
// indicators) — same underlying fetchComparisonSeries()/mergeSeries() the
// pre-built comparison cards use, just driven by user-chosen series ids
// instead of a fixed registry entry. Live data only; returns an error rather
// than any placeholder/estimated series on failure.
//
// Phase 7: VALIDATE -> MERGE -> DISPLAY. Compatibility is checked against
// the two series' ACTUAL fetched unit/frequency before mergeSeries is ever
// called — an incompatible pair (currently: any pairing that crosses annual
// with monthly/quarterly, see comparisonCompatibility.ts) never reaches
// merge. This is deliberately a DIFFERENT failure than "provider
// unavailable": unavailability keeps returning 502 (unchanged, tested
// below); an incompatible-but-available pair returns 422 with a structured,
// human-readable reason instead — the two must not be conflated.
// MEMBERS ONLY: the proxy refuses signed-out callers and this handler checks again itself (requireMemberApi), so it never depends on the proxy
// alone. Responses are never stored by a shared cache.
const NO_SHARED_CACHE = { "Cache-Control": MEMBERS_ONLY_CACHE_CONTROL };

export async function GET(request: Request) {
  const refused = await requireMemberApi();
  if (refused) return refused;

  const { searchParams } = new URL(request.url);
  const aId = searchParams.get("a");
  const bId = searchParams.get("b");

  if (!isValidId(aId) || !isValidId(bId)) {
    return NextResponse.json({ error: "Invalid or missing series id(s)." }, { status: 400, headers: NO_SHARED_CACHE });
  }

  const [a, b] = await Promise.all([fetchComparisonSeries(aId), fetchComparisonSeries(bId)]);
  if (!a || !b) {
    return NextResponse.json({ error: "One or both series are unavailable right now." }, { status: 502, headers: NO_SHARED_CACHE });
  }

  const compatibility = validateComparisonCompatibility(a, b);
  if (!compatibility.compatible) {
    return NextResponse.json(
      { error: "These series cannot be compared.", reason: compatibility.reason, compatibility },
      { status: 422, headers: NO_SHARED_CACHE },
    );
  }

  return NextResponse.json({
    merged: mergeSeries(a, b),
    sourceA: a.source,
    sourceB: b.source,
    compatibility,
  }, { headers: NO_SHARED_CACHE });
}
