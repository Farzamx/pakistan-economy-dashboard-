# M1: market-snapshot write path, code remediation

28 Nov 2026, branch `feat/seo-growth-engine`. **Local code only; not released.**

## Changes

| File | Change |
|---|---|
| `src/lib/marketFallbackSnapshot.ts` | Writes through `write_market_fallback_snapshot` (0056a) with `NOTIFICATION_WORKER_SECRET`. There is **no fallback** to the old `upsert_market_fallback_snapshot`. A missing secret skips the write with a constant message, and logs never contain the secret. Per-job write context: a per-symbol promise chain (call order; a failed write does not block the next); different symbols run concurrently; a set of pending writes that `withSnapshotWrites()` awaits before resolving; and a stale-value check on `Kpi.latestDate`. `resolveWithPersistedFallback()` now `await`s the (non-throwing) write. |
| `src/lib/data/fxRates.ts` | `persistFxSnapshots()` is async and awaited at both call sites, with no `void`. Persistence never throws, so a successful price fetch can never turn into a fallback. |
| `src/lib/marketFallbackSnapshot.test.ts` | Rewritten: 25 tests |

### Freshness rule (smallest safe rule the data model supports)

Within one job, a write whose `latestDate` ("YYYY-MM-DD") is **older** than one already written for that symbol is skipped. Equal or missing dates are written in call order. The audit resolves the cached ("served") value first and then the live one, so the live value lands last.

**Residual:** two values with the *same* observation date are ordered only by call order. There is no finer timestamp in `Kpi` to compare.

## Why the secret is safe here

- The module imports `node:async_hooks`, so it cannot be bundled for a browser.
- No `"use client"` file imports it (enforced by a test).
- The secret is read from `process.env` at call time.
- Database error messages are logged as-is, and they never contain it (tested with a wrong secret and with a thrown error).

## Tests (all executed)

| # | Requirement | Test |
|---|---|---|
| 1–2 | RPC name and argument mapping | `p_internal_secret`, `p_symbol_key`, `p_kpi_json`, `p_source`; never the old RPC |
| 3 | Secret server-side only | source checks; no client file imports the module |
| 4 | Secret absent from logs and errors | database error and thrown error both logged without it |
| 5 | Missing secret | skipped, nothing sent, constant message |
| 6 | RPC failure does not break data | primary value still returned |
| 7, 15 | All writes awaited; job and route finish after writes | fire-and-forget writes finished before `withSnapshotWrites` / the cron response resolved |
| 8, 12 | Same-symbol ordering, concurrent requests | never more than one in flight per symbol; call order kept |
| 9 | Different symbols independent | three run concurrently |
| 10 | Stale value cannot overwrite a newer one | older-dated write skipped; the audit order ends with the live value |
| 11 | Rejected writes do not poison the queue | thrown and refused writes followed by a successful one |
| 13 | FX durability | four pairs through the new RPC, awaited; `persistFxSnapshots` awaited twice in the source |
| 14 | Reads unchanged | `get_market_fallback_snapshot` (no secret), then the static fallback |

- **Results:** 25/25 pass.
- **Mutation checks:** removing the "await pending writes" step fails 5 tests; removing the per-symbol chain fails the ordering test. The file was restored and all 25 pass again.
- **Against staging through the REST API:** 7/7 pass, before and after 0056b (see the M2 report).

## Not changed

- The cron route's authentication (`Bearer CRON_SECRET`).
- The read RPC.
- The static fallback data.
- The audit itself.
