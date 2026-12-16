// Verified debt events. Every event quotes the exact words (or table row) of its source; src/lib/debt/timeline.test.ts extracts the source PDF's text and
// fails if any evidence string is not printed there. No political commentary and no causal claims beyond what the source states.

import { MOF_INTERNATIONAL_BONDS } from "@/data/debtTracker";

export type EventKind = "bond" | "imf" | "repayment" | "liability-management" | "deposit" | "rating" | "publication" | "scheduled";

export interface DebtEvent {
  id: string;
  /** ISO date when the source gives one; otherwise the end of the fiscal year it is reported for (with `period` saying so). */
  date: string;
  period: string;
  kind: EventKind;
  title: string;
  detail: string;
  sourceId: "mof-adr-fy26" | "sbp-summary";
  /** Text that must appear in the source (whitespace-normalised). */
  evidence: string[];
}

const bondEvents: DebtEvent[] = MOF_INTERNATIONAL_BONDS.map((b) => ({
  id: `bond-${b.issue}-${b.faceValue}`,
  date: b.issue,
  period: b.issue,
  kind: "bond" as const,
  title: `${b.type} issued: ${b.currency === "USD mn" ? `USD ${b.faceValue.toLocaleString("en-US")} million` : `CNY ${b.faceValue} billion`}`,
  detail: `${b.years}-year, ${b.couponPct}% coupon, maturing ${b.maturity}. Listed as outstanding in the Ministry of Finance's international bond table (source: Bloomberg).`,
  sourceId: "mof-adr-fy26" as const,
  evidence: [`${b.type} `],
}));

const nextUsdMaturity = [...MOF_INTERNATIONAL_BONDS].filter((b) => b.currency === "USD mn").sort((a, b) => a.maturity.localeCompare(b.maturity))[0];

const events: DebtEvent[] = [
  ...bondEvents,
  {
    id: "fy26-imf-eff-reviews",
    date: "2026-06-30",
    period: "FY26 (Jul 2025 – Jun 2026)",
    kind: "imf",
    title: "Two IMF EFF reviews completed; USD 2.5 billion disbursed",
    detail: "The Ministry of Finance reports two successful reviews of the IMF Extended Fund Facility during FY26, with USD 2.5 billion disbursed. IMF credit outstanding reached USD 11,050 million by June 2026, under the EFF and the Resilience and Sustainability Facility.",
    sourceId: "mof-adr-fy26",
    evidence: ["leading to disbursement of USD 2.5 billion", "outstanding grew to USD 11,050 million by June-26"],
  },
  {
    id: "fy26-saudi-deposit",
    date: "2026-06-30",
    period: "FY26 (Jul 2025 – Jun 2026)",
    kind: "deposit",
    title: "New USD 3 billion Saudi deposit; USD 5 billion rolled over for three years",
    detail: "A new USD 3 billion deposit from Saudi Arabia was received and the earlier USD 5 billion deposit rolled over for three years; Chinese bilateral deposits of USD 4.0 billion were rolled over for one year.",
    sourceId: "mof-adr-fy26",
    evidence: ["New deposit of USD 3 billion from Saudi Arabia was received in FY26", "rolled over for 3 years"],
  },
  {
    id: "fy26-buybacks",
    date: "2026-06-30",
    period: "FY26 (Jul 2025 – Jun 2026)",
    kind: "liability-management",
    title: "PKR 2,924 billion of debt bought back",
    detail: "Liability-management operations retired PKR 1,926 billion of debt held by SBP and bought back PKR 996 billion of market debt.",
    sourceId: "mof-adr-fy26",
    evidence: ["debt buybacks amounting to PKR 2,924 billion", "PKR 1,926 billion SBP debt was retired"],
  },
  {
    id: "fy26-eurobond-repayment",
    date: "2026-06-30",
    period: "FY26 (Jul 2025 – Jun 2026)",
    kind: "repayment",
    title: "USD 11.45 billion of external principal repaid",
    detail: "External debt principal repayments in FY26 amounted to USD 11.45 billion, including USD 1.8 billion of Eurobond repayment.",
    sourceId: "mof-adr-fy26",
    evidence: ["External debt principal repayments amounted to USD 11.45 billion", "Eurobond debt repayment amounted to USD 1.8 billion"],
  },
  {
    id: "fy26-ratings",
    date: "2026-06-30",
    period: "FY26 (Jul 2025 – Jun 2026)",
    kind: "rating",
    title: "Sovereign rating upgraded by Moody's, S&P and Fitch",
    detail: "The Ministry of Finance reports that all three agencies upgraded Pakistan's sovereign credit rating during FY26.",
    sourceId: "mof-adr-fy26",
    evidence: ["upgraded by all three leading international rating agencies"],
  },
  {
    id: "adr-fy26-published",
    date: "2026-06-30",
    period: "Reporting date end-June 2026",
    kind: "publication",
    title: "Annual Debt Review FY-26: total public debt PKR 86,715 billion",
    detail: "The Ministry of Finance's review reports total public debt of PKR 86,715 billion at end-June 2026 (68.3% of GDP), and PKR 77,168 billion under the FRDLA definition.",
    sourceId: "mof-adr-fy26",
    evidence: ["Total public debt rose 7.7% to PKR 86,715 bn at end-Jun-26"],
  },
  {
    id: `scheduled-${nextUsdMaturity.maturity}`,
    date: nextUsdMaturity.maturity,
    period: nextUsdMaturity.maturity,
    kind: "scheduled",
    title: `Scheduled: ${nextUsdMaturity.type} of USD ${nextUsdMaturity.faceValue.toLocaleString("en-US")} million matures`,
    detail: `The next international bond maturity in the Ministry of Finance's bond table (issued ${nextUsdMaturity.issue}). Scheduled, not yet occurred.`,
    sourceId: "mof-adr-fy26",
    evidence: [`${nextUsdMaturity.type} `],
  },
];

export const DEBT_EVENTS: readonly DebtEvent[] = events.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
