// Shared layout for the public legal pages (/privacy, /terms). Same marketing shell as /about and /contact (MarketingNav + MarketingFooter, marketing
// tokens), no session, cookie or Supabase code: these pages must render for anyone, including Google's OAuth consent-screen reviewers.
// Sections are numbered because the documents refer to each other's sections; each one is an anchor target listed under "Contents".
import type { ReactNode } from "react";
import MarketingNav from "@/components/marketing/MarketingNav";
import MarketingFooter from "@/components/marketing/MarketingFooter";
import { marketingFontVariables } from "@/lib/marketingFonts";

export interface LegalSection {
  id: string;
  title: string;
  body: ReactNode;
}

const body = { fontFamily: "var(--font-marketing-body)", color: "var(--paper)" } as const;
const data = { fontFamily: "var(--font-marketing-data)", color: "var(--muted)" } as const;
const heading = { fontFamily: "var(--font-marketing-heading)", color: "var(--paper)" } as const;

export function LegalDocument({ eyebrow, title, updated, intro, sections }: { eyebrow: string; title: string; updated: string; intro: ReactNode; sections: LegalSection[] }) {
  return (
    <div data-theme="dark" className={`${marketingFontVariables} marketing-theme min-h-screen w-full`}>
      <MarketingNav />

      <main className="mx-auto w-full max-w-[760px] px-5 pb-24 pt-32 min-[1024px]:px-10 min-[1024px]:pt-40">
        <span className="text-[12px] uppercase tracking-[0.14em]" style={data}>
          {eyebrow}
        </span>
        <h1 className="mt-3 text-[32px] font-bold leading-tight [text-wrap:balance] min-[1024px]:text-[44px]" style={heading}>
          {title}
        </h1>
        <p className="mt-4 text-[14px]" style={data}>
          Last updated: <time dateTime={updated}>{formatDate(updated)}</time>
        </p>

        <div className="mt-8 flex flex-col gap-4 text-[16px] leading-relaxed min-[1024px]:text-[17px]" style={body}>
          {intro}
        </div>

        <nav aria-label="Contents" className="mt-10 rounded-lg border px-5 py-4" style={{ borderColor: "var(--ink-raised)" }}>
          <h2 className="text-[13px] font-medium uppercase tracking-[0.1em]" style={data}>
            Contents
          </h2>
          <ol className="mt-3 grid gap-x-8 gap-y-1 text-[15px] min-[640px]:grid-cols-2" style={{ fontFamily: "var(--font-marketing-body)" }}>
            {sections.map((s, i) => (
              <li key={s.id}>
                <a href={`#${s.id}`} className="inline-flex min-h-[44px] items-center underline decoration-dotted underline-offset-4 min-[640px]:min-h-[32px]" style={{ color: "var(--muted)" }}>
                  {i + 1}. {s.title}
                </a>
              </li>
            ))}
          </ol>
        </nav>

        <div className="mt-12 flex flex-col gap-12 text-[16px] leading-relaxed min-[1024px]:text-[17px]" style={body}>
          {sections.map((s, i) => (
            <section key={s.id} id={s.id} aria-labelledby={`${s.id}-title`} className="flex scroll-mt-28 flex-col gap-4">
              <h2 id={`${s.id}-title`} className="text-[21px] font-semibold leading-snug [text-wrap:balance] min-[1024px]:text-[24px]" style={heading}>
                <span style={{ color: "var(--muted)" }}>{i + 1}.</span> {s.title}
              </h2>
              <div className="flex flex-col gap-4">{s.body}</div>
            </section>
          ))}
        </div>
      </main>

      <MarketingFooter />
    </div>
  );
}

/** A bulleted list in the legal pages' style. */
export function LegalList({ items }: { items: ReactNode[] }) {
  return (
    <ul className="flex list-disc flex-col gap-2 pl-6 marker:text-[var(--muted)]">
      {items.map((item, i) => (
        <li key={i}>{item}</li>
      ))}
    </ul>
  );
}

/** An inline text link in the legal pages' style. */
export function LegalLink({ href, children }: { href: string; children: ReactNode }) {
  const external = /^https?:/.test(href);
  return (
    <a href={href} className="underline decoration-dotted underline-offset-4 [overflow-wrap:anywhere]" style={{ color: "var(--paper)" }} {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
      {children}
    </a>
  );
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
function formatDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}
