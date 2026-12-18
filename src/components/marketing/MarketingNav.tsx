"use client";

// Marketing site nav — transparent over the hero, solidifies on scroll.
// Desktop: wordmark / centered links / account controls. Mobile: wordmark +
// hamburger opening a full-screen drawer (focus-trapped, scroll-locked,
// Escape/backdrop-dismissible), matching the pattern the app's own
// MobileNav.tsx already uses for the same interaction, kept independent
// since this nav's links and styling are entirely marketing-specific.
//
// G.44: every link goes straight to its destination (src/lib/marketingSite.ts; no "/home", no "/?section=" redirect hops), the wordmark links to "/", and
// the account controls follow the visitor's VERIFIED session (F1, useMarketingSession.ts): a guest sees "Sign in" and "Create free account", a member sees
// "Open dashboard" and "Account". The server always renders the guest state, so this page's HTML is the same for everyone and stays cacheable.
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { DOWNLOAD_LINK, MARKETING_NAV_LINKS, MEMBER_LINKS } from "@/lib/marketingSite";
import { useMarketingSession, type MarketingSessionState } from "@/components/marketing/useMarketingSession";

const NAV_LINKS = MARKETING_NAV_LINKS;

const SCROLL_THRESHOLD = 80;

// The same shortcut the app header carries (DownloadDatasetsButton), in this site's own tokens. Members-only: a signed-out visitor is sent to sign-in with
// the page as the destination by src/proxy.ts. For a guest the link says so ("free account") instead of looking like an open download.
const DOWNLOAD_HREF = DOWNLOAD_LINK.href;
const DOWNLOAD_LABEL = DOWNLOAD_LINK.label;
const MEMBERS_NOTE = "Free account required";

function LockIcon({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </svg>
  );
}

/**
 * Desktop account controls. "checking" (a session cookie is present and Supabase is being asked) keeps the guest controls' space but hides them, so a member
 * does not see "Sign in" flash before "Open dashboard"; a guest without a session cookie never enters "checking".
 */
function DesktopAccountControls({ session }: { session: MarketingSessionState }) {
  if (session === "member") {
    return (
      // 1024-1279px is crowded (five links + Download): there the Account link is left out (it is in the dashboard's own menu) and the button reads
      // "Dashboard"; its accessible name is the full label at every width.
      <div data-testid="marketing-session" data-state="member" className="flex items-center gap-5">
        <Link href={MEMBER_LINKS.account.href} className="hidden whitespace-nowrap text-sm font-medium text-[var(--muted)] transition-colors hover:text-[var(--paper)] min-[1280px]:inline">
          Account
        </Link>
        <Link
          href={MEMBER_LINKS.dashboard.href}
          aria-label={MEMBER_LINKS.dashboard.label}
          className="inline-flex items-center whitespace-nowrap rounded-lg px-3.5 py-1.5 text-sm font-semibold text-[var(--paper)]"
          style={{ background: "var(--indigo)" }}
        >
          <span className="min-[1280px]:hidden">Dashboard</span>
          <span className="hidden min-[1280px]:inline">{MEMBER_LINKS.dashboard.label}</span>
        </Link>
      </div>
    );
  }
  return (
    <div data-testid="marketing-session" data-state={session} className={`flex items-center gap-5${session === "checking" ? " invisible" : ""}`} aria-hidden={session === "checking" || undefined}>
      <Link href="/login" className="text-sm font-medium text-[var(--muted)] transition-colors hover:text-[var(--paper)]">
        Sign in
      </Link>
      <Link
        href="/signup"
        className="hidden items-center rounded-lg px-3.5 py-1.5 text-sm font-semibold text-[var(--paper)] min-[1280px]:inline-flex"
        style={{ background: "var(--indigo)" }}
      >
        Create free account
      </Link>
    </div>
  );
}

function DownloadIcon({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3v12" />
      <path d="m7 11 5 5 5-5" />
      <path d="M5 20h14" />
    </svg>
  );
}

export default function MarketingNav() {
  const session = useMarketingSession();
  const isMember = session === "member";
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const drawerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const firstLinkRef = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    let ticking = false;
    function onScroll() {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        setScrolled(window.scrollY > SCROLL_THRESHOLD);
        ticking = false;
      });
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!open) return;
    document.body.style.overflow = "hidden";
    firstLinkRef.current?.focus();

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpen(false);
        return;
      }
      if (e.key !== "Tab" || !drawerRef.current) return;
      const focusable = drawerRef.current.querySelectorAll<HTMLElement>("a, button");
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = "";
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  function closeDrawer() {
    setOpen(false);
    triggerRef.current?.focus();
  }

  return (
    <header
      className={`fixed inset-x-0 top-0 z-50 flex h-16 items-center justify-between gap-6 px-5 transition-colors duration-200 min-[1024px]:px-10 ${
        scrolled ? "border-b border-[var(--ink-raised)] bg-[var(--ink)]" : "border-b border-transparent bg-transparent"
      }`}
    >
      {/* G.44: the wordmark goes to the one homepage URL, "/" (public since G.44). */}
      <Link
        href="/"
        aria-label="PEIC — Pakistan Economic Intelligence Center, home"
        className="font-marketing-display text-lg font-extrabold tracking-tight text-[var(--paper)]"
        style={{ fontFamily: "var(--font-marketing-display)" }}
      >
        PEIC
      </Link>

      {/* Desktop links */}
      <nav aria-label="Primary" className="hidden items-center gap-6 min-[1024px]:flex min-[1280px]:gap-8" style={{ fontFamily: "var(--font-marketing-body)" }}>
        {NAV_LINKS.map((link) => (
          <Link key={link.href} href={link.href} className="whitespace-nowrap text-sm font-medium text-[var(--paper)]/80 transition-colors hover:text-[var(--paper)]">
            {link.label}
          </Link>
        ))}
      </nav>
      <div className="hidden items-center gap-5 min-[1024px]:flex" style={{ fontFamily: "var(--font-marketing-body)" }}>
        <Link
          href={DOWNLOAD_HREF}
          data-download-datasets-shortcut
          data-members-only={isMember ? undefined : "true"}
          title={isMember ? undefined : `${DOWNLOAD_LABEL}: ${MEMBERS_NOTE.toLowerCase()}`}
          className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg border border-[var(--paper)]/25 px-3 py-1.5 text-sm font-medium text-[var(--paper)]/90 transition-colors hover:border-[var(--paper)]/50 hover:text-[var(--paper)]"
        >
          {isMember ? <DownloadIcon size={15} /> : <LockIcon size={14} />}
          {DOWNLOAD_LABEL}
          {!isMember && <span className="sr-only"> ({MEMBERS_NOTE.toLowerCase()})</span>}
        </Link>
        <DesktopAccountControls session={session} />
      </div>

      {/* Mobile: the download shortcut (icon, full accessible name) beside the hamburger */}
      <div className="flex items-center gap-1 min-[1024px]:hidden">
        <Link
          href={DOWNLOAD_HREF}
          aria-label={isMember ? DOWNLOAD_LABEL : `${DOWNLOAD_LABEL} (${MEMBERS_NOTE.toLowerCase()})`}
          title={isMember ? DOWNLOAD_LABEL : `${DOWNLOAD_LABEL}: ${MEMBERS_NOTE.toLowerCase()}`}
          data-download-datasets-shortcut
          data-members-only={isMember ? undefined : "true"}
          className="flex h-11 w-11 items-center justify-center rounded-lg text-[var(--paper)]"
        >
          <DownloadIcon size={20} />
        </Link>
        <button
          ref={triggerRef}
          type="button"
          aria-label="Open menu"
          aria-expanded={open}
          aria-controls="marketing-mobile-drawer"
          onClick={() => setOpen(true)}
          className="flex h-11 w-11 items-center justify-center rounded-lg text-[var(--paper)]"
        >
          <svg width="22" height="22" viewBox="0 0 22 22" fill="none" aria-hidden="true">
            <path d="M3 6h16M3 11h16M3 16h16" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
        </button>
      </div>

      {/* Mobile full-screen drawer */}
      {open && (
        <div className="fixed inset-0 z-[60] min-[1024px]:hidden">
          <div className="mkt-drawer-backdrop absolute inset-0 bg-[var(--ink)]/80" onClick={closeDrawer} />
          <div
            id="marketing-mobile-drawer"
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-label="Menu"
            className="mkt-drawer-panel absolute inset-0 flex flex-col bg-[var(--ink)] px-6"
            style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 24px)", paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 24px)" }}
          >
            <div className="flex items-center justify-between">
              <span className="text-lg font-extrabold tracking-tight text-[var(--paper)]" style={{ fontFamily: "var(--font-marketing-display)" }}>
                PEIC
              </span>
              <button
                type="button"
                aria-label="Close menu"
                onClick={closeDrawer}
                className="flex h-11 w-11 items-center justify-center rounded-lg text-[var(--paper)]"
              >
                <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                  <path d="M4 4l12 12M16 4L4 16" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                </svg>
              </button>
            </div>

            <nav aria-label="Primary" className="mt-10 flex flex-col gap-1" style={{ fontFamily: "var(--font-marketing-body)" }}>
              {NAV_LINKS.map((link, i) => (
                <Link
                  key={link.href}
                  href={link.href}
                  ref={i === 0 ? firstLinkRef : undefined}
                  onClick={closeDrawer}
                  className="min-h-[44px] py-3 text-[20px] font-medium text-[var(--paper)]"
                >
                  {link.label}
                </Link>
              ))}
              <Link href={DOWNLOAD_HREF} onClick={closeDrawer} className="min-h-[44px] py-3 text-[20px] font-medium text-[var(--paper)]">
                {DOWNLOAD_LABEL}
                {!isMember && <span className="ms-2 text-[14px] text-[var(--muted)]">({MEMBERS_NOTE.toLowerCase()})</span>}
              </Link>
              {isMember ? (
                <Link href={MEMBER_LINKS.account.href} onClick={closeDrawer} data-testid="marketing-session-mobile" data-state="member" className="min-h-[44px] py-3 text-[20px] font-medium text-[var(--muted)]">
                  Account
                </Link>
              ) : (
                <>
                  <Link href="/login" onClick={closeDrawer} data-testid="marketing-session-mobile" data-state={session} className="min-h-[44px] py-3 text-[20px] font-medium text-[var(--muted)]">
                    Sign in
                  </Link>
                  <Link href="/signup" onClick={closeDrawer} className="min-h-[44px] py-3 text-[20px] font-medium text-[var(--muted)]">
                    Create free account
                  </Link>
                </>
              )}
              <Link
                href="/overview"
                onClick={closeDrawer}
                className="mt-4 flex min-h-[44px] items-center justify-center rounded-lg bg-[var(--indigo)] px-5 py-3 text-[17px] font-semibold text-[var(--paper)]"
              >
                {isMember ? MEMBER_LINKS.dashboard.label : "Open the Overview"}
              </Link>
            </nav>
          </div>
        </div>
      )}
    </header>
  );
}
