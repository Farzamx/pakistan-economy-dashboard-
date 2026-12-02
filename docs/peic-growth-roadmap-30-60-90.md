# PEIC growth roadmap: 30, 60 and 90 days

2 Dec 2026. Built from the audits in this phase. Replaces the sequencing in `docs/peic-growth-roadmap.md` (which keeps the earlier detail).

Written for: the project owner.

- **Priority:** P0 security, data integrity or serious Production risk · P1 major SEO, reliability or trust issue · P2 meaningful growth and conversion opportunity · P3 cosmetic or low impact.
- **Effort:** S under a day · M one to five days · L over a week. **Owner** = only the owner can do it.
- **No traffic, ranking or conversion outcome is promised.** "Expected benefit" says what the change is for; "Success metric" says how you would know, using data that does not exist yet and must be collected first.

## Days 1–30: ship the fixes, restore data, start measuring

| # | Item | Problem and evidence | Proposed solution | Expected benefit | Effort | Risk | Depends on | Success metric | P |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Review and deploy this branch | Hydration error on `/`; no disclaimer on 42 of 43 pages; 26 of 31 template pages without methodology or limitations; "live" and "real-time" wording; marketing pages unmeasured | Owner reviews the local commit, approves deploy; I verify on the real domain afterwards | Honest, explained, accessible pages; one analytics instance | S (owner) + verification | Low to medium: the homepage chrome decision changes for every page (verified on 44 routes, client navigation and no-JS); the Vercel trigger was **not** reproduced locally | Owner approval | After deploy: no React #418 on `/` after a 15-minute regeneration; `/` server HTML has no app header; disclaimer on 43 of 43 | P1 |
| 2 | GA4: switch off "Page changes based on browser history events" | Duplicate page views with the new code | Owner steps in `docs/ga4-owner-action-guide.md`, **right after** the deploy | Correct page-view counts | S (owner) | Low | #1 | DebugView: one `page_view` per navigation | P1 |
| 3 | Search Console: verify, submit sitemap, inspect 4 URLs | No indexing data exists | Checklist in `docs/peic-search-console-audit.md` §4 | The first real data on discoverability | S (owner) | Low | #1 | Sitemap "Success, 43 URLs"; 4 URLs "available to Google" | P1 |
| 4 | Harden the ingestion tasks and refresh data | Weekly tasks lack the network condition, retries and a logon trigger; reserves four weeks stale | Steps in `docs/peic-data-freshness-action-plan.md` §5 | Fewer missed runs; a log when one fails; reserves current | M (owner) | Low: settings only; a manual refresh is a Production write you authorise | None | No watchdog failure for 14 days; `END … exit=0` for every trigger | P1 |
| 5 | Confirm the contact mailbox | Contact page points to a mailbox nobody has confirmed | Owner confirms it is monitored (and sets a reply routine) | A working trust signal | S (owner) | None | None | A test message is answered | P1 |
| 6 | Privacy notice and consent decision | Analytics runs with no notice or consent control; GA4 retention and consent are owner settings | Short public privacy notice; decide on consent for your visitor locations; legal review | Legal and trust baseline | M (owner, adviser) | Medium if left | None | Notice live; decision recorded | P1 |
| 7 | Decide the thin pages | EUR, GBP, SAR and Henry Hub: one number, no history, near-duplicates | Merge into a PKR rates hub with 301s, or `noindex` until improved (or keep) | Cleaner index; fewer duplicate signals | S–M | Low if reversible | Search Console data (optional) | Fewer "duplicate" or "crawled, not indexed" entries for those URLs | P2 |
| 8 | Accessibility pass 2 | After the landmark and skip-link fix, axe still reports colour contrast (172 elements on 21 page views), links distinguished only by colour (18), a few heading-order and landmark-label items | Fix the token-level contrast first (secondary text, badges), underline in-text links, correct heading levels | Readable, WCAG-aligned pages | M | Medium: design-token changes touch every page; test visually | #1 | axe: 0 serious on the 15 scanned page types | P2 |

## Days 31–60: deepen the pages that matter

| # | Item | Problem and evidence | Proposed solution | Expected benefit | Effort | Risk | Depends on | Success metric | P |
|---|---|---|---|---|---|---|---|---|---|
| 9 | Add verified data to the thinnest high-intent pages | Current account, remittances, trade, FDI are about 400–700 words with one table | Fiscal-year totals, rolling 12-month sums and seasonality **from the SBP series already stored**; no invented history | Pages that answer the query fully | M each | Medium: new calculations need tests and source notes | Item 1 live | Pages move from B to A by the audit's rubric; later: impressions and CTR per page | P2 |
| 10 | Two sourced explainers | No page for "how the SBP sets the policy rate" or "IMF programmes and Pakistan's economy" | Write from SBP and IMF primary documents; link to the indicator pages | Pages for informational queries; internal links to indicators | M each | Medium: factual accuracy and dates | Primary sources | Indexed; impressions for their queries | P2 |
| 11 | Public data-status page | Visitors cannot see which sources are current; owner has only the admin page | One read-only page using the freshness engine's verdicts | Trust; fewer "is this stale?" doubts | M | Medium: new public route, access-policy and route-inventory review | Access review | Page live; stale labels match it | P2 |
| 12 | First Search Console review | Titles and descriptions have not been tested against real queries | After 2–4 weeks of data: rewrite titles for high-impression, low-CTR pages; strengthen pages at positions 8–20 | Evidence-based metadata | S–M | Low | #3 | CTR on the changed pages | P2 |
| 13 | Search events without text | Cannot see which searches succeed | `search_result_selected` with the result path and rank only, never the query | Understand navigation | S | Low if queries are never sent | #1 | Event counts; no query text in any payload | P3 |

## Days 61–90: compound

| # | Item | Problem and evidence | Proposed solution | Expected benefit | Effort | Risk | Depends on | Success metric | P |
|---|---|---|---|---|---|---|---|---|---|
| 14 | Public economic calendar | The calendar is members-only; it is the page most likely to earn repeat visits and links | A public read-only calendar of scheduled releases and policy dates (sources named) | A reason to return; shareable | L | Medium: access-policy change, SEO and data review | Review | Returning visitors; links | P2 |
| 15 | Hosted runner for FRED, World Bank, Yahoo | Everything depends on one laptop | A scheduled workflow for the three sources that are reachable from a hosted runner; SBP stays local | Fewer misses | M | Medium: secrets and cost | Owner decision | No stale watchdog for those jobs for 60 days | P2 |
| 16 | Cluster hubs and internal links | Pages link by a fixed related list | Hub sections for trade, prices, external accounts, money; a PKR rates hub if chosen in #7 | Clearer structure for readers and crawlers | M | Low | #7 | Pages per session; second-page rate | P2 |
| 17 | Field performance review | Only lab data exists; the Interest Rate page is 1.4 MB of HTML (81 KB over the wire) | Read Core Web Vitals field data in Search Console; thin chart data on the interest-rate page only if field LCP or INP is poor | Fix what real users feel | M | Low | #3 data | Field LCP/INP in the "good" range | P3 |
| 18 | Legal review of disclaimer and privacy text | Neither has been reviewed | Short review by an adviser | Confidence | S | None | #6 | Sign-off | P2 |

## What this roadmap deliberately leaves out

Hundreds of programmatic pages; a newsletter or any email capture (until consent, delivery and unsubscribe are designed); fake testimonials, user counts or endorsements; stock-market features (PEIC's scope excludes them); any claim of real-time data or institutional-grade research.
