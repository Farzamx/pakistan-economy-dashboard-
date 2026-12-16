import { NextResponse } from "next/server";
import { MEMBERS_ONLY_CACHE_CONTROL, requireMemberApi } from "@/lib/auth/requireMemberApi";
import { overview } from "@/lib/debt/overview";

// G.28: members-only handler: rendered per request and never kept in a shared cache (src/lib/renderPolicy.ts).
export const dynamic = "force-dynamic";

// Debt Tracker overview: the latest official baseline (SBP), the live model estimate at the time of the request, the model's inputs and their digest
// (so the figure is reproducible), headline indicators and freshness. Read-only; published data only; no per-user content.
//
// MEMBERS ONLY: /api/debt/* is on no public list, so the proxy refuses signed-out callers, and this handler checks again itself (requireMemberApi) before
// doing anything. Responses are private, no-store: the estimate changes every request and who may receive it depends on the caller.
// GET only; no query parameters are accepted (any present are ignored rather than interpreted).

export async function GET() {
  const refused = await requireMemberApi();
  if (refused) return refused;
  try {
    return NextResponse.json(overview(Date.now()), { headers: { "Cache-Control": MEMBERS_ONLY_CACHE_CONTROL } });
  } catch {
    // The stored data failed to assemble (a build error, not a source outage): report it without details, never a fabricated figure.
    return NextResponse.json({ error: "debt_data_unavailable" }, { status: 503, headers: { "Cache-Control": MEMBERS_ONLY_CACHE_CONTROL } });
  }
}
