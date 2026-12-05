import type { ReactNode } from "react";
import { refuseNonAdministrator } from "@/lib/adminAccess";

// Runs before the section's loading boundary (./loading.tsx). The pages render inside that boundary, so the response has already started (HTTP 200)
// by the time a page's own check runs. Refusing a signed-in non-administrator here gives a real HTTP 404 instead of the not-found page with a 200.
//
// THIS IS NOT THE GATE ON ITS OWN. Next.js renders a layout and its page in parallel, so a page's output can reach the response even when the layout
// refuses (measured on a local build, 5 Dec 2026: a page with no check of its own appeared in the flight data of the layout's 404). Each admin page
// therefore keeps requireAdmin() as its FIRST statement, which also sends a guest to the sign-in page with the right return path. Both checks are needed:
// the layout for the status code, the page for the content. src/lib/adminAccess.test.ts enforces both.
export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  await refuseNonAdministrator();
  return children;
}
