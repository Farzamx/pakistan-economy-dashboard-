"use client";

// The Debt Tracker's headline: an animated, terminal-style counter of Pakistan's gross public debt.
//
// WHAT THE NUMBER IS. In "Current estimate" mode it is a NOWCAST: SBP's latest official observation plus a modelled change up to now. It is neither a
// real-time official measurement nor a forecast of a future date. "Official only" shows SBP's latest published stock exactly as published (to 0.1 billion).
// All wording comes from src/lib/debt/counterCopy.ts (unit-tested).
//
// INTEGRITY. The estimate is the server's calculation advanced with the SAME linear formula (src/lib/debt/live.ts); the browser never invents a rate. The
// freshness states (src/lib/debt/freshness.ts) are re-evaluated as time passes, so the counter stops and says so the moment the model's horizon is reached.
// Each timestamp shown is its own: observation, publication, retrieval, server calculation and server refresh are never substituted for one another.
//
// PERFORMANCE. Updates ~8 times a second while visible, stops entirely when the tab is hidden, and under prefers-reduced-motion updates every 5 seconds
// without any rolling animation. Digits sit in fixed-width cells, so nothing shifts as they change. Every 15 minutes (when visible) it re-anchors to a
// fresh server calculation from the members-only API; if that fails it says so and keeps the current calculation; it never substitutes a number.

import { useCallback, useEffect, useRef, useState } from "react";
import { useSafeReducedMotion } from "@/hooks/useSafeReducedMotion";
import { explanation, headline, movementSteps, statePills, statusLine, timestampRows, type ServerRefresh, type Tone } from "@/lib/debt/counterCopy";
import { billions, dayLabel, fullDigits } from "@/lib/debt/format";
import { freshnessAt, type FreshnessInput } from "@/lib/debt/freshness";
import { advance, type LiveSnapshot } from "@/lib/debt/live";
import { createRefreshGate, type RefreshGate } from "@/lib/debt/refreshGate";

export type Currency = "PKR" | "USD";
export type Mode = "live" | "official";

const TICK_MS = 125;
const REDUCED_TICK_MS = 5000;
const RESYNC_MS = 15 * 60_000;

/** One members-only API call; null when the response is unusable (the caller then keeps its current calculation). */
async function loadSnapshot(): Promise<LiveSnapshot | null> {
  const r = await fetch("/api/debt/overview", { cache: "no-store", credentials: "same-origin" });
  if (!r.ok) return null;
  const j = (await r.json()) as { estimate?: LiveSnapshot; model?: { horizonDays: number } };
  if (!j.estimate || !j.model || !Number.isFinite(j.estimate.totalBn) || !Number.isFinite(j.estimate.at)) return null;
  return { ...j.estimate, horizonDays: j.model.horizonDays };
}

export interface CounterBaseline {
  date: string;
  status: string;
  grossPublicBn: number;
  pkrPerUsd: number;
}

// Only digits from the millions place up roll; lower places change on every tick, so a roll would never finish and they would always look blurred.
const ROLL_FROM_PLACE = 6;

function Digits({ text, animate }: { text: string; animate: boolean }) {
  const chars = text.split("");
  const totalDigits = chars.filter((c) => /\d/.test(c)).length;
  const places = chars.map((_, i) => totalDigits - chars.slice(0, i + 1).filter((c) => /\d/.test(c)).length);
  return (
    <span className="inline-flex items-baseline" aria-hidden="true">
      {chars.map((ch, i) =>
        /\d/.test(ch) ? (
          <span key={i} className="relative inline-block h-[1.05em] w-[0.62em] overflow-hidden text-center">
            <span
              className="absolute inset-x-0 top-0 flex flex-col"
              style={{ transform: `translateY(-${Number(ch) * 10}%)`, transition: animate && places[i] >= ROLL_FROM_PLACE ? "transform 260ms ease-out" : "none" }}
            >
              {"0123456789".split("").map((d) => (
                <span key={d} className="block h-[1.05em] leading-[1.05em]">{d}</span>
              ))}
            </span>
          </span>
        ) : (
          <span key={i} className={ch === "," ? "inline-block w-[0.28em] text-center opacity-60" : "inline-block"}>{ch}</span>
        ),
      )}
    </span>
  );
}

function TerminalToggle<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-full border border-[var(--pe-board-control-border)] bg-[var(--pe-board-control-bg)] p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={`rounded-full px-3 py-1 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--pe-board-focus)] ${
            value === o.value ? "bg-[var(--pe-board-control-on-bg)] text-[var(--pe-board-control-on-text)]" : "text-[var(--pe-board-text-2)] hover:text-[var(--pe-board-fg)]"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

const TONE: Record<Tone, { dot: string; text: string; ring: string }> = {
  ok: { dot: "bg-[var(--pe-board-dot-ok)]", text: "text-[var(--pe-board-ok-text)]", ring: "ring-[var(--pe-board-ok-ring)]" },
  warn: { dot: "bg-[var(--pe-board-dot-warn)]", text: "text-[var(--pe-board-warn-text)]", ring: "ring-[var(--pe-board-warn-ring)]" },
  info: { dot: "bg-[var(--pe-board-dot-info)]", text: "text-[var(--pe-board-info-text)]", ring: "ring-[var(--pe-board-info-ring)]" },
};

export function LiveCounter({
  snapshot: initial,
  baseline,
  modelVersion,
  freshness,
  currency,
  mode,
  onCurrency,
  onMode,
}: {
  snapshot: LiveSnapshot;
  baseline: CounterBaseline;
  modelVersion: string;
  freshness: FreshnessInput;
  currency: Currency;
  mode: Mode;
  onCurrency: (c: Currency) => void;
  onMode: (m: Mode) => void;
}) {
  const reduced = useSafeReducedMotion();
  const [snap, setSnap] = useState<LiveSnapshot>(initial);
  // First render uses the server's own instant, so server and client markup match; the clock starts after hydration.
  const [now, setNow] = useState<number>(initial.at);
  // Before any refresh, the last server contact is the page itself (built at initial.at, possibly from cache).
  const [refresh, setRefresh] = useState<ServerRefresh>({ at: initial.at, ok: true, kind: "page" });
  // The snapshot was computed at initial.at, so a page served from cache long after that re-anchors on the first tick. The gate allows ONE request in
  // flight and reserves the attempt before it starts (src/lib/debt/refreshGate.ts); on failure the current calculation is kept, never substituted.
  const gate = useRef<RefreshGate | null>(null);
  const getGate = useCallback(() => {
    gate.current ??= createRefreshGate<LiveSnapshot>({
      intervalMs: RESYNC_MS,
      lastSync: initial.at,
      load: loadSnapshot,
      onDone: ({ ok, at, data }) => {
        if (data) setSnap(data);
        setRefresh({ at, ok, kind: "api" });
      },
    });
    return gate.current;
  }, [initial.at]);

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    const start = () => {
      if (timer || document.hidden) return;
      setNow(Date.now());
      timer = setInterval(() => {
        setNow(Date.now());
        getGate().tick();
      }, reduced ? REDUCED_TICK_MS : TICK_MS);
    };
    const stop = () => {
      if (timer) clearInterval(timer);
      timer = null;
    };
    const onVis = () => (document.hidden ? stop() : start());
    start();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [reduced, getGate]);

  const live = mode === "live";
  const states = freshnessAt(freshness, now);
  // Stopped if the server said so OR the horizon passed in the browser since the last server calculation.
  const model = snap.status === "within-horizon" ? states.model : { ...states.model, state: "stopped" as const, reason: snap.status === "baseline-only" ? ("no-trend" as const) : ("horizon" as const) };
  const running = live && model.state === "active";
  const liveValue = advance(snap, now, currency);
  const officialBn = currency === "PKR" ? baseline.grossPublicBn : baseline.grossPublicBn / baseline.pkrPerUsd;
  const since = live ? liveValue / 1e9 - officialBn : 0;
  const sincePct = (since / officialBn) * 100;
  const prefix = currency === "PKR" ? "PKR" : "USD";
  const usdNote = currency === "USD" ? `; converted at SBP's ${dayLabel(baseline.date)} rate of ${baseline.pkrPerUsd} PKR per USD` : "";
  const head = headline(mode, model, baseline.status);
  const rows = timestampRows({ mode, f: freshness, states: { ...states, model }, calculatedAt: snap.at, refresh, modelVersion });
  const steps = movementSteps({
    f: freshness,
    currency,
    ratePerDayBn: currency === "PKR" ? snap.ratePkrBnPerDay : snap.rateUsdBnPerDay,
    officialBn,
    pkrPerUsd: baseline.pkrPerUsd,
    reduced,
    resyncMinutes: RESYNC_MS / 60_000,
    stopsOn: model.stopsOn,
  });

  return (
    <section
      aria-labelledby="debt-counter-title"
      data-testid="debt-counter-panel"
      data-model-state={model.state}
      className="relative overflow-hidden rounded-[calc(var(--pe-radius)+4px)] border border-[var(--pe-board-border)] bg-[var(--pe-board-bg)] px-4 pb-5 pt-4 text-[var(--pe-board-fg)] shadow-[0_1px_0_var(--pe-board-inset)_inset] sm:px-7 sm:pb-7"
      style={{
        backgroundImage:
          "linear-gradient(var(--pe-board-grid) 1px, transparent 1px), linear-gradient(90deg, var(--pe-board-grid) 1px, transparent 1px), radial-gradient(120% 90% at 50% 0%, var(--pe-board-glow) 0%, var(--pe-board-bg) 62%)",
        backgroundSize: "28px 28px, 28px 28px, 100% 100%",
      }}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div data-testid="debt-counter-status" className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-[0.14em] text-[var(--pe-board-muted)]">
          <span
            className={`inline-block h-2 w-2 rounded-full ${live && model.state === "stopped" ? "bg-[var(--pe-board-dot-warn)]" : "bg-[var(--pe-board-dot-ok)]"}`}
            aria-hidden="true"
            style={running && !reduced ? { animation: "pe-debt-pulse 2s ease-in-out infinite" } : undefined}
          />
          {statusLine(mode, model)}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <TerminalToggle label="Currency" value={currency} onChange={onCurrency} options={[{ value: "PKR", label: "PKR" }, { value: "USD", label: "USD" }]} />
          <TerminalToggle label="Figure shown" value={mode} onChange={onMode} options={[{ value: "live", label: "Current estimate" }, { value: "official", label: "Official only" }]} />
        </div>
      </div>

      <div className="mt-5 text-center">
        <h2 id="debt-counter-title" className="text-[13px] font-semibold uppercase tracking-[0.2em] text-[var(--pe-board-text-2)] sm:text-[14px]">
          {head.title}{" "}
          <span className={`ml-1 inline-block rounded-full px-2 py-0.5 align-middle text-[11px] tracking-[0.08em] ${live ? "bg-[var(--pe-board-chip-live-bg)] text-[var(--pe-board-chip-live-text)] ring-1 ring-[var(--pe-board-warn-ring)]" : "bg-[var(--pe-board-chip-official-bg)] text-[var(--pe-board-chip-official-text)] ring-1 ring-[var(--pe-board-info-ring)]"}`}>
            {head.chip}
          </span>
        </h2>

        <p
          data-testid="debt-counter"
          data-mode={live ? "live" : "official"}
          data-value={live ? Math.trunc(liveValue) : Math.round(officialBn * 1e9)}
          className="mt-3 font-semibold leading-none tracking-[-0.02em] text-[var(--pe-board-digits)] [font-variant-numeric:tabular-nums] text-[clamp(30px,7.4vw,84px)]"
        >
          <span className="mr-[0.25em] align-baseline text-[0.42em] font-medium tracking-[0.04em] text-[var(--pe-board-muted)]">{prefix}</span>
          {live ? <Digits text={fullDigits(liveValue)} animate={running && !reduced} /> : <span>{billions(officialBn, 1)}<span className="ml-[0.2em] text-[0.42em] font-medium text-[var(--pe-board-muted)]">billion</span></span>}
        </p>
        <p className="sr-only" aria-live="polite">
          {live
            ? `Estimated current public debt (model nowcast, not an official figure${model.state === "stopped" ? "; model stopped" : ""}): about ${prefix} ${billions(liveValue / 1e9, 0)} billion.`
            : `Official gross public debt: ${prefix} ${billions(officialBn, 1)} billion at ${dayLabel(baseline.date)}.`}
        </p>

        <p data-testid="debt-counter-explanation" className="mx-auto mt-3 max-w-2xl text-[13px] leading-relaxed text-[var(--pe-board-text-2)] sm:text-[14px]">
          {explanation(mode, model, freshness, usdNote)}
        </p>
        {live && freshness.hasTrend && snap.status !== "baseline-only" && (
          <p className="mt-2 text-[14px] font-medium text-[var(--pe-board-change)] [font-variant-numeric:tabular-nums]">
            {since >= 0 ? "+" : "−"} {prefix} {billions(Math.abs(since), 1)} billion ({since >= 0 ? "+" : "−"}
            {Math.abs(sincePct).toFixed(2)}%){" "}
            <span className="font-normal text-[var(--pe-board-text-2)]">modelled change since the official {dayLabel(baseline.date)} figure · not reported borrowing</span>
          </p>
        )}
      </div>

      <ul aria-label="Data status" data-testid="debt-counter-states" className="mt-4 flex flex-wrap justify-center gap-1.5">
        {statePills({ ...states, model }).map((p) => (
          <li key={p.key} data-state={p.key} data-tone={p.tone} className={`inline-flex items-center gap-1.5 rounded-full bg-[var(--pe-board-control-bg)] px-2.5 py-1 text-[12px] ring-1 ${TONE[p.tone].ring} ${TONE[p.tone].text}`}>
            <span className={`inline-block h-1.5 w-1.5 rounded-full ${TONE[p.tone].dot}`} aria-hidden="true" />
            {p.text}
          </li>
        ))}
      </ul>

      <dl data-testid="debt-counter-timestamps" className="mt-4 grid grid-cols-1 gap-x-4 gap-y-2 border-t border-[var(--pe-board-border)] pt-3 text-[12px] min-[480px]:grid-cols-2 lg:grid-cols-3">
        {rows.map(([k, v]) => (
          <div key={k} className="min-w-0">
            <dt className="uppercase tracking-[0.08em] text-[var(--pe-board-subtle)]">{k}</dt>
            <dd className={`[font-variant-numeric:tabular-nums] ${k === "Last server refresh" && !refresh.ok ? "text-[var(--pe-board-warn-text)]" : "text-[var(--pe-board-value)]"}`}>{v}</dd>
          </div>
        ))}
      </dl>

      <details data-testid="debt-counter-how" className="group mt-3 rounded-lg border border-[var(--pe-board-border)] bg-[var(--pe-board-panel)] px-3 text-[13px]">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 py-2 font-medium text-[var(--pe-board-info-text)] focus-visible:outline-2 focus-visible:outline-[var(--pe-board-focus)]">
          How the counter moves
          <span aria-hidden="true" className="text-[var(--pe-board-subtle)] transition-transform group-open:rotate-90">›</span>
        </summary>
        <ol className="list-decimal space-y-1.5 pb-3 pl-5 leading-relaxed text-[var(--pe-board-text-2)]">
          {steps.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
      </details>

      <div className="mt-3 flex flex-wrap justify-center gap-3 text-[13px]">
        <a href="#methodology" className="rounded text-[var(--pe-board-link)] underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-[var(--pe-board-focus)]">How the estimate is made</a>
        <a href="#sources" className="rounded text-[var(--pe-board-link)] underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-[var(--pe-board-focus)]">Official sources</a>
      </div>
      <style>{`@keyframes pe-debt-pulse{0%,100%{opacity:1}50%{opacity:.35}}`}</style>
    </section>
  );
}
