# PEIC owner action checklist

5 Dec 2026. Everything here is yours to do or decide; none of it was done in the review.

Written for: the owner.

## A. Before the deploy (these gate the release)

| # | Action | Why | How long |
|---|---|---|---|
| A1 | **Decide whether marketing pages may be measured by Google Analytics.** The release adds GA to `/`, `/home`, `/about`, `/contact` and `/methodology`. In August 2026 (commit `5e0751f`) analytics was deliberately kept off those pages. Reply "keep" or "revert". | The release reverses an earlier decision of yours. Reverting is a small, separately tested change | 1 minute to decide |
| A2 | **GA4: switch off "Page changes based on browser history events".** Admin → Data streams → the web stream → Enhanced measurement (gear) → Page views → Show advanced settings → untick it → Save. Change nothing else. Steps: `docs/ga4-owner-action-guide.md` | **Do it now, not at deploy time.** The live release `61cc5cd` already sends its own page view on every navigation, so while the setting is on, navigations are counted twice today | 2 minutes |
| A3 | **Authorise the deploy** and choose the route: merge `feat/seo-growth-engine` into `main` (Production) after a Preview look, or ask me to prepare it. Name the commit you approve (see the final report). | Nothing was pushed or merged | — |
| A4 | Confirm the rollback target in Vercel: the current Production deployment of `61cc5cd` (`dpl_3JLDnnaRqAErShp6dgjwqXJhMqC9` on 2 Dec) | So a rollback is one click | 1 minute |

Notes on A3:
- A push of the feature branch makes a **Preview** deployment. The Preview environment uses a Supabase project with no canonical data, so Preview pages show fallbacks; that is expected and not a defect.
- A push to `main` normally deploys Production automatically; on 21 Nov it did not and a manual Production deploy was needed. Check the Vercel dashboard after the push.

## B. After the deploy (same day)

| # | Action | Where |
|---|---|---|
| B1 | Run, or let me run, the post-deployment checks, including the homepage check **at least 15 minutes after** the deploy | `docs/peic-post-deployment-verification-plan.md` §1–3 |
| B2 | GA4 DebugView: one `page_view` per navigation, `cta_clicked` and `contact_clicked` with labels only | same document §4 |
| B3 | Sign in with a member account and open one members-only page and one dataset download; sign in as admin and open `/admin/system-health` | I cannot do this without your session |

## C. Data freshness (independent of the deploy; urgent)

State read on 5 Dec, 00:03 PKT (read-only):

| Task | Last run | Result | Next run |
|---|---|---|---|
| PEIC SBP Ingestion | 3 Dec 09:11 | `0x8007042B` (process ended unexpectedly) | 5 Dec 08:00 |
| Net liquid reserves, FRED, World Bank | 23 Nov 13:15 | `0x1` (failed) | 7 Dec 08:15–08:45 |
| Yahoo gold | 3 Dec 09:11 | `0x0` | 3 Jan |

The SBP task's 4 Dec run did not happen (the laptop was probably off or asleep at 08:00, or you were logged off). Whether data was written on 3 Dec before the process ended is unknown; I did not query Production.

| # | Action | Where |
|---|---|---|
| C1 | Make sure the laptop is on, awake and logged in at 08:00 on 5 Dec, or run the SBP task from Task Scheduler ("Run") once you are logged in | Task Scheduler |
| C2 | Harden the three weekly tasks (network condition, 3 restarts, logon trigger) with the script in the action plan; **run it once** | `docs/peic-data-freshness-action-plan.md` §5 step 2 |
| C3 | Point the tasks at the logging wrapper (optional but recommended) | same, step 3 |
| C4 | Refresh net liquid reserves, FRED and World Bank once, by hand (a Production write you authorise) | same, step 5 |
| C5 | Next morning: watchdogs green; the landing ticker's FX reserves cell loses "stale" | same, step 6 |

## D. Within the next two weeks

| # | Action | Where |
|---|---|---|
| D1 | Search Console: verify the domain, submit `sitemap.xml`, inspect four URLs | `docs/peic-search-console-audit.md` §4 |
| D2 | Confirm the contact mailbox shown on `/contact` is monitored | — |
| D3 | Decide the privacy position: a short privacy notice (what GA collects, retention, opt-out) and whether to add a consent banner. Analytics already runs on the app pages without one; the release extends it to five more pages | `docs/peic-analytics-conversion-audit.md` §6 |
| D4 | Legal review of the public disclaimer (`/methodology#disclaimer`) | — |
| D5 | Decide the secondary text colour. The remaining 42 contrast findings come from two app-wide colours (`light:text-slate-400`, 463 uses; `pe-text-3` on tinted panels, 4.43 vs 4.5). Darkening them is a design-wide change | `docs/peic-regression-test-report.md` §2.8 |
| D6 | Thin pages (EUR, GBP, Henry Hub): expand, merge or keep | `docs/peic-content-seo-audit.md` |
| D7 | Mark `contact_clicked` as a key event in GA4 if contact matters to you | GA4 → Admin → Events |

## E. Still pending from earlier releases (unchanged by this one)

- Production migrations `0056b`, `0057`, `0058`, `0059` remain unapplied and need your separate approval; this release does not depend on them.
- Observe a natural run of `global-markets-freshness` (never trigger it by hand).
- Pending decision on the PBS 12-group CPI import (schedule or manual).
