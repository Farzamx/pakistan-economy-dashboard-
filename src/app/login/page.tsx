import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import AuthShell from "@/components/auth/AuthShell";
import LoginRequiredNotice from "@/components/auth/LoginRequiredNotice";
import LoginForm, { type LoginNotice } from "@/components/auth/LoginForm";
import { T } from "@/components/T";
import { authUrlFor, destinationParam, requiresLogin, safeRedirectPath } from "@/lib/accessPolicy";
import { googleSignInEnabled } from "@/lib/googleAuth";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Log In — Pakistan Economic Intelligence Center",
  description: "Log in to open the Pakistan Economic Intelligence Center dashboards, indicators, workshops and tools.",
  robots: { index: false, follow: false },
};

interface PageProps {
  searchParams: Promise<{ next?: string; redirect?: string; confirm?: string; error?: string; reset?: string; mailbox?: string }>;
}

export default async function LoginPage({ searchParams }: PageProps) {
  const params = await searchParams;
  // Where to go after signing in. Only a path on this site is accepted (open-redirect guard); anything else falls back to the Overview.
  // `next` is the parameter the app sends (G.24); the older `redirect` is still read.
  const requestedDestination = destinationParam(params);
  const redirectTo = safeRedirectPath(requestedDestination);
  // The notice appears only when a guest was sent here from a protected page (not for a plain visit, and not for a redirect to an open page).
  const loginRequired = requestedDestination !== undefined && requiresLogin(redirectTo);
  const toSignup = authUrlFor("/signup", requestedDestination);
  const confirmed = params.confirm === "1";
  // One notice at most, and only for the exact values the app itself sends (never the raw query text): a failed e-mail link, or a finished password change.
  // `mailbox=1` (sent by updatePassword only when the database recorded the mailbox verification) only chooses the wording; it grants nothing (the Google
  // guard asks the database), and the wording that mentions Google is used only where Google sign-in is switched on.
  const notice: LoginNotice =
    params.error === "auth-callback-failed" ? "callback-failed"
    : params.error === "google-cancelled" || params.error === "google-failed" || params.error === "google-needs-verification" ? params.error
    : params.reset === "1" ? (params.mailbox === "1" && googleSignInEnabled() ? "password-updated-mailbox-verified" : "password-updated")
    : null;

  // Found live during the authenticated-user navigation audit: pressing
  // Back after a successful login lands here (it's a real browser-history
  // entry from the original guest redirect) and showed the login form
  // again despite the user still being signed in. Bounce straight back out
  // instead — this is also why /login must stay a Server Component rather
  // than move this check client-side, since the stale form would otherwise
  // flash before any client-side redirect could fire.
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (user) redirect(redirectTo);

  return (
    <AuthShell
      title={<T tKey="auth.welcomeBack" />}
      subtitle={<T tKey="auth.loginSubtitle" />}
      footer={
        <>
          <T tKey="auth.noAccountLink" />{" "}
          <Link href={toSignup} className="font-medium text-neon-blue hover:underline">
            <T tKey="auth.createOneLink" />
          </Link>
        </>
      }
    >
      {loginRequired && <LoginRequiredNotice destination={redirectTo} />}
      <LoginForm redirectTo={redirectTo} confirmed={confirmed} notice={notice} />
    </AuthShell>
  );
}
