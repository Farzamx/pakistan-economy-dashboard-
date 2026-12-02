# PEIC release preparation report

29 Nov 2026. **Local only: nothing pushed, merged or deployed.**

## 1. Release commit

**`56cdb35`**: `fix: finalize stock-market removal and release verification`, on `feat/seo-growth-engine`, parent `39b808e`.

| File | Change |
|---|---|
| `src/lib/i18n/translations/en.ts` | Asset Allocation Explorer description and subtitle: "cash, gold, government securities and foreign currency" (was "… equities …") |
| `src/lib/i18n/translations/ur.ts` | the same two strings in Urdu ("ایکویٹیز" removed) |
| `src/lib/i18n/translations/rm.ts` | the same two strings in Roman Urdu |
| `src/lib/stockMarketRemoval.test.ts` | new test: no translation offers "equities" (en, ur, rm) |
| `docs/production-step-1-read-only-precheck.md` | Production step 1 (read-only pre-check): PASS |
| `docs/production-step-2-0056a-execution-report.md` | Production step 2: 0056a applied 29 Nov 10:59:47 UTC and verified. One added note (§15) that the deployment must be this release commit, with the translation fix. |
| `docs/staging-member-profile-verification.md` | staging signed-in member test: PASS. One correction: the removal suite has 58 tests, not 59. |

**Review of the pending changes before committing:**
- **Translations:** all six strings are fixed; nothing else in the translation files changed (2 lines per file).
- **New test:** mutation-checked. Putting "equities" back into the English description makes it fail; restoring makes it pass.
- **The three reports match the recorded evidence.** Two factual corrections were made, both noted above. No finding was removed.
- **Secrets scan of the staged diff:** 0 matches for tokens, keys, personal e-mail addresses, user ids or passwords.

## 2. Tests

| Check | Result |
|---|---|
| Stock-market removal suite | **58/58**; the mutation check fails as expected, then passes again |
| Full Vitest, `--testTimeout=30000` (runner option only; no test changed) | **3,590 / 3,591**. The only failure is the known Windows line-ending test `migrationGrants › guard mutant…`. **Baseline matched.** |
| Full Vitest at the default 5 s per-test limit | **not clean on this machine today:** 3,589/3,591 in one run, then 3,580/3,591 in a run where OneDrive and an unrelated process were using most of the CPU. **Every extra failure was a timeout** (5.1–35 s) in tests that read many source files. **No assertion failed.** |
| The 9 timed-out files run one at a time at the default limit | 254/255; the remaining one is again a timeout (22 s; a client-code scan) under the same load |
| Decision Lab, profile and Supabase, access policy and surfaces, assistant, snapshot, news, datasets, secret guard (earlier today, including the new test) | 613/613 |
| TypeScript | clean (one stale generated `.next/dev/types` line naming the deleted page; it regenerates on the next build) |
| ESLint | **5 errors / 20 warnings**: baseline |

**Assessment.** The timeouts are environmental and pre-existing in kind:
- the same class affected the assistant test on 28–29 Nov;
- none of the timed-out tests touches the translation files;
- each passes when given time.

They should be retested on an idle machine before deployment. If they recur there, raise those tests' time limits deliberately as a separate change.

## 3. Git state

| Item | Value |
|---|---|
| Branch | `feat/seo-growth-engine` |
| Release commit | `56cdb35` |
| Documentation commit (marketing audit, this report, the GA4 guide timing note) | see the final response; kept **separate** from the release commit |
| `main` | `83b5d50` (unchanged) |
| Remote branch | `a1fa370` (unchanged; nothing pushed) |
| Stashes | `stash@{0}` 736eb74, `stash@{1}` 67b56fe, `stash@{2}` f681845 (intact) |

## 4. Production state (unchanged by this task)

- **Applied on Production:** 0055 v2 (28 Nov) and 0056a (29 Nov 10:59:47 UTC).
- **Not applied:** 0056b, 0057, 0058, 0059.
- No Production query, write or job trigger in this task (the marketing audit used only public GETs of the live website).

## 5. Remaining deployment decisions (owner)

1. **Approve step 4:** merge and deploy the branch **at or after `56cdb35`** (so the translation fix ships). A later documentation-only commit doesn't change the application.
2. **GA4:** switch "Page changes based on browser history events" **OFF on the deploy day**, not before (`docs/ga4-owner-action-guide.md`).
3. **After the deploy:** watch a natural `global-markets-freshness` run (checklist step 5), then decide 0056b (step 6), then 0059 (step 8a) and 0057 (step 9).
4. **Recommended before deploying:** re-run the full test suite on an idle machine (§2).
5. **Separately:** the three stale ingestion pipelines (fred-monthly, netliquidreserves, pbs-cpi-groups).

## 6. Confirmation

**Not done:**
- no push, merge or deployment;
- no GA4 change, no Production change, no migration, no job trigger.

The release commit holds only the verified translation fix, its regression test and the three verification reports.

---

## Update, 2 Dec 2026

The release commit `56cdb35` is unchanged. A later local commit on the branch holds the pre-deployment fixes (trust pages public, ticker fix, 404 for unknown paths, social preview image, metadata wording, no-JavaScript rendering, hourly revalidation). The **application code now differs from `56cdb35`**, so deploy at or after that later commit, not at `56cdb35`.

Read-only Production access in this task: two small `SELECT` queries on `cron_run_log` through the read-only wrapper with the target confirmed (job names, start times and status only), plus one on `canonical_observations` (indicator keys and latest period only), to diagnose the stale ingestion. No Production write, job trigger, migration, secret or configuration change. Still not applied on Production: 0056b, 0057, 0058, 0059.

See `docs/peic-deployment-readiness-checklist.md` for the gate list and the deployment-day order. **Before deploying, the owner needs to restart SBP ingestion** (last success 28 Nov).

---

## Update, 2 Dec 2026 (later): released

`61cc5cd` was pushed, fast-forwarded into `main` and deployed to Production (`dpl_3JLDnnaRqAErShp6dgjwqXJhMqC9`, ready 08:01:41Z). Full record, smoke tests and open items: [Production release report](peic-production-release-report.md). Still pending: a natural market-job run (to judge 0056b), the GA4 history-events setting, Search Console, and the weekly ingestion tasks. 0056b, 0057, 0058 and 0059 remain unapplied.
