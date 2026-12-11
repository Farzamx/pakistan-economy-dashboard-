// Phase 5 — server-side FX reserves ledger step. No network, no database: the source is a fake fetch serving genuine XLSX
// bytes, and the ledger is the in-memory double of the three ledger RPCs (InMemoryLedger).
import { describe, expect, it, vi } from "vitest";
import * as XLSX from "xlsx";
import type { SupabaseClient } from "@supabase/supabase-js";

import { syncFxReservesLedger } from "./fxReservesLedgerSync";
import { createCloudNetLiquidReservesAdapter, NET_LIQUID_RESERVES_INDICATOR_KEY } from "@/lib/providers/netLiquidReservesAdapter";
import { InMemoryLedger } from "@/lib/providers/inMemoryLedger";

const SECRET = "test-secret";
const TODAY = "2026-12-11";

function serialFor(dateIso: string): number {
  const [y, m, d] = dateIso.split("-").map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86_400_000);
}
function xlsx(rows: [string, number][]): Buffer {
  const aoa = [
    ["Pakistan's Foreign Exchange Reserves", null, null, null],
    ["END PERIOD", "NET RESERVES WITH SBP", "NET RESERVES WITH BANKS", "TOTAL LIQUID FX RESERVES"],
    ...rows.map(([d, v]) => [serialFor(d), v, 5000, v + 5000]),
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), "Week-end");
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}
const WEEKS: [string, number][] = [
  ["2026-11-06", 21572.5],
  ["2026-11-13", 21610.1],
  ["2026-11-20", 21655.0],
  ["2026-11-27", 21701.3],
];
const okFetch = (rows = WEEKS) => vi.fn(async () => new Response(new Uint8Array(xlsx(rows)), { status: 200 })) as unknown as typeof fetch;
const ledgerClient = (ledger: InMemoryLedger) => ledger as unknown as SupabaseClient;
const run = (ledger: InMemoryLedger, fetchImpl: typeof fetch, secret = SECRET) =>
  syncFxReservesLedger({ supabase: ledgerClient(ledger), internalSecret: secret, adapter: createCloudNetLiquidReservesAdapter(fetchImpl, TODAY), retryBaseDelayMs: 1 });
const currentPeriods = async (ledger: InMemoryLedger) => {
  const { data } = await ledger.rpc("get_canonical_observation_history", { p_indicator_key: NET_LIQUID_RESERVES_INDICATOR_KEY, p_limit: 5000 });
  return ((data ?? []) as { observation_period: string }[]).map((r) => r.observation_period).sort();
};

describe("server-side FX reserves ledger step", () => {
  it("1. normal ingestion writes every new week and reports success/updated", async () => {
    const ledger = new InMemoryLedger(SECRET);
    const r = await run(ledger, okFetch());
    expect(r.status).toBe("success");
    expect(r.outcome).toBe("updated");
    expect(r.periodsWritten).toBe(4);
    expect(r.latestPeriod).toBe("2026-11-27");
    expect(r.detail.startsWith("cloud:updated")).toBe(true);
    expect(await currentPeriods(ledger)).toEqual(WEEKS.map(([d]) => d));
  });

  it("5. a re-run with the same file is harmless: unchanged, nothing written, no duplicate rows", async () => {
    const ledger = new InMemoryLedger(SECRET);
    await run(ledger, okFetch());
    const rawBefore = ledger.counters.rawInserted;
    const r = await run(ledger, okFetch());
    expect(r).toMatchObject({ status: "success", outcome: "unchanged", periodsWritten: 0 });
    expect(ledger.counters.rawInserted).toBe(rawBefore);
    expect(await currentPeriods(ledger)).toHaveLength(4);
  });

  it("2. a source timeout is retried (bounded) and then reported as skipped/source-unavailable — never success", async () => {
    const ledger = new InMemoryLedger(SECRET);
    const fetchImpl = vi.fn(async () => {
      throw Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
    }) as unknown as typeof fetch;
    const r = await run(ledger, fetchImpl);
    expect(r.status).toBe("skipped");
    expect(r.outcome).toBe("source-unavailable(timeout)");
    expect(fetchImpl).toHaveBeenCalledTimes(3); // 1 + 2 retries
    expect(await currentPeriods(ledger)).toEqual([]);
  });

  it("3. a source outage (HTTP 503) and a rate limit (429) are skipped/source-unavailable", async () => {
    for (const [status, kind] of [[503, "source-unavailable"], [429, "rate-limited"]] as const) {
      const fetchImpl = vi.fn(async () => new Response("busy", { status })) as unknown as typeof fetch;
      const r = await run(new InMemoryLedger(SECRET), fetchImpl);
      expect(r.status).toBe("skipped");
      expect(r.outcome).toBe(`source-unavailable(${kind})`);
    }
  });

  it("a transient failure followed by success ingests normally", async () => {
    let calls = 0;
    const fetchImpl = vi.fn(async () => (++calls === 1 ? new Response("busy", { status: 503 }) : new Response(new Uint8Array(xlsx(WEEKS)), { status: 200 }))) as unknown as typeof fetch;
    const r = await run(new InMemoryLedger(SECRET), fetchImpl);
    expect(r).toMatchObject({ status: "success", outcome: "updated", periodsWritten: 4 });
  });

  it("4. an invalid response (HTML block page) is a failure and is NOT retried", async () => {
    const fetchImpl = vi.fn(async () => new Response("<!DOCTYPE html><html>blocked</html>", { status: 200 })) as unknown as typeof fetch;
    const ledger = new InMemoryLedger(SECRET);
    const r = await run(ledger, fetchImpl);
    expect(r).toMatchObject({ status: "failure", outcome: "invalid-response" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(await currentPeriods(ledger)).toEqual([]);
  });

  it("4. a 404 is a failure, not an outage", async () => {
    const r = await run(new InMemoryLedger(SECRET), vi.fn(async () => new Response("gone", { status: 404 })) as unknown as typeof fetch);
    expect(r).toMatchObject({ status: "failure", outcome: "invalid-response" });
  });

  it("a future-dated observation is never stored (the parser's plausibility rule drops rows after tomorrow)", async () => {
    const ledger = new InMemoryLedger(SECRET);
    const farFuture = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
    const r = await run(ledger, okFetch([...WEEKS, [farFuture, 22000]]));
    expect(await currentPeriods(ledger)).not.toContain(farFuture);
    expect(r.latestPeriod).toBe("2026-11-27");
  });

  it("an observation after the run's own date is refused outright, and nothing is written", async () => {
    const ledger = new InMemoryLedger(SECRET);
    // The run believes today is 25 Nov; the 27 Nov week (within the parser's real-clock window) is then in the future.
    const r = await syncFxReservesLedger({ supabase: ledgerClient(ledger), internalSecret: SECRET, adapter: createCloudNetLiquidReservesAdapter(okFetch(), "2026-11-25"), retryBaseDelayMs: 1 });
    expect(r).toMatchObject({ status: "failure", outcome: "invalid-response" });
    expect(r.detail).toMatch(/dated after 2026-11-25/);
    expect(await currentPeriods(ledger)).toEqual([]);
  });

  it("7. a file with no observations is a failure, never an empty success", async () => {
    const r = await run(new InMemoryLedger(SECRET), okFetch([]));
    expect(r.status).toBe("failure");
  });

  it("9. losing a race to a concurrent writer for the same week re-diffs and reports unchanged, with one current row", async () => {
    const ledger = new InMemoryLedger(SECRET);
    // The other writer (laptop or an overlapping trigger) stores the weeks between our read and our write; our first
    // canonical write then hits the partial unique index, exactly as Postgres would report it.
    let raced = false;
    const client = {
      rpc: async (name: string, args: Record<string, unknown>) => {
        if (name === "resolve_canonical_observation" && !raced) {
          raced = true;
          await run(ledger, okFetch()); // the concurrent writer
          return { data: null, error: { message: 'duplicate key value violates unique constraint "canonical_observations_current_idx"', code: "23505" } };
        }
        return ledger.rpc(name, args);
      },
    } as unknown as SupabaseClient;
    const r = await syncFxReservesLedger({ supabase: client, internalSecret: SECRET, adapter: createCloudNetLiquidReservesAdapter(okFetch(), TODAY), retryBaseDelayMs: 1 });
    expect(r).toMatchObject({ status: "success", outcome: "unchanged" });
    expect(r.detail).toMatch(/concurrent write/);
    expect(await currentPeriods(ledger)).toEqual(WEEKS.map(([d]) => d)); // exactly one current row per week
  });

  it("a dropped database connection is retried once, then succeeds", async () => {
    const ledger = new InMemoryLedger(SECRET);
    let dropped = false;
    const client = {
      rpc: async (name: string, args: Record<string, unknown>) => {
        if (name === "get_canonical_observation_history" && !dropped) {
          dropped = true;
          return { data: null, error: { message: "TypeError: fetch failed" } };
        }
        return ledger.rpc(name, args);
      },
    } as unknown as SupabaseClient;
    const r = await syncFxReservesLedger({ supabase: client, internalSecret: SECRET, adapter: createCloudNetLiquidReservesAdapter(okFetch(), TODAY), retryBaseDelayMs: 1 });
    expect(r).toMatchObject({ status: "success", outcome: "updated", periodsWritten: 4 });
  });

  it("a ledger/database failure is a failure (database-error), not a source outage", async () => {
    const client = { rpc: async () => ({ data: null, error: { message: "TypeError: fetch failed" } }) } as unknown as SupabaseClient;
    const r = await syncFxReservesLedger({ supabase: client, internalSecret: SECRET, adapter: createCloudNetLiquidReservesAdapter(okFetch(), TODAY), retryBaseDelayMs: 1 });
    expect(r).toMatchObject({ status: "failure", outcome: "database-error" });
  });

  it("a missing worker secret fails without fetching or writing", async () => {
    const fetchImpl = okFetch();
    const r = await run(new InMemoryLedger(SECRET), fetchImpl, "");
    expect(r).toMatchObject({ status: "failure", outcome: "not-configured" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("a wrong secret is rejected by the ledger and reported as a failure", async () => {
    const r = await run(new InMemoryLedger(SECRET), okFetch(), "wrong-secret");
    expect(r.status).toBe("failure");
  });
});
