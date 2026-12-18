import { permanentRedirect } from "next/navigation";

// G.44: "/home" was the alias of the landing page. It is now a PERMANENT redirect (308) to "/", the one homepage URL. The proxy (src/proxy.ts, via decideAccess
// in src/lib/accessPolicy.ts) already answers it before anything renders; this server redirect is the second, independent layer.
export default function HomeAliasPage(): never {
  permanentRedirect("/");
}
