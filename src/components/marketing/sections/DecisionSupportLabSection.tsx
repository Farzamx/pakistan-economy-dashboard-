import Link from "next/link";
import SectionReveal from "@/components/marketing/SectionReveal";
import EconomicIdentityReplica from "@/components/marketing/sections/EconomicIdentityReplica";
import { DECISION_SUPPORT_TOOLS } from "@/lib/decisionSupportLab/tools";
import { authUrlFor } from "@/lib/accessPolicy";

// G.44 (G44-B): the Lab is members-only (accessPolicy.ts). The section says so, the tool links are marked nofollow (a guest or crawler following one reaches
// the sign-in page), and the call to action is "Create free account" with the Lab as the destination after sign-up. The tool count is read from the registry.
const TOOL_COUNT = DECISION_SUPPORT_TOOLS.length;
const SIGNUP_FOR_LAB = authUrlFor("/signup", "/decision-support-lab");

// Real tool names/routes, read directly from src/lib/decisionSupportLab/tools.ts
// — never invented. One from each major category for a representative spread.
const TOOLS = [
  { name: "Personal Inflation Calculator", href: "/decision-support-lab/personal-inflation" },
  { name: "Purchasing Power Calculator", href: "/decision-support-lab/purchasing-power" },
  { name: "Emergency Fund Planner", href: "/decision-support-lab/emergency-fund-planner" },
  { name: "Personal Economic Health Score", href: "/decision-support-lab/health-score" },
  { name: "Asset Comparison Lab", href: "/decision-support-lab/asset-comparison-lab" },
];

export default function DecisionSupportLabSection() {
  return (
    <section id="platform" className="mkt-content-scrim mx-auto w-full max-w-[1200px] px-5 py-16 min-[1024px]:px-10 min-[1024px]:py-24">
      <SectionReveal className="grid grid-cols-1 gap-10 min-[1024px]:grid-cols-2 min-[1024px]:items-start min-[1024px]:gap-16">
        <div className="flex flex-col gap-5">
          <span className="text-[12px] uppercase tracking-[0.14em]" style={{ fontFamily: "var(--font-marketing-data)", color: "var(--muted)" }}>
            The flagship
          </span>
          <h2 className="text-[28px] font-bold leading-tight min-[1024px]:text-[36px]" style={{ fontFamily: "var(--font-marketing-heading)", color: "var(--paper)" }}>
            Decision Support Lab
          </h2>
          <p className="max-w-[46ch] text-[16px] leading-relaxed min-[1024px]:text-[16px]" style={{ fontFamily: "var(--font-marketing-body)", color: "var(--muted)" }}>
            {TOOL_COUNT} calculators built on the same official data as the rest of the platform — set your numbers once, and every tool reuses them automatically.
          </p>
          <p data-testid="lab-members-note" className="max-w-[46ch] text-[14px] leading-relaxed" style={{ fontFamily: "var(--font-marketing-body)", color: "var(--muted)" }}>
            The Lab needs a free account. The calculators below open after you sign in.
          </p>
          <ul className="flex flex-col gap-2.5">
            {TOOLS.map((tool) => (
              <li key={tool.href}>
                <Link
                  href={tool.href}
                  rel="nofollow"
                  className="text-[15px] underline decoration-dotted underline-offset-4 transition-colors"
                  style={{ fontFamily: "var(--font-marketing-body)", color: "var(--paper)" }}
                >
                  {tool.name}
                </Link>
              </li>
            ))}
          </ul>
          <Link
            href={SIGNUP_FOR_LAB}
            className="mt-2 flex w-fit min-h-[44px] items-center justify-center rounded-lg px-6 py-3 text-[16px] font-semibold"
            style={{ fontFamily: "var(--font-marketing-body)", background: "var(--indigo)", color: "var(--paper)" }}
          >
            Create free account
          </Link>
        </div>

        <EconomicIdentityReplica />
      </SectionReveal>
    </section>
  );
}
