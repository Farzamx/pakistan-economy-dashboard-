// PEIC's small line-icon set (G45). One visual language for the navigation, search and the featured-lab cards: 24×24 grid, 1.75 px round
// strokes, currentColor, no fills, so an icon always takes the colour of the text beside it and works in both themes. Inline SVG on purpose:
// the project has no icon dependency, and a handful of glyphs does not justify one (same approach as the Debt Tracker's own icons).
//
// Icons are decorative by default (aria-hidden): every place that shows one also shows the words it stands for.

import type { NavIconName } from "@/lib/navIcons";

const PATHS: Record<NavIconName, React.ReactNode> = {
  // a rising line: prices going up
  inflation: (
    <>
      <path d="M3 17l6-6 4 4 8-8" />
      <path d="M15 7h6v6" />
    </>
  ),
  // two opposed arrows: one currency exchanged for another
  forex: (
    <>
      <path d="M4 8h15" />
      <path d="M15 4l4 4-4 4" />
      <path d="M20 16H5" />
      <path d="M9 20l-4-4 4-4" />
    </>
  ),
  // a pie with one slice pulled out: how a budget is divided
  budget: (
    <>
      <path d="M20 13.5A8.5 8.5 0 1 1 10.5 4v9.5z" />
      <path d="M14 3a7 7 0 0 1 7 7h-7z" />
    </>
  ),
  // stacked layers: a stock that builds up
  debt: (
    <>
      <path d="M12 3l9 4.5-9 4.5-9-4.5z" />
      <path d="M3 12l9 4.5 9-4.5" />
      <path d="M3 16.5L12 21l9-4.5" />
    </>
  ),
  // a percent sign: interest rates
  rates: (
    <>
      <path d="M19 5L5 19" />
      <circle cx="7" cy="7" r="2.5" />
      <circle cx="17" cy="17" r="2.5" />
    </>
  ),
  // a globe: trade and flows with the rest of the world
  external: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18" />
      <path d="M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3z" />
    </>
  ),
  // a price tag
  prices: (
    <>
      <path d="M20.5 13.5l-7 7a1.5 1.5 0 0 1-2.1 0L3 12V3h9l8.5 8.4a1.5 1.5 0 0 1 0 2.1z" />
      <circle cx="7.5" cy="7.5" r="1.25" />
    </>
  ),
  // a public building: the government's accounts
  fiscal: (
    <>
      <path d="M3 21h18" />
      <path d="M5 21v-9M9.5 21v-9M14.5 21v-9M19 21v-9" />
      <path d="M2.5 9L12 3.5 21.5 9z" />
    </>
  ),
  // a factory: production
  production: (
    <>
      <path d="M3 21V11l6 3.5V11l6 3.5V5h6v16z" />
      <path d="M3 21h18" />
    </>
  ),
  // bars: market prices
  markets: (
    <>
      <path d="M3 20h18" />
      <path d="M6 20v-7M11 20V5M16 20v-10M21 20v-4" />
    </>
  ),
  // a padlock: needs a free account
  lock: (
    <>
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V7.5a4 4 0 0 1 8 0V11" />
    </>
  ),
  // a flask: an interactive lab
  lab: (
    <>
      <path d="M9 3h6" />
      <path d="M10 3v6L4.5 18.5A1.7 1.7 0 0 0 6 21h12a1.7 1.7 0 0 0 1.5-2.5L14 9V3" />
      <path d="M7.5 15h9" />
    </>
  ),
  // a magnifier
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-4-4" />
    </>
  ),
  // an open book: research and reading
  research: (
    <>
      <path d="M3 5.5C5.5 4 8.5 4 12 6c3.5-2 6.5-2 9-.5V19c-2.5-1.5-5.5-1.5-9 .5-3.5-2-6.5-2-9-.5z" />
      <path d="M12 6v13.5" />
    </>
  ),
  // a single page: an indicator page
  page: (
    <>
      <path d="M6 3h8l4 4v14H6z" />
      <path d="M14 3v4h4" />
      <path d="M9 12h6M9 16h6" />
    </>
  ),
};

export default function PeicIcon({ name, className = "h-4 w-4", strokeWidth = 1.75, title }: { name: NavIconName; className?: string; strokeWidth?: number; title?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 ${className}`}
      aria-hidden={title ? undefined : true}
      role={title ? "img" : undefined}
      focusable="false"
    >
      {title && <title>{title}</title>}
      {PATHS[name]}
    </svg>
  );
}
