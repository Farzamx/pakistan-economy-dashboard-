// The hero's indicator tape. Values arrive pre-fetched from the server (see src/app/page.tsx); this component only formats and lays them out.
// It never fetches anything itself, so there is no spinner and no placeholder: a value is either the real last-known number with its real date, or
// (if a fetch genuinely failed upstream) simply omitted from the array this component receives.
//
// The real value is in the server HTML (pre-deployment fixes, 30 Nov 2026; docs/peic-predeployment-marketing-fixes.md). The tape used to count up
// from 0 after hydration, so the HTML that search engines, link previews and visitors without JavaScript received said "SBP Policy Rate 0.00%".
// A count-up necessarily shows numbers that are not the data, so it was replaced by a CSS-only entrance (fade and rise, staggered) that never
// changes the number: the value printed is always the value. It runs without JavaScript, ends fully visible, and is off under reduced motion.
// No client hooks are needed, so this is a server component.

export interface TapeCell {
  label: string;
  value: number;
  unit: string;
  decimals: number;
  direction: "up" | "down" | "flat";
  changeLabel: string;
  asOf: string;
}

const STAGGER_MS = 50;
/** Matches the hero's overall entrance choreography — the tape begins after the trust line finishes (see Hero.tsx). */
const TAPE_START_DELAY_MS = 700;

/** The printed figure: the real value, rounded to the cell's precision. Never a placeholder, never an animated intermediate. */
export function formatTapeValue(n: number, decimals: number, unit: string): string {
  return `${n.toFixed(decimals)}${unit}`;
}

function DirectionGlyph({ direction }: { direction: TapeCell["direction"] }) {
  if (direction === "flat") return <span style={{ color: "var(--muted)" }}>→</span>;
  const isUp = direction === "up";
  return (
    <span aria-hidden="true" style={{ color: isUp ? "var(--up)" : "var(--down)" }}>
      {isUp ? "▲" : "▼"}
    </span>
  );
}

function Cell({ cell, index }: { cell: TapeCell; index: number }) {
  return (
    <div
      className="mkt-tape-cell mkt-tape-enter flex min-w-[177px] shrink-0 snap-start flex-col gap-1 px-5 py-4 min-[1024px]:min-w-0 min-[1024px]:flex-1 min-[1024px]:px-6"
      style={{ animationDelay: `${TAPE_START_DELAY_MS + index * STAGGER_MS}ms` }}
    >
      <span className="text-[12px] uppercase tracking-[0.1em]" style={{ fontFamily: "var(--font-marketing-data)", color: "var(--muted)" }}>
        {cell.label}
      </span>
      <span className="text-[18px] font-medium min-[1024px]:text-[20px]" style={{ fontFamily: "var(--font-marketing-data)", color: "var(--paper)" }}>
        {formatTapeValue(cell.value, cell.decimals, cell.unit)}
      </span>
      <span className="flex items-center gap-1 text-[13px]" style={{ fontFamily: "var(--font-marketing-data)" }}>
        <DirectionGlyph direction={cell.direction} />
        <span style={{ color: cell.direction === "up" ? "var(--up)" : cell.direction === "down" ? "var(--down)" : "var(--muted)" }}>{cell.changeLabel}</span>
      </span>
      <span className="text-[12px]" style={{ fontFamily: "var(--font-marketing-data)", color: "var(--muted)" }}>
        as of {cell.asOf}
      </span>
    </div>
  );
}

export default function LiveIndicatorTape({ cells }: { cells: TapeCell[] }) {
  return (
    <div
      role="region"
      aria-label="Latest indicators"
      tabIndex={0}
      className="mkt-tape hide-scrollbar w-full overflow-x-auto focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--cyan)] min-[1024px]:overflow-visible"
      style={{ borderTop: "1px solid var(--ink-raised)", background: "rgba(18, 24, 41, 0.72)", backdropFilter: "blur(12px)", WebkitBackdropFilter: "blur(12px)" }}
    >
      <div className="mkt-tape-track flex snap-x snap-mandatory min-[1024px]:snap-none">
        {cells.map((cell, i) => (
          <div key={cell.label} className="flex min-[1024px]:flex-1" style={{ borderLeft: i === 0 ? "none" : "1px solid var(--ink-raised)" }}>
            <Cell cell={cell} index={i} />
          </div>
        ))}
      </div>
    </div>
  );
}
