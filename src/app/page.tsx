import { redirect } from "next/navigation";

// G.25 (owner decision, 13 Dec 2026): "/" is not a page any more. The proxy (src/proxy.ts, via decideAccess in src/lib/accessPolicy.ts) already answers it with
// a redirect before anything renders; this server redirect is the second, independent layer, so the old landing page can never render even if the proxy were
// bypassed. The landing-page components (src/components/marketing/*) are kept in the repository, unused, so the decision can be reversed.
export default function RootPage(): never {
  redirect("/overview");
}
