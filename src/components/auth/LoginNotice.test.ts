// The login page's two notices (G.23): a failed e-mail link, and a finished password change. They are shown for the exact values the app itself sends, never for
// arbitrary query text, in all three languages, and they do not disturb the existing messages or the form.

import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LanguageProvider } from "@/components/LanguageProvider";
import LoginForm, { type LoginNotice } from "./LoginForm";
import { en } from "@/lib/i18n/translations/en";
import { rm } from "@/lib/i18n/translations/rm";
import { ur } from "@/lib/i18n/translations/ur";

const render = (notice: LoginNotice | undefined, confirmed = false) =>
  renderToStaticMarkup(createElement(LanguageProvider, null, createElement(LoginForm, { redirectTo: "/budget", confirmed, notice })));
const decode = (s: string) => s.replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"');

describe("LoginForm notices", () => {
  it("a plain visit shows no notice", () => {
    const html = render(undefined);
    expect(html).not.toContain("login-notice-");
    expect(html).toContain('name="email"');
  });

  it("a failed e-mail link shows the callback-failure message (and only that notice)", () => {
    const html = render("callback-failed");
    expect(html).toContain('data-testid="login-notice-callback-failed"');
    expect(html).toContain('role="alert"');
    expect(decode(html)).toContain(en.auth.callbackFailed);
    expect(html).not.toContain("login-notice-password-updated");
  });

  it("a finished password change shows the confirmation (and only that notice)", () => {
    const html = render("password-updated");
    expect(html).toContain('data-testid="login-notice-password-updated"');
    expect(html).toContain('role="status"');
    expect(decode(html)).toContain(en.auth.passwordUpdated);
    expect(html).not.toContain("login-notice-callback-failed");
  });

  it("the form, the forgot-password link, the destination and the existing 'account created' message are unchanged", () => {
    const html = render("callback-failed", true);
    expect(html).toContain('name="redirectTo" value="/budget"');
    expect(html).toContain('name="password"');
    expect(html).toContain('href="/forgot-password"');
    expect(decode(html)).toContain(en.auth.accountCreated);
  });

  it("neither message reveals authentication internals (no error code, token, provider text or address)", () => {
    for (const lang of [en, rm, ur]) {
      for (const text of [lang.auth.callbackFailed, lang.auth.passwordUpdated]) {
        expect(text.length).toBeGreaterThan(20);
        expect(text).not.toMatch(/auth-callback-failed|invalid flow state|code_verifier|PKCE|token|supabase|@/i);
      }
    }
  });

  it("both messages exist in English, Roman Urdu and Urdu", () => {
    for (const lang of [en, rm, ur]) {
      expect(lang.auth.callbackFailed).toBeTruthy();
      expect(lang.auth.passwordUpdated).toBeTruthy();
    }
    expect(new Set([en.auth.callbackFailed, rm.auth.callbackFailed, ur.auth.callbackFailed]).size).toBe(3);
    expect(new Set([en.auth.passwordUpdated, rm.auth.passwordUpdated, ur.auth.passwordUpdated]).size).toBe(3);
  });
});

describe("the 'account created' notice after sign-up (/login?confirm=1)", () => {
  // Production has Confirm email OFF: Supabase sends no confirmation e-mail, so the notice must not tell anyone to check their inbox.
  const EXPECTED = {
    en: "Account created — you can now sign in below with your email and password.",
    rm: "Account ban gaya — ab aap neeche apni email aur password se sign in kar sakte hain.",
    ur: "اکاؤنٹ بن گیا — اب آپ نیچے اپنی ای میل اور پاس ورڈ سے سائن ان کر سکتے ہیں۔",
  };

  it("has the exact corrected wording in English, Roman Urdu and Urdu", () => {
    expect(en.auth.accountCreated).toBe(EXPECTED.en);
    expect(rm.auth.accountCreated).toBe(EXPECTED.rm);
    expect(ur.auth.accountCreated).toBe(EXPECTED.ur);
  });

  it("never asks the member to check their e-mail or confirm, in any language", () => {
    expect(en.auth.accountCreated).not.toMatch(/check your|confirm|inbox|verif/i);
    expect(rm.auth.accountCreated).not.toMatch(/tasdeeq|check karein|inbox/i);
    expect(ur.auth.accountCreated).not.toContain("تصدیق");
    expect(ur.auth.accountCreated).not.toContain("چیک");
  });

  it("is shown for confirm=1 (the redirect sign-up sends) and not otherwise", () => {
    expect(decode(render(undefined, true))).toContain(EXPECTED.en);
    expect(decode(render(undefined, false))).not.toContain(EXPECTED.en);
    const page = fs.readFileSync(path.resolve(__dirname, "..", "..", "app", "login", "page.tsx"), "utf8");
    expect(page).toContain('const confirmed = params.confirm === "1";');
    const actions = fs.readFileSync(path.resolve(__dirname, "..", "..", "app", "auth", "actions.ts"), "utf8");
    expect(actions).toContain("redirect(`/login?confirm=1&next=${encodeURIComponent(destination)}`);");
  });
});

describe("the login page chooses the notice only from exact values", () => {
  const src = fs.readFileSync(path.resolve(__dirname, "..", "..", "app", "login", "page.tsx"), "utf8");

  it("maps error=auth-callback-failed, the three Google values, and reset=1, and nothing else", () => {
    // the chain of exact comparisons, in this order; any other query text falls through to null
    const chain = src.slice(src.indexOf("const notice: LoginNotice"), src.indexOf("null;", src.indexOf("const notice: LoginNotice")) + 5).replace(/\s+/g, " ");
    expect(chain).toBe(
      'const notice: LoginNotice = params.error === "auth-callback-failed" ? "callback-failed" : params.error === "google-cancelled" || params.error === "google-failed" || params.error === "google-needs-verification" ? params.error : params.reset === "1" ? (params.mailbox === "1" && googleSignInEnabled() ? "password-updated-mailbox-verified" : "password-updated") : null;',
    );
    expect(src).toContain("notice={notice}");
  });

  it("never echoes the raw query text into the page", () => {
    expect(src).not.toMatch(/\{params\.(error|reset)\}/);
  });

  it("keeps the validated return destination", () => {
    expect(src).toContain("safeRedirectPath(requestedDestination)");
  });
});

describe("the account-linking notice (google-needs-verification)", () => {
  it("shows one fixed alert, and keeps the password form, the forgot-password link and the Google button", () => {
    const html = render("google-needs-verification");
    expect(html).toContain('data-testid="login-notice-google-needs-verification"');
    expect(html).toContain('role="alert"');
    expect(decode(html)).toContain(en.auth.googleNeedsVerification);
    expect(html).not.toContain("login-notice-google-failed");
    expect(html).not.toContain("login-notice-callback-failed");
    expect(html).toContain('name="email"');
    expect(html).toContain('name="password"');
    expect(html).toContain('href="/forgot-password"');
  });

  it("exists in English, Roman Urdu and Urdu, all different, and says verification is needed", () => {
    const all = [en, rm, ur].map((l) => l.auth.googleNeedsVerification);
    for (const text of all) expect(text.length).toBeGreaterThan(60);
    expect(new Set(all).size).toBe(3);
    expect(en.auth.googleNeedsVerification).toMatch(/verified/i);
    expect(rm.auth.googleNeedsVerification).toMatch(/tasdeeq/i);
    expect(ur.auth.googleNeedsVerification).toContain("تصدیق");
  });

  it("reveals no provider detail, identity information, address, token or error code in any language", () => {
    for (const text of [en, rm, ur].map((l) => l.auth.googleNeedsVerification)) {
      expect(text).not.toMatch(/identity|identities|provider|supabase|token|PKCE|google-needs|email_verified|@|\d{3,}/i);
    }
  });
});

describe("the password-reset notice that also confirms the address (migration 0061)", () => {
  it("shows its own confirmation, and not the plain one", () => {
    const html = render("password-updated-mailbox-verified");
    expect(html).toContain('data-testid="login-notice-password-updated-mailbox-verified"');
    expect(html).toContain('role="status"');
    expect(decode(html)).toContain(en.auth.passwordUpdatedMailboxVerified);
    expect(html).not.toContain('data-testid="login-notice-password-updated"');
    expect(html).toContain('name="password"');
  });

  it("exists in all three languages, differs between them, and reveals nothing internal", () => {
    const texts = [en, rm, ur].map((l) => l.auth.passwordUpdatedMailboxVerified);
    expect(new Set(texts).size).toBe(3);
    for (const t of texts) {
      expect(t.length).toBeGreaterThan(40);
      expect(t).not.toMatch(/supabase|token|secret|recovery|0061|rpc|@/i);
    }
  });

  it("the Google refusal notice now tells the member how to enable Google (reset the password once), in every language", () => {
    for (const lang of [en, rm, ur]) expect(lang.auth.googleNeedsVerification).toContain(lang.auth.forgotPassword); // the link label as the page shows it
  });

  it("the wording that mentions Google is chosen only when Google sign-in is switched on, and only for mailbox=1 exactly", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "..", "..", "app", "login", "page.tsx"), "utf8");
    expect(src).toContain('params.mailbox === "1" && googleSignInEnabled()');
    expect(src).not.toMatch(/\{params\.mailbox\}/);
  });
});
