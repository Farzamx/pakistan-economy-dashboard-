// Market fallback snapshot writes (docs/market-snapshot-writes.md, docs/m1-market-snapshot-code-remediation-report.md):
//   * opt-in: page rendering, builds and ISR revalidation never write; only the CRON_SECRET-authenticated freshness job does;
//   * through the secret-checked write_market_fallback_snapshot RPC (never the old unauthenticated upsert), with the server-side worker secret;
//   * durable: the job does not finish while a write is in flight; ordered per symbol; a stale value cannot overwrite a newer one.
// The Supabase client is mocked: no network, no database.

import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Kpi } from "@/data/kpiData";

type RpcResult = { error: { message: string } | null };
const calls: { fn: string; args: Record<string, unknown>; startedAt: number; endedAt?: number }[] = [];
let rpcImpl: (fn: string, args: Record<string, unknown>) => Promise<RpcResult> = async () => ({ error: null });
const rpc = vi.fn(async (fn: string, args: Record<string, unknown>) => {
  const call: (typeof calls)[number] = { fn, args, startedAt: Date.now() };
  calls.push(call);
  const r = await rpcImpl(fn, args);
  call.endedAt = Date.now();
  return r;
});
vi.mock("@/lib/supabase/publicDataClient", () => ({ createPublicDataClient: () => ({ rpc }) }));

const audit = vi.fn();
vi.mock("@/lib/data/globalMarketsFreshnessAudit", () => ({ auditGlobalMarketsFreshness: () => audit() }));
vi.mock("@/lib/cronLogging", () => ({ logCronRun: vi.fn(async () => undefined) }));
// The cron job must not fetch the Pakistan ETF or any other stock-market quote (stock-market removal, docs/stock-market-feature-removal-report.md).
const marketData = vi.fn();
vi.mock("@/lib/data/yfinance", () => new Proxy({}, { get: (_t, name) => (name === "then" ? undefined : (...args: unknown[]) => marketData(name, ...args)) }));

const { resolveWithPersistedFallback, savePersistedSnapshot, snapshotWritesEnabled, withSnapshotWrites, SNAPSHOT_WRITE_RPC } = await import("./marketFallbackSnapshot");

const SECRET = "test-worker-secret-0123456789abcdef";
const writes = () => calls.filter((c) => c.fn === SNAPSHOT_WRITE_RPC);
const kpi = (value: string, latestDate = "2026-11-27", extra: Partial<Kpi> = {}) => ({ title: "Gold", value, unit: "$/oz", source: "test", latestDate, ...extra }) as unknown as Kpi;
const FALLBACK = kpi("1", "2026-01-01");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let logged: string[] = [];

beforeEach(() => {
  calls.length = 0;
  rpc.mockClear();
  rpcImpl = async () => ({ error: null });
  audit.mockReset();
  marketData.mockReset();
  process.env.NOTIFICATION_WORKER_SECRET = SECRET;
  logged = [];
  for (const m of ["error", "warn", "log"] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => { logged.push(a.map(String).join(" ")); });
});
afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.NOTIFICATION_WORKER_SECRET;
});

describe("the write gate", () => {
  it("outside the job (a render, a build, a revalidation) nothing is written", async () => {
    expect(snapshotWritesEnabled()).toBe(false);
    await savePersistedSnapshot("gold", kpi("2650"), "test");
    const live = await resolveWithPersistedFallback("gold", async () => kpi("2650"), FALLBACK);
    expect(live.sourceStatus).toBe("live"); // the page still gets the live value
    expect(writes()).toHaveLength(0);
  });

  it("does not leak: concurrent work outside the job stays read-only, and the gate closes when the job ends", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const job = withSnapshotWrites(async () => { await gate; await savePersistedSnapshot("silver", kpi("31"), "job"); });
    await savePersistedSnapshot("gold", kpi("2650"), "visitor");
    release();
    await job;
    expect(writes().map((c) => c.args.p_symbol_key)).toEqual(["silver"]);
    expect(snapshotWritesEnabled()).toBe(false);
  });
});

describe("1-5. the secret-checked RPC", () => {
  it("1-2. calls write_market_fallback_snapshot with the database's parameter names and the right values", async () => {
    await withSnapshotWrites(() => resolveWithPersistedFallback("gold", async () => kpi("2650"), FALLBACK));
    expect(SNAPSHOT_WRITE_RPC).toBe("write_market_fallback_snapshot");
    expect(writes()).toHaveLength(1);
    expect(Object.keys(writes()[0].args).sort()).toEqual(["p_internal_secret", "p_kpi_json", "p_source", "p_symbol_key"]);
    expect(writes()[0].args).toMatchObject({ p_symbol_key: "gold", p_source: "test", p_internal_secret: SECRET });
    expect((writes()[0].args.p_kpi_json as Kpi).value).toBe("2650");
    expect(calls.some((c) => c.fn === "upsert_market_fallback_snapshot")).toBe(false); // never the old, unauthenticated writer
  });

  it("3. the secret comes only from the server environment; the module is server-only and is not imported by client code", () => {
    const src = fs.readFileSync(path.resolve("src/lib/marketFallbackSnapshot.ts"), "utf8");
    expect(src).toMatch(/process\.env\.NOTIFICATION_WORKER_SECRET/);
    expect(src).toMatch(/from "node:async_hooks"/); // cannot be bundled for the browser
    expect(src).not.toMatch(/NEXT_PUBLIC_[A-Z_]*SECRET/);
    const clientFiles: string[] = [];
    const walk = (d: string) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.(ts|tsx)$/.test(e.name) && /^["']use client["']/m.test(fs.readFileSync(p, "utf8"))) clientFiles.push(p); } };
    walk(path.resolve("src"));
    for (const f of clientFiles) expect(fs.readFileSync(f, "utf8"), f).not.toMatch(/marketFallbackSnapshot|NOTIFICATION_WORKER_SECRET/);
  });

  it("4. the secret never appears in logs, including when the database returns an error", async () => {
    rpcImpl = async () => ({ error: { message: "unauthorized" } });
    await withSnapshotWrites(async () => { await savePersistedSnapshot("gold", kpi("2650"), "test"); });
    rpcImpl = async () => { throw new Error("network down"); };
    await withSnapshotWrites(async () => { await savePersistedSnapshot("gold", kpi("2651"), "test"); });
    expect(logged.join("\n")).toMatch(/snapshot write (failed|threw) for gold/);
    expect(logged.join("\n")).not.toContain(SECRET);
  });

  it("5. a missing secret skips the write with a constant message and never falls back to the old writer", async () => {
    delete process.env.NOTIFICATION_WORKER_SECRET;
    const r = await withSnapshotWrites(() => resolveWithPersistedFallback("gold", async () => kpi("2650"), FALLBACK));
    expect(r.value).toBe("2650");
    expect(calls).toHaveLength(0);
    expect(logged.join("\n")).toMatch(/worker secret is not configured/);
  });
});

describe("6-7, 15. durability", () => {
  it("6. a failing write does not break the primary data the caller receives", async () => {
    rpcImpl = async () => { throw new Error("db down"); };
    const r = await withSnapshotWrites(() => resolveWithPersistedFallback("gold", async () => kpi("2650"), FALLBACK));
    expect(r).toMatchObject({ value: "2650", sourceStatus: "live" });
  });

  it("7 + 15. the job does not finish until every write has finished, even one started without await", async () => {
    rpcImpl = async () => { await sleep(40); return { error: null }; };
    let finished = 0;
    await withSnapshotWrites(async () => {
      void savePersistedSnapshot("gold", kpi("2650"), "fire-and-forget");
      void savePersistedSnapshot("silver", kpi("31"), "fire-and-forget");
    });
    finished = Date.now();
    expect(writes()).toHaveLength(2);
    for (const w of writes()) expect(w.endedAt).toBeDefined();
    for (const w of writes()) expect(w.endedAt!).toBeLessThanOrEqual(finished);
  });

  it("15. the cron route responds only after its writes have completed", async () => {
    process.env.CRON_SECRET = "test-cron-secret";
    rpcImpl = async () => { await sleep(30); return { error: null }; };
    audit.mockImplementation(async () => { void savePersistedSnapshot("gold", kpi("2650"), "audit"); void savePersistedSnapshot("silver", kpi("31"), "audit"); return []; });
    const { GET } = await import("@/app/api/cron/global-markets-freshness/route");
    const res = await GET(new Request("http://localhost/x", { headers: { authorization: "Bearer test-cron-secret" } }));
    const responded = Date.now();
    expect(res.status).toBe(200);
    expect(writes().map((w) => w.args.p_symbol_key).sort()).toEqual(["gold", "silver"]);
    for (const w of writes()) expect(w.endedAt!).toBeLessThanOrEqual(responded);
  });
});

describe("8-12. ordering and stale values", () => {
  it("8 + 12. same-symbol writes run one after another, in call order, even when started concurrently", async () => {
    let active = 0, maxActive = 0;
    rpcImpl = async (_fn, args) => { active++; maxActive = Math.max(maxActive, active); await sleep(args.p_source === "first" ? 40 : 5); active--; return { error: null }; };
    await withSnapshotWrites(async () => {
      void savePersistedSnapshot("gold", kpi("1", "2026-11-27"), "first");
      void savePersistedSnapshot("gold", kpi("2", "2026-11-27"), "second");
      void savePersistedSnapshot("gold", kpi("3", "2026-11-27"), "third");
    });
    expect(writes().map((w) => w.args.p_source)).toEqual(["first", "second", "third"]);
    expect(maxActive).toBe(1);
    for (let i = 1; i < writes().length; i++) expect(writes()[i].startedAt).toBeGreaterThanOrEqual(writes()[i - 1].endedAt!);
  });

  it("9. different symbols do not wait for each other", async () => {
    let active = 0, maxActive = 0;
    rpcImpl = async () => { active++; maxActive = Math.max(maxActive, active); await sleep(30); active--; return { error: null }; };
    await withSnapshotWrites(async () => {
      void savePersistedSnapshot("gold", kpi("1"), "a");
      void savePersistedSnapshot("silver", kpi("2"), "b");
      void savePersistedSnapshot("wti", kpi("3"), "c");
    });
    expect(maxActive).toBe(3);
  });

  it("10. a stale (older-dated) value cannot overwrite a newer one written earlier in the same job", async () => {
    await withSnapshotWrites(async () => {
      await savePersistedSnapshot("gold", kpi("2650", "2026-11-28"), "live");
      await savePersistedSnapshot("gold", kpi("2600", "2026-11-26"), "cached");
    });
    expect(writes().map((w) => w.args.p_source)).toEqual(["live"]);
    expect(logged.join("\n")).toMatch(/skipped an older value for gold/);
  });

  it("10b. the audit's order (served/cached first, then live) ends with the live value", async () => {
    await withSnapshotWrites(async () => {
      await resolveWithPersistedFallback("gold", async () => kpi("2600", "2026-11-26", { source: "cached" }), FALLBACK);
      await resolveWithPersistedFallback("gold", async () => kpi("2650", "2026-11-28", { source: "live" }), FALLBACK);
    });
    expect(writes().map((w) => w.args.p_source)).toEqual(["cached", "live"]);
  });

  it("11. a rejected or failed write does not block later writes for the same symbol", async () => {
    let n = 0;
    rpcImpl = async () => { n++; if (n === 1) throw new Error("boom"); if (n === 2) return { error: { message: "unauthorized" } }; return { error: null }; };
    await withSnapshotWrites(async () => {
      void savePersistedSnapshot("gold", kpi("1"), "first");
      void savePersistedSnapshot("gold", kpi("2"), "second");
      void savePersistedSnapshot("gold", kpi("3"), "third");
    });
    expect(writes().map((w) => w.args.p_source)).toEqual(["first", "second", "third"]);
  });

  it("the per-symbol queue is per job: a new job starts with an empty queue and no remembered dates", async () => {
    await withSnapshotWrites(async () => { await savePersistedSnapshot("gold", kpi("2650", "2026-11-28"), "job1"); });
    await withSnapshotWrites(async () => { await savePersistedSnapshot("gold", kpi("2600", "2026-11-26"), "job2"); });
    expect(writes().map((w) => w.args.p_source)).toEqual(["job1", "job2"]); // dates are compared only within one job
  });
});

describe("13. FX snapshots", () => {
  it("all four pairs are written through the secret-checked RPC and awaited by the job", async () => {
    rpcImpl = async () => { await sleep(20); return { error: null }; };
    const snap = { withSnapshotWrites, savePersistedSnapshot };
    const fxSrc = fs.readFileSync(path.resolve("src/lib/data/fxRates.ts"), "utf8");
    expect(fxSrc).toMatch(/async function persistFxSnapshots[\s\S]*?await Promise\.all/);
    expect(fxSrc).not.toMatch(/void savePersistedSnapshot/);
    expect((fxSrc.match(/await persistFxSnapshots\(result\)/g) ?? []).length).toBe(2);
    // the durability guarantee itself is the job's: writes started for the 4 keys are all finished when the job resolves
    await snap.withSnapshotWrites(async () => {
      for (const k of ["usd-pkr", "eur-pkr", "gbp-pkr", "sar-pkr"]) void snap.savePersistedSnapshot(k, kpi("1"), "Yahoo Finance");
    });
    expect(writes().map((w) => w.args.p_symbol_key).sort()).toEqual(["eur-pkr", "gbp-pkr", "sar-pkr", "usd-pkr"]);
    for (const w of writes()) expect(w.endedAt).toBeDefined();
  });
});

describe("14. reads are unchanged", () => {
  it("a failed live fetch reads the persisted snapshot through get_market_fallback_snapshot (no secret), then the static fallback", async () => {
    rpcImpl = async (fn) => (fn === "get_market_fallback_snapshot" ? ({ data: { kpi_json: kpi("2640"), captured_at: "2026-11-27T10:00:00Z", source: "s" }, error: null } as unknown as RpcResult) : { error: null });
    const r = await resolveWithPersistedFallback("gold", async () => { throw new Error("down"); }, FALLBACK);
    expect(r).toMatchObject({ value: "2640", sourceStatus: "cache-stale", snapshotDate: "2026-11-27" });
    const readCall = calls.find((c) => c.fn === "get_market_fallback_snapshot")!;
    expect(readCall.args).toEqual({ p_symbol_key: "gold" });
    rpcImpl = async () => ({ data: null, error: null } as unknown as RpcResult);
    const r2 = await resolveWithPersistedFallback("gold", async () => { throw new Error("down"); }, FALLBACK);
    expect(r2).toMatchObject({ value: "1", sourceStatus: "fallback" });
    expect(writes()).toHaveLength(0);
  });
});

describe("the only writer: GET /api/cron/global-markets-freshness", () => {
  const call = async (auth?: string) => {
    const { GET } = await import("@/app/api/cron/global-markets-freshness/route");
    return GET(new Request("http://localhost/api/cron/global-markets-freshness", auth ? { headers: { authorization: auth } } : undefined));
  };
  beforeEach(() => {
    process.env.CRON_SECRET = "test-cron-secret";
    audit.mockImplementation(async () => { await savePersistedSnapshot("gold", kpi("2650"), "audit"); return []; });
  });

  it.each([[undefined], ["Bearer wrong"], ["test-cron-secret"], ["Basic test-cron-secret"]])("refuses %p with 401 and writes nothing", async (auth) => {
    const r = await call(auth);
    expect(r.status).toBe(401);
    expect(audit).not.toHaveBeenCalled();
    expect(writes()).toHaveLength(0);
  });

  it("with the bearer secret, runs the audit with writes enabled and fetches nothing else (no Pakistan ETF, no stock-market quote)", async () => {
    const r = await call("Bearer test-cron-secret");
    expect(r.status).toBe(200);
    expect(writes().map((c) => c.args.p_symbol_key)).toEqual(["gold"]);
    expect(marketData).not.toHaveBeenCalled();
  });

  it("refuses when CRON_SECRET is not configured at all", async () => {
    delete process.env.CRON_SECRET;
    const r = await call("Bearer undefined");
    expect(r.status).toBe(401);
    expect(writes()).toHaveLength(0);
  });
});

describe("no other code can write snapshots", () => {
  it("withSnapshotWrites is called only by the authenticated cron route", () => {
    const hits: string[] = [];
    const walk = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(e.name) && !/\.test\.ts$/.test(e.name) && /withSnapshotWrites\(/.test(fs.readFileSync(p, "utf8"))) hits.push(path.relative(process.cwd(), p).replace(/\\/g, "/"));
      }
    };
    walk(path.resolve("src"));
    expect(hits.sort()).toEqual(["src/app/api/cron/global-markets-freshness/route.ts", "src/lib/marketFallbackSnapshot.ts"]);
  });

  it("no source file calls the old unauthenticated writer, and the new RPC is called from one place", () => {
    const offenders: string[] = [];
    const walk = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.(ts|tsx|mts|mjs)$/.test(e.name) && !/\.test\./.test(e.name) && /rpc\(\s*["']upsert_market_fallback_snapshot["']/.test(fs.readFileSync(p, "utf8"))) offenders.push(p);
      }
    };
    walk(path.resolve("src"));
    walk(path.resolve("scripts"));
    expect(offenders).toEqual([]);
    const src = fs.readFileSync(path.resolve("src/lib/marketFallbackSnapshot.ts"), "utf8");
    expect((src.match(/supabase\.rpc\(SNAPSHOT_WRITE_RPC/g) ?? []).length).toBe(1);
    expect(src).toMatch(/export function savePersistedSnapshot[^{]*\{\s*const ctx = snapshotWrites\.getStore\(\);\s*if \(!ctx\) return Promise\.resolve\(\);/);
  });
});
