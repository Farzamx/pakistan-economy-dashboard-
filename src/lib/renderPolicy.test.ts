// G.28: the rendering/caching policy for protected pages (src/lib/renderPolicy.ts) is enforced here. Pure file-system checks, no server.
//
//  - every protected page is classified (a new page that is in neither list fails: "unknown" must never silently become a cached page),
//  - every member-specific page is rendered per request (force-dynamic on the page or on a layout above it),
//  - every shared page really is shared: nothing in its import tree reads the request (cookies/headers) or opens the server-side session client,
//  - the five members-only handlers are rendered per request and keep their own guard.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { decideAccess } from "@/lib/accessPolicy";
import { ROUTE_PATTERNS } from "@/lib/routeInventory";
import { MEMBER_ONLY_HANDLER_FILES, MEMBER_SPECIFIC_ROOTS, SHARED_CACHEABLE_PAGES, renderClassOf } from "@/lib/renderPolicy";

const ROOT = path.resolve(__dirname, "..", "..");
const SRC = path.join(ROOT, "src");
const APP = path.join(SRC, "app");
// Files are read once and kept: the import-tree checks below visit the same shared components from many pages.
const readCache = new Map<string, string>();
const read = (f: string) => {
  let s = readCache.get(f);
  if (s === undefined) { try { s = fs.readFileSync(f, "utf8"); } catch { s = ""; } readCache.set(f, s); }
  return s;
};
const codeCache = new Map<string, string>();
/** Source without comments, so a comment that merely mentions cookies() does not count as a use of it. */
const code = (f: string) => {
  let s = codeCache.get(f);
  if (s === undefined) { s = read(f).replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:\\])\/\/.*$/gm, "$1"); codeCache.set(f, s); }
  return s;
};
// These scans read a few hundred source files; under a full parallel run the default 5 s is not enough (it is a timing limit, not a correctness one).
const SCAN_TIMEOUT_MS = 60_000;
const FORCE_DYNAMIC = /export\s+const\s+dynamic\s*=\s*["']force-dynamic["']/;

const sample = (p: string) => p.replace(/\[[^\]]+\]/g, "x");
const pageFile = (route: string) => ["page.tsx", "page.ts"].map((f) => path.join(APP, route, f)).find((f) => fs.existsSync(f));
/** Every page.tsx under src/app, found on the file system (not through the route inventory), so a page added today is seen before anyone lists it anywhere. */
function pageRoutes(dir = APP, prefix = ""): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory()) { if (/^page\.tsx?$/.test(e.name)) out.push(prefix || "/"); continue; }
    out.push(...pageRoutes(path.join(dir, e.name), `${prefix}/${e.name}`));
  }
  return out;
}
/** Protected pages: every page except the open ones (Overview, sign-in pages, legal pages) and the two redirects. A page the policy does not know yet counts as protected. */
const PROTECTED_PAGES = pageRoutes().filter((r) => {
  const d = decideAccess(sample(r));
  return d.action !== "allow" && d.action !== "redirect";
});

function forcedDynamic(route: string): boolean {
  const page = pageFile(route);
  if (page && FORCE_DYNAMIC.test(read(page))) return true;
  let dir = path.join(APP, route);
  while (dir.startsWith(APP)) {
    if (FORCE_DYNAMIC.test(read(path.join(dir, "layout.tsx")))) return true;
    dir = path.dirname(dir);
  }
  return false;
}

const resolveImport = (spec: string, from: string): string | null => {
  const base = spec.startsWith("@/") ? path.join(SRC, spec.slice(2)) : path.resolve(path.dirname(from), spec);
  for (const e of ["", ".tsx", ".ts", "/index.tsx", "/index.ts"]) { const f = base + e; if (fs.existsSync(f) && fs.statSync(f).isFile()) return f; }
  return null;
};
const treeCache = new Map<string, Set<string>>();
function importTree(entry: string): Set<string> {
  const cached = treeCache.get(entry); if (cached) return cached;
  const seen = new Set<string>(); const stack = [entry];
  while (stack.length) {
    const f = stack.pop()!; if (seen.has(f)) continue; seen.add(f);
    for (const m of read(f).matchAll(/from\s+["']([^"']+)["']/g)) {
      if (!m[1].startsWith("@/") && !m[1].startsWith(".")) continue;
      const r = resolveImport(m[1], f); if (r) stack.push(r);
    }
  }
  treeCache.set(entry, seen); return seen;
}
/** Server-side request readers: a page whose tree uses these varies per request, so it cannot be a shared (cacheable) page. */
const REQUEST_READERS = /from\s+["']next\/headers["']|from\s+["']@\/lib\/supabase\/server["']|\bcookies\(\)|\bheaders\(\)/;

describe("render policy: every protected page is classified", () => {
  it("finds the protected pages (sanity: 99 at G.28)", () => {
    expect(PROTECTED_PAGES.length).toBeGreaterThanOrEqual(90);
  });
  it("no protected page is unclassified (add it to SHARED_CACHEABLE_PAGES, or put it under a member-specific root / make it force-dynamic)", () => {
    const unclassified = PROTECTED_PAGES.filter((r) => renderClassOf(r) === "unclassified");
    expect(unclassified).toEqual([]);
  });
  it("the shared list has no stale entries and does not overlap the member-specific roots", () => {
    const set = new Set(PROTECTED_PAGES);
    expect(SHARED_CACHEABLE_PAGES.filter((r) => !set.has(r))).toEqual([]);
    expect(SHARED_CACHEABLE_PAGES.filter((r) => MEMBER_SPECIFIC_ROOTS.some((m) => r === m || r.startsWith(m + "/")))).toEqual([]);
    expect(new Set(SHARED_CACHEABLE_PAGES).size).toBe(SHARED_CACHEABLE_PAGES.length);
  });
});

describe("render policy: member-specific pages render per request", () => {
  const member = PROTECTED_PAGES.filter((r) => renderClassOf(r) === "member-specific");
  it("there are member-specific pages in every declared root", () => {
    for (const root of MEMBER_SPECIFIC_ROOTS) expect(member.some((r) => r === root || r.startsWith(root + "/")), root).toBe(true);
  });
  it("every one is force-dynamic (on the page or a layout above it)", () => {
    expect(member.filter((r) => !forcedDynamic(r))).toEqual([]);
  });
  it("the three layouts added in G.28 exist and are pass-through", () => {
    for (const d of ["decision-support-lab", "settings", "subscriptions"]) {
      const src = read(path.join(APP, d, "layout.tsx"));
      expect(FORCE_DYNAMIC.test(src), d).toBe(true);
      expect(/return children/.test(src), d).toBe(true);
    }
  });
});

describe("render policy: shared pages are really shared", () => {
  it("nothing in a shared page's import tree reads the request or opens the server-side session client", () => {
    const offenders: string[] = [];
    for (const r of SHARED_CACHEABLE_PAGES) {
      const page = pageFile(r); if (!page) continue;
      const hit = [...importTree(page)].find((f) => REQUEST_READERS.test(code(f)));
      if (hit) offenders.push(`${r} <- ${path.relative(SRC, hit).replace(/\\/g, "/")}`);
    }
    expect(offenders).toEqual([]);
  }, SCAN_TIMEOUT_MS);
  it("no shared page imports the per-user data modules directly (saved profile, snapshots, preferences)", () => {
    const PER_USER = /lib\/(supabase|decisionSupportLab)\/economicProfile|lib\/supabase\/calculationSnapshots|lib\/supabase\/preferences/;
    const offenders: string[] = [];
    for (const r of SHARED_CACHEABLE_PAGES) {
      const page = pageFile(r); if (!page) continue;
      // The app shell (layout) mounts the preferences provider for every page; only the page's own tree counts here.
      const hit = [...importTree(page)].find((f) => !/PreferencesProvider|AppShell/.test(f) && PER_USER.test(code(f)));
      if (hit) offenders.push(`${r} <- ${path.relative(SRC, hit).replace(/\\/g, "/")}`);
    }
    expect(offenders).toEqual([]);
  }, SCAN_TIMEOUT_MS);
});

describe("render policy: members-only handlers", () => {
  it("each exists, is force-dynamic and keeps its own members-only guard", () => {
    for (const f of MEMBER_ONLY_HANDLER_FILES) {
      const src = read(path.join(ROOT, f));
      expect(src.length, f).toBeGreaterThan(0);
      expect(FORCE_DYNAMIC.test(src), `${f} force-dynamic`).toBe(true);
      expect(/requireMemberApi\(\)/.test(src), `${f} guard`).toBe(true);
    }
  });
  it("the list matches the handlers the access policy refuses with a 401", () => {
    const refused = ROUTE_PATTERNS.filter((r) => !pageFile(r) && decideAccess(sample(r)).action === "members")
      .map((r) => r.replace(/^\//, "src/app/") + "/route.ts");
    expect([...MEMBER_ONLY_HANDLER_FILES].sort()).toEqual(refused.sort());
  });
});
