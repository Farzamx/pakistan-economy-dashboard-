// The "Continue with Google" button on /login and /signup (G.24): shown only when the provider is switched on, present on both pages, never nested inside another
// form, carrying only the destination path, and translated. The sign-in pages must be exactly as before while it is off.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LanguageProvider } from "@/components/LanguageProvider";
import GoogleSignInButton from "./GoogleSignInButton";
import LoginForm, { type LoginNotice } from "./LoginForm";
import SignUpForm from "./SignUpForm";
import { en } from "@/lib/i18n/translations/en";
import { rm } from "@/lib/i18n/translations/rm";
import { ur } from "@/lib/i18n/translations/ur";

afterEach(() => vi.unstubAllEnvs());

const wrap = (el: ReturnType<typeof createElement>) => renderToStaticMarkup(createElement(LanguageProvider, null, el));
const login = (notice?: LoginNotice) => wrap(createElement(LoginForm, { redirectTo: "/budget", confirmed: false, notice }));
const signup = () => wrap(createElement(SignUpForm, { redirectTo: "/budget" }));
const decode = (s: string) => s.replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"');

/** True when a <form> opens while another is still open. */
function hasNestedForms(html: string): boolean {
  let depth = 0;
  for (const m of html.matchAll(/<(\/?)form[\s>]/g)) {
    depth += m[1] ? -1 : 1;
    if (depth > 1) return true;
  }
  return false;
}

describe("while Google sign-in is off (the default)", () => {
  it("the button is not rendered anywhere", () => {
    expect(wrap(createElement(GoogleSignInButton, { redirectTo: "/budget" }))).toBe("");
    expect(login()).not.toContain("google-signin");
    expect(signup()).not.toContain("google-signin");
  });
  it("the login and sign-up forms keep their fields, destination and links", () => {
    const l = login();
    expect(l).toContain('name="email"');
    expect(l).toContain('name="password"');
    expect(l).toContain('name="redirectTo" value="/budget"');
    expect(l).toContain('href="/forgot-password"');
    const s = signup();
    expect(s).toContain('name="confirmPassword"');
    expect(s).toContain('name="redirectTo" value="/budget"');
  });
});

describe("while Google sign-in is on", () => {
  const on = () => vi.stubEnv("NEXT_PUBLIC_GOOGLE_SIGNIN_ENABLED", "true");

  it("the login page shows the button above the e-mail form, and keeps the e-mail form", () => {
    on();
    const html = login();
    expect(html).toContain('data-testid="google-signin-button"');
    expect(decode(html)).toContain(en.auth.continueWithGoogle);
    expect(html.indexOf("google-signin-button")).toBeLessThan(html.indexOf('name="email"'));
    expect(html).toContain('name="password"');
    expect(html).toContain('href="/forgot-password"');
  });

  it("the sign-up page shows the same button, and keeps the e-mail form", () => {
    on();
    const html = signup();
    expect(html).toContain('data-testid="google-signin-button"');
    expect(html.indexOf("google-signin-button")).toBeLessThan(html.indexOf('name="email"'));
    expect(html).toContain('name="confirmPassword"');
  });

  it("is never nested inside another form, on either page", () => {
    on();
    expect(hasNestedForms(login())).toBe(false);
    expect(hasNestedForms(signup())).toBe(false);
    expect((login().match(/<form[\s>]/g) ?? []).length).toBe(2);
  });

  it("carries only the destination path, as a hidden field, and nothing else about the visitor", () => {
    on();
    const html = wrap(createElement(GoogleSignInButton, { redirectTo: "/budget?tab=2" }));
    expect((html.match(/<input[^>]*>/g) ?? []).filter((i) => !i.includes('type="hidden"'))).toEqual([]);
    expect(html).toContain('name="redirectTo"');
    expect(html).not.toMatch(/token|secret|client_id|apikey/i);
  });

  it("is a real submit button with the Google mark hidden from screen readers, and an accessible separator", () => {
    on();
    const html = wrap(createElement(GoogleSignInButton, { redirectTo: "/budget" }));
    expect(html).toMatch(/<button[^>]*type="submit"/);
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('role="separator"');
    expect(html).toContain("#4285F4"); // the Google mark keeps Google's colours
    expect(html).toContain("bg-white");
  });

  it("is not disabled before it is pressed", () => {
    on();
    const html = wrap(createElement(GoogleSignInButton, { redirectTo: "/budget" }));
    expect(html).not.toMatch(/<button[^>]*disabled=""/);
    expect(html).toContain('aria-busy="false"');
  });

  it("the cancellation and failure notices show the fixed messages for the exact values the callback sends", () => {
    on();
    const cancelled = login("google-cancelled");
    expect(cancelled).toContain('data-testid="login-notice-google-cancelled"');
    expect(decode(cancelled)).toContain(en.auth.googleCancelled);
    expect(cancelled).not.toContain("login-notice-google-failed");
    const failed = login("google-failed");
    expect(failed).toContain('data-testid="login-notice-google-failed"');
    expect(failed).toContain('role="alert"');
    expect(decode(failed)).toContain(en.auth.googleFailed);
  });
});

describe("the Google texts", () => {
  const keys = ["continueWithGoogle", "redirectingToGoogle", "orUseEmail", "googleCancelled", "googleFailed", "googleUnavailable"] as const;
  it("exist in English, Roman Urdu and Urdu, and the Roman Urdu and Urdu differ from English", () => {
    for (const k of keys) {
      for (const lang of [en, rm, ur]) expect(lang.auth[k].length).toBeGreaterThan(5);
      expect(rm.auth[k]).not.toBe(en.auth[k]);
      expect(ur.auth[k]).not.toBe(en.auth[k]);
    }
  });
  it("name Google but reveal no authentication internals", () => {
    for (const lang of [en, rm, ur]) {
      for (const k of keys) expect(lang.auth[k]).not.toMatch(/token|PKCE|code_verifier|supabase|client id|secret|@|error_description/i);
    }
  });
});
