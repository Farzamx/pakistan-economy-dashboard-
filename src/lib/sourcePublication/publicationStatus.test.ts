import { describe, it, expect } from "vitest";
import {
  alertsToNotify,
  classifyPublication,
  evaluatePublicationAlerts,
  type OpenPublicationAlert,
  type PublicationRecord,
} from "@/lib/sourcePublication/publicationStatus";

const NOW = new Date("2026-12-12T12:00:00Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString();

function record(over: Partial<PublicationRecord> = {}): PublicationRecord {
  return {
    indicatorKey: "sbp:currentAccount",
    sourceName: "sbp-easydata",
    sourceSeriesKey: "TS_GP_BOP_BPM6SUM_M.P00010",
    publishedPeriod: "2026-10-31",
    sourceRefreshedOn: "2026-11-17",
    evidenceMethod: "meta",
    publishedPeriodFirstSeenAt: hoursAgo(600),
    lastCheckedAt: hoursAgo(1),
    lastCheckOutcome: "ok",
    lastCheckError: null,
    lastSuccessfulCheckAt: hoursAgo(1),
    consecutiveCheckFailures: 0,
    ...over,
  };
}

describe("classifyPublication — the four situations stay separate", () => {
  it("A. awaiting publication: source and ledger agree and the next period is past its period end", () => {
    const c = classifyPublication({ record: record(), ingestedPeriod: "2026-10-31", ingestion: { consecutiveFailures: 0, lastError: null }, engineState: "awaiting-release", now: NOW });
    expect(c).toMatchObject({ status: "awaiting-publication", gap: false, sourceOverdue: false });
  });

  it("current: source and ledger agree and nothing newer is due yet", () => {
    const c = classifyPublication({ record: record(), ingestedPeriod: "2026-10-31", ingestion: undefined, engineState: "current", now: NOW });
    expect(c.status).toBe("current");
  });

  it("B. published but not ingested (case 3: ingestion delayed, not failing)", () => {
    const c = classifyPublication({ record: record({ publishedPeriod: "2026-11-30", publishedPeriodFirstSeenAt: hoursAgo(5) }), ingestedPeriod: "2026-10-31", ingestion: { consecutiveFailures: 0, lastError: null }, engineState: "awaiting-release", now: NOW });
    expect(c).toMatchObject({ status: "published-not-ingested", gap: true, publishedPeriod: "2026-11-30", ingestedPeriod: "2026-10-31" });
  });

  it("C. ingestion failed after publication (case 5) — never classified as success", () => {
    const c = classifyPublication({ record: record({ publishedPeriod: "2026-11-30" }), ingestedPeriod: "2026-10-31", ingestion: { consecutiveFailures: 2, lastError: "SBP EasyData API returned 500" }, engineState: "awaiting-release", now: NOW });
    expect(c.status).toBe("ingestion-failed");
    expect(c.detail).toContain("returned 500");
  });

  it("D. source unavailable: no recent successful check and the latest check failed", () => {
    const c = classifyPublication({ record: record({ lastCheckOutcome: "source-unavailable", lastCheckError: "blocked at SBP's Cloudflare edge (HTTP 403)", lastSuccessfulCheckAt: hoursAgo(60), consecutiveCheckFailures: 9 }), ingestedPeriod: "2026-10-31", ingestion: undefined, engineState: "awaiting-release", now: NOW });
    expect(c.status).toBe("source-unavailable");
  });

  it("a known publication survives a later failed check: the gap is still reported (not 'source unavailable')", () => {
    const c = classifyPublication({ record: record({ publishedPeriod: "2026-11-30", lastCheckOutcome: "source-unavailable", lastSuccessfulCheckAt: hoursAgo(80) }), ingestedPeriod: "2026-10-31", ingestion: undefined, engineState: "awaiting-release", now: NOW });
    expect(c).toMatchObject({ status: "published-not-ingested", gap: true, evidenceFresh: false });
  });

  it("case 12 — ambiguous or old evidence never becomes 'awaiting publication': it is unknown", () => {
    expect(classifyPublication({ record: record({ lastCheckOutcome: "metadata-ambiguous", lastSuccessfulCheckAt: hoursAgo(72) }), ingestedPeriod: "2026-10-31", ingestion: undefined, engineState: "awaiting-release", now: NOW }).status).toBe("unknown");
    expect(classifyPublication({ record: record({ lastSuccessfulCheckAt: hoursAgo(49) }), ingestedPeriod: "2026-10-31", ingestion: undefined, engineState: "awaiting-release", now: NOW }).status).toBe("unknown");
    expect(classifyPublication({ record: undefined, ingestedPeriod: "2026-10-31", ingestion: undefined, engineState: "awaiting-release", now: NOW }).status).toBe("unknown");
  });

  it("past tolerance with no publication: awaiting, flagged as the SOURCE being late", () => {
    const c = classifyPublication({ record: record(), ingestedPeriod: "2026-10-31", ingestion: undefined, engineState: "stale", now: NOW });
    expect(c).toMatchObject({ status: "awaiting-publication", sourceOverdue: true });
  });

  it("case 8 — a revision of an already-ingested period is not a gap (same latest period)", () => {
    const c = classifyPublication({ record: record({ publishedPeriod: "2026-10-31" }), ingestedPeriod: "2026-10-31", ingestion: { consecutiveFailures: 0, lastError: null }, engineState: "awaiting-release", now: NOW });
    expect(c.gap).toBe(false);
  });
});

describe("evaluatePublicationAlerts", () => {
  const row = (over: Partial<PublicationRecord>, ingested: string | null, failures = 0, engine: Parameters<typeof classifyPublication>[0]["engineState"] = "awaiting-release") => {
    const rec = record(over);
    const ingestion = { consecutiveFailures: failures, lastError: failures ? "boom" : null };
    return { indicatorKey: rec.indicatorKey, record: rec, ingestion, classification: classifyPublication({ record: rec, ingestedPeriod: ingested, ingestion, engineState: engine, now: NOW }) };
  };

  it("never alerts on an un-published period (awaiting within tolerance)", () => {
    expect(evaluatePublicationAlerts([row({}, "2026-10-31"), row({}, "2026-10-31", 0, "delayed-release")], NOW)).toEqual([]);
  });

  it("a fresh gap does not alert; after 12 h it warns; after 72 h it is critical", () => {
    expect(evaluatePublicationAlerts([row({ publishedPeriod: "2026-11-30", publishedPeriodFirstSeenAt: hoursAgo(3) }, "2026-10-31")], NOW)).toEqual([]);
    expect(evaluatePublicationAlerts([row({ publishedPeriod: "2026-11-30", publishedPeriodFirstSeenAt: hoursAgo(13) }, "2026-10-31")], NOW)[0]).toMatchObject({ condition: "published-not-ingested", severity: "warning" });
    expect(evaluatePublicationAlerts([row({ publishedPeriod: "2026-11-30", publishedPeriodFirstSeenAt: hoursAgo(80) }, "2026-10-31")], NOW)[0]).toMatchObject({ condition: "published-not-ingested", severity: "critical" });
  });

  it("repeated ingestion failure on a published period is critical immediately (3 failures)", () => {
    const a = evaluatePublicationAlerts([row({ publishedPeriod: "2026-11-30", publishedPeriodFirstSeenAt: hoursAgo(1) }, "2026-10-31", 3)], NOW);
    expect(a).toEqual([expect.objectContaining({ condition: "ingestion-failing", severity: "critical" })]);
  });

  it("source unavailable beyond 48 h warns; a rejected key is critical; a runner that stopped checking does NOT alert here", () => {
    expect(evaluatePublicationAlerts([row({ lastCheckOutcome: "source-unavailable", lastSuccessfulCheckAt: hoursAgo(50), lastCheckedAt: hoursAgo(1) }, "2026-10-31")], NOW)[0]).toMatchObject({ condition: "source-unavailable", severity: "warning" });
    expect(evaluatePublicationAlerts([row({ lastCheckOutcome: "credentials-rejected", lastSuccessfulCheckAt: hoursAgo(50), lastCheckedAt: hoursAgo(1) }, "2026-10-31")], NOW)[0]).toMatchObject({ severity: "critical" });
    expect(evaluatePublicationAlerts([row({ lastCheckOutcome: "source-unavailable", lastSuccessfulCheckAt: hoursAgo(20), lastCheckedAt: hoursAgo(1) }, "2026-10-31")], NOW)).toEqual([]);
    expect(evaluatePublicationAlerts([row({ lastCheckOutcome: "source-unavailable", lastSuccessfulCheckAt: hoursAgo(200), lastCheckedAt: hoursAgo(100) }, "2026-10-31")], NOW)).toEqual([]);
    // Never checked successfully (a newly added series): one transient 403 is not an alert; a run of failures is.
    expect(evaluatePublicationAlerts([row({ lastCheckOutcome: "source-unavailable", lastSuccessfulCheckAt: null, publishedPeriod: null, consecutiveCheckFailures: 1 }, "2026-10-31")], NOW)).toEqual([]);
    expect(evaluatePublicationAlerts([row({ lastCheckOutcome: "source-unavailable", lastSuccessfulCheckAt: null, publishedPeriod: null, consecutiveCheckFailures: 3 }, "2026-10-31")], NOW)[0]).toMatchObject({ condition: "source-unavailable", severity: "critical" });
    // A rejected API key never heals by itself: critical on the first failed check, even right after a success.
    expect(evaluatePublicationAlerts([row({ lastCheckOutcome: "credentials-rejected", lastSuccessfulCheckAt: null, publishedPeriod: null, consecutiveCheckFailures: 1 }, "2026-10-31")], NOW)[0]).toMatchObject({ severity: "critical" });
    expect(evaluatePublicationAlerts([row({ lastCheckOutcome: "credentials-rejected", lastSuccessfulCheckAt: hoursAgo(2), consecutiveCheckFailures: 1 }, "2026-10-31")], NOW)[0]).toMatchObject({ condition: "source-unavailable", severity: "critical" });
  });

  it("overdue publication beyond tolerance warns, and says the source is late", () => {
    const a = evaluatePublicationAlerts([row({}, "2026-10-31", 0, "stale")], NOW);
    expect(a).toEqual([expect.objectContaining({ condition: "publication-overdue", severity: "warning" })]);
  });
});

describe("alertsToNotify — deduplication and reminders", () => {
  const open = (over: Partial<OpenPublicationAlert>): OpenPublicationAlert => ({
    id: "a1", indicatorKey: "sbp:currentAccount", condition: "published-not-ingested", severity: "warning", detail: "d", openedAt: hoursAgo(100),
    lastNotifiedAt: hoursAgo(10), notifyCount: 1, isNew: false, escalated: false, ...over,
  });
  it("notifies new, escalated and never-notified alerts; suppresses recent repeats; reminds after 72 h", () => {
    expect(alertsToNotify([open({ isNew: true, lastNotifiedAt: null, notifyCount: 0 })], NOW)).toHaveLength(1);
    expect(alertsToNotify([open({ escalated: true })], NOW)).toHaveLength(1);
    expect(alertsToNotify([open({ lastNotifiedAt: null })], NOW)).toHaveLength(1);
    expect(alertsToNotify([open({})], NOW)).toHaveLength(0);
    expect(alertsToNotify([open({ lastNotifiedAt: hoursAgo(72) })], NOW)).toHaveLength(1);
    expect(alertsToNotify([open({ lastNotifiedAt: "garbage" })], NOW)).toHaveLength(0);
  });
});
