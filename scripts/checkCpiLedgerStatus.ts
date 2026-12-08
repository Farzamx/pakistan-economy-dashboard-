// READ-ONLY status check for the PBS CPI ledger (Phase F.2f). It changes nothing and ingests nothing.
//
// Answers, from real evidence, the questions the watchdog deliberately does not (it never calls a provider):
//   * What does the ledger hold, and when did it last change?            (get_canonical_freshness_summary)
//   * Is the ledger current — or behind PBS, or only PARTLY ingested?    (a one-request look at PBS's live file)
// and keeps the six dimensions (latest period / last run / last data change / last source fetch / page generation / page
// source) apart. This is how to verify the ledger WITHOUT performing any production write.
//
// RUN HISTORY IS NOT READ HERE. Whether the ingestion job ran and how its latest runs ended (cron_run_log) is restricted
// operational data since migration 0062c: no public-key caller can read it. It is shown — the same run diagnosis this
// script used to print, plus the latest runs — on /admin/system-health ("PBS CPI group ingestion" card), which requires
// the admin sign-in and reads it server-side. So this script reports ledger currency only and its exit code reflects the
// ledger only; the ingestion watchdog still alerts on a stopped job.
//
// SAFETY. Only the ONE PUBLIC read RPC below can be called — a wrapper throws on anything else — with the anon key, and the
// script starts only when executed and refuses under a test harness. PBS is asked once (a GET of a public file).
//
// Usage: npx tsx scripts/checkCpiLedgerStatus.ts [--no-pbs]          (npm run check:cpistatus)
// Exit code: 0 = ok or notice; 1 = warning or critical (ledger); 2 = the check itself could not run.

import { createClient } from "@supabase/supabase-js";

import { evaluateCpiLedgerStatus, evaluateLedgerCurrency, formatCpiLedgerStatus } from "@/lib/cpiLedgerCurrency";
import { ledgerKeysFromSummary } from "@/lib/cpiLedgerKeys";
import { probePbs } from "@/lib/cpiPbsProbe";
import { PBS_CPI_INDICATOR_KEYS } from "@/lib/providers/pbsCpiSeries";
import { enterScript, runIfEntryPoint } from "@/lib/providers/scriptEntry";

/** The ONLY database call this script can make: a public, read-only (STABLE / SELECT) RPC. */
export const ALLOWED_READ_RPCS: readonly string[] = ["get_canonical_freshness_summary"];

function readOnlyClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY not set — check .env.local");
  const client = createClient(url, key);
  return {
    rpc(name: string, args?: Record<string, unknown>) {
      if (!ALLOWED_READ_RPCS.includes(name)) throw new Error(`checkCpiLedgerStatus: RPC "${name}" is not on the read-only allow-list`);
      return client.rpc(name, args);
    },
  };
}

async function main(): Promise<void> {
  const skipPbs = process.argv.includes("--no-pbs");
  const db = readOnlyClient();
  const now = new Date();
  console.log(`=== PBS CPI ledger: currency status (READ-ONLY) — ${now.toISOString()} ===\n`);

  const summary = await db.rpc("get_canonical_freshness_summary");
  if (summary.error) throw new Error(`get_canonical_freshness_summary: ${summary.error.message}`);
  const pbsKeys = (summary.data as { indicator_key: string; latest_observation_period: string | null; vintage: string | null }[]).filter((r) => (PBS_CPI_INDICATOR_KEYS as readonly string[]).includes(r.indicator_key));

  const probe = skipPbs ? null : await probePbs();
  const status = evaluateCpiLedgerStatus(evaluateLedgerCurrency(ledgerKeysFromSummary(pbsKeys), probe, now));

  for (const line of formatCpiLedgerStatus(status)) console.log(line);
  console.log(`\nINGESTION RUNS: not read by this script (restricted). See /admin/system-health, card "PBS CPI group ingestion".`);
  console.log(`\nPBS probe: ${skipPbs ? "skipped (--no-pbs)" : probe && probe.ok ? `ok — newest month ${probe.latestMonth}${probe.preparedAt ? `, prepared ${probe.preparedAt}` : ""}` : `failed — ${probe && !probe.ok ? probe.error : "n/a"}`}`);
  console.log(`\nDATABASE WRITES: 0 · RPCs used: ${ALLOWED_READ_RPCS.join(", ")}`);
  process.exit(status.severity === "ok" || status.severity === "notice" ? 0 : 1);
}

runIfEntryPoint({ filename: __filename, requireMain: typeof require !== "undefined" && require.main === module }, () => {
  enterScript("check:cpi-status");
  main().catch((err) => {
    console.error("[check:cpi-status] Could not complete the check:", err instanceof Error ? err.message : String(err));
    console.error("DATABASE WRITES: 0");
    process.exit(2);
  });
});
