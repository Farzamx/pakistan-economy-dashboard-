// G.24: the proxy is the first gate for members-only data; a route handler must not depend on it alone (a matcher edit, a rewrite or a direct invocation would
// otherwise reach the data). This enumerates every route handler under src/app that the access policy treats as members-only and requires it to call
// requireMemberApi() BEFORE it does anything else, so a new members-only handler cannot be added without the second check. (Pages are statically generated or
// ISR by design and cannot check a session themselves; the proxy is their gate, covered by accessPolicy.test.ts and the isolated-build matrix in e2e/guest-auth.)
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { decideAccess } from "./accessPolicy";

const APP = path.resolve(__dirname, "..", "app");

function handlers(dir = APP, parts: string[] = []): { url: string; file: string }[] {
  const out: { url: string; file: string }[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name.startsWith("@") || e.name.startsWith("_")) continue;
      const group = /^\(.*\)$/.test(e.name);
      out.push(...handlers(full, group ? parts : [...parts, /^\[.+\]$/.test(e.name) ? "x" : e.name]));
    } else if (e.name === "route.ts") out.push({ url: "/" + parts.join("/"), file: full });
  }
  return out;
}

const MEMBERS_HANDLERS = handlers().filter((h) => decideAccess(h.url).action === "members");

describe("members-only route handlers check the session themselves (defence in depth)", () => {
  it("finds the members-only handlers (inventory not empty)", () => {
    expect(MEMBERS_HANDLERS.map((h) => h.url).sort()).toEqual(
      ["/api/comparisons/series", "/api/datasets/x", "/api/debt/history", "/api/debt/overview", "/api/subscribers/subscribe", "/economic-calendar/event/x/ics", "/economic-calendar/feed.ics"].sort(),
    );
  });

  it.each(MEMBERS_HANDLERS.map((h) => [h.url, h.file] as const))("%s imports requireMemberApi and refuses before doing any work", (_url, file) => {
    const src = fs.readFileSync(file, "utf8");
    expect(src).toContain('from "@/lib/auth/requireMemberApi"');
    // the first statement of every exported method handler is the refusal
    const methods = [...src.matchAll(/export async function (GET|POST|PUT|PATCH|DELETE)\([^\n]*\{\n([\s\S]*?)\n\}/g)];
    expect(methods.length).toBeGreaterThan(0);
    for (const m of methods) {
      const body = m[2].replace(/^\s*\/\/.*\n/gm, "").trimStart();
      expect(body.startsWith("const refused = await requireMemberApi();"), `${m[1]} in ${path.basename(path.dirname(file))}`).toBe(true);
      expect(body).toMatch(/^const refused = await requireMemberApi\(\);\s*\n\s*if \(refused\) return refused;/);
    }
  });
});
