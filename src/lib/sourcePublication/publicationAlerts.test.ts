import { describe, it, expect, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

vi.mock("@/lib/cronLogging", () => ({ logCronRun: vi.fn() }));
vi.mock("@/lib/email/resend", () => ({ sendEmail: vi.fn() }));
vi.mock("@/lib/data/sbpCanonicalStore", () => ({ getCanonicalFreshnessSummary: vi.fn(async () => []) }));
vi.mock("@/lib/economicCalendar/sourceHealthTracker", () => ({ getSourceHealthSummary: vi.fn(async () => []) }));
vi.mock("@/lib/supabase/publicDataClient", () => ({ createPublicDataClient: vi.fn() }));

const { runPublicationAlerts, buildPublicationAlertEmail } = await import("@/lib/sourcePublication/publicationAlerts");

const NOW = new Date("2026-12-12T12:00:00Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString();

const statusRow = (key: string, published: string, firstSeenHoursAgo: number) => ({
  indicator_key: key, source_name: "sbp-easydata", source_series_key: "TS_X", published_period: published, source_refreshed_on: null, evidence_method: "meta",
  published_period_first_seen_at: hoursAgo(firstSeenHoursAgo), last_checked_at: hoursAgo(1), last_check_outcome: "ok", last_check_error: null,
  last_successful_check_at: hoursAgo(1), consecutive_check_failures: 0,
});

function fakeClient(handlers: Record<string, (args: Record<string, unknown>) => { data?: unknown; error?: { code?: string; message: string } | null }>) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const client = {
    rpc: vi.fn(async (fn: string, args: Record<string, unknown>) => {
      calls.push({ fn, args });
      const h = handlers[fn];
      if (!h) return { data: null, error: { code: "PGRST202", message: "not found" } };
      const r = h(args);
      return { data: r.data ?? null, error: r.error ?? null };
    }),
  } as unknown as SupabaseClient;
  return { client, calls };
}

const baseDeps = (client: SupabaseClient, over: Record<string, unknown> = {}) => ({
  client,
  secret: "s3cret",
  recipient: "ops@example.com",
  now: NOW,
  getLedgerSummary: async () => [{ indicatorKey: "sbp:currentAccount", latestObservationPeriod: "2026-10-31" }],
  getSourceHealth: async () => [],
  send: vi.fn(async () => ({ success: true, id: "em_1" })),
  log: vi.fn(async () => undefined),
  ...over,
});

describe("runPublicationAlerts", () => {
  it("before migration 0066: logs 'skipped' and does nothing else", async () => {
    const { client, calls } = fakeClient({});
    const deps = baseDeps(client);
    const r = await runPublicationAlerts(deps);
    expect(r.status).toBe("skipped");
    expect(calls.map((c) => c.fn)).toEqual(["get_source_publication_status"]);
    expect(deps.send).not.toHaveBeenCalled();
  });

  it("an unreadable ledger never reconciles (no false alerts opened, no real ones resolved)", async () => {
    const { client, calls } = fakeClient({ get_source_publication_status: () => ({ data: [statusRow("sbp:currentAccount", "2026-11-30", 20)] }) });
    const r = await runPublicationAlerts(baseDeps(client, { getLedgerSummary: async () => [] }));
    expect(r.status).toBe("failure");
    expect(calls.some((c) => c.fn === "reconcile_source_publication_alerts")).toBe(false);
  });

  it("opens a gap alert, e-mails one digest, marks it notified; the same open alert is not e-mailed again next day", async () => {
    let notifiedAt: string | null = null;
    let isNew = true;
    const { client, calls } = fakeClient({
      get_source_publication_status: () => ({ data: [statusRow("sbp:currentAccount", "2026-11-30", 20)] }),
      reconcile_source_publication_alerts: (args) => {
        const active = args.p_active as { indicator_key: string; condition: string; severity: string; detail: string }[];
        const rows = active.map((a) => ({ id: "al_1", indicator_key: a.indicator_key, condition: a.condition, severity: a.severity, detail: a.detail, opened_at: hoursAgo(1), last_notified_at: notifiedAt, notify_count: notifiedAt ? 1 : 0, is_new: isNew, escalated: false }));
        return { data: rows };
      },
      mark_source_publication_alerts_notified: () => {
        notifiedAt = NOW.toISOString();
        return { data: 1 };
      },
    });
    const deps = baseDeps(client);
    const first = await runPublicationAlerts(deps);
    expect(first.open).toHaveLength(1);
    expect(first.open[0]).toMatchObject({ condition: "published-not-ingested", severity: "warning" });
    expect(deps.send).toHaveBeenCalledTimes(1);
    expect(calls.filter((c) => c.fn === "mark_source_publication_alerts_notified")).toHaveLength(1);
    const reconcileArgs = calls.find((c) => c.fn === "reconcile_source_publication_alerts")!.args;
    expect(reconcileArgs.p_scope).toEqual(["sbp:currentAccount"]);

    isNew = false;
    const second = await runPublicationAlerts(deps);
    expect(second.notified).toHaveLength(0);
    expect(deps.send).toHaveBeenCalledTimes(1);
  });

  it("a failed e-mail is not marked notified, so the next run retries it", async () => {
    const { client, calls } = fakeClient({
      get_source_publication_status: () => ({ data: [statusRow("sbp:currentAccount", "2026-11-30", 20)] }),
      reconcile_source_publication_alerts: () => ({ data: [{ id: "al_1", indicator_key: "sbp:currentAccount", condition: "published-not-ingested", severity: "warning", detail: "d", opened_at: hoursAgo(1), last_notified_at: null, notify_count: 0, is_new: true, escalated: false }] }),
    });
    const r = await runPublicationAlerts(baseDeps(client, { send: vi.fn(async () => ({ success: false, error: "rate limited" })) }));
    expect(r.status).toBe("failure");
    expect(calls.some((c) => c.fn === "mark_source_publication_alerts_notified")).toBe(false);
  });

  it("a series still awaiting publication produces no alert and no e-mail", async () => {
    const { client, calls } = fakeClient({
      get_source_publication_status: () => ({ data: [statusRow("sbp:currentAccount", "2026-10-31", 600)] }),
      reconcile_source_publication_alerts: () => ({ data: [] }),
    });
    const deps = baseDeps(client);
    const r = await runPublicationAlerts(deps);
    expect(calls.find((c) => c.fn === "reconcile_source_publication_alerts")!.args.p_active).toEqual([]);
    expect(r.status).toBe("success");
    expect(deps.send).not.toHaveBeenCalled();
  });
});

describe("buildPublicationAlertEmail", () => {
  it("groups by condition and contains no URL or credential", () => {
    const e = buildPublicationAlertEmail([
      { id: "1", indicatorKey: "sbp:currentAccount", condition: "published-not-ingested", severity: "critical", detail: "the source published 2026-11-30 <b>", openedAt: hoursAgo(80), lastNotifiedAt: null, notifyCount: 0, isNew: true, escalated: false },
    ]);
    expect(e.subject).toContain("CRITICAL");
    expect(e.text).toContain("sbp:currentAccount");
    expect(e.html).toContain("&lt;b&gt;");
    expect(`${e.text}${e.html}`).not.toMatch(/https?:\/\/|api_key|secret/i);
  });
});
