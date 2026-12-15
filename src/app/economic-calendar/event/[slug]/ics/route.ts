import { NextResponse } from "next/server";
import { getEventBySlug } from "@/lib/economicCalendar/economicEventsRepo";
import { buildSingleEventIcs } from "@/lib/economicCalendar/icsGenerator";
import { requireMemberApi } from "@/lib/auth/requireMemberApi";

// G.28: returns a member's data or acts for a member: rendered per request and never kept in a shared cache (src/lib/renderPolicy.ts).
export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  // Second, independent members-only check (the proxy is the first).
  const refused = await requireMemberApi();
  if (refused) return refused;

  const { slug } = await params;
  const event = await getEventBySlug(slug);
  if (!event) return new NextResponse("Not found", { status: 404 });

  const ics = buildSingleEventIcs(event);
  return new NextResponse(ics, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="${event.slug}.ics"`,
    },
  });
}
