"use client";

// Small, dependency-free visuals for the Debt Tracker: a two-part donut and ranked composition bars. Values come straight from the official tables;
// shares are computed from the same table's own total. Text uses text tokens, never the series colour.

import type { ReactNode } from "react";

export function Donut({ parts, centre, label }: { parts: { key: string; label: string; value: number; color: string }[]; centre: ReactNode; label: string }) {
  const total = parts.reduce((a, p) => a + p.value, 0);
  const R = 70;
  const C = 2 * Math.PI * R;
  const GAP = 2.5; // surface gap between segments, in px of circumference
  const starts = parts.map((_, i) => parts.slice(0, i).reduce((a, p) => a + (p.value / total) * C, 0));
  return (
    <div className="relative mx-auto aspect-square w-full max-w-[220px]">
      <svg viewBox="0 0 180 180" className="h-full w-full -rotate-90" role="img" aria-label={label}>
        <circle cx="90" cy="90" r={R} fill="none" stroke="var(--pe-surface-2)" strokeWidth="22" />
        {parts.map((p, i) => {
          const len = (p.value / total) * C;
          return (
            <circle key={p.key} cx="90" cy="90" r={R} fill="none" stroke={p.color} strokeWidth="22" strokeDasharray={`${Math.max(len - GAP, 0)} ${C}`} strokeDashoffset={-starts[i]}>
              <title>{`${p.label}: ${((p.value / total) * 100).toFixed(1)}%`}</title>
            </circle>
          );
        })}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">{centre}</div>
    </div>
  );
}

export function ShareBars({ items, color, format, caption }: { items: { key: string; label: string; value: number; sharePct: number }[]; color: string; format: (v: number) => string; caption: string }) {
  const max = Math.max(...items.map((i) => i.sharePct));
  return (
    <table className="w-full border-collapse text-[13px]">
      <caption className="sr-only">{caption}</caption>
      <thead className="sr-only">
        <tr>
          <th scope="col">Category</th>
          <th scope="col">Share</th>
          <th scope="col">Amount</th>
        </tr>
      </thead>
      <tbody>
        {items.map((i) => (
          <tr key={i.key} className="group">
            <th scope="row" className="w-[42%] py-1.5 pr-2 text-left align-middle font-normal text-pe-text-2">{i.label}</th>
            <td className="py-1.5 align-middle">
              <div className="h-2.5 w-full rounded-full bg-pe-surface-2" title={`${i.label}: ${format(i.value)}`}>
                <div className="h-2.5 rounded-full" style={{ width: `${(i.sharePct / max) * 100}%`, background: color, minWidth: 3 }} />
              </div>
            </td>
            <td className="w-[1%] whitespace-nowrap py-1.5 pl-3 text-right align-middle tabular-nums text-pe-text">{i.sharePct.toFixed(1)}%</td>
            <td className="hidden w-[1%] whitespace-nowrap py-1.5 pl-3 text-right align-middle tabular-nums text-pe-text-3 sm:table-cell">{format(i.value)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export type Basis = "official" | "model" | "calculated" | "unavailable";
const BASIS: Record<Basis, { text: string; cls: string }> = {
  official: { text: "Official", cls: "bg-[color-mix(in_srgb,var(--pe-viz-blue)_14%,transparent)] text-pe-text" },
  model: { text: "Model estimate", cls: "bg-[color-mix(in_srgb,var(--pe-viz-amber)_18%,transparent)] text-pe-text" },
  calculated: { text: "PEIC-calculated", cls: "bg-pe-surface-2 text-pe-text-2" },
  unavailable: { text: "Unavailable", cls: "bg-pe-surface-2 text-pe-text-3" },
};

export function BasisChip({ basis }: { basis: Basis }) {
  return <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-medium tracking-[0.02em] ${BASIS[basis].cls}`}>{BASIS[basis].text}</span>;
}

export function MetricCard({ icon, label, value, unit, sub, basis, accent }: { icon: ReactNode; label: string; value: string; unit?: string; sub: ReactNode; basis: Basis; accent: string }) {
  return (
    <li className="flex min-w-0 flex-col gap-1 rounded-[var(--pe-radius)] border border-pe-border bg-pe-surface px-3.5 py-3" style={{ boxShadow: `inset 0 2px 0 ${accent}` }}>
      <div className="flex items-center justify-between gap-2">
        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-md" style={{ background: `color-mix(in srgb, ${accent} 16%, transparent)`, color: accent }} aria-hidden="true">
          {icon}
        </span>
        <BasisChip basis={basis} />
      </div>
      <span className="text-[13px] font-medium leading-snug text-pe-text-2 [text-wrap:balance]">{label}</span>
      <p className="text-[22px] font-semibold leading-tight tracking-[-0.01em] text-pe-text tabular-nums">
        {value}
        {unit && <span className="ml-1 text-[14px] font-medium text-pe-text-2">{unit}</span>}
      </p>
      <p className="text-[12px] leading-snug text-pe-text-3">{sub}</p>
    </li>
  );
}

/** Minimal stroke icons (currentColor), 16px. */
export const Icon = {
  stack: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><ellipse cx="12" cy="6" rx="8" ry="3" /><path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6" /><path d="M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6" /></svg>,
  pulse: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12h4l3-8 4 16 3-8h4" /></svg>,
  home: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 10.5 12 4l9 6.5" /><path d="M5 9.5V20h14V9.5" /></svg>,
  globe: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></svg>,
  people: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5" /><circle cx="17" cy="9" r="2.5" /><path d="M16.5 14.6c2.5.3 4.3 2.2 5 5.4" /></svg>,
};
