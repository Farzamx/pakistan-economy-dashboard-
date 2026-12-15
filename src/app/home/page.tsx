import { redirect } from "next/navigation";

// G.25: "/home" was the alias of the landing page; it redirects to the Overview exactly like "/" (see src/app/page.tsx).
export default function HomeAliasPage(): never {
  redirect("/overview");
}
