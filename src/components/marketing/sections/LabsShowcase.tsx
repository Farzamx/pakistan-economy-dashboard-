import Link from "next/link";
import SectionReveal from "@/components/marketing/SectionReveal";
import PeicIcon from "@/components/icons/PeicIcon";
import { FEATURED_LABS } from "@/lib/appNav";
import { requiresLogin } from "@/lib/accessPolicy";

// G45-C: the six featured PEIC labs on the landing page, from the SAME registry as the app's Indicators menu (src/lib/appNav.ts FEATURED_LABS), so the
// two can never list different labs. Whether a lab needs a free account is asked of the access policy, never written here; a members-only lab is linked
// rel="nofollow" (a crawler following it would only reach the sign-in page), like every other members-only link on this page (G.44).
// Motion is a hover lift and an accent edge, CSS only, and only under prefers-reduced-motion: no-preference (Tailwind motion-safe).

export default function LabsShowcase() {
  return (
    <section id="labs" aria-labelledby="labs-heading" className="mkt-content-scrim mx-auto w-full max-w-[1200px] px-5 py-16 min-[1024px]:px-10 min-[1024px]:py-20">
      <SectionReveal className="flex flex-col gap-8">
        <div className="flex max-w-[62ch] flex-col gap-3">
          <span className="text-[12px] uppercase tracking-[0.14em]" style={{ fontFamily: "var(--font-marketing-data)", color: "var(--muted)" }}>
            PEIC Labs
          </span>
          <h2 id="labs-heading" className="text-[28px] font-bold leading-tight min-[1024px]:text-[36px]" style={{ fontFamily: "var(--font-marketing-heading)", color: "var(--paper)" }}>
            Six interactive labs, one set of official data
          </h2>
          <p className="text-[16px] leading-relaxed" style={{ fontFamily: "var(--font-marketing-body)", color: "var(--muted)" }}>
            Each lab takes one part of Pakistan&rsquo;s economy and lets you explore it: change the period, compare series, read the source behind every figure.
          </p>
        </div>
        <ul className="grid grid-cols-1 gap-4 min-[640px]:grid-cols-2 min-[1024px]:grid-cols-3">
          {FEATURED_LABS.map((lab) => {
            const members = requiresLogin(lab.href);
            return (
              <li key={lab.id} className="min-w-0">
                <Link
                  href={lab.href}
                  rel={members ? "nofollow" : undefined}
                  data-members-only={members ? "" : undefined}
                  data-featured-lab={lab.id}
                  className="mkt-lab-card group relative flex h-full flex-col gap-3 overflow-hidden rounded-xl border p-5 transition-[transform,border-color,box-shadow] duration-200 ease-out motion-safe:hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2"
                >
                  <span aria-hidden="true" className="mkt-lab-edge pointer-events-none absolute inset-x-0 top-0 h-px" />
                  <span className="flex items-center justify-between gap-3">
                    <span aria-hidden="true" className="mkt-lab-icon grid h-10 w-10 place-items-center rounded-lg">
                      <PeicIcon name={lab.icon ?? "lab"} className="h-5 w-5" />
                    </span>
                    <span
                      className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px]"
                      style={{ fontFamily: "var(--font-marketing-data)", color: "var(--muted)", borderColor: "rgba(138, 147, 171, 0.3)" }}
                    >
                      {members ? (
                        <>
                          <PeicIcon name="lock" className="h-3 w-3" />
                          Free account
                        </>
                      ) : (
                        "Open to everyone"
                      )}
                    </span>
                  </span>
                  <span className="text-[19px] font-bold leading-snug" style={{ fontFamily: "var(--font-marketing-heading)", color: "var(--paper)" }}>
                    {lab.label}
                  </span>
                  <span className="text-[15px] leading-relaxed" style={{ fontFamily: "var(--font-marketing-body)", color: "var(--muted)" }}>
                    {lab.description}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </SectionReveal>
    </section>
  );
}
