// This section is members-only: keep the sidebar skeleton while its data streams in (the app-wide boundary that used to live at src/app/loading.tsx).
// Public, prerendered pages deliberately have NO loading boundary: a boundary makes the server emit the skeleton first and the real content in a hidden
// block that only JavaScript reveals (see docs/peic-predeployment-marketing-fixes.md).
export { default } from "@/components/AppRouteLoading";
