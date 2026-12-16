"use client";

// The Debt Tracker's headline: a live-terminal counter of Pakistan's gross public debt.
//
// INTEGRITY. The figure shown in "Live estimate" mode is the server's model estimate advanced with the SAME linear formula (src/lib/debt/live.ts); the browser
// never invents a growth rate. "Official only" shows SBP's latest published stock exactly as published (to 0.1 billion), with no fake trailing digits.
// The model is labelled as an estimate everywhere it appears.
//
// PERFORMANCE. Updates ~8 times a second while visible, stops entirely when the tab is hidden, and under prefers-reduced-motion updates every 5 seconds
// without any rolling animation. Digits sit in fixed-width cells, so nothing shifts as they change. Every 15 minutes (when visible) it re-anchors to a
// fresh server estimate from the members-only API; if that fails it keeps the current model, it never substitutes a number.

import { useCallback, useEffect, useRef, useState } from "react";
import { useSafeReducedMotion } from "@/hooks/useSafeReducedMotion";
import { advance, type LiveSnapshot } from "@/lib/debt/live";
import { billions, dayLabel, fullDigits, pktTimestamp } from "@/lib/debt/format";

export type Currency = "PKR" | "USD";
export type Mode = "live" | "official";

const TICK_MS = 125;
const REDUCED_TICK_MS = 5000;
const RESYNC_MS = 15 * 60_000;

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
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-full border border-[#24385A] bg-[#0B1A2E] p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={`rounded-full px-3 py-1 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8DB8FF] ${
            value === o.value ? "bg-[#DCE8FA] text-[#071222]" : "text-[#A9BAD3] hover:text-[#E6EEF9]"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function LiveCounter({
  snapshot: initial,
  baseline,
  modelVersion,
  retrievedOn,
  currency,
  mode,
  onCurrency,
  onMode,
}: {
  snapshot: LiveSnapshot;
  baseline: CounterBaseline;
  modelVersion: string;
  retrievedOn: string;
  currency: Currency;
  mode: Mode;
  onCurrency: (c: Currency) => void;
  onMode: (m: Mode) => void;
}) {
  const reduced = useSafeReducedMotion();
  const [snap, setSnap] = useState<LiveSnapshot>(initial);
  // First render uses the server's own instant, so server and client markup match; the clock starts after hydration.
  const [now, setNow] = useState<number>(initial.at);
  // The snapshot was computed at initial.at, so a page served from cache long after that re-anchors on the first tick.
  const lastSync = useRef(initial.at);

  const resync = useCallback(async () => {
    try {
      const r = await fetch("/api/debt/overview", { cache: "no-store", credentials: "same-origin" });
      if (!r.ok) return;
      const j = (await r.json()) as { estimate?: LiveSnapshot & { status: LiveSnapshot["status"] }; model?: { horizonDays: number } };
      if (j.estimate && j.model && Number.isFinite(j.estimate.totalBn)) setSnap({ ...j.estimate, horizonDays: j.model.horizonDays });
    } catch {
      // keep the current model; never substitute a figure
    } finally {
      lastSync.current = Date.now();
    }
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    const start = () => {
      if (timer || document.hidden) return;
      setNow(Date.now());
      timer = setInterval(() => {
        setNow(Date.now());
        if (Date.now() - lastSync.current > RESYNC_MS) void resync();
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
  }, [reduced, resync]);

  const live = mode === "live";
  const liveValue = advance(snap, now, currency);
  const officialBn = currency === "PKR" ? baseline.grossPublicBn : baseline.grossPublicBn / baseline.pkrPerUsd;
  const since = live ? liveValue / 1e9 - officialBn : 0;
  const sincePct = (since / officialBn) * 100;
  const prefix = currency === "PKR" ? "PKR" : "USD";
  const frozen = snap.status !== "within-horizon";

  return (
    <section
      aria-labelledby="debt-counter-title"
      className="relative overflow-hidden rounded-[calc(var(--pe-radius)+4px)] border border-[#1C2E4A] bg-[#06101E] px-4 pb-5 pt-4 text-[#E6EEF9] shadow-[0_1px_0_#22385B_inset] sm:px-7 sm:pb-7"
      style={{
        backgroundImage:
          "linear-gradient(rgba(120,160,220,0.055) 1px, transparent 1px), linear-gradient(90deg, rgba(120,160,220,0.055) 1px, transparent 1px), radial-gradient(120% 90% at 50% 0%, #0D2140 0%, #06101E 62%)",
        backgroundSize: "28px 28px, 28px 28px, 100% 100%",
      }}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-[0.14em] text-[#8EA3C2]">
          <span className="inline-block h-2 w-2 rounded-full bg-[#34D399]" aria-hidden="true" style={live && !reduced && !frozen ? { animation: "pe-debt-pulse 2s ease-in-out infinite" } : undefined} />
          {live ? (frozen ? "Model paused · awaiting new official data" : "Live model · updating") : "Official · as published"}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <TerminalToggle label="Currency" value={currency} onChange={onCurrency} options={[{ value: "PKR", label: "PKR" }, { value: "USD", label: "USD" }]} />
          <TerminalToggle label="Figure shown" value={mode} onChange={onMode} options={[{ value: "live", label: "Live estimate" }, { value: "official", label: "Official only" }]} />
        </div>
      </div>

      <div className="mt-5 text-center">
        <h2 id="debt-counter-title" className="text-[13px] font-semibold uppercase tracking-[0.2em] text-[#A9BAD3] sm:text-[14px]">
          Pakistan public debt{" "}
          <span className={`ml-1 inline-block rounded-full px-2 py-0.5 align-middle text-[11px] tracking-[0.08em] ${live ? "bg-[#3A2A06] text-[#F5C451] ring-1 ring-[#6B4E0E]" : "bg-[#0E2A4D] text-[#8DB8FF] ring-1 ring-[#1F4A80]"}`}>
            {live ? "Estimated · live model" : `Official · SBP${baseline.status === "official-provisional" ? " · provisional" : ""}`}
          </span>
        </h2>

        <p
          data-testid="debt-counter"
          data-mode={live ? "live" : "official"}
          data-value={live ? Math.trunc(liveValue) : Math.round(officialBn * 1e9)}
          className="mt-3 font-semibold leading-none tracking-[-0.02em] text-[#F2F7FF] [font-variant-numeric:tabular-nums] text-[clamp(30px,7.4vw,84px)]">
          <span className="mr-[0.25em] align-baseline text-[0.42em] font-medium tracking-[0.04em] text-[#8EA3C2]">{prefix}</span>
          {live ? <Digits text={fullDigits(liveValue)} animate={!reduced} /> : <span>{billions(officialBn, 1)}<span className="ml-[0.2em] text-[0.42em] font-medium text-[#8EA3C2]">billion</span></span>}
        </p>
        <p className="sr-only" aria-live="polite">
          {live
            ? `Estimated gross public debt, live model: about ${prefix} ${billions(liveValue / 1e9, 0)} billion. Not an official figure.`
            : `Official gross public debt: ${prefix} ${billions(officialBn, 1)} billion at ${dayLabel(baseline.date)}.`}
        </p>

        <p className="mx-auto mt-3 max-w-2xl text-[13px] leading-relaxed text-[#A9BAD3] sm:text-[14px]">
          {live ? (
            <>
              Model estimate: SBP&rsquo;s official stock at {dayLabel(baseline.date)} plus a modelled net change since. Pakistan publishes its debt quarterly, not
              in real time{currency === "USD" ? `; converted at SBP's ${dayLabel(baseline.date)} rate of ${baseline.pkrPerUsd} PKR per USD` : ""}.
            </>
          ) : (
            <>
              Gross public debt as published by the State Bank of Pakistan for {dayLabel(baseline.date)}
              {baseline.status === "official-provisional" ? " (provisional)" : ""}
              {currency === "USD" ? `, converted at SBP's quarter-end rate of ${baseline.pkrPerUsd} PKR per USD` : ""}.
            </>
          )}
        </p>
        {live && (
          <p className="mt-2 text-[14px] font-medium text-[#7EE2B8] [font-variant-numeric:tabular-nums]">
            {since >= 0 ? "+" : "−"} {prefix} {billions(Math.abs(since), 1)} billion ({since >= 0 ? "+" : "−"}
            {Math.abs(sincePct).toFixed(2)}%) <span className="font-normal text-[#A9BAD3]">modelled since the official figure</span>
          </p>
        )}
      </div>

      <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-[#1C2E4A] pt-3 text-[12px] sm:grid-cols-4">
        {[
          ["Official baseline", `${dayLabel(baseline.date)}${baseline.status === "official-provisional" ? " (P)" : ""}`],
          ["Data retrieved", dayLabel(retrievedOn)],
          [live ? "Calculated" : "Shown", pktTimestamp(now)],
          ["Model", live ? `${modelVersion}${frozen ? " · paused" : ""}` : "not applied"],
        ].map(([k, v]) => (
          <div key={k} className="min-w-0">
            <dt className="uppercase tracking-[0.08em] text-[#6F86A8]">{k}</dt>
            <dd className="truncate text-[#D3DEEE] [font-variant-numeric:tabular-nums]">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-3 flex flex-wrap justify-center gap-3 text-[13px]">
        <a href="#methodology" className="rounded text-[#8DB8FF] underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-[#8DB8FF]">How the estimate is made</a>
        <a href="#sources" className="rounded text-[#8DB8FF] underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-[#8DB8FF]">Official sources</a>
      </div>
      <style>{`@keyframes pe-debt-pulse{0%,100%{opacity:1}50%{opacity:.35}}`}</style>
    </section>
  );
}
