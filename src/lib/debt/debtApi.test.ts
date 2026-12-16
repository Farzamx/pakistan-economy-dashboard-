// The Debt Tracker's members-only API: refusal for guests before any work, parameter validation, cache headers, no sensitive content; and the client
// bundle boundary (no service-role key, no server modules or datasets in the counter).

import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const h = vi.hoisted(() => ({ member: true, work: vi.fn() }));
vi.mock("@/lib/auth/requireMemberApi", () => ({
  MEMBERS_ONLY_CACHE_CONTROL: "private, no-store",
  requireMemberApi: async () => (h.member ? null : NextResponse.json({ error: "login_required" }, { status: 401, headers: { "Cache-Control": "private, no-store" } })),
}));
vi.mock("@/lib/debt/overview", async (orig) => {
  const real = await orig<typeof import("@/lib/debt/overview")>();
  return {
    ...real,
    overview: (...a: Parameters<typeof real.overview>) => (h.work("overview"), real.overview(...a)),
    historyPayload: (...a: Parameters<typeof real.historyPayload>) => (h.work("history"), real.historyPayload(...a)),
  };
});

import { GET as overviewGet } from "@/app/api/debt/overview/route";
import { GET as historyGet } from "@/app/api/debt/history/route";

const req = (q = "") => new NextRequest(`https://peic.test/api/debt/history${q}`);
beforeEach(() => {
  h.member = true;
  h.work.mockClear();
});

describe("guests are refused before any work", () => {
  it("overview and history answer 401 private, no-store, and compute nothing", async () => {
    h.member = false;
    for (const r of [await overviewGet(), await historyGet(req("?range=5y"))]) {
      expect(r.status).toBe(401);
      expect(r.headers.get("cache-control")).toBe("private, no-store");
      expect(await r.json()).toEqual({ error: "login_required" });
    }
    expect(h.work).not.toHaveBeenCalled();
  });
});

describe("members", () => {
  it("overview: official baseline, labelled estimate, digest; never cached", async () => {
    const r = await overviewGet();
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("private, no-store");
    const j = await r.json();
    expect(j.baseline.status).toMatch(/^official/);
    expect(j.model.inputsDigest).toMatch(/^[0-9a-f]{64}$/);
    expect(j.estimate.modelVersion).toBe(j.model.version);
    expect(JSON.stringify(j)).not.toMatch(/service_role|eyJhbGci|sb_secret|SUPABASE_|password|@/i);
  });
  it("history: valid ranges return only that range's observations", async () => {
    const r = await historyGet(req("?range=1y"));
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.quarterly).toHaveLength(5);
    expect(j.supportedRanges).toContain("10y");
    expect((await (await historyGet(req())).json()).range).toBe("all");
  });
  it("history: invalid, repeated or unknown parameters are a 400, not a guess", async () => {
    for (const q of ["?range=2y", "?range=", "?range=1y&range=5y", "?range=1y&user_id=x", "?from=2020"]) {
      const r = await historyGet(req(q));
      expect(r.status, q).toBe(400);
      expect(r.headers.get("cache-control")).toBe("private, no-store");
    }
  });
});

describe("boundaries", () => {
  const root = path.resolve(__dirname, "../../..");
  const read = (p: string) => readFileSync(path.join(root, p), "utf8");
  it("client components import only client-safe modules (no datasets, node:crypto, Supabase or env)", () => {
    for (const f of ["src/components/debtTracker/LiveCounter.tsx", "src/components/debtTracker/DebtVisuals.tsx", "src/components/debtTracker/DebtTracker.tsx", "src/lib/debt/live.ts", "src/lib/debt/format.ts", "src/lib/debt/freshness.ts", "src/lib/debt/counterCopy.ts", "src/lib/debt/refreshGate.ts"]) {
      const s = read(f);
      expect(s, f).not.toMatch(/from "@\/data\/|node:crypto|@\/lib\/supabase|process\.env|SERVICE_ROLE/);
      expect(s, f).not.toMatch(/from "@\/lib\/debt\/(overview|estimation|observations|calculations|validation)"(?!;?\s*$)/m);
    }
    // DebtTracker imports only TYPES from overview/calculations.
    expect(read("src/components/debtTracker/DebtTracker.tsx")).toMatch(/import type \{ TrackerPageData \} from "@\/lib\/debt\/overview"/);
  });
  it("the page is protected by default (not on any public list) and classified as shared", async () => {
    const { decideAccess } = await import("@/lib/accessPolicy");
    const { renderClassOf, MEMBER_ONLY_HANDLER_FILES } = await import("@/lib/renderPolicy");
    expect(decideAccess("/debt-tracker").action).toBe("members");
    expect(decideAccess("/api/debt/overview").action).toBe("members");
    expect(decideAccess("/api/debt/history").action).toBe("members");
    expect(renderClassOf("/debt-tracker")).toBe("shared");
    expect(MEMBER_ONLY_HANDLER_FILES).toEqual(expect.arrayContaining(["src/app/api/debt/overview/route.ts", "src/app/api/debt/history/route.ts"]));
  });
  it("the page reads no cookies, headers or session (safe to share between members)", () => {
    const s = read("src/app/debt-tracker/page.tsx") + read("src/lib/debt/overview.ts");
    expect(s).not.toMatch(/cookies\(|headers\(|createClient|getUser|auth\./);
  });
});
