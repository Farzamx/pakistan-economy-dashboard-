// Subscriber lifecycle: the server side of newsletter signup, confirmation and unsubscribe (supabase/proposed/0060a). Server only.
//
// Signup and confirmation call database functions that require NOTIFICATION_WORKER_SECRET, so only this server can run them. The confirmation code is
// created here, e-mailed to the address, and never returned to the browser or stored: the database receives its SHA-256 hash.
//
// Unsubscribe stays a plain public call: it is authorized by the secret token inside the subscriber's own e-mail.

import { createHash, randomBytes } from "node:crypto";
import { createPublicDataClient } from "@/lib/supabase/publicDataClient";
import { sendEmail } from "@/lib/email/resend";
import { SITE_URL } from "@/lib/seoConfig";

/** 32 random bytes as base64url. Anything else cannot be a code this server issued. */
const VERIFICATION_CODE_PATTERN = /^[A-Za-z0-9_-]{43}$/;
export const isVerificationCode = (value: string): boolean => VERIFICATION_CODE_PATTERN.test(value);
const createVerificationCode = (): string => randomBytes(32).toString("base64url");
const hashVerificationCode = (code: string): string => createHash("sha256").update(code, "utf8").digest("hex");

interface RequestRpcResult {
  allowed: boolean;
  send?: boolean;
  reason?: "invalid_email" | "ip_rate_limited" | "email_cooldown";
  retry_after_seconds?: number;
}

export type SubscriptionRequest =
  /** The same outcome whatever is stored about the address. `deliver`, when present, sends the confirmation e-mail: run it after the response. */
  | { outcome: "accepted"; deliver?: () => Promise<void> }
  | { outcome: "invalid_email" }
  | { outcome: "rate_limited"; reason: "ip_rate_limited" | "email_cooldown"; retryAfterSeconds?: number }
  | { outcome: "error" };

export async function requestSubscription({ email, ip, source }: { email: string; ip: string; source: string }): Promise<SubscriptionRequest> {
  const secret = process.env.NOTIFICATION_WORKER_SECRET;
  if (!secret) {
    console.error("[Subscribers] NOTIFICATION_WORKER_SECRET is not set: signups are refused");
    return { outcome: "error" };
  }

  const code = createVerificationCode();
  const { data, error } = await createPublicDataClient().rpc("request_subscription", {
    p_internal_secret: secret,
    p_email: email,
    p_token_hash: hashVerificationCode(code),
    p_ip: ip,
    p_source: source,
  });
  if (error) {
    // The code only: database messages can quote the values of the row, which include the address.
    console.error(`[Subscribers] request_subscription failed (${error.code ?? "no code"})`);
    return { outcome: "error" };
  }

  const result = data as RequestRpcResult;
  if (!result.allowed) {
    if (result.reason === "invalid_email") return { outcome: "invalid_email" };
    return { outcome: "rate_limited", reason: result.reason ?? "ip_rate_limited", retryAfterSeconds: result.retry_after_seconds };
  }
  if (result.send !== true) return { outcome: "accepted" };

  return {
    outcome: "accepted",
    deliver: async () => {
      const verifyUrl = `${SITE_URL}/api/subscribers/verify?token=${code}`;
      const sent = await sendEmail({
        to: email,
        subject: "Confirm your subscription — Pakistan Economic Intelligence",
        html: `<p>Open the link below and press the button to confirm your subscription to Pakistan Economic Calendar release alerts.</p><p><a href="${verifyUrl}">Confirm subscription</a></p><p>The link works once and expires in 24 hours. If you didn't request this, you can safely ignore this email.</p>`,
        text: `Confirm your subscription to Pakistan Economic Calendar release alerts:\n${verifyUrl}\n\nThe link works once and expires in 24 hours. If you didn't request this, you can ignore this email.`,
      });
      // The address stays pending: asking again issues a new code.
      if (!sent.success) console.error("[Subscribers] the confirmation e-mail was not sent");
    },
  };
}

export type SubscriptionConfirmation =
  | { outcome: "confirmed"; unsubscribeToken?: string }
  /** Unknown, expired, replaced, cancelled or already used: deliberately one answer. */
  | { outcome: "invalid" }
  | { outcome: "rate_limited"; retryAfterSeconds?: number }
  | { outcome: "error" };

export async function confirmSubscription(code: string, ip: string): Promise<SubscriptionConfirmation> {
  if (!isVerificationCode(code)) return { outcome: "invalid" };
  const secret = process.env.NOTIFICATION_WORKER_SECRET;
  if (!secret) {
    console.error("[Subscribers] NOTIFICATION_WORKER_SECRET is not set: confirmations are refused");
    return { outcome: "error" };
  }

  const { data, error } = await createPublicDataClient().rpc("confirm_subscription", { p_internal_secret: secret, p_token_hash: hashVerificationCode(code), p_ip: ip });
  if (error) {
    console.error(`[Subscribers] confirm_subscription failed (${error.code ?? "no code"})`);
    return { outcome: "error" };
  }

  const result = data as { success: boolean; error?: string; retry_after_seconds?: number; unsubscribe_token?: string };
  if (result.success) return { outcome: "confirmed", unsubscribeToken: result.unsubscribe_token };
  if (result.error === "rate_limited") return { outcome: "rate_limited", retryAfterSeconds: result.retry_after_seconds };
  return { outcome: "invalid" };
}

export async function unsubscribeByToken(token: string): Promise<{ success: boolean; error?: string; already_unsubscribed?: boolean }> {
  const { data, error } = await createPublicDataClient().rpc("unsubscribe_subscriber", { p_token: token });
  if (error) {
    console.error(`[Subscribers] unsubscribe_subscriber failed (${error.code ?? "no code"})`);
    return { success: false, error: "unsubscribe_failed" };
  }
  return data as { success: boolean; error?: string; already_unsubscribed?: boolean };
}
