// Financial validation for the Debt Tracker. Runs over the stored official data; returns every issue found. Discrepancies between sources are REPORTED,
// never resolved by changing a component. The page shows the result; tests require there to be no "error".

import { MOF_DOMESTIC_BY_INSTRUMENT, MOF_EXTERNAL_BY_CREDITOR, MOF_EXTERNAL_SERVICING, MOF_GUARANTEES, MOF_FISCAL_YEAR_ENDS } from "@/data/debtTracker";
import { MEASURES } from "./definitions";
import { mofTotals, quarterlyObservations } from "./observations";

export type Severity = "error" | "warning" | "info";
export interface ValidationIssue {
  severity: Severity;
  check: string;
  message: string;
}

/** SBP prints stocks to 0.1 bn; its identities hold within this tolerance (PKR billion). */
export const SBP_IDENTITY_TOLERANCE = 0.151;
/** Printed MoF tables round each row; sums may differ from the printed total by this much. */
export const TABLE_TOLERANCE = 2;
/** A quarter-on-quarter change in gross public debt beyond this share is flagged for review (not rejected). */
export const UNUSUAL_QUARTERLY_CHANGE = 0.08;

const sumExceptTotal = (o: Record<string, readonly number[]>, i: number) => Object.entries(o).filter(([k]) => k !== "total").reduce((a, [, v]) => a + v[i], 0);

export function validateDebtData(): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const q = quarterlyObservations();

  // 1. Gross public debt = domestic + external + IMF, every quarter.
  for (const x of q) {
    const d = x.domestic + x.external + x.imf - x.grossPublic;
    if (Math.abs(d) > SBP_IDENTITY_TOLERANCE) issues.push({ severity: "error", check: "sbp-identity", message: `${x.date}: domestic + external + IMF differs from gross public debt by ${d.toFixed(2)} bn` });
    for (const [k, v] of Object.entries({ domestic: x.domestic, external: x.external, imf: x.imf, grossPublic: x.grossPublic })) {
      if (!(Number.isFinite(v) && v > 0)) issues.push({ severity: "error", check: "positive-values", message: `${x.date}: ${k} is ${v}` });
    }
  }
  // 2. Dates strictly increasing, quarter ends only.
  for (let i = 1; i < q.length; i++) if (!(q[i].date > q[i - 1].date)) issues.push({ severity: "error", check: "ordering", message: `${q[i].date} is not after ${q[i - 1].date}` });
  for (const x of q) if (!/-(03-31|06-30|09-30|12-31)$/.test(x.date)) issues.push({ severity: "error", check: "reporting-period", message: `${x.date} is not a quarter end` });

  // 3. Unusual quarterly moves are flagged (often exchange-rate revaluation or cash management), never altered.
  for (let i = 1; i < q.length; i++) {
    const gapDays = (Date.parse(q[i].date) - Date.parse(q[i - 1].date)) / 86_400_000;
    if (gapDays > 95) continue; // not consecutive quarters (SBP did not publish the quarters in between)
    const c = q[i].grossPublic / q[i - 1].grossPublic - 1;
    if (Math.abs(c) > UNUSUAL_QUARTERLY_CHANGE) issues.push({ severity: "info", check: "unusual-change", message: `${q[i].date}: gross public debt changed ${(c * 100).toFixed(1)}% in one quarter` });
  }

  // 4. MoF composition tables reconcile to their printed totals.
  for (let i = 0; i < MOF_FISCAL_YEAR_ENDS.length; i++) {
    const y = MOF_FISCAL_YEAR_ENDS[i];
    for (const [name, o] of [["domestic instruments", MOF_DOMESTIC_BY_INSTRUMENT], ["external creditors", MOF_EXTERNAL_BY_CREDITOR]] as const) {
      const d = sumExceptTotal(o, i) - o.total[i];
      if (Math.abs(d) > TABLE_TOLERANCE) issues.push({ severity: "error", check: "composition-reconciles", message: `${y} ${name}: rows sum ${d.toFixed(1)} away from the total` });
    }
    const s = MOF_EXTERNAL_SERVICING.principal[i] + MOF_EXTERNAL_SERVICING.interest[i] - MOF_EXTERNAL_SERVICING.total[i];
    if (Math.abs(s) > TABLE_TOLERANCE) issues.push({ severity: "error", check: "servicing-reconciles", message: `${y}: principal + interest differs from total servicing by ${s}` });
    const g = MOF_GUARANTEES.domesticCurrency[i] + MOF_GUARANTEES.foreignCurrency[i] - MOF_GUARANTEES.total[i];
    if (Math.abs(g) > TABLE_TOLERANCE) issues.push({ severity: "error", check: "guarantees-reconcile", message: `${y}: guarantee split differs from total by ${g}` });
  }

  // 5. SBP vs Ministry of Finance for the same June: different revision vintages; the gap is reported, not forced to zero.
  for (const m of mofTotals()) {
    const s = q.find((x) => x.date === m.date);
    if (!s) continue;
    const d = m.totalPublic - s.grossPublic;
    if (Math.abs(d) > 0.5) issues.push({ severity: "info", check: "sbp-vs-mof", message: `${m.date}: MoF total public debt ${m.totalPublic.toLocaleString("en-US")} bn vs SBP gross public debt ${s.grossPublic.toFixed(1)} bn (${d >= 0 ? "+" : ""}${d.toFixed(1)} bn; reported, not adjusted: the two sources may reflect different revisions${s.flag === "R" ? ", and SBP marks this quarter revised" : ""})` });
  }

  // 6. Definitions: measures outside public debt are never flagged as part of it.
  for (const id of ["totalDebtLiabilities", "totalExternalDebtLiabilities", "guarantees"] as const) {
    if (MEASURES.find((m) => m.id === id)?.partOfPublicDebt !== false) issues.push({ severity: "error", check: "definitions", message: `${id} must not be part of public debt` });
  }

  // 7. Provisional latest quarter.
  const last = q[q.length - 1];
  if (last.status === "official-provisional") issues.push({ severity: "warning", check: "provisional", message: `${last.date} is provisional (SBP flag P) and may be revised` });
  return issues;
}

/** Validates an incoming observation against the stored series before it could be accepted by a future ingestion run. Pure. */
export function validateIncoming(
  existing: { date: string; grossPublic: number }[],
  incoming: { date: string; domestic: number; external: number; imf: number; grossPublic: number; unit: string },
): { accept: boolean; kind: "new" | "revision" | "duplicate" | "rejected"; issues: ValidationIssue[] } {
  const issues: ValidationIssue[] = [];
  if (incoming.unit !== "Billion PKR") issues.push({ severity: "error", check: "unit", message: `unit "${incoming.unit}", expected "Billion PKR"` });
  if (!/^\d{4}-(03-31|06-30|09-30|12-31)$/.test(incoming.date)) issues.push({ severity: "error", check: "reporting-period", message: `${incoming.date} is not a quarter end` });
  for (const [k, v] of Object.entries({ domestic: incoming.domestic, external: incoming.external, imf: incoming.imf, grossPublic: incoming.grossPublic })) {
    if (!(typeof v === "number" && Number.isFinite(v) && v > 0 && v < 1_000_000)) issues.push({ severity: "error", check: "value-range", message: `${k} = ${v}` });
  }
  if (!issues.length && Math.abs(incoming.domestic + incoming.external + incoming.imf - incoming.grossPublic) > SBP_IDENTITY_TOLERANCE) {
    issues.push({ severity: "error", check: "sbp-identity", message: "components do not sum to gross public debt" });
  }
  if (issues.some((i) => i.severity === "error")) return { accept: false, kind: "rejected", issues };
  const prior = existing.find((e) => e.date === incoming.date);
  if (prior && Math.abs(prior.grossPublic - incoming.grossPublic) < 1e-9) return { accept: false, kind: "duplicate", issues };
  const last = existing[existing.length - 1];
  if (!prior && last && Math.abs(incoming.grossPublic / last.grossPublic - 1) > UNUSUAL_QUARTERLY_CHANGE) {
    issues.push({ severity: "warning", check: "unusual-change", message: `gross public debt ${(100 * (incoming.grossPublic / last.grossPublic - 1)).toFixed(1)}% from the previous quarter: review before publishing` });
  }
  return { accept: true, kind: prior ? "revision" : "new", issues };
}
