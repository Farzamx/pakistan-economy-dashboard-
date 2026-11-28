# PEIC: final pre-production readiness report

28 Nov 2026, about 14:10 UTC. Branch `feat/seo-growth-engine` (HEAD `1590380` plus the uncommitted work listed in §9). `main` is `83b5d50`, unchanged. Nothing pushed.

## Verdict: **CONDITIONALLY READY** for the controlled Production rollout

Everything that can be done safely without touching Production is done and verified, on staging, in disposable databases and locally. Production rollout can start once the three conditions in §8 are met.

**Production security is NOT fixed yet** for the remaining issues. Production still has:
- the anonymous market-snapshot writer;
- the unneeded function grants;
- the broad table grants.

They close only when the rollout in `docs/production-rollout-execution-checklist.md` is executed and verified.

## 1. Fully fixed (in Production)

- **S-1 NULL-secret bypass.** Production since 09:15:03 UTC (0055 v2). The calendar sync and macro job have since authenticated successfully, with 0 `unauthorized`.

## 2. Locally verified (code on this branch)

| Item | Evidence |
|---|---|
| Snapshot writer uses the secret-checked RPC; writes awaited; per-symbol order; stale values skipped | 25/25 unit tests, 2 mutations caught |
| GA4 URL privacy | 14/14 browser checks with the real container (earlier); unchanged |
| Worker e-mail guard; script Production guard | 16/16 |
| **Gold per-gram / per-tola price bug** (₨27 shown instead of about ₨32,900) | **fixed today**; 4/4 tests |
| KSE-100 page | **superseded later the same day: the page and every stock-market feature were removed** (`docs/stock-market-feature-removal-report.md`) |
| 0056a/0056b, 0055 v2, 0058 (PGlite) | 39/39, 34/34, **15/15** (exact rollback) |

## 3. Staging-verified

| Item | Evidence |
|---|---|
| 0056a and 0056b applied; the new writer secret-checked, `anon`-only; the old writer closed | `docs/m2-…` |
| App code through staging's REST API | 7/7 before and after 0056b |
| **Market and FX pages in a browser** against staging, live and failing sources, desktop and mobile | **56/56 page loads**; 0 console errors; 0 credential leaks; 402 client files clean (`docs/staging-browser-market-fx-verification.md`) |
| Builds write nothing; the job writes through the new RPC, awaited | staging logs: build windows read-only; 22 writes → 204, 0 calls to the old writer; response after the last write |
| 0057 applied; rollback exact; re-apply identical | `docs/p3-…` |
| **Real signed-in member session** | **32/32** (`docs/staging-member-session-verification.md`) |
| 0058 dry run (rolled back) with guest and member flows | post-condition passed; flows intact; TRUNCATE removed; staging unchanged afterwards |
| 0054, 0055, **0057** recorded in staging history | 56 rows (`docs/migration-0057-history-repair-report.md`) |
| CLI re-linked to staging | a bare `--remote` now reaches staging (`docs/supabase-cli-environment-safety.md`) |

## 4. Staging changes not in migration history

**0056a and 0056b.** Their letter-suffixed names aren't valid CLI versions. They become numbered migrations when adopted for Production.

## 5. Remaining unverified behaviour

- **The Vercel Preview itself:** login-protected; its builds use staging (inferred from logs).
- **P0 scheduled-job verification:** GitHub `global-markets-freshness`, and the Vercel 18:00 calendar sync and 20:00 notification worker, have not run since the fix (normal schedule delay).
- **Fallback state labelling:** persisted fallback values are not visibly labelled as cached on the template pages (pre-existing UI).
- **PAK ETF live quote:** no longer relevant; the ETF proxy was removed (`docs/stock-market-feature-removal-report.md`).

## 6. Production vulnerabilities still open

1. **The anonymous market-snapshot writer** `upsert_market_fallback_snapshot`: executable by `anon`, `authenticated` and `service_role` (re-confirmed read-only at 13:25 UTC).
2. **Unneeded EXECUTE grants on 40 functions:** `authenticated` and `service_role` everywhere; `reset_event_to_scheduled`, the trigger function and `generate_token()` callable by clients.
3. **Broad table grants** including TRUNCATE for `anon` and `authenticated` (behind row level security).

## 7. Owner decisions

1. **GA4:** turn off "Page changes based on browser history events" (`docs/ga4-owner-action-guide.md`).
2. **Subscribers:** notification and token rotation (`docs/s1-subscriber-impact-decision-memo.md`).
3. **Notification workers:** removing `authenticated` from the five (`docs/notification-worker-permission-review.md`; needs the analyzer rule changed first).
4. **Later steps:** when to apply 0058; secret rotation.
5. **Approval of each Production step.**

## 8. Production rollout prerequisites (the conditions)

1. **P0 = PASS:** the four natural jobs observed successful after the fix (three outstanding).
2. **Commit** this work on the branch, then the approved **merge and deploy** must come **after** 0056a is on Production.
3. **Explicit approval** for each step of `docs/production-rollout-execution-checklist.md`. The Production pre-check (13:25 UTC) matches expectations, and every rollback file is ready; 0056b's rollback re-opens the old vulnerability.

## 9. Repository state

- **Branch:** HEAD `1590380` plus this round's work: the KSE-100 wording, the gold/silver parse fix, `supabase/rollout/`, `supabase/proposed/verify-0058.mjs`, the corrected 0058 capture script and 11 documents. Committed locally only if all tests pass; not pushed.
- **Final checks on this work:** TypeScript clean. ESLint shows the baseline 5 errors and 20 warnings. Vitest passes 3523/3524; the one failure is the known Windows line-ending `migrationGrants` test. The isolated production build succeeds with 0 snapshot writes. The HTTP route matrix passes 573/573. The gold fix and the KSE-100 wording both appear in the built HTML.
- **0055:** the SQL in `supabase/migrations/0055_*` is identical to the v2 applied to Production (same hash from `begin;` onwards).
- **Untouched:** 3 stashes, `main`.
- **No Production change of any kind:** no migration, grant, setting, secret, deployment, job trigger, e-mail or subscriber-data access.

## 10. Recommended next action

Approve **Production step 1 (read-only pre-check) and step 2 (0056a)** once P0 reaches PASS tonight. Then deploy the branch, watch one natural market run, and continue down the checklist.
