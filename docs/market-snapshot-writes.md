# Market fallback snapshots: write control

Last updated 28 Nov 2026. Details: `docs/m1-market-snapshot-code-remediation-report.md` (code) and `docs/m2-market-snapshot-staging-verification.md` (staging).

## What the snapshots are

`public.market_fallback_snapshots` (migration 0018) holds one row per market symbol: the last good live value. It covers:
- gold, silver, dxy, wti, brent, natural-gas, us10y, fed-funds, pak-etf;
- the four FX pairs: usd-pkr, eur-pkr, gbp-pkr, sar-pkr.

When every live source fails, pages show this row ("cache-stale") instead of the hard-coded file.

## Design (branch `feat/seo-growth-engine`)

| Piece | Behaviour |
|---|---|
| Who writes | Only the CRON_SECRET-authenticated `/api/cron/global-markets-freshness` job, inside `withSnapshotWrites()`. Page rendering, builds and ISR revalidation only read. |
| How | Through `write_market_fallback_snapshot(p_internal_secret, p_symbol_key, p_kpi_json, p_source)` (migration 0056a). It is NULL-safe, accepts the 13 allow-listed symbols only and payloads of at most 16 KiB, and is executable by `anon` only. It is passed `NOTIFICATION_WORKER_SECRET` from the server environment. There is no fallback to the old writer. |
| Durability | `withSnapshotWrites()` waits for every write it started before it resolves; the cron route responds only afterwards |
| Ordering | Writes for the same symbol run in call order and do not block other symbols. An older-dated value (`Kpi.latestDate`) cannot overwrite a newer one within a job. |
| Old writer | `upsert_market_fallback_snapshot` is revoked from PUBLIC, `anon` and `authenticated` by 0056b (staging only so far) |

### Cadence (corrected)

The GitHub schedule says hourly, but GitHub actually runs the job about **3.5 times a day**: median gap 6.9 h, longest seen 12 h. Snapshots therefore refresh at that rate. That is acceptable for a value shown only when every live source fails, and it is always labelled with its date.

## Rollout status

| Step | Staging | Production |
|---|---|---|
| 0056a: new secret-checked writer | **applied, verified** (28 Nov) | not applied |
| Code using the new writer | verified against staging through the REST API | not released |
| 0056b: revoke the old writer | **applied, verified** (28 Nov) | not applied |

**Production order (each step needs approval):**
1. 0056a.
2. Release the code.
3. Confirm one cron run writes through the new function.
4. 0056b.

Until then Production keeps the old behaviour: render-time writes through the unauthenticated writer.
