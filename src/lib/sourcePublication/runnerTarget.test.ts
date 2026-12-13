// Phase 6 (G1): the Production/Staging target guard every autonomous SBP runner passes before any SBP request or database call.
// Pure: no network, no database, no real credential. Every key below is a fabricated, unsigned JWT-shaped string.

import { describe, it, expect } from "vitest";
import {
  SUPABASE_PROJECT_REFS,
  RUNNER_SECRET_NAMES,
  FORBIDDEN_RUNNER_VARIABLES,
  projectUrl,
  targetForRef,
  decodeJwtClaims,
  verifyRunnerTarget,
} from "./runnerTarget";

const b64url = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
/** An unsigned, fabricated JWT-shaped value: only the claims matter to the guard. */
const fakeJwt = (claims: Record<string, unknown>) => `${b64url({ alg: "HS256", typ: "JWT" })}.${b64url(claims)}.ZmFrZS1zaWduYXR1cmU`;

const PROD = SUPABASE_PROJECT_REFS.production;
const STG = SUPABASE_PROJECT_REFS.staging;
const FAKE_WORKER = "fake-worker-value-0123456789";
const FAKE_SBP = "fake-sbp-value-9876543210";

function env(overrides: Record<string, string | undefined> = {}): Record<string, string | undefined> {
  return {
    NEXT_PUBLIC_SUPABASE_URL: `https://${PROD}.supabase.co`,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: fakeJwt({ iss: "supabase", ref: PROD, role: "anon" }),
    NOTIFICATION_WORKER_SECRET: FAKE_WORKER,
    SBP_EASYDATA_API_KEY: FAKE_SBP,
    ...overrides,
  };
}

/** Every value of `e` that a refusal message must never repeat. */
function valuesOf(e: Record<string, string | undefined>): string[] {
  return Object.values(e).filter((v): v is string => typeof v === "string" && v.trim().length > 8);
}

function refuse(e: Record<string, string | undefined>, target: "production" | "staging" = "production"): string {
  const v = verifyRunnerTarget(e, target);
  expect(v.ok).toBe(false);
  const reason = (v as { reason: string }).reason;
  for (const value of valuesOf(e)) expect(reason).not.toContain(value);
  return reason;
}

describe("runner target guard — constants", () => {
  it("knows exactly the two PEIC projects and builds their URLs", () => {
    expect(SUPABASE_PROJECT_REFS).toEqual({ production: "jmephdhyglbsetdthgby", staging: "gtqxrqgwrmcvamhkbpvi" });
    expect(projectUrl("production")).toBe("https://jmephdhyglbsetdthgby.supabase.co");
    expect(targetForRef(PROD)).toBe("production");
    expect(targetForRef(STG)).toBe("staging");
    expect(targetForRef("abcdefghijklmnopqrst")).toBeNull();
    expect(targetForRef(undefined)).toBeNull();
  });

  it("requires exactly the four runner values and forbids both service-role variable names", () => {
    expect([...RUNNER_SECRET_NAMES]).toEqual(["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "NOTIFICATION_WORKER_SECRET", "SBP_EASYDATA_API_KEY"]);
    expect([...FORBIDDEN_RUNNER_VARIABLES]).toEqual(["SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SERVICE_KEY"]);
  });

  it("decodes base64url JWT payloads and rejects anything that is not a three-part JWT with an object payload", () => {
    expect(decodeJwtClaims(fakeJwt({ ref: PROD, role: "anon", note: "?>~" }))).toMatchObject({ ref: PROD, role: "anon" });
    for (const bad of ["", "abc", "a.b", "a..c", "a.b.c.d", `x.${Buffer.from("not json").toString("base64")}.y`, `x.${b64url([1, 2])}.y`, `x.${b64url("str")}.y`]) {
      expect(decodeJwtClaims(bad), bad).toBeNull();
    }
  });
});

describe("runner target guard — Production", () => {
  it("accepts the Production URL with a Production anon key", () => {
    expect(verifyRunnerTarget(env(), "production")).toEqual({ ok: true, target: "production", ref: PROD });
  });

  it("tolerates a trailing slash and surrounding whitespace in the URL", () => {
    expect(verifyRunnerTarget(env({ NEXT_PUBLIC_SUPABASE_URL: ` https://${PROD}.supabase.co/ ` }), "production").ok).toBe(true);
  });

  it("rejects the Staging URL, naming the Staging project (never the value)", () => {
    expect(refuse(env({ NEXT_PUBLIC_SUPABASE_URL: `https://${STG}.supabase.co` }))).toBe("NEXT_PUBLIC_SUPABASE_URL is the staging project, not production");
  });

  it("rejects a Staging anon key even when the URL is Production", () => {
    expect(refuse(env({ NEXT_PUBLIC_SUPABASE_ANON_KEY: fakeJwt({ ref: STG, role: "anon" }) }))).toBe("NEXT_PUBLIC_SUPABASE_ANON_KEY belongs to the staging project, not production");
  });

  it("rejects a full Staging environment", () => {
    expect(refuse(env({ NEXT_PUBLIC_SUPABASE_URL: `https://${STG}.supabase.co`, NEXT_PUBLIC_SUPABASE_ANON_KEY: fakeJwt({ ref: STG, role: "anon" }) }))).toMatch(/staging project, not production/);
  });

  it("rejects an unknown project URL, http, other hosts and look-alike domains", () => {
    for (const url of ["https://abcdefghijklmnopqrst.supabase.co", `http://${PROD}.supabase.co`, `https://${PROD}.supabase.co.evil.example`, `https://${PROD}.supabase.in`, "localhost:54321", `https://${PROD}.supabase.co/rest/v1`]) {
      expect(refuse(env({ NEXT_PUBLIC_SUPABASE_URL: url })), url).toBe("NEXT_PUBLIC_SUPABASE_URL is not the production project URL");
    }
  });

  it("rejects a key for an unknown project, and a key with no ref claim", () => {
    expect(refuse(env({ NEXT_PUBLIC_SUPABASE_ANON_KEY: fakeJwt({ ref: "abcdefghijklmnopqrst", role: "anon" }) }))).toBe("NEXT_PUBLIC_SUPABASE_ANON_KEY does not belong to the production project");
    expect(refuse(env({ NEXT_PUBLIC_SUPABASE_ANON_KEY: fakeJwt({ role: "anon" }) }))).toBe("NEXT_PUBLIC_SUPABASE_ANON_KEY does not belong to the production project");
  });

  it("rejects a service-role key in the anon slot, and any non-anon role", () => {
    expect(refuse(env({ NEXT_PUBLIC_SUPABASE_ANON_KEY: fakeJwt({ ref: PROD, role: "service_role" }) }))).toBe("NEXT_PUBLIC_SUPABASE_ANON_KEY is a service-role key; only the anon key is allowed");
    for (const role of ["authenticated", "", undefined, 1]) {
      expect(refuse(env({ NEXT_PUBLIC_SUPABASE_ANON_KEY: fakeJwt({ ref: PROD, role }) }))).toBe("NEXT_PUBLIC_SUPABASE_ANON_KEY does not carry the anon role");
    }
  });

  it("rejects a malformed anon key (a new-style publishable key, plain text, a truncated JWT)", () => {
    for (const key of ["sb_publishable_fakefakefakefake", "not-a-jwt-at-all", fakeJwt({ ref: PROD, role: "anon" }).split(".").slice(0, 2).join(".")]) {
      expect(refuse(env({ NEXT_PUBLIC_SUPABASE_ANON_KEY: key }))).toBe("NEXT_PUBLIC_SUPABASE_ANON_KEY is not a legacy anon JWT");
    }
  });

  it("rejects each missing, empty or blank required value by name", () => {
    for (const name of RUNNER_SECRET_NAMES) {
      for (const value of [undefined, "", "   "]) {
        expect(refuse(env({ [name]: value })), `${name}=${JSON.stringify(value)}`).toBe(`environment secret ${name} is missing or empty`);
      }
    }
  });

  it("refuses when a service-role variable is present at all, before looking at anything else", () => {
    for (const name of FORBIDDEN_RUNNER_VARIABLES) {
      expect(refuse(env({ [name]: fakeJwt({ ref: PROD, role: "service_role" }) }))).toBe(`${name} is set; a runner must never carry a service-role key`);
      // Even with every other value missing, the forbidden variable is what is reported.
      expect(refuse({ [name]: "x-fake-service-value" })).toMatch(/service-role key/);
    }
    // Blank counts as absent.
    expect(verifyRunnerTarget(env({ SUPABASE_SERVICE_ROLE_KEY: "  " }), "production").ok).toBe(true);
  });

  it("an unknown target is refused", () => {
    expect(verifyRunnerTarget(env(), "preview" as never)).toEqual({ ok: false, reason: "unknown runner target" });
  });
});

describe("runner target guard — Staging stays guarded the other way round", () => {
  const stagingEnv = () => env({ NEXT_PUBLIC_SUPABASE_URL: `https://${STG}.supabase.co`, NEXT_PUBLIC_SUPABASE_ANON_KEY: fakeJwt({ ref: STG, role: "anon" }) });

  it("accepts a Staging environment for a Staging run", () => {
    expect(verifyRunnerTarget(stagingEnv(), "staging")).toEqual({ ok: true, target: "staging", ref: STG });
  });

  it("refuses Production values for a Staging run (URL and key separately)", () => {
    expect(refuse(env(), "staging")).toBe("NEXT_PUBLIC_SUPABASE_URL is the production project, not staging");
    expect(refuse({ ...stagingEnv(), NEXT_PUBLIC_SUPABASE_ANON_KEY: fakeJwt({ ref: PROD, role: "anon" }) }, "staging")).toBe("NEXT_PUBLIC_SUPABASE_ANON_KEY belongs to the production project, not staging");
  });
});
