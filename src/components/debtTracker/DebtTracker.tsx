"use client";

// Pakistan Public Debt Tracker: the client side of /debt-tracker. Receives one serialisable object from the server (src/lib/debt/overview.ts), all of it
// official observations or the labelled model estimate; nothing here computes a debt figure except the counter's documented time advance.

import { useMemo, useState } from "react";
import { ChartFrame } from "@/components/analytics/ChartFrame";
import { DateLines, type DateLineSeries } from "@/components/analytics/DateCharts";
import { ControlBar, Key, Segmented } from "@/components/analytics/controls";
import { viz } from "@/components/analytics/TimeCharts";
import type { Range } from "@/lib/debt/calculations";
import { billions, dayLabel, fiscalYear, fullDigits, monthLabel, pct, signedPct, trillions, UNAVAILABLE } from "@/lib/debt/format";
import type { TrackerPageData } from "@/lib/debt/overview";
import { SOURCE_INVENTORY } from "@/lib/debt/sourceInventory";
import { BasisChip, Donut, Icon, MetricCard, ShareBars } from "./DebtVisuals";
import { LiveCounter, type Currency, type Mode } from "./LiveCounter";

const RANGE_LABEL: Record<Range, string> = { "1y": "1Y", "3y": "3Y", "5y": "5Y", "10y": "10Y", all: "All" };
const STATUS_LABEL: Record<string, string> = { "official-provisional": "provisional", "official-revised": "revised", official: "official" };

function Panel({ id, title, aside, children, className = "" }: { id?: string; title: string; aside?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section id={id} aria-labelledby={id ? `${id}-h` : undefined} className={`min-w-0 scroll-mt-20 rounded-[var(--pe-radius)] border border-pe-border bg-pe-surface p-4 ${className}`}>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id={id ? `${id}-h` : undefined} className="text-[16px] font-semibold text-pe-text [text-wrap:balance]">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

function Disclosure({ title, children, defaultOpen = false }: { title: string; children: React.ReactNode; defaultOpen?: boolean }) {
  return (
    <details open={defaultOpen} className="group border-t border-pe-border first:border-t-0">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 py-2.5 text-[14px] font-medium text-pe-text hover:text-pe-accent focus-visible:outline-2 focus-visible:outline-[var(--pe-focus)]">
        {title}
        <span aria-hidden="true" className="text-pe-text-3 transition-transform group-open:rotate-90">›</span>
      </summary>
      <div className="pb-3 text-[13px] leading-relaxed text-pe-text-2">{children}</div>
    </details>
  );
}

export function DebtTracker({ data }: { data: TrackerPageData }) {
  const [currency, setCurrency] = useState<Currency>("PKR");
  const [mode, setMode] = useState<Mode>("live");
  const [range, setRange] = useState<Range>("10y");
  const [view, setView] = useState<"total" | "parts">("total");
  const [year, setYear] = useState<"0" | "1" | "2">("2");

  const b = data.baseline;
  const e = data.estimate;
  const fx = b.pkrPerUsd ?? NaN;
  const ind = data.indicators;
  const q = data.history.quarterly;
  const lastQ = q[q.length - 1];
  const domShare = (b.domesticBn / b.grossPublicBn) * 100;
  const extShare = (b.externalInclImfBn / b.grossPublicBn) * 100;
  const money = (bn: number) => (currency === "PKR" ? `PKR ${billions(bn, 1)} bn` : `USD ${billions(bn / fx, 1)} bn`);
  const snapshot = { at: e.at, baselineInstant: e.baselineInstant, totalBn: e.totalBn, totalUsdBn: e.totalUsdBn, ratePkrBnPerDay: e.ratePkrBnPerDay, rateUsdBnPerDay: e.rateUsdBnPerDay, status: e.status, horizonDays: data.model.horizonDays };
  const todayIso = new Date(e.at).toISOString().slice(0, 10);

  const supported = data.history.supportedRanges;
  const from = useMemo(() => {
    if (range === "all") return q[0].date;
    const y = { "1y": 1, "3y": 3, "5y": 5, "10y": 10 }[range];
    return `${Number(lastQ.date.slice(0, 4)) - y}${lastQ.date.slice(4)}`;
  }, [range, q, lastQ.date]);

  const tn = (v: number) => Math.round(v / 10) / 100;
  const note = (s: string) => (s === "official-provisional" ? { note: "provisional" } : s === "official-revised" ? { note: "revised" } : {});
  const trendSeries: DateLineSeries[] =
    view === "total"
      ? [
          { key: "gross", label: "Gross public debt (official, SBP)", color: "teal", kind: "observed", points: q.map((x) => ({ date: x.date, value: tn(x.grossPublic), ...note(x.status) })) },
          ...(e.status === "within-horizon" && todayIso > b.date
            ? [{ key: "model", label: "Model estimate, nowcast (not official)", color: "amber" as const, kind: "observed" as const, dash: "5 4", dots: true, points: [{ date: b.date, value: tn(b.grossPublicBn) }, { date: todayIso, value: tn(e.totalBn), note: "model estimate" }] }]
            : []),
        ]
      : [
          { key: "dom", label: "Domestic", color: "teal", kind: "observed", points: q.map((x) => ({ date: x.date, value: tn(x.domestic), ...note(x.status) })) },
          { key: "ext", label: "External incl. IMF", color: "purple", kind: "observed", points: q.map((x) => ({ date: x.date, value: tn(x.externalInclImf), ...note(x.status) })) },
        ];

  const yi = Number(year) as 0 | 1 | 2;
  const dom = data.composition.domestic[yi];
  const ext = data.composition.external[yi];
  const fyOptions = data.composition.domestic.map((c, i) => ({ value: String(i) as "0" | "1" | "2", label: fiscalYear(c.date) }));
  const fiscal = data.fiscal;
  const errors = data.validation.filter((v) => v.severity === "error");
  const inputs = data.model.inputs;

  return (
    <div className="flex flex-col gap-3">
      <LiveCounter
        snapshot={snapshot}
        baseline={{ date: b.date, status: b.status, grossPublicBn: b.grossPublicBn, pkrPerUsd: fx }}
        modelVersion={data.model.version}
        freshness={data.freshness.input}
        currency={currency}
        mode={mode}
        onCurrency={setCurrency}
        onMode={setMode}
      />

      <ul className="grid grid-cols-1 gap-2 min-[520px]:grid-cols-2 lg:grid-cols-5" aria-label="Headline figures">
        <MetricCard icon={Icon.stack} accent="var(--pe-viz-blue)" basis="official" label="Latest official public debt" value={money(b.grossPublicBn)} sub={<>End {monthLabel(b.date)} ({STATUS_LABEL[b.status]}) · SBP</>} />
        <MetricCard
          icon={Icon.pulse}
          accent="var(--pe-viz-amber)"
          basis="model"
          label="Estimated current debt (nowcast)"
          value={e.status === "baseline-only" ? UNAVAILABLE : money(e.totalBn)}
          sub={<>Model at {dayLabel(todayIso)} · range {currency === "PKR" ? `PKR ${trillions(e.band.lowBn, 1)}–${trillions(e.band.highBn, 1)} tn` : `USD ${billions(e.band.lowBn / fx, 0)}–${billions(e.band.highBn / fx, 0)} bn`}</>}
        />
        <MetricCard icon={Icon.home} accent="var(--pe-viz-teal)" basis="official" label="Domestic public debt" value={money(b.domesticBn)} sub={<>{pct(domShare)} of total · end {monthLabel(b.date)} · SBP</>} />
        <MetricCard icon={Icon.globe} accent="var(--pe-viz-purple)" basis="official" label="External public debt (incl. IMF)" value={money(b.externalInclImfBn)} sub={<>{pct(extShare)} of total · IMF {money(b.imfBn)} · SBP</>} />
        <MetricCard
          icon={Icon.people}
          accent="var(--pe-viz-slate)"
          basis="calculated"
          label="Public debt per person"
          value={ind.perCapita.value === null ? UNAVAILABLE : currency === "PKR" ? `PKR ${fullDigits(ind.perCapita.value)}` : `USD ${fullDigits(ind.perCapita.value / fx)}`}
          sub={<>Official debt ÷ population {(data.population.value / 1e6).toFixed(2)} mn (PBS Census 2023). Not an amount anyone owes personally.</>}
        />
      </ul>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[1.5fr_1fr_1fr]">
        <Panel id="trend" title="Public debt over time">
          <ChartFrame
            title={view === "total" ? "Gross public debt, end of quarter (PKR trillion)" : "Domestic and external public debt (PKR trillion)"}
            howToRead="Each point is an official end-of-quarter stock published by SBP. SBP did not publish the three quarters after June 2009. The dashed amber segment is the model estimate (a nowcast), not data: it runs from the latest official quarter to today and never beyond."
            legend={
              <ControlBar>
                <Segmented label="Range" name="debt-range" value={range} onChange={setRange} options={(["1y", "3y", "5y", "10y", "all"] as Range[]).map((r) => ({ value: r, label: RANGE_LABEL[r], disabled: !supported.includes(r) }))} />
                <Segmented label="Show" name="debt-view" value={view} onChange={setView} options={[{ value: "total", label: "Total" }, { value: "parts", label: "Domestic / external" }]} />
                <Key items={trendSeries.map((s) => ({ label: s.label, color: viz(s.color) }))} />
              </ControlBar>
            }
            source={`Source: State Bank of Pakistan, Pakistan's Debt and Liabilities Summary (retrieved ${dayLabel(data.freshness.retrievedOn)}).`}
          >
            <DateLines series={trendSeries} from={from} to={view === "total" && e.status === "within-horizon" && todayIso > b.date ? todayIso : lastQ.date} unit=" tn" decimals={2} axisDecimals={0} ariaLabel="Pakistan gross public debt by quarter, trillion rupees" maxGapDays={100} zeroLine={false} height={300} />
          </ChartFrame>
        </Panel>

        <Panel title="Domestic vs external" aside={<span className="text-[12px] text-pe-text-3">End {monthLabel(b.date)} · SBP</span>}>
          <Donut
            label={`Domestic ${pct(domShare)}, external including IMF ${pct(extShare)} of gross public debt`}
            parts={[
              { key: "d", label: "Domestic", value: b.domesticBn, color: viz("teal") },
              { key: "e", label: "External incl. IMF", value: b.externalInclImfBn, color: viz("purple") },
            ]}
            centre={
              <>
                <span className="text-[11px] uppercase tracking-[0.1em] text-pe-text-3">{currency}</span>
                <span className="text-[22px] font-semibold leading-tight text-pe-text tabular-nums">{currency === "PKR" ? `${trillions(b.grossPublicBn)}T` : `${billions(b.grossPublicBn / fx, 0)}B`}</span>
                <span className="text-[11px] text-pe-text-3">official total</span>
              </>
            }
          />
          <ul className="mt-3 flex flex-col gap-2 text-[13px]">
            {[
              ["Domestic public debt", b.domesticBn, domShare, "teal"],
              ["External public debt (incl. IMF)", b.externalInclImfBn, extShare, "purple"],
            ].map(([l, v, s, c]) => (
              <li key={l as string} className="flex items-start gap-2">
                <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: viz(c as "teal" | "purple") }} aria-hidden="true" />
                <span className="min-w-0 flex-1 text-pe-text-2">
                  {l as string}
                  <span className="block font-medium text-pe-text tabular-nums">{money(v as number)} <span className="font-normal text-pe-text-3">({pct(s as number)})</span></span>
                </span>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel title="Key fiscal indicators">
          <ul className="flex flex-col divide-y divide-pe-border text-[13px]">
            {[
              { l: "Debt-to-GDP", v: pct(ind.debtToGdp.value), d: `${fiscalYear(ind.debtToGdp.period)} · SBP (MoF: ${pct(data.history.debtToGdp.at(-1)?.mofPct ?? null)})`, basis: "official" as const },
              { l: "Federal interest expense", v: `PKR ${billions(ind.interest.value, 0)} bn`, d: `${fiscalYear(ind.interest.period)} · MoF (${fiscalYear(fiscal.interestExpense[1].date)}: ${billions(fiscal.interestExpense[1].value, 0)} bn)`, basis: "official" as const },
              { l: "Interest ÷ net federal revenue", v: pct(ind.interestToRevenue.value), d: `${fiscalYear(ind.interestToRevenue.period)} · from MoF figures`, basis: "calculated" as const },
              { l: "External debt servicing", v: `USD ${billions((ind.externalServicing.value ?? NaN) / 1000, 2)} bn`, d: `${fiscalYear(ind.externalServicing.period)} · principal ${billions(ind.externalServicing.principal / 1000, 2)} + interest ${billions(ind.externalServicing.interest / 1000, 2)} · MoF`, basis: "official" as const },
              { l: "Annual debt growth", v: signedPct(ind.yoy.value), d: `${monthLabel(ind.yoy.period)} vs a year earlier · SBP`, basis: "calculated" as const },
            ].map((r) => (
              <li key={r.l} className="flex flex-col gap-0.5 py-2 first:pt-0 last:pb-0">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-pe-text-2">{r.l}</span>
                  <span className="text-[15px] font-semibold text-pe-text tabular-nums">{r.v}</span>
                </div>
                <div className="flex items-center justify-between gap-2 text-[11.5px] text-pe-text-3">
                  <span>{r.d}</span>
                  <BasisChip basis={r.basis} />
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[1fr_1fr_0.9fr]">
        <Panel title="Domestic debt by instrument" aside={<Segmented label="Fiscal year" name="comp-fy-dom" value={year} onChange={setYear} options={fyOptions} />}>
          <ShareBars items={dom.items} color={viz("teal")} format={(v) => `PKR ${billions(v, 0)} bn`} caption={`Domestic public debt by instrument, end-June ${dom.date.slice(0, 4)}`} />
          <p className="mt-2 text-[11.5px] text-pe-text-3">End-June {dom.date.slice(0, 4)}, total PKR {billions(dom.total, 0)} bn. Source: MoF Annual Debt Review FY-26 (data: SBP).</p>
        </Panel>
        <Panel title="External debt by creditor" aside={<Segmented label="Fiscal year" name="comp-fy-ext" value={year} onChange={setYear} options={fyOptions} />}>
          <ShareBars items={ext.items} color={viz("purple")} format={(v) => `USD ${billions(v / 1000, 1)} bn`} caption={`External public debt by creditor, end-June ${ext.date.slice(0, 4)}`} />
          <p className="mt-2 text-[11.5px] text-pe-text-3">End-June {ext.date.slice(0, 4)}, total USD {billions(ext.total / 1000, 1)} bn, IMF included. Source: MoF Annual Debt Review FY-26 (EAD, SBP).</p>
        </Panel>
        <Panel id="methodology" title="Methodology & sources">
          <Disclosure title="What is public debt?">
            <p>
              The counter tracks <strong className="font-medium text-pe-text">gross public debt</strong> as SBP defines it: federal and provincial government domestic
              debt, plus government external debt, plus debt owed to the IMF. The Ministry of Finance calls the same concept &ldquo;total public debt&rdquo;.
            </p>
            <p className="mt-2">Included: {data.coverage.includes.join("; ")}.</p>
            <p className="mt-2">Excluded: {data.coverage.excludes.join("; ")}.</p>
          </Disclosure>
          <Disclosure title="How the current estimate is calculated">
            <p className="mb-2">
              Three different things appear on this page. The <strong className="font-medium text-pe-text">official observation</strong> is the figure SBP published for a
              quarter-end. The <strong className="font-medium text-pe-text">current estimate</strong> is a nowcast: that observation plus a modelled change up to today, an
              extrapolation between reporting dates, never a newly published figure. A <strong className="font-medium text-pe-text">forecast</strong> would be a figure for
              a future date; this tracker makes none.
            </p>
            <ol className="list-decimal space-y-1.5 pl-4">
              <li>
                Start from SBP&rsquo;s latest official stock: PKR {billions(inputs.baseline.grossPublic, 1)} bn at {dayLabel(inputs.baseline.date)} ({STATUS_LABEL[inputs.baseline.status]}).
              </li>
              {inputs.prior ? (
                <li>
                  Measure the change over the latest official year ({dayLabel(inputs.prior.date)} to {dayLabel(inputs.baseline.date)}): domestic debt grew PKR{" "}
                  {billions(e.domesticRatePkrBnPerDay, 2)} bn a day; external debt including the IMF grew USD {billions(e.externalRateUsdBnPerDay * 1000, 1)} mn a day,
                  measured in dollars so past exchange-rate moves are not projected.
                </li>
              ) : (
                <li>No observation a year earlier: the counter shows the official figure only.</li>
              )}
              <li>
                Add that change for each day since the baseline, valuing external debt at SBP&rsquo;s {dayLabel(inputs.baseline.date)} rate of {inputs.baseline.pkrPerUsd} PKR
                per USD. No exchange-rate forecast is made. Combined: about PKR {billions(e.ratePkrBnPerDay, 1)} bn a day.
              </li>
              <li>
                The estimate stops after {data.model.horizonDays} days (on {dayLabel(data.freshness.horizonEnd)}) until a newer official quarter is loaded.
              </li>
              <li>
                Interest is not added separately: it is part of the fiscal deficit, whose financing is already in the observed change. Adding it again would
                double-count.
              </li>
            </ol>
            <p className="mt-2">
              Range shown on the estimate card: the slowest and fastest quarterly change of the last four quarters (PKR {inputs.recentQuarterlyDailyChanges.map((c) => billions(c, 1)).join(", ")} bn a day),
              applied over the same days. The latest quarter fell, so the true figure can be below the official baseline.
            </p>
            <p className="mt-2 break-all text-[11.5px] text-pe-text-3">
              Model {data.model.version} · inputs SHA-256 {data.model.inputsDigest}
            </p>
          </Disclosure>
          <Disclosure title="What the model cannot predict">
            <p>
              New or unscheduled borrowing, unscheduled repayments, exchange-rate revaluation of external debt, new IMF arrangements, debt restructuring,
              guarantees being called, changes in the government&rsquo;s cash balances, and statistical reclassification. Any of these can move the real figure far
              from the estimate, in either direction. Only the official quarterly figures are measurements.
            </p>
          </Disclosure>
          <Disclosure title="Limitations and data checks">
            <ul className="list-disc space-y-1 pl-4">
              <li>The latest quarter is provisional and SBP revises recent quarters.</li>
              <li>Composition by instrument and creditor is annual (end-June 2026 latest); the headline is quarterly (end-September 2026).</li>
              <li>SBP and the Ministry of Finance differ slightly for the same date (revision vintages; GDP estimates); both are shown as published.</li>
              <li>Debt per person uses the 2023 census population, which excludes AJK and Gilgit-Baltistan and is not projected forward.</li>
              <li>
                Automated checks: {errors.length === 0 ? "all accounting identities hold" : `${errors.length} error(s)`};{" "}
                {data.validation.filter((v) => v.severity !== "error").length} note(s) recorded (for example, unusual quarterly moves are flagged, never altered).
              </li>
            </ul>
          </Disclosure>
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <Panel title="Debt as a share of GDP">
          <ChartFrame
            title="Public debt to GDP, end of each fiscal year (%)"
            howToRead="End-June stock divided by that fiscal year's nominal GDP. SBP (teal) and the Ministry of Finance (orange) use different GDP estimates and are shown separately, not joined."
            legend={<Key items={[{ label: "Gross public debt (SBP)", color: viz("teal") }, { label: "FRDLA measure (SBP)", color: viz("blue") }, { label: "Public debt (MoF)", color: viz("orange") }]} />}
            source="Sources: State Bank of Pakistan; Ministry of Finance, Annual Debt Review FY-26."
          >
            <DateLines
              series={[
                { key: "g", label: "Gross public debt (SBP)", color: "teal", kind: "observed", dots: true, points: data.history.debtToGdp.map((r) => ({ date: r.date, value: Math.round(r.sbpGrossPct * 10) / 10 })) },
                { key: "f", label: "FRDLA measure (SBP)", color: "blue", kind: "observed", dash: "6 3", dots: true, points: data.history.debtToGdp.map((r) => ({ date: r.date, value: Math.round(r.sbpFrdlaPct * 10) / 10 })) },
                { key: "m", label: "Public debt (MoF)", color: "orange", kind: "observed", dots: true, points: data.history.debtToGdp.filter((r) => r.mofPct !== null).map((r) => ({ date: r.date, value: r.mofPct as number })) },
              ]}
              from={data.history.debtToGdp[0].date}
              to={data.history.debtToGdp.at(-1)!.date}
              decimals={1}
              maxGapDays={400}
              zeroLine={false}
              height={260}
              ariaLabel="Pakistan public debt as a percentage of GDP by fiscal year"
            />
          </ChartFrame>
        </Panel>
        <Panel title="How fast debt is growing">
          <ChartFrame
            title="Gross public debt, change on a year earlier (%)"
            howToRead="Each quarter compared with the same quarter a year before (PEIC-calculated from SBP's stocks). Large jumps often reflect rupee depreciation raising the rupee value of external debt."
            source="Calculated from State Bank of Pakistan data."
          >
            <DateLines
              series={[{ key: "y", label: "Year-on-year growth", color: "teal", kind: "observed", points: q.filter((x) => x.yoyPct !== null).map((x) => ({ date: x.date, value: Math.round((x.yoyPct as number) * 10) / 10 })) }]}
              from={q.find((x) => x.yoyPct !== null)!.date}
              to={lastQ.date}
              decimals={1}
              maxGapDays={100}
              height={260}
              ariaLabel="Year-on-year growth of Pakistan's gross public debt by quarter"
            />
          </ChartFrame>
        </Panel>
      </div>

      <Panel title="Interest and debt servicing" aside={<span className="text-[12px] text-pe-text-3">Ministry of Finance, Annual Debt Review FY-26</span>}>
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Interest and servicing table (scrolls)">
          <table className="w-full min-w-[620px] border-collapse text-[13px] tabular-nums">
            <caption className="sr-only">Federal interest expense, fiscal balance and external debt servicing by fiscal year</caption>
            <thead className="bg-pe-surface-2 text-pe-text-2">
              <tr>
                <th scope="col" className="px-2.5 py-1.5 text-left font-medium">Fiscal year</th>
                {fiscal.interestExpense.map((x) => (
                  <th key={x.date} scope="col" className="px-2.5 py-1.5 text-right font-medium">{fiscalYear(x.date)}</th>
                ))}
              </tr>
            </thead>
            <tbody className="text-pe-text">
              {[
                ["Federal interest expense (PKR bn)", fiscal.interestExpense.map((x) => billions(x.value, 0))],
                ["Federal primary balance, surplus (PKR bn)", fiscal.primaryBalance.map((x) => billions(x.value, 0))],
                ["Federal fiscal deficit (PKR bn)", fiscal.fiscalDeficit.map((x) => billions(x.value, 0))],
                ["External servicing: principal (USD mn)", fiscal.externalServicingUsdMn.principal.map((x) => billions(x.value, 0))],
                ["External servicing: interest (USD mn)", fiscal.externalServicingUsdMn.interest.map((x) => billions(x.value, 0))],
                ["External servicing: total (USD mn)", fiscal.externalServicingUsdMn.total.map((x) => billions(x.value, 0))],
              ].map(([l, vals]) => (
                <tr key={l as string} className="border-t border-pe-border">
                  <th scope="row" className="px-2.5 py-1.5 text-left font-normal text-pe-text-2">{l as string}</th>
                  {(vals as string[]).map((v, i) => (
                    <td key={i} className="px-2.5 py-1.5 text-right">{v}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[12px] leading-relaxed text-pe-text-3">
          Interest is a cost paid out of the budget; it is not added to the debt stock here. Principal repayments reduce debt and are usually refinanced. Domestic
          principal repayments are not shown as &ldquo;servicing&rdquo;: they are mostly Treasury-bill rollovers (PKR 28,270 bn of gross domestic repayments in FY26).
        </p>
      </Panel>

      <Panel id="timeline" title="Debt timeline" aside={<span className="text-[12px] text-pe-text-3">Events printed in the Ministry of Finance&rsquo;s review</span>}>
        <ol className="relative ml-2 border-s border-pe-border">
          {data.events.map((ev) => (
            <li key={ev.id} className="mb-3 ms-4 last:mb-0">
              <span className="absolute -start-[5px] mt-1.5 h-2.5 w-2.5 rounded-full border-2 border-pe-surface" style={{ background: ev.kind === "scheduled" ? "var(--pe-text-3)" : viz(ev.kind === "bond" ? "purple" : ev.kind === "imf" ? "orange" : "teal") }} aria-hidden="true" />
              <p className="text-[12px] text-pe-text-3">{/^\d{4}-\d{2}-\d{2}$/.test(ev.period) ? dayLabel(ev.period) : ev.period}{ev.kind === "scheduled" ? " · scheduled" : ""}</p>
              <p className="text-[14px] font-medium text-pe-text">{ev.title}</p>
              <p className="max-w-3xl text-[13px] leading-relaxed text-pe-text-2">{ev.detail}</p>
            </li>
          ))}
        </ol>
      </Panel>

      <Panel id="not-public-debt" title="Related measures that are not public debt">
        <p className="mb-3 max-w-3xl text-[13px] leading-relaxed text-pe-text-2">
          These are shown for context. They are wider or different concepts, so they are never added to the counter.
        </p>
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { l: "FRDLA total debt of the government", v: b.frdlaBn, d: `Gross public debt less government bank deposits (${money(b.govDepositsBn)}). The legal measure. End ${monthLabel(b.date)}, SBP.` },
            { l: "Total external debt and liabilities", v: b.totalExternalDebtLiabilitiesBn, d: `Everything Pakistan owes abroad, private sector included. End ${monthLabel(b.date)}, SBP.` },
            { l: "Total debt and liabilities", v: b.totalDebtLiabilitiesBn, d: `The whole economy, public enterprises included. Already contains public debt. End ${monthLabel(b.date)}, SBP.` },
            { l: "Government guarantees", v: fiscal.guarantees.at(-1)!.value, d: `Contingent liabilities, mainly power-sector and commodity loans. End-June ${fiscal.guarantees.at(-1)!.date.slice(0, 4)}, MoF.` },
          ].map((r) => (
            <li key={r.l} className="rounded-[var(--pe-radius)] border border-pe-border bg-pe-surface-2 px-3 py-2.5">
              <p className="text-[13px] font-medium text-pe-text-2">{r.l}</p>
              <p className="text-[18px] font-semibold text-pe-text tabular-nums">{money(r.v)}</p>
              <p className="text-[12px] leading-snug text-pe-text-3">{r.d}</p>
            </li>
          ))}
        </ul>
      </Panel>

      <Panel id="sources" title="Official sources and data availability">
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Source inventory (scrolls)">
          <table className="w-full min-w-[960px] border-collapse text-[12.5px]">
            <caption className="sr-only">Source inventory for every figure on this page</caption>
            <thead className="bg-pe-surface-2 text-pe-text-2">
              <tr>
                {["Metric", "Source", "Frequency", "Unit", "Period", "Availability", "Confidence"].map((h) => (
                  <th key={h} scope="col" className="px-2.5 py-1.5 text-left font-medium">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="align-top text-pe-text-2">
              {SOURCE_INVENTORY.map((r) => (
                <tr key={r.metric} className="border-t border-pe-border">
                  <th scope="row" className="px-2.5 py-1.5 text-left font-medium text-pe-text">
                    {r.metric}
                    <span className="block text-[11.5px] font-normal text-pe-text-3">{r.definition}</span>
                  </th>
                  <td className="px-2.5 py-1.5">{r.source}</td>
                  <td className="px-2.5 py-1.5">{r.frequency}</td>
                  <td className="px-2.5 py-1.5">{r.unit}</td>
                  <td className="px-2.5 py-1.5">{r.period}</td>
                  <td className="px-2.5 py-1.5">{r.availability}</td>
                  <td className="px-2.5 py-1.5 capitalize">{r.confidence}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ul className="mt-3 flex flex-col gap-1 text-[12px] text-pe-text-3">
          {data.sources.map((s) => (
            <li key={s.id}>
              {s.institution}, {s.title}:{" "}
              <a href={s.url} className="break-all text-pe-accent hover:underline" rel="noopener noreferrer" target="_blank">{s.url}</a> · retrieved {dayLabel(s.retrievedOn)} · SHA-256 {s.sha256.slice(0, 12)}…
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}
