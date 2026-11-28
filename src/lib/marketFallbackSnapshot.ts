// Auto-regenerating fallback snapshot store (Production Audit Part 6) — a
// durable replacement for the static, never-updated snapshots in
// globalMarketsFallbackData.ts. Whenever a primary/secondary fetch
// succeeds, the caller persists the result here (cheap: this only runs as
// often as that fetch's own revalidate window allows, typically hours
// apart, not on every page request). When both primary and secondary
// fail, callers read the most recent persisted snapshot here first —
// always closer to current than the hardcoded file — falling back to the
// static file only if nothing has ever been persisted yet (e.g.
// immediately after this shipped, before any successful fetch occurred).
//
// Persistence failures are logged, never thrown — this is a best-effort
// freshness improvement on top of the static fallback, not a new
// dependency the KPI fetchers can fail on.

//
// WRITE CONTROL (Stage 2 remediation, 27 Nov 2026; docs/market-snapshot-writes.md): writing used to happen on every successful live fetch, i.e. during
// page rendering, builds and ISR revalidation, so any visitor or crawler could trigger it. Writes are now OPT-IN: savePersistedSnapshot() only writes
// inside withSnapshotWrites(), and the only caller of withSnapshotWrites() is the CRON_SECRET-authenticated /api/cron/global-markets-freshness job, which
// already re-fetches every market symbol live once an hour. Rendering still READS the persisted snapshots as a fallback, exactly as before.

//
// WRITE PATH (M1, 28 Nov 2026; docs/m1-market-snapshot-code-remediation-report.md):
//   * The RPC is write_market_fallback_snapshot (migration 0056a): it checks the internal worker secret (NULL-safe), allow-lists the 12 symbol keys (0059; docs/stock-market-feature-removal-report.md)
//     and bounds the payload. The secret comes from NOTIFICATION_WORKER_SECRET on the server only (this module is server-only: node:async_hooks) and
//     is never logged; if it is missing the write is skipped with a constant message. There is NO fallback to the old, unauthenticated
//     upsert_market_fallback_snapshot.
//   * Durability: every write started inside withSnapshotWrites() is tracked, and withSnapshotWrites() does not resolve until all of them have
//     settled, so the job never returns (and a serverless instance is never frozen) with a write in flight.
//   * Ordering: writes for the same symbol run one after another in call order (a per-symbol promise chain; a failed write does not block the
//     next); different symbols run independently. A write whose observation date (Kpi.latestDate, "YYYY-MM-DD") is older than one already written
//     for that symbol in the same job is skipped, so a stale cached value cannot overwrite a newer live one. The chains live only for one job.

import { AsyncLocalStorage } from "node:async_hooks";
import { createPublicDataClient } from "@/lib/supabase/publicDataClient";
import type { Kpi } from "@/data/kpiData";

/** The secret-checked writer (migration 0056a). Its parameter names are part of the contract with the database. */
export const SNAPSHOT_WRITE_RPC = "write_market_fallback_snapshot";

interface WriteContext {
  /** Tail of the write chain per symbol (same-symbol writes run in call order). */
  chains: Map<string, Promise<void>>;
  /** Newest observation date already handed to the database per symbol in this job. */
  newestDate: Map<string, string>;
  /** Every write started in this job, so the job can wait for all of them. */
  pending: Set<Promise<void>>;
}

const snapshotWrites = new AsyncLocalStorage<WriteContext>();

/**
 * Runs `fn` with snapshot writes enabled for everything it awaits, then waits for every write it started (including writes started without
 * `await`) before resolving. Only the authenticated scheduled job may call this.
 */
export async function withSnapshotWrites<T>(fn: () => Promise<T>): Promise<T> {
  const ctx: WriteContext = { chains: new Map(), newestDate: new Map(), pending: new Set() };
  return snapshotWrites.run(ctx, async () => {
    try {
      return await fn();
    } finally {
      // A write can enqueue nothing further, but loop anyway until the set is empty so no late-started write is left behind.
      while (ctx.pending.size > 0) await Promise.allSettled([...ctx.pending]);
    }
  });
}

/** True only inside withSnapshotWrites(): never during page rendering, builds or ISR revalidation. */
export function snapshotWritesEnabled(): boolean {
  return snapshotWrites.getStore() !== undefined;
}

const isDay = (d: unknown): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d);

async function writeOnce(symbolKey: string, kpi: Kpi, source: string): Promise<void> {
  const secret = process.env.NOTIFICATION_WORKER_SECRET;
  if (!secret) {
    console.error(`[MarketFallback] snapshot write skipped for ${symbolKey}: the worker secret is not configured`);
    return;
  }
  try {
    const supabase = createPublicDataClient();
    const { error } = await supabase.rpc(SNAPSHOT_WRITE_RPC, {
      p_internal_secret: secret,
      p_symbol_key: symbolKey,
      p_kpi_json: kpi,
      p_source: source,
    });
    // error.message comes from the database (e.g. "unauthorized", "unknown market snapshot symbol"); it never contains the secret.
    if (error) console.error(`[MarketFallback] snapshot write failed for ${symbolKey}: ${error.message}`);
  } catch (err) {
    console.error(`[MarketFallback] snapshot write threw for ${symbolKey}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/**
 * Persists one symbol's last good value. Outside withSnapshotWrites() it does nothing (read-only rendering). Inside, the write is queued behind
 * any earlier write for the same symbol, is skipped if it is older than a value already written in this job, and never throws.
 */
export function savePersistedSnapshot(symbolKey: string, kpi: Kpi, source: string): Promise<void> {
  const ctx = snapshotWrites.getStore();
  if (!ctx) return Promise.resolve(); // a render, build or revalidation: read-only

  const date = kpi.latestDate;
  if (isDay(date)) {
    const newest = ctx.newestDate.get(symbolKey);
    if (newest && date < newest) {
      console.warn(`[MarketFallback] skipped an older value for ${symbolKey} (${date} < ${newest})`);
      return Promise.resolve();
    }
    ctx.newestDate.set(symbolKey, date);
  }

  const previous = ctx.chains.get(symbolKey) ?? Promise.resolve();
  const write = previous.then(() => writeOnce(symbolKey, kpi, source)); // writeOnce never rejects, so a failure cannot poison the chain
  ctx.chains.set(symbolKey, write);
  ctx.pending.add(write);
  void write.finally(() => ctx.pending.delete(write));
  return write;
}

export interface PersistedSnapshot {
  kpi: Kpi;
  capturedAt: string;
  source: string;
}

/** Returns the most recently persisted live value for this symbol, or null if none has ever been saved. */
export async function getPersistedSnapshot(symbolKey: string): Promise<PersistedSnapshot | null> {
  try {
    const supabase = createPublicDataClient();
    const { data, error } = await supabase.rpc("get_market_fallback_snapshot", { p_symbol_key: symbolKey });
    if (error) {
      console.error(`[MarketFallback] read failed for ${symbolKey}: ${error.message}`);
      return null;
    }
    // Same Postgres behavior as weeklyIntelligence.ts: a function returning
    // a single row (not setof) for a no-match query returns a row of nulls,
    // not a true SQL NULL — `!data` alone won't catch that.
    if (!data || !data.captured_at) return null;
    return { kpi: data.kpi_json as Kpi, capturedAt: data.captured_at, source: data.source };
  } catch (err) {
    console.error(`[MarketFallback] read threw for ${symbolKey}: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

/**
 * Standard three-tier resolution for a Global Markets symbol: try the live
 * fetcher, persist on success; on failure, read the most recent persisted
 * snapshot (marked "cache-stale"); if nothing was ever persisted, use the
 * hardcoded static fallback (marked "fallback", with its own captured
 * date). Every branch stamps sourceStatus/snapshotDate so the unified Data
 * Quality badge never shows fallback/cached data as plain "live".
 */
export async function resolveWithPersistedFallback(
  symbolKey: string,
  fetchLive: () => Promise<Kpi>,
  staticFallback: Kpi,
): Promise<Kpi> {
  try {
    const kpi = await fetchLive();
    const live: Kpi = { ...kpi, sourceStatus: "live" };
    await savePersistedSnapshot(symbolKey, live, kpi.source ?? "unknown"); // no-op outside the job; never throws
    return live;
  } catch {
    const persisted = await getPersistedSnapshot(symbolKey);
    if (persisted) {
      return { ...persisted.kpi, sourceStatus: "cache-stale", snapshotDate: persisted.capturedAt.slice(0, 10) };
    }
    return { ...staticFallback, sourceStatus: "fallback", snapshotDate: staticFallback.latestDate };
  }
}
