// The public information disclaimer (growth phase, 2 Dec 2026). One component, used by every public page, so the wording cannot drift between pages.
// The full statement lives on the Methodology page (#disclaimer); this is the short form that sits at the foot of a page and links to it.
// Server component: no hooks, nothing from the request, readable without JavaScript.
//
// It states what is true and checkable: the purpose of the information, that it is not advice, that data can be delayed, revised or unavailable, that
// PEIC's own calculations can differ from official figures, and that PEIC is independent. It claims no legal approval, licence or affiliation.

import Link from "next/link";

/** The sentences, exported so the Methodology page and the tests use the exact same words. */
export const DISCLAIMER_SHORT =
  "PEIC provides economic information for general and educational purposes. It is not personalised financial, investment, tax or legal advice. Figures come from the sources named on each page and may be delayed, revised or unavailable; indicators PEIC calculates can differ from official published figures. PEIC is an independent service, not affiliated with or endorsed by the State Bank of Pakistan, the Pakistan Bureau of Statistics, the Finance Division, the IMF, the World Bank or any other institution it names.";

export default function PublicDisclaimer({ variant = "light" }: { variant?: "light" | "dark" }) {
  // "dark" matches the marketing pages (their own colour tokens); "light" uses the app's tokens.
  const style = variant === "dark" ? { color: "var(--muted)", fontFamily: "var(--font-marketing-body)" } : undefined;
  const linkStyle = variant === "dark" ? { color: "var(--paper)" } : undefined;
  return (
    <aside
      aria-label="Disclaimer"
      data-testid="public-disclaimer"
      className={variant === "dark" ? "mx-auto w-full max-w-[1200px] px-5 pb-10 text-[13px] leading-relaxed min-[1024px]:px-10" : "mx-auto mt-6 max-w-3xl px-4 pb-6 text-[13px] leading-relaxed text-pe-text-3"}
      style={style}
    >
      <p>
        {DISCLAIMER_SHORT}{" "}
        <Link href="/methodology#disclaimer" className="underline underline-offset-2" style={linkStyle}>
          How PEIC sources and calculates its figures
        </Link>
        .
      </p>
    </aside>
  );
}
