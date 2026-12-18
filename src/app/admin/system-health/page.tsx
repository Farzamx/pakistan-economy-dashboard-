import type { Metadata } from "next";
import { requireAdmin } from "@/lib/adminAccess";
import { getSystemHealthSnapshot } from "@/lib/systemHealth";
import { formatAge, REMINDER_INTERVAL_HOURS } from "@/lib/ingestionWatchdog";
import type { IngestionDiagnosis, IngestionHealth, IngestionMonitorJob } from "@/lib/ingestionWatchdog";
import type { CronRunRecord } from "@/lib/cronLogging";
import type { CanonicalFreshnessStatus, SeriesSourceRanking, Recommendation, SyncTriggerRecord } from "@/lib/systemHealth";
import type { PublicationStatus } from "@/lib/sourcePublication/publicationStatus";
import { RUN_OUTCOME_LABEL, RUN_OUTCOME_ORDER, summarizeRunDetail, type RunOutcomeCategory } from "@/lib/economicCalendar/automation/runOutcomeSummary";

// Internal operational diagnostics — NOT a public page (Production
// Reliability & Institutional Upgrade, Part 11). Gated by requireAdmin()
// (src/lib/adminAccess.ts): a signed-in user whose email is CONFIRMED and
// whose Supabase user id equals the server-side ADMIN_USER_ID. A guest is
// sent to login; anyone else gets the ordinary 404 (so the page's existence
// isn't advertised), and it fails closed if ADMIN_USER_ID is unset.
// robots noindex is a secondary, best-effort signal only — the real gate is
// the auth check below.
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

const STATUS_DOT: Record<string, string> = {
  ok: "bg-emerald-400",
  degraded: "bg-amber-400",
  down: "bg-rose-400",
  unknown: "bg-slate-400",
  overdue: "bg-amber-400",
  "never-run": "bg-rose-400",
};

const FRESHNESS_DOT: Record<CanonicalFreshnessStatus, string> = {
  fresh: "bg-emerald-400",
  "awaiting-publication": "bg-sky-400",
  delayed: "bg-amber-400",
  stale: "bg-rose-400",
  "source-unavailable": "bg-rose-400",
  "validation-failed": "bg-rose-400",
  "never-ingested": "bg-slate-400",
  "ledger-unreadable": "bg-slate-400",
};

const FRESHNESS_LABEL: Record<CanonicalFreshnessStatus, string> = {
  fresh: "Fresh",
  "awaiting-publication": "Awaiting publication",
  delayed: "Delayed",
  stale: "Stale",
  "source-unavailable": "Source unavailable",
  "validation-failed": "Validation failure",
  "never-ingested": "Never ingested",
  "ledger-unreadable": "Ledger unreadable",
};

// Phase 6: source publication vs PEIC ingestion. Gap states are amber/red; "awaiting" is the normal, blue state.
const PUBLICATION_DOT: Record<PublicationStatus, string> = {
  current: "bg-emerald-400",
  "awaiting-publication": "bg-sky-400",
  "published-not-ingested": "bg-amber-400",
  "ingestion-failed": "bg-rose-400",
  "source-unavailable": "bg-rose-400",
  unknown: "bg-slate-400",
};

const PUBLICATION_LABEL: Record<PublicationStatus, string> = {
  current: "Current",
  "awaiting-publication": "Awaiting publication",
  "published-not-ingested": "Published, not ingested",
  "ingestion-failed": "Ingestion failed",
  "source-unavailable": "Source unavailable",
  unknown: "Unknown",
};

const SEVERITY_COLOR: Record<Recommendation["severity"], string> = {
  critical: "border-rose-500/40 bg-rose-950/30",
  warning: "border-amber-500/40 bg-amber-950/30",
  info: "border-sky-500/40 bg-sky-950/30",
};

const SEVERITY_TAG: Record<Recommendation["severity"], string> = {
  critical: "text-rose-400",
  warning: "text-amber-400",
  info: "text-sky-400",
};

function fmt(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-US", { timeZone: "Asia/Karachi", dateStyle: "medium", timeStyle: "short" }) + " PKT";
}

function fmtMs(ms: number | null): string {
  if (ms === null) return "—";
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.round(ms)}ms`;
}

/**
 * Production Readiness Audit (Phase 6A.3) finding: a run where SOME
 * indicators fail (e.g. "18 unchanged | 0 updated | 3 failed") still logs
 * overall status "success" (see scripts/ingestSbp.ts — one bad indicator
 * must never abort the others, so the JOB itself did succeed). But a green
 * dot next to that run, with the failure count buried inside a detail
 * string, is exactly the "misleading healthy status" this audit warned
 * against. This parses the "N failed" count back out of that same detail
 * string (no schema change) purely to pick the dot color — it never
 * changes the underlying status value.
 */
function hasReportedFailures(detail: string | null): boolean {
  if (!detail) return false;
  const match = detail.match(/(\d+)\s+failed/);
  return !!match && Number(match[1]) > 0;
}

const OUTCOME_CHIP: Record<RunOutcomeCategory, string> = {
  released: "bg-emerald-500/15 text-emerald-300",
  no_new_release: "bg-white/5 text-slate-400",
  duplicate_refused: "bg-sky-500/15 text-sky-300",
  source_rejected: "bg-rose-500/15 text-rose-300",
  lock_contention: "bg-amber-500/15 text-amber-300",
  database_timeout: "bg-rose-500/15 text-rose-300",
  unexpected_failure: "bg-rose-500/25 text-rose-200",
};

/**
 * Patch v3: the sync-pipeline release steps tag each series with its outcome (syncStepStatus.ts). This shows those tags as
 * labelled counts so a run reads as "released / no new release / duplicate refused / invalid-stale-future source / lock
 * contention / database timeout / failure" instead of one success-or-failure dot. Renders nothing for other jobs.
 */
function RunOutcomeChips({ detail }: { detail: string | null }) {
  const counts = summarizeRunDetail(detail);
  const present = RUN_OUTCOME_ORDER.filter((c) => (counts[c] ?? 0) > 0);
  if (present.length === 0) return null;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {present.map((c) => (
        <span key={c} className={`rounded-full px-1.5 py-0.5 text-[11px] ${OUTCOME_CHIP[c]}`}>
          {RUN_OUTCOME_LABEL[c]} × {counts[c]}
        </span>
      ))}
    </span>
  );
}

function rankBadge(rank: number): string {
  if (rank === 1) return "text-emerald-400 font-bold";
  if (rank === 2) return "text-sky-400";
  return "text-slate-400";
}

/**
 * Phase 8.10E: presentation copy for each monitored ingestion job, keyed by
 * ingestionJobName. Kept here (not on IngestionMonitorJob itself) because
 * this prose is UI-specific — ingestionWatchdog.ts stays a pure,
 * provider-agnostic evaluator with no display concerns. A job without an
 * entry here still renders (see ingestionJobCopy's fallback below) so
 * adding a new job to MONITORED_INGESTION_JOBS can never break this page —
 * it just gets a generic card until dedicated copy is added.
 */
const INGESTION_JOB_COPY: Record<string, { title: string; description: string }> = {
  "sbp-local-ingestion": {
    title: "SBP Ingestion Watchdog",
    description: "Whether the ingestion job is still completing — deliberately not a statement about whether SBP has published newer data. A run that finds nothing new is healthy: it means the pipeline worked and there was nothing to fetch. Ingestion runs outside this application, so without this check a stopped runner is invisible.",
  },
  "worldbank-gdp-growth-ingestion": {
    title: "World Bank GDP-growth Ingestion Watchdog",
    description: "Same dead-man's-switch concept as SBP's, for the World Bank GDP-growth pilot (Pakistan/India/Bangladesh only — population and sector composition are not ingested/monitored). Runs weekly, not daily, so a longer alert threshold applies; an unchanged run is healthy for the same reason it is for SBP.",
  },
  "netliquidreserves-ingestion": {
    title: "Net Liquid FX Reserves Ingestion Watchdog",
    description: "Same dead-man's-switch concept as SBP's and World Bank's, for the Net Liquid FX Reserves weekly ingestion (Phase 8.10B–8.10D). Runs weekly, not daily, so a longer alert threshold applies. Reflects only whether the ingestion job is still completing, not whether SBP has published a newer reserves figure.",
  },
  "fred-monthly-ingestion": {
    title: "FRED Monthly Ingestion Watchdog",
    description: "Same dead-man's-switch concept as the others, for the FRED monthly canonicalization pilot (fred:fedFunds, fred:usCpiInflation only — Phase 8.12–8.14; native-daily FRED series are not ingested or monitored). Runs weekly, not daily, so a longer alert threshold applies. Reflects only whether the ingestion job is still completing, not whether FRED has published a newer monthly figure.",
  },
  "yahoo-gold-monthly-ingestion": {
    title: "Yahoo Gold Monthly Ingestion Watchdog",
    description: "Same dead-man's-switch concept as the others, for the Yahoo Gold Monthly canonicalization pilot (yahoo:goldMonthly only — Phase 8.15–8.18; Silver, DXY, and Market FX are not ingested or monitored). Runs monthly, on a genuinely monthly schedule (not weekly), so a longer alert threshold applies than any other monitored job. Reflects only whether the ingestion job is still completing, not whether Yahoo has published a newer monthly close.",
  },
  "pbs-cpi-groups-ingestion": {
    title: "PBS CPI group ingestion",
    description: "Dead-man's-switch for the PBS CPI group ingestion (Phase F.2f), plus its run diagnosis: why the latest run failed, the last run that changed data and the last run that reached PBS. Run history is restricted, so this page — not `npm run check:cpistatus` — is where it is read. Whether the LEDGER is current against PBS is the status script's job (it reads only public data).",
  },
  "sbp-publication-check": {
    title: "SBP GitHub Runner Watchdog",
    description: "Dead-man's-switch for the GitHub-hosted SBP publication check (Phase 6), monitored separately from the laptop sweep above: only runs recorded by the GitHub runner count. Four checks a day; alerts after 30h without a successful one. Shows \"not-activated\" until the runner is switched on in this environment. When unhealthy, the diagnosis says whether the schedule stopped, runs fail before they can log (for example a wrong worker secret), or SBP refuses the key or the requests.",
  },
  // Keyed by watchdogJobName: these two jobs share an ingestionJobName with the cards above (18 Dec 2026).
  "sbp-ingestion-completeness-watchdog": {
    title: "SBP Sweep — Complete Runs",
    description: "Age of the last laptop sweep in which EVERY series succeeded. A sweep where only some series fail is still logged as a success, so the card above stays healthy; this one alerts when no complete sweep has run for 48h (two daily runs). Runs listed here are complete ones; the diagnosis names the series that keep failing.",
  },
  "sbp-github-runner-completeness-watchdog": {
    title: "SBP GitHub Runner — Complete Runs",
    description: "Age of the last GitHub publication check in which EVERY selected check succeeded. Alerts after 30h (about five runs) without one, so an occasional SBP refusal does not alert but a persistent one does. Runs listed here are complete ones; the diagnosis names the series that keep failing.",
  },
};

function ingestionJobCopy(job: IngestionMonitorJob): { title: string; description: string } {
  return (
    INGESTION_JOB_COPY[job.watchdogJobName] ??
    INGESTION_JOB_COPY[job.ingestionJobName] ?? {
      title: `${job.label} Watchdog`,
      description: `Dead-man's-switch for ${job.label} — runs roughly every ${job.expectedIntervalHours}h; alerts if no successful run in ${job.staleAfterHours}h. Reflects ingestion completion only, not data freshness.`,
    }
  );
}

/**
 * Renders one monitored ingestion job's dead-man's-switch state (Phase 8.6:
 * ingestionWatchdog.ts's generic evaluator; Phase 8.7: this component so
 * SBP and World Bank render through identical markup instead of two copies
 * of the same JSX). Purely presentational — every value displayed
 * (state/lastSuccessAt/ageMs/expectedCadenceHours/staleAfterHours/
 * alertAlreadySent) comes straight from the already-computed
 * `IngestionHealth` passed in; this component performs no health
 * evaluation, no threshold math, and no data fetch of its own.
 */
function IngestionHealthCard({ title, description, health, diagnosis = null, recentRuns = [] }: { title: string; description: string; health: IngestionHealth; diagnosis?: IngestionDiagnosis | null; recentRuns?: CronRunRecord[] }) {
  return (
    <section>
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="mt-1 text-xs text-slate-500">{description}</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-white/10 px-4 py-3">
          <div className="text-xs uppercase tracking-wide text-slate-500">State</div>
          <div className="mt-1 inline-flex items-center gap-1.5 text-sm font-medium">
            <span className={`h-2 w-2 rounded-full ${STATUS_DOT[health.state === "healthy" ? "ok" : health.state === "stale" ? "overdue" : health.state === "not-activated" || health.state === "activating" ? "unknown" : "never-run"]}`} />
            {health.state}
          </div>
        </div>
        <div className="rounded-xl border border-white/10 px-4 py-3">
          <div className="text-xs uppercase tracking-wide text-slate-500">Last successful run</div>
          <div className="mt-1 text-sm font-medium">
            {health.lastSuccessAt ? new Date(health.lastSuccessAt).toISOString().replace("T", " ").slice(0, 19) + "Z" : "never"}
          </div>
        </div>
        <div className="rounded-xl border border-white/10 px-4 py-3">
          <div className="text-xs uppercase tracking-wide text-slate-500">Age</div>
          <div className="mt-1 text-sm font-medium">{formatAge(health.ageMs)}</div>
        </div>
        <div className="rounded-xl border border-white/10 px-4 py-3">
          <div className="text-xs uppercase tracking-wide text-slate-500">Expected cadence</div>
          <div className="mt-1 text-sm font-medium">
            every {health.expectedCadenceHours}h
            <span className="text-slate-500"> · alerts after {health.staleAfterHours}h</span>
          </div>
        </div>
      </div>
      <p className="mt-2 text-xs text-slate-500">
        {health.state === "healthy"
          ? "No alert condition."
          : health.state === "not-activated"
            ? "Not activated in this environment yet: monitored and recorded, never alerted."
            : health.state === "activating"
              ? `Activated recently: no alert until ${health.staleAfterHours}h after activation without a successful run.`
              : health.alertAlreadySent
            ? `An alert has already been sent for this failure; a reminder is sent every ${REMINDER_INTERVAL_HOURS}h until ingestion recovers.`
            : "No alert has been sent yet for this failure."}
      </p>
      {diagnosis && diagnosis.lines.length > 0 && (
        <div className="mt-3 rounded-xl border border-white/10 px-4 py-3">
          <div className="text-xs uppercase tracking-wide text-slate-500">
            Run diagnosis <span className="normal-case tracking-normal text-slate-600">({diagnosis.summary})</span>
          </div>
          <ul className="mt-1 space-y-0.5 text-sm text-slate-300">
            {diagnosis.lines.map((l, i) => <li key={i}>{l}</li>)}
          </ul>
        </div>
      )}
      {recentRuns.length > 0 && (
        <div className="mt-3 overflow-x-auto rounded-xl border border-white/10">
          <table className="w-full text-left text-xs">
            <caption className="px-4 pt-2 text-left text-xs uppercase tracking-wide text-slate-500">Latest ingestion runs (newest first)</caption>
            <thead className="text-slate-500">
              <tr>
                <th className="px-4 py-1.5 font-medium">Finished (UTC)</th>
                <th className="px-4 py-1.5 font-medium">Status</th>
                <th className="px-4 py-1.5 font-medium">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {recentRuns.map((r, i) => (
                <tr key={`${r.finishedAt}-${i}`}>
                  <td className="whitespace-nowrap px-4 py-1.5 tabular-nums text-slate-300">{Number.isFinite(Date.parse(r.finishedAt)) ? new Date(r.finishedAt).toISOString().replace("T", " ").slice(0, 19) + "Z" : r.finishedAt}</td>
                  <td className="px-4 py-1.5 text-slate-300">{r.status}</td>
                  <td className="px-4 py-1.5 text-slate-400">{r.detail ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default async function SystemHealthPage() {
  await requireAdmin("/admin/system-health");

  const snapshot = await getSystemHealthSnapshot();

  return (
    <main className="min-h-screen bg-[#05060f] px-6 py-10 text-white sm:px-10">
      <div className="mx-auto max-w-5xl space-y-10">
        <div>
          <h1 className="text-2xl font-bold">System Health</h1>
          <p className="mt-1 text-sm text-slate-400">
            Internal diagnostics — generated {fmt(snapshot.generatedAt)}. Not linked from anywhere public.
          </p>
        </div>

        {/* ── Recommendations ────────────────────────────────────────────── */}
        {snapshot.recommendations.length > 0 && (
          <section>
            <h2 className="text-lg font-semibold">Recommendations</h2>
            <p className="mt-1 text-xs text-slate-500">Deterministic rules engine — every insight is derived from measured historical data, no AI invention.</p>
            <div className="mt-3 space-y-2">
              {snapshot.recommendations.map((r, i) => (
                <div key={i} className={`rounded-xl border p-3 ${SEVERITY_COLOR[r.severity]}`}>
                  <div className="flex items-start gap-2">
                    <span className={`mt-0.5 text-[11px] font-semibold uppercase ${SEVERITY_TAG[r.severity]}`}>{r.severity}</span>
                    <div>
                      <p className="text-sm text-white">{r.message}</p>
                      <p className="mt-0.5 text-[12px] text-slate-400">{r.evidence}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* ── Data Sources ───────────────────────────────────────────────── */}
        <section>
          <h2 className="text-lg font-semibold">Data Sources &amp; Infrastructure</h2>
          <p className="mt-1 text-xs text-slate-500">Each row is a real, just-executed check against the live dependency, with measured response time — not a cached/historical record.</p>
          <div className="mt-3 overflow-x-auto rounded-xl border border-white/10">
            <table className="w-full text-left text-sm">
              <thead className="bg-white/[0.03] text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-2">Source</th>
                  <th className="px-4 py-2">Status</th>
                  <th className="px-4 py-2">Detail</th>
                  <th className="px-4 py-2">Response Time</th>
                  <th className="px-4 py-2">Latest Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {snapshot.dataSources.map((s) => (
                  <tr key={s.name}>
                    <td className="px-4 py-2.5 font-medium">{s.name}</td>
                    <td className="px-4 py-2.5">
                      <span className="inline-flex items-center gap-1.5">
                        <span className={`h-2 w-2 rounded-full ${STATUS_DOT[s.status]}`} />
                        {s.status}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-400">{s.detail}</td>
                    <td className="px-4 py-2.5 text-slate-400">{s.latencyMs >= 0 ? `${s.latencyMs}ms` : "—"}</td>
                    <td className="px-4 py-2.5 text-slate-400">{s.latestDate ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* ── Ingestion Watchdogs (dead-man's switch, one card per monitored job — Phase 8.10E) ── */}
        {snapshot.ingestionHealth.map(({ job, health, diagnosis, recentRuns }) => {
          const copy = ingestionJobCopy(job);
          return <IngestionHealthCard key={job.watchdogJobName} title={copy.title} description={copy.description} health={health} diagnosis={diagnosis} recentRuns={recentRuns} />;
        })}

        {/* ── Data Freshness (Phase 5: same engine as the public badges, plus the operator detail) ──── */}
        <section>
          <h2 className="text-lg font-semibold">Data Freshness</h2>
          <p className="mt-1 text-xs text-slate-500">
            What canonical_observations holds for each SBP series and the headline FX reserves, judged against each series&apos; normal publication lag. <strong>Awaiting</strong> = the source has not yet reached its normal publication date (nothing to do). <strong>Delayed</strong> = past that date, within tolerance. <strong>Stale</strong> = beyond tolerance. <strong>Source unavailable</strong> = the last ingestion attempt failed. EasyData series are written by the local runner (<code>npm run ingest:sbp</code>); FX reserves by the scheduled sync (step 5b) with the local runner as backstop.
          </p>
          <p className="mt-1 text-xs text-slate-500">
            <strong>SBP Published</strong> is what SBP itself says it has published (its <code>/meta</code> &ldquo;Available Upto&rdquo;, or the latest observation its data endpoint served), recorded by the SBP runner. <strong>Publication</strong> compares it with the ledger: <strong>Awaiting publication</strong> = SBP has not published a newer period (normal); <strong>Published, not ingested</strong> = SBP is ahead of the ledger; <strong>Ingestion failed</strong> = SBP is ahead and ingestion attempts are failing; <strong>Source unavailable</strong> = the runner could not reach SBP; <strong>Unknown</strong> = no recent usable source evidence.
          </p>
          <div className="mt-3 overflow-x-auto rounded-xl border border-white/10">
            <table className="w-full text-left text-sm">
              <thead className="bg-white/[0.03] text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-2">Series</th>
                  <th className="px-4 py-2">Status</th>
                  <th className="px-4 py-2">Latest Period</th>
                  <th className="px-4 py-2">SBP Published</th>
                  <th className="px-4 py-2">Publication</th>
                  <th className="px-4 py-2">Next Expected</th>
                  <th className="px-4 py-2">Stale After</th>
                  <th className="px-4 py-2">Last Written</th>
                  <th className="px-4 py-2">Source Check</th>
                  <th className="px-4 py-2">Why</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {snapshot.canonicalSbpFreshness.map((f) => (
                  <tr key={f.indicatorKey}>
                    <td className="px-4 py-2.5 font-medium">
                      {f.indicatorKey}
                      <span className="ml-1 text-xs text-slate-500">({f.frequency})</span>
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                        <span className={`h-2 w-2 rounded-full ${FRESHNESS_DOT[f.status]}`} />
                        {FRESHNESS_LABEL[f.status]}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-400">
                      {f.latestObservationPeriod ?? "—"}
                      {f.ageDays !== null && <span className="ml-1 text-xs text-slate-500">({f.ageDays}d)</span>}
                    </td>
                    <td className="px-4 py-2.5 text-slate-400">
                      {f.publicationRecord?.publishedPeriod ?? "—"}
                      {f.publicationRecord?.evidenceMethod && (
                        <span className="ml-1 text-xs text-slate-500" title={f.publicationRecord.sourceRefreshedOn ? `SBP refreshed the series on ${f.publicationRecord.sourceRefreshedOn}` : undefined}>
                          ({f.publicationRecord.evidenceMethod === "meta" ? "metadata" : "data endpoint"})
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      {f.publication ? (
                        <span className="inline-flex items-center gap-1.5 whitespace-nowrap" title={f.publication.detail}>
                          <span className={`h-2 w-2 rounded-full ${PUBLICATION_DOT[f.publication.status]}`} />
                          {PUBLICATION_LABEL[f.publication.status]}
                          {f.publication.sourceOverdue && <span className="text-xs text-amber-400">(SBP late)</span>}
                        </span>
                      ) : (
                        <span className="text-xs text-slate-500" title={f.publicationUnavailableReason ?? undefined}>not tracked</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-slate-400">{f.freshness?.expectedPeriodOrDate ?? "—"}</td>
                    <td className="px-4 py-2.5 text-slate-400">{f.freshness?.staleAfter ?? "—"}</td>
                    <td className="px-4 py-2.5 text-slate-400 text-xs">{fmt(f.vintage)}</td>
                    <td className="px-4 py-2.5 text-xs text-slate-400">
                      {f.publicationRecord ? (
                        <span title={f.publicationRecord.lastCheckError ?? undefined} className={f.publicationRecord.lastCheckOutcome === "ok" ? "" : "text-rose-400"}>
                          {fmt(f.publicationRecord.lastCheckedAt)} · {f.publicationRecord.lastCheckOutcome}
                          {f.publicationRecord.lastCheckOutcome !== "ok" && <span className="block text-slate-500">last ok {fmt(f.publicationRecord.lastSuccessfulCheckAt)}</span>}
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-xs">
                      {f.publication && (f.publication.status === "published-not-ingested" || f.publication.status === "source-unavailable" || f.publication.status === "unknown") ? (
                        <span className={f.publication.status === "unknown" ? "text-slate-500" : "text-amber-400"}>{f.publication.detail}</span>
                      ) : f.ingestionStatus === "failing" ? (
                        <span className="text-rose-400" title={f.lastIngestionError ?? undefined}>last ingestion attempt failed{f.lastIngestionError ? `: ${f.lastIngestionError}` : ""}</span>
                      ) : (
                        <span className="text-slate-500">{f.freshness?.reason ?? (f.status === "ledger-unreadable" ? "the ledger could not be read" : "no observation ingested")}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* ── Source Health (Phase 3 live data) ─────────────────────────── */}
        <section>
          <h2 className="text-lg font-semibold">Source Health — Last 7 Days</h2>
          <p className="mt-1 text-xs text-slate-500">Per-source attempt outcomes recorded by the sync pipeline (source_health_log). Populates after cron runs.</p>
          {snapshot.sourceHealth.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500">No source health data yet — runs after the first cron execution post-Phase 3 deployment.</p>
          ) : (
            <div className="mt-3 overflow-x-auto rounded-xl border border-white/10">
              <table className="w-full text-left text-sm">
                <thead className="bg-white/[0.03] text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-2">Source</th>
                    <th className="px-4 py-2">Series</th>
                    <th className="px-4 py-2">Success Rate</th>
                    <th className="px-4 py-2">Consec. Failures</th>
                    <th className="px-4 py-2">Last Success</th>
                    <th className="px-4 py-2">Last Obs Date</th>
                    <th className="px-4 py-2">Last Error</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {snapshot.sourceHealth.map((h, i) => (
                    <tr key={i}>
                      <td className="px-4 py-2.5 font-medium">{h.sourceName}</td>
                      <td className="px-4 py-2.5 font-mono text-xs text-slate-400">{h.seriesSlug}</td>
                      <td className="px-4 py-2.5">
                        <span className={h.successRatePct >= 90 ? "text-emerald-400" : h.successRatePct >= 70 ? "text-amber-400" : "text-rose-400"}>
                          {h.successRatePct}%
                        </span>
                        <span className="ml-1 text-slate-500 text-xs">({h.totalAttempts})</span>
                      </td>
                      <td className="px-4 py-2.5">
                        <span className={h.consecutiveFailures >= 3 ? "text-rose-400 font-semibold" : h.consecutiveFailures > 0 ? "text-amber-400" : "text-slate-500"}>
                          {h.consecutiveFailures}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-slate-400 text-xs">{fmt(h.lastSucceededAt)}</td>
                      <td className="px-4 py-2.5 text-slate-400 text-xs">{h.lastObservationDate ?? "—"}</td>
                      <td className="px-4 py-2.5 text-xs text-slate-500 max-w-xs truncate">{h.lastError ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* ── Source Benchmarks (Phase 4) ────────────────────────────────── */}
        <section>
          <h2 className="text-lg font-semibold">Source Benchmarks — Last 30 Days</h2>
          <p className="mt-1 text-xs text-slate-500">Latency percentiles (avg / median / p95), success rate, fallback rate, and observation freshness per source. Computed from source_health_log during sync — not at render time.</p>
          {snapshot.sourceBenchmarks.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500">No benchmark data yet — accumulates after cron runs.</p>
          ) : (
            <div className="mt-3 overflow-x-auto rounded-xl border border-white/10">
              <table className="w-full text-left text-sm">
                <thead className="bg-white/[0.03] text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-2">Source</th>
                    <th className="px-4 py-2">Series</th>
                    <th className="px-4 py-2">Attempts</th>
                    <th className="px-4 py-2">Success</th>
                    <th className="px-4 py-2">Fallbacks</th>
                    <th className="px-4 py-2">Avg Lat</th>
                    <th className="px-4 py-2">Median</th>
                    <th className="px-4 py-2">p95</th>
                    <th className="px-4 py-2">Freshness</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {snapshot.sourceBenchmarks.map((b, i) => (
                    <tr key={i}>
                      <td className="px-4 py-2.5 font-medium text-xs">{b.sourceName}</td>
                      <td className="px-4 py-2.5 font-mono text-xs text-slate-400">{b.seriesSlug}</td>
                      <td className="px-4 py-2.5 text-slate-400">{b.totalAttempts}</td>
                      <td className="px-4 py-2.5">
                        <span className={b.successRatePct >= 90 ? "text-emerald-400" : b.successRatePct >= 70 ? "text-amber-400" : "text-rose-400"}>
                          {b.successRatePct}%
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-slate-400">{b.totalFallbacks > 0 ? <span className="text-amber-400">{b.totalFallbacks}</span> : "0"}</td>
                      <td className="px-4 py-2.5 text-slate-400">{fmtMs(b.avgLatencyMs)}</td>
                      <td className="px-4 py-2.5 text-slate-400">{fmtMs(b.medianLatencyMs)}</td>
                      <td className="px-4 py-2.5 text-slate-400">{fmtMs(b.p95LatencyMs)}</td>
                      <td className="px-4 py-2.5 text-slate-400 text-xs">
                        {b.avgFreshnessDays !== null ? `${b.avgFreshnessDays}d lag` : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* ── Source Rankings (Phase 4) ──────────────────────────────────── */}
        {snapshot.sourceRankings.length > 0 && (
          <section>
            <h2 className="text-lg font-semibold">Source Rankings</h2>
            <p className="mt-1 text-xs text-slate-500">
              Composite score: reliability 50% + latency efficiency 20% + publication lead 30%.
              Ranking updates automatically as data accumulates. Sources with insufficient data show equal weighting defaults.
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {snapshot.sourceRankings.map((sr: SeriesSourceRanking) => (
                <div key={sr.seriesSlug} className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
                  <p className="font-mono text-xs text-slate-400 mb-2">{sr.seriesSlug}</p>
                  <div className="space-y-1.5">
                    {sr.rankings.map((r) => (
                      <div key={r.sourceName} className="flex items-center gap-2 text-xs">
                        <span className={`w-4 text-center font-mono ${rankBadge(r.rank)}`}>#{r.rank}</span>
                        <span className="flex-1 truncate text-slate-300">{r.sourceName}</span>
                        <span className={`${r.reliabilityPct >= 90 ? "text-emerald-400" : "text-amber-400"}`}>{r.reliabilityPct}%</span>
                        {r.avgLatencyMs !== null && <span className="text-slate-500">{fmtMs(r.avgLatencyMs)}</span>}
                        {r.avgLeadHours !== null && r.avgLeadHours > 0 && <span className="text-sky-400">+{r.avgLeadHours}h</span>}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* ── Publication Lead Analysis (Phase 4) ───────────────────────── */}
        {snapshot.publicationLeads.length > 0 && (
          <section>
            <h2 className="text-lg font-semibold">Publication Lead Analysis</h2>
            <p className="mt-1 text-xs text-slate-500">
              Which source had each data period first? Lead is measured vs. the slowest source that also observed the same period.
              Rank #1 = fastest. Requires multiple sources per series to show meaningful comparisons.
            </p>
            <div className="mt-3 overflow-x-auto rounded-xl border border-white/10">
              <table className="w-full text-left text-sm">
                <thead className="bg-white/[0.03] text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-2">Series</th>
                    <th className="px-4 py-2">Obs Period</th>
                    <th className="px-4 py-2">Rank</th>
                    <th className="px-4 py-2">Source</th>
                    <th className="px-4 py-2">First Seen</th>
                    <th className="px-4 py-2">Lead</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {snapshot.publicationLeads.map((l, i) => (
                    <tr key={i}>
                      <td className="px-4 py-2.5 font-mono text-xs text-slate-400">{l.seriesSlug}</td>
                      <td className="px-4 py-2.5 text-slate-400 text-xs">{l.observationDate}</td>
                      <td className={`px-4 py-2.5 font-mono ${rankBadge(l.pubRank)}`}>#{l.pubRank}</td>
                      <td className="px-4 py-2.5 text-xs">{l.sourceName}</td>
                      <td className="px-4 py-2.5 text-slate-400 text-xs">{fmt(l.firstSeenAt)}</td>
                      <td className="px-4 py-2.5 text-xs">
                        {l.leadHoursVsSlowest > 0
                          ? <span className="text-emerald-400">+{l.leadHoursVsSlowest}h</span>
                          : <span className="text-slate-500">baseline</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* ── Sync Trigger History (Phase 4) ─────────────────────────────── */}
        <section>
          <h2 className="text-lg font-semibold">Sync Trigger History</h2>
          <p className="mt-1 text-xs text-slate-500">
            One row per HTTP invocation of the sync endpoint. Scheduler-agnostic: any caller that provides the CRON_SECRET bearer token is logged here with its identity.
          </p>
          {snapshot.syncTriggers.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500">No trigger history yet — populates after the first cron run post-Phase 4 deployment.</p>
          ) : (
            <div className="mt-3 space-y-2">
              {snapshot.syncTriggers.map((t: SyncTriggerRecord) => (
                <div key={t.id} className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="font-medium text-sm capitalize">{t.schedulerName}</span>
                    <span className="text-xs text-slate-400">{fmt(t.triggeredAt)}</span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-4 text-xs text-slate-400">
                    <span>Duration: <span className="text-white">{fmtMs(t.totalDurationMs)}</span></span>
                    <span>Type: <span className="text-white">{t.triggerType}</span></span>
                    <span>Synced: <span className="text-emerald-400">{t.totalSynced}</span></span>
                    {t.totalFailed > 0 && <span>Failed: <span className="text-rose-400">{t.totalFailed}</span></span>}
                    {t.schedulerVersion && <span>Version: <span className="font-mono text-white">{t.schedulerVersion.slice(0, 20)}</span></span>}
                    {t.requestId && <span>ReqID: <span className="font-mono text-white">{t.requestId.slice(0, 12)}</span></span>}
                  </div>
                  {t.jobsSummary.length > 0 && (
                    <details className="mt-2">
                      <summary className="cursor-pointer text-[12px] text-slate-500">Jobs ({t.jobsSummary.length})</summary>
                      <div className="mt-1 space-y-0.5">
                        {t.jobsSummary.map((j, i) => (
                          <div key={i} className="flex items-center gap-2 text-[12px] text-slate-400">
                            <span className={`h-1.5 w-1.5 rounded-full flex-shrink-0 ${j.status === "success" ? "bg-emerald-400" : j.status === "skipped" ? "bg-sky-400" : "bg-rose-400"}`} />
                            <span className="font-mono">{j.jobName}</span>
                            <span className="text-slate-600">·</span>
                            <span>{j.status}</span>
                            <span className="text-slate-600">·</span>
                            <span>{fmtMs(j.durationMs)}</span>
                          </div>
                        ))}
                      </div>
                    </details>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* ── AI Providers ──────────────────────────────────────────────── */}
        <section>
          <h2 className="text-lg font-semibold">AI Providers</h2>
          <p className="mt-1 text-xs text-slate-500">
            Process-local health tracking — reflects only this serverless instance&apos;s recent calls, not a global view.
          </p>
          <div className="mt-3 overflow-x-auto rounded-xl border border-white/10">
            <table className="w-full text-left text-sm">
              <thead className="bg-white/[0.03] text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-2">Provider / Model</th>
                  <th className="px-4 py-2">Attempts</th>
                  <th className="px-4 py-2">Success Rate</th>
                  <th className="px-4 py-2">Avg Latency</th>
                  <th className="px-4 py-2">Consecutive Failures</th>
                  <th className="px-4 py-2">Cooldown</th>
                  <th className="px-4 py-2">Last Failure</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {snapshot.aiProviders.map((p) => (
                  <tr key={p.step}>
                    <td className="px-4 py-2.5 font-medium">{p.provider} — {p.model}</td>
                    <td className="px-4 py-2.5 text-slate-400">{p.totalAttempts} ({p.totalSuccesses} ok)</td>
                    <td className="px-4 py-2.5 text-slate-400">{p.successRatePct !== null ? `${p.successRatePct}%` : "—"}</td>
                    <td className="px-4 py-2.5 text-slate-400">{p.avgLatencyMs !== null ? `${p.avgLatencyMs}ms` : "—"}</td>
                    <td className="px-4 py-2.5 text-slate-400">{p.consecutiveFailures}</td>
                    <td className="px-4 py-2.5">
                      {p.inCooldown ? <span className="text-amber-400">Until {fmt(p.cooldownUntil)}</span> : <span className="text-slate-500">No</span>}
                    </td>
                    <td className="px-4 py-2.5 text-slate-400">{p.lastFailureReason ? `${p.lastFailureReason} (${fmt(p.lastFailureAt)})` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* ── Weekly Intelligence Engine ─────────────────────────────────── */}
        <section>
          <h2 className="text-lg font-semibold">Weekly Intelligence Engine</h2>
          <div className="mt-3 rounded-xl border border-white/10 bg-white/[0.02] p-4">
            <p className="flex items-center gap-2 text-sm">
              <span className={`h-2 w-2 rounded-full ${STATUS_DOT[snapshot.weeklyIntelligence.status]}`} />
              Status: <span className="font-medium">{snapshot.weeklyIntelligence.status}</span>
              {snapshot.weeklyIntelligence.daysOverdue && <span className="text-amber-400">({snapshot.weeklyIntelligence.daysOverdue}d overdue)</span>}
            </p>
            <p className="mt-2 text-sm text-slate-400">Last computed: {fmt(snapshot.weeklyIntelligence.lastComputedAt)}</p>
            <p className="text-sm text-slate-400">Next due: {fmt(snapshot.weeklyIntelligence.nextDueAt)}</p>
          </div>
        </section>

        {/* ── Cron History ───────────────────────────────────────────────── */}
        <section>
          <h2 className="text-lg font-semibold">Cron History</h2>
          <p className="mt-1 text-xs text-slate-500">
            Persisted run history (cron_run_log) — up to 50 runs per job. The sync endpoint is scheduler-agnostic: any external scheduler calling it with the CRON_SECRET appears in Sync Trigger History above.
          </p>
          <div className="mt-3 space-y-3">
            {snapshot.cronJobs.map((job) => (
              <div key={job.path + job.jobNames.join(",")} className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-mono text-sm">{job.path}</p>
                  <p className="text-xs text-sky-400">{job.schedule}</p>
                </div>
                <p className="mt-1 text-xs text-slate-400">{job.description}</p>

                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <div className="rounded-lg bg-white/[0.02] p-3">
                    <p className="text-[11px] uppercase tracking-wide text-slate-500">
                      Last Success{job.lastSuccess && hasReportedFailures(job.lastSuccess.detail) && (
                        <span className="ml-1.5 rounded-full bg-amber-500/20 px-1.5 py-0.5 text-amber-400 normal-case tracking-normal">partial failures</span>
                      )}
                    </p>
                    {job.lastSuccess ? (
                      <>
                        <p className={`mt-1 text-xs ${hasReportedFailures(job.lastSuccess.detail) ? "text-amber-300" : "text-slate-300"}`}>{fmt(job.lastSuccess.startedAt)} · {job.lastSuccess.durationMs}ms</p>
                        <p className="text-[12px] text-slate-500">{job.lastSuccess.jobName}{job.lastSuccess.detail ? ` — ${job.lastSuccess.detail}` : ""}</p>
                        <RunOutcomeChips detail={job.lastSuccess.detail} />
                      </>
                    ) : (
                      <p className="mt-1 text-xs text-slate-500">No successful run recorded yet</p>
                    )}
                  </div>
                  <div className="rounded-lg bg-white/[0.02] p-3">
                    <p className="text-[11px] uppercase tracking-wide text-slate-500">Last Failure</p>
                    {job.lastFailure ? (
                      <>
                        <p className="mt-1 text-xs text-rose-400">{fmt(job.lastFailure.startedAt)} · {job.lastFailure.durationMs}ms</p>
                        <p className="text-[12px] text-slate-500">{job.lastFailure.jobName}{job.lastFailure.detail ? ` — ${job.lastFailure.detail}` : ""}</p>
                        <RunOutcomeChips detail={job.lastFailure.detail} />
                      </>
                    ) : (
                      <p className="mt-1 text-xs text-emerald-400">None recorded</p>
                    )}
                  </div>
                </div>

                {job.recentRuns.length > 0 && (
                  <details className="mt-3">
                    <summary className="cursor-pointer text-[12px] text-slate-500">Recent runs ({job.recentRuns.length})</summary>
                    <div className="mt-2 space-y-1">
                      {job.recentRuns.slice(0, 10).map((run, i) => (
                        <div key={i} className="flex items-center gap-2 text-[12px] text-slate-400">
                          <span className={`h-1.5 w-1.5 rounded-full ${run.status !== "success" ? (run.status === "skipped" ? "bg-sky-400" : "bg-rose-400") : hasReportedFailures(run.detail) ? "bg-amber-400" : "bg-emerald-400"}`} />
                          <span>{fmt(run.startedAt)}</span>
                          <span className="text-slate-600">·</span>
                          <span>{run.jobName}</span>
                          <span className="text-slate-600">·</span>
                          <span>{run.status}</span>
                          <span className="text-slate-600">·</span>
                          <span>{run.durationMs}ms</span>
                          <RunOutcomeChips detail={run.detail} />
                        </div>
                      ))}
                    </div>
                  </details>
                )}
              </div>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
