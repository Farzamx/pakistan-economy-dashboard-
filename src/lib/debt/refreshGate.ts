// Client-safe. Decides when the Debt Tracker counter asks the server for a fresh calculation, and guarantees at most ONE request is in flight.
//
// Why this exists (G34/G35): the counter ticks every 125 ms. Previously each tick checked "is a refresh due?" against a timestamp that was only updated
// after the network round trip, so on a real network (a few hundred ms) 3–4 ticks each started an identical request. The gate now (1) refuses to start
// while a request is pending and (2) reserves the attempt before the request starts. Policy is otherwise unchanged: the next refresh is due RESYNC
// interval after the previous attempt finished, whether it succeeded or failed (a failure is retried on the same schedule, never in a loop).

export interface RefreshResult<T> {
  ok: boolean;
  /** When the attempt finished (the gate's clock). */
  at: number;
  /** The loaded value when ok; null on failure. */
  data: T | null;
}

export interface RefreshGate {
  /** Call on every counter tick. Starts a request only if one is due and none is pending; returns whether it started one. */
  tick(): boolean;
  inFlight(): boolean;
  /** Time of the last finished (or, while pending, the reserved) attempt. */
  lastAttempt(): number;
}

export function createRefreshGate<T>(opts: {
  intervalMs: number;
  /** Time of the calculation the page started with: the first refresh is due intervalMs after it. */
  lastSync: number;
  /** Performs the request. Resolve with the value, or null when the response is unusable; a rejection counts as a failure. */
  load: () => Promise<T | null>;
  onDone: (result: RefreshResult<T>) => void;
  clock?: () => number;
}): RefreshGate {
  const clock = opts.clock ?? Date.now;
  let last = opts.lastSync;
  let pending = false;
  return {
    tick() {
      if (pending || clock() - last <= opts.intervalMs) return false;
      pending = true;
      last = clock(); // reserve before the request starts, so no later tick can see the refresh as still due
      let data: T | null = null;
      void Promise.resolve()
        .then(opts.load)
        .then((d) => { data = d ?? null; }, () => { data = null; })
        .finally(() => {
          pending = false;
          last = clock();
          opts.onDone({ ok: data !== null, at: last, data });
        });
      return true;
    },
    inFlight: () => pending,
    lastAttempt: () => last,
  };
}
