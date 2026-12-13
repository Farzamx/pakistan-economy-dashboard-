// Phase 4 (Observation Contract & Provenance Migration) tests for the
// canonical write path in ingestSeries(). No live SBP or Supabase
// connectivity: getCanonicalSbpHistory is mocked, and the Supabase client
// passed to ingestSeries() is a plain object with a mocked .rpc(). series.fetch
// is supplied directly per test, so sbp.ts's real HTTP/curl transport is
// never exercised here either.
//
// Scope: this file proves what the TypeScript write path sends to
// resolve_canonical_observation/ingest_raw_observation. It cannot execute
// supabase/migrations/0051_canonical_observation_provenance.sql itself or the
// SQL-level unchanged-value short-circuit inside that RPC — there is no local
// Postgres in this repo's test setup (see docs/local-ingestion-setup.md; the
// only Supabase instance in this project is the one linked in
// supabase/.temp/linked-project.json). That SQL logic is unmodified by this
// migration (see the migration's own comment) and was exercised for real
// against the live database in prior phases (Phase 2C/2A) via manual
// production-command verification, not via this unit suite.

import { describe, it, expect, vi, beforeEach } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { SbpSeries } from "@/lib/data/sbp";
import { assertEnvIsolated } from "@/lib/testUtils/productionIsolation";
import { readFileSync } from "node:fs";
import path from "node:path";
import { SourceRequestGate } from "@/lib/sourcePublication/sbpRunPlan";
import { EXTRA_SERIES_KEYS, PUBLICATION_CHECK_JOB_NAME, expectedTargetRefusal, ingestSeries, parseOnly, parseRunMode, type IngestibleSeries } from "./ingestSbp";

// Phase F.2b-S: importing ./ingestSbp is now inert (its start-up sits behind runIfEntryPoint()), so this file
// needs none of the protection Phase F.2b-R had to add here — the `process.exit` stub and the explanatory block
// were removed because nothing calls main() any more (verified by removing them and by
// scripts/ingestScriptsEntrySafety.test.ts, which also proves the import is inert).

const getCanonicalSbpHistoryMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/data/sbpCanonicalStore", () => ({
  getCanonicalSbpHistory: getCanonicalSbpHistoryMock,
}));

const SECRET = "test-notification-worker-secret";
const RUN_ID = "11111111-1111-1111-1111-111111111111";

function fakeSbpSeries(overrides: Partial<SbpSeries> = {}): SbpSeries {
  return {
    seriesKey: "TS_GP_BAM_M2_W.M000070",
    seriesName: "Money Supply M2",
    unit: "Million Rupees",
    latestValue: 100,
    latestDate: "2026-07-31",
    previousValue: 95,
    previousDate: "2026-06-30",
    history: [{ date: "2026-07-31", value: 100 }],
    lastUpdated: "2026-08-12T14:20:23.029Z",
    ...overrides,
  };
}

function fakeSeries(overrides: Partial<IngestibleSeries> = {}): IngestibleSeries {
  return {
    label: "moneySupplyM2",
    indicatorKey: "sbp:moneySupplyM2",
    provider: "sbp-easydata",
    qualityStatus: "official",
    buildSourceReference: (live) => ({ endpoint: `https://easydata.sbp.org.pk/api/v1/series/${live.seriesKey}/data` }),
    fetch: async () => fakeSbpSeries(),
    ...overrides,
  };
}

function fakeSupabase(): { rpc: ReturnType<typeof vi.fn> } {
  return {
    rpc: vi.fn().mockImplementation((fn: string) => {
      if (fn === "ingest_raw_observation") {
        return Promise.resolve({ data: { success: true, inserted: true, raw_observation_id: "raw-1" }, error: null });
      }
      if (fn === "resolve_canonical_observation") {
        return Promise.resolve({ data: { success: true, changed: true, canonical_id: "canon-1" }, error: null });
      }
      throw new Error(`unexpected rpc call: ${fn}`);
    }),
  };
}

function resolveCalls(supabase: { rpc: ReturnType<typeof vi.fn> }) {
  return supabase.rpc.mock.calls.filter((c) => c[0] === "resolve_canonical_observation");
}

function rawCalls(supabase: { rpc: ReturnType<typeof vi.fn> }) {
  return supabase.rpc.mock.calls.filter((c) => c[0] === "ingest_raw_observation");
}

beforeEach(() => {
  getCanonicalSbpHistoryMock.mockReset();
});

describe("ingestSeries — Observation Contract provenance (Phase 4)", () => {
  it("populates fetched_at from the fetch's own lastUpdated for a brand-new observation", async () => {
    getCanonicalSbpHistoryMock.mockResolvedValue([]);
    const supabase = fakeSupabase();
    const series = fakeSeries();

    await ingestSeries(supabase as unknown as SupabaseClient, SECRET, RUN_ID, series);

    const calls = resolveCalls(supabase);
    expect(calls).toHaveLength(1);
    expect(calls[0][1].p_fetched_at).toBe("2026-08-12T14:20:23.029Z");
  });

  it("persists source_series_id as the provider's native series key, not the internal indicator key", async () => {
    getCanonicalSbpHistoryMock.mockResolvedValue([]);
    const supabase = fakeSupabase();
    const series = fakeSeries({ indicatorKey: "sbp:moneySupplyM2" });

    await ingestSeries(supabase as unknown as SupabaseClient, SECRET, RUN_ID, series);

    const call = resolveCalls(supabase)[0];
    expect(call[1].p_source_series_id).toBe("TS_GP_BAM_M2_W.M000070");
    expect(call[1].p_source_series_id).not.toBe(series.indicatorKey);
  });

  it("persists quality_status from the series descriptor", async () => {
    getCanonicalSbpHistoryMock.mockResolvedValue([]);
    const supabase = fakeSupabase();
    const series = fakeSeries({ qualityStatus: "official" });

    await ingestSeries(supabase as unknown as SupabaseClient, SECRET, RUN_ID, series);

    expect(resolveCalls(supabase)[0][1].p_quality_status).toBe("official");
  });

  it("persists source_reference built by the series descriptor", async () => {
    getCanonicalSbpHistoryMock.mockResolvedValue([]);
    const supabase = fakeSupabase();
    const series = fakeSeries();

    await ingestSeries(supabase as unknown as SupabaseClient, SECRET, RUN_ID, series);

    const ref = resolveCalls(supabase)[0][1].p_source_reference;
    expect(ref).toEqual({ endpoint: "https://easydata.sbp.org.pk/api/v1/series/TS_GP_BAM_M2_W.M000070/data" });
  });

  it("leaves release_date null when the source does not provide one (never fabricated)", async () => {
    getCanonicalSbpHistoryMock.mockResolvedValue([]);
    const supabase = fakeSupabase();
    const series = fakeSeries();

    await ingestSeries(supabase as unknown as SupabaseClient, SECRET, RUN_ID, series);

    expect(resolveCalls(supabase)[0][1].p_release_date).toBeNull();
  });

  it("leaves source_updated_at null when the source does not provide one (never fabricated)", async () => {
    getCanonicalSbpHistoryMock.mockResolvedValue([]);
    const supabase = fakeSupabase();
    const series = fakeSeries();

    await ingestSeries(supabase as unknown as SupabaseClient, SECRET, RUN_ID, series);

    expect(resolveCalls(supabase)[0][1].p_source_updated_at).toBeNull();
  });

  it("never puts an api_key or authenticated URL in source_reference", async () => {
    getCanonicalSbpHistoryMock.mockResolvedValue([]);
    const supabase = fakeSupabase();
    const series = fakeSeries();

    await ingestSeries(supabase as unknown as SupabaseClient, SECRET, RUN_ID, series);

    const refText = JSON.stringify(resolveCalls(supabase)[0][1].p_source_reference);
    expect(refText).not.toContain("api_key");
    expect(refText).not.toContain(SECRET);
  });

  it("a changed value still attempts a write (a revision, not an overwrite of history)", async () => {
    getCanonicalSbpHistoryMock.mockResolvedValue([
      { observationPeriod: "2026-07-31", value: 95, unit: "Million Rupees", seriesName: "Money Supply M2", sourceProvider: "sbp-easydata", vintage: "2026-08-01T00:00:00.000Z" },
    ]);
    const supabase = fakeSupabase();
    const series = fakeSeries({ fetch: async () => fakeSbpSeries({ history: [{ date: "2026-07-31", value: 100 }] }) });

    const outcome = await ingestSeries(supabase as unknown as SupabaseClient, SECRET, RUN_ID, series);

    expect(outcome.status).toBe("updated");
    expect(resolveCalls(supabase)).toHaveLength(1);
    expect(resolveCalls(supabase)[0][1].p_value).toBe(100);
  });

  it("an unchanged observation never calls resolve_canonical_observation at all", async () => {
    getCanonicalSbpHistoryMock.mockResolvedValue([
      { observationPeriod: "2026-07-31", value: 100, unit: "Million Rupees", seriesName: "Money Supply M2", sourceProvider: "sbp-easydata", vintage: "2026-08-01T00:00:00.000Z" },
    ]);
    const supabase = fakeSupabase();
    const series = fakeSeries({ fetch: async () => fakeSbpSeries({ history: [{ date: "2026-07-31", value: 100 }] }) });

    const outcome = await ingestSeries(supabase as unknown as SupabaseClient, SECRET, RUN_ID, series);

    expect(outcome.status).toBe("unchanged");
    expect(resolveCalls(supabase)).toHaveLength(0);
  });

  it("existing ingest_raw_observation call shape is unchanged by the Phase 4 provenance fields", async () => {
    getCanonicalSbpHistoryMock.mockResolvedValue([]);
    const supabase = fakeSupabase();
    const series = fakeSeries();

    await ingestSeries(supabase as unknown as SupabaseClient, SECRET, RUN_ID, series);

    const call = rawCalls(supabase)[0];
    expect(call[1]).toMatchObject({
      p_internal_secret: SECRET,
      p_indicator_key: series.indicatorKey,
      p_provider: series.provider,
      p_observation_period: "2026-07-31",
      p_value: 100,
      p_unit: "Million Rupees",
      p_ingestion_run_id: RUN_ID,
    });
    expect(call[1]).not.toHaveProperty("p_fetched_at");
    expect(call[1]).not.toHaveProperty("p_source_series_id");
  });

  it("passes the internal secret through resolve_canonical_observation unchanged", async () => {
    getCanonicalSbpHistoryMock.mockResolvedValue([]);
    const supabase = fakeSupabase();
    const series = fakeSeries();

    await ingestSeries(supabase as unknown as SupabaseClient, SECRET, RUN_ID, series);

    expect(resolveCalls(supabase)[0][1].p_internal_secret).toBe(SECRET);
  });
});

describe("isolation (Phase F.2b-R / F.2b-S)", () => {
  it("after importing ./ingestSbp this worker still holds only dead credentials (defence in depth: the import is inert AND the worker is scrubbed)", () => {
    expect(() => assertEnvIsolated(process.env as Record<string, string | undefined>)).not.toThrow();
    expect(process.env.NEXT_PUBLIC_SUPABASE_URL).toBe("http://127.0.0.1:9");
    expect(process.env.NOTIFICATION_WORKER_SECRET).toMatch(/^dead-/);
  });
});

describe("Phase 6 — runner safety (edge refusal, duplicates, revisions, run modes)", () => {
  it("case 6 — an HTTP 403 is never retried and blocks every later series in the run without a request", async () => {
    getCanonicalSbpHistoryMock.mockResolvedValue([]);
    const gate = new SourceRequestGate(0);
    const blocked = vi.fn(async () => { throw new Error("SBP EasyData API returned 403 for TS_GP_BAM_M2_W.M000070"); });
    await expect(ingestSeries(fakeSupabase() as unknown as SupabaseClient, SECRET, RUN_ID, fakeSeries({ fetch: blocked }), gate)).rejects.toThrow("returned 403");
    expect(blocked).toHaveBeenCalledTimes(1);
    expect(gate.blocked).toContain("403");

    const next = vi.fn(async () => fakeSbpSeries());
    await expect(ingestSeries(fakeSupabase() as unknown as SupabaseClient, SECRET, RUN_ID, fakeSeries({ label: "cpiInflation", fetch: next }), gate)).rejects.toThrow("not requested");
    expect(next).not.toHaveBeenCalled();
  });

  it("case 7 — a duplicate observation (same period, same value) writes nothing", async () => {
    getCanonicalSbpHistoryMock.mockResolvedValue([{ observationPeriod: "2026-07-31", value: 100, unit: "Million Rupees" }]);
    const supabase = fakeSupabase();
    const out = await ingestSeries(supabase as unknown as SupabaseClient, SECRET, RUN_ID, fakeSeries());
    expect(out).toMatchObject({ status: "unchanged", periodsWritten: 0, latestPeriod: "2026-07-31", seriesKey: "TS_GP_BAM_M2_W.M000070" });
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it("case 8 — an SBP revision of a historical period is written through the ledger's revision path (raw + resolve), once", async () => {
    getCanonicalSbpHistoryMock.mockResolvedValue([
      { observationPeriod: "2026-06-30", value: 95, unit: "Million Rupees" },
      { observationPeriod: "2026-07-31", value: 100, unit: "Million Rupees" },
    ]);
    const supabase = fakeSupabase();
    const revised = fakeSbpSeries({ history: [{ date: "2026-06-30", value: 96.5 }, { date: "2026-07-31", value: 100 }] });
    const out = await ingestSeries(supabase as unknown as SupabaseClient, SECRET, RUN_ID, fakeSeries({ fetch: async () => revised }));
    expect(out).toMatchObject({ status: "updated", periodsWritten: 1 });
    expect(rawCalls(supabase).map((c) => [c[1].p_observation_period, c[1].p_value])).toEqual([["2026-06-30", 96.5]]);
    expect(resolveCalls(supabase)).toHaveLength(1);
  });

  it("selects the run mode from argv; the default stays the full sweep", () => {
    expect(parseRunMode([])).toBe("sweep");
    expect(parseRunMode(["--targeted"])).toBe("targeted");
  });

  it("--only limits a run to known series and refuses a typo instead of silently doing nothing", () => {
    expect(parseOnly([], ["a", "b"])).toBeNull();
    expect(parseOnly(["--targeted", "--only=a,b"], ["a", "b", "c"])).toEqual(["a", "b"]);
    expect(() => parseOnly(["--only=a,typo"], ["a", "b"])).toThrow(/unknown series typo/);
    expect(() => parseOnly(["--only="], ["a"])).toThrow();
  });

  it("pins the extra series' SBP keys to what their fetchers request", () => {
    expect(EXTRA_SERIES_KEYS).toEqual({ foodInflationUrban: "TS_GP_PT_CPI_M.P00041516", moneySupplyM2YoyGrowth: "TS_GP_BAM_M2_W.M000500" });
    const sbpSource = readFileSync(path.resolve(__dirname, "../src/lib/data/sbp.ts"), "utf8");
    expect(sbpSource).toContain(`FOOD_INFLATION_URBAN_SERIES_KEY = "${EXTRA_SERIES_KEYS.foodInflationUrban}"`);
    expect(sbpSource).toContain(`M2_YOY_GROWTH_SERIES_KEY = "${EXTRA_SERIES_KEYS.moneySupplyM2YoyGrowth}"`);
  });
});

// Phase 6 (G1): the in-script second layer of the Production guard. The workflow runs scripts/verifyRunnerTarget.ts first; this
// check inside ingestSbp.ts runs again before the lock, the worker-secret check and any network call, so a workflow edit that
// drops the guard step still cannot point a declared-Production run at another project.
describe("expectedTargetRefusal — PEIC_EXPECTED_SUPABASE_REF (Phase 6 G1)", () => {
  const b64url = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const fakeJwt = (claims: Record<string, unknown>) => `${b64url({ alg: "HS256" })}.${b64url(claims)}.ZmFrZQ`;
  const PROD = "jmephdhyglbsetdthgby";
  const STG = "gtqxrqgwrmcvamhkbpvi";
  const prodEnv = (o: Record<string, string | undefined> = {}) => ({
    PEIC_EXPECTED_SUPABASE_REF: PROD,
    NEXT_PUBLIC_SUPABASE_URL: `https://${PROD}.supabase.co`,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: fakeJwt({ ref: PROD, role: "anon" }),
    NOTIFICATION_WORKER_SECRET: "fake-worker-value",
    SBP_EASYDATA_API_KEY: "fake-sbp-value",
    ...o,
  });

  it("is inert when no target is declared (the laptop and the Staging test runner keep their existing behaviour)", () => {
    expect(expectedTargetRefusal({})).toBeNull();
    expect(expectedTargetRefusal({ PEIC_EXPECTED_SUPABASE_REF: "  ", NEXT_PUBLIC_SUPABASE_URL: `https://${STG}.supabase.co` })).toBeNull();
  });

  it("accepts a complete, matching Production environment", () => {
    expect(expectedTargetRefusal(prodEnv())).toBeNull();
  });

  it("refuses Staging values, a service-role key, a missing secret and an unknown declared ref", () => {
    expect(expectedTargetRefusal(prodEnv({ NEXT_PUBLIC_SUPABASE_URL: `https://${STG}.supabase.co` }))).toBe("NEXT_PUBLIC_SUPABASE_URL is the staging project, not production");
    expect(expectedTargetRefusal(prodEnv({ NEXT_PUBLIC_SUPABASE_ANON_KEY: fakeJwt({ ref: STG, role: "anon" }) }))).toBe("NEXT_PUBLIC_SUPABASE_ANON_KEY belongs to the staging project, not production");
    expect(expectedTargetRefusal(prodEnv({ SUPABASE_SERVICE_ROLE_KEY: "x-fake" }))).toMatch(/service-role key/);
    expect(expectedTargetRefusal(prodEnv({ NOTIFICATION_WORKER_SECRET: undefined }))).toBe("environment secret NOTIFICATION_WORKER_SECRET is missing or empty");
    expect(expectedTargetRefusal(prodEnv({ SBP_EASYDATA_API_KEY: "" }))).toBe("environment secret SBP_EASYDATA_API_KEY is missing or empty");
    expect(expectedTargetRefusal(prodEnv({ PEIC_EXPECTED_SUPABASE_REF: "abcdefghijklmnopqrst" }))).toBe("PEIC_EXPECTED_SUPABASE_REF is not a known PEIC project");
  });

  it("main() runs the check before the lock, the worker-secret check and any SBP or database call", () => {
    const src = readFileSync(path.resolve(__dirname, "ingestSbp.ts"), "utf8");
    const main = src.slice(src.indexOf("async function main("));
    const at = (needle: string) => {
      const i = main.indexOf(needle);
      expect(i, needle).toBeGreaterThan(-1);
      return i;
    };
    const guard = at("expectedTargetRefusal(process.env)");
    expect(guard).toBeLessThan(at("const internalSecret = process.env.NOTIFICATION_WORKER_SECRET"));
    expect(guard).toBeLessThan(at("acquireRunLock("));
    expect(guard).toBeLessThan(at("ensureNetworkOrExit("));
    expect(guard).toBeLessThan(at("getSupabase()"));
    expect(guard).toBeLessThan(at("runTargeted("));
  });

  it("the targeted mode logs under the job name the GitHub runner watchdog monitors", () => {
    expect(PUBLICATION_CHECK_JOB_NAME).toBe("sbp-publication-check");
  });
});
