# Staging browser verification: market and FX pages, snapshot path

28 Nov 2026. **Staging only. Production was not used.**

## Which application could be used

- **Vercel Preview.** The two Preview deployments of this branch are behind Vercel login, which was not bypassed. Read-only gateway logs show the Preview **builds use staging**: 256 staging calls inside the a1fa370 Preview's build window, none before or after; Production's calls in the same windows were its normal background traffic. They still could not be opened.
- **Used instead:** a **local copy of the app connected to staging** (`scratchpad/s1stg/stg_app.mts`):
  - its environment was built from the project's isolation helper (every `.env.local` value dead);
  - then only staging's URL, anon key, worker secret and a local test cron value were added;
  - the final environment was checked against all 14 Production values and the Production host;
  - **no match, which also proves staging's credentials are not Production's.**
- **Two builds:**
  - **live:** real live sources;
  - **fail:** a local test mock makes every non-staging fetch fail, so pages must fall back.

## Results

| Check | Live sources | Live sources failing (mock) |
|---|---|---|
| 13 market and FX pages plus `/overview`, desktop and mobile (28 loads) | **28/28**: 200, 0 console errors, 0 horizontal overflow | **28/28**: 200, 0 console errors, 0 overflow |
| Credential scan of every request, response and request body | **0** matches for the worker secret or service key; 0 writer or secret names reaching the browser | **0**; 0 |
| Client bundles (`.next/static`, both builds, 402 files) | **0** files with the secret, the service key, a writer RPC name or a secret env-var name | |
| Rendering when live sources succeed | value, change, source, date and chart (e.g. gold $3,668.50/oz, Yahoo Finance, 2026-11-27) | |
| Rendering when live sources fail | | persisted staging snapshot shown (gold $3,693.60 from 27 Nov), "Historical chart data is currently unavailable", FX pairs from persisted rows; `/overview` shows "stale" / "unavailable" |

## Snapshot write path (staging)

| Check | Result |
|---|---|
| Static generation writes nothing | staging gateway logs during each build: **only reads**, **0** calls to either writer |
| Build needs no secret to read | reads use `get_market_fallback_snapshot` (anon) |
| Writer used | local cron run 13:32 UTC: **22 × `write_market_fallback_snapshot` → 204** (cached then live value for 11 symbols, in order); **0** calls to the old writer; `log_cron_run` 204 |
| Writes finish before the job responds | last write 13:32:26; response 13:32:27.04 (status 200) |
| `captured_at` advanced | 11 of 11 staging rows |
| Wrong cron bearer | 401 |
| Ordering and stale protection | unit tests 25/25 and REST-API harness 7/7 (`docs/m1-…`, `docs/m2-…`) |

## Findings

1. **Gold per-gram and per-tola prices were wrong (FIXED on the branch).** The page showed **₨27 per gram / ₨314 per tola** instead of about **₨32,900 / ₨383,600**. `parseFloat("3,668.50")` is 3. The bug dates from 20 Jun and also affects Production for members, and it would have been published in the FAQ structured data once the page is public. Fix: `src/lib/kpiNumber.ts` (`parseKpiNumber`), used by the gold and silver pages; tests `src/lib/kpiNumber.test.ts` (4/4). Silver shares the parse; it is unaffected while silver is under $1,000.
2. **Fallback state is not visibly labelled on these template pages (not changed).** When showing a persisted snapshot, the KPI label still reads e.g. "GOLD (LIVE, INTERNATIONAL SPOT PRICE)". The date is shown, but there is no "cached" badge. Pre-existing; a small UI follow-up.
3. **The PAK ETF live quote is failing (not changed).** Its live fetch fell back on staging, and Production has no `pak-etf` snapshot row; see `docs/kse100-data-integrity-review.md`.
4. **Fed funds live fetch fails in this isolated environment** (its provider key is deliberately dead): expected, and it fell back correctly.

## Not verified

- **The Vercel Preview itself** (login-protected; not bypassed).
- **ISR revalidation timing in a long-running server.** It is covered by the write gate's unit tests: outside the job nothing writes.
