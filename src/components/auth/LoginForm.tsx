"use client";

import { useActionState } from "react";
import Link from "next/link";
import { signIn, type AuthActionResult } from "@/app/auth/actions";
import { useLanguage } from "@/components/LanguageProvider";
import GoogleSignInButton from "@/components/auth/GoogleSignInButton";

const INITIAL_STATE: AuthActionResult = { error: null };

const INPUT_CLASS =
  "w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-sm text-[var(--text-primary)] outline-none transition-colors placeholder:text-[var(--text-muted)] focus:border-neon-blue/50";

/** Why the visitor is on the login page, when it is not a plain visit: the one message shown above the form. */
export type LoginNotice = "callback-failed" | "password-updated" | "password-updated-mailbox-verified" | "google-cancelled" | "google-failed" | "google-needs-verification" | null;

export default function LoginForm({ redirectTo, confirmed, notice = null }: { redirectTo: string; confirmed: boolean; notice?: LoginNotice }) {
  const [state, formAction, pending] = useActionState(signIn, INITIAL_STATE);
  const { t } = useLanguage();

  return (
    <div className="flex flex-col gap-4">
      {notice === "password-updated" && (
        <p role="status" data-testid="login-notice-password-updated" className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-400">
          {t("auth.passwordUpdated")}
        </p>
      )}

      {notice === "password-updated-mailbox-verified" && (
        <p role="status" data-testid="login-notice-password-updated-mailbox-verified" className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-400">
          {t("auth.passwordUpdatedMailboxVerified")}
        </p>
      )}

      {notice === "callback-failed" && (
        <p role="alert" data-testid="login-notice-callback-failed" className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-4 py-2.5 text-sm text-amber-300">
          {t("auth.callbackFailed")}
        </p>
      )}

      {notice === "google-cancelled" && (
        <p role="status" data-testid="login-notice-google-cancelled" className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-4 py-2.5 text-sm text-amber-300">
          {t("auth.googleCancelled")}
        </p>
      )}

      {notice === "google-failed" && (
        <p role="alert" data-testid="login-notice-google-failed" className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-4 py-2.5 text-sm text-amber-300">
          {t("auth.googleFailed")}
        </p>
      )}

      {notice === "google-needs-verification" && (
        <p role="alert" data-testid="login-notice-google-needs-verification" className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-4 py-2.5 text-sm text-amber-300">
          {t("auth.googleNeedsVerification")}
        </p>
      )}

      {confirmed && (
        <p className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-400">
          {t("auth.accountCreated")}
        </p>
      )}

      <GoogleSignInButton redirectTo={redirectTo} />

      <form action={formAction} className="flex flex-col gap-4">
        <input type="hidden" name="redirectTo" value={redirectTo} />
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="font-medium text-[var(--text-secondary)]">{t("auth.email")}</span>
          <input type="email" name="email" required autoComplete="email" placeholder={t("auth.emailPlaceholder")} className={INPUT_CLASS} />
        </label>

        <label className="flex flex-col gap-1.5 text-sm">
          <span className="font-medium text-[var(--text-secondary)]">{t("auth.password")}</span>
          <input type="password" name="password" required autoComplete="current-password" placeholder="••••••••" className={INPUT_CLASS} />
        </label>

        <div className="flex justify-end">
          <Link href="/forgot-password" className="text-xs text-neon-blue hover:underline">
            {t("auth.forgotPassword")}
          </Link>
        </div>

        {state.error && (
          <p className="rounded-xl border border-rose-500/20 bg-rose-500/10 px-4 py-2.5 text-sm text-rose-400">{state.error}</p>
        )}

        <button
          type="submit"
          disabled={pending}
          className="mt-1 rounded-xl bg-neon-blue px-4 py-2.5 text-sm font-semibold text-[#05060f] transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          {pending ? t("auth.signingIn") : t("auth.logInBtn")}
        </button>
      </form>
    </div>
  );
}
