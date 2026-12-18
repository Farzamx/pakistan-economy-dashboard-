// Small static SVG charts for the landing page's demonstrations (G45-D). Server-rendered, no JavaScript, no animation; each is a labelled image whose
// numbers are also printed as text beside it. Coordinates are computed from the values given, nothing else.

export function Sparkline({ values, ariaLabel, height = 48, stroke = "var(--cyan)" }: { values: number[]; ariaLabel: string; height?: number; stroke?: string }) {
  if (values.length < 2) return null;
  const w = 240;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => [(i / (values.length - 1)) * w, height - 4 - ((v - min) / span) * (height - 8)] as const);
  const d = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const [lx, ly] = pts[pts.length - 1];
  return (
    <svg viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" role="img" aria-label={ariaLabel} className="block h-12 w-full">
      <path d={`${d} L${w},${height} L0,${height} Z`} fill={stroke} opacity={0.08} />
      <path d={d} fill="none" stroke={stroke} strokeWidth={1.75} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={lx} cy={ly} r={2.5} fill={stroke} />
    </svg>
  );
}

/** Quarter-end bars: one bar per observation, the latest emphasised. */
export function MiniBars({ values, labels, ariaLabel }: { values: number[]; labels: string[]; ariaLabel: string }) {
  if (values.length === 0) return null;
  const w = 480;
  const h = 140;
  const gap = 4;
  const bw = (w - gap * (values.length - 1)) / values.length;
  const max = Math.max(...values);
  return (
    <svg viewBox={`0 0 ${w} ${h + 18}`} role="img" aria-label={ariaLabel} className="block h-auto w-full">
      {values.map((v, i) => {
        const bh = (v / max) * h;
        const last = i === values.length - 1;
        return <rect key={labels[i]} x={i * (bw + gap)} y={h - bh} width={bw} height={bh} rx={2} fill={last ? "var(--cyan)" : "var(--indigo)"} opacity={last ? 0.95 : 0.55} />;
      })}
      <text x={0} y={h + 14} fontSize={11} fill="var(--muted)" style={{ fontFamily: "var(--font-marketing-data)" }}>
        {labels[0]}
      </text>
      <text x={w} y={h + 14} fontSize={11} fill="var(--muted)" textAnchor="end" style={{ fontFamily: "var(--font-marketing-data)" }}>
        {labels[labels.length - 1]}
      </text>
    </svg>
  );
}
