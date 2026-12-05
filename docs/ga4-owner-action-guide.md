# GA4 owner action: turn off history-change page views

**Status: NOT done.** It needs the GA4 property owner; nothing was changed in GA4. The code-side fix (only origin + path ever reaches GA) stays in place regardless.

> **Timing (updated 4 Dec 2026): do this now.** `feat/seo-growth-engine` was deployed on 2 Dec (`61cc5cd`), so the condition below has been met. The note that follows is kept as history.
>
> **Timing (added 29 Nov 2026, marketing audit): do this on the day `feat/seo-growth-engine` is deployed, not before.**
> - The current Production code (`main`) uses `@next/third-parties`, which sends only the first page view. Its in-app navigations are counted **only** through this GA4 setting, so switching it off while `main` is live would stop counting them.
> - The branch sends its own `page_view` on every route change. With the setting on, it would double-count.
> - See `docs/peic-analytics-measurement-plan.md` §2.

## Why

GA4's enhanced measurement can send its own `page_view` whenever the browser history changes (`pushState`, `replaceState`, `popstate`). PEIC already sends one page view per in-app navigation, with a sanitised URL.

With the setting on:
- a navigation can be counted **twice**;
- a change that touches only the query string or the hash produces an **extra** page view.

The code's wire-level guard already strips the query and fragment from those hits, so nothing sensitive is sent. The setting only adds duplicates.

## Steps

1. Google Analytics → **Admin** (gear, bottom left) → the PEIC property.
2. **Data collection and modification → Data streams** → the web stream for `www.pakeconintel.com`.
3. Under **Events**, open **Enhanced measurement** (the gear icon on that row).
4. **Page views** → **Show advanced settings**.
5. **Untick "Page changes based on browser history events"**. Leave "Page views" itself on.
6. **Save**.

## Effect

- First loads are still counted (by PEIC's own page view).
- In-app navigations are counted once, by PEIC's own `page_view` on each route change.
- Query-only or hash-only changes (for example opening a tab on a page) no longer create page views.
- Reports for days before the change are unaffected.

## How to verify (DebugView)

1. Install Google's Tag Assistant extension, or open the site with debug mode enabled through it.
2. GA4 → **Admin → DebugView**, then pick your device.
3. Load `https://www.pakeconintel.com/overview`. There should be exactly **one** `page_view`, with `page_location` = `https://www.pakeconintel.com/overview`.
4. Click an in-app link, for example Inflation. There should be exactly **one** new `page_view`, its `page_referrer` the previous path.
5. On a page that changes only its URL query or hash, change it. There should be **no** new `page_view`.
6. Open `https://www.pakeconintel.com/subscriptions/manage?token=TEST123`. The `page_view` shows `…/login` (guest) or `…/subscriptions/manage` (member), and **`TEST123` appears nowhere**.

Then record the date and who made the change in the incident notes.
