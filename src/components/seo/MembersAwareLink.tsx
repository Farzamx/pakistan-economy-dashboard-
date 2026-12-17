import Link from "next/link";
import type { ReactNode } from "react";
import { requiresLogin } from "@/lib/accessPolicy";

// G.44 (G44-E): an inline link on a PUBLIC page that tells a guest when its destination needs a free account. Decided by the access policy itself
// (requiresLogin), the same way DataPageShell's "Related pages" marks its links, so the label can never disagree with what the proxy enforces. A
// members-only destination gets a small lock with an accessible "(free account required)", a tooltip, and rel="nofollow" (a crawler following it would only
// reach the sign-in page). A public destination renders as a plain link. Nothing about access changes: the proxy still enforces every protected route.

export const MEMBERS_LINK_NOTE = "free account required";

export function LockGlyph() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="ms-0.5 inline-block h-[0.8em] w-[0.8em] -translate-y-[0.05em] align-baseline opacity-70" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </svg>
  );
}

export default function MembersAwareLink({ href, children, className = "text-pe-accent hover:underline" }: { href: string; children: ReactNode; className?: string }) {
  if (!requiresLogin(href)) {
    return (
      <Link href={href} className={className}>
        {children}
      </Link>
    );
  }
  return (
    <Link href={href} rel="nofollow" title={`Needs a free account`} data-members-only="true" className={className}>
      {children}
      <LockGlyph />
      <span className="sr-only"> ({MEMBERS_LINK_NOTE})</span>
    </Link>
  );
}
