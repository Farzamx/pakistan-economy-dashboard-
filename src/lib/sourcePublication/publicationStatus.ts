// Publication-versus-ingestion classification and alert rules (Phase 6). Pure: no I/O, the clock is an argument.
//
// Four situations must never be confused:
//   awaiting-publication    the source has not published the expected period yet. Normal; never an alert by itself.
//   published-not-ingested  the source has published a period the ledger does not hold, and ingestion is not failing.
//   ingestion-failed        the source has published it and PEIC's ingestion attempts are failing.
//   source-unavailable      PEIC's checks cannot reach the source (or the key is rejected).
// plus two honest residuals: "current" (the ledger holds everything the source has published and nothing newer is due) and
// "unknown" (no recent, usable source evidence: PEIC does not know what the source has published).
//
// Evidence rules:
//   - A published period, once observed, stays true: a later failed check does not make it un-published. So a gap
//     (source period > ledger period) is reported whatever the age of the evidence.
//   - "Nothing newer has been published" is a claim about NOW, so it needs a recent successful check
//     (SOURCE_EVIDENCE_MAX_AGE_HOURS). Without one the answer is unknown or source-unavailable, never "awaiting".

import type { FreshnessState } from "@/lib/freshness/freshnessEngine";
import type { SourceCheckOutcome } from "@/lib/sourcePublication/sbpMeta";

export const SOURCE_EVIDENCE_MAX_AGE_HOURS = 48;
/** How long a published period may stay un-ingested before an alert opens, and before it becomes critical. */
export const GAP_ALERT_AFTER_HOURS = 12;
export const GAP_CRITICAL_AFTER_HOURS = 72;
/** Consecutive failed ingestion attempts (source_health_log) before ingestion counts as failing for alerting. */
export const INGESTION_FAILURE_ALERT_THRESHOLD = 3;
/** Source unreachable for longer than this (with the latest check itself failing) opens an alert; critical after the second. */
export const SOURCE_UNAVAILABLE_ALERT_AFTER_HOURS = 48;
export const SOURCE_UNAVAILABLE_CRITICAL_AFTER_HOURS = 7 * 24;
/** Re-notify an alert that is still open after this long (same interval as the ingestion watchdog's reminders). */
export const PUBLICATION_ALERT_REMINDER_HOURS = 72;

export type PublicationStatus = "current" | "awaiting-publication" | "published-not-ingested" | "ingestion-failed" | "source-unavailable" | "unknown";

/** One row of source_publication_status, camel-cased. */
export interface PublicationRecord {
  indicatorKey: string;
  sourceName: string;
  sourceSeriesKey: string;
  publishedPeriod: string | null;
  sourceRefreshedOn: string | null;
  evidenceMethod: "meta" | "data" | null;
  publishedPeriodFirstSeenAt: string | null;
  lastCheckedAt: string;
  lastCheckOutcome: SourceCheckOutcome;
  lastCheckError: string | null;
  lastSuccessfulCheckAt: string | null;
  consecutiveCheckFailures: number;
}

/** Ingestion attempts as summarised from source_health_log. */
export interface IngestionHealthInput {
  consecutiveFailures: number;
  lastError: string | null;
  lastSucceededAt?: string | null;
}

export interface PublicationClassification {
  status: PublicationStatus;
  publishedPeriod: string | null;
  ingestedPeriod: string | null;
  /** The source has published a period the ledger does not hold. */
  gap: boolean;
  /** Awaiting publication, but past the series' tolerance: the SOURCE is late (not a PEIC failure). */
  sourceOverdue: boolean;
  /** A successful source check inside SOURCE_EVIDENCE_MAX_AGE_HOURS. */
  evidenceFresh: boolean;
  detail: string;
}

function hoursSince(iso: string | null | undefined, now: Date): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? (now.getTime() - t) / 3_600_000 : null;
}

const SOURCE_FAILURE_OUTCOMES: ReadonlySet<SourceCheckOutcome> = new Set(["source-unavailable", "credentials-rejected"]);

/**
 * @param engineState the freshness engine's verdict for the LEDGER's latest period, computed without source evidence
 *   (current = the next period has not ended; awaiting-release = ended, not yet due; delayed-release/stale = past due).
 */
export function classifyPublication(input: {
  record: PublicationRecord | undefined;
  ingestedPeriod: string | null;
  ingestion: IngestionHealthInput | undefined;
  engineState: FreshnessState | null;
  now: Date;
}): PublicationClassification {
  const { record, ingestedPeriod, ingestion, engineState, now } = input;
  const base = { publishedPeriod: record?.publishedPeriod ?? null, ingestedPeriod, gap: false, sourceOverdue: false };
  if (!record) {
    return { ...base, status: "unknown", evidenceFresh: false, detail: "no source check has been recorded for this series yet" };
  }
  const sinceSuccess = hoursSince(record.lastSuccessfulCheckAt, now);
  const evidenceFresh = sinceSuccess !== null && sinceSuccess <= SOURCE_EVIDENCE_MAX_AGE_HOURS;
  const published = record.publishedPeriod;

  if (published && (!ingestedPeriod || ingestedPeriod < published)) {
    const failing = (ingestion?.consecutiveFailures ?? 0) > 0;
    return {
      ...base,
      gap: true,
      evidenceFresh,
      status: failing ? "ingestion-failed" : "published-not-ingested",
      detail: failing
        ? `the source published ${published}; the ledger holds ${ingestedPeriod ?? "nothing"} and the last ${ingestion!.consecutiveFailures} ingestion attempt(s) failed${ingestion!.lastError ? `: ${ingestion!.lastError}` : ""}`
        : `the source published ${published} (first seen ${record.publishedPeriodFirstSeenAt ?? "unknown"}); the ledger holds ${ingestedPeriod ?? "nothing"}`,
    };
  }

  if (!evidenceFresh) {
    if (SOURCE_FAILURE_OUTCOMES.has(record.lastCheckOutcome)) {
      return { ...base, status: "source-unavailable", evidenceFresh, detail: `the source could not be checked: ${record.lastCheckError ?? record.lastCheckOutcome} (${record.consecutiveCheckFailures} consecutive failed check(s))` };
    }
    const why = record.lastCheckOutcome === "ok" ? `the last successful source check is older than ${SOURCE_EVIDENCE_MAX_AGE_HOURS} h` : `the source's metadata was not usable: ${record.lastCheckError ?? record.lastCheckOutcome}`;
    return { ...base, status: "unknown", evidenceFresh, detail: why };
  }

  const ahead = published && ingestedPeriod && ingestedPeriod > published ? ` (the ledger's ${ingestedPeriod} is newer than the source metadata)` : "";
  if (engineState === "current" || engineState === "market-closed" || engineState === null) {
    return { ...base, status: "current", evidenceFresh, detail: `the ledger holds the latest published period ${published ?? ingestedPeriod ?? "—"}${ahead}` };
  }
  const overdue = engineState === "stale";
  return {
    ...base,
    status: "awaiting-publication",
    sourceOverdue: overdue,
    evidenceFresh,
    detail: `the source has not published a period after ${published}${ahead}${overdue ? "; it is past the series' normal publication tolerance" : engineState === "delayed-release" ? "; it is past its usual date but within tolerance" : ""}`,
  };
}

// ── Alerts ────────────────────────────────────────────────────────────────────────────────────────────────────────────

export type PublicationAlertCondition = "published-not-ingested" | "ingestion-failing" | "source-unavailable" | "publication-overdue";
export type PublicationAlertSeverity = "warning" | "critical";

export interface ActivePublicationAlert {
  indicatorKey: string;
  condition: PublicationAlertCondition;
  severity: PublicationAlertSeverity;
  detail: string;
}

export interface AlertEvaluationInput {
  indicatorKey: string;
  classification: PublicationClassification;
  record: PublicationRecord | undefined;
  ingestion: IngestionHealthInput | undefined;
}

/**
 * The alert conditions active now. Based on source evidence only: an un-published period never alerts by itself.
 *   published-not-ingested  gap older than GAP_ALERT_AFTER_HOURS (critical after GAP_CRITICAL_AFTER_HOURS)
 *   ingestion-failing       gap with >= INGESTION_FAILURE_ALERT_THRESHOLD consecutive failed attempts (critical)
 *   source-unavailable      the latest check failed and the last success is older than SOURCE_UNAVAILABLE_ALERT_AFTER_HOURS.
 *                           A runner that simply stopped running produces NO check rows and therefore no alert here: that
 *                           case belongs to the ingestion watchdog (sbp-local-ingestion dead-man's switch), not to this.
 *   publication-overdue     awaiting publication beyond the series' tolerance (the source is late), warning only
 */
export function evaluatePublicationAlerts(rows: AlertEvaluationInput[], now: Date): ActivePublicationAlert[] {
  const out: ActivePublicationAlert[] = [];
  for (const { indicatorKey, classification: c, record, ingestion } of rows) {
    if (c.gap && record) {
      const failures = ingestion?.consecutiveFailures ?? 0;
      if (failures >= INGESTION_FAILURE_ALERT_THRESHOLD) {
        out.push({ indicatorKey, condition: "ingestion-failing", severity: "critical", detail: c.detail });
      } else {
        const age = hoursSince(record.publishedPeriodFirstSeenAt ?? record.lastSuccessfulCheckAt, now);
        if (age !== null && age >= GAP_ALERT_AFTER_HOURS) {
          out.push({ indicatorKey, condition: "published-not-ingested", severity: age >= GAP_CRITICAL_AFTER_HOURS ? "critical" : "warning", detail: `${c.detail}; un-ingested for ${Math.floor(age)} h` });
        }
      }
    }
    if (record && SOURCE_FAILURE_OUTCOMES.has(record.lastCheckOutcome)) {
      const sinceSuccess = hoursSince(record.lastSuccessfulCheckAt, now);
      const sinceCheck = hoursSince(record.lastCheckedAt, now);
      const checksStillRunning = sinceCheck !== null && sinceCheck <= SOURCE_EVIDENCE_MAX_AGE_HOURS;
      const keyRejected = record.lastCheckOutcome === "credentials-rejected";
      // A series never checked successfully has no "unreachable since": one transient 403 on a newly added series must not
      // page anyone, so it needs a run of failed checks first. A rejected API key never heals on its own: alert at once.
      const unreachableFor = sinceSuccess ?? (record.consecutiveCheckFailures >= INGESTION_FAILURE_ALERT_THRESHOLD ? Infinity : 0);
      if (checksStillRunning && (keyRejected || unreachableFor >= SOURCE_UNAVAILABLE_ALERT_AFTER_HOURS)) {
        const critical = keyRejected || unreachableFor >= SOURCE_UNAVAILABLE_CRITICAL_AFTER_HOURS;
        out.push({ indicatorKey, condition: "source-unavailable", severity: critical ? "critical" : "warning", detail: `${record.lastCheckError ?? record.lastCheckOutcome}; last successful check ${record.lastSuccessfulCheckAt ?? "never"}` });
      }
    }
    if (c.status === "awaiting-publication" && c.sourceOverdue) {
      out.push({ indicatorKey, condition: "publication-overdue", severity: "warning", detail: c.detail });
    }
  }
  return out;
}

/** An open alert as returned by reconcile_source_publication_alerts. */
export interface OpenPublicationAlert {
  id: string;
  indicatorKey: string;
  condition: PublicationAlertCondition;
  severity: PublicationAlertSeverity;
  detail: string;
  openedAt: string;
  lastNotifiedAt: string | null;
  notifyCount: number;
  isNew: boolean;
  escalated: boolean;
}

/** Which open alerts to e-mail now: new, escalated, never notified, or not notified for PUBLICATION_ALERT_REMINDER_HOURS. */
export function alertsToNotify(open: OpenPublicationAlert[], now: Date): OpenPublicationAlert[] {
  return open.filter((a) => {
    if (a.isNew || a.escalated || !a.lastNotifiedAt) return true;
    const since = hoursSince(a.lastNotifiedAt, now);
    // Fails closed: an unparseable timestamp is not a reason to e-mail every day.
    return since !== null && since >= PUBLICATION_ALERT_REMINDER_HOURS - 1;
  });
}
