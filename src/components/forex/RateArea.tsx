"use client";

// One exchange-rate series as a filled area on a real time axis (the "Area" view of the Forex rate explorer). Same tokens, axis and tooltip
// conventions as DateLines; the y-axis is fitted to the data, never forced to zero, because a rate's level near 280 is not the story — its moves are.

import { useMemo } from "react";
import { Area, AreaChart, CartesianGrid, Tooltip, XAxis, YAxis } from "recharts";
import type { TooltipContentProps } from "recharts";
import type { NameType, ValueType } from "recharts/types/component/DefaultTooltipContent";
import { ANIMATION, AXIS, Box, tipBox, viz, yTick, type Colour } from "@/components/analytics/TimeCharts";
import { useSafeReducedMotion } from "@/hooks/useSafeReducedMotion";
import { timeTicks, toTs, tsToIso } from "@/lib/policyRate/dateSeries";
import { formatDate } from "@/lib/policyRate/format";
import { formatRate, type FxPoint } from "@/lib/forex/math";

export default function RateArea({
  points,
  label,
  color = "blue",
  decimals,
  axisDecimals,
  height = 320,
  ariaLabel,
  animate = false,
}: {
  points: FxPoint[];
  label: string;
  color?: Colour;
  decimals: number;
  axisDecimals: number;
  height?: number;
  ariaLabel: string;
  animate?: boolean;
}) {
  const reduced = useSafeReducedMotion();
  const rows = useMemo(() => points.map((p) => ({ t: toTs(p.date), v: p.value })), [points]);
  const gradientId = useMemo(() => `fx-area-${label.replace(/[^a-z0-9]/gi, "")}`, [label]);
  if (rows.length < 2) return <p className="px-1 py-10 text-center text-[14px] text-pe-text-3">No observations in this range.</p>;
  const from = rows[0].t;
  const to = rows[rows.length - 1].t;
  const ticks = timeTicks(from, to, 6);
  const labelOf = new Map(ticks.map((t) => [t.ts, t.label]));

  const tip = ({ active, payload, label: l }: TooltipContentProps<ValueType, NameType>) => {
    if (!active || !payload?.length) return null;
    const v = payload[0].value;
    return (
      <div style={tipBox}>
        <p style={{ color: "var(--chart-tooltip-label)", fontSize: 12, marginBottom: 4 }}>{formatDate(tsToIso(Number(l)))}</p>
        <p style={{ display: "flex", justifyContent: "space-between", gap: 12, fontSize: 13, color: "var(--chart-tooltip-value)" }}>
          <span style={{ color: "var(--chart-tooltip-label)" }}>{label}</span>
          <span style={{ fontVariantNumeric: "tabular-nums", fontWeight: 500 }}>{typeof v === "number" ? formatRate(v, decimals) : "no data"}</span>
        </p>
      </div>
    );
  };

  return (
    <Box height={height} ariaLabel={ariaLabel}>
      <AreaChart data={rows} margin={{ top: 8, right: 12, bottom: 0, left: -8 }} accessibilityLayer>
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={viz(color)} stopOpacity={0.28} />
            <stop offset="100%" stopColor={viz(color)} stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
        <XAxis
          dataKey="t"
          type="number"
          scale="time"
          domain={[from, to]}
          ticks={ticks.map((t) => t.ts)}
          tickFormatter={(v: number) => labelOf.get(v) ?? ""}
          tick={AXIS}
          tickLine={false}
          axisLine={false}
        />
        <YAxis domain={["auto", "auto"]} tickFormatter={yTick("", axisDecimals)} tick={AXIS} tickLine={false} axisLine={false} width={52} />
        <Tooltip content={tip} cursor={{ stroke: "var(--chart-axis)", strokeDasharray: "3 3" }} />
        <Area
          dataKey="v"
          name={label}
          type="linear"
          stroke={viz(color)}
          strokeWidth={2}
          fill={`url(#${gradientId})`}
          activeDot={{ r: 4, stroke: "var(--pe-surface)", strokeWidth: 1.5 }}
          isAnimationActive={animate && !reduced}
          animationDuration={ANIMATION.duration}
          animationEasing={ANIMATION.easing}
        />
      </AreaChart>
    </Box>
  );
}
