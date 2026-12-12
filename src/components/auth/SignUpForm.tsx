"use client";

import { useActionState, useState } from "react";
import { signUp, type AuthActionResult } from "@/app/auth/actions";
import { useLanguage } from "@/components/LanguageProvider";
import GoogleSignInButton from "@/components/auth/GoogleSignInButton";
import { AGE_ACK_ERROR, AGE_ACK_FIELD, AGE_ACK_VALUE, splitAcknowledgement } from "@/lib/signupAcknowledgement";

const EMAIL_FORM_ID = "signup-email-form";

const INITIAL_STATE: AuthActionResult = { error: null };

const INPUT_CLASS =
  "w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-sm text-[var(--text-primary)] outline-none transition-colors placeholder:text-[var(--text-muted)] focus:border-neon-blue/50";

export default function SignUpForm({ redirectTo }: { redirectTo: string }) {
  const [state, formAction, pending] = useActionState(signUp, INITIAL_STATE);
  const [acknowledged, setAcknowledged] = useState(false);
  const { t } = useLanguage();

  return (
    <div className="flex flex-col gap-4">
      {/* 18+ / Terms / Privacy acknowledgement: ONE box for both ways of creating an account, placed first so it is seen before either button. It belongs to the
          e-mail form (the `form` attribute: required by the browser there, works without JavaScript) and its state is also sent with Continue with Google. Both
          Server Functions re-check it, and /auth/callback records it (src/lib/signupAcknowledgement.ts). The links open in a new tab so a half-filled form is
          not lost. */}
      <div className="flex items-start gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm">
        <input
          id="signup-age-acknowledgement"
          type="checkbox"
          form={EMAIL_FORM_ID}
          name={AGE_ACK_FIELD}
          value={AGE_ACK_VALUE}
          required
          checked={acknowledged}
          onChange={(e) => setAcknowledged(e.target.checked)}
          data-testid="signup-age-acknowledgement"
          className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-[var(--border)] accent-neon-blue"
        />
        <label htmlFor="signup-age-acknowledgement" className="leading-relaxed text-[var(--text-secondary)]">
          {splitAcknowledgement(t("auth.ageAcknowledgement")).map((part, i) =>
            part.kind === "text" ? (
              <span key={i}>{part.text}</span>
            ) : (
              <a
                key={i}
                href={part.kind === "terms" ? "/terms" : "/privacy"}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-neon-blue underline-offset-2 hover:underline"
              >
                {t(part.kind === "terms" ? "auth.termsOfServiceLink" : "auth.privacyPolicyLink")}
              </a>
            ),
          )}
        </label>
      </div>

      <GoogleSignInButton redirectTo={redirectTo} intent="signup" ageAcknowledged={acknowledged} />
      <form id={EMAIL_FORM_ID} action={formAction} className="flex flex-col gap-4">
        <input type="hidden" name="redirectTo" value={redirectTo} />
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="font-medium text-[var(--text-secondary)]">{t("auth.email")}</span>
          <input type="email" name="email" required autoComplete="email" placeholder={t("auth.emailPlaceholder")} className={INPUT_CLASS} />
        </label>

        <label className="flex flex-col gap-1.5 text-sm">
          <span className="font-medium text-[var(--text-secondary)]">{t("auth.password")}</span>
          <input type="password" name="password" required autoComplete="new-password" minLength={8} placeholder={t("auth.atLeast8")} className={INPUT_CLASS} />
        </label>

        <label className="flex flex-col gap-1.5 text-sm">
          <span className="font-medium text-[var(--text-secondary)]">{t("auth.confirmPassword")}</span>
          <input type="password" name="confirmPassword" required autoComplete="new-password" minLength={8} placeholder="••••••••" className={INPUT_CLASS} />
        </label>

        {state.error && (
          <p role="alert" className="rounded-xl border border-rose-500/20 bg-rose-500/10 px-4 py-2.5 text-sm text-rose-400">
            {state.error === AGE_ACK_ERROR ? t("auth.ageAckRequired") : state.error}
          </p>
        )}

        <button
          type="submit"
          disabled={pending}
          className="mt-1 rounded-xl bg-neon-blue px-4 py-2.5 text-sm font-semibold text-[#05060f] transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          {pending ? t("auth.creatingAccount") : t("auth.createAccountBtn")}
        </button>

        <p className="text-center text-[12px] leading-relaxed text-[var(--text-muted)]">
          {t("auth.termsNote")}
        </p>
      </form>
    </div>
  );
}
