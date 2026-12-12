// The sign-up 18+ / Terms / Privacy acknowledgement: helper, translations and the form markup. The server-side refusal is tested with the signUp action in
// src/app/auth/authFlow.test.ts; the real browser behaviour (unticked form blocked, links open) is checked by the isolated-build browser run.

import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { en } from "./i18n/translations/en";
import { rm } from "./i18n/translations/rm";
import { ur } from "./i18n/translations/ur";
import { AGE_ACK_FIELD, AGE_ACK_VALUE, hasAgeAcknowledgement, splitAcknowledgement } from "./signupAcknowledgement";

const root = path.resolve(__dirname, "../..");
const read = (f: string) => fs.readFileSync(path.join(root, f), "utf8");
const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};

describe("hasAgeAcknowledgement", () => {
  it("accepts only the exact ticked value", () => {
    expect(hasAgeAcknowledgement(form({ [AGE_ACK_FIELD]: AGE_ACK_VALUE }))).toBe(true);
    for (const v of ["", "on", "true", "1", "YES", " yes"]) expect(hasAgeAcknowledgement(form({ [AGE_ACK_FIELD]: v })), JSON.stringify(v)).toBe(false);
    expect(hasAgeAcknowledgement(form({}))).toBe(false);
    expect(hasAgeAcknowledgement(form({ ageConfirmed: AGE_ACK_VALUE }))).toBe(false);
  });
});

describe("acknowledgement wording", () => {
  it("English matches the approved sentence", () => {
    expect(en.auth.ageAcknowledgement).toBe("I confirm that I am 18 years of age or older and agree to the {terms} and {privacy}.");
    expect(en.auth.termsOfServiceLink).toBe("Terms of Service");
    expect(en.auth.privacyPolicyLink).toBe("Privacy Policy");
  });

  it.each([["en", en], ["rm", rm], ["ur", ur]] as const)("%s has both link slots exactly once, says 18, and claims no age check", (_lang, dict) => {
    const s = dict.auth.ageAcknowledgement;
    expect(s.match(/\{terms\}/g)?.length).toBe(1);
    expect(s.match(/\{privacy\}/g)?.length).toBe(1);
    expect(s).toContain("18");
    expect(s).not.toMatch(/verif|birth/i);
    expect(dict.auth.termsOfServiceLink.trim()).not.toBe("");
    expect(dict.auth.privacyPolicyLink.trim()).not.toBe("");
  });

  it("splits into text and link slots in the language's own order", () => {
    expect(splitAcknowledgement("A {terms} and {privacy}.")).toEqual([
      { kind: "text", text: "A " },
      { kind: "terms" },
      { kind: "text", text: " and " },
      { kind: "privacy" },
      { kind: "text", text: "." },
    ]);
    expect(splitAcknowledgement(ur.auth.ageAcknowledgement).filter((p) => p.kind !== "text").map((p) => p.kind)).toEqual(["terms", "privacy"]);
  });
});

describe("sign-up form markup", () => {
  const src = read("src/components/auth/SignUpForm.tsx");

  it("has one required checkbox carrying the value the server checks, labelled for screen readers", () => {
    expect(src.match(/type="checkbox"/g)?.length).toBe(1);
    expect(src).toMatch(/id="signup-age-acknowledgement"[\s\S]{0,40}type="checkbox"[\s\S]{0,40}form=\{EMAIL_FORM_ID\}[\s\S]{0,40}name=\{AGE_ACK_FIELD\}[\s\S]{0,40}value=\{AGE_ACK_VALUE\}[\s\S]{0,20}required/);
    expect(src).toMatch(/<label htmlFor="signup-age-acknowledgement"/);
  });

  it("links to /terms and /privacy in a new tab without giving the new tab access to the form page", () => {
    expect(src).toMatch(/href=\{part\.kind === "terms" \? "\/terms" : "\/privacy"\}/);
    expect(src).toMatch(/target="_blank"\s+rel="noopener noreferrer"/);
    for (const p of ["src/app/terms/page.tsx", "src/app/privacy/page.tsx"]) expect(fs.existsSync(path.join(root, p)), p).toBe(true);
  });

  it("ONE box serves both ways of signing up: it comes before the Google button and the e-mail form, belongs to the e-mail form, and is sent with Google", () => {
    const box = src.indexOf('type="checkbox"');
    const google = src.indexOf("<GoogleSignInButton");
    const emailForm = src.indexOf("<form id={EMAIL_FORM_ID} action={formAction}");
    expect(box).toBeGreaterThan(-1);
    expect(google).toBeGreaterThan(box);
    expect(emailForm).toBeGreaterThan(google);
    expect(src).toMatch(/const EMAIL_FORM_ID = "signup-email-form"/);
    expect(src).toMatch(/<GoogleSignInButton redirectTo=\{redirectTo\} intent="signup" ageAcknowledged=\{acknowledged\} \/>/);
    const button = read("src/components/auth/GoogleSignInButton.tsx");
    expect(button).toMatch(/intent === "signup" && ageAcknowledged && <input type="hidden" name=\{AGE_ACK_FIELD\} value=\{AGE_ACK_VALUE\} \/>/);
  });

  it("the login and reset forms are untouched: no acknowledgement there", () => {
    for (const f of ["src/app/login/page.tsx", "src/app/forgot-password/page.tsx", "src/app/reset-password/page.tsx"]) expect(read(f), f).not.toMatch(/AGE_ACK|ageAcknowledg/);
    const actions = read("src/app/auth/actions.ts");
    const signInBody = actions.slice(actions.indexOf("export async function signIn("), actions.indexOf("export async function signInWithGoogle("));
    expect(signInBody).not.toMatch(/AgeAcknowledg|AGE_ACK/);
  });
});
