// Names of PEIC's line icons (src/components/icons/PeicIcon.tsx). Kept in a plain module so registries that are not React files (appNav.ts,
// searchDestinations.ts) can name an icon without importing JSX.
export const NAV_ICON_NAMES = [
  "inflation",
  "forex",
  "budget",
  "debt",
  "rates",
  "external",
  "prices",
  "fiscal",
  "production",
  "markets",
  "lock",
  "lab",
  "search",
  "research",
  "page",
] as const;

export type NavIconName = (typeof NAV_ICON_NAMES)[number];
