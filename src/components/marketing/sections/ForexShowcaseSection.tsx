import Link from "next/link";
import SectionReveal from "@/components/marketing/SectionReveal";
import { Sparkline } from "@/components/marketing/sections/MiniCharts";
import type { ForexDataset } from "@/lib/forex/data";
import { changeOver, formatRate, formatSignedPercent, sliceRange } from "@/lib/forex/math";
import { CURRENCIES, PAIR_BY_ID, type PairId } from "@/lib/forex/pairs";
import { formatDate } from "@/lib/policyRate/format";

// G45-D: the public Forex Intelligence page, previewed on the landing page with the same dataset the page itself uses (src/lib/forex/data.ts). Each
// figure is an indicative market close with its date; a pair that could not be loaded is left out rather than shown as zero.

const SHOWN: PairId[] = ["USDPKR", "EURPKR", "GBPPKR", "SARPKR"];

export default function ForexShowcaseSection({ data }: { data: ForexDataset }) {
  const cards = SHOWN.flatMap((id) => {
    const h = data.pairs.find((p) => p.id === id);
    const spec = PAIR_BY_ID.get(id)!;
    const last = h?.daily[h.daily.length - 1];
    if (!h || !last) return [];
    const year = changeOver(sliceRange(h.daily, 12));
    return [{ id, spec, last, year, spark: sliceRange(h.daily, 6).map((p) => p.value) }];
  });

  return (
    <section id="forex-demo" aria-labelledby="forex-demo-heading" className="mkt-content-scrim mx-auto w-full max-w-[1200px] px-5 py-16 min-[1024px]:px-10 min-[1024px]:py-20">
      <SectionReveal className="flex flex-col gap-6">
        <div className="flex max-w-[62ch] flex-col gap-3">
          <span className="text-[12px] uppercase tracking-[0.14em]" style={{ fontFamily: "var(--font-marketing-data)", color: "var(--muted)" }}>
            Forex Intelligence · open to everyone
          </span>
          <h2 id="forex-demo-heading" className="text-[28px] font-bold leading-tight min-[1024px]:text-[36px]" style={{ fontFamily: "var(--font-marketing-heading)", color: "var(--paper)" }}>
            The rupee against the world&rsquo;s currencies
          </h2>
          <p className="text-[16px] leading-relaxed" style={{ fontFamily: "var(--font-marketing-body)", color: "var(--muted)" }}>
            History, side-by-side comparison, volatility and a converter that says how every rate was obtained, with the State Bank&rsquo;s official
            monthly average kept separate from market rates.
          </p>
        </div>

        {cards.length > 0 ? (
          <ul className="grid grid-cols-1 gap-4 min-[560px]:grid-cols-2 min-[1024px]:grid-cols-4">
            {cards.map(({ id, spec, last, year, spark }) => (
              <li key={id} className="flex flex-col gap-2 rounded-xl border p-4" style={{ borderColor: "var(--ink-raised)", background: "rgba(10, 14, 26, 0.72)" }}>
                <span className="text-[13px] uppercase tracking-[0.12em]" style={{ fontFamily: "var(--font-marketing-data)", color: "var(--muted)" }}>
                  {spec.base}/{spec.quote}
                </span>
                <span className="text-[26px] font-bold tabular-nums leading-none" style={{ fontFamily: "var(--font-marketing-heading)", color: "var(--paper)" }}>
                  {formatRate(last.value, spec.decimals)}
                </span>
                <span className="text-[13px]" style={{ fontFamily: "var(--font-marketing-body)", color: "var(--muted)" }}>
                  Rupees per {CURRENCIES[spec.base].name}, close on {formatDate(last.date)}
                </span>
                <Sparkline values={spark} ariaLabel={`${spec.base}/${spec.quote} daily closes over the last six months`} />
                {year && (
                  <span className="text-[13px] tabular-nums" style={{ fontFamily: "var(--font-marketing-data)", color: "var(--paper)" }}>
                    {formatSignedPercent(year.percent)} in a year
                    <span style={{ color: "var(--muted)" }}> · {year.percent > 0 ? "rupee weaker" : year.percent < 0 ? "rupee stronger" : "unchanged"}</span>
                  </span>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[15px]" style={{ fontFamily: "var(--font-marketing-body)", color: "var(--muted)" }}>
            Market rates are unavailable at the moment; the Forex page shows the State Bank&rsquo;s official monthly average meanwhile.
          </p>
        )}
        <p className="text-[12px]" style={{ fontFamily: "var(--font-marketing-data)", color: "var(--muted)" }}>
          Indicative mid-market closing rates, Yahoo Finance. Not a dealing rate.
        </p>
        <Link href="/forex" className="inline-flex w-fit min-h-[44px] items-center rounded-lg px-6 py-3 text-[16px] font-semibold" style={{ fontFamily: "var(--font-marketing-body)", background: "var(--indigo)", color: "var(--paper)" }}>
          Open Forex Intelligence
        </Link>
      </SectionReveal>
    </section>
  );
}
