import { NextResponse } from "next/server";
import { getAllScheduledEvents } from "@/lib/economicCalendar/economicEventsRepo";
import { buildFeedIcs } from "@/lib/economicCalendar/icsGenerator";
import { requireMemberApi } from "@/lib/auth/requireMemberApi";

// G.28: returns a member's data or acts for a member: rendered per request and never kept in a shared cache (src/lib/renderPolicy.ts).
export const dynamic = "force-dynamic";

/** Subscribable feed of every upcoming event — add this URL directly in Google Calendar/Apple Calendar/Outlook as a calendar subscription so it refreshes automatically, rather than downloading one event at a time. */
export async function GET() {
  // Second, independent members-only check (the proxy is the first).
  const refused = await requireMemberApi();
  if (refused) return refused;

  const events = await getAllScheduledEvents();
  const ics = buildFeedIcs(events);
  return new NextResponse(ics, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="pakistan-economic-calendar.ics"',
    },
  });
}
