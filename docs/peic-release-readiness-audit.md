# PEIC release-readiness audit (after the stock-market removal)

29 Nov 2026, 09:45–10:40 UTC. Branch `feat/seo-growth-engine`. **Audit and local hardening only.**
- **Not done:** no push, merge or deployment; no Production write; no job triggered.
- **Production access:** read-only only, with an explicit target and `--read-only` each time.

## 1. Executive summary

**Recommendation: READY FOR OWNER APPROVAL.** The release can enter the approved Production sequence, starting with the read-only pre-check and 0056a. Every step still needs your explicit approval.

**What changed since the removal report:**
- **P0 is now PASS.** Every scheduled job that was outstanding has run naturally and succeeded:
  - GitHub markets job: 3 runs;
  - Vercel 18:00 calendar sync;
  - Vercel 20:00 safety net.

  There have been 0 `unauthorized` errors and 0 failed function calls since the S-1 fix.
- **The stock-market removal holds in the final committed state.** It was re-verified on a fresh staging-connected build: 146/146 HTTP checks, 50/50 browser checks, and the removal regression suite (63 tests).
- **Two defects found and fixed locally (§9):**
  1. 0059 would have silently overwritten an unexpected writer definition. It now refuses anything but the exact 0056a or 0059 body.
  2. A timing-dependent failure in the assistant route tests.
- **One copy gap closed:** the Recommended Allocation panel now says it is illustrative, not personal investment advice.

**Not blocking, but needs your attention:**
- **Owner decisions** (§10): the GA4 setting before the deployment step, the Decision Lab weights, and the subscriber memo.
- **Stale ingestion:** three ingestion pipelines have been stale since 6–16 Nov (data freshness, not security).
- **Member-session re-check:** the signed-in member session was last exercised before the removal. It should be re-run on staging before the deployment step, because the profile read path changed (§9).

## 2. Git state

| Item | Value |
|---|---|
| Branch | `feat/seo-growth-engine` |
| HEAD at audit start | `e3ad8e1853678afa7a40c9a75369b39cb368c517` (the stock-market removal commit itself) |
| Removal commit / its parent | `e3ad8e1` / `3f62d37dd5e886521eb808ee142a8b335fb1819f` |
| Commits after the removal (at audit start) | none |
| `main` / `origin/main` | `83b5d5038ffc95e3f8942cd93482e0ce267a69e5` (unchanged) |
| `origin/feat/seo-growth-engine` | `a1fa370caa2f161e9dee227377632191b1431455`. Local is 3 commits ahead (`1590380`, `3f62d37`, `e3ad8e1`), plus this audit's commit; **nothing pushed** |
| Working tree at audit start | clean |
| Stashes (unchanged) | `stash@{0}` 736eb74b283ceac8047c28e25df4bf3226974336 (on main, Phase 9.1 restoration); `stash@{1}` 67b56fe7743d09bfaecf49be4db69cbcbd5428ce and `stash@{2}` f68184595ae954f85ce76784a1c74084c3fe2723 (fix/root-marketing-routing, Phase 9.1) |

The removal commit's diff (`3f62d37..e3ad8e1`): 106 files, about 350 insertions and 1,770 deletions. It is described in `docs/stock-market-feature-removal-report.md`.

## 3. Stock-market removal: verified in the final state

**Rebuilt from the current tree and connected to staging.** The environment was checked against 14 Production values and the Production host; build compiled, 293 static pages.

| Requirement | Evidence (29 Nov) |
|---|---|
| `/pakistan-stock-market` returns a real 404 | HTTP: 404 with no `Location` for a guest and for Googlebot, also with a query string or fragment. A trailing slash gets Next's 308 to the same path, then 404. Browser: 404 on desktop and mobile. |
| KSE-100 / PSX / PAK ETF not presented anywhere | HTTP: 0 stock-market names in the title, description, canonical, Open Graph, Twitter, JSON-LD or text of every page in the sitemap. Browser: 0 in the visible landing page and Overview. Unit test: a source-wide scan of `src/`, with 3 deliberate exceptions. |
| No ETF quote or history fetch | Build artefacts: 287 fetch-cache entries, 0 for `PAK`; the cached Yahoo symbols are `^TNX BZ=F CL=F DX-Y.NYB GC=F NG=F SI=F` only. 0 server bundles contain `pak-etf`, `getPakEtfKpi` or a `PAK` fetch. |
| No stock-market scheduled refresh | The market job only runs the audit (unit test: no Yahoo-module call at all). |
| No stock-market asset in the Decision Lab | Unit tests: buckets, presets and defaults (§7). |
| No search shortcut, assistant suggestion or routing branch | Unit tests: 10 search terms return nothing; router and web-search source checks. Browser: 8 terms show "No matches" on desktop and mobile; "Gold" still found. |
| No SEO page, sitemap entry, metadata or structured data | HTTP and unit tests (sitemap, `SEO_PAGES`, the KPI map, related lists, robots). |
| No navigation or homepage shortcut | Browser: every link in the DOM with menus opened; 0 to the removed page. The Markets strip has 4 cells. |
| The assistant's scope reply makes no search, model call or market request | HTTP: 3 questions answered with the scope message, `searchPerformed:false`. Unit tests: 11 cases with search, model and the whole market-data module mocked and asserted uncalled. |
| News does not rank stock headlines | Unit tests: those headlines score 0, `isStockMarketHeadline`, and the filter before ranking. |
| Saved-profile keys handled safely | `withoutRemovedAssets()` drops `psx`/`equities` on read only. No member profile was read or rewritten by this work. A member's next save stores the profile without those keys (§7). |
| Historical migrations kept | `supabase/migrations/` is byte-identical between `3f62d37` and HEAD. |

**Remaining scope still served (HTTP 200 with a heading):**
- gold, silver, DXY, WTI, Brent, natural gas;
- US 10-year, fed funds;
- USD/EUR/GBP/SAR to PKR;
- Pakistan interest rate, bond yields, inflation, GDP, fiscal deficit, current account, reserves;
- the Overview and the landing page.

The calendar and macro-intelligence routes exist (unit test), and the snapshot writer accepts all 12 symbols (PGlite and staging probe).

## 4. S-1 remediation dependency audit

| Migration | File (SHA-256 prefix) | Depends on | Guards (abort and roll back) |
|---|---|---|---|
| **0055** v2 NULL-safe helper | `supabase/migrations/0055_check_internal_secret_null_safe.sql` (`1a7b21a1`; SQL identical to the applied v2) | 0011, 0054 A | helper returns false (never NULL) for NULL, wrong or unknown input; stays owner-only; the existing secret still passes |
| **0056a** secret-checked writer (additive) | `supabase/proposed/0056a_…` (`804829b4`) | 0055 (uses the helper) | SECURITY DEFINER; owner can write the table and run the helper; `anon`-only; no PUBLIC; existing snapshot functions unchanged; read path intact |
| **0056b** close the open writer | `supabase/proposed/0056b_…` (`dee84e0e`) | **0056a and the deployed code** that writes through it | refuses without 0056a; old writer no longer executable by `anon`/`authenticated`/PUBLIC; read path intact |
| **0057** function-grant hardening | `supabase/migrations/0057_…` (`4fea4e0a`) | 0054/0055 state; Production rollback generated from that catalog | exact expected EXECUTE state for 40 functions; helper owner-only |
| **0058** table privileges | `supabase/proposed/0058_…` (`a586478d`) | the rollback captured at apply time (`0058_capture_rollback_grants.sql`) | all 25 tables exist with RLS; exact privilege set |
| **0059** drop `pak-etf` | `supabase/proposed/0059_…` (`dec59375`, updated this audit) | **0056a**, and the deployed code that no longer writes `pak-etf` | see below |

**0059 in detail (requirements from the brief):**

| Requirement | Status |
|---|---|
| Checks the expected starting state | **Fixed in this audit.** Before, 0059 only checked that the writer existed. It now also requires the body fingerprint (md5 of the body with CRs removed) to be exactly 0056a's `3da05402…` or 0059's own `ef08e219…`. Anything else is refused with nothing changed. |
| Does not silently overwrite an unexpected definition | **Fixed** (above). PGlite tamper test: a hand-edited body is refused and left untouched. |
| S-1 helper unchanged | Post-condition: the helper's full definition md5 is compared before and after. |
| Owner, SECURITY DEFINER, `search_path`, ACL unchanged | Post-condition (compared as one fingerprint) plus the `anon`-only check. |
| All 12 symbols kept | Post-condition per symbol. The new body must also be exactly `ef08e219…`. |
| No unrelated snapshot row modified | Post-condition: every other row's key and `captured_at` is identical. |
| Rollback honest about deleted rows | The rollback restores exactly 0056a's body (post-condition `3da05402…`). Its header states that deleted `pak-etf` rows are not restored. It also refuses an unexpected starting body. |
| Verification | `verify-0059.mjs`: **32/32** (was 26; 6 new for the fingerprint and tamper cases) |

The fingerprints were computed in PGlite from the repository files.

**Staging** (read-only today):
- before 0059: `3da05402…` (the saved pre-state);
- now: `ef08e219…`.

So the 0059 applied to staging on 28 Nov has exactly the body of the updated file. Only the new precondition block is newer, and it would accept staging's current state.

## 5. Migration state matrix

Read-only state queries, run on 29 Nov against both environments with the same SQL (`release-audit/state_matrix.sql`).

| | Repository | Staging: applied? | Staging: in migration history? | Production: applied? |
|---|---|---|---|---|
| 0055 v2 | `migrations/` | yes (helper `f76a9282…`) | yes | **yes** (`f76a9282…`, 28 Nov 09:15 UTC) |
| 0056a | `proposed/` | yes (writer exists) | no (letter suffix) | **no** (writer absent) |
| 0056b | `proposed/` | yes (old writer: `anon` false, `authenticated` false) | no | **no** (`anon` true, `authenticated` true) |
| 0057 | `migrations/` | yes (`reset_event_to_scheduled`: `authenticated` false; `service_role` off `log_cron_run`) | yes | **no** (both still true) |
| 0058 | `proposed/` | **no** (dry run rolled back; `anon` TRUNCATE on `subscribers` still true) | no | **no** (same) |
| 0059 | `proposed/` | yes (body `ef08e219…`; 0 `pak-etf` rows) | no | **no** (no writer yet; 0 `pak-etf` rows, 12 rows) |
| Migration history table | | 56 rows (recent: 0050–0055, 0057) | | **none** (Production has never used `db push`) |

## 6. Production rollout sequence and status

This follows `docs/production-rollout-execution-checklist.md`, which is the authority; nothing below simplifies it. **Every APPROVAL step needs your explicit approval at the time.** None was executed.

| # | Step | Preconditions | Artefact | Expected post-state and verification | Rollback | Status |
|---|---|---|---|---|---|---|
| 1 | Read-only pre-check | none | `supabase/rollout/production_precheck.sql` | helper `f76a9282…`, owner-only; new writer absent; old writer open; secret length 64; no history table; 21 callers; catalog equal to the 13:25 capture (else regenerate the 0057 rollback) | n/a | **ready** (read-only; today's state matrix agrees) |
| 2 | APPROVAL: 0056a | step 1 matches | `0056a_…` (`804829b4`) | `production_postcheck_0056a.sql`: new writer `anon`-only, SECURITY DEFINER, `search_path=""`; old writer and read function unchanged | drop the new function (code first) | **ready, awaiting approval** |
| 3 | Read-only post-check | 2 | as above | as above | | pending 2 |
| 4 | APPROVAL: merge and deploy the branch | 3; **P0 = PASS (met 29 Nov)**; **your GA4 decision**; recommended: a staging member-session re-run (§9) | `feat/seo-growth-engine` at the audited commit | site serves the removal; snapshot job writes through the new function | Vercel rollback to the previous deployment | **blocked on the GA4 decision and approval** |
| 5 | Observe a natural `global-markets-freshness` run (about 7 h cadence) | 4 | logs and `production_postcheck_0056b.sql` | new writer 204, `newest_snapshot` advances, 0 `unauthorized`, old writer not called | | pending 4 |
| 6 | APPROVAL: 0056b | 5 verified | `0056b_…` (`dee84e0e`) | `production_postcheck_0056b.sql`: old writer `anon`/`authenticated`/PUBLIC false | re-grant (**re-opens the vulnerability**) | pending 5 |
| 7 | Read-only post-check | 6 | | | | pending |
| 8 | Watch the next natural run | 7 | | as step 5 | | pending |
| 8a | APPROVAL: 0059 | 0056a applied, code deployed (step 4), writer body exactly `3da05402…` | `0059_…` (`dec59375`) | `production_postcheck_0059.sql`: no `pak-etf`, 12 symbols, `anon`-only, helper `f76a9282…`, 0 `pak-etf` rows | `0059_…_rollback.sql` (`aa405a6d`); rows not restored | pending 4 |
| 9 | APPROVAL: 0057 in a quiet window (avoid 09:00–10:45, 18:00–20:45 UTC and release windows) | 8 | `migrations/0057_…` (`4fea4e0a`) | `production_postcheck_0057.sql`: 35 lose `authenticated`, 3 owner-only, `service_role` removed from all 40 | `…_rollback_production.sql` (regenerate if step 1 shows a catalog change) | pending |
| 10 | Read-only post-check and natural runs | 9 | | calendar sync, 18:00 sync, 20:00 worker, 10:00 macro: all 200/204, 0 `unauthorized` | | pending |
| 11 | Later, separately | | 0058 (after a staging member check with the change applied); the notification-worker `authenticated` revoke; secret rotation | | per document | **owner decisions** |

Never: `supabase db push`; running a rollback as a test on Production.

## 7. Decision Support Lab allocation review

| Set | Cash | Gold | Govt securities | Foreign currency | Other | Sum |
|---|---:|---:|---:|---:|---|---:|
| Recommended: conservative | 45 | 15 | 35 | 5 | | **100** |
| Recommended: moderate | 25 | 25 | 35 | 15 | | **100** |
| Recommended: aggressive | 15 | 30 | 25 | 30 | | **100** |
| Asset Allocation Explorer default | 30 | 25 | 30 | 15 | | **100** |
| Investment Scenario Simulator baseline | 30 | 25 | 30 | 15 | | **100** |
| Portfolio Purchasing Power default | savings 25 | gold 15 | T-Bills 20, PIBs 15 | USD 10 | money-market 10, property 5 | **100** |

**Tests (unit):**
- every preset and every tool default sums to exactly 100;
- none names `psx` or `equities`;
- the correlation matrix and the fallback volatilities cover exactly the four buckets;
- the "Market Crash" scenario is gone.

**Mathematical validity.**
- `calculatePortfolioReturn` and `calculateDiversificationScore` divide by the total weight. So an allocation that sums to less than 100 (for example, a saved profile that lost its `psx` weight) still gives a correctly weighted return and score.
- Volatility uses the same normalisation, and the correlation matrix is symmetric over the four buckets.

**Removed keys cannot come back:**
- **Profile reads:** both readers apply `withoutRemovedAssets()`, the Supabase row mapper and the local cache.
- **Tool code:** no tool renders a `psx` or `equities` row (source scan).
- **Writes:** these spread the already-cleaned profile.

**Saved data.** Nothing rewrites stored member data on its own. When a member next changes a weight, the saved allocation is stored without `psx`/`equities`. That is the intended effect: the app can no longer price them. No member data was read for this audit.

**Labelling.**
- Correlations and volatilities were already labelled "illustrative", and the scenario deltas "illustrative assumptions, not forecasts".
- The Recommended Allocation panel did not say it was illustrative. It now reads: "An illustrative preset for comparison, not personal investment advice." A test guards it.
- No site-wide not-advice disclaimer was found in the Decision Lab. This is pre-existing; adding one is your call.

**Your judgement needed:** the weights are mathematically valid, but they were re-based by the engineering task, not chosen by you (for example, "aggressive" now leans on gold and foreign currency). They were **not changed** in this audit.

## 8. Tests (final state) and comparison with baseline

| Check | Result | Baseline / note |
|---|---|---|
| TypeScript | clean | Next's stale generated `.next/dev/types/validator.ts` still names the deleted page; it regenerates on the next `next dev`/build and is not source |
| ESLint | **5 errors / 20 warnings** | identical to baseline. **Correction:** one error is in `FloatingAssistant.tsx`, which the removal commit touched (a comment only). The same `react-hooks/set-state-in-effect` error is on the same line at the parent `3f62d37`, so it predates the branch. |
| Removal regression suite | 63/63 with the secret-guard suite (removal suite 58, including 2 new tests for defaults and the not-advice label) | mutation-checked on 28 Nov |
| Assistant routes | 41/41 (first test 265 ms, was 1.8 s cold) | see §9 |
| News relevance, market snapshot, access policy and surfaces, datasets, Decision Lab, SEO/sitemap | pass (in the full run) | |
| `verify-0059.mjs` (PGlite) | **32/32** | was 26/26 |
| **Full Vitest suite** | **3,589 / 3,590** in two consecutive runs (§8a) | baseline 3,588/3,589; same single known failure |
| Staging-connected production build | compiled; 293 pages | same as 28 Nov |
| HTTP checks on that build | **146/146** | same |
| Browser (Chrome, desktop 1440 and mobile 390) | **50/50** | same |
| Server-side fetch log | **not captured this run** (no outbound fetch was logged; whether the logging preload loaded could not be confirmed) | Evidence for "no ETF fetch" comes from the build artefacts and unit tests instead (§3) |

### 8a. Full suite

- **Audit run before the fix:** 3,588/3,590, with 2 failures:
  - the known Windows line-ending test `migrationGrants › guard mutant…`;
  - `assistantRoutes › refuses a request with no same-origin signal`, a timeout (6.5 s against the 5 s limit). This is the same test that failed once on 28 Nov.
- **After the fix,** two consecutive full runs each passed **3,589/3,590** (164 files). The only failure is the known line-ending test.
- **Against the baseline (3,588/3,589):** 1 more test exists (the new defaults test) and it passes. No new failure.

## 9. Defects found and fixed in this audit

| # | Defect | Fix | Verification |
|---|---|---|---|
| 1 | **0059 did not check its starting state.** It would `create or replace` any existing writer, silently discarding an unexpected (for example hand-edited) definition. The rollback had the same gap. | Both files now require the writer's body fingerprint to be exactly 0056a's or 0059's, and refuse anything else. The post-conditions also require the exact new body. Function body unchanged. | PGlite 32/32 (6 new checks). Staging's current body matches the expected fingerprint (read-only). Checklist hashes updated. |
| 2 | **Assistant route test timing out under full-suite load.** The first test paid the one-time compile of the route and the 1,365-entry knowledge base: 1.8 s alone, 6.5 s under load. | A `beforeAll` warm-up with a 60 s budget. Every test still re-imports fresh modules; no assertion changed. | First test 265 ms; full suite (§8a) |
| 3 | **Recommended Allocation not labelled as illustrative** | One sentence in the panel, plus a regression test | removal suite |

**Recommended before step 4:** re-run the staging member-session check (`scratchpad s1stg/member_session.mjs`, a synthetic member created and then deleted). Since the last run (32/32 at `3f62d37`), the removal changed the profile read path (`withoutRemovedAssets` in both readers). Unit tests cover the function, but a real signed-in session on staging has not exercised it. Creating and deleting a synthetic staging user is a staging write, which this read-only audit did not perform.

## 10. Remaining risks

1. **Production is still exposed** until the rollout:
   - the anonymous snapshot writer (0056a/0056b);
   - the unneeded function grants (0057);
   - broad table grants including TRUNCATE behind row level security (0058).
2. **Stale ingestion (pre-existing, not security):** the watchdogs report `fred-monthly-ingestion` and `netliquidreserves-ingestion` stale since 16 Nov, and `pbs-cpi-groups-ingestion` since 6 Nov. The alerts were already sent and are suppressed.
3. **Production still serves the stock-market page and ETF cell** until step 4.
4. **One shared worker secret, never rotated.**
5. **No logs exist for 29 Jun – 30 Aug** (the subscriber exposure question, owner memo).
6. **The deleted page may stay in Google's index** for a while (it now returns 404; a Search Console removal is optional).

## 11. Owner decisions required

1. **Approve step 1–2** (read-only pre-check, then 0056a), and each later step separately.
2. **GA4:** turn off "page changes based on browser history events" (`docs/ga4-owner-action-guide.md`). This is a prerequisite for step 4.
3. **Decision Lab:** accept or change the re-based weights (§7), and decide whether to add a site-wide not-advice disclaimer.
4. **Subscribers:** notification and token rotation (`docs/s1-subscriber-impact-decision-memo.md`).
5. **Later steps:** when to apply 0058, the notification-worker `authenticated` revoke, and secret rotation.
6. **Member-session re-run on staging** before step 4: authorise the synthetic-member test.
7. **Stale ingestion:** whether to investigate the three stale pipelines before or after the release.

## 12. Final recommendation

**READY FOR OWNER APPROVAL.** The technical prerequisites the checklist asks for are met:
- P0 PASS;
- the pre-check state matches;
- rollbacks ready;
- the removal verified;
- 0059 hardened.

The **single safest next step** is to approve and run **step 1, the read-only Production pre-check**. Then, with separate approval, apply 0056a. Do not deploy (step 4) until the GA4 decision is made, ideally after the staging member-session re-run.
