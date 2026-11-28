# Stage 2: operational verification report (STOPPED EARLY)

27 Nov 2026 · branch `feat/seo-growth-engine`.

**Status: stopped at a stop condition during section 3.** I found a pre-existing database defect that exposes worker functions to anyone holding the public anon key (finding **S-1**). Its fix is a Production database change, and you have not approved one. Under the brief's stop conditions, sections 4–9 were **not started**.

Labels used throughout: **Verified**, **Fixed locally**, **Requires manual confirmation**, **Requires explicit approval**, **Not verified**.

## 1. Branch and commit details (Verified)

| Item | Value |
|---|---|
| Branch | `feat/seo-growth-engine`, HEAD `a1fa370` = `origin/feat/seo-growth-engine` |
| `main` | `83b5d50` = `origin/main` (unchanged) |
| Working tree at start | clean |
| Working tree now | only the new, untracked `supabase/proposed/` folder and this report. **Nothing committed, nothing pushed.** |

## 2. Git and stash preservation (Verified)

- `stash@{0}` 736eb74, `stash@{1}` 67b56fe and `stash@{2}` f681845 are all present and untouched.
- No branch was switched, reset, cleaned or modified.
- No database, GA property, Vercel setting or GitHub setting was touched.

## S-1 (CRITICAL, pre-existing): a NULL secret bypasses every secret-checked database function

| | |
|---|---|
| **What** | `check_internal_secret(p_key, p_secret)` (migration 0011) returns `v_value is not null and v_value = p_secret`. For `p_secret = NULL` that evaluates to **NULL**, not false. Every caller (26 functions in 19 migrations) guards with `if not public.check_internal_secret(…) then raise`. `not NULL` is NULL, and an `IF` on NULL does not fire, so **no exception is raised and the function runs.** |
| **Who can exploit it** | Anyone with the public anon key, which ships in every browser bundle. They call the worker functions granted to `anon` with `{"p_internal_secret": null}` through Supabase's REST API. |
| **Impact (from code reading)** | `get_pending_notification_jobs` and `get_pending_email_log_batch` return **subscriber e-mail addresses and unsubscribe tokens**. Other callers write data: cron logs, weekly-intelligence snapshots, calendar actuals, canonical observations, data-integrity alerts, CPI tables and notification job state. |
| **Evidence: Verified** | Reproduced on **the repository's own SQL** (0011 helper plus 0020 `log_cron_run`) in a throwaway in-memory PostgreSQL 18 (PGlite), acting as `anon`. A wrong secret was refused; a NULL secret **wrote a forged row**. See `supabase/proposed/verify-0055.mjs`, section "finding S-1". |
| **Production status: Not verified** | Production has no migration history, and its function bodies were not inspected; that would need read-only database access. Project notes say Production's schema matches staging, so the defect is **probably live**. |
| **Proposed fix: Requires explicit approval** | `supabase/proposed/0055_check_internal_secret_null_safe.sql`: one function body that returns `false` for any NULL. Signature, owner, grants and SECURITY DEFINER are unchanged, and the 26 callers are fixed without being touched. In the local database, after the fix: a NULL secret was refused, the correct secret still worked, the helper stayed owner-only, and re-running was safe. |
| **Recommended order** | 1. Read-only check of the Production helper body. 2. Apply 0055 (staging first, then Production). 3. Rotate `NOTIFICATION_WORKER_SECRET` only if logs suggest misuse. 4. Review e-mail and notification logs for unexpected worker calls. |

Read-only query to confirm whether Production is affected (run in the SQL editor; it changes nothing):

```sql
select public.check_internal_secret('notification_worker', null) is null as null_secret_bypass;   -- true means affected
```

## 3. GitHub Actions: hourly market snapshot workflow

Evidence comes from the workflow file and GitHub's public REST API (read-only, anonymous). Nothing was triggered.

| # | Question | Answer | Status |
|---|---|---|---|
| 1 | Enabled? | `state: active` (workflow 313825438) | Verified |
| 2 | Schedule? | `cron: '0 * * * *'` (hourly) plus manual dispatch. **In practice GitHub delays it heavily:** the last 100 runs (29 Oct – 27 Nov) average **3.5 runs a day**, with gaps of median 6.9 h, minimum 3.6 h and maximum 11.9 h. | Verified |
| 3 | Targets Production? | It calls `${vars.APP_URL}/api/cron/global-markets-freshness`. The value of `APP_URL` is only visible in the run logs, which need GitHub sign-in (HTTP 403 anonymously). All 100 runs returned HTTP 200, which needs a matching `CRON_SECRET`, so it reaches *a* deployment with the right secret. Whether that is Production is unconfirmed. | Requires manual confirmation |
| 4 | Symbols refreshed? | gold, silver, dxy, wti, brent, natural-gas, us10y, fed-funds, and the 4 FX pairs (`globalMarketsFreshnessAudit.ts`) | Verified (code) |
| 5 | Pakistan ETF? | Not on Production's code (`83b5d50`). Added by `a1fa370`, so it applies only after release. | Verified (code) |
| 6 | Recent successful runs? | 100 of 100 recent runs succeeded; the latest at 2026-11-27 13:41 UTC took about 3 s. | Verified |
| 7 | On failure? | The step exits 1 on a curl failure or non-200, so the run fails. "Needs review" or "pipeline failure" counts only print a warning; the run still succeeds. The route also records each run with `logCronRun` (`cron_run_log`, visible on `/admin/system-health`). | Verified (code) |
| 8 | Observable? | Failed runs are visible in the Actions tab. GitHub's e-mail notifications for scheduled-workflow failures depend on your notification settings. | Requires manual confirmation |
| 9 | Requires the cron secret? | Yes: `Authorization: Bearer ${secrets.CRON_SECRET}`. The route returns 401 otherwise, including when the secret is unset (tested in `marketFallbackSnapshot.test.ts`). | Verified |
| 10 | Only the authorised write path? | Yes. After `a1fa370`, only this route enables snapshot writes (enforced by a test). `/api/admin/global-markets-freshness` runs the same audit **without** writes. | Verified (code) |

### Consequences and corrections

- **My earlier documentation was wrong to say "hourly".** With `a1fa370`, fallback snapshots refresh about 3–4 times a day (worst observed gap about 12 h), not on every render. They are used only when every live source fails, and are then labelled "cache-stale" with their date. That is acceptable, but it is a real change. `docs/market-snapshot-writes.md` must be corrected (not yet done; section 3 stopped here).
- **Two defects in my own `a1fa370` write path** (Fixed locally: **No**, still to do):
  1. `savePersistedSnapshot` is called fire-and-forget (`void`). Now that the cron is the only writer, an upsert still in flight when the function returns may be lost on Vercel.
  2. The audit first writes the cached "served" value, then the live one, without awaiting either, so the older value can land last.

  The proposed fix keeps everything inside `marketFallbackSnapshot.ts`: chain writes per symbol in call order, and have `withSnapshotWrites()` await them before returning.
- GitHub also disables scheduled workflows in public repositories after 60 days without repository activity. Requires manual confirmation that this is understood.

## 4. Database function permission analysis

### Today's state (from 0018; Verified in the local database)
`upsert_market_fallback_snapshot(text, jsonb, text)` is SECURITY DEFINER and executable by `anon` and `authenticated`, and it accepts any key and any JSON. Locally, `anon` wrote an arbitrary key. The read function `get_market_fallback_snapshot(text)` is executable by `anon` and `authenticated`.

### The first proposal (in `docs/market-snapshot-writes.md`) was incomplete or unsafe

| Problem | Why it matters | Corrected in |
|---|---|---|
| Used `if not check_internal_secret(…)` | Inherits S-1: a NULL secret would pass | 0055a uses `is not true` |
| Granted to `anon, authenticated` | The only caller is the server with the anon key and no session, so `authenticated` is not needed | 0055a: `anon` only |
| `revoke all … from public` only | Supabase's default privileges also grant EXECUTE to `anon`, `authenticated` and `service_role` on new functions; revoking `public` leaves those in place (shown locally) | 0055a revokes each role by name |
| One file both created the new function and revoked the old one | Production code still uses the old function, so applying it before the code would stop all snapshot writes | Split into 0055a (additive) and 0055b (revoke, after the code ships) |
| No checks on owner, search path or inputs | | 0055a: owner must be able to write the table and run the helper; `search_path = ''`; 13-symbol allow-list; JSON object ≤ 16 KiB; source 1–200 characters |
| No rollback files, no proof | | `0055a_rollback.sql`, `0055b_rollback.sql`, `verify-0055.mjs` |

### Corrected proposal (Requires explicit approval; NOT applied)

All files are in `supabase/proposed/`, outside `supabase/migrations/`, so no tool applies them.

| File | Purpose |
|---|---|
| `0055_check_internal_secret_null_safe.sql` | S-1 fix (apply first; independent of the rest) |
| `0055a_market_snapshot_write_function.sql` | New `write_market_fallback_snapshot(secret, key, json, source)`: secret-checked, `anon` only, bounded inputs. Additive: existing grants are recorded and proved unchanged. |
| `0055b_revoke_open_market_snapshot_writer.sql` | Revokes the old writer from `public`, `anon` and `authenticated`. Refuses to run before 0055a. Read path checked. |
| `0055a_rollback.sql`, `0055b_rollback.sql` | Exact reversal |
| `verify-0055.mjs` | Executes all of the above |

**Rollout order:**
1. 0055 and 0055a in staging, then Production.
2. Deploy code that calls the new function with `NOTIFICATION_WORKER_SECRET`, which the same route already has for `logCronRun`. No new environment variable is needed. This code is **not written yet**.
3. Confirm one cron run updates `captured_at`.
4. Apply 0055b.
5. Do a read-only review of existing rows for junk keys: `select symbol_key, captured_at, source from public.market_fallback_snapshots order by 1`.

### Test plan

| Test | Where | Status |
|---|---|---|
| `anon` refused for a wrong or NULL secret, and nothing written | local PostgreSQL (PGlite) | **Executed: pass** |
| `authenticated` and `service_role` denied even with the secret | local | **Executed: pass** |
| `anon` with the secret writes; idempotent single row; `captured_at` advances | local | **Executed: pass** |
| Unknown symbol, non-object JSON, over 16 KiB, empty source all refused | local | **Executed: pass** |
| Read path (`anon` and `authenticated`) unchanged after 0055a, 0055b and both rollbacks | local | **Executed: pass** |
| Old writer still works after 0055a and is denied after 0055b; rollback restores it | local | **Executed: pass** |
| Re-running every file is safe; 0055b aborts without 0055a | local | **Executed: pass** |
| S-1 reproduced, then fixed by 0055 with the correct secret still accepted | local | **Executed: pass** |
| Same checks through PostgREST with real anon and authenticated JWTs | **staging Supabase** | Not executed (requires approval and access) |
| Cron route writes through the new function on a Preview pointed at staging | **staging** | Not executed (code not yet written) |
| Production read-only pre-checks (S-1 query above; function owners; grants) | **Production, read-only** | Requires manual confirmation |

Local results: **39 of 39 pass.** To run it: `npm install --no-save --ignore-scripts @electric-sql/pglite@0.5.15`, then `node supabase/proposed/verify-0055.mjs`.

Limits of the local test:
- PGlite runs real PostgreSQL 18 but not Supabase's PostgREST, JWT or RLS stack.
- The function owner was a superuser.
- The default-privilege setup imitates Supabase; it is not Supabase itself.

## 5–9. Not started (stop condition)

| Section | Status |
|---|---|
| 4. GA4 privacy re-verification and administrator checklist | Not started. The earlier evidence is in `docs/analytics-privacy.md`. |
| 5. `migrationGrants` line endings and the load-related timeout | Not started |
| 6. KSE-100 page accuracy and noindex decisions | Not started. Known so far: the page deliberately shows a US-listed ETF proxy (NYSE: PAK) because KSE-100 data needs a PSX licence (`docs/thin-pages-priority.md`). |
| 7. Interest Rates performance plan | Not started. Recommendations are in `docs/interest-rate-page-performance.md`. |
| 8. Preview and Production verification checklist | Not started. **No Preview or Production verification has been done**; all earlier evidence is from the local isolated build. |
| 9. Final test run | Not run in this session. No application code changed since `a1fa370`. |

## 12. Release blockers

1. **S-1.** Confirm it read-only on Production, then approve and apply the helper fix. It is pre-existing and independent of Stage 2, but it is a live personal-data exposure if confirmed.
2. The snapshot write-durability defects in `a1fa370`: unawaited writes and served/live ordering. They must be fixed before release, because the cron is now the only writer.
3. `docs/market-snapshot-writes.md` wrongly says "hourly"; it is about 3.5 runs a day.
4. Sections 4–9 of this brief are still to do.

## 13. Recommended next actions

1. **You, now (read-only):** run the S-1 query in the Supabase SQL editor.
   - If it returns `true`: approve `0055_check_internal_secret_null_safe.sql` for staging, then Production, and review the worker and e-mail logs.
2. **You:** confirm `vars.APP_URL` in GitHub → Settings → Variables is the Production URL, and check your Actions failure-notification settings.
3. **Me, after your go-ahead:** fix the two write-path defects with tests, correct `docs/market-snapshot-writes.md`, write the code for the 0055a function behind your approval, then resume sections 4–9.
