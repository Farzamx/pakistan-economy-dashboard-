"use client";

// G.44 F1: the marketing header's signed-in state, checked in the BROWSER so the page HTML stays identical for every visitor (the marketing pages are public
// and shared-cacheable; a server-rendered "signed in" header would put one member's state into a cached page).
//
// TRUST. Whether someone is signed in is decided ONLY by supabase.auth.getUser(), which sends the session's access token to Supabase Auth and returns the user
// only if the server accepts it (the same check AuthProvider uses in the app). The presence of a Supabase session cookie is used as a HINT that it is worth
// asking (so a guest's browser never loads the Supabase client or makes a network request); a forged, stale or expired cookie is not trusted: getUser() then
// returns no user and the header stays in the guest state. Nothing here grants access to anything: the proxy (src/proxy.ts) enforces every protected route.
//
// PERFORMANCE. The marketing routes deliberately mount none of the app's providers (ConditionalAppChrome.tsx: the provider stack cost the landing page its
// LCP budget). The Supabase client is therefore loaded with a dynamic import, only when the cookie hint is present, after the page has hydrated.

import { useEffect, useState, useSyncExternalStore } from "react";

export type MarketingSessionState = "guest" | "checking" | "member";

/** A Supabase browser session cookie (possibly chunked: "...-auth-token.0"). Name only; the value is never read here. */
const SESSION_COOKIE_HINT = /(?:^|;\s*)sb-[a-z0-9]+-auth-token(?:\.\d+)?=/i;

/** True when the browser holds a Supabase session cookie. A hint only (see TRUST above). */
export function hasSessionCookieHint(cookieHeader: string): boolean {
  return SESSION_COOKIE_HINT.test(cookieHeader);
}

const noSubscription = () => () => {};
const readHint = () => hasSessionCookieHint(document.cookie);
// The server (and hydration) always renders the guest state, so the HTML is the same for everyone.
const serverHint = () => false;

export function useMarketingSession(): MarketingSessionState {
  const hint = useSyncExternalStore(noSubscription, readHint, serverHint);
  const [verified, setVerified] = useState<"guest" | "member" | null>(null);

  useEffect(() => {
    if (!hint) return;
    let cancelled = false;
    import("@/lib/supabase/client")
      .then(({ createClient }) => createClient().auth.getUser())
      .then(({ data }) => {
        if (!cancelled) setVerified(data.user ? "member" : "guest");
      })
      .catch(() => {
        // Supabase unreachable or the client failed to load: show the guest controls (signing in still works; the proxy is the real check).
        if (!cancelled) setVerified("guest");
      });
    return () => {
      cancelled = true;
    };
  }, [hint]);

  if (!hint) return "guest";
  return verified ?? "checking";
}
