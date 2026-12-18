import Link from "next/link";
import SectionReveal from "@/components/marketing/SectionReveal";

// G.44 (G44-B): what a visitor can open without an account, and what needs one. Must match src/lib/accessPolicy.ts (PUBLIC_PAGE_PATHS and
// PUBLIC_CONTENT_PATHS) and the About page's "What's open to everyone"; g44Homepage.test.ts checks every open link against decideAccess().
// The members-only features are listed as TEXT, not links: a guest following one would only reach the sign-in page, and the homepage must not present
// them as open. The one call to action for them is "Create free account".

export const OPEN_TO_EVERYONE: readonly { label: string; href: string; note: string }[] = [
  { label: "Overview", href: "/overview", note: "The main indicators in one place, each with its source and date." },
  { label: "Pakistan government debt", href: "/pakistan-government-debt", note: "Official SBP and Ministry of Finance debt figures and their history." },
  { label: "Methodology", href: "/methodology", note: "Where every figure comes from and how it is calculated." },
  { label: "About", href: "/about", note: "Who runs PEIC and how the data is handled." },
];

export const NEEDS_FREE_ACCOUNT: readonly string[] = [
  "The interactive Public Debt Tracker",
  "Individual indicator pages, charts and history",
  "The Decision Support Lab calculators",
  "Research workshops, the Academy and comparisons",
  "Dataset downloads",
  "The economic calendar and release alerts",
];

export default function AccessSection() {
  return (
    <section id="access" className="mkt-content-scrim mx-auto w-full max-w-[1200px] scroll-mt-24 px-5 py-16 min-[1024px]:px-10 min-[1024px]:py-24">
      <SectionReveal className="flex flex-col gap-8">
        <div className="flex flex-col gap-3">
          <span className="text-[12px] uppercase tracking-[0.14em]" style={{ fontFamily: "var(--font-marketing-data)", color: "var(--muted)" }}>
            Access
          </span>
          <h2 className="text-[28px] font-bold leading-tight min-[1024px]:text-[36px]" style={{ fontFamily: "var(--font-marketing-heading)", color: "var(--paper)" }}>
            What&apos;s open, and what needs a free account
          </h2>
          <p className="max-w-[60ch] text-[16px] leading-relaxed" style={{ fontFamily: "var(--font-marketing-body)", color: "var(--muted)" }}>
            Accounts are free and there is no paid tier. Signing in is only needed for the interactive tools and the detailed pages.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-6 min-[1024px]:grid-cols-2 min-[1024px]:gap-8">
          <div className="flex flex-col gap-4 rounded-xl border p-6" style={{ borderColor: "var(--ink-raised)", background: "var(--ink-raised)" }}>
            <h3 className="text-[20px] font-bold" style={{ fontFamily: "var(--font-marketing-heading)", color: "var(--paper)" }}>
              Open to everyone
            </h3>
            <ul className="flex flex-col gap-3" data-testid="access-open">
              {OPEN_TO_EVERYONE.map((item) => (
                <li key={item.href} className="flex flex-col gap-0.5">
                  <Link href={item.href} className="w-fit text-[16px] font-medium underline decoration-dotted underline-offset-4" style={{ fontFamily: "var(--font-marketing-body)", color: "var(--paper)" }}>
                    {item.label}
                  </Link>
                  <span className="text-[14px] leading-snug" style={{ fontFamily: "var(--font-marketing-body)", color: "var(--muted)" }}>
                    {item.note}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className="flex flex-col gap-4 rounded-xl border p-6" style={{ borderColor: "var(--ink-raised)" }}>
            <h3 className="text-[20px] font-bold" style={{ fontFamily: "var(--font-marketing-heading)", color: "var(--paper)" }}>
              With a free account
            </h3>
            <ul className="flex flex-col gap-2.5" data-testid="access-members">
              {NEEDS_FREE_ACCOUNT.map((item) => (
                <li key={item} className="flex items-start gap-2 text-[16px] leading-snug" style={{ fontFamily: "var(--font-marketing-body)", color: "var(--paper)" }}>
                  <span aria-hidden="true" style={{ color: "var(--cyan)" }}>
                    ·
                  </span>
                  {item}
                </li>
              ))}
            </ul>
            <div className="mt-2 flex flex-col gap-3 min-[480px]:flex-row">
              <Link
                href="/signup"
                className="flex min-h-[44px] items-center justify-center rounded-lg px-6 py-3 text-[16px] font-semibold"
                style={{ fontFamily: "var(--font-marketing-body)", background: "var(--indigo)", color: "var(--paper)" }}
              >
                Create free account
              </Link>
              <Link
                href="/login"
                className="flex min-h-[44px] items-center justify-center rounded-lg border px-6 py-3 text-[16px] font-semibold"
                style={{ fontFamily: "var(--font-marketing-body)", borderColor: "var(--muted)", color: "var(--paper)" }}
              >
                Sign in
              </Link>
            </div>
          </div>
        </div>
      </SectionReveal>
    </section>
  );
}
