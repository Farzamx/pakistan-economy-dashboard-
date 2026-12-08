import "server-only";

import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

// Second, independent check for members-only route handlers. The proxy (src/proxy.ts → decideAccess) already refuses signed-out callers, but a
// handler must not depend on that alone: a matcher change, a rewrite or a direct invocation would otherwise reach the data. This applies the same
// rule the proxy applies — a user the Supabase Auth server validates (auth.getUser(), not the cookie's own claims) — and answers exactly as the proxy
// does: 401 `login_required`, never cached. Any failure to validate is treated as signed out (fails closed).

const REFUSAL_HEADERS = {
  "Cache-Control": "private, no-store",
  "www-authenticate": 'Bearer realm="PEIC"',
} as const;

/** `null` when the caller is a signed-in member; otherwise the 401 response the handler must return unchanged. */
export async function requireMemberApi(): Promise<NextResponse | null> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getUser();
    if (!error && data.user) return null;
  } catch {
    // Supabase unreachable or the session unreadable: fall through to the refusal.
  }
  return NextResponse.json({ error: "login_required" }, { status: 401, headers: REFUSAL_HEADERS });
}

/** Cache-Control for responses that only members may receive: never stored by a shared cache (CDN) and never reused for another caller. */
export const MEMBERS_ONLY_CACHE_CONTROL = "private, no-store";
