// One place that decides how an event's status and value are shown. A cancelled or postponed row may still carry an
// actual_value in the database (kept as evidence, e.g. a duplicate release withdrawn by the December 2026 correction);
// it must never be presented as a published figure. The database row is not changed — only what is displayed.

import type { EventStatus } from "@/lib/economicCalendar/economicCalendarTypes";

/** Translation keys (calendar.*) for each status label. */
export const STATUS_LABEL_KEY: Record<EventStatus, string> = {
  scheduled: "calendar.statusUpcoming",
  released: "calendar.statusReleased",
  postponed: "calendar.statusPostponed",
  cancelled: "calendar.statusCancelled",
};

/** English labels for server-rendered text that is not localized (metadata, JSON-LD, related-link labels). */
const STATUS_LABEL_EN: Record<EventStatus, string> = {
  scheduled: "Upcoming",
  released: "Released",
  postponed: "Postponed",
  cancelled: "Cancelled",
};

/** The value to display: only a released event has a published figure. */
export function publishedValue(status: string, actualValue: string | null | undefined): string | null {
  return status === "released" ? (actualValue ?? null) : null;
}

/** "Actual X" for a released event with a value; otherwise the status label (Cancelled / Postponed / Upcoming / Released). */
export function resultLabelEn(e: { status: EventStatus; actualValue: string | null }): string {
  const v = publishedValue(e.status, e.actualValue);
  return v ? `Actual ${v}` : STATUS_LABEL_EN[e.status];
}

/** Notice key for statuses that need an explanation next to the event, or null. */
export function statusNoticeKey(status: EventStatus): string | null {
  return status === "cancelled" ? "calendar.cancelledNotice" : status === "postponed" ? "calendar.postponedNotice" : null;
}
