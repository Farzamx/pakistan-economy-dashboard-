// G.28: every page below this segment can show or save the member's own data, so it is rendered per request and never kept in a shared page cache.
// Policy and the list of shared (cacheable) pages: src/lib/renderPolicy.ts. A layout's segment config applies to every page under it, including pages added later.
export const dynamic = "force-dynamic";

export default function MemberSpecificLayout({ children }: { children: React.ReactNode }) {
  return children;
}
