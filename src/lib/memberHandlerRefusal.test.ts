// G.24: the three members-only route handlers that had no check of their own (the subscription form's endpoint and the two calendar .ics files) now refuse a
// signed-out caller themselves, before touching any data, and serve a member normally. (datasets and comparisons/series have their own tests.)
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

const h = vi.hoisted(() => ({ member: false, work: vi.fn() }));
vi.mock("@/lib/auth/requireMemberApi", () => ({
  requireMemberApi: async () => (h.member ? null : NextResponse.json({ error: "login_required" }, { status: 401, headers: { "Cache-Control": "private, no-store" } })),
}));
vi.mock("@/lib/economicCalendar/economicEventsRepo", () => ({
  getAllScheduledEvents: async () => { h.work("feed"); return []; },
  getEventBySlug: async (slug: string) => { h.work("event"); return { slug, title: "t", eventDate: "2026-12-20", importance: "high" }; },
}));
vi.mock("@/lib/economicCalendar/icsGenerator", () => ({ buildFeedIcs: () => "BEGIN:VCALENDAR", buildSingleEventIcs: () => "BEGIN:VCALENDAR" }));
vi.mock("@/lib/notifications/subscribers", () => ({ requestSubscription: async () => { h.work("subscribe"); return { outcome: "accepted" }; } }));
vi.mock("@/lib/notifications/clientIp", () => ({ clientIp: () => "203.0.113.1" }));

import { GET as feed } from "@/app/economic-calendar/feed.ics/route";
import { GET as eventIcs } from "@/app/economic-calendar/event/[slug]/ics/route";
import { POST as subscribe } from "@/app/api/subscribers/subscribe/route";

const post = () => new Request("https://x.test/api/subscribers/subscribe", { method: "POST", body: JSON.stringify({ email: "a@b.co" }), headers: { "content-type": "application/json" } });

beforeEach(() => { h.member = false; h.work.mockClear(); });

describe("members-only handlers refuse a signed-out caller before doing any work", () => {
  it("the calendar feed", async () => {
    const r = await feed();
    expect(r.status).toBe(401);
    expect(await r.json()).toEqual({ error: "login_required" });
    expect(r.headers.get("cache-control")).toBe("private, no-store");
    expect(h.work).not.toHaveBeenCalled();
  });

  it("a single event's .ics", async () => {
    const r = await eventIcs(new Request("https://x.test/economic-calendar/event/x/ics"), { params: Promise.resolve({ slug: "x" }) });
    expect(r.status).toBe(401);
    expect(h.work).not.toHaveBeenCalled();
  });

  it("the subscription form's endpoint (no subscription is recorded, no e-mail is sent)", async () => {
    const r = await subscribe(post());
    expect(r.status).toBe(401);
    expect(h.work).not.toHaveBeenCalled();
  });
});

describe("and serve a signed-in member as before", () => {
  it("the calendar feed, the event file and the subscription form", async () => {
    h.member = true;
    expect((await feed()).status).toBe(200);
    expect((await eventIcs(new Request("https://x.test/e"), { params: Promise.resolve({ slug: "x" }) })).status).toBe(200);
    const r = await subscribe(post());
    expect(r.status).not.toBe(401);
    expect(h.work).toHaveBeenCalledWith("subscribe");
  });
});
