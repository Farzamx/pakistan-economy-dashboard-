// Phase 1 (M2): the operations and intelligence readers must call only the secret-checked database functions from 0062a (read_*), always pass the
// worker secret, never fall back to the old public get_* functions, and fail closed (no database call, empty result) when the secret is missing.
// createPublicDataClient is mocked: no database or network access.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const rpcMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/publicDataClient", () => ({ createPublicDataClient: () => ({ rpc: rpcMock }) }));

import { getCronRunHistory } from "@/lib/cronLogging";
import { getSyncTriggerHistory } from "@/lib/syncTriggerLog";
import { getSourceHealthSummary } from "@/lib/economicCalendar/sourceHealthTracker";
import { getSourceBenchmarkStats, getPublicationLeadStats } from "@/lib/syncBenchmark";
import { readRecentMacroIntelligenceSnapshots } from "@/lib/data/macroIntelligenceSnapshots";
import { getLatestWeeklyIntelligenceSnapshot } from "@/lib/data/weeklyIntelligence";

const SECRET = "test-worker-secret";

const READERS: { name: string; call: () => Promise<unknown>; rpc: string; args: Record<string, unknown>; empty: unknown }[] = [
  { name: "getCronRunHistory", call: () => getCronRunHistory("job-x", 5), rpc: "read_cron_run_history", args: { p_job_name: "job-x", p_limit: 5 }, empty: [] },
  { name: "getSyncTriggerHistory", call: () => getSyncTriggerHistory(7), rpc: "read_sync_trigger_history", args: { p_limit: 7 }, empty: [] },
  { name: "getSourceHealthSummary", call: () => getSourceHealthSummary(24), rpc: "read_source_health_summary", args: { p_since_hours: 24 }, empty: [] },
  { name: "getSourceBenchmarkStats", call: () => getSourceBenchmarkStats(48), rpc: "read_source_benchmark_stats", args: { p_since_hours: 48 }, empty: [] },
  { name: "getPublicationLeadStats", call: () => getPublicationLeadStats(30), rpc: "read_publication_lead_stats", args: { p_since_days: 30 }, empty: [] },
  { name: "readRecentMacroIntelligenceSnapshots", call: () => readRecentMacroIntelligenceSnapshots(3), rpc: "read_recent_macro_intelligence_snapshots", args: { p_limit: 3 }, empty: [] },
  { name: "getLatestWeeklyIntelligenceSnapshot", call: () => getLatestWeeklyIntelligenceSnapshot(), rpc: "read_latest_weekly_intelligence_snapshot", args: {}, empty: null },
];

beforeEach(() => {
  rpcMock.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("operations and intelligence readers (0062a)", () => {
  for (const r of READERS) {
    it(`${r.name} calls ${r.rpc} with the worker secret`, async () => {
      vi.stubEnv("NOTIFICATION_WORKER_SECRET", SECRET);
      rpcMock.mockResolvedValueOnce({ data: r.empty === null ? null : [], error: null });
      await r.call();
      expect(rpcMock).toHaveBeenCalledTimes(1);
      expect(rpcMock).toHaveBeenCalledWith(r.rpc, { p_internal_secret: SECRET, ...r.args });
    });

    it(`${r.name} makes no database call and returns an empty result without the secret`, async () => {
      vi.stubEnv("NOTIFICATION_WORKER_SECRET", "");
      expect(await r.call()).toEqual(r.empty);
      expect(rpcMock).not.toHaveBeenCalled();
    });

    it(`${r.name} returns an empty result when the database refuses (e.g. wrong secret)`, async () => {
      vi.stubEnv("NOTIFICATION_WORKER_SECRET", SECRET);
      rpcMock.mockResolvedValueOnce({ data: null, error: { code: "42501", message: "unauthorized" } });
      expect(await r.call()).toEqual(r.empty);
    });
  }

  it("no application source calls the old public get_* readers", () => {
    const OLD = /\.rpc\(\s*["'](get_cron_run_history|get_sync_trigger_history|get_source_health_summary|get_source_benchmark_stats|get_publication_lead_stats|get_recent_macro_intelligence_snapshots|get_latest_weekly_intelligence_snapshot)["']/;
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) && OLD.test(fs.readFileSync(p, "utf8"))) offenders.push(p);
      }
    };
    walk(path.join(process.cwd(), "src"));
    expect(offenders).toEqual([]);
  });
});
