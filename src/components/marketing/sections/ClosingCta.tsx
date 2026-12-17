import Link from "next/link";
import SectionReveal from "@/components/marketing/SectionReveal";

// G.44: the primary action opens the public Overview; the secondary one is the free account the rest of the platform needs (accessPolicy.ts).
export default function ClosingCta() {
  return (
    <section className="mx-auto w-full max-w-[1200px] px-5 py-20 text-center min-[1024px]:px-10 min-[1024px]:py-28">
      <SectionReveal className="flex flex-col items-center gap-6">
        <div className="flex w-full flex-col items-center gap-3 min-[480px]:w-auto min-[480px]:flex-row min-[480px]:gap-4">
          <Link
            href="/overview"
            className="flex min-h-[44px] w-full max-w-[320px] items-center justify-center rounded-lg px-8 py-4 text-[16px] font-semibold min-[480px]:w-auto"
            style={{ fontFamily: "var(--font-marketing-body)", background: "var(--indigo)", color: "var(--paper)" }}
          >
            Open the Overview
          </Link>
          <Link
            href="/signup"
            className="flex min-h-[44px] w-full max-w-[320px] items-center justify-center rounded-lg border px-8 py-4 text-[16px] font-semibold min-[480px]:w-auto"
            style={{ fontFamily: "var(--font-marketing-body)", borderColor: "var(--muted)", color: "var(--paper)" }}
          >
            Create free account
          </Link>
        </div>
        <p className="max-w-[52ch] text-[14px] leading-relaxed" style={{ fontFamily: "var(--font-marketing-body)", color: "var(--muted)" }}>
          The Overview and the government debt page are open to everyone. The detailed pages and tools need a free account.
        </p>
      </SectionReveal>
    </section>
  );
}
