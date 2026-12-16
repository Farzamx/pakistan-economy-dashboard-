// Official definitions behind the Debt Tracker. Text is taken from, and must stay consistent with, the definitions printed by the State Bank of Pakistan
// (Pakistan's Debt and Liabilities - Summary, notes) and the Ministry of Finance (Annual Debt Review FY-26, "Public Debt Stock"). Nothing here is a number.

export type MeasureId = "grossPublicDebt" | "frdlaDebt" | "domesticDebt" | "externalDebt" | "imfDebt" | "totalDebtLiabilities" | "totalExternalDebtLiabilities" | "guarantees";

export interface Measure {
  id: MeasureId;
  name: string;
  /** Whether this measure is the Debt Tracker's headline (the counter). Exactly one is. */
  headline: boolean;
  /** Part of public debt? Measures that are not must never be added to it. */
  partOfPublicDebt: boolean;
  definition: string;
  source: string;
}

export const MEASURES: readonly Measure[] = [
  {
    id: "grossPublicDebt",
    name: "Gross public debt",
    headline: true,
    partOfPublicDebt: true,
    definition:
      "Gross government domestic debt (federal and provincial) + government external debt + debt from the IMF. SBP labels it \"A. Gross Public Debt (sum I to III)\"; the Ministry of Finance reports the same concept as \"total public debt\", counting IMF debt inside external debt.",
    source: "State Bank of Pakistan; Ministry of Finance",
  },
  {
    id: "frdlaDebt",
    name: "Total debt of the government (FRDLA definition)",
    headline: false,
    partOfPublicDebt: true,
    definition:
      "The legal measure under the Fiscal Responsibility and Debt Limitation Act, 2005 (as amended): debt of the federal and provincial governments serviced out of the consolidated fund, plus debt owed to the IMF, less the governments' accumulated deposits with the banking system. It is gross public debt net of those deposits, so it is smaller.",
    source: "State Bank of Pakistan (note 3 of the summary); Ministry of Finance",
  },
  {
    id: "domesticDebt",
    name: "Government domestic debt",
    headline: false,
    partOfPublicDebt: true,
    definition:
      "Rupee and domestic foreign-currency debt of the federal and provincial governments: Pakistan Investment Bonds, Market Treasury Bills, Ijarah Sukuk and Bai-Muajjal, National Savings Schemes and prize bonds, SBP's on-lending against the SDR allocation, domestic foreign-currency instruments and Naya Pakistan Certificates. Long-term zero-coupon PIBs are counted at nominal value from June 2025.",
    source: "State Bank of Pakistan",
  },
  {
    id: "externalDebt",
    name: "Government external debt",
    headline: false,
    partOfPublicDebt: true,
    definition:
      "Loans and bonds the government owes abroad: multilateral and bilateral loans (including bilateral deposits), Eurobonds and international Sukuk, commercial loans and Naya Pakistan Certificates held abroad. SBP reports it excluding the IMF; the Ministry of Finance's external public debt includes the IMF.",
    source: "State Bank of Pakistan; Economic Affairs Division via Ministry of Finance",
  },
  {
    id: "imfDebt",
    name: "Debt from the IMF",
    headline: false,
    partOfPublicDebt: true,
    definition: "IMF credit outstanding to Pakistan. Part of gross public debt; shown separately by SBP and inside external debt by the Ministry of Finance.",
    source: "State Bank of Pakistan",
  },
  {
    id: "totalExternalDebtLiabilities",
    name: "Total external debt and liabilities",
    headline: false,
    partOfPublicDebt: false,
    definition:
      "Everything the country owes abroad: government, IMF, central-bank liabilities, public-sector enterprises, banks, the private sector and intercompany debt. It overlaps with public debt only in the government's external debt and IMF credit. Not government debt; never added to it.",
    source: "State Bank of Pakistan",
  },
  {
    id: "totalDebtLiabilities",
    name: "Total debt and liabilities",
    headline: false,
    partOfPublicDebt: false,
    definition:
      "The whole economy's debt and liabilities, domestic and external, including public-sector enterprises and commodity operations, less a consolidation adjustment. A wider concept that already contains public debt: adding the two would double-count.",
    source: "State Bank of Pakistan",
  },
  {
    id: "guarantees",
    name: "Government guarantees",
    headline: false,
    partOfPublicDebt: false,
    definition:
      "Guarantees issued by the government, mainly for public-sector enterprises (power, commodity operations). They are contingent liabilities: the government pays only if the borrower defaults. Excluded from public debt.",
    source: "Ministry of Finance (Annual Debt Review, Sovereign Guarantees)",
  },
] as const;

/** What the headline measure (gross public debt) includes and excludes, as the sources define it. */
export const HEADLINE_COVERAGE = {
  includes: [
    "Federal and provincial government domestic debt",
    "Government external debt (loans, bonds, bilateral deposits)",
    "Debt owed to the IMF",
  ],
  excludes: [
    "Government guarantees and other contingent liabilities",
    "Debt of public-sector enterprises (shown by SBP under total debt and liabilities)",
    "Commodity-operations borrowing by provinces and PSEs",
    "Central-bank external liabilities (swaps, SDR allocation, deposits with SBP)",
    "Private-sector and intercompany external debt",
    "The deduction of government bank deposits (applied only in the FRDLA measure)",
  ],
} as const;

export const headlineMeasure = (): Measure => {
  const h = MEASURES.filter((m) => m.headline);
  if (h.length !== 1) throw new Error("exactly one headline measure must be defined");
  return h[0];
};
