// G.30: a premium Academy lesson must never reach a viewer who is not entitled to it.
//
// Facts this test pins down (verified 15 Dec 2026, re-checked on every run):
//  * `isPremium` is a display flag. It draws a badge in two components and is read nowhere else. There is NO entitlement concept in the app: the only
//    identity abstraction is Supabase Auth (`auth.getUser()`, used by the proxy and `requireMemberApi`), i.e. "signed in" — not "entitled to lesson X".
//  * Every served lesson is non-premium today, so there is nothing to protect yet.
//  * A lesson page is a React Server Component that hands the WHOLE lesson object to the client component `LessonView`. Props of a client component are
//    serialized into the RSC payload that is embedded in the page HTML, and `generateMetadata` writes the overview and FAQ into the HTML head. The
//    sign-in prompt inside `LessonView` runs in the browser, after all of that has been delivered.
//
// So the safe rule until a server-side entitlement exists is: NO lesson may be premium. This test fails closed the moment one is, and fails with the
// exact work that is required. The behavioural case below ("exposure model") documents why, and flips to a failure of its own when real enforcement is
// added, so the guard cannot be forgotten. This is deliberately NOT a new entitlement system.
import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ALL_LESSONS } from "@/lib/academy/registry";
import type { Lesson } from "@/lib/academy/types";

const SRC = path.resolve(__dirname, "..", "..");
const read = (rel: string) => fs.readFileSync(path.join(SRC, rel), "utf8");
// comments are stripped so a word in a comment can neither satisfy nor trip a check
const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1");

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== "node_modules" && e.name !== ".next") walk(p, out); } else if (/\.(ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
}
const rel = (p: string) => path.relative(SRC, p).replace(/\\/g, "/");
const SOURCES = walk(SRC).filter((f) => !/\.test\.tsx?$/.test(f));

describe("Academy: current lesson inventory and entitlement behaviour", () => {
  const lessonFiles = SOURCES.filter((f) => rel(f).startsWith("lib/academy/lessons/"));

  it("serves 27 registered lessons (38 lesson files exist); slugs are unique per category", () => {
    expect(ALL_LESSONS).toHaveLength(27);
    expect(lessonFiles).toHaveLength(38);
    const keys = ALL_LESSONS.map((l) => `${l.category}/${l.slug}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("no lesson is premium: not the registered ones, not the unregistered lesson files", () => {
    expect(ALL_LESSONS.filter((l) => l.isPremium).map((l) => `${l.category}/${l.slug}`)).toEqual([]);
    const premiumFiles = lessonFiles.filter((f) => /isPremium:\s*true/.test(code(fs.readFileSync(f, "utf8")))).map(rel);
    expect(premiumFiles).toEqual([]);
  });

  it("`isPremium` is only ever DISPLAYED: the sole readers are the badge in two components", () => {
    const readers = SOURCES.filter((f) => !rel(f).startsWith("lib/academy/lessons/") && !rel(f).startsWith("lib/workshop/lessons/") && /\bisPremium\b/.test(code(fs.readFileSync(f, "utf8")))).map(rel).sort();
    expect(readers).toEqual([
      "app/academy/[category]/page.tsx",
      "components/academy/LessonView.tsx",
      "components/workshop/LessonView.tsx",
      "lib/academy/types.ts",
      "lib/workshop/types.ts",
    ]);
    for (const f of readers.filter((r) => r.startsWith("app/") || r.startsWith("components/"))) {
      // every use is the badge condition `lesson.isPremium && (<span …>`; none feeds an access decision
      for (const line of code(read(f)).split("\n").filter((l) => /\bisPremium\b/.test(l))) expect(line).toMatch(/\{lesson\.isPremium && \(/);
    }
  });

  it("the only gate is the client-side sign-in prompt in LessonView (no server-side entitlement exists)", () => {
    const lessonView = code(read("components/academy/LessonView.tsx"));
    expect(lessonView).toContain("useAuth()");
    expect(lessonView).toContain("AcademyLockScreen");
    const page = code(read("app/academy/[category]/[lesson]/page.tsx"));
    expect(page).not.toMatch(/@\/lib\/supabase\/server|next\/headers|requireMemberApi|entitle/i);
    const entitlementModules = SOURCES.filter((f) => /entitle/i.test(rel(f)));
    expect(entitlementModules.map(rel)).toEqual([]);
  });

  it("the legacy Workshop (which does contain one premium-flagged lesson) is unreachable: its data is imported by no route and its pages redirect", () => {
    const importers = SOURCES.filter((f) => !rel(f).startsWith("lib/workshop/") && !rel(f).startsWith("components/workshop/") && /@\/(lib|components)\/workshop\//.test(code(fs.readFileSync(f, "utf8")))).map(rel);
    expect(importers).toEqual([]);
    for (const p of ["app/workshop/page.tsx", "app/workshop/[category]/page.tsx", "app/workshop/[category]/[lesson]/page.tsx"]) {
      expect(code(read(p))).toMatch(/permanentRedirect|redirect\(/);
    }
  });
});

describe("Academy: lesson text can leave the server only through the lesson/category/glossary pages (no API, metadata route or feed)", () => {
  it("no route handler, sitemap, robots, OG/icon route, assistant or API module imports Academy lesson data", () => {
    const consumers = SOURCES.filter((f) => /@\/lib\/academy\/(registry|lessons|paths)/.test(code(fs.readFileSync(f, "utf8")))).map(rel).sort();
    for (const c of consumers) {
      const isRoute = /(^|\/)route\.ts$/.test(c) || /^app\/api\//.test(c) || /(^|\/)(sitemap|robots|manifest|opengraph-image|twitter-image|icon)\.(ts|tsx)$/.test(c) || /^lib\/(ai|assistant)/.test(c);
      expect(isRoute, `${c} must not serve Academy lesson text outside the page tree`).toBe(false);
    }
    // the allow-list: pages and the components they render
    expect(consumers.filter((c) => c.startsWith("app/")).sort()).toEqual([
      "app/academy/[category]/[lesson]/page.tsx",
      "app/academy/[category]/page.tsx",
      "app/academy/page.tsx",
      "app/academy/paths/page.tsx",
    ]);
  });

  it("the lesson page and all of its siblings stay classified as shared (HTML identical for every member) while no lesson is premium", async () => {
    const { renderClassOf } = await import("@/lib/renderPolicy");
    expect(renderClassOf("/academy/[category]/[lesson]")).toBe("shared");
    expect(renderClassOf("/academy/[category]")).toBe("shared");
  });
});

// ── fail-closed guard ──
describe("Academy: a premium lesson must not exist until the server enforces entitlement", () => {
  it("no registered lesson may set isPremium: true", () => {
    const premium = ALL_LESSONS.filter((l) => l.isPremium).map((l) => `${l.category}/${l.slug}`);
    expect(
      premium,
      "A lesson was marked isPremium. That flag only draws a badge: the lesson text is sent to EVERY signed-in member in the HTML/RSC payload and in " +
        "generateMetadata, before the client-side prompt runs. Before marking a lesson premium: (1) add a server-side entitlement check (an existing " +
        "Supabase-backed source of truth, never a client flag); (2) make /academy/[category]/[lesson] and the category page member-specific " +
        "(src/lib/renderPolicy.ts) so entitled/unentitled responses are never shared from a cache; (3) withhold premium text from props and metadata " +
        "for unentitled viewers; (4) promote the `exposure model` case below to a normal passing test and extend it to HTML, RSC and API.",
    ).toEqual([]);
  });
});

// ── behavioural: what the lesson page sends to the browser ──
const SECRET = "PREMIUM-ONLY-SENTINEL-TEXT-4f7a";
const lesson = (isPremium: boolean): Lesson =>
  ({
    slug: "g30-probe", category: "beginner", level: "beginner", readMinutes: 1, isPremium,
    title: { en: "Probe", ur: "Probe", rm: "Probe" }, subtitle: { en: "Probe", ur: "Probe", rm: "Probe" },
    relatedIndicatorSlugs: [], relatedLessonSlugs: [],
    content: {
      overview: { en: `${SECRET} overview`, ur: "", rm: "" }, whyItMatters: { en: `${SECRET} why`, ur: "", rm: "" }, explanation: { en: `${SECRET} body`, ur: "", rm: "" },
      pakistanExample: { en: "", ur: "", rm: "" }, misconceptions: { en: "", ur: "", rm: "" }, keyTakeaways: [], examples: [],
    },
    faq: [{ question: { en: "q", ur: "", rm: "" }, answer: { en: `${SECRET} faq`, ur: "", rm: "" } }], quiz: [],
  }) as unknown as Lesson;

async function pageFor(l: Lesson) {
  vi.resetModules();
  vi.doMock("@/lib/academy/registry", () => ({ ALL_LESSONS: [l], CATEGORY_META: [], getLessonByCategoryAndSlug: (c: string, s: string) => (c === l.category && s === l.slug ? l : undefined) }));
  vi.doMock("@/components/academy/LessonView", () => ({ default: function LessonView() { return null; } }));
  const mod = await import("@/app/academy/[category]/[lesson]/page");
  const params = Promise.resolve({ category: l.category, lesson: l.slug });
  const element = (await mod.default({ params })) as { props: { children: { props: Record<string, unknown> } } };
  const meta = await mod.generateMetadata({ params });
  return { clientProps: JSON.stringify(element.props.children.props), metadata: JSON.stringify(meta) };
}

describe("Academy: what the lesson page sends (RSC props of the client component, and the HTML metadata)", () => {
  beforeEach(() => { vi.resetModules(); });

  it("a non-premium lesson is delivered as before: full lesson in the client props and metadata", async () => {
    const { clientProps, metadata } = await pageFor(lesson(false));
    expect(clientProps).toContain(SECRET);
    expect(metadata).toContain(SECRET);
  });

  it("an unknown lesson is a 404 (notFound), not an empty page", async () => {
    vi.resetModules();
    vi.doMock("@/lib/academy/registry", () => ({ ALL_LESSONS: [], CATEGORY_META: [], getLessonByCategoryAndSlug: () => undefined }));
    vi.doMock("@/components/academy/LessonView", () => ({ default: () => null }));
    const mod = await import("@/app/academy/[category]/[lesson]/page");
    await expect(mod.default({ params: Promise.resolve({ category: "beginner", lesson: "nope" }) })).rejects.toThrow();
  });

  // KNOWN GAP (see header). `it.fails` passes while the premium text IS delivered and starts failing the day enforcement works, which forces this
  // case to be promoted to a plain `it` and extended with the entitled/unentitled viewer matrix.
  it.fails("exposure model: premium lesson text is withheld from the RSC payload and the metadata for an unentitled viewer", async () => {
    const { clientProps, metadata } = await pageFor(lesson(true));
    expect(clientProps).not.toContain(SECRET);
    expect(metadata).not.toContain(SECRET);
  });
});
