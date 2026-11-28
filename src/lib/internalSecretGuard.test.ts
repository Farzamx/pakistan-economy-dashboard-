// S-1 (docs/security-incident-s1.md): check_internal_secret (0011) returns NULL, not false, for a NULL secret, and every worker function guards with
// `if not public.check_internal_secret(…) then raise`. `not NULL` is NULL, so the guard never fires and a caller holding the public anon key can pass
// p_internal_secret = null. These static checks keep the fix and the safe pattern in place; the executed proofs are supabase/proposed/verify-0055.mjs and verify-0055-v2.mjs.

import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS = path.resolve("supabase/migrations");
const PROPOSED = path.resolve("supabase/proposed");
const read = (p: string) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const migrationNumber = (f: string) => Number(f.slice(0, 4));
const UNSAFE_GUARD = /if\s+not\s+public\.check_internal_secret/i;

/**
 * Removes SQL comments (`-- …` to end of line and block comments) so a migration that DESCRIBES the old, unsafe guard in a comment is not mistaken
 * for one that USES it. Single-quoted string literals are kept intact (a `--` inside a string is not a comment); dollar-quoted function bodies are
 * code, so comments inside them are removed as well.
 */
export function stripSqlComments(sql: string): string {
  let out = "";
  for (let i = 0; i < sql.length; ) {
    const c = sql[i], n = sql[i + 1];
    if (c === "'") {
      const end = sql.indexOf("'", i + 1);
      const stop = end === -1 ? sql.length : end + 1;
      out += sql.slice(i, stop);
      i = stop;
    } else if (c === "-" && n === "-") {
      const end = sql.indexOf("\n", i);
      i = end === -1 ? sql.length : end;
    } else if (c === "/" && n === "*") {
      const end = sql.indexOf("*/", i + 2);
      i = end === -1 ? sql.length : end + 2;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

describe("the internal-secret guard", () => {
  it("migration 0055 (applied to staging and Production) makes the helper return false (never NULL) for a NULL key or secret", () => {
    const sql = stripSqlComments(read(path.join(MIGRATIONS, "0055_check_internal_secret_null_safe.sql")));
    expect(sql).toMatch(/if p_key is null or p_secret is null then\s+return false;/);
    expect(sql).toMatch(/return coalesce\(v_value = p_secret, false\);/);
    expect(sql).not.toMatch(/return v_value is not null and v_value = p_secret;/); // the 0011 body, which survives only in comments
  });

  it("the committed 0055 statements are byte-identical to the verified v2 proposal that was applied", () => {
    const fromBegin = (s: string) => s.slice(s.indexOf("\nbegin;\n"));
    const committed = read(path.join(MIGRATIONS, "0055_check_internal_secret_null_safe.sql"));
    const applied = read(path.join(PROPOSED, "0055_check_internal_secret_null_safe_v2.sql"));
    expect(committed.indexOf("\nbegin;\n")).toBeGreaterThan(0);
    expect(fromBegin(committed)).toBe(fromBegin(applied));
  });

  it("stripSqlComments ignores the unsafe pattern in comments but still finds it in code", () => {
    expect(UNSAFE_GUARD.test(stripSqlComments("-- callers guard with `if not public.check_internal_secret(…)`\nselect 1;"))).toBe(false);
    expect(UNSAFE_GUARD.test(stripSqlComments("/* if not public.check_internal_secret('k', s) then */ select 1;"))).toBe(false);
    expect(UNSAFE_GUARD.test(stripSqlComments("begin\n  if not public.check_internal_secret('notification_worker', p) then raise exception 'x'; end if; -- old\nend;"))).toBe(true);
    expect(stripSqlComments("select '--not a comment' as a; -- comment")).toBe("select '--not a comment' as a; ");
  });

  it("migrations after 0054 never USE the NULL-unsafe `if not public.check_internal_secret` guard (comments describing it are fine)", () => {
    const files = fs.readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql") && migrationNumber(f) > 54);
    expect(files).toContain("0055_check_internal_secret_null_safe.sql");
    const offenders = files.filter((f) => UNSAFE_GUARD.test(stripSqlComments(read(path.join(MIGRATIONS, f)))));
    expect(offenders).toEqual([]);
  });

  it("the snapshot writer (0056a) uses the NULL-safe `is not true` form", () => {
    const sql = stripSqlComments(read(path.join(PROPOSED, "0056a_market_snapshot_secret_writer.sql")));
    expect(sql).toMatch(/if public\.check_internal_secret\('notification_worker', p_internal_secret\) is not true then/);
    expect(UNSAFE_GUARD.test(sql)).toBe(false);
  });

  it("no application caller sends a literal null secret (the fix must not break a legitimate worker)", () => {
    const hits: string[] = [];
    const walk = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.(ts|tsx|mts)$/.test(e.name) && !/\.test\./.test(e.name)) {
          const src = read(p);
          if (/p_internal_secret:\s*null\b/.test(src) || /NOTIFICATION_WORKER_SECRET\s*\?\?\s*null\b/.test(src)) hits.push(path.relative(process.cwd(), p));
        }
      }
    };
    walk(path.resolve("src"));
    walk(path.resolve("scripts"));
    expect(hits).toEqual([]);
  });
});
