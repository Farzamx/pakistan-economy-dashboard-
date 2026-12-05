# PEIC security regression report (pre-deployment)

4–5 Dec 2026. Branch `feat/seo-growth-engine`: commit `1f16e40` plus this review's local fixes, compared with Production release `61cc5cd`.

Written for: the owner, and anyone approving the release from a security point of view.

**Scope and limits.** Source review, the repository's security tests and a local, staging-connected build. **No Production RPC was executed, no database was written, no member data was read, no secret or environment value was printed.** Nothing here was verified on Production except public, unauthenticated page requests to the current release (`61cc5cd`).

## 1. Verdict

**No security regression found.** The change set does not touch access control, authentication, the database, secrets, environment configuration, dependencies or deployment configuration. The security test suites pass unchanged.

## 2. What the change set does not touch **[verified locally]**

`git diff --name-only 61cc5cd` (committed work and this review's working tree) returns **no file** under any of these paths:

| Area | Paths checked |
|---|---|
| Database | `supabase/` (migrations, proposed SQL) |
| Access policy, routing | `src/proxy.ts`, `proxy.ts`, `src/lib/accessPolicy.ts`, `src/lib/routeInventory.ts` |
| Auth and server clients | `src/app/auth/`, `src/lib/supabase/` |
| APIs, cron routes | `src/app/api/` |
| Writers | `src/lib/marketFallbackSnapshot.ts`, `src/lib/ingestionWatchdog.ts`, `scripts/` |
| Configuration | `next.config.ts`, `vercel.json`, `.github/`, `package.json`, `package-lock.json` |

Other checks on the same diff:

| Check | Result |
|---|---|
| New environment-variable reads | one: `process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID` (public by design, already used before this release; analytics is off without it) |
| Secret-shaped strings added (JWT, Supabase keys, `sk-`, connection strings, private keys, AWS keys, GA IDs) | 0 |
| Tracked `.env*` files | none |

## 3. S-1 protections (NULL-secret bypass fix) **[verified locally, by test]**

| Protection | Evidence |
|---|---|
| `check_internal_secret` is NULL-safe; secret-gated SECURITY DEFINER writers refuse a missing or wrong secret | `internalSecretGuard.test.ts`, `migrationGrants.test.ts` (static analysis of every migration) pass |
| Function grants: no anonymous execute on writers; the expected allow-lists | `migrationGrants.test.ts` 105/105 |
| Default-deny proxy; only the 43 public paths are public | `accessPolicy.test.ts`, `accessSurfaces.test.ts`, `routeInventory.test.ts` |
| Auth flow and admin access (confirmed e-mail + admin id) | `authFlow.test.ts`, `adminAccess.test.ts` |
| Private APIs and files, cron secret | `datasetRoute.test.ts`, the two cron route tests, `comparisons/series/route.test.ts` |
| Assistant guard | `assistantGuard.test.ts`, `assistantRoutes.test.ts` |
| Test isolation from Production | `productionTestingIsolation.test.ts`, `isolationPolicy.test.ts`, `productionIsolation.test.ts`, `writeSafetyGuard.test.ts` |
| Market snapshot writer | `marketFallbackSnapshot.test.ts` |

These 21 files: **578 of 578 tests pass** (`npx vitest run <the 21 files> --testTimeout=30000`).

**The `migrationGrants` failure, explained and fixed.** One test failed on Windows only: a regular expression expected `end if;\n)` and the working copy has Windows line endings (`core.autocrlf=true`; the committed file has LF line endings and is identical once normalised). The analyser's output is identical for LF and CRLF input. The fix makes that one pattern accept both (`end if;\r?\n)`). **No migration was changed, no security assertion was weakened and no expected permission changed**: the assertion is exactly as strict as before. The test now passes 105/105.

## 4. Behaviour of the running build **[verified locally, staging-connected build; not Production]**

| Request (guest, no cookies) | Expected | Result |
|---|---|---|
| `/budget`, `/decision-support-lab`, `/admin/system-health` | 307 to `/login?redirect=…` | pass |
| `/api/datasets/sbp-policy-rate`, `/api/admin/health`, a research-dataset file, the calendar feed, `/api/cron/weekly-intelligence` without a secret, `POST /api/subscribers/subscribe` | 401 | pass |
| Unknown paths, removed stock pages | 404 | pass |
| All 62 internal links to members-only pages from public pages | 307 to `/login` | pass |
| Three links to dataset downloads on indicator pages | 401 for a guest | same as Production; labelled "sign-in required" and `nofollow` |

No structured data, page or sitemap exposes a members-only page.

## 5. Stock-market removal **[verified locally and on current Production]**

| Check | Result |
|---|---|
| `/pakistan-stock-market`, `/kse-100-index`, `/psx`, `/pak-etf`, `/pakistan-etf` | 404 (local build; and on Production `61cc5cd`, 4 Dec) |
| Sitemap, internal links | no stock-market path |
| Navigation, search, asset sanitisation | `stockMarketRemoval.test.ts` passes |
| Replacement instrument | none added |

## 6. Database compatibility **[static check; not queried]**

Production is recorded (2 Dec) as having `0055` and `0056a` applied and `0056b`, `0057`, `0058`, `0059` **not** applied. This phase did not query Production to re-confirm that.

A static scan of every `.rpc(...)` call in `src/` and `scripts/`:

| Result | |
|---|---|
| Distinct database functions called | 38 |
| Defined by a migration up to `0055` or by `0056a` | **38 of 38** |
| Calls to the legacy snapshot writer that `0056b` revokes | 0 |
| Indirect calls (three read-only scripts) | each goes through an allow-list of read functions defined in `0020`, `0050` and `0052` |

**Caveat:** the staging database has migrations Production lacks (`0056b`, `0057`, `0059`), so staging runs alone would not prove Production compatibility; the static scan is what covers it. The change set itself adds no database call.

## 7. Analytics and privacy (security view)

Only origin plus path leaves the browser; queries, fragments and tokens are cut before Google's script and again on the wire (tested with `?token=…&utm_source=…#frag`). Custom events accept fixed labels only. No e-mail, name, user id or typed value is sent. Detail: [peic-analytics-conversion-audit.md](peic-analytics-conversion-audit.md).

## 8. Ingestion wrapper

`ops/ingestion-wrapper/run-ingestion.cmd` prints no environment value. A failed fetch in the ingestion scripts does not include the request URL (checked with a fake key), and SBP errors report exit codes only. The wrapper is **not registered and was not run against real ingestion**; it was executed only against a fake repository with no network access to data sources.

## 9. Not done in this phase

- No Production database query (grants, function bodies, migration state).
- No signed-in member or admin session.
- No Vercel configuration or environment check (the Vercel connection was unavailable, and environment values are out of bounds anyway).
