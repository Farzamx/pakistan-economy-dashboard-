// SBP EasyData publication metadata: turns one /meta response (or a transport failure) into a source-check result.
//
// Phase 6. SBP's /meta endpoint states, per series, "Available Upto" (the latest observation date SBP has published) and
// "Last Refresh Date" (when SBP last refreshed the series). Measured on 2026-12-12 from the ingestion laptop: for every
// series that answered, "Available Upto" was exactly the latest observation the /data endpoint served. That measurement
// (docs/sbp-easydata-runner.md) is what allows the /data endpoint's latest observation to be recorded as publication
// evidence too, labelled evidence_method='data'; nothing here assumes it for a source that has not been measured.
//
// Pure: no network, no database, no clock except the `today` argument. Never invents a date: anything that is not exactly
// one parseable "DD-Mon-YYYY" is reported as metadata-unavailable or metadata-ambiguous, never as a publication.

export type SourceCheckOutcome = "ok" | "source-unavailable" | "credentials-rejected" | "metadata-unavailable" | "metadata-ambiguous";

export interface SourceCheckResult {
  outcome: SourceCheckOutcome;
  /** "YYYY-MM-DD"; set only when outcome is "ok". */
  publishedPeriod: string | null;
  /** SBP's own refresh date, "YYYY-MM-DD", when given. */
  sourceRefreshedOn: string | null;
  /** Short, credential-free explanation for every non-ok outcome. */
  error: string | null;
  /** True when the response says the edge refused us (403/429): the caller must stop sending requests this run. */
  stopRequests: boolean;
}

const MONTHS: Record<string, string> = {
  jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06", jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12",
};

/** SBP /meta dates are "DD-Mon-YYYY" (e.g. "31-Oct-2026"). Returns null for anything else rather than guessing. */
export function parseSbpMetaDate(input: string | null | undefined): string | null {
  if (!input) return null;
  const m = input.trim().match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/);
  if (!m) return null;
  const month = MONTHS[m[2].toLowerCase()];
  if (!month) return null;
  const iso = `${m[3]}-${month}-${m[1].padStart(2, "0")}`;
  const d = new Date(`${iso}T00:00:00Z`);
  // Reject impossible calendar dates (31-Feb) instead of letting Date roll them over.
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : null;
}

function fail(outcome: SourceCheckOutcome, error: string, stopRequests = false): SourceCheckResult {
  return { outcome, publishedPeriod: null, sourceRefreshedOn: null, error, stopRequests };
}

/** Classifies an HTTP status that is not 200. 401 = SBP's origin rejected the key; 403/429 = Cloudflare's edge refused us. */
export function classifyHttpFailure(status: number): SourceCheckResult {
  if (status === 401) return fail("credentials-rejected", "SBP rejected the API key (HTTP 401)");
  if (status === 403) return fail("source-unavailable", "blocked at SBP's Cloudflare edge (HTTP 403)", true);
  if (status === 429) return fail("source-unavailable", "rate limited by SBP (HTTP 429)", true);
  return fail("source-unavailable", `SBP returned HTTP ${status}`);
}

/** Classifies a transport failure (no HTTP status at all). Only the error's kind/message is used; it never contains the URL. */
export function classifyTransportFailure(err: unknown): SourceCheckResult {
  const kind = (err as { kind?: string } | null)?.kind;
  const detail = kind === "timeout" ? "request timed out" : kind === "no-response" ? "no response (connection or TLS failure)" : kind === "curl-missing" ? "curl is not installed on this host" : "transport failure";
  return fail("source-unavailable", detail);
}

/**
 * Classifies one /meta response. `today` ("YYYY-MM-DD", UTC) bounds plausibility: a published period after tomorrow is not
 * a publication, it is a metadata problem.
 */
export function classifySbpMetaResponse(status: number, body: string, today: string): SourceCheckResult {
  if (status !== 200) return classifyHttpFailure(status);
  let json: { columns?: unknown; rows?: unknown };
  try {
    json = JSON.parse(body) as { columns?: unknown; rows?: unknown };
  } catch {
    return fail("metadata-unavailable", "metadata response is not JSON");
  }
  if (!Array.isArray(json.columns) || !Array.isArray(json.rows)) return fail("metadata-unavailable", "metadata response has no columns/rows");
  const uptoIdx = json.columns.indexOf("Available Upto");
  const refreshIdx = json.columns.indexOf("Last Refresh Date");
  if (uptoIdx === -1) return fail("metadata-unavailable", "metadata has no 'Available Upto' column");
  const rows = json.rows.filter((r): r is string[] => Array.isArray(r));
  if (rows.length === 0) return fail("metadata-unavailable", "metadata has no rows");
  const uptos = new Set(rows.map((r) => r[uptoIdx]));
  if (uptos.size > 1) return fail("metadata-ambiguous", `metadata lists ${uptos.size} different 'Available Upto' dates`);
  const publishedPeriod = parseSbpMetaDate(rows[0][uptoIdx]);
  if (!publishedPeriod) return fail("metadata-unavailable", "'Available Upto' is not a DD-Mon-YYYY date");
  if (publishedPeriod > addDays(today, 1)) return fail("metadata-ambiguous", `'Available Upto' ${publishedPeriod} is in the future`);
  const refreshed = refreshIdx === -1 ? null : parseSbpMetaDate(rows[0][refreshIdx]);
  return { outcome: "ok", publishedPeriod, sourceRefreshedOn: refreshed, error: null, stopRequests: false };
}

export function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
