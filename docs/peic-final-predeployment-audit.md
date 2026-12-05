# PEIC final pre-deployment audit

4–5 Dec 2026. Review of the growth-phase commit `1f16e40` (branch `feat/seo-growth-engine`) before any Production release, and of the fixes made during the review.

Written for: the owner, and whoever approves or maintains the release.

Status labels: **PASS** · **PASS WITH CAVEAT** · **BLOCKER** · **OWNER ACTION** · **POST-DEPLOY VERIFICATION**. Verification labels: *local* (laptop or local staging-connected build), *staging*, *Production* (public read-only requests to the current release `61cc5cd`), *not verified*.

## 1. Repository state **[verified locally]**

| Item | Expected | Found |
|---|---|---|
| Branch | `feat/seo-growth-engine` | same |
| Local HEAD at start | `1f16e40` | same, working tree clean |
| `main` (local and remote) | `61cc5cd` | same (`git ls-remote`, nothing fetched into refs) |
| Remote feature branch | `554da4a` | same |
| Stashes | `736eb74`, `67b56fe`, `f681845` | all three present, untouched |
| `61cc5cd..554da4a` | docs | 3 docs files |
| `554da4a..1f16e40` | growth phase | 50 files, +1,792 / −93 |

Nothing was reset, rebased, cherry-picked, cleaned, deleted or overwritten. The review's fixes are committed on top of `1f16e40` (see the final report for the SHAs).

## 2. The growth-phase changes, item by item

"Tests pass" was not taken as proof: each item was read in the source, rendered in the build and, where it describes data, compared with what the page actually shows.

| # | Item | Purpose met? | Defects found in review | After fixes |
|---|---|---|---|---|
| 1 | **Indicator guidance registry** (`src/lib/indicatorProfiles.ts`, 31 template pages) | Yes: each page now says how to read a rise or fall, how the figure is compiled and its limits | **Several readings described a different series from the one shown.** Fiscal deficit: the page shows a signed balance (negative = deficit) and the guide said "higher = larger deficit", which is backwards. FDI: guide described gross inflows; the page shows net FDI. Money supply: described growth; the page shows the stock. GDP, LSM, private credit: level wording for growth-rate series. Food, SPI, core inflation: "lower" implied prices fall rather than rise more slowly. Core: "the State Bank targets" (it has no core target). External debt: "lower means" overstated. Energy, US 10-year, gold, silver: methodology named the wrong source or "spot" for futures | **PASS**: all corrected; a new test pins the readings to what each page shows (signed balances, net FDI, slower-rise wording, no "targets", no "spot", energy fallback) |
| 2 | **Public disclaimer** (short form on 43 pages, full text at `/methodology#disclaimer`) | Yes | none | **PASS WITH CAVEAT**: 43 / 43 in the build; no legal review (**OWNER ACTION**) |
| 3 | **"Live" / "real-time" wording** | Yes; a source test forbids positive claims | Pre-existing on Production: gold and silver called COMEX futures prices "spot"; the Methodology page said FRED series are "monthly" (rates are daily) | **PASS**: fixed; only negations ("not live") remain on `/` and `/methodology` |
| 4 | **Gold and silver metadata** | Must make clear these are international prices converted to PKR | Body still said "spot" and the label was ambiguous | **PASS**: title "… International Price in PKR", KPI "(Latest International Price)", note "international market price, not a local Sarafa Bazaar quote"; terminology and Urdu/Roman-Urdu toolkit text aligned |
| 5 | **Accessibility** (`<main id="main-content">`, skip-link target, named scroll regions) | Yes | In-text links distinguished by colour only (9 links), `h4` after `h2` (4 headings), one unfocusable scroll region, several too-light labels | **PASS WITH CAVEAT**: those fixed; 42 contrast findings remain from two app-wide colours (**OWNER ACTION**, design decision) |
| 6 | **Hydration fix** (`ConditionalAppChrome` from the route tree) | Yes | The 2 Dec report said the trigger was not proven | **PASS WITH CAVEAT**: trigger now proven on Production (section 3); the fix covers exactly that case; **POST-DEPLOY VERIFICATION** required |
| 7 | **Marketing-page analytics** (mounted once above both branches) | Works as designed, no duplicates, no leaks | Reverses the August 2026 decision (commit `5e0751f`) to keep analytics off marketing pages; GA4 guidance said to wait for the deploy before switching off the history-events setting, which was wrong | **OWNER ACTION**: confirm or revert; guidance corrected in four documents |
| 8 | **`contact_clicked`, `cta_clicked`** | Fixed labels only | none | **PASS** (local, fake ID) |
| 9 | **Ingestion wrapper** (`ops/ingestion-wrapper/run-ingestion.cmd`) | Logs and preserves exit codes | **Its network wait used `timeout`, which exits at once with an error when input is redirected, as under Task Scheduler: the wait would have been skipped.** The owner snippet's logon trigger lacked `-User` and would have needed an elevated prompt | **PASS**: wait uses `ping`; executed against a fake repository (success 0, script failure 7 passed through, no network → waits then runs, missing repository 3, missing node 9009, no argument 2); snippet corrected and validated in memory only |
| 10 | **Changed tests** (`downloadDatasetsShortcut`, `pageLocation`) | They pinned the old mount point and path list; changes follow the new design without weakening any privacy assertion | none | **PASS** |
| 11 | **Route-tree layout** | `/` → no segment; `home`, `about`, `contact`, `methodology` → one; anything deeper → app | none | **PASS**: unit tests for `/`, `/index`, empty, null, `/_not-found`, `/page`; 44 routes server-rendered with 0 mismatches |
| 12 | **Documentation accuracy** | | The 2 Dec reports carried the GA timing error and the unproven trigger | **PASS**: corrected; older reports marked as superseded in part |

## 3. Hydration fix: what is now proven

| Evidence (public, read-only, Production `61cc5cd`, 4 Dec) | Meaning |
|---|---|
| Regenerated `/` carries `"c":["","index"]` in its flight data and contains the app's "Skip to main content" | Vercel regenerates the root page with server pathname **`/index`**; the old code compared the pathname with `"/"`, failed, and chose the app header |
| `/home` → `["","home"]`, `/about` → `["","about"]` | other marketing pages are not affected, as observed |
| Route tree of `/` is the root page with no child segment | `useSelectedLayoutSegments()` returns `[]`, which the fix treats as marketing |

No other component on the landing page decides anything from `usePathname()` during render.

**Verified locally:** correct header on all 44 routes; client navigation both ways on desktop and mobile with no hydration or React error; JavaScript-off rendering on 43 pages. **Not verified:** the fix on Vercel's regeneration path, which only exists after a deploy. Steps: `docs/peic-post-deployment-verification-plan.md` §2 (wait at least 15 minutes, confirm a regenerated copy by `"c":["","index"]` or its `Age`, then check no "Skip to main content" and no React #418).

## 4. Security and access control

**PASS** (local, by test and source diff). No file under `supabase/`, the proxy, access policy, route inventory, auth, APIs, Supabase clients, writers, scripts, configuration or dependencies changed. 578 / 578 security tests pass. Detail: [peic-security-regression-report.md](peic-security-regression-report.md).

## 5. Database and migrations

**PASS WITH CAVEAT.** Expected Production state (recorded 2 Dec, not re-queried): `0055` and `0056a` applied; `0056b`, `0057`, `0058`, `0059` not applied. All 38 database functions the code calls are defined by `0055` or earlier or by `0056a`; no call to the writer `0056b` revokes. The release adds no database call, migration, policy, grant or privilege. Caveat: staging has later migrations than Production, so staging runs do not prove Production compatibility; the static scan does.

## 6. Analytics and privacy

| Check | Result |
|---|---|
| Mounted exactly once, above both marketing and app chrome | PASS (source and browser test) |
| Duplicate page views on navigation, Back, Forward | none (local) |
| Query, fragment, token in any hit | none (local; wire-level guard) |
| Event parameters | fixed labels and paths only |
| Consent claims | none: the site claims no consent mechanism and has none |
| Real GA4 property | **not verified**; DebugView steps in the post-deploy plan |

**OWNER ACTION:** confirm marketing-page measurement (or revert); switch off the GA4 history-events setting now (it double-counts on the live release today); decide the privacy notice and consent position. **Analytics is not Production-verified.**

## 7. SEO and public pages

**PASS** (local build; plus Production `61cc5cd` read on 4 Dec for comparison). 43 / 43 sitemap pages: 200 for guest and Googlebot, self canonical, no `noindex`, one `<h1>`, social image, JSON-LD valid, no stock-market path, no members-only content exposed. Long titles and descriptions: the same two as on Production (the review shortened the one it had lengthened). Search performance data was not available and none is claimed.

## 8. Accessibility and performance

Accessibility **PASS WITH CAVEAT**: automated (axe) results improved from 172 to 42 contrast findings; in-text links, heading order and scroll regions now 0. Remaining contrast is two app-wide colours (owner design decision). **Manual keyboard and screen-reader testing were not done.**

Performance **PASS**: +4 KB of script on the five marketing pages (analytics), unchanged elsewhere, same number of requests, CLS 0 (lab). No field data.

## 9. Data freshness and the wrapper

The release changes no ingestion code and no economic value. Current state is an **OWNER ACTION**, independent of the deploy:

- SBP task: last run 3 Dec 09:11 ended with `0x8007042B` (process ended unexpectedly); the 4 Dec 08:00 run did not take place; next 5 Dec 08:00. Whether the 3 Dec run wrote data before it ended is unknown (Production not queried).
- Net liquid reserves, FRED, World Bank: last run 23 Nov, failed (`0x1`); next 7 Dec; still no network condition, no restarts.
- Current Production ticker (4 Dec): FX reserves labelled "stale" (6 Nov); other cells current. The site labels stale figures and never invents values.

Nothing was triggered, registered or changed in Task Scheduler. Steps: [peic-owner-action-checklist.md](peic-owner-action-checklist.md) §C.

## 10. Classification

| Item | Status |
|---|---|
| Repository state | PASS |
| Security, access control, S-1, stock removal | PASS |
| Database compatibility | PASS WITH CAVEAT (static; Production state not re-queried) |
| Indicator guidance, disclaimer, wording, gold/silver | PASS (disclaimer: legal review is an OWNER ACTION) |
| Hydration fix | PASS WITH CAVEAT + POST-DEPLOY VERIFICATION |
| Marketing-page analytics | OWNER ACTION (confirm or revert) |
| GA4 history-events setting | OWNER ACTION (now) |
| Full test suite, build, HTTP, no-JS, navigation | PASS |
| TypeScript (stale generated file), whole-repo ESLint (25 pre-existing) | PASS WITH CAVEAT |
| Accessibility | PASS WITH CAVEAT (contrast design decision; manual testing not done) |
| Performance | PASS (lab only) |
| Data freshness | OWNER ACTION (not a release blocker) |
| Member-side behaviour after deploy | POST-DEPLOY VERIFICATION (needs your session) |
| **Blockers** | **None found** |
