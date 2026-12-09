import { describe, expect, it, vi } from "vitest";
import { describeRefusal, releaseEventActual, type ReleaseArgs } from "./releaseEventActual";

const ARGS: ReleaseArgs = {
  p_internal_secret: "s3cret-value-never-logged",
  p_series_slug: "worker-remittances",
  p_event_date: "2027-01-11",
  p_actual_value: "$3.10B",
  p_observation_date: "2026-12-01",
};

type Rpc = (fn: string, args: unknown) => Promise<{ data: unknown; error: { code?: string; message?: string } | null }>;
function client(impl: Rpc) {
  const rpc = vi.fn(impl);
  return { rpc, sb: { rpc } as unknown as Parameters<typeof releaseEventActual>[0] };
}

describe("releaseEventActual", () => {
  it("calls the checked function with the arguments unchanged and reports a release", async () => {
    const { rpc, sb } = client(async () => ({ data: { released: true, reason: "released", observation_period: "2026-12" }, error: null }));
    expect(await releaseEventActual(sb, ARGS)).toEqual({ kind: "released", observationPeriod: "2026-12" });
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("sync_event_actual_checked", ARGS);
  });

  it.each([
    "series_not_found",
    "event_not_found",
    "event_not_eligible",
    "missing_observation_date",
    "invalid_observation_date",
    "observation_too_stale",
    "observation_in_future",
    "observation_month_mismatch",
    "observation_already_released",
    "concurrent_duplicate",
  ])("maps the database refusal %s to a refusal (never a release)", async (reason) => {
    const { sb } = client(async () => ({
      data: { released: false, reason, event_status: "postponed", expected_period: "2026-12", observation_period: "2026-10" },
      error: null,
    }));
    const o = await releaseEventActual(sb, ARGS);
    expect(o.kind).toBe("refused");
    if (o.kind !== "refused") throw new Error("unreachable");
    expect(o.reason).toBe(reason);
    const text = describeRefusal(o, ARGS.p_event_date);
    expect(text).toMatch(/refused|already released/i);
    expect(text).not.toContain(ARGS.p_internal_secret);
  });

  it("never reports success for an unrecognised or malformed answer", async () => {
    for (const data of [null, true, {}, { released: "true" }, { released: false, reason: "something_new" }, { released: false }]) {
      const { sb } = client(async () => ({ data, error: null }));
      expect((await releaseEventActual(sb, ARGS)).kind).toBe("error");
    }
  });

  it("classifies 'unauthorized' (42501), a statement timeout (57014) and other errors distinctly, without leaking the secret", async () => {
    const a = client(async () => ({ data: null, error: { code: "42501", message: "unauthorized" } }));
    expect(await releaseEventActual(a.sb, ARGS)).toMatchObject({ kind: "error", reason: "unauthorized" });
    expect(a.rpc).toHaveBeenCalledTimes(1); // no legacy retry on a security failure
    const b = client(async () => ({ data: null, error: { code: "57014", message: "canceling statement due to statement timeout\nDETAIL: x" } }));
    const o = await releaseEventActual(b.sb, ARGS);
    expect(o).toMatchObject({ kind: "error", reason: "database_timeout", timeoutKind: "statement", code: "57014", message: "canceling statement due to statement timeout" });
    expect(b.rpc).toHaveBeenCalledTimes(1); // never retried in-run
    expect(JSON.stringify(o)).not.toContain(ARGS.p_internal_secret);
    const c = client(async () => ({ data: null, error: { code: "XX000", message: "internal error" } }));
    expect(await releaseEventActual(c.sb, ARGS)).toMatchObject({ kind: "error", reason: "database_error", code: "XX000" });
  });

  it.each(["PGRST202", "42883"])("falls back to the legacy boolean function when the checked one is missing (%s)", async (code) => {
    const calls: string[] = [];
    const legacyAnswer = { value: true as boolean };
    const { sb } = client(async (fn) => {
      calls.push(fn);
      if (fn === "sync_event_actual_checked") return { data: null, error: { code, message: "Could not find the function" } };
      return { data: legacyAnswer.value, error: null };
    });
    expect(await releaseEventActual(sb, ARGS)).toEqual({ kind: "released", observationPeriod: null });
    legacyAnswer.value = false;
    expect(await releaseEventActual(sb, ARGS)).toEqual({ kind: "refused", reason: "legacy_refused" });
    expect(calls).toEqual(["sync_event_actual_checked", "sync_event_actual", "sync_event_actual_checked", "sync_event_actual"]);
  });

  it("surfaces a legacy-path exception (e.g. the old stale-date raise) as an error, not a skip", async () => {
    const { sb } = client(async (fn) =>
      fn === "sync_event_actual_checked"
        ? { data: null, error: { code: "PGRST202", message: "missing" } }
        : { data: null, error: { code: "P0001", message: "observation_date 2026-01-01 is too stale" } },
    );
    expect(await releaseEventActual(sb, ARGS)).toMatchObject({ kind: "error", reason: "database_error" });
  });
});
