# Production rollout step 1: read-only pre-check

## Result: **PASS: READY FOR STEP 2 APPROVAL**

This means step 1 passed. **It does not authorise applying 0056a.** Step 2 needs its own explicit approval.

## 1. When

29 Nov 2026, **10:33:11 to 10:38:09 UTC**.

## 2. Production identity (confirmed before and on every query)

| Check | Result |
|---|---|
| Project reference | `jmephdhyglbsetdthgby`, hard-coded in the Production-only wrapper. The wrapper refuses any file naming the staging ref and any other target flag. |
| Project name (CLI banner on every query) | `pak economic intelligence dashboard (jmephdhyglbsetdthgby) · production` |
| Session | `supabase_read_only_user`, `transaction_read_only = on`, `default_transaction_read_only = on`; `INSERT` on `market_fallback_snapshots` = false |
| Database / PostgreSQL | `postgres`, **17.6** |
| Production markers (not staging) | no migration history table (staging has 56 rows); 12 snapshot rows (staging 11); secret-checked writer absent (present on staging) |

**How queries ran:**
- **Database queries:** `supabase db query --remote=jmephdhyglbsetdthgby --read-only`.
- **Logs:** `supabase logs --remote=jmephdhyglbsetdthgby`, which only reads.

No other mode was used.

## 3. Repository and Git state

| Item | Value |
|---|---|
| Branch / HEAD | `feat/seo-growth-engine` at `39b808e`; working tree clean at the start |
| `main` / remote branch | `83b5d50` (unchanged) / `a1fa370` (nothing pushed) |
| Stashes | `stash@{0}` 736eb74, `stash@{1}` 67b56fe, `stash@{2}` f681845 (intact) |
| Migrations | `supabase/` identical to HEAD |
| 0056a file | `supabase/proposed/0056a_market_snapshot_secret_writer.sql`, SHA-256 `804829b47f26da7c…` (as in the checklist) |
| Documents read | rollout checklist, remediation status, release-readiness audit, P0 verification (none changed by this step) |

## 4. S-1 helper `public.check_internal_secret(text, text)`

| Property | Production | Expected |
|---|---|---|
| Exists, signature | yes, `(p_key text, p_secret text) returns boolean` | yes |
| Definition fingerprint (md5 of `pg_get_functiondef`) | `f76a92820d3a0faddb788aa5edcb675d` | the approved 0055 v2; the same on staging and in the 28 Nov evidence |
| Owner / SECURITY DEFINER / config | `postgres` / true / `search_path=public` | same |
| ACL | `{postgres=X/postgres}`: `anon`, `authenticated` and `service_role` cannot execute | owner-only (0054 A) |

**What the approved definition does** (the hash proves Production runs exactly this code):
- It returns `false` when the key or the secret is NULL.
- Otherwise it returns `coalesce(stored = given, false)`.

**So:**
- a missing or NULL secret is rejected;
- an empty secret is rejected (the stored value is 64 characters);
- a wrong secret is rejected;
- only the stored value is accepted.

**Behaviour evidence without exposing the secret:**
1. **When 0055 v2 was applied (28 Nov 09:15 UTC),** its own post-conditions checked four things: NULL, wrong and unknown-key input return `false`, and the stored secret returns `true`. The secret stayed inside the transaction.
2. **Today,** natural workers called secret-checked functions and succeeded:
   - `log_cron_run` 204;
   - `store_macro_intelligence_snapshot` 200 at 10:35;
   - 113 secret-checked and public calls between 09:15 and 10:40, all 200/204.

   So the correct secret is still accepted.
3. **0 errors** since the fix (§9).

**Limitation.** The helper was **not called live** in this step. It is executable only by its owner. Calling it would need the owner role, and the read-only tool path cannot guarantee that. Weakening its privileges to test it would be wrong.

The secret was never read. Only `count = 1`, `non-empty = true` and `length = 64` were returned.

## 5. Protected workers (the 21 secret-checked functions)

- **Catalog comparison:** all **46** functions in `public` were compared with the catalog captured on 28 Nov at 13:25 UTC (`rollout-precheck/F_catalog.json`). That capture is the one the 0057 Production rollback was generated from.
  - Attributes compared: owner, SECURITY DEFINER, configuration, volatility, kind, ACL, `anon`/`authenticated`/`service_role`/PUBLIC EXECUTE, and the body hash (CR-normalised).
  - **0 differences, 0 added, 0 removed.**
- **The 21 callers:**
  - 21 found, all SECURITY DEFINER and owned by `postgres`;
  - every body hash identical to 28 Nov;
  - each still uses its original `if not public.check_internal_secret(…)` guard, which the NULL-safe helper makes safe (as designed in 0055 v2).
- **No worker function was invoked.**

## 6. 0056a starting state

| Precondition (from the 0056a file) | Production |
|---|---|
| `write_market_fallback_snapshot(text, text, jsonb, text)` | **does not exist**, as expected. 0056a creates it; there is nothing to overwrite. |
| Owner `postgres` can INSERT and UPDATE `market_fallback_snapshots` | true / true (`postgres` owns the table) |
| Owner can execute `check_internal_secret` | true |
| `ON CONFLICT (symbol_key)` target | a unique index on `symbol_key` exists |
| Read path `get_market_fallback_snapshot(text)` | executable by `anon` and `authenticated` (0056a requires this) |
| Existing snapshot functions | the old writer and the read function as below; 0056a records their EXECUTE state and aborts if it changes |

**What the 0056a file does (static review):**
- **Statements:** `begin`; `lock_timeout 5s`; one `set_config` capture; `create or replace function public.write_market_fallback_snapshot`; `revoke all` on it from PUBLIC, `anon`, `authenticated` and `service_role`; `grant execute` to `anon`; a check block; `commit`.
- **No other object** is created, altered or dropped.
- **The function itself:**
  - NULL-safe gate `check_internal_secret('notification_worker', …) is not true`;
  - 13-symbol allow-list: `gold, silver, dxy, wti, brent, natural-gas, us10y, fed-funds, pak-etf, usd-pkr, eur-pkr, gbp-pkr, sar-pkr`;
  - JSON object of at most **16,384 bytes**;
  - source label 1–200 characters;
  - `search_path=''`.
- **The helper is not touched.**
- **Note on `pak-etf`:** it is in 0056a's list by design. 0059 removes it later (step 8a), after the deployed code no longer writes it.

**Rollback:** `0056a_…_rollback.sql` drops only the new function. Revert the application code first if it has been deployed.

## 7. Legacy writer `upsert_market_fallback_snapshot(text, jsonb, text)`

| Property | Production | Expected before 0056a |
|---|---|---|
| Exists | yes | yes |
| ACL | `{postgres=X/postgres, anon=X, authenticated=X, service_role=X}` | the same (open; closed later by 0056b) |
| SECURITY DEFINER / body hash | true / `ddf98db8…` | unchanged (the catalog matches 28 Nov) |
| Callers, last 24 h (gateway logs) | **468 calls, all 204, all from user agent `node`** (the deployed Production app; last 10:21:56) | the current Production code writes this way. No other caller. |

## 8. Snapshot symbols and rows

| Symbol | Source | Last captured (UTC) | JSON | In 0056a's list |
|---|---|---|---|---|
| brent, dxy, gold, natural-gas, silver, wti | Yahoo Finance | 29 Nov 10:09:50 | object, 282–295 B | yes |
| fed-funds, us10y | FRED | 29 Nov 10:09:49 | object, 262–264 B | yes |
| eur-pkr, gbp-pkr, sar-pkr, usd-pkr | Yahoo Finance | 29 Nov 10:21:56 | object, 247–250 B | yes |

- **12 rows**, one per symbol.
- **0 `pak-etf` rows; 0 unexpected symbols.**
- Every payload is a small object, far under 16 KiB.
- The timestamps and sources match the app's own writes (§7). No sign of a foreign writer.

## 9. Scheduled workers (P0), latest natural runs

| Job | Latest run (UTC) | Status | Runs since the fix (28 Nov 09:15:03) |
|---|---|---|---|
| Macro-intelligence snapshot (Vercel 10:00) | **29 Nov 10:35:56** | success; `store_macro_intelligence_snapshot` 200, `log_cron_run` 204 | 2, all success |
| Calendar sync (`official-calendar-sync`, GitHub and Vercel 18:00) | 29 Nov 09:28:25 | success | 5, all success (including 28 Nov 18:24 Vercel) |
| Global markets freshness (GitHub) | 29 Nov 02:52:19 | success | 3, all success |
| Notification-worker safety net (Vercel 20:00) | 28 Nov 20:21:42 | success | 1, success |
| Related: `notification-worker` (GitHub) | 29 Nov 09:29:21 | success | 5, all success |

| Log check | Period | Result |
|---|---|---|
| Postgres `unauthorized` / `permission denied` | 28 Nov 09:15 to 29 Nov 10:45 | **0** |
| Function calls with a status other than 200/204 | same | **0** |
| Positive control (function calls returned) | 28 Nov 09:15 to 29 Nov 09:15; 29 Nov 09:15–10:40 | 2,047 (all 200/204); 113 (all 200/204) |

**Not failures of these workers:** three ingestion **watchdogs** (`netliquidreserves`, `fred`, `pbs-cpi-groups`) recorded `failure` at 09:11 on 29 Nov. They report that those ingestion pipelines have been **stale** since 16 Nov (`pbs-cpi-groups` since 6 Nov); the alert was already sent and is suppressed. This is a pre-existing data-freshness issue, not authentication, and it does not involve the snapshot writer. It is tracked in `docs/peic-release-readiness-audit.md`.

## 10. Migration state matrix (from actual database state)

| Migration | Evidence | State |
|---|---|---|
| 0055 v2 | helper fingerprint `f76a9282…`, owner-only | **confirmed applied** |
| 0056a | secret-checked writer absent | **confirmed not applied** |
| 0056b | old writer still executable by `anon` and `authenticated` | **confirmed not applied** |
| 0057 | `reset_event_to_scheduled` executable by `authenticated`; `service_role` executes `log_cron_run`; catalog identical to the pre-0057 capture | **confirmed not applied** |
| 0058 | `anon` holds TRUNCATE on `subscribers` (privilege check only) | **confirmed not applied** |
| 0059 | no writer to modify; 0 `pak-etf` rows | **confirmed not applied** |
| Migration history table | `supabase_migrations.schema_migrations` absent | none (not created) |

## 11. Drift and discrepancies

**None found.**
- Functions: 0 catalog differences against 28 Nov 13:25 UTC.
- Helper: unchanged.
- Callers: 21 identical.
- Snapshots: no unexpected symbols.
- Errors: 0 permission errors, 0 failed function calls.
- Jobs: all four natural jobs succeeded.

The 0057 Production rollback generated from the 28 Nov catalog therefore **remains valid**; no regeneration is needed.

**Observations (not drift):**
- Supabase's platform role `supabase_read_only_user` can read the length of the stored secret (by design it can read all tables). Only the length was read.
- The 21 callers keep the `if not` pattern. That is intended: the fix is in the helper.

## 12. Decision

**PASS: READY FOR STEP 2 APPROVAL.** Every criterion holds:
- identity confirmed;
- S-1 helper NULL-safe (exact approved definition; apply-time checks; natural correct-secret use today);
- the 21 guards intact;
- 0056a preconditions match;
- no drift;
- the four scheduled workers healthy;
- the effects and rollback of 0056a understood.

**Recorded limitation:** the helper was not invoked live (§4).

## 13. Prerequisites for step 2 (apply 0056a)

1. **Your explicit approval for step 2.**
2. **Re-verify at the time:**
   - the file hash `804829b4…`;
   - the CLI banner shows `jmephdhyglbsetdthgby`.

   If more than a few hours have passed, re-run this pre-check (`supabase/rollout/production_precheck.sql`, read-only) and confirm `new_writer_exists = false` and the same catalog.
3. **Apply 0056a alone** via the Production-only wrapper: `db query --remote=jmephdhyglbsetdthgby -f … --yes`, as `postgres`. It must commit; its post-conditions abort on any deviation.
4. **Then run step 3:** `supabase/rollout/production_postcheck_0056a.sql` (read-only).
5. **Do not deploy the branch (step 4)** until step 3 passes and your GA4 decision is made (checklist step 4). Ideally also run the staging member-session re-check first (release-readiness audit §9).

## 14. No changes

**No Production or staging write of any kind:**
- every database query ran in a read-only session as `supabase_read_only_user`;
- every log query only reads;
- no migration, DDL, DML, grant, setting, secret, deployment, job trigger, e-mail, user creation or member-profile access.

**What was read:**
- function catalog metadata;
- snapshot keys, sources, timestamps and sizes (market quotes);
- `cron_run_log` job names, times and status;
- aggregate gateway and Postgres log counts.

No personal data, subscriber data, tokens or secret values were read.

**Evidence** (outside the repository): `C:\Users\farza\peic-incident-s1-evidence\step1-precheck\`. This report is the only repository change; it is not committed.
