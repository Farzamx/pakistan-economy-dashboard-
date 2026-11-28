// Which database a script is about to use, said out loud, and a hard stop for TEST / VERIFICATION scripts aimed at Production.
// docs/production-testing-isolation-report.md. Plain ESM so .mjs scripts and tsx scripts can both import it. Prints no secret.
//
// Background: on 1 Jul 2026 a verification script loaded .env.local (which points at the Production database), released a test event, and the
// real notification worker e-mailed four real subscribers. Test scripts must default to local or staging.

export const PRODUCTION_REF = "jmephdhyglbsetdthgby";
export const STAGING_REF = "gtqxrqgwrmcvamhkbpvi";

/** Classifies a Supabase URL: "production", "staging", "local" or "unknown". */
export function describeTarget(url) {
  let host = "";
  try {
    host = new URL(String(url ?? "")).hostname;
  } catch {
    return { env: "unknown", host: "(no or invalid URL)" };
  }
  if (host.startsWith(`${PRODUCTION_REF}.`)) return { env: "production", host };
  if (host.startsWith(`${STAGING_REF}.`)) return { env: "staging", host };
  if (host === "localhost" || host === "127.0.0.1" || host === "::1") return { env: "local", host };
  return { env: "unknown", host };
}

/** Prints the target before a script does anything (host only; never a key or secret). */
export function announceTarget(scriptName, url, log = console.log) {
  const t = describeTarget(url);
  log(`[${scriptName}] database target: ${t.env.toUpperCase()} (${t.host})`);
  return t;
}

/**
 * Throws unless the target is local or staging, or the caller has explicitly opted in for THIS script against Production with
 * PEIC_ALLOW_PRODUCTION_TEST="<scriptName>@<production ref>". An unknown target is refused too (fail closed).
 * @param {string} scriptName
 * @param {string | undefined} url
 * @param {Record<string, string | undefined>} [env]
 */
export function refuseProductionTarget(scriptName, url, env = process.env) {
  const t = describeTarget(url);
  if (t.env === "local" || t.env === "staging") return t;
  const optIn = `${scriptName}@${PRODUCTION_REF}`;
  if (t.env === "production" && env.PEIC_ALLOW_PRODUCTION_TEST === optIn) return t;
  throw new Error(
    `[${scriptName}] refusing to run against ${t.env.toUpperCase()} (${t.host}). Test and verification scripts must target local or staging. ` +
      (t.env === "production" ? `To run it against Production anyway, set PEIC_ALLOW_PRODUCTION_TEST=${optIn} for this one run.` : "Set NEXT_PUBLIC_SUPABASE_URL to a local or staging project."),
  );
}
