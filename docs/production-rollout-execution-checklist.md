# Production rollout: execution checklist

Prepared 28 Nov 2026. **Nothing below has been executed on Production.** Each step marked APPROVAL needs explicit owner approval at the time.

## Rules for every database step

- Target Production **explicitly** on every command: `--remote=jmephdhyglbsetdthgby`. The CLI is linked to **staging**; never rely on the link for Production.
- Use a wrapper that hard-codes that ref and refuses any SQL file mentioning staging (as used on 28 Nov). Confirm that each command's output names `pak economic intelligence dashboard (jmephdhyglbsetdthgby)`.
- Read-only checks use `--read-only`, which runs as `supabase_read_only_user` and cannot write.
- Mutations: `db query --remote=jmephdhyglbsetdthgby -f <file> --yes` (`postgres`), one file at a time.
- **Never** `supabase db push`. **Never** run a rollback as a test.

## Files

| Step | File | SHA-256 (verify before use) |
|---|---|---|
| 0056a | `supabase/proposed/0056a_market_snapshot_secret_writer.sql` | `804829b4…` |
| 0056a rollback | `supabase/proposed/0056a_market_snapshot_secret_writer_rollback.sql` | — |
| 0056b | `supabase/proposed/0056b_revoke_legacy_market_snapshot_writer.sql` | `dee84e0e…` |
| 0056b rollback (**re-opens the vulnerability**) | `supabase/proposed/0056b_revoke_legacy_market_snapshot_writer_rollback.sql` | — |
| 0059 (remove `pak-etf` from the writer's allow-list; stock-market removal) | `supabase/proposed/0059_remove_pak_etf_snapshot_symbol.sql` | `dec59375…` (29 Nov: adds the body-fingerprint precondition; the function body is unchanged) |
| 0059 rollback | `supabase/proposed/0059_remove_pak_etf_snapshot_symbol_rollback.sql` | `aa405a6d…` |
| 0057 | `supabase/migrations/0057_function_permission_hardening.sql` | `4fea4e0a…` |
| 0057 rollback (Production) | `supabase/rollbacks/0057_function_permission_hardening_rollback_production.sql` | regenerate if step 1 shows any grant change |
| checks | `supabase/rollout/production_precheck.sql`, `production_postcheck_0056a.sql`, `production_postcheck_0056b.sql`, `production_postcheck_0057.sql`, `production_postcheck_0059.sql` | read-only; validated against staging on 28 Nov |

## Sequence

### 1. Read-only pre-check
Run `production_precheck.sql` (read-only). Expect:
- helper md5 `f76a92820d3a0faddb788aa5edcb675d`, owner-only;
- `new_writer_exists = false`;
- old writer executable by `anon`, `authenticated` and `service_role`;
- secret present (length 64);
- `schema_migrations_table = false`;
- 21 callers.

Compare the full function catalog with `C:\Users\farza\peic-incident-s1-evidence\rollout-precheck\F_catalog.json` (taken 13:25 UTC on 28 Nov). If **any** grant differs, regenerate the 0057 Production rollback before step 9.

**Recorded state at 13:25 UTC, 28 Nov (read-only):**
- exactly as above;
- 46 functions;
- grants identical to the catalog the 0057 rollback was generated from;
- all 21 callers logically identical to staging's.

### 2. APPROVAL, then apply 0056a
Verify the file hash, then apply it alone. It must commit; its post-conditions abort on any failure. **No automatic rollback.**

### 3. Read-only post-check
Run `production_postcheck_0056a.sql`. Expect:
- the new writer is executable by `anon` only, SECURITY DEFINER, `search_path=""`;
- the old writer is **unchanged**;
- the read function is unchanged.

### 4. APPROVAL, then merge and deploy `feat/seo-growth-engine`
**Only after step 3.** The branch writes through the new function; released without 0056a, snapshot writes fail (logged, non-fatal, but fallbacks stop refreshing).

Prerequisites for this step:
- **P0 = PASS** (see `docs/p0-post-s1-worker-verification.md`). **Met on 29 Nov 2026 at about 09:55 UTC:** all four jobs succeeded; 0 `unauthorized` or `permission denied`; 0 failed function calls.
- **The owner has decided on the GA4 setting.**

### 5. Observe the next natural `global-markets-freshness` run
Do not trigger it. Then, read-only:
- **gateway logs:** `write_market_fallback_snapshot` returns 204 and the old writer is not called;
- **`production_postcheck_0056b.sql`:** `newest_snapshot` advances;
- **Postgres logs:** 0 `unauthorized`.

Production cadence is about every 7 h (up to about 12 h).

### 6. APPROVAL, then apply 0056b

### 7. Read-only post-check
Run `production_postcheck_0056b.sql`. Expect the old writer `anon=false`, `authenticated=false`, `public=false`. `service_role` remains, unchanged by 0056b. The new writer and the read function still work.

### 8. Watch
Watch the next natural freshness run again (as step 5).

### 8a. APPROVAL, then apply 0059 (stock-market removal)
**Starting state required:** the writer's body must be exactly 0056a's (fingerprint `3da05402…`) or already 0059's (`ef08e219…`). Any other definition is refused and nothing changes (PGlite 32/32, including tamper cases).

**Only after step 4** (the deployed code no longer writes `pak-etf`) and after 0056a. Verify the file hash, then apply it alone.

What it does:
- removes `pak-etf` from `write_market_fallback_snapshot`'s allow-list;
- deletes any `pak-etf` snapshot row (0 existed on 28 Nov).

What it leaves alone, each checked by its post-conditions: owner, grants, `search_path`, the NULL-safe check, and the S-1 helper. Applied to staging at 16:07:49 UTC on 28 Nov; PGlite 26/26.

Then run `production_postcheck_0059.sql` (read-only). Expect:
- `writer_has_pak_etf=false` and `missing_symbols=""`;
- `anon=true`, `authenticated=false`, `service_role=false`, `public=false`;
- helper md5 `f76a9282…`;
- `pak_etf_rows=0`.

It does not need a quiet window, because no job writes `pak-etf` any more.

### 9. APPROVAL, then apply 0057
Apply it in a quiet window: avoid 09:00–10:45, 18:00–20:45 UTC and calendar release windows.

### 10. Read-only post-check and natural runs
- Run `production_postcheck_0057.sql`. It must match 0057's post-condition: 35 functions lose `authenticated`, 3 become owner-only, `service_role` is removed from all 40.
- Then observe the next natural runs: GitHub calendar sync, Vercel 18:00 calendar sync, 20:00 notification worker and 10:00 macro snapshot. All must be 200/204 with 0 `unauthorized`/`permission denied`.

### 11. Later, separate approvals
- 0058 (`docs/table-privilege-hardening-final-review.md`);
- the notification-worker `authenticated` revoke (`docs/notification-worker-permission-review.md`);
- secret rotation (`docs/secret-rotation-plan.md`).

## Rollback readiness

| Change | Rollback | Restores | Re-opens a vulnerability? |
|---|---|---|---|
| 0056a | drop the new function (revert the code first) | pre-0056a state | no |
| 0056b | re-grant the old writer to `anon` and `authenticated` | exactly the pre-0056b grants (`service_role` never removed) | **YES**: the anonymous snapshot writer |
| 0059 | `0059_…_rollback.sql` (restore the 13-symbol allow-list) | the 0056a function body; grants unchanged either way | no (re-allows an unused cached-quote key; deleted `pak-etf` rows are not restored) |
| 0057 | `…_rollback_production.sql` (121 role grants from the Production catalog) | exact previous grants (verified on staging with the staging variant: 0 effective differences) | re-grants unneeded access; no secret bypass |
| 0058 | captured at apply time | exact (PGlite-verified) | re-grants TRUNCATE etc. |
