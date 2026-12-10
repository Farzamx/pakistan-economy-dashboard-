import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { publishedValue, resultLabelEn, STATUS_LABEL_KEY, statusNoticeKey } from "./eventStatusDisplay";
import { en } from "@/lib/i18n/translations/en";
import { rm } from "@/lib/i18n/translations/rm";
import { ur } from "@/lib/i18n/translations/ur";

const STATUSES = ["scheduled", "released", "postponed", "cancelled"] as const;

describe("event status display", () => {
  it("only a released event shows its value; cancelled / postponed values are hidden, not deleted", () => {
    expect(publishedValue("released", "$0.04B")).toBe("$0.04B");
    expect(publishedValue("cancelled", "$0.04B")).toBeNull();
    expect(publishedValue("postponed", "$3.43B")).toBeNull();
    expect(publishedValue("scheduled", "x")).toBeNull();
  });

  it("labels never present a cancelled or postponed row as a result", () => {
    expect(resultLabelEn({ status: "cancelled", actualValue: "$0.04B" })).toBe("Cancelled");
    expect(resultLabelEn({ status: "postponed", actualValue: "$3.43B" })).toBe("Postponed");
    expect(resultLabelEn({ status: "released", actualValue: "$3.43B" })).toBe("Actual $3.43B");
    expect(resultLabelEn({ status: "released", actualValue: null })).toBe("Released");
    expect(resultLabelEn({ status: "scheduled", actualValue: null })).toBe("Upcoming");
  });

  it("cancelled and postponed get a notice; released and upcoming do not", () => {
    expect(statusNoticeKey("cancelled")).toBe("calendar.cancelledNotice");
    expect(statusNoticeKey("postponed")).toBe("calendar.postponedNotice");
    expect(statusNoticeKey("released")).toBeNull();
    expect(statusNoticeKey("scheduled")).toBeNull();
  });

  it.each([
    ["en", en],
    ["rm", rm],
    ["ur", ur],
  ])("%s has a distinct, non-empty label for all four statuses and both notices", (_lang, dict) => {
    const cal = (dict as unknown as { calendar: Record<string, string> }).calendar;
    const labels = STATUSES.map((s) => cal[STATUS_LABEL_KEY[s].split(".")[1]]);
    for (const l of labels) expect(l?.trim().length).toBeGreaterThan(0);
    expect(new Set(labels).size).toBe(4);
    for (const k of ["notPublished", "cancelledNotice", "postponedNotice", "scheduledFor"]) expect(cal[k]?.trim().length).toBeGreaterThan(0);
  });

  it("every surface that shows an event value goes through the released-only rule", () => {
    const root = path.resolve(import.meta.dirname, "..", "..");
    const repo = fs.readFileSync(path.join(root, "lib/economicCalendar/economicEventsRepo.ts"), "utf8");
    expect(repo).toMatch(/actualValue: publishedValue\(row\.status, row\.actual_value\)/);
    const archive = fs.readFileSync(path.join(root, "app/economic-calendar/archive/[slug]/page.tsx"), "utf8");
    expect(archive).not.toMatch(/e\.actualValue \? `Actual/);
    expect(archive).toMatch(/statusNoticeKey\(event\.status\)/);
  });
});
