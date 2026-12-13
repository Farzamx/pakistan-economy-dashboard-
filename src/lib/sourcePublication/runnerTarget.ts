// Which Supabase project an autonomous SBP runner may write to (Phase 6, G1).
//
// A runner (GitHub-hosted or a Task Scheduler host) gets its database target from four environment values. A mis-pasted value
// is the realistic failure: a Staging key in the Production environment, a Production key in a test, a service-role key where
// the anon key belongs. This module answers one question before ANY SBP request or database call: do the values in this
// environment belong to the ONE project this run was declared for? If not, the run must stop.
//
// It checks two independent things that must agree: the project URL, and the `ref` claim inside the anon key (a JWT signed by
// that project, so the claim cannot be chosen freely). The `role` claim must be `anon`: the runner never needs, and must never
// carry, a service-role key. The worker secret and the SBP key cannot be checked offline; they only have to be present.
//
// Messages name the problem, never a value: nothing here ever prints a secret, a key or a claim value other than the two
// public project refs below.

export const SUPABASE_PROJECT_REFS = {
  production: "jmephdhyglbsetdthgby",
  staging: "gtqxrqgwrmcvamhkbpvi",
} as const;

export type RunnerTarget = keyof typeof SUPABASE_PROJECT_REFS;

/** The four values every runner needs, by their exact environment-variable names. */
export const RUNNER_SECRET_NAMES = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "NOTIFICATION_WORKER_SECRET", "SBP_EASYDATA_API_KEY"] as const;

/** Variables that would hand the runner more power than it needs. Their mere presence refuses the run. */
export const FORBIDDEN_RUNNER_VARIABLES = ["SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SERVICE_KEY"] as const;

export type RunnerTargetVerdict = { ok: true; target: RunnerTarget; ref: string } | { ok: false; reason: string };

export function projectUrl(target: RunnerTarget): string {
  return `https://${SUPABASE_PROJECT_REFS[target]}.supabase.co`;
}

/** The target a project ref belongs to, or null for any other ref. */
export function targetForRef(ref: string | null | undefined): RunnerTarget | null {
  for (const t of Object.keys(SUPABASE_PROJECT_REFS) as RunnerTarget[]) if (SUPABASE_PROJECT_REFS[t] === ref) return t;
  return null;
}

/** Decodes a JWT's payload WITHOUT verifying it (the database verifies it on every call). Null when it is not a JWT. */
export function decodeJwtClaims(token: string): Record<string, unknown> | null {
  const parts = token.trim().split(".");
  if (parts.length !== 3 || parts.some((p) => p.length === 0)) return null;
  try {
    const json = Buffer.from(parts[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
    const claims: unknown = JSON.parse(json);
    return claims && typeof claims === "object" && !Array.isArray(claims) ? (claims as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function otherTargetName(ref: string | null, expected: RunnerTarget): string | null {
  const t = targetForRef(ref);
  return t && t !== expected ? t : null;
}

/**
 * Verifies that `env` targets exactly `target`. Pure: reads only the given object, prints nothing.
 * Order: forbidden variables, presence of all four values, URL, key shape, key role, key project.
 */
export function verifyRunnerTarget(env: Record<string, string | undefined>, target: RunnerTarget): RunnerTargetVerdict {
  if (!Object.hasOwn(SUPABASE_PROJECT_REFS, target)) return { ok: false, reason: "unknown runner target" };
  const expectedRef = SUPABASE_PROJECT_REFS[target];

  for (const name of FORBIDDEN_RUNNER_VARIABLES) {
    if ((env[name] ?? "").trim() !== "") return { ok: false, reason: `${name} is set; a runner must never carry a service-role key` };
  }
  for (const name of RUNNER_SECRET_NAMES) {
    if ((env[name] ?? "").trim() === "") return { ok: false, reason: `environment secret ${name} is missing or empty` };
  }

  const url = (env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim().replace(/\/+$/, "");
  if (url !== projectUrl(target)) {
    const urlRef = /^https:\/\/([a-z0-9]{20})\.supabase\.co$/.exec(url)?.[1] ?? null;
    const other = otherTargetName(urlRef, target);
    return { ok: false, reason: other ? `NEXT_PUBLIC_SUPABASE_URL is the ${other} project, not ${target}` : `NEXT_PUBLIC_SUPABASE_URL is not the ${target} project URL` };
  }

  const claims = decodeJwtClaims(env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");
  if (!claims) return { ok: false, reason: "NEXT_PUBLIC_SUPABASE_ANON_KEY is not a legacy anon JWT" };
  if (claims.role !== "anon") {
    return { ok: false, reason: claims.role === "service_role" ? "NEXT_PUBLIC_SUPABASE_ANON_KEY is a service-role key; only the anon key is allowed" : "NEXT_PUBLIC_SUPABASE_ANON_KEY does not carry the anon role" };
  }
  const keyRef = typeof claims.ref === "string" ? claims.ref : null;
  if (keyRef !== expectedRef) {
    const other = otherTargetName(keyRef, target);
    return { ok: false, reason: other ? `NEXT_PUBLIC_SUPABASE_ANON_KEY belongs to the ${other} project, not ${target}` : `NEXT_PUBLIC_SUPABASE_ANON_KEY does not belong to the ${target} project` };
  }

  return { ok: true, target, ref: expectedRef };
}
