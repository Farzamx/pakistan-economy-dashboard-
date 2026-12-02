// Guards src/lib/routeInventory.ts: the access policy answers 404 for any path that matches no route, so the inventory must equal the file system
// exactly. A route missing here would be answered 404 to everyone (members included); an entry with no route would let a dead path reach Next.js.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isKnownRoute, PUBLIC_FILE_PATHS, ROUTE_PATTERNS } from "./routeInventory";

const ROOT = path.resolve(__dirname, "..", "..");
const APP = path.join(ROOT, "src", "app");
const PUBLIC = path.join(ROOT, "public");

function routesOnDisk(dir = APP, parts: string[] = []): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name.startsWith("@") || e.name.startsWith("_")) continue;
      const group = /^\(.*\)$/.test(e.name);
      out.push(...routesOnDisk(full, group ? parts : [...parts, e.name]));
    } else if (e.name === "page.tsx" || e.name === "route.ts") {
      out.push("/" + parts.join("/"));
    }
  }
  return out;
}

function filesOnDisk(dir = PUBLIC, parts: string[] = []): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) out.push(...filesOnDisk(path.join(dir, e.name), [...parts, e.name]));
    else out.push("/" + [...parts, e.name].join("/"));
  }
  return out;
}

describe("route inventory", () => {
  it("lists exactly the page.tsx and route.ts files under src/app", () => {
    expect([...new Set(routesOnDisk())].sort()).toEqual([...ROUTE_PATTERNS].sort());
  });

  it("lists exactly the files under public/", () => {
    expect(filesOnDisk().sort()).toEqual([...PUBLIC_FILE_PATHS].sort());
  });

  it("has no catch-all segments (the matcher assumes one URL segment per [param])", () => {
    for (const p of ROUTE_PATTERNS) expect(p, p).not.toMatch(/\[\[?\.\.\./);
  });

  it("knows every route with sample values in its dynamic segments", () => {
    for (const p of ROUTE_PATTERNS) {
      const sample = p.replace(/\[[^\]]+\]/g, "sample-value");
      expect(isKnownRoute(sample), sample).toBe(true);
    }
  });

  it("does not know lookalikes, extra segments, empty dynamic segments or removed pages", () => {
    for (const p of [
      "/overview/x", "/Overview", "/overviews", "/budget/x/y", "/academy/x/y/z", "/academy//x", "/api", "/api/admin",
      "/kse-100-index", "/psx-stock-market", "/pak-etf", "/settings", "/admin", "/research-datasets/pakistan-30-year/x.csv",
    ]) {
      expect(isKnownRoute(p), p).toBe(false);
    }
  });
});
