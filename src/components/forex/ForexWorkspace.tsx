"use client";

// The interactive part of the Forex Intelligence page (G45): rate explorer, currency comparison against the rupee, converter and the official-vs-
// market view. Every number is computed in the browser from the dataset the server page passed in (src/lib/forex/data.ts); nothing is fetched
// here, nothing is stored, and nothing is invented — a calculation without the data it needs says so instead of showing a figure.

import { useMemo, useState, useSyncExternalStore } from "react";
import { ChartFrame, Callout } from "@/components/analytics/ChartFrame";
import { ClusteredBars, SignedBars, viz, type Colour, type ClusterDatum } from "@/components/analytics/TimeCharts";
import { DateLines, type DateLineSeries } from "@/components/analytics/DateCharts";
import { ControlBar, Key, Segmented, Select, SeriesToggles } from "@/components/analytics/controls";
import { KpiTile } from "@/components/analytics/KpiTile";
import { ShellSection } from "@/components/seo/DataPageShell";
import NumericInput from "@/components/inputs/NumericInput";
import PeicIcon from "@/components/icons/PeicIcon";
import RateArea from "@/components/forex/RateArea";
import { formatDate } from "@/lib/policyRate/format";
import type { ForexDataset, PairHistory } from "@/lib/forex/data";
import {
  RANGES,
  RANGE_BY_ID,
  annualisedVolatility,
  changeOver,
  computeInsights,
  convert,
  formatRate,
  formatSignedPercent,
  formatSignedRate,
  indexSeries,
  inversePercent,
  latestTwo,
  performance,
  rangeSupported,
  sliceRange,
  type FxPoint,
  type PairPerformance,
  type QuoteBook,
  type RangeId,
} from "@/lib/forex/math";
import { CURRENCIES, DEFAULT_PAIR, PAIRS, PAIR_BY_ID, PKR_PAIRS, forexHref, pairLabel, parsePairParam, type CurrencyCode, type PairId } from "@/lib/forex/pairs";

// ── presentation constants ─────────────────────────────────────────────────

/** Each currency keeps its colour wherever it appears (colour follows the entity). CNY and CHF reuse a hue with a dash, which lines can show. */
const STYLE: Record<PairId, { color: Colour; dash?: string }> = {
  USDPKR: { color: "blue" },
  EURPKR: { color: "orange" },
  GBPPKR: { color: "teal" },
  SARPKR: { color: "purple" },
  AEDPKR: { color: "amber" },
  JPYPKR: { color: "slate" },
  CNYPKR: { color: "blue", dash: "6 3" },
  CHFPKR: { color: "orange", dash: "2 3" },
  EURUSD: { color: "blue" },
  GBPUSD: { color: "teal" },
  EURGBP: { color: "purple" },
};

const MAX_COMPARED = 6;
const DEFAULT_COMPARED: PairId[] = ["USDPKR", "EURPKR", "GBPPKR", "SARPKR", "AEDPKR", "JPYPKR"];
const HORIZONS: RangeId[] = ["1M", "3M", "6M", "1Y"];
const HORIZON_COLOURS: Record<string, Colour> = { "1M": "slate", "3M": "teal", "6M": "purple", "1Y": "blue" };
const CONVERTER_CURRENCIES: CurrencyCode[] = ["PKR", "USD", "EUR", "GBP", "SAR", "AED", "JPY", "CNY", "CHF"];

const SOURCE_MARKET = "Yahoo Finance, indicative market closing rates; refreshed about hourly.";

// ── helpers ────────────────────────────────────────────────────────────────

function pointsFor(h: PairHistory | undefined, range: RangeId): FxPoint[] {
  if (!h) return [];
  const r = RANGE_BY_ID.get(range)!;
  return sliceRange(h[r.resolution], r.months);
}

function supportedRanges(h: PairHistory | undefined): RangeId[] {
  if (!h) return [];
  return RANGES.filter((r) => rangeSupported(h[r.resolution], r.months)).map((r) => r.id);
}

function latestPoint(h: PairHistory | undefined): FxPoint | null {
  if (!h) return null;
  return h.daily[h.daily.length - 1] ?? h.monthly[h.monthly.length - 1] ?? null;
}

function methodLabel(id: PairId): string {
  return PAIR_BY_ID.get(id)?.method === "derived" ? "Calculated cross" : "Direct quote";
}

/** What a move in this pair means, in words: for X/PKR a rise is the rupee weakening. */
function directionWords(id: PairId, change: number): string {
  if (change === 0) return "unchanged";
  const p = PAIR_BY_ID.get(id)!;
  if (p.quote === "PKR") return change > 0 ? "rupee weaker" : "rupee stronger";
  return change > 0 ? `${p.base} stronger against ${p.quote}` : `${p.base} weaker against ${p.quote}`;
}

/** Decimals that keep a converted amount readable whatever its size. */
function amountDecimals(v: number): number {
  const a = Math.abs(v);
  return a >= 100 ? 2 : a >= 1 ? 4 : 6;
}

function rangeText(id: RangeId): string {
  return id === "MAX" ? "the full history" : `the last ${{ "1M": "month", "3M": "3 months", "6M": "6 months", "1Y": "year", "5Y": "5 years" }[id]}`;
}

// The ?pair= in the address (from an old single-pair URL, a share or the menu). Read through useSyncExternalStore: the server and the first
// client render agree on "no pair", then the real value is picked up — no hydration mismatch and no effect that sets state.
const noopSubscribe = () => () => {};
function usePairParam(): PairId | null {
  const search = useSyncExternalStore(noopSubscribe, () => window.location.search, () => "");
  return useMemo(() => parsePairParam(new URLSearchParams(search).get("pair")), [search]);
}

/** Keeps the address shareable: the chosen pair goes into ?pair= (none for the default), replacing the history entry, keeping any #fragment. */
function writePairToUrl(id: PairId) {
  const target = new URL(forexHref(id), window.location.origin);
  window.history.replaceState(window.history.state, "", `${window.location.pathname}${target.search}${window.location.hash}`);
}

function downloadCsv(filename: string, header: string[], rows: (string | number)[][], note: string) {
  const esc = (v: string | number) => (typeof v === "number" ? String(v) : /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const body = [`# ${note}`, header.map(esc).join(","), ...rows.map((r) => r.map(esc).join(","))].join("\n");
  const url = URL.createObjectURL(new Blob([body], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

const buttonClass =
  "inline-flex items-center gap-1.5 rounded-[var(--pe-radius)] border border-pe-border-strong bg-pe-surface px-2.5 py-1.5 text-[13px] font-medium text-pe-text-2 transition-colors hover:bg-pe-surface-2 hover:text-pe-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--pe-focus)] disabled:cursor-not-allowed disabled:opacity-50";

function Chip({ children, tone = "neutral" }: { children: React.ReactNode; tone?: "neutral" | "derived" | "official" }) {
  const cls =
    tone === "derived"
      ? "border-[var(--pe-warn-border)] bg-[var(--pe-warn-bg)] text-[var(--pe-warn-text)]"
      : tone === "official"
        ? "border-pe-accent/40 bg-pe-accent/10 text-pe-accent"
        : "border-pe-border bg-pe-surface-2 text-pe-text-2";
  return <span className={`inline-flex items-center rounded-[var(--pe-radius-sm)] border px-1.5 py-0.5 text-[11px] font-medium uppercase tracking-[0.05em] ${cls}`}>{children}</span>;
}

// ── component ──────────────────────────────────────────────────────────────

export default function ForexWorkspace({ data }: { data: ForexDataset }) {
  const byId = useMemo(() => new Map(data.pairs.map((p) => [p.id, p])), [data]);
  const available = useMemo(() => new Set(data.pairs.filter((p) => p.daily.length > 1 || p.monthly.length > 1).map((p) => p.id)), [data]);

  const anyMarketData = available.size > 0;

  return (
    <>
      {!anyMarketData && (
        <Callout tone="limit" title="Market rates are unavailable right now">
          The market-rate provider did not answer when this page was last built. The page tries again within the hour. The State Bank&rsquo;s official monthly
          average, further down, does not depend on it.
        </Callout>
      )}
      {anyMarketData && <RateExplorer byId={byId} available={available} />}
      {anyMarketData && <CompareSection byId={byId} available={available} />}
      {anyMarketData && <Converter byId={byId} />}
      <OfficialSection data={data} byId={byId} />
      <LabelsSection data={data} />
    </>
  );
}

// ── A. rate explorer ───────────────────────────────────────────────────────

function RateExplorer({ byId, available }: { byId: Map<PairId, PairHistory>; available: Set<PairId> }) {
  const fromUrl = usePairParam();
  const [chosen, setChosen] = useState<PairId | null>(null);
  const preferred = chosen ?? fromUrl ?? DEFAULT_PAIR;
  const pair: PairId = available.has(preferred) ? preferred : ([...available][0] ?? DEFAULT_PAIR);
  const spec = PAIR_BY_ID.get(pair)!;
  const hist = byId.get(pair);
  const ranges = supportedRanges(hist);
  const [rangeChoice, setRangeChoice] = useState<RangeId>("1Y");
  const range: RangeId = ranges.includes(rangeChoice) ? rangeChoice : (ranges[ranges.length - 1] ?? "1Y");
  const [view, setView] = useState<"line" | "area">("line");
  const pts = pointsFor(hist, range);
  const lt = latestTwo(hist?.daily ?? []);
  const change = changeOver(pts);
  const hi = pts.length ? pts.reduce((a, b) => (b.value > a.value ? b : a)) : null;
  const lo = pts.length ? pts.reduce((a, b) => (b.value < a.value ? b : a)) : null;
  const vol = annualisedVolatility(pts, RANGE_BY_ID.get(range)!.resolution);
  const dec = spec.decimals;
  const resolution = RANGE_BY_ID.get(range)!.resolution;
  const label = pairLabel(pair);

  const choose = (v: PairId) => {
    setChosen(v);
    writePairToUrl(v);
  };
  const reset = () => {
    choose(DEFAULT_PAIR);
    setRangeChoice("1Y");
    setView("line");
  };

  const series: DateLineSeries[] = [{ key: pair, label, color: STYLE[pair].color, kind: "observed", points: pts, monthly: resolution === "monthly" }];

  return (
    <ShellSection id="rate" title="Rate explorer" description="Pick a pair and a period: the latest rate, how it compares with the previous close, and its path.">
      <ControlBar>
        <Select
          id="fx-pair"
          label="Currency pair"
          value={pair}
          onChange={choose}
          options={PAIRS.map((p) => ({
            value: p.id,
            label: `${p.base}/${p.quote} · ${CURRENCIES[p.base].name}${p.quote === "PKR" ? " in rupees" : ` in ${CURRENCIES[p.quote].name}s`}${p.method === "derived" ? " (calculated)" : ""}${available.has(p.id) ? "" : " (unavailable)"}`,
            disabled: !available.has(p.id),
          }))}
        />
        <Segmented
          name="fx-range"
          label="Period"
          value={range}
          onChange={setRangeChoice}
          options={RANGES.filter((r) => ranges.includes(r.id)).map((r) => ({ value: r.id, label: r.label }))}
        />
        <Segmented
          name="fx-view"
          label="Chart"
          value={view}
          onChange={setView}
          options={[
            { value: "line", label: "Line" },
            { value: "area", label: "Area" },
          ]}
        />
        <div className="flex items-end gap-2">
          <button
            type="button"
            className={buttonClass}
            disabled={pts.length === 0}
            onClick={() =>
              downloadCsv(
                `peic-forex-${pair}-${range}.csv`,
                ["date", `${label} (${resolution === "daily" ? "daily close" : "monthly close"})`, "method"],
                pts.map((p) => [p.date, p.value, spec.method === "derived" ? `calculated: ${spec.derivedFrom?.formula}` : "direct quote"]),
                `PEIC Forex Intelligence. ${label}, ${rangeText(range)}. ${SOURCE_MARKET} Indicative, not a dealing rate.`,
              )
            }
          >
            Download CSV
          </button>
          <button type="button" className={buttonClass} onClick={reset}>
            Reset
          </button>
        </div>
      </ControlBar>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Chip tone={spec.method === "derived" ? "derived" : "neutral"}>{methodLabel(pair)}</Chip>
        <Chip>Historical · {resolution === "daily" ? "daily closes" : "monthly closes"}</Chip>
        {spec.method === "derived" && <span className="text-[13px] text-pe-text-2">Calculated as {spec.derivedFrom?.formula} on each date both quotes exist.</span>}
        {hist?.quality && (
          <span className="text-[13px] text-pe-text-2">
            Closes checked against {hist.quality.method}; {hist.quality.daily.rejected + hist.quality.daily.unverified} daily closes left out.{" "}
            <a href="#labels" className="underline decoration-dotted underline-offset-2 hover:text-pe-text">Why</a>
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <KpiTile
          label={`${label} latest`}
          kind={spec.method === "derived" ? "Calculated" : "Indicative"}
          value={lt ? formatRate(lt.latest.value, dec) : "—"}
          period={lt ? formatDate(lt.latest.date) : "no data"}
          previous={lt?.previous ? `${formatRate(lt.previous.value, dec)} on ${formatDate(lt.previous.date)}` : null}
          change={
            lt?.previous
              ? `${formatSignedRate(lt.latest.value - lt.previous.value, dec)} (${formatSignedPercent((lt.latest.value / lt.previous.value - 1) * 100)}) · ${directionWords(pair, lt.latest.value - lt.previous.value)}`
              : null
          }
          source="Yahoo Finance"
        />
        <KpiTile
          label={`Change over ${RANGES.find((r) => r.id === range)?.label}`}
          kind="Derived"
          value={change ? formatSignedPercent(change.percent) : "—"}
          period={change ? `${formatDate(change.from.date)} – ${formatDate(change.to.date)}` : "not enough data"}
          change={change ? `${formatSignedRate(change.absolute, dec)} · ${directionWords(pair, change.absolute)}` : null}
          note={
            change && spec.quote === "PKR" ? (
              <span className="text-[12px] text-pe-text-3">The rupee moved {formatSignedPercent(inversePercent(change.percent))} against the {CURRENCIES[spec.base].name}.</span>
            ) : undefined
          }
          source="PEIC calculation"
        />
        <KpiTile
          label="Range high / low"
          kind="Derived"
          value={hi && lo ? `${formatRate(hi.value, dec)}` : "—"}
          period={hi ? `high on ${formatDate(hi.date)}` : "no data"}
          previous={lo ? `low ${formatRate(lo.value, dec)} on ${formatDate(lo.date)}` : null}
          source="PEIC calculation"
        />
        <KpiTile
          label="Volatility"
          kind="Annualised"
          value={vol === null ? "—" : `${vol.toFixed(1)}%`}
          period={rangeText(range)}
          note={
            <span className="text-[12px] text-pe-text-3">
              {vol === null ? "Too few observations in this period to measure." : `Standard deviation of ${resolution} log changes, scaled to a year.`}
            </span>
          }
          source="PEIC calculation"
        />
      </div>

      <div className="mt-5">
        <ChartFrame
          title={`${label}, ${rangeText(range)}`}
          howToRead={`${spec.quote === "PKR" ? `Rupees per ${CURRENCIES[spec.base].name}: a rising line means the rupee is weakening.` : `${spec.quote} per ${spec.base}.`} ${resolution === "daily" ? "One point per trading day (closing rate)." : "One point per month (the month's last close; the current month is its latest close so far)."} Indicative market rates, not a dealing rate.`}
          source={`${SOURCE_MARKET}${spec.method === "derived" ? ` ${label} calculated by PEIC (${spec.derivedFrom?.formula}).` : ""}`}
          table={{
            caption: `${label}, ${rangeText(range)}`,
            head: ["Date", label],
            rows: [...pts].reverse().map((p) => [formatDate(p.date), formatRate(p.value, dec)]),
          }}
        >
          {view === "line" ? (
            <DateLines
              series={series}
              from={pts[0]?.date ?? null}
              to={pts[pts.length - 1]?.date ?? new Date().toISOString().slice(0, 10)}
              unit=""
              decimals={dec}
              axisDecimals={dec > 2 ? 3 : 0}
              zeroLine={false}
              yDomain={["auto", "auto"]}
              ariaLabel={`Line chart of ${label} over ${rangeText(range)}`}
              animate
            />
          ) : (
            <RateArea points={pts} label={label} color={STYLE[pair].color} decimals={dec} axisDecimals={dec > 2 ? 3 : 0} ariaLabel={`Area chart of ${label} over ${rangeText(range)}`} animate />
          )}
        </ChartFrame>
      </div>
    </ShellSection>
  );
}

// ── B. comparison against the rupee ────────────────────────────────────────

function CompareSection({ byId, available }: { byId: Map<PairId, PairHistory>; available: Set<PairId> }) {
  const pkrAvailable = PKR_PAIRS.filter((p) => available.has(p.id)).map((p) => p.id);
  const [picked, setPicked] = useState<Set<PairId>>(() => new Set(DEFAULT_COMPARED));
  const selected = pkrAvailable.filter((id) => picked.has(id));
  // A range every selected pair can honestly fill.
  const common = RANGES.filter((r) => selected.length > 0 && selected.every((id) => supportedRanges(byId.get(id)).includes(r.id))).map((r) => r.id);
  const [rangeChoice, setRangeChoice] = useState<RangeId>("1Y");
  const range: RangeId = common.includes(rangeChoice) ? rangeChoice : (common[common.length - 1] ?? "1Y");
  const resolution = RANGE_BY_ID.get(range)!.resolution;

  const toggle = (key: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      const id = key as PairId;
      if (next.has(id)) next.delete(id);
      else if (next.size < MAX_COMPARED) next.add(id);
      return next;
    });

  // (No manual memoization here: the React Compiler memoizes these derivations itself.)
  const indexed = indexSeries(Object.fromEntries(selected.map((id) => [id, pointsFor(byId.get(id), range)])));
  // Insights use EVERY available rupee pair (not only the ones drawn), so they do not change when a line is hidden.
  const perf: PairPerformance[] = pkrAvailable.flatMap((id) => {
    const p = performance(id, pointsFor(byId.get(id), range), resolution);
    return p ? [p] : [];
  });
  const insights = computeInsights(perf);
  const perfSelected = perf.filter((p) => selected.includes(p.id));

  const horizonRows: ClusterDatum[] = selected.map((id) => {
    const row: ClusterDatum = { period: CURRENCIES[PAIR_BY_ID.get(id)!.base].code };
    for (const h of HORIZONS) {
      const r = RANGE_BY_ID.get(h)!;
      const hist = byId.get(id);
      row[h] = hist && rangeSupported(hist[r.resolution], r.months) ? (changeOver(sliceRange(hist[r.resolution], r.months))?.percent ?? null) : null;
    }
    return row;
  });

  const lineSeries: DateLineSeries[] = indexed
    ? selected.map((id) => ({
        key: id,
        label: CURRENCIES[PAIR_BY_ID.get(id)!.base].code,
        color: STYLE[id].color,
        dash: STYLE[id].dash,
        kind: "observed" as const,
        monthly: resolution === "monthly",
        points: indexed.rows.map((r) => ({ date: r.date, value: r.values[id] })),
      }))
    : [];

  const code = (id: PairId) => CURRENCIES[PAIR_BY_ID.get(id)!.base].code;
  const name = (id: PairId) => CURRENCIES[PAIR_BY_ID.get(id)!.base].name;

  return (
    <ShellSection id="compare" title="Currencies against the rupee" description="Up to six currencies side by side, over the same period. A positive change means the currency gained and the rupee lost.">
      <ControlBar>
        <SeriesToggles
          label="Currencies"
          items={PKR_PAIRS.map((p) => ({
            key: p.id,
            label: `${p.base}${p.method === "derived" ? " (calc.)" : ""}`,
            color: viz(STYLE[p.id].color),
            dash: STYLE[p.id].dash,
            disabled: !available.has(p.id) || (!picked.has(p.id) && picked.size >= MAX_COMPARED),
          }))}
          active={new Set(selected)}
          onToggle={toggle}
        />
        <Segmented name="fx-compare-range" label="Period" value={range} onChange={setRangeChoice} options={RANGES.filter((r) => common.includes(r.id)).map((r) => ({ value: r.id, label: r.label }))} />
      </ControlBar>
      {picked.size >= MAX_COMPARED && <p className="-mt-1 mb-3 text-[13px] text-pe-text-3">Six currencies at most, so the lines stay readable. Switch one off to add another.</p>}

      {insights.count > 0 && (
        <ul className="mb-5 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4" aria-label="What the data shows">
          {insights.strongest && (
            <Insight title="Strongest against the rupee" value={`${code(insights.strongest.id)} ${formatSignedPercent(insights.strongest.percent)}`}>
              The {name(insights.strongest.id)} gained most over {rangeText(range)}; the rupee moved {formatSignedPercent(insights.strongest.pkrPercent)} against it.
            </Insight>
          )}
          {insights.weakest && (
            <Insight title="Weakest against the rupee" value={`${code(insights.weakest.id)} ${formatSignedPercent(insights.weakest.percent)}`}>
              The rupee did best against the {name(insights.weakest.id)}: {formatSignedPercent(insights.weakest.pkrPercent)} over {rangeText(range)}.
            </Insight>
          )}
          {insights.mostVolatile && insights.mostVolatile.volatility !== null && (
            <Insight title="Most volatile pair" value={`${pairLabel(insights.mostVolatile.id)} ${insights.mostVolatile.volatility.toFixed(1)}%`}>
              Annualised volatility of {resolution} changes over {rangeText(range)}.
            </Insight>
          )}
          <Insight title="The rupee's direction" value={`Weaker vs ${insights.pkrWeakerAgainst} of ${insights.count}`}>
            Over {rangeText(range)} the rupee lost ground against {insights.pkrWeakerAgainst} currenc{insights.pkrWeakerAgainst === 1 ? "y" : "ies"} and gained against{" "}
            {insights.pkrStrongerAgainst}
            {insights.largestMove ? `; the largest move was ${code(insights.largestMove.id)} at ${formatSignedPercent(insights.largestMove.percent)}` : ""}.
          </Insight>
        </ul>
      )}

      {selected.length === 0 ? (
        <p className="py-8 text-center text-[14px] text-pe-text-3">Choose at least one currency to compare.</p>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <ChartFrame
            title="Indexed to 100"
            howToRead="Each currency's price in rupees, set to 100 on the first day all selected series share, so different levels can share one axis. Above 100: the currency gained against the rupee."
            legend={<Key items={selected.map((id) => ({ label: code(id), color: viz(STYLE[id].color) }))} />}
            source={SOURCE_MARKET}
            table={
              indexed
                ? {
                    caption: `Indexed rates (first common date ${formatDate(indexed.base)} = 100)`,
                    head: ["Date", ...selected.map(code)],
                    rows: [...indexed.rows].reverse().map((r) => [formatDate(r.date), ...selected.map((id) => r.values[id].toFixed(2))]),
                  }
                : undefined
            }
          >
            {indexed ? (
              <DateLines series={lineSeries} from={indexed.rows[0]?.date ?? null} to={indexed.rows[indexed.rows.length - 1]?.date ?? indexed.base} unit="" decimals={1} zeroLine={false} yDomain={["auto", "auto"]} ariaLabel={`Indexed exchange rates against the rupee over ${rangeText(range)}`} />
            ) : (
              <p className="py-8 text-center text-[14px] text-pe-text-3">The selected series share no common date in this period.</p>
            )}
          </ChartFrame>

          <ChartFrame
            title={`Change against the rupee, ${rangeText(range)}`}
            howToRead="Percentage change in each currency's rupee price. Bars above zero: the currency gained and the rupee weakened; below zero: the rupee strengthened."
            source={SOURCE_MARKET}
            table={{
              caption: `Change against the rupee over ${rangeText(range)}`,
              head: ["Currency", "From", "To", "Change", "Rupee vs currency"],
              rows: perfSelected.map((p) => [code(p.id), formatDate(p.from.date), formatDate(p.to.date), formatSignedPercent(p.percent), formatSignedPercent(p.pkrPercent)]),
            }}
          >
            <SignedBars data={perfSelected.map((p) => ({ period: code(p.id), value: Number(p.percent.toFixed(2)) }))} metric="Change vs PKR" decimals={2} ariaLabel={`Bar chart of percentage change against the rupee over ${rangeText(range)}`} />
          </ChartFrame>

          <ChartFrame
            title="Change over several periods"
            howToRead="For each currency, the change in its rupee price over the last 1, 3, 6 and 12 months, so a recent move can be set against the longer trend. A missing bar means the history does not reach back that far."
            legend={<Key items={HORIZONS.map((h) => ({ label: h, color: viz(HORIZON_COLOURS[h]) }))} />}
            source={SOURCE_MARKET}
            table={{
              caption: "Change against the rupee over 1, 3, 6 and 12 months",
              head: ["Currency", ...HORIZONS],
              rows: horizonRows.map((r) => [String(r.period), ...HORIZONS.map((h) => (typeof r[h] === "number" ? formatSignedPercent(r[h] as number) : null))]),
            }}
          >
            <ClusteredBars data={horizonRows} series={HORIZONS.map((h) => ({ key: h, label: h, color: HORIZON_COLOURS[h] }))} decimals={2} ariaLabel="Grouped bar chart of each currency's change against the rupee over 1, 3, 6 and 12 months" />
          </ChartFrame>

          <ChartFrame
            title={`Volatility, ${rangeText(range)}`}
            howToRead={`Annualised standard deviation of ${resolution} log changes: how much the rate typically swings, not which way. A pair pegged to the dollar (SAR, AED) moves almost exactly with USD/PKR.`}
            source={`${SOURCE_MARKET} PEIC calculation.`}
            table={{
              caption: `Annualised volatility over ${rangeText(range)}`,
              head: ["Pair", "Volatility"],
              rows: perfSelected.map((p) => [pairLabel(p.id), p.volatility === null ? null : `${p.volatility.toFixed(1)}%`]),
            }}
          >
            {perfSelected.some((p) => p.volatility !== null) ? (
              <SignedBars data={perfSelected.filter((p) => p.volatility !== null).map((p) => ({ period: code(p.id), value: Number(p.volatility!.toFixed(2)) }))} metric="Annualised volatility" positive="teal" decimals={1} ariaLabel={`Bar chart of annualised volatility over ${rangeText(range)}`} />
            ) : (
              <p className="py-8 text-center text-[14px] text-pe-text-3">Too few observations in this period to measure volatility.</p>
            )}
          </ChartFrame>
        </div>
      )}
    </ShellSection>
  );
}

function Insight({ title, value, children }: { title: string; value: string; children: React.ReactNode }) {
  return (
    <li className="flex min-w-0 flex-col gap-1 rounded-[var(--pe-radius)] border border-pe-border bg-pe-surface-2 px-3 py-2.5">
      <span className="text-[12px] font-semibold uppercase tracking-[0.05em] text-pe-text-3">{title}</span>
      <span className="text-[18px] font-semibold tabular-nums text-pe-text">{value}</span>
      <span className="text-[13px] leading-snug text-pe-text-2">{children}</span>
    </li>
  );
}

// ── C. converter ───────────────────────────────────────────────────────────

function Converter({ byId }: { byId: Map<PairId, PairHistory> }) {
  const book: QuoteBook = useMemo(() => {
    const b: QuoteBook = {};
    for (const p of PAIRS) {
      const l = latestPoint(byId.get(p.id));
      if (l) b[p.id] = { value: l.value, date: l.date, method: p.method };
    }
    return b;
  }, [byId]);
  const [from, setFrom] = useState<CurrencyCode>("USD");
  const [to, setTo] = useState<CurrencyCode>("PKR");
  const [amount, setAmount] = useState(100);
  const c = convert(book, from, to, amount);
  const unit = convert(book, from, to, 1);
  const back = convert(book, to, from, 1);
  const kindLabel = !c ? null : c.kind === "direct" ? (c.derived ? "Calculated cross rate" : "Direct quote") : c.kind === "inverse" ? (c.derived ? "Inverse of a calculated rate" : "Inverse of a direct quote") : c.kind === "cross" ? "Calculated cross rate (via PKR)" : "Same currency";

  const options = CONVERTER_CURRENCIES.map((code) => ({ value: code, label: `${code} · ${CURRENCIES[code].name}` }));

  return (
    <ShellSection id="converter" title="Currency converter" description="Converts at the latest indicative closing rates on this page. Every result says how its rate was obtained and how old it is.">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0">
          <label htmlFor="fx-amount" className="mb-1 block text-[12px] font-medium uppercase tracking-[0.05em] text-pe-text-3">
            Amount
          </label>
          <NumericInput
            id="fx-amount"
            value={amount}
            onValueChange={setAmount}
            min={0}
            max={1_000_000_000_000}
            maxDecimals={6}
            showZero
            className="w-40 rounded-[var(--pe-radius)] border border-pe-border-strong bg-pe-surface px-2.5 py-1.5 text-[14px] tabular-nums text-pe-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--pe-focus)]"
          />
        </div>
        <Select id="fx-from" label="From" value={from} onChange={setFrom} options={options} />
        <button
          type="button"
          className={`${buttonClass} mb-px`}
          onClick={() => {
            setFrom(to);
            setTo(from);
          }}
          aria-label={`Swap: convert ${to} to ${from} instead`}
        >
          <PeicIcon name="forex" className="h-4 w-4" />
          Swap
        </button>
        <Select id="fx-to" label="To" value={to} onChange={setTo} options={options} />
      </div>

      <div className="mt-4 rounded-[var(--pe-radius)] border border-pe-border bg-pe-surface-2 px-4 py-3" aria-live="polite">
        {c ? (
          <>
            <p className="text-[24px] font-semibold tabular-nums leading-tight text-pe-text">
              {formatRate(amount, amountDecimals(amount))} {from} = {formatRate(c.result, amountDecimals(c.result))} {to}
            </p>
            {unit && back && from !== to && (
              <p className="mt-1 text-[14px] tabular-nums text-pe-text-2">
                1 {from} = {formatRate(unit.rate, amountDecimals(unit.rate))} {to} · 1 {to} = {formatRate(back.rate, amountDecimals(back.rate))} {from}
              </p>
            )}
            <div className="mt-2 flex flex-wrap items-center gap-2 text-[13px] text-pe-text-2">
              {kindLabel && <Chip tone={c.derived ? "derived" : "neutral"}>{kindLabel}</Chip>}
              <span>{c.explanation}</span>
              {c.asOf && <span>Rate date: {formatDate(c.asOf)}{c.via.length > 1 ? " (the older of the two quotes used)" : ""}.</span>}
            </div>
          </>
        ) : (
          <p className="text-[14px] text-pe-text-2">No rate is available for {from} to {to} right now.</p>
        )}
      </div>
      <p className="mt-2 max-w-3xl text-[13px] leading-relaxed text-pe-text-3">
        Indicative only: mid-market closing rates from Yahoo Finance, not a price you can buy or sell at. Banks and exchange companies quote their own buying and
        selling rates, and the open-market rate can differ from the interbank rate.
      </p>
    </ShellSection>
  );
}

// ── D. official vs market ──────────────────────────────────────────────────

function OfficialSection({ data, byId }: { data: ForexDataset; byId: Map<PairId, PairHistory> }) {
  const official = data.official;
  const market = byId.get("USDPKR")?.monthly ?? [];
  const lastOfficial = official?.points[official.points.length - 1] ?? null;
  const series: DateLineSeries[] = [
    ...(official ? [{ key: "sbp", label: "SBP monthly average (official)", color: "blue" as Colour, kind: "observed" as const, monthly: true, points: official.points }] : []),
    ...(market.length > 1 ? [{ key: "mkt", label: "Market month-end close (indicative)", color: "orange" as Colour, dash: "5 3", kind: "observed" as const, monthly: true, points: market }] : []),
  ];
  const from = series.length ? series.map((s) => s.points[0].date).sort()[0] : null;
  const to = series.length ? series.map((s) => s.points[s.points.length - 1].date).sort().reverse()[0] : new Date().toISOString().slice(0, 10);

  return (
    <ShellSection id="official" title="Official rate and market rate" description="The State Bank of Pakistan's official monthly average USD/PKR, next to the market's month-end close. Two different series, never blended.">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Chip tone="official">Official · SBP</Chip>
        <Chip>Indicative · market</Chip>
        {lastOfficial && <span className="text-[13px] text-pe-text-2">Latest official monthly average: Rs {formatRate(lastOfficial.value, 2)} for {formatDate(lastOfficial.date).replace(/^\d+ /, "")}.</span>}
      </div>
      {!official && (
        <Callout tone="limit" title="The official series is not available here">
          The State Bank&rsquo;s monthly-average series could not be read for this build of the page. The market series below is unaffected.
        </Callout>
      )}
      {series.length > 0 ? (
        <ChartFrame
          title="USD/PKR: official monthly average and market month-end"
          howToRead="An average smooths the month and is published after it ends; a month-end close is one day's rate. In calm months the two lines sit together; in a month with a sharp move they separate."
          legend={<Key items={series.map((s) => ({ label: s.label, color: viz(s.color) }))} />}
          source={`${official ? `State Bank of Pakistan (${official.source}), monthly average interbank rate. ` : ""}${market.length ? SOURCE_MARKET : ""}`}
          table={
            official
              ? { caption: "SBP monthly average USD/PKR", head: ["Month", "Rupees per US dollar"], rows: [...official.points].reverse().map((p) => [formatDate(p.date).replace(/^\d+ /, ""), formatRate(p.value, 2)]) }
              : undefined
          }
        >
          <DateLines series={series} from={from} to={to} unit="" decimals={2} zeroLine={false} yDomain={["auto", "auto"]} ariaLabel="Line chart of the SBP official monthly average USD/PKR and the market month-end close" />
        </ChartFrame>
      ) : (
        <p className="py-8 text-center text-[14px] text-pe-text-3">Neither series is available right now.</p>
      )}
    </ShellSection>
  );
}

// ── E. labels and coverage ─────────────────────────────────────────────────

function LabelsSection({ data }: { data: ForexDataset }) {
  const unavailable = data.pairs.filter((p) => p.unavailableReason);
  const checked = data.pairs.filter((p) => p.quality);
  return (
    <ShellSection id="labels" title="What the labels mean" description="Every value on this page carries one of these labels.">
      <dl className="grid max-w-3xl gap-x-6 gap-y-2 text-[14px] leading-relaxed sm:grid-cols-[11rem_minmax(0,1fr)]">
        <dt className="font-medium text-pe-text">Direct quote</dt>
        <dd className="text-pe-text-2">A rate the market-data provider publishes for exactly that pair (for example USDPKR=X).</dd>
        <dt className="font-medium text-pe-text">Calculated cross</dt>
        <dd className="text-pe-text-2">
          A rate PEIC calculates from two direct quotes because no usable direct quote exists: CNY/PKR = USD/PKR ÷ USD/CNY and CHF/PKR = USD/PKR ÷ USD/CHF, on
          dates both quotes exist. The converter also calculates a cross through the rupee when a pair has no quote of its own.
        </dd>
        <dt className="font-medium text-pe-text">Derived</dt>
        <dd className="text-pe-text-2">Changes, indexes, volatility, highs and lows: PEIC calculations from the rates shown, each labelled with its period.</dd>
        <dt className="font-medium text-pe-text">Historical</dt>
        <dd className="text-pe-text-2">Closing rates: daily for the last year, monthly (each month&rsquo;s last close) for longer periods.</dd>
        <dt className="font-medium text-pe-text">Official</dt>
        <dd className="text-pe-text-2">The State Bank of Pakistan&rsquo;s published monthly-average interbank USD/PKR. It is the only official series on this page.</dd>
      </dl>
      <p className="mt-3 max-w-3xl text-[14px] leading-relaxed text-pe-text-2">
        Not available: a direct CNY/PKR quote (the provider has none), a direct CHF/PKR history (the provider returns a single point), daily history older than about
        a year, open-market (exchange company) rates and official rates for currencies other than the US dollar.
        {unavailable.length > 0 && ` Unavailable in this build: ${unavailable.map((p) => pairLabel(p.id)).join(", ")}.`}
      </p>
      {checked.length > 0 && (
        <div className="mt-4 max-w-3xl">
          <h3 className="text-[15px] font-semibold text-pe-text">Consistency check</h3>
          <p className="mt-1 text-[14px] leading-relaxed text-pe-text-2">
            The provider&rsquo;s USD/PKR and EUR/PKR histories mix two quote streams about 3% apart. Each of their closes is shown only if it agrees with an
            independent rate for the same day; the others are left out, never corrected or filled in. CNY/PKR and CHF/PKR are calculated from the checked USD/PKR.
          </p>
          <ul className="mt-2 space-y-1 text-[14px] leading-relaxed text-pe-text-2" data-testid="fx-quality">
            {checked.map((p) => (
              <li key={p.id}>
                <span className="font-medium text-pe-text">{pairLabel(p.id)}</span>: checked against {p.quality!.method}. Daily: {p.quality!.daily.kept} kept,{" "}
                {p.quality!.daily.rejected} left out as inconsistent, {p.quality!.daily.unverified} without a same-day reference. Monthly: {p.quality!.monthly.kept} kept,{" "}
                {p.quality!.monthly.rejected} inconsistent, {p.quality!.monthly.unverified} without a reference.
              </li>
            ))}
          </ul>
        </div>
      )}
    </ShellSection>
  );
}
