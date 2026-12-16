import { NextResponse, type NextRequest } from "next/server";
import { MEMBERS_ONLY_CACHE_CONTROL, requireMemberApi } from "@/lib/auth/requireMemberApi";
import { isRange, RANGES } from "@/lib/debt/calculations";
import { historyPayload } from "@/lib/debt/overview";

// G.28: members-only handler: rendered per request and never kept in a shared cache (src/lib/renderPolicy.ts).
export const dynamic = "force-dynamic";

// Debt Tracker history: SBP quarter-end stocks (gross, domestic, external incl. IMF, year-on-year growth), fiscal-year debt-to-GDP (SBP and MoF kept
// separate) and federal interest expense. Official observations only; nothing interpolated.
//
//   /api/debt/history              all available history
//   /api/debt/history?range=5y     1y | 3y | 5y | 10y | all (validated; anything else is a 400)
//
// MEMBERS ONLY, checked here as well as by the proxy. private, no-store.

export async function GET(request: NextRequest) {
  const refused = await requireMemberApi();
  if (refused) return refused;
  const headers = { "Cache-Control": MEMBERS_ONLY_CACHE_CONTROL };
  const params = request.nextUrl.searchParams;
  const unknown = [...params.keys()].filter((k) => k !== "range");
  if (unknown.length) return NextResponse.json({ error: "unknown_parameter", parameters: unknown.slice(0, 5) }, { status: 400, headers });
  const range = params.get("range") ?? "all";
  if (params.getAll("range").length > 1 || !isRange(range)) return NextResponse.json({ error: "invalid_range", allowed: RANGES }, { status: 400, headers });
  try {
    const body = historyPayload(range);
    if (!body.supportedRanges.includes(range)) return NextResponse.json({ error: "range_not_supported_by_data", supported: body.supportedRanges }, { status: 400, headers });
    return NextResponse.json(body, { headers });
  } catch {
    return NextResponse.json({ error: "debt_data_unavailable" }, { status: 503, headers });
  }
}
