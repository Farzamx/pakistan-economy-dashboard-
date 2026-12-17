// G.44: the public homepage "/" is restored, "/home" is a permanent redirect to it, and the public marketing header and footer link only to what a guest can
// open (or say plainly when a destination needs a free account). These tests read the real lists and sources the pages render, and check them against the
// access policy itself (decideAccess), so a link can never claim to be open while the proxy protects it.

import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

// next/font only runs inside the Next compiler; nothing under test depends on the fonts.
vi.mock("@/lib/marketingFonts", () => ({ marketingFontVariables: "" }));

import { decideAccess, isPublicUrl, requiresLogin } from "./accessPolicy";
import {
  CONTACT_EMAIL,
  DOWNLOAD_LINK,
  HOME_DESCRIPTION,
  HOME_ORGANIZATION_JSON_LD,
  HOME_SOCIAL_DESCRIPTION,
  HOME_TITLE,
  HOME_URL,
  MARKETING_FOOTER_LINKS,
  MARKETING_NAV_LINKS,
  MEMBER_LINKS,
} from "./marketingSite";
import { SITE_URL } from "./seoConfig";
import { hasSessionCookieHint } from "@/components/marketing/useMarketingSession";
import { NEEDS_FREE_ACCOUNT, OPEN_TO_EVERYONE } from "@/components/marketing/sections/AccessSection";
import sitemap from "@/app/sitemap";
import robots from "@/app/robots";

const SRC = path.resolve(__dirname, "..");
const read = (rel: string) => fs.readFileSync(path.join(SRC, rel), "utf8");
const pathOf = (href: string) => href.split("#")[0].split("?")[0] || "/";
/** Source without its comments (so a comment that explains what was removed does not count as the thing itself). */
const code = (rel: string) => read(rel).replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

/** A link is "direct" when following it answers 200 for a guest or, for a members-only page, the sign-in redirect: never a redirect hop or a 404. */
function isDirect(href: string) {
  const d = decideAccess(pathOf(href));
  return d.action === "allow" || d.action === "members";
}

describe("G44-A: the homepage and its old alias", () => {
  it("/ is a public page and /home a permanent redirect to it, so there is one homepage URL and no chain", () => {
    expect(decideAccess("/")).toEqual({ action: "allow", kind: "public-page", session: "refresh" });
    expect(decideAccess("/home")).toEqual({ action: "redirect", to: "/", status: 308 });
    expect(decideAccess("/home/")).toEqual({ action: "redirect", to: "/", status: 308 });
    expect(requiresLogin("/")).toBe(false);
  });

  it("the page at / renders the landing page with its own metadata; /home is only a permanent redirect (second layer behind the proxy)", () => {
    const root = read("app/page.tsx");
    expect(root).toContain("<LandingPage />");
    expect(root).toMatch(/title: \{ absolute: HOME_TITLE \}/);
    expect(root).toMatch(/alternates: \{ canonical: HOME_URL \}/);
    expect(root).not.toMatch(/\bredirect\(|cookies\(|headers\(|getUser|createClient/); // nothing per-visitor on the server: the HTML is the same for everyone
    const home = read("app/home/page.tsx");
    expect(home).toContain('permanentRedirect("/")');
    expect(home).not.toMatch(/export const metadata|LandingPage/);
  });

  it("the proxy answers the /home redirect with the decision's status (308), not a hard-coded 307", () => {
    const proxy = read("proxy.ts");
    expect(proxy).toMatch(/status: decision\.status/);
  });
});

describe("G44 SEO: canonical, title, description, social and structured data", () => {
  it("the canonical is the www origin exactly as Next.js renders it for the root, and the sitemap lists the identical string exactly once", async () => {
    expect(HOME_URL).toBe("https://www.pakeconintel.com");
    expect(HOME_URL).toBe(SITE_URL);
    const urls = (await sitemap()).map((e) => e.url);
    expect(urls.filter((u) => u === HOME_URL)).toHaveLength(1);
    expect(urls).not.toContain(`${SITE_URL}/`); // no second spelling of the same page
    expect(urls).not.toContain(`${SITE_URL}/home`);
    for (const u of urls) expect(isPublicUrl(u), u).toBe(true);
  });

  it("robots.txt does not block the homepage", () => {
    const rules = JSON.stringify(robots().rules);
    expect(rules).not.toMatch(/"disallow":\s*\[?[^\]]*"\/"[,\]]/);
  });

  it("has a title and description of its own, distinct from the Overview's", () => {
    const overview = read("app/overview/page.tsx");
    expect(HOME_TITLE).toMatch(/^PEIC — /);
    expect(overview).not.toContain(HOME_TITLE);
    expect(HOME_DESCRIPTION.length).toBeLessThanOrEqual(160);
    expect(HOME_DESCRIPTION.length).toBeGreaterThan(70);
    expect(HOME_SOCIAL_DESCRIPTION.length).toBeGreaterThan(30);
  });

  it("the description is honest about access: no 'free to use' or 'no sign-up', and it says the rest needs an account", () => {
    for (const s of [HOME_DESCRIPTION, HOME_SOCIAL_DESCRIPTION]) {
      expect(s).not.toMatch(/free to use|no sign[- ]?up|no account|no login/i);
    }
    expect(HOME_DESCRIPTION).toMatch(/free account/i);
  });

  it("the structured data describes an independent website and claims no government affiliation or endorsement", () => {
    const ld = HOME_ORGANIZATION_JSON_LD;
    expect(ld["@type"]).toBe("Organization");
    expect(ld.url).toBe(HOME_URL);
    expect(ld.email).toBe(CONTACT_EMAIL);
    expect(ld.description).toMatch(/independent/i);
    expect(ld.description).toMatch(/not affiliated with, or endorsed by/i);
    const json = JSON.stringify(ld);
    expect(json).not.toMatch(/GovernmentOrganization|parentOrganization|memberOf|"official (site|website|source)"|funder|sponsor/i);
    // The logo it names exists in the build.
    expect(fs.existsSync(path.join(SRC, "app", "icon.png"))).toBe(true);
  });

  it("no homepage text claims PEIC is official or government-run", () => {
    for (const f of [
      "components/marketing/Hero.tsx",
      "components/marketing/sections/AccessSection.tsx",
      "components/marketing/sections/ClosingCta.tsx",
      "components/marketing/sections/WhatPeicDoes.tsx",
      "components/marketing/MarketingFooter.tsx",
    ]) {
      const s = code(f);
      expect(s, f).not.toMatch(/\b(an?|the) official (site|website|portal|source of)\b|government[- ](run|owned|backed|affiliated)|endorsed by (the )?(SBP|State Bank|PBS|government|Finance Division)/i);
      expect(s, f).not.toMatch(/free to use\./i);
    }
  });
});

describe("G44-B: the homepage says what is open and what needs a free account", () => {
  it("every 'Open to everyone' link really is open to a guest", () => {
    expect(OPEN_TO_EVERYONE.map((l) => l.href)).toEqual(["/overview", "/pakistan-government-debt", "/methodology", "/about"]);
    for (const l of OPEN_TO_EVERYONE) expect(decideAccess(l.href).action, l.href).toBe("allow");
  });

  it("the members-only features are listed as text, not links, and name the Debt Tracker, indicators, tools and downloads", () => {
    const joined = NEEDS_FREE_ACCOUNT.join(" | ");
    for (const w of [/Debt Tracker/, /indicator/i, /Decision Support Lab/, /download/i]) expect(joined).toMatch(w);
    const src = read("components/marketing/sections/AccessSection.tsx");
    expect(src).toMatch(/NEEDS_FREE_ACCOUNT\.map\(\(item\) => \(\s*<li/);
    expect(src).not.toMatch(/NEEDS_FREE_ACCOUNT\.map\([^)]*\)\s*=>\s*\(\s*<Link/);
  });

  it("the landing page renders the access section, and the Lab section says its calculators need a free account", () => {
    expect(read("components/marketing/LandingPage.tsx")).toMatch(/<AccessSection \/>/);
    const lab = read("components/marketing/sections/DecisionSupportLabSection.tsx");
    expect(lab).toContain('data-testid="lab-members-note"');
    expect(lab).toMatch(/needs a free account/);
    expect(lab).toContain('rel="nofollow"');
    // Every calculator the Lab section links is members-only, so the note is true for each of them.
    const hrefs = [...lab.matchAll(/href: "([^"]+)"/g)].map((m) => m[1]);
    expect(hrefs.length).toBeGreaterThanOrEqual(5);
    for (const h of hrefs) expect(requiresLogin(h), h).toBe(true);
  });

  it("the product preview is decorative and cannot be tabbed into (inert), and its KPI card carries no link to a members-only page", () => {
    const preview = read("components/marketing/sections/InsidePlatformSection.tsx");
    expect(preview).toMatch(/\binert\b/);
    expect(preview).toContain("<KpiCard {...cpiKpi} showLearnMore={false} />");
    expect(read("components/KpiCard.tsx")).toMatch(/seoSlug && showLearnMore &&/);
  });
});

describe("G44-D: the public header and footer link only to direct, honest destinations", () => {
  const ALL: { where: string; href: string; members?: boolean }[] = [
    ...MARKETING_NAV_LINKS.map((l) => ({ where: "nav", ...l })),
    ...MARKETING_FOOTER_LINKS.map((l) => ({ where: "footer", ...l })),
    { where: "nav", ...DOWNLOAD_LINK },
    { where: "member", ...MEMBER_LINKS.dashboard },
    { where: "member", ...MEMBER_LINKS.account },
  ];

  it("no link goes through a redirect (/home, /?section=) or to a page that does not exist", () => {
    for (const l of ALL) {
      expect(l.href, `${l.where} ${l.href}`).not.toMatch(/^\/home\b|[?&]section=/);
      expect(isDirect(l.href), `${l.where} ${l.href}`).toBe(true);
    }
  });

  it("a link is flagged members-only exactly when the access policy protects it", () => {
    for (const l of ALL) expect(Boolean(l.members), `${l.where} ${l.href}`).toBe(requiresLogin(l.href));
  });

  it("the header and the footer do not present the members-only /contact or /site-map as public, and those pages stay members-only", () => {
    for (const l of [...MARKETING_NAV_LINKS, ...MARKETING_FOOTER_LINKS]) expect(pathOf(l.href), l.href).not.toMatch(/^\/(contact|site-map)$/);
    for (const f of ["components/marketing/MarketingNav.tsx", "components/marketing/MarketingFooter.tsx"]) {
      expect(code(f), f).not.toMatch(/["'`]\/(contact|site-map|home)["'`]|\?section=/);
    }
    expect(decideAccess("/contact")).toEqual({ action: "members", surface: "page" });
    expect(decideAccess("/site-map")).toEqual({ action: "members", surface: "page" });
  });

  it("the footer's public contact is the already-published feedback address", () => {
    expect(CONTACT_EMAIL).toBe("feedback.peic@gmail.com");
    expect(read("components/marketing/MarketingFooter.tsx")).toContain("mailto:${CONTACT_EMAIL}");
    expect(read("app/about/page.tsx")).toContain(CONTACT_EMAIL);
  });

  it("the wordmark links straight to /, and the app's Back to site goes straight to / as well", () => {
    expect(read("components/marketing/MarketingNav.tsx")).toMatch(/<Link\s+href="\/"/);
    expect(read("lib/appNav.ts")).toMatch(/id: "back-to-site", href: "\/"/);
  });

  it("the Download shortcut tells a guest it needs a free account (icon, accessible text and tooltip)", () => {
    const nav = read("components/marketing/MarketingNav.tsx");
    expect((nav.match(/data-members-only=\{isMember \? undefined : "true"\}/g) ?? []).length).toBe(2); // desktop link and phone icon
    expect(nav).toMatch(/const MEMBERS_NOTE = "Free account required"/);
    expect((nav.match(/!isMember && <span/g) ?? []).length).toBe(2); // the desktop link's sr-only text and the drawer's visible note
  });

  it("the desktop links and the mobile drawer read the same list", () => {
    const nav = read("components/marketing/MarketingNav.tsx");
    expect(nav).toMatch(/const NAV_LINKS = MARKETING_NAV_LINKS/);
    expect((nav.match(/NAV_LINKS\.map/g) ?? []).length).toBe(2);
  });
});

describe("G44-C: the header's signed-in state is decided in the browser by Supabase, never by a cookie alone", () => {
  it("recognises only Supabase's own session cookie name as a hint", () => {
    expect(hasSessionCookieHint("")).toBe(false);
    expect(hasSessionCookieHint("theme=dark; peic-x=1")).toBe(false);
    expect(hasSessionCookieHint("sb-abcdefghijklmnopqrst-auth-token=xyz")).toBe(true);
    expect(hasSessionCookieHint("a=1; sb-abcdefghijklmnopqrst-auth-token.0=xyz")).toBe(true);
    expect(hasSessionCookieHint("not-sb-abc-auth-token=1")).toBe(false);
    expect(hasSessionCookieHint("sb-abc-auth-token-code-verifier=1")).toBe(false);
  });

  it("a hint alone never makes a visitor a member: the state comes from auth.getUser(), and an error means guest", () => {
    const hook = read("components/marketing/useMarketingSession.ts");
    expect(hook).toContain("auth.getUser()");
    expect(hook).toMatch(/setVerified\(data\.user \? "member" : "guest"\)/);
    expect(hook).toMatch(/\.catch\(\(\) => \{[\s\S]*?setVerified\("guest"\)/);
    expect(hook).toMatch(/if \(!hint\) return "guest";/);
    expect(hook).not.toMatch(/localStorage|sessionStorage|getSession\(/);
  });

  it("the server renders the same HTML for everyone: neither the header nor the homepage reads cookies or the session on the server", () => {
    for (const f of ["components/marketing/MarketingNav.tsx", "components/marketing/LandingPage.tsx", "app/page.tsx", "components/ConditionalAppChrome.tsx"]) {
      expect(read(f), f).not.toMatch(/from "next\/headers"|@\/lib\/supabase\/server/);
    }
    expect(read("components/marketing/MarketingNav.tsx")).toMatch(/^"use client";/);
  });
});

describe("G44-E: the government debt page labels its members-only links", () => {
  it("uses the policy-driven link for every link to a members-only page", () => {
    const page = read("app/pakistan-government-debt/page.tsx");
    for (const href of ["/pakistan-fiscal-deficit", "/pakistan-external-debt", "/pakistan-t-bill-rates", "/pakistan-bond-yields", "/debt-tracker"]) {
      expect(requiresLogin(href), href).toBe(true);
      expect(page, href).toContain(`<MembersAwareLink href="${href}"`);
      expect(page, href).not.toContain(`<Link href="${href}"`);
    }
    expect(page).toContain('data-testid="members-link-legend"');
  });

  it("the policy-driven link marks a protected destination (lock, accessible text, nofollow) and leaves a public one plain", () => {
    const src = read("components/seo/MembersAwareLink.tsx");
    expect(src).toMatch(/if \(!requiresLogin\(href\)\)/);
    expect(src).toContain('rel="nofollow"');
    expect(src).toContain('data-members-only="true"');
    expect(src).toMatch(/sr-only/);
  });
});

describe("G44.1: the app logo and the 404 page lead only to public pages", () => {
  it("the app header's wordmark links straight to the homepage /, with its accessible name", () => {
    const header = read("components/shell/AppHeader.tsx");
    expect(header).toMatch(/<Link\s+href="\/"\s+aria-label="PEIC — Pakistan Economic Intelligence Center, home"/);
    expect(header).not.toMatch(/<Link\s+href="\/overview"\s+aria-label="PEIC/);
  });

  it("the 404 page links only to existing pages open to everyone, never to /site-map, and echoes nothing", async () => {
    const { NOT_FOUND_HTML } = await import("./notFoundPage");
    const hrefs = [...NOT_FOUND_HTML.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
    expect(hrefs).toEqual(["/", "/overview", "/pakistan-government-debt", "/methodology", "/about"]);
    for (const h of hrefs) expect(decideAccess(h).action, h).toBe("allow");
    expect(NOT_FOUND_HTML).not.toMatch(/site-map|\/contact|<script/);
    expect(NOT_FOUND_HTML).toMatch(/<nav aria-label="Public pages">/);
  });
});
