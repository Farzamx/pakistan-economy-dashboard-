import Link from "next/link";
import SectionReveal from "@/components/marketing/SectionReveal";
import PeicIcon from "@/components/icons/PeicIcon";
import { MiniBars } from "@/components/marketing/sections/MiniCharts";
import { debtQuarters, debtRatios, fiscalYearLabel, quarterLabel } from "@/lib/governmentDebt/dataset";
import { requiresLogin } from "@/lib/accessPolicy";

// G45-D: what the Debt Tracker is built on, shown with OFFICIAL figures only. The numbers come from the same fingerprinted government-debt dataset as
// the public /pakistan-government-debt page (State Bank of Pakistan). The tracker's modelled "debt today" estimate is described in words and is NOT
// shown or recalculated here: it lives behind the sign-in (/debt-tracker and /api/debt/*), and the public pages never carry its figures (G41 tests
// forbid them). No protected API is called.

const tn = (bn: number) => `Rs ${(bn / 1000).toFixed(1)} trillion`;

export default function DebtShowcaseSection() {
  const q = debtQuarters();
  const ratios = debtRatios();
  const last = q[q.length - 1];
  const recent = q.slice(-16);
  const fy = ratios[ratios.length - 1];
  const yearAgo = q.find((x) => x.date === `${Number(last.date.slice(0, 4)) - 1}${last.date.slice(4)}`) ?? null;
  const trackerMembers = requiresLogin("/debt-tracker");
  const flag = last.flag === "P" ? "provisional" : last.flag === "R" ? "revised" : null;

  return (
    <section id="debt-demo" aria-labelledby="debt-demo-heading" className="mkt-content-scrim mx-auto w-full max-w-[1200px] px-5 py-16 min-[1024px]:px-10 min-[1024px]:py-20">
      <SectionReveal className="grid grid-cols-1 gap-10 min-[1024px]:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] min-[1024px]:items-center min-[1024px]:gap-14">
        <div className="flex flex-col gap-4">
          <span className="text-[12px] uppercase tracking-[0.14em]" style={{ fontFamily: "var(--font-marketing-data)", color: "var(--muted)" }}>
            Public Debt Tracker
          </span>
          <h2 id="debt-demo-heading" className="text-[28px] font-bold leading-tight min-[1024px]:text-[36px]" style={{ fontFamily: "var(--font-marketing-heading)", color: "var(--paper)" }}>
            Official debt first. Estimates labelled as estimates.
          </h2>
          <p className="text-[16px] leading-relaxed" style={{ fontFamily: "var(--font-marketing-body)", color: "var(--muted)" }}>
            The State Bank publishes Pakistan&rsquo;s public debt once a quarter. Between releases, the Debt Tracker runs a clearly labelled nowcast from the
            latest official figure and the pace of the last official year, and replaces it the day the next quarter is published.
          </p>
          <dl className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2">
            <div className="rounded-xl border p-4" style={{ borderColor: "var(--ink-raised)", background: "rgba(10, 14, 26, 0.72)" }}>
              <dt className="flex items-center gap-2 text-[12px] uppercase tracking-[0.12em]" style={{ fontFamily: "var(--font-marketing-data)", color: "var(--muted)" }}>
                <span className="inline-block h-2 w-2 rounded-full" style={{ background: "var(--cyan)" }} aria-hidden="true" />
                Official · SBP
              </dt>
              <dd className="mt-2 text-[24px] font-bold tabular-nums" style={{ fontFamily: "var(--font-marketing-heading)", color: "var(--paper)" }}>
                {tn(last.grossPublic)}
              </dd>
              <dd className="mt-1 text-[13px]" style={{ fontFamily: "var(--font-marketing-body)", color: "var(--muted)" }}>
                Gross public debt, end {quarterLabel(last.date)}
                {flag ? ` (${flag})` : ""}
                {yearAgo ? `; ${last.grossPublic >= yearAgo.grossPublic ? "up" : "down"} ${tn(Math.abs(last.grossPublic - yearAgo.grossPublic))} in a year` : ""}.
              </dd>
            </div>
            <div className="rounded-xl border p-4" style={{ borderColor: "var(--ink-raised)", background: "rgba(10, 14, 26, 0.72)" }}>
              <dt className="flex items-center gap-2 text-[12px] uppercase tracking-[0.12em]" style={{ fontFamily: "var(--font-marketing-data)", color: "var(--muted)" }}>
                <span className="inline-block h-2 w-2 rounded-full" style={{ background: "var(--indigo)" }} aria-hidden="true" />
                Modelled · members
              </dt>
              <dd className="mt-2 text-[18px] font-bold leading-snug" style={{ fontFamily: "var(--font-marketing-heading)", color: "var(--paper)" }}>
                Debt today, as a nowcast
              </dd>
              <dd className="mt-1 text-[13px]" style={{ fontFamily: "var(--font-marketing-body)", color: "var(--muted)" }}>
                Shown in the tracker with its method, its inputs and the date it stops. Not an official figure.
              </dd>
            </div>
          </dl>
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            <Link href="/pakistan-government-debt" className="text-[15px] font-semibold underline decoration-dotted underline-offset-4" style={{ fontFamily: "var(--font-marketing-body)", color: "var(--paper)" }}>
              Read the official debt figures
            </Link>
            <Link
              href="/debt-tracker"
              rel={trackerMembers ? "nofollow" : undefined}
              data-members-only={trackerMembers ? "" : undefined}
              className="inline-flex items-center gap-2 text-[15px] font-semibold underline decoration-dotted underline-offset-4"
              style={{ fontFamily: "var(--font-marketing-body)", color: "var(--paper)" }}
            >
              Open the Debt Tracker
              {trackerMembers && (
                <span className="inline-flex items-center gap-1 text-[13px] font-normal" style={{ color: "var(--muted)" }}>
                  <PeicIcon name="lock" className="h-3 w-3" /> free account
                </span>
              )}
            </Link>
          </div>
        </div>

        <figure className="rounded-xl border p-5" style={{ borderColor: "var(--ink-raised)", background: "rgba(10, 14, 26, 0.72)" }}>
          <figcaption className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <span className="text-[15px] font-semibold" style={{ fontFamily: "var(--font-marketing-body)", color: "var(--paper)" }}>
              Gross public debt, last {recent.length} quarter-ends
            </span>
            <span className="text-[12px]" style={{ fontFamily: "var(--font-marketing-data)", color: "var(--muted)" }}>
              Rs billion · official
            </span>
          </figcaption>
          <MiniBars
            values={recent.map((x) => x.grossPublic)}
            labels={recent.map((x) => quarterLabel(x.date))}
            ariaLabel={`Bar chart: Pakistan's gross public debt at the end of each quarter from ${quarterLabel(recent[0].date)} (${tn(recent[0].grossPublic)}) to ${quarterLabel(last.date)} (${tn(last.grossPublic)}), State Bank of Pakistan.`}
          />
          <p className="mt-3 text-[13px] leading-relaxed" style={{ fontFamily: "var(--font-marketing-body)", color: "var(--muted)" }}>
            Debt-to-GDP at the end of {fiscalYearLabel(fy.date)}: {fy.grossPublicPct.toFixed(1)}% (gross public debt). Source: State Bank of Pakistan, Pakistan&rsquo;s
            Debt and Liabilities Summary.
          </p>
        </figure>
      </SectionReveal>
    </section>
  );
}
