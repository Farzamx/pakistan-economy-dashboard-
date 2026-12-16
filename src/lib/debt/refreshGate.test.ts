// G35 regression: the counter's 15-minute server refresh must start exactly ONE request even when the response is slow (the G34 Preview finding:
// ~4 identical requests per refresh because 125 ms ticks kept seeing the refresh as due until the first response returned).
// Deterministic: fake timers drive both the 125 ms tick loop and the artificially delayed responses.
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { advance, type LiveSnapshot } from "./live";
import { createRefreshGate, type RefreshResult } from "./refreshGate";

const TICK = 125;
const RESYNC = 15 * 60_000;
const DAY = 86_400_000;
const T0 = Date.parse("2026-12-16T16:00:00Z");
const BASELINE = Date.parse("2026-09-30T19:00:00Z"); // 00:00 PKT 1 Oct 2026
const CAP = BASELINE + 183 * DAY; // 2027-04-01T19:00Z

const snap = (at: number, status: LiveSnapshot["status"] = "within-horizon"): LiveSnapshot => ({
  at,
  baselineInstant: BASELINE,
  totalBn: 85_668.19299 + 18.9243 * ((Math.min(at, CAP) - BASELINE) / DAY),
  totalUsdBn: 309.2,
  ratePkrBnPerDay: 18.9243,
  rateUsdBnPerDay: 0.0683,
  status,
  horizonDays: 183,
});

/** A server whose responses arrive `delayMs` after the request; `fail` makes it reject (network error) or return null (unusable response). */
function slowServer(delayMs: number) {
  const state = { calls: 0, fail: "none" as "none" | "reject" | "unusable" };
  const load = () => {
    state.calls++;
    const mode = state.fail;
    return new Promise<LiveSnapshot | null>((resolve, reject) =>
      setTimeout(() => (mode === "reject" ? reject(new Error("network")) : resolve(mode === "unusable" ? null : snap(Date.now()))), delayMs),
    );
  };
  return { state, load };
}

/** The component's loop: every 125 ms, update "now" and offer the gate a tick. */
function runCounter(gate: { tick(): boolean }) {
  return setInterval(() => gate.tick(), TICK);
}

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(T0); });
afterEach(() => { vi.useRealTimers(); });

describe("refresh gate: one in-flight request per scheduled refresh", () => {
  it("the test reproduces the G34 slow-response condition: the old 'record after the response' check starts several requests", async () => {
    const server = slowServer(450);
    let last = T0;
    const oldTick = () => { if (Date.now() - last > RESYNC) void server.load().finally(() => { last = Date.now(); }); };
    const id = setInterval(oldTick, TICK);
    await vi.advanceTimersByTimeAsync(RESYNC + 1_000);
    clearInterval(id);
    expect(server.state.calls).toBeGreaterThanOrEqual(3);
  });

  it("1–5: a due refresh starts one request, pending ticks start none, success clears the guard, the next interval starts exactly one", async () => {
    const server = slowServer(450);
    const done: RefreshResult<LiveSnapshot>[] = [];
    const gate = createRefreshGate<LiveSnapshot>({ intervalMs: RESYNC, lastSync: T0, load: server.load, onDone: (r) => done.push(r) });
    const id = runCounter(gate);

    await vi.advanceTimersByTimeAsync(RESYNC); // not yet due (strictly more than 15 minutes)
    expect(server.state.calls).toBe(0);
    await vi.advanceTimersByTimeAsync(TICK); // 1. due → one request
    expect(server.state.calls).toBe(1);
    expect(gate.inFlight()).toBe(true);
    await vi.advanceTimersByTimeAsync(TICK * 3); // 2–3. three more ticks while pending (375 ms < 450 ms delay)
    expect(server.state.calls).toBe(1);
    expect(gate.inFlight()).toBe(true);
    await vi.advanceTimersByTimeAsync(200); // 4. response arrives
    expect(gate.inFlight()).toBe(false);
    expect(done).toHaveLength(1);
    expect(done[0].ok).toBe(true);
    expect(done[0].data?.at).toBeGreaterThan(T0);
    expect(server.state.calls).toBe(1);

    await vi.advanceTimersByTimeAsync(RESYNC - 1_000); // just before the next interval
    expect(server.state.calls).toBe(1);
    await vi.advanceTimersByTimeAsync(2_000); // 5. next scheduled refresh → exactly one new request
    expect(server.state.calls).toBe(2);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(server.state.calls).toBe(2);
    expect(done).toHaveLength(2);
    clearInterval(id);
  });

  it("holds for a very slow response (8 s = 64 ticks pending) and in reduced-motion ticking (5 s)", async () => {
    for (const tick of [TICK, 5_000]) {
      vi.setSystemTime(T0);
      const server = slowServer(8_000);
      const gate = createRefreshGate<LiveSnapshot>({ intervalMs: RESYNC, lastSync: T0, load: server.load, onDone: () => {} });
      const id = setInterval(() => gate.tick(), tick);
      await vi.advanceTimersByTimeAsync(RESYNC + 20_000);
      expect(server.state.calls).toBe(1);
      clearInterval(id);
    }
  });

  it("6–9: a failed request clears the guard, reports the failure, keeps the last good value and retries once on the normal schedule", async () => {
    for (const failure of ["reject", "unusable"] as const) {
      vi.setSystemTime(T0);
      const server = slowServer(450);
      const done: RefreshResult<LiveSnapshot>[] = [];
      let current = snap(T0); // the page's calculation
      const gate = createRefreshGate<LiveSnapshot>({
        intervalMs: RESYNC, lastSync: T0, load: server.load,
        onDone: (r) => { done.push(r); if (r.data) current = r.data; }, // the component: setSnap only on success
      });
      const id = runCounter(gate);
      await vi.advanceTimersByTimeAsync(RESYNC + 1_000); // first refresh succeeds
      const good = current;
      expect(good.at).toBeGreaterThan(T0);

      server.state.fail = failure;
      await vi.advanceTimersByTimeAsync(RESYNC); // second refresh due and pending…
      expect(server.state.calls).toBe(2);
      await vi.advanceTimersByTimeAsync(1_000); // …fails
      expect(gate.inFlight()).toBe(false); // 6
      expect(done.at(-1)).toMatchObject({ ok: false, data: null }); // 7: the component shows "Failed at … · will retry" from ok=false
      expect(current).toBe(good); // 8: last good calculation kept, still advancing with the same formula
      expect(advance(current, Date.now() + 2_000, "PKR")).toBeGreaterThan(advance(current, Date.now(), "PKR"));

      await vi.advanceTimersByTimeAsync(60_000); // 9: no tight retry loop after a failure
      expect(server.state.calls).toBe(2);
      server.state.fail = "none";
      await vi.advanceTimersByTimeAsync(RESYNC); // retried once, on the normal 15-minute schedule, and recovers
      expect(server.state.calls).toBe(3);
      expect(done.at(-1)?.ok).toBe(true);
      expect(current.at).toBeGreaterThan(good.at);
      clearInterval(id);
    }
  });

  it("a loader that throws synchronously is treated as a failure and still releases the guard", async () => {
    const done: RefreshResult<LiveSnapshot>[] = [];
    const gate = createRefreshGate<LiveSnapshot>({ intervalMs: RESYNC, lastSync: T0 - RESYNC - 1, load: () => { throw new Error("boom"); }, onDone: (r) => done.push(r) });
    expect(gate.tick()).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(gate.inFlight()).toBe(false);
    expect(done).toEqual([{ ok: false, at: T0, data: null }]);
  });

  it("10: after the 183-day cutoff, refreshes do not advance the counter (stopped value stays at the cutoff)", async () => {
    vi.setSystemTime(CAP - 60_000);
    const server = { calls: 0, load: () => { server.calls++; return new Promise<LiveSnapshot | null>((r) => setTimeout(() => r(snap(Date.now(), Date.now() > CAP ? "horizon-exceeded" : "within-horizon")), 450)); } };
    let current = snap(CAP - 60_000);
    const gate = createRefreshGate<LiveSnapshot>({ intervalMs: RESYNC, lastSync: CAP - 60_000, load: server.load, onDone: (r) => { if (r.data) current = r.data; } });
    const id = runCounter(gate);
    const before = advance(current, Date.now(), "PKR");
    await vi.advanceTimersByTimeAsync(120_000); // cross the cutoff
    const atCap = advance(current, CAP, "PKR");
    expect(advance(current, Date.now(), "PKR")).toBe(atCap);
    expect(atCap).toBeGreaterThan(before);
    await vi.advanceTimersByTimeAsync(2 * RESYNC + 5_000); // two refreshes after the cutoff (server now says horizon-exceeded)
    expect(server.calls).toBe(2);
    expect(current.status).toBe("horizon-exceeded");
    expect(advance(current, Date.now(), "PKR")).toBeCloseTo(atCap, -2); // same stopped value (server's cap value vs client's, within rounding)
    expect(advance(current, Date.now() + 10 * DAY, "PKR")).toBe(advance(current, Date.now(), "PKR"));
    clearInterval(id);
  });
});

describe("LiveCounter wiring", () => {
  const src = fs.readFileSync(path.join(process.cwd(), "src/components/debtTracker/LiveCounter.tsx"), "utf8");
  it("the 125 ms tick goes through the refresh gate and never calls fetch directly", () => {
    expect(src).toMatch(/createRefreshGate<LiveSnapshot>\(\{\s*intervalMs: RESYNC_MS/);
    expect(src).toMatch(/setInterval\(\(\) => \{\s*setNow\(Date\.now\(\)\);\s*getGate\(\)\.tick\(\);\s*\}/);
    expect(src.match(/fetch\(/g)).toHaveLength(1); // only in loadSnapshot
    expect(src).not.toMatch(/lastSync\.current/);
  });
  it("refresh interval and tick rates are unchanged", () => {
    expect(src).toMatch(/const TICK_MS = 125;/);
    expect(src).toMatch(/const REDUCED_TICK_MS = 5000;/);
    expect(src).toMatch(/const RESYNC_MS = 15 \* 60_000;/);
  });
});
