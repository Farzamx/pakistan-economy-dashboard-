import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import AuthShell from "@/components/auth/AuthShell";
import LoginRequiredNotice from "@/components/auth/LoginRequiredNotice";
import SignUpForm from "@/components/auth/SignUpForm";
import { T } from "@/components/T";
import { authUrlFor, destinationParam, requiresLogin, safeRedirectPath } from "@/lib/accessPolicy";
import { GOOGLE_AGE_ACK_REQUIRED } from "@/lib/googleAuth";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Create Free Account — Pakistan Economic Intelligence Center",
  description: "Create a free account to open the Pakistan Economic Intelligence Center dashboards, indicators, workshops and tools.",
  robots: { index: false, follow: false },
};

interface PageProps {
  searchParams: Promise<{ next?: string; redirect?: string; error?: string }>;
}

export default async function SignUpPage({ searchParams }: PageProps) {
  // Same fix as /login — bounce an already-authenticated visitor straight
  // back out (e.g. reached via Back button after logging in) rather than
  // showing the signup form again.
  const params = await searchParams;
  const requestedDestination = destinationParam(params);
  const redirectTo = safeRedirectPath(requestedDestination);
  const loginRequired = requestedDestination !== undefined && requiresLogin(redirectTo);
  const toLogin = authUrlFor("/login", requestedDestination);
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (user) redirect(redirectTo);

  return (
    <AuthShell
      title={<T tKey="auth.signupTitle" />}
      subtitle={<T tKey="auth.signupSubtitle" />}
      footer={
        <>
          <T tKey="auth.haveAccountLink" />{" "}
          <Link href={toLogin} className="font-medium text-neon-blue hover:underline">
            <T tKey="common.login" />
          </Link>
        </>
      }
    >
      {loginRequired && <LoginRequiredNotice destination={redirectTo} />}
      {/* Only the exact value /auth/callback sends (never the raw query text): a Google sign-in reached an account with no 18+ acknowledgement on record. */}
      {params.error === GOOGLE_AGE_ACK_REQUIRED && (
        <p role="status" data-testid="google-age-ack-notice" className="mb-4 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm leading-relaxed text-[var(--text-secondary)]">
          <T tKey="auth.googleAgeAckRequired" />
        </p>
      )}
      <SignUpForm redirectTo={redirectTo} />
    </AuthShell>
  );
}
