# M2: market-snapshot writer on staging (0056a, application, 0056b)

28 Nov 2026. **Staging only** (`gtqxrqgwrmcvamhkbpvi`, `peic_staging`, PostgreSQL 17.11). Production was not touched.

Every database call went through a wrapper that hard-codes the staging ref and refuses any SQL file naming the Production ref. Each call's target line was checked.

## Pre-checks (read-only)

- The new writer did not exist.
- The old writer was executable by `anon` and `authenticated`, but not by `service_role` (unlike Production).
- The S-1 helper is fixed (`f76a9282…`) and the secret is present.
- 11 snapshot rows exist. **`pak-etf` is absent**, so it was used as the synthetic test symbol: allow-listed, and no legitimate row touched.

## 5A: 0056a applied, 12:22:36 UTC

File SHA-256 `804829b4…` (`supabase/proposed/0056a_market_snapshot_secret_writer.sql`). Committed; its post-conditions passed.

| Check (as the API's roles, in a rolled-back transaction) | Result |
|---|---|
| Signature `write_market_fallback_snapshot(text,text,jsonb,text)`, args `{p_internal_secret,p_symbol_key,p_kpi_json,p_source}` (= the application) | ✔ |
| Owner `postgres`, SECURITY DEFINER, `search_path=""` | ✔ |
| EXECUTE: `anon` only (not `authenticated`, `service_role` or PUBLIC) | ✔ |
| `anon` + correct secret | accepted |
| `anon` + NULL / empty / wrong secret | rejected 42501 `unauthorized` |
| Unknown symbol, payload over 16 KiB, JSON array, empty source | rejected 22023 |
| `authenticated` even with the secret | refused 42501 |
| Old writer during the additive phase | still accepted |
| Reads (`anon`, `authenticated`) | OK |
| Residue afterwards | 0 `pak-etf` rows, 11 total |

## 5B: the application code against staging through the REST API

The real `src/lib/marketFallbackSnapshot.ts`, with staging's URL, anon key and worker secret held in memory only. A credential scan of the output found neither.

| Check | Before 0056b | After 0056b |
|---|---|---|
| New RPC writes; same-symbol order; older-dated value skipped | ✔ | ✔ |
| Three concurrent same-symbol writes land in call order | ✔ | ✔ |
| Wrong secret refused by the database; value unchanged; constant log | ✔ | ✔ |
| Missing secret skips the write | ✔ | ✔ |
| Read path: failed live fetch, then persisted snapshot (`cache-stale`) | ✔ | ✔ |
| Nothing written outside the job | ✔ | ✔ |
| Old unauthenticated writer through the REST API | callable (expected) | **refused 42501** |

**Not tested:** rendering the market pages in a browser against staging. The isolated build harness uses a loopback mock, not staging, and no Preview pointed at staging was available. The FX pairs' database writes go through the same `savePersistedSnapshot` path that was exercised here.

## 5C: 0056b applied, 12:24:59 UTC

File SHA-256 `dee84e0e…`. Committed; its post-conditions passed.

- **Old writer:** owner only (`{postgres=X/postgres}`).
- **New writer:** `anon` only.
- **Read function:** `anon` and `authenticated`, unchanged.
- **Clean-up:** deleted exactly 1 synthetic row (key `pak-etf` and source `S1 synthetic test`). 0 remain; 11 rows total, as before.

## Rollbacks

| Script | Effect | Status |
|---|---|---|
| `0056a_market_snapshot_secret_writer_rollback.sql` | drops only the new function (revert the code first) | verified locally (PGlite harness, 39/39) |
| `0056b_revoke_legacy_market_snapshot_writer_rollback.sql` | re-grants the old writer to `anon` and `authenticated` (exactly the previous grants on both environments). **This reopens the vulnerability.** | verified locally |

Neither rollback was run on staging: nothing required it.
