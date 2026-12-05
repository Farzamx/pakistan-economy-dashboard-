# PEIC analytics and conversion audit

2 Dec 2026. Production at commit `61cc5cd`; changes on branch `feat/seo-growth-engine`, **not deployed**.

Written for: the project owner.

Labels: **[V]** verified · **[L]** implemented locally and tested, not deployed · **[R]** recommendation · **[O]** owner action · **[N]** not accessible or not tested.

**No GA4 data or property access was available.** Nothing here claims that analytics is working in the real GA4 property; the tests below use a build with a fake measurement ID and a local stub in place of Google's script, so nothing was sent to Google. I changed no GA4, Search Console or Vercel setting.

## 1. How analytics works today **[V]**

| Piece | File | What it does |
|---|---|---|
| Bootstrap and first page view | `src/lib/analytics/pageLocation.ts` (`gaBootstrapScript`) | Inline script before Google's: sets `page_location` and `page_referrer` to origin plus path, calls `config` with `send_page_view: false`, sends the first `page_view` with those fields |
| Wire-level guard | same file (`GA_TRANSPORT_FILTER`) | Wraps `sendBeacon`, `fetch`, XHR and image requests for Google collection hosts and cuts `dl`, `dr` and any URL on this site at the first `?` or `#`, so GA's own history-event hits cannot leak a query string or token |
| Route changes | `src/components/PrivacyGoogleAnalytics.tsx` | On each pathname change sends one `page_view` with sanitised fields; a query-only change on the same path sends nothing |
| Custom events | `src/lib/analytics/events.ts` + `src/components/AnalyticsListener.tsx` | Allow-listed events with allow-listed parameters, all short fixed labels or paths without query |
| Mount | **before:** inside `AppShell` (app routes only). **after [L]:** in `ConditionalAppChrome`, above both the marketing and the app branches | |

Events that exist **[V]**: `csv_download`, `dataset_download`, `chart_interaction`, `calculator_use`, `calculator_complete`, `internal_nav`. **[L]** new: `contact_clicked`, `cta_clicked`.

No Search Console verification tag exists in the code. There is no consent banner and no public privacy notice (see §6).

## 2. Findings against the questions asked

| Question | Finding |
|---|---|
| Which routes send page views? | **Before:** only app routes (the 37 indicator pages, Overview, site map, members pages). **Not** the landing page, `/home`, About, Contact or Methodology [V]. **After [L]:** all of them, from one instance |
| Which are excluded? | Before: the five marketing routes, by an earlier performance decision. After: none |
| Back and forward tracked correctly? | Yes: one `page_view` each, correct referrer [V in browser, before and after] |
| Duplicates possible? | **Yes, in one case:** GA4's "Page changes based on browser history events" setting (currently on, because the old Production build relied on it). With the new code and the setting on, every in-app navigation is counted twice. The code cannot prevent this; the property setting must be switched off at deploy time [O] |
| A second instance when moving from a marketing page into the app? | Not a risk before (analytics did not exist on marketing pages). With the new mount it is a single instance above both branches, so there is no remount and no double bootstrap [L, tested] |
| Can query parameters or tokens leak? | Not through the app's own events or page views (tested with `?token=…&utm_source=…#frag`); not through GA's automatic history hits either, because of the wire-level guard [V] |
| Do custom events carry only safe labels? | Yes: each parameter is on an allow-list, strings are cut at 100 characters, `*_path` values lose any query or fragment, and the new events accept only two fixed lists of labels [L, tested] |
| Consent and privacy respected? | **Partly.** Nothing personal is sent. But there is no consent mechanism and no privacy notice, and which law applies depends on where your visitors are. See §6 [O] |

## 3. What changed locally **[L]**

1. **Analytics mounted once, above both branches** of `ConditionalAppChrome`. Marketing pages are now measured; moving between marketing and app pages does not create a second instance.
2. **`contact_clicked`** (parameters `channel` ∈ {`email`, `linkedin`}, `page_path`) on the footer, About and Contact links.
3. **`cta_clicked`** (parameters `cta` ∈ {`open-platform`, `how-we-calculate`}, `page_path`) on the landing page's two buttons.
4. The listener accepts only those fixed labels; it never reads the address, the link target or the link text. Tests assert this.

Everything is behind the existing `NEXT_PUBLIC_GA_MEASUREMENT_ID`; with no ID, nothing loads.

## 4. Test evidence (local build, fake ID, stubbed script) **[V]**

| Check | Result |
|---|---|
| Each of `/`, `/home`, `/about`, `/contact`, `/methodology` with a query and fragment in the URL | exactly one `page_view`, origin plus path only, nothing from the query in the data layer (10 of 10) |
| Landing → `/overview` (client navigation) | two page views, second has the landing page as referrer |
| Back to landing, forward to `/overview` | one page view each (4 in total), no two identical in a row |
| `config` | called once, `send_page_view: false` |
| `cta_clicked` (both buttons), `contact_clicked` (email and LinkedIn) | sent with fixed labels and a path; no address or text anywhere in the payload |
| App routes (unchanged logic) | first page view, navigation, back, forward, query-only change, `dataset_download`, `chart_interaction`, `internal_nav`, privacy scan, no duplicates, nothing contacted Google (12 of 12) |
| Chrome switch | marketing and app chrome correct at every step of a client-side walk, no hydration error |
| Unit and source tests | `pageLocation.test.ts`, `growthPhase.test.ts`, `conditionalAppChrome.test.ts` |

The older script's four assertions that marketing pages load no analytics now fail **by design**; they encoded the previous behaviour.

**Not tested [N]:** the real GA4 property (DebugView, Realtime), consent behaviour, the effect of Google's script loading on the marketing pages' real-user load time (lab runs aborted the script; the lab shows +5 KB of JavaScript on the landing page and unchanged request counts, CLS 0), and GA's own history-event hits in a real browser with the live setting.

## 5. Recommended event plan

Only events that match a real interaction are built. Everything else is a recommendation.

| Event | Status | Reasoning |
|---|---|---|
| `page_view` | Exists; now on every public page [L] | Includes `page_location` (origin plus path) and `page_referrer` |
| `indicator_view` | **Not built** | A page view of an indicator URL already is this; a second event would double-count. Instead, build a GA4 audience or exploration filtered on the indicator paths (no code) |
| `search_used`, `search_result_selected` | **Recommended, not built** | The header search lives in the app shell. If built, send only the result's path and rank, **never the query text** (queries can contain personal data). Needs a small, separate change and test |
| `calendar_event_opened` | **Recommended, not built** | The calendar is members-only. An event slug is public information (safe to send), but it needs a look at the calendar component first |
| `methodology_viewed` | **Not built** | The page view of `/methodology` already is this |
| `contact_clicked` | Built [L] | Fixed channel label only |
| `cta_clicked` | Built [L] | Fixed label only; shows how many landing visitors choose "Open the platform" versus "How we calculate it" |
| `signup_started` | **Recommended** | A page view of `/signup` marks the start; no event needed |
| `signup_completed` | **Recommended, not built** | Sign-up completes through an emailed link and a server callback; a reliable event needs a server-side signal, not a client click. Do not send email or user id |
| `internal_nav`, `dataset_download`, `chart_interaction`, `calculator_*` | Exist | Unchanged |

**Never collected:** email addresses, names, tokens, search text, member profile or financial data, amounts typed into calculators.

## 6. Privacy and consent **[O]**

- **What is collected today:** GA4's standard data (device, approximate location from IP, the pages and events above). PEIC adds no personal field.
- **Gaps:** no privacy notice on the site and no consent control. For visitors in some jurisdictions that is a legal requirement; for others it is good practice. I have not given legal advice and the site's text has not had legal review.
- **Recommended:** a short public privacy notice (what GA collects, retention, how to opt out) and a decision on a consent banner. Google's GA4 settings for data retention and consent mode are **owner settings that I did not touch**.

## 7. Conversion and visitor journey

The journey is **Landing → Overview → Indicator page → Methodology → deeper engagement (account, tools, contact)**.

| Step | Is the next step clear? | What measures it | Gap and recommendation |
|---|---|---|---|
| Landing → Overview | Two buttons: "Open the platform", "How we calculate it" | `cta_clicked` [L], page views | Clear. The hero line "numbers you can act on" suggests advice; keep the disclaimer visible or soften the line |
| Overview → Indicator | Tiles and links | `internal_nav`, page views | Fine |
| Indicator → Methodology | Was a gap: no link from indicator pages | Page views of `/methodology` | **Fixed [L]:** every indicator page links the Methodology |
| Indicator → another indicator | "Related pages" | `internal_nav` | Related links are curated per page; cluster hubs would help |
| Indicator → return visit | Nothing invites a return | none | **Recommended:** a "recently updated" strip and freshness shown as a feature; a public economic calendar; no newsletter until consent, delivery and unsubscribe are designed |
| Visitor → account | Sign-in link; some tools need an account | page views of `/signup` | Say once, plainly, what is free and what needs an account (landing page) |
| Visitor → contact | Footer, About, Contact | `contact_clicked` [L] | The mailbox is unconfirmed [O] |
| Visitor → share | Social card exists; no share control | none | Optional: a copy-link button on indicator pages; no tracking beyond a fixed label |

**Not recommended:** fake testimonials, user counts, endorsements or reviews; a newsletter or email capture without a privacy and delivery design; an unprotected public form.

## 8. Owner instructions **[O]**

**A. Browser-history setting (the one that matters; overdue if not done on 2 Dec).**
1. Open GA4: Admin (gear) → Data collection and modification → **Data streams** → the web stream for pakeconintel.com.
2. Under **Events**, open **Enhanced measurement** (the gear icon on that row).
3. **Page views** → **Show advanced settings** → untick **"Page changes based on browser history events"**. Leave "Page views" itself on. Save. Do not change any other toggle. (The same steps are in `docs/ga4-owner-action-guide.md`.)
4. **Do this now** (corrected 4 Dec 2026). An earlier version of this line said to wait for the next deploy because the old build depended on the setting. That was wrong: the release live since 2 Dec (`61cc5cd`) already sends its own page view on every navigation, so with the setting on, navigations are counted twice today. Only the build before 2 Dec depended on it.

**B. Verify (10 minutes).** In GA4: Admin → DebugView (use Tag Assistant or the Google Analytics Debugger extension). Browse `/`, then `/overview`, then an indicator page, then Back and Forward. Expect exactly one `page_view` per navigation with `page_location` = origin plus path and no `?`. Click "Open the platform" and expect one `cta_clicked`; click the footer e-mail link and expect one `contact_clicked`.

**C. After 24 hours.** Reports → Engagement → Pages and screens: no path ever contains `?`; the landing, About, Contact and Methodology now appear.

**D. Optional, in GA4.** Mark `contact_clicked` as a key event if contact matters to you. Link the property to Search Console (Admin → Product links) so landing-page queries and sessions can be read together.

**E. Not mine to change:** data-retention period, consent mode, Google Signals, and any link between GA4 and ads. Decide these with your privacy position in §6.
