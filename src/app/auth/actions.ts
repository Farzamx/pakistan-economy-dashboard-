"use server";

// Server Functions backing the /login, /signup, and /forgot-password forms.
// Each returns a plain { error } result for useActionState rather than
// throwing — these are expected user-facing outcomes (wrong password,
// email already registered), not exceptions. Redirects on success happen
// here via next/navigation's redirect(), which throws internally; that's
// the one case where Next expects an exception to propagate.

import { redirect } from "next/navigation";
import { cookies, headers } from "next/headers";
import { AFTER_AUTH_COOKIE, safeRedirectPath } from "@/lib/accessPolicy";
import { GOOGLE_ERROR_AGE_ACK, GOOGLE_ERROR_FAILED, GOOGLE_ERROR_UNAVAILABLE, GOOGLE_FLOW_COOKIE, googleSignInEnabled, isTrustedAuthorizeUrl, probeAuthorizeUrl } from "@/lib/googleAuth";
import { beginMailboxVerification, confirmMailboxVerification } from "@/lib/mailboxVerification";
import { AGE_ACK_COOKIE, AGE_ACK_ERROR, AGE_ACK_METADATA_KEY, ageAckRecord, hasAgeAcknowledgement } from "@/lib/signupAcknowledgement";
import { createClient } from "@/lib/supabase/server";

export interface AuthActionResult {
  error: string | null;
  /** Only meaningful for actions that don't redirect on success (requestPasswordReset) — lets the form switch to a confirmation message without relying on object-reference tricks to detect "submitted". */
  success?: boolean;
}

/** The app's own origin, derived from the incoming request rather than a hardcoded env var — so email confirmation/reset links work correctly in local dev, Vercel previews, and production without separate configuration per environment. */
async function getSiteOrigin(): Promise<string> {
  const h = await headers();
  const proto = h.get("x-forwarded-proto") ?? "https";
  const host = h.get("host") ?? "localhost:3000";
  return `${proto}://${host}`;
}

export async function signIn(_prevState: AuthActionResult, formData: FormData): Promise<AuthActionResult> {
  const email = String(formData.get("email") ?? "");
  const password = String(formData.get("password") ?? "");
  // The form field is client-controlled: only a path on this site is followed (open-redirect guard).
  const redirectTo = safeRedirectPath(formData.get("redirectTo"));

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) return { error: error.message };

  redirect(redirectTo);
}

/**
 * "Continue with Google": one action for new and returning members (Supabase creates the account on first sign-in and recognises it afterwards).
 *
 * Supabase's own PKCE OAuth flow: signInWithOAuth() stores the code verifier in a cookie on THIS browser and returns the authorize URL; the member goes
 * to Google and back through Supabase to /auth/callback, which exchanges the code. The return URL is exactly <site>/auth/callback (the entry already on the
 * Redirect URLs allow-list), the same one the e-mail links use. As for sign-up, the page the member was trying to open is kept in the short-lived
 * peic_after_auth cookie (the callback's own `next` would have to go through the allow-list); it is validated again when it is used.
 *
 * Nothing about the member is trusted from the form except the destination path, which safeRedirectPath() reduces to a path on this site.
 */
export async function signInWithGoogle(_prevState: AuthActionResult, formData: FormData): Promise<AuthActionResult> {
  if (!googleSignInEnabled()) return { error: GOOGLE_ERROR_UNAVAILABLE };

  // On the sign-up page the Google button carries the 18+ / Terms / Privacy box, re-checked here exactly like the password form (an edited form cannot skip it).
  // The login page's button sends no box: a returning member already has the acknowledgement on record, and anyone who has not is stopped by /auth/callback.
  const signupIntent = formData.get("intent") === "signup";
  const acknowledged = signupIntent && hasAgeAcknowledgement(formData);
  if (signupIntent && !acknowledged) return { error: GOOGLE_ERROR_AGE_ACK };

  const destination = safeRedirectPath(formData.get("redirectTo"));
  const supabase = await createClient();
  const origin = await getSiteOrigin();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: `${origin}/auth/callback`,
      skipBrowserRedirect: true, // this is server code: hand the URL back and redirect ourselves
      queryParams: { prompt: "select_account" }, // always let the member choose the account, so a shared browser never silently reuses the last one
    },
  });

  // The provider's message is never shown (it can name the project or the provider's settings): the member sees a fixed message.
  if (error || !isTrustedAuthorizeUrl(data?.url, process.env.NEXT_PUBLIC_SUPABASE_URL)) {
    return { error: error?.code === "validation_failed" || /not enabled|unsupported provider/i.test(error?.message ?? "") ? GOOGLE_ERROR_UNAVAILABLE : GOOGLE_ERROR_FAILED };
  }

  // signInWithOAuth only BUILDS the URL: whether Supabase will really start the Google flow is learned by asking it (without following it). A provider that is
  // not switched on in Supabase then gives the fixed "unavailable" message here, instead of a bare error page after the redirect.
  const probe = await probeAuthorizeUrl(data.url);
  if (probe !== "ready") return { error: probe === "unavailable" ? GOOGLE_ERROR_UNAVAILABLE : GOOGLE_ERROR_FAILED };

  const jar = await cookies();
  const cookieOptions ={ httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/" } as const;
  jar.set(AFTER_AUTH_COOKIE, destination, { ...cookieOptions, maxAge: 60 * 60 });
  jar.set(GOOGLE_FLOW_COOKIE, "google", { ...cookieOptions, maxAge: 10 * 60 }); // single-use marker: the callback uses it up (it tells a Google return from an e-mail link)
  // The acknowledgement belongs to THIS attempt only: set when the box was ticked now, otherwise any earlier one is removed so it cannot carry over.
  if (acknowledged) jar.set(AGE_ACK_COOKIE, "1", { ...cookieOptions, maxAge: 10 * 60 });
  else jar.delete(AGE_ACK_COOKIE);
  redirect(data.url);
}

export async function signUp(_prevState: AuthActionResult, formData: FormData): Promise<AuthActionResult> {
  const email = String(formData.get("email") ?? "");
  const password = String(formData.get("password") ?? "");
  const confirmPassword = String(formData.get("confirmPassword") ?? "");

  // The 18+ / Terms / Privacy acknowledgement (src/lib/signupAcknowledgement.ts). Checked here, not only by the browser, so an edited form cannot skip it.
  if (!hasAgeAcknowledgement(formData)) {
    return { error: AGE_ACK_ERROR };
  }
  if (password !== confirmPassword) {
    return { error: "Passwords do not match." };
  }
  if (password.length < 8) {
    return { error: "Password must be at least 8 characters." };
  }

  const supabase = await createClient();
  const origin = await getSiteOrigin();
  // The page the new member was trying to open. The confirmation e-mail is opened later (often on another tab), so it is remembered in a short-lived
  // cookie that /auth/callback reads, instead of changing the e-mail link (which Supabase checks against its allowed redirect URLs).
  const destination = safeRedirectPath(formData.get("redirectTo"));
  const { error } = await supabase.auth.signUp({
    email,
    password,
    // The acknowledgement just checked is recorded on the new account, so a later Continue with Google on the same address does not ask for it again.
    options: { emailRedirectTo: `${origin}/auth/callback`, data: { [AGE_ACK_METADATA_KEY]: ageAckRecord("password-signup") } },
  });

  if (error) return { error: error.message };

  const jar = await cookies();
  jar.set(AFTER_AUTH_COOKIE, destination, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 });
  redirect(`/login?confirm=1&redirect=${encodeURIComponent(destination)}`);
}

export async function requestPasswordReset(_prevState: AuthActionResult, formData: FormData): Promise<AuthActionResult> {
  const email = String(formData.get("email") ?? "");

  const supabase = await createClient();
  const origin = await getSiteOrigin();
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${origin}/auth/callback?next=/reset-password`,
  });

  // Deliberately returns the same success state whether or not the email
  // exists in the system — confirming non-existence here would let anyone
  // enumerate registered emails through this form.
  if (error) return { error: error.message };

  return { error: null, success: true };
}

export async function updatePassword(_prevState: AuthActionResult, formData: FormData): Promise<AuthActionResult> {
  const password = String(formData.get("password") ?? "");
  const confirmPassword = String(formData.get("confirmPassword") ?? "");

  if (password !== confirmPassword) {
    return { error: "Passwords do not match." };
  }
  if (password.length < 8) {
    return { error: "Password must be at least 8 characters." };
  }

  const supabase = await createClient();
  // Mailbox verification (src/lib/mailboxVerification.ts): when this is a fresh PEIC reset session, the database fingerprints the current password BEFORE the
  // change and, after it, records that this member proved control of their mailbox (it checks the password really changed). It is opt-in by nature (only a
  // completed reset does it) and never blocks the password change: any failure just means "not verified".
  const started = await beginMailboxVerification(supabase);
  const { error } = await supabase.auth.updateUser({ password });

  if (error) return { error: error.message };

  const mailboxVerified = started ? await confirmMailboxVerification(supabase) : false;

  // The reset link signed the member in only so they could choose a new password. End that session (everywhere) and send them to the login page, which confirms
  // the change and asks for the new password; a signed-in member would otherwise be bounced straight past the confirmation.
  await supabase.auth.signOut();
  // `mailbox=1` only selects the wording of the confirmation (it grants nothing: the guard asks the database). It is set only when the database said so.
  redirect(mailboxVerified ? "/login?reset=1&mailbox=1" : "/login?reset=1");
}

// Deliberately does not call redirect() itself: this action is invoked
// directly from a Client Component event handler (Sidebar's "Log Out"
// button), not as a <form action>. Calling redirect() from a directly-
// invoked Server Function still works in most cases, but mixing it with
// the caller's own router.push/refresh afterward risks a race between two
// navigations — simpler and more predictable to let the one caller fully
// own navigation after awaiting this.
export async function signOutAction(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
}
