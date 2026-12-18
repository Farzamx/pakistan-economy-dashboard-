import Link from "next/link";
import SectionReveal from "@/components/marketing/SectionReveal";
import MarketingBudgetSankey from "@/components/marketing/sections/MarketingBudgetSankey";
import PeicIcon from "@/components/icons/PeicIcon";
import { filterGraphByExpansion, getStageGroups, prepareBudgetSankeyYears } from "@/lib/budget/budgetSankey";
import { formatBn, formatShare } from "@/lib/budget/sankeyFormat";
import { requiresLogin } from "@/lib/accessPolicy";

// G45-D: a real demonstration of the Budget Tracker's flow diagram on the landing page. The figures are the Budget Tracker's own verified dataset
// (src/data/budgetFlows.ts, the Finance Division's Budget in Brief) through the same builder, validator and reconciliation (src/lib/budget/budgetSankey.ts)
// the Budget Tracker uses; the newest year that PASSES reconciliation is shown, and if none passes the section says so instead of drawing anything.
// No new number is calculated here. Detail nodes are collapsed (the members' Budget Tracker can expand them).

export default function BudgetFlowSection() {
  const year = prepareBudgetSankeyYears().find((y) => y.diagnostics.ok) ?? null;
  const graph = year ? filterGraphByExpansion(year.graph, new Set()) : null;
  const groups = graph ? getStageGroups(graph) : [];
  const allocation = groups.find((g) => g.stage === 3)?.nodes ?? [];
  const sources = groups.find((g) => g.stage === 1)?.nodes ?? [];
  const total = groups.find((g) => g.stage === 2)?.nodes[0] ?? null;
  const members = requiresLogin("/budget");

  return (
    <section id="budget-flow" aria-labelledby="budget-flow-heading" className="mkt-content-scrim mx-auto w-full max-w-[1200px] px-5 py-16 min-[1024px]:px-10 min-[1024px]:py-20">
      <SectionReveal className="flex flex-col gap-6">
        <div className="flex max-w-[64ch] flex-col gap-3">
          <span className="text-[12px] uppercase tracking-[0.14em]" style={{ fontFamily: "var(--font-marketing-data)", color: "var(--muted)" }}>
            Budget Tracker
          </span>
          <h2 id="budget-flow-heading" className="text-[28px] font-bold leading-tight min-[1024px]:text-[36px]" style={{ fontFamily: "var(--font-marketing-heading)", color: "var(--paper)" }}>
            {year ? `Where the FY${year.fiscalYear} federal budget comes from, and where it goes` : "The federal budget, from revenue to spending"}
          </h2>
          <p className="text-[16px] leading-relaxed" style={{ fontFamily: "var(--font-marketing-body)", color: "var(--muted)" }}>
            Revenue and borrowing flow into the government&rsquo;s total resources, then out to the provinces, interest, defence, development and the rest.
            Every ribbon is a figure the Finance Division prints, and the diagram is checked against the published totals before it is drawn.
          </p>
        </div>

        {year && graph && total ? (
          <>
            <div className="flex flex-wrap items-center gap-2 text-[12px]" style={{ fontFamily: "var(--font-marketing-data)", color: "var(--muted)" }}>
              <span className="rounded-full border px-2.5 py-1" style={{ borderColor: "var(--ink-raised)" }}>Budget Estimates · plans, not actual spending</span>
              <span className="rounded-full border px-2.5 py-1" style={{ borderColor: "var(--ink-raised)" }}>Rs billion</span>
              <span className="rounded-full border px-2.5 py-1" style={{ borderColor: "var(--ink-raised)" }}>Reconciled to the printed totals</span>
            </div>

            <div className="hidden overflow-hidden rounded-xl border p-3 min-[768px]:block" style={{ borderColor: "var(--ink-raised)", background: "rgba(10, 14, 26, 0.72)" }}>
              <MarketingBudgetSankey graph={graph} fiscalYear={year.fiscalYear} totalResources={total.value} />
            </div>

            <div className="grid grid-cols-1 items-start gap-4 min-[768px]:grid-cols-2">
              <FlowList title="Where it comes from" rows={sources.map((n) => ({ label: n.label, value: n.value, pct: n.pctOfTotalResources }))} />
              <FlowList title="Where it goes" rows={[...allocation].sort((a, b) => b.value - a.value).map((n) => ({ label: n.label, value: n.value, pct: n.pctOfTotalResources }))} />
            </div>

            <p className="text-[13px] leading-relaxed" style={{ fontFamily: "var(--font-marketing-data)", color: "var(--muted)" }}>
              Source: Finance Division, {year.sourceDocument} ({year.sourceTables.join(", ")}). Total resources {formatBn(total.value)}. Shares are of total resources.
            </p>
            <Link
              href="/budget"
              rel={members ? "nofollow" : undefined}
              data-members-only={members ? "" : undefined}
              className="inline-flex w-fit items-center gap-2 text-[15px] font-semibold underline decoration-dotted underline-offset-4"
              style={{ fontFamily: "var(--font-marketing-body)", color: "var(--paper)" }}
            >
              Explore every flow and year in the Budget Tracker
              {members && (
                <span className="inline-flex items-center gap-1 text-[13px] font-normal" style={{ color: "var(--muted)" }}>
                  <PeicIcon name="lock" className="h-3 w-3" /> free account
                </span>
              )}
            </Link>
          </>
        ) : (
          <p className="text-[15px]" style={{ fontFamily: "var(--font-marketing-body)", color: "var(--muted)" }}>
            No year&rsquo;s figures pass the reconciliation check at the moment, so no diagram is drawn.
          </p>
        )}
      </SectionReveal>
    </section>
  );
}

function FlowList({ title, rows }: { title: string; rows: { label: string; value: number; pct: number }[] }) {
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <div className="rounded-xl border p-4" style={{ borderColor: "var(--ink-raised)", background: "rgba(10, 14, 26, 0.72)" }}>
      <h3 className="mb-3 text-[13px] uppercase tracking-[0.12em]" style={{ fontFamily: "var(--font-marketing-data)", color: "var(--muted)" }}>
        {title}
      </h3>
      <ul className="flex flex-col gap-2">
        {rows.map((r) => (
          <li key={r.label} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1">
            <span className="truncate text-[14px]" style={{ fontFamily: "var(--font-marketing-body)", color: "var(--paper)" }}>
              {r.label}
            </span>
            <span className="text-[13px] tabular-nums" style={{ fontFamily: "var(--font-marketing-data)", color: "var(--muted)" }}>
              {formatBn(r.value)} · {formatShare(r.pct)}
            </span>
            <span aria-hidden="true" className="col-span-2 h-1 overflow-hidden rounded-full" style={{ background: "var(--ink-raised)" }}>
              <span className="block h-full rounded-full" style={{ width: `${(r.value / max) * 100}%`, background: "var(--cyan)", opacity: 0.75 }} />
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
