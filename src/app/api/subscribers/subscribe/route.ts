import { after, NextResponse } from "next/server";
import { requestSubscription } from "@/lib/notifications/subscribers";
import { clientIp } from "@/lib/notifications/clientIp";
import { requireMemberApi } from "@/lib/auth/requireMemberApi";

// G.28: returns a member's data or acts for a member: rendered per request and never kept in a shared cache (src/lib/renderPolicy.ts).
export const dynamic = "force-dynamic";

// The subscription form's endpoint (members only: src/lib/accessPolicy.ts). The rate limits live inside the database function that records the request
// (supabase/proposed/0060a), so they apply to every caller and are shared by all server instances.
//
// Every accepted request gets the SAME answer, whether the address is new, pending, confirmed or unsubscribed, and the e-mail is sent after the response so
// that its duration says nothing either.

const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const MAX_EMAIL_LENGTH = 254;

const failure = (error: string, status: number) => NextResponse.json({ success: false, error }, { status });

export async function POST(request: Request) {
  // Second, independent members-only check (the proxy is the first): a signed-out caller must never reach the subscription code.
  const refused = await requireMemberApi();
  if (refused) return refused;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return failure("invalid_request", 400);
  }

  const raw = (body as { email?: unknown } | null)?.email;
  const email = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (email.length > MAX_EMAIL_LENGTH || !EMAIL_PATTERN.test(email)) return failure("invalid_email", 400);

  const result = await requestSubscription({ email, ip: clientIp(request), source: "economic-calendar-page" });

  if (result.outcome === "invalid_email") return failure("invalid_email", 400);
  if (result.outcome === "error") return failure("server_error", 500);
  if (result.outcome === "rate_limited") {
    return NextResponse.json(
      { success: false, error: result.reason, retryAfterSeconds: result.retryAfterSeconds },
      { status: 429, headers: result.retryAfterSeconds ? { "Retry-After": String(result.retryAfterSeconds) } : undefined },
    );
  }

  if (result.deliver) after(result.deliver);
  return NextResponse.json({ success: true });
}
