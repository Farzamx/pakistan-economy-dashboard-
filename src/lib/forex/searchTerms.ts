// What people type when they look for an exchange rate, all leading to the one Forex Intelligence page (G45). Derived from the pair registry so
// a pair added there becomes searchable without touching the search component. Plain strings, no page data.

import { CURRENCIES, PAIRS } from "@/lib/forex/pairs";

const GENERAL = [
  "Forex",
  "FX",
  "Exchange Rate",
  "Exchange Rates",
  "Currency",
  "Currency Converter",
  "Currency Calculator",
  "Cross Rate",
  "Rupee",
  "PKR",
  "Rupee Rate",
  "Dollar Rate",
  "Dollar Rupee",
  "Dollar to Rupee",
  "Rupee to Dollar",
  "Interbank Rate",
  "Open Market Rate",
];

function pairTerms(): string[] {
  const out: string[] = [];
  for (const p of PAIRS) {
    const b = CURRENCIES[p.base];
    const q = CURRENCIES[p.quote];
    out.push(`${p.base}/${p.quote}`, `${p.base} to ${p.quote}`, `${p.base}${p.quote}`, `${b.name} to ${q.name}`);
    if (p.quote === "PKR") out.push(`${b.aliases[0]} to rupee`, `${b.aliases[0]} rate`, b.name, p.base);
  }
  return out;
}

export const FOREX_SEARCH_TERMS: readonly string[] = [...new Set([...GENERAL, ...pairTerms()])];
