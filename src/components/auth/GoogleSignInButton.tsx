"use client";

// "Continue with Google": one button for new and returning members. It renders nothing unless the Google provider has been switched on for this build
// (NEXT_PUBLIC_GOOGLE_SIGNIN_ENABLED), so the sign-in pages stay exactly as they were until the provider is configured.
//
// It is its own <form> (a Server Function, progressively enhanced): the pages place it ABOVE the e-mail form, never inside it (forms cannot nest). While the
// request is in flight the button is disabled and says so, so a double click cannot start two attempts. The Google "G" is Google's own four-colour mark on a white
// button with dark text, the treatment Google's branding rules give for both light and dark pages; it keeps its colours in both of PEIC's themes.

import { useActionState } from "react";
import { signInWithGoogle, type AuthActionResult } from "@/app/auth/actions";
import { useLanguage } from "@/components/LanguageProvider";
import { GOOGLE_ERROR_AGE_ACK, GOOGLE_ERROR_UNAVAILABLE, googleSignInEnabled } from "@/lib/googleAuth";
import { AGE_ACK_FIELD, AGE_ACK_VALUE } from "@/lib/signupAcknowledgement";

const INITIAL_STATE: AuthActionResult = { error: null };

function GoogleMark() {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 48 48" width="18" height="18" className="shrink-0">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

/**
 * `intent="signup"` (the sign-up page): the button also sends the page's 18+ / Terms / Privacy box (`ageAcknowledged`, owned by the page so one box serves both the
 * Google button and the e-mail form). The server refuses a sign-up Google attempt without it. Without JavaScript the box's state cannot reach this form, so the
 * server refuses (fails closed) and the member can use the e-mail form, whose own box works without JavaScript.
 */
export default function GoogleSignInButton({ redirectTo, intent = "login", ageAcknowledged = false }: { redirectTo: string; intent?: "login" | "signup"; ageAcknowledged?: boolean }) {
  const [state, formAction, pending] = useActionState(signInWithGoogle, INITIAL_STATE);
  const { t } = useLanguage();
  if (!googleSignInEnabled()) return null;

  return (
    <div className="flex flex-col gap-4" data-testid="google-signin">
      <form action={formAction} className="flex flex-col gap-2">
        <input type="hidden" name="redirectTo" value={redirectTo} />
        <input type="hidden" name="intent" value={intent} />
        {intent === "signup" && ageAcknowledged && <input type="hidden" name={AGE_ACK_FIELD} value={AGE_ACK_VALUE} />}
        <button
          type="submit"
          disabled={pending}
          aria-busy={pending}
          data-testid="google-signin-button"
          className="flex min-h-11 w-full items-center justify-center gap-3 rounded-xl border border-[#dadce0] bg-white px-4 py-2.5 text-sm font-medium text-[#1f1f1f] shadow-sm transition-colors hover:bg-[#f8f9fa] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4285F4] disabled:cursor-not-allowed disabled:opacity-70"
        >
          <GoogleMark />
          <span>{pending ? t("auth.redirectingToGoogle") : t("auth.continueWithGoogle")}</span>
        </button>
        {state.error && (
          <p role="alert" data-testid="google-signin-error" className="rounded-xl border border-rose-500/20 bg-rose-500/10 px-4 py-2.5 text-sm text-rose-400">
            {state.error === GOOGLE_ERROR_UNAVAILABLE ? t("auth.googleUnavailable") : state.error === GOOGLE_ERROR_AGE_ACK ? t("auth.googleAgeAckMissing") : t("auth.googleFailed")}
          </p>
        )}
      </form>

      <div className="flex items-center gap-3 text-xs text-[var(--text-muted)]" role="separator" aria-label={t("auth.orUseEmail")}>
        <span className="h-px flex-1 bg-[var(--border)]" />
        <span>{t("auth.orUseEmail")}</span>
        <span className="h-px flex-1 bg-[var(--border)]" />
      </div>
    </div>
  );
}
