// Publication-vs-ingestion alerting (Phase 6), run by the existing ingestion-watchdog Vercel cron (09:00 and 21:00 UTC).
//
// Cloud-side on purpose: it only READS what the SBP runner recorded (source_publication_status), the ledger and
// source_health_log — it never contacts SBP — so it keeps working when the runner host is down. (A host that stopped
// running is the ingestion watchdog's dead-man's switch, not this: evaluatePublicationAlerts never alerts on the mere
// absence of checks.)
//
// Lifecycle (migration 0066): evaluate the active conditions -> reconcile (open new / refresh continuing / resolve cleared,
// one open alert per indicator+condition) -> e-mail ONE digest containing only alerts that are new, escalated, or due a
// reminder (72 h) -> mark exactly those as notified, only if the e-mail was accepted. A failed send is retried on the next run.
//
// Safe before the migration is applied: a missing registry logs "skipped" and does nothing else.

import type { SupabaseClient } from "@supabase/supabase-js";
import { logCronRun } from "@/lib/cronLogging";
import { getCanonicalFreshnessSummary } from "@/lib/data/sbpCanonicalStore";
import { sendEmail, type SendEmailResult } from "@/lib/email/resend";
import { getSourceHealthSummary, type SourceHealthRecord } from "@/lib/economicCalendar/sourceHealthTracker";
import { getAlertRecipient } from "@/lib/ingestionWatchdog";
import { createPublicDataClient } from "@/lib/supabase/publicDataClient";
import {
  alertsToNotify,
  classifyPublication,
  evaluatePublicationAlerts,
  type OpenPublicationAlert,
  type PublicationRecord,
} from "@/lib/sourcePublication/publicationStatus";
import { getPublicationRecords, markPublicationAlertsNotified, reconcilePublicationAlerts } from "@/lib/sourcePublication/registryStore";
import { ledgerEngineState, SBP_SOURCE_NAME } from "@/lib/sourcePublication/sbpRunPlan";

export const PUBLICATION_ALERTS_JOB_NAME = "sbp-publication-alerts";

export interface PublicationAlertDeps {
  client: SupabaseClient;
  secret: string | undefined;
  recipient: string | undefined;
  now: Date;
  getLedgerSummary: () => Promise<{ indicatorKey: string; latestObservationPeriod: string }[]>;
  getSourceHealth: () => Promise<SourceHealthRecord[]>;
  send: (params: { to: string; subject: string; text: string; html: string }, idempotencyKey: string) => Promise<SendEmailResult>;
  log: (status: "success" | "failure" | "skipped", detail: string) => Promise<void>;
}

export interface PublicationAlertRunResult {
  status: "success" | "failure" | "skipped";
  detail: string;
  open: OpenPublicationAlert[];
  notified: OpenPublicationAlert[];
}

/** The source_health_log series slug for a ledger key ("sbp:cpiInflation" -> "cpiInflation"). */
export function seriesSlugFor(indicatorKey: string): string {
  return indicatorKey.startsWith("sbp:") ? indicatorKey.slice(4) : indicatorKey;
}

const CONDITION_TITLE: Record<OpenPublicationAlert["condition"], string> = {
  "ingestion-failing": "SBP published, PEIC ingestion failing",
  "published-not-ingested": "SBP published, not yet in PEIC",
  "source-unavailable": "SBP source unavailable to the runner",
  "publication-overdue": "SBP publication overdue (source late, not a PEIC failure)",
};

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** One digest e-mail. Contains no URLs and no credentials: indicator keys, periods, timestamps and error summaries only. */
export function buildPublicationAlertEmail(alerts: OpenPublicationAlert[]): { subject: string; text: string; html: string } {
  const critical = alerts.filter((a) => a.severity === "critical").length;
  const subject = `[PEIC] ${critical > 0 ? "CRITICAL — " : ""}${alerts.length} SBP publication/ingestion alert${alerts.length === 1 ? "" : "s"}`;
  const order: OpenPublicationAlert["condition"][] = ["ingestion-failing", "published-not-ingested", "source-unavailable", "publication-overdue"];
  const lines: string[] = ["SBP publication vs PEIC ingestion — alerts that are new, escalated, or still open after 72 h.", ""];
  const html: string[] = [`<p>SBP publication vs PEIC ingestion — alerts that are new, escalated, or still open after 72 h.</p>`];
  for (const condition of order) {
    const group = alerts.filter((a) => a.condition === condition);
    if (group.length === 0) continue;
    lines.push(`${CONDITION_TITLE[condition]} (${group.length})`);
    html.push(`<h3>${escapeHtml(CONDITION_TITLE[condition])} (${group.length})</h3><ul>`);
    for (const a of group) {
      const tag = a.isNew ? "new" : a.escalated ? "escalated" : `open since ${a.openedAt}`;
      lines.push(`  - [${a.severity}] ${a.indicatorKey} (${tag}): ${a.detail}`);
      html.push(`<li><strong>[${escapeHtml(a.severity)}] ${escapeHtml(a.indicatorKey)}</strong> (${escapeHtml(tag)}): ${escapeHtml(a.detail)}</li>`);
    }
    lines.push("");
    html.push("</ul>");
  }
  lines.push("Details: /admin/system-health → Data Freshness (Publication and Source Check columns). Recovery steps: docs/sbp-easydata-runner.md.");
  html.push("<p>Details: /admin/system-health → Data Freshness (Publication and Source Check columns). Recovery steps: docs/sbp-easydata-runner.md.</p>");
  return { subject, text: lines.join("\n"), html: html.join("\n") };
}

export async function runPublicationAlerts(overrides: Partial<PublicationAlertDeps> = {}): Promise<PublicationAlertRunResult> {
  const startedAt = new Date();
  const deps: PublicationAlertDeps = {
    client: overrides.client ?? createPublicDataClient(),
    secret: "secret" in overrides ? overrides.secret : process.env.NOTIFICATION_WORKER_SECRET,
    recipient: "recipient" in overrides ? overrides.recipient : getAlertRecipient(),
    now: overrides.now ?? new Date(),
    getLedgerSummary: overrides.getLedgerSummary ?? getCanonicalFreshnessSummary,
    getSourceHealth: overrides.getSourceHealth ?? (() => getSourceHealthSummary(168)),
    send: overrides.send ?? ((p, key) => sendEmail(p, key)),
    log: overrides.log ?? ((status, detail) => logCronRun(PUBLICATION_ALERTS_JOB_NAME, startedAt, status, detail)),
  };
  const finish = async (status: PublicationAlertRunResult["status"], detail: string, open: OpenPublicationAlert[] = [], notified: OpenPublicationAlert[] = []): Promise<PublicationAlertRunResult> => {
    await deps.log(status, detail);
    return { status, detail, open, notified };
  };

  if (!deps.secret) return finish("skipped", "NOTIFICATION_WORKER_SECRET is not configured");
  const registry = await getPublicationRecords(deps.client, deps.secret);
  if (!registry.available) return finish("skipped", registry.reason);
  const records = registry.value.filter((r) => r.sourceName === SBP_SOURCE_NAME);
  if (records.length === 0) return finish("skipped", "no source checks recorded yet");

  const [ledger, health] = await Promise.all([deps.getLedgerSummary(), deps.getSourceHealth()]);
  // Without the ledger every series would look un-ingested; evaluating anyway would open false alerts and resolve real ones.
  if (ledger.length === 0) return finish("failure", "ledger summary could not be read — alerts not evaluated");
  const ledgerByKey = new Map(ledger.map((r) => [r.indicatorKey, r.latestObservationPeriod]));
  const healthBySlug = new Map(health.filter((h) => h.sourceName === SBP_SOURCE_NAME).map((h) => [h.seriesSlug, h]));

  const inputs = records.map((record: PublicationRecord) => {
    const ingestedPeriod = ledgerByKey.get(record.indicatorKey) ?? null;
    const ingestion = healthBySlug.get(seriesSlugFor(record.indicatorKey));
    const classification = classifyPublication({ record, ingestedPeriod, ingestion, engineState: ledgerEngineState(record.indicatorKey, ingestedPeriod, deps.now), now: deps.now });
    return { indicatorKey: record.indicatorKey, classification, record, ingestion };
  });
  const active = evaluatePublicationAlerts(inputs, deps.now);

  const reconciled = await reconcilePublicationAlerts(deps.client, deps.secret, records.map((r) => r.indicatorKey), active);
  if (!reconciled.available) return finish("skipped", reconciled.reason);
  const open = reconciled.value;
  const due = alertsToNotify(open, deps.now);
  const summary = `${records.length} series evaluated | ${open.length} open alert(s) | ${open.filter((a) => a.isNew).length} new`;

  if (due.length === 0) return finish("success", `${summary} | nothing to notify`, open, []);
  if (!deps.recipient) return finish("success", `${summary} | ${due.length} due but no alert recipient is configured`, open, []);

  const email = buildPublicationAlertEmail(due);
  const key = `${PUBLICATION_ALERTS_JOB_NAME}-${due.map((a) => `${a.id}:${a.notifyCount}:${a.severity}`).sort().join(",")}`;
  // Resend idempotency keys are bounded in length; a stable digest of the state keeps retries deduplicated.
  const idempotencyKey = `${PUBLICATION_ALERTS_JOB_NAME}-${await sha256Hex(key)}`;
  const sent = await deps.send({ to: deps.recipient, ...email }, idempotencyKey);
  if (!sent.success) return finish("failure", `${summary} | digest e-mail failed: ${sent.error ?? "unknown"} (will retry next run)`, open, []);
  await markPublicationAlertsNotified(deps.client, deps.secret, due.map((a) => a.id));
  return finish("success", `${summary} | digest sent for ${due.length} alert(s)`, open, due);
}

async function sha256Hex(input: string): Promise<string> {
  const { createHash } = await import("node:crypto");
  return createHash("sha256").update(input).digest("hex").slice(0, 32);
}
