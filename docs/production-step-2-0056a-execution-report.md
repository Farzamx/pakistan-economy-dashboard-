# Production rollout step 2: migration 0056a, execution report

## Result: **SUCCESS: 0056a APPLIED AND VERIFIED**

Only 0056a was applied. No other migration, deployment or job.

## 1. When (UTC)

| Event | Time |
|---|---|
| Repository and hash checks | 29 Nov 2026, 10:48 |
| Pre-migration captures (two, 58 s apart, identical) | 10:55:03 and 10:56:01 |
| **0056a executed** | **10:59:40.714 to 10:59:47.079** (exit 0). The Postgres statement log records it at 10:59:46.302. |
| Post-migration capture | 10:59:52.938 |
| Post-checks and logs | 11:00 to 11:12 |

## 2. Production identity

- **Every command's banner:** `pak economic intelligence dashboard (jmephdhyglbsetdthgby) · production`.
- **The wrapper:** it hard-codes `jmephdhyglbsetdthgby` and refuses any file naming the staging ref or any other target flag. The 0056a file contains no project ref.
- **Read-only checks:** `supabase_read_only_user`, `transaction_read_only = on`, PostgreSQL **17.6**.
- **Production markers:** no migration history table; 12 snapshot rows; the secret-checked writer absent before the change. These match Step 1 and differ from staging.
- **The migration:** `supabase db query --remote=jmephdhyglbsetdthgby -f <0056a file> --yes`, as `postgres`. The CLI confirmed "Run a SQL statement on project pak economic intelligence dashboard (jmephdhyglbsetdthgby) · production".

## 3. Repository

| Item | Value |
|---|---|
| Branch / HEAD | `feat/seo-growth-engine` / `39b808e` |
| `main` / remote branch | `83b5d50` / `a1fa370` (unchanged) |
| Working tree | only the uncommitted Step 1 report (`docs/production-step-1-read-only-precheck.md`), plus this report |
| Stashes | `stash@{0}` 736eb74, `stash@{1}` 67b56fe, `stash@{2}` f681845 (intact) |

## 4. Migration integrity

| | SHA-256 |
|---|---|
| Approved (`supabase/proposed/0056a_market_snapshot_secret_writer.sql`) | `804829b47f26da7cf0f2fbfa3c6e813e0957c0432142d6835c8becc0362f35e9` |
| Actual, recomputed in the same command immediately before execution | `804829b47f26da7cf0f2fbfa3c6e813e0957c0432142d6835c8becc0362f35e9` |

**Match: exact.**

**Where the full approved hash comes from.** The documents record its first 16 hex digits, `804829b47f26da7c`. The full value is the file as committed in `1590380`: the commit that recorded it after its staging application on 28 Nov, unchanged in every commit since (`3f62d37`, `e3ad8e1`, `39b808e`). It is byte-identical to the working-tree file, with LF line endings and no CR characters.

The function body it creates has the same fingerprint (`3da05402…`) that staging had after its 0056a application. A copy of the executed file is in the evidence folder.

**Contents reviewed before execution:**
- `begin`; `lock_timeout 5s`;
- a `set_config` record of the existing snapshot functions' EXECUTE state;
- `create or replace function public.write_market_fallback_snapshot(…)`;
- `revoke all` on it from PUBLIC, `anon`, `authenticated` and `service_role`;
- `grant execute` to `anon`;
- a post-condition block;
- `commit`.

Nothing else. In particular:
- no change to `check_internal_secret`, the legacy writer, the read function, any table, any row or any other permission.

**Rollback:** `0056a_…_rollback.sql` drops only the new function. Revert the application code first if it has been deployed. It restores exactly the pre-0056a state, because 0056a created nothing else.

## 5. Pre-migration state (10:55–10:56, read-only; identical to Step 1)

| Object | State |
|---|---|
| `check_internal_secret(text,text)` | definition md5 `f76a92820d3a0faddb788aa5edcb675d`; owner `postgres`; SECURITY DEFINER; `search_path=public`; ACL `{postgres=X/postgres}` |
| `upsert_market_fallback_snapshot(text,jsonb,text)` | definition md5 (CR-normalised) `ddf98db8…`; owner `postgres`; SECURITY DEFINER; `search_path=public`; ACL `{postgres=X, anon=X, authenticated=X, service_role=X}` |
| `get_market_fallback_snapshot(text)` | md5 `97ff9bc7…`; `anon` and `authenticated` can execute |
| `write_market_fallback_snapshot(…)` | **absent** |
| `market_fallback_snapshots` | owner `postgres`; RLS on; unique index on `symbol_key`; `postgres` INSERT/UPDATE true; 12 rows (brent, dxy, eur-pkr, fed-funds, gbp-pkr, gold, natural-gas, sar-pkr, silver, us10y, usd-pkr, wti) |
| Function catalog | 46 functions; 0 differences from the Step 1 catalog |
| Default privileges for new functions in `public` (role `postgres`) | EXECUTE for `postgres`, `anon`, `authenticated` and `service_role`. This is why 0056a revokes by name. |

The full definitions of the helper, the legacy writer and the read function are saved (`pre_defs.json`).

## 6. Execution result

- **Exit 0.** The CLI returned the migration's `set_config` row (the recorded pre-state of the existing functions: `anon`/`authenticated` true for both). That happens only after every statement before it succeeds.
- **The post-condition block ran before `commit`.** Any failure would have raised and rolled everything back.
- **The new function exists afterwards**, which proves the transaction committed.
- **One attempt, no retry.**

## 7. New writer: definition and security

| Property | Result | Expected |
|---|---|---|
| Signature | `write_market_fallback_snapshot(p_internal_secret text, p_symbol_key text, p_kpi_json jsonb, p_source text) returns void`, `plpgsql` | same |
| Body fingerprint (md5, CR-normalised) | `3da05402c33de1101592a47b8c6051a2` | the approved 0056a body (computed in PGlite from the file; identical to staging after 0056a) |
| Owner / SECURITY DEFINER / `search_path` | `postgres` / true / `''` (empty) | same |
| ACL | `{postgres=X/postgres,anon=X/postgres}` | same |
| EXECUTE | `anon` true; `authenticated` false; `service_role` false; PUBLIC false | `anon` only |
| Secret gate | `check_internal_secret('notification_worker', p_internal_secret) is not true` → `unauthorized` (42501) | NULL-safe |
| Allow-list (exact) | `gold, silver, dxy, wti, brent, natural-gas, us10y, fed-funds, pak-etf, usd-pkr, eur-pkr, gbp-pkr, sar-pkr` | the 13 symbols of 0056a. `pak-etf` is removed later by 0059 (step 8a, separate approval). |
| Payload limit | JSON object only, `octet_length(p_kpi_json::text) > 16384` refused | 16 KiB |
| Source label | 1–200 characters | same |
| Write | `insert … on conflict (symbol_key) do update set kpi_json, captured_at = now(), source` | same |

`supabase/rollout/production_postcheck_0056a.sql` (read-only) shows exactly the checklist's expectations:
- new writer `anon`-only, SECURITY DEFINER, `search_path=""`;
- old writer unchanged (`anon`, `authenticated`, `service_role` true);
- read function unchanged;
- helper `f76a9282…`.

**The new writer was not invoked.** No test write was made. Its first real use is the deployed code's scheduled job (rollout step 5).

## 8. S-1 helper: preserved

- Definition md5 `f76a92820d3a0faddb788aa5edcb675d` before and after.
- **The full `pg_get_functiondef` text is identical.**
- Owner, SECURITY DEFINER, `search_path=public` and ACL `{postgres=X/postgres}` are unchanged.
- It was not invoked, and the secret was not read.

## 9. Legacy writer and read function: preserved

- `upsert_market_fallback_snapshot`: full definition identical; owner, SECURITY DEFINER, `search_path` and ACL unchanged. It is still executable by `anon`, `authenticated` and `service_role` until 0056b.
- `get_market_fallback_snapshot`: full definition and ACL identical.

## 10. Snapshot data: preserved

The pre (10:56:01) and post (10:59:52) captures were compared per row: key, md5 of the JSON, `captured_at` and source.

- **12 → 12 rows; 0 changed, 0 added, 0 removed.**
- No `pak-etf` row.

The gateway logs show **0 calls to either writer** between 10:50 and 11:10, so no application write overlapped the change.

## 11. Scope: everything else unchanged

Comparing pre and post across the whole of `public` and the relevant global settings, **the only difference is the added function `write_market_fallback_snapshot(text,text,jsonb,text)`** (catalog 46 → 47).

| Area | Result |
|---|---|
| Other 46 functions | owner, SECURITY DEFINER, configuration, ACL and definition md5 identical |
| 25 relations (tables, views, sequences) | owner, ACL, RLS, forced RLS identical |
| Columns | fingerprint identical |
| 22 RLS policies | fingerprint identical |
| Triggers | fingerprint identical |
| Indexes | fingerprint identical |
| Default privileges (all roles and schemas) | identical |
| `public` schema ACL; extensions; schema list | identical |
| Migration history table | still absent (not created) |

**Logs, 10:50 to 11:10:**
- **Gateway:** 0 database-function calls with a status other than 200/204.
- **Postgres:** the only entry matching the `unauthorized`/`permission denied` filter is the logged text of the 0056a statement itself (its body contains the word in a `raise` clause). It is not an error. There are 0 error entries.

**Migration history:** Production has no history table, and none was created. **0056a is recorded as applied here, on the evidence above. This report is not formal migration-history tracking.**

**Note:** the file's own header still says "PROPOSED — NOT APPLIED". It was not edited, because that would change the approved hash.

## 12. Rollback and recovery

**No rollback was needed or run.** If one is needed later:
1. Revert or redeploy the application code that calls the new writer, if step 4 has happened.
2. With approval, run `supabase/proposed/0056a_market_snapshot_secret_writer_rollback.sql`.
   - It drops only `write_market_fallback_snapshot`, so the state becomes exactly the pre-state above.
   - It re-opens nothing: the old writer was never changed.
3. Verify with `production_precheck.sql` (`new_writer_exists = false`).

**Evidence:**
- **Location:** `C:\Users\farza\peic-incident-s1-evidence\step2-0056a\`.
- **Files:**
  - the executed file's copy and hash;
  - the pre and post state captures;
  - the pre and post full definitions;
  - the apply output and timing;
  - the post-check;
  - the logs.
- **Contents:** no secrets or personal data.

## 13. Current Production migration state

| Migration | State |
|---|---|
| 0055 v2 | applied (28 Nov) |
| **0056a** | **applied (29 Nov 10:59:47 UTC), verified** |
| 0056b, 0057, 0058, 0059 | not applied |

## 14. Statement

**What was done on Production:** only migration 0056a, once. Every other Production query in this step was read-only.

**Not done:**
- no other migration;
- no `db push`;
- no deployment, merge or push;
- no job trigger, e-mail, secret access or secret rotation;
- no member or subscriber data access;
- no change to the S-1 helper, the legacy writer, any table, row or other permission.

Staging was not touched.

## 15. Prerequisites for the next steps (not authorised here)

**Step 3** (checklist "read-only post-check") is satisfied by §7–§11.

**Step 4 (merge and deploy `feat/seo-growth-engine`)** needs:
1. Your explicit approval.
2. **Your GA4 decision** (`docs/ga4-owner-action-guide.md`), a checklist prerequisite.
3. Recommended: the staging member-session re-run (release-readiness audit §9).
4. A deployment pinned to the audited commit (`39b808e` plus the report-only commits, if any). **Update, 29 Nov:** the staging member-profile test then found leftover "equities" copy in the allocation explorer. The deployment must be the release commit that includes that translation fix (`docs/peic-release-preparation-report.md`).

**After the deployment (step 5):** observe the next natural `global-markets-freshness` run. Expect:
- `write_market_fallback_snapshot` returns 204 and `captured_at` advances;
- 0 `unauthorized`;
- the old writer is no longer called.

Only then may **0056b** (step 6) be considered, with separate approval.
