# Stock-market feature removal: report

28 Nov 2026. Branch `feat/seo-growth-engine`. **Local and staging only. Production was read once to list dependencies and was not changed.** Nothing pushed, merged or deployed.

PEIC's scope is now **Pakistan's economy**:
- macroeconomic indicators;
- currencies, commodities and interest rates;
- public finances;
- the economic calendar.

It no longer presents, fetches, stores, advertises, indexes or searches for stock-market information. That covers:
- the KSE-100 and other stock indices;
- the Pakistan Stock Exchange (PSX);
- the US-listed Pakistan ETF (NYSE: PAK) that stood in as a proxy.

No replacement or substitute instrument was added.

## 1. Initial state

| | |
|---|---|
| Repository | `C:\ECONOMY DASHBOARD\pakistan-economy-dashboard` |
| Branch / HEAD | `feat/seo-growth-engine` at `3f62d37`; working tree clean |
| `main` | `83b5d50` (unchanged throughout) |
| Stashes | `stash@{0}` 736eb74, `stash@{1}` 67b56fe, `stash@{2}` f681845 (unchanged) |
| Not pushed | origin's branch is at `a1fa370` |
| Production | none of the post-S-1 remediation applied (0056a/0056b/0057/0058 pending approval) |
| Staging | 0056a, 0056b, 0057 applied and verified |

## 2. What was found

| Area | Stock-market feature |
|---|---|
| Page | `/pakistan-stock-market` (public): the PAK ETF quote labelled as a KSE-100 proxy, an FAQ and structured data, and no chart |
| Overview | a "KSE-100 proxy (PAK ETF)" cell in the Markets strip; an "All markets →" link to the page above |
| Data | `getPakEtfKpi()` (Yahoo `PAK` quote, persisted as snapshot key `pak-etf`) and its static fallback `fallbackPakEtfKpi` |
| Scheduled job | `/api/cron/global-markets-freshness` refreshed the ETF after the audit |
| Decision Support Lab | a "PSX Index" asset priced from a year of `PAK` history (Asset Comparison Lab, Portfolio Purchasing Power) and an "equities" bucket priced the same way (Asset Allocation Explorer, Investment Scenario Simulator); a "Market Crash (−25% equities)" scenario; a "PSX Index" preset (Investment Growth Explorer); the Economic Dashboard's `psx` return |
| Assistant | a PSX routing branch (live web search on `psx.com.pk`), a PAK ETF quote fallback in the prompt, PSX trusted domains, the suggested question "What's the KSE-100 doing today?", and 135 knowledge-base entries (categories PSX, KSE-100, KMI-30, ETFs, Stock Market, and stock-investing topics) |
| News | a `PSX` term in the Google News query; KSE-100 and "stock market" relevance keywords |
| Navigation | the indicator link in the menu registry; the legacy sidebar's "KSE-100 Proxy"; the unused "PSX coming soon" modal |
| Search | the "Stock Market" and "PSX" keywords on the Overview's Markets entry; the knowledge-base acronym expansions `psx`, `kse`, `kmi`, `etf`, `etfs` |
| SEO | `SEO_PAGES`, the KPI-to-page map, four related-page lists, the public allow-list, and the sitemap (built from `SEO_PAGES`) |
| Academy / Workshop | the Academy categories "PSX — Pakistan Stock Exchange", "Stock Market" and "Capital Markets" (no lessons; they were cards and empty category pages); the Workshop "Capital Markets" description; KSE-100/PSX named in a few lesson sentences |
| Copy | the landing page, Hero, "What PEIC does", the data-sources list ("PSX via an ETF proxy"), About, Methodology (a PSX source card), the economic-calendar FAQ ("move PSX"), the GDP sector-composition FAQ, the datasets "excluded" note, terminology and toolkit entries for the ETF |
| Calendar | "KSE-100 Weekly Market Review" and "PSX Holiday Calendar" in the legacy mock array, the seed generator and the publication config. **The database series were already deleted by migration 0013 (Jul 2026).** |
| Database | `write_market_fallback_snapshot` (0056a) allow-lists `pak-etf` |

## 3. Pages and routes removed

| Route | Now | Note |
|---|---|---|
| `/pakistan-stock-market` | **404 for everyone** (guest, Googlebot, member): no redirect and no sign-in prompt | The page was deleted. `REMOVED_PAGE_PATHS` in `src/lib/accessPolicy.ts` makes the proxy answer 404 before the default sign-in rule. A trailing slash gets Next.js's standard 308 to the same path, then 404. |
| `/academy/psx`, `/academy/stock-market`, `/academy/capital-markets` | category no longer exists (`notFound()` for members; guests are asked to sign in, as for every members-only path) | The cards are gone from the Academy. |

No redirect was added: a deleted page is not sent to an unrelated indicator.

## 4. APIs and data providers removed

| Removed | Where |
|---|---|
| `getPakEtfKpi()` (Yahoo `PAK` quote) | `src/lib/data/yfinance.ts` |
| `fallbackPakEtfKpi` | `src/data/globalMarketsFallbackData.ts` |
| the ETF refresh in the market-snapshot job | `src/app/api/cron/global-markets-freshness/route.ts` (now only the audit) |
| `fetchYfHistory("PAK", …)` and the `psx` field | `src/lib/decisionSupportLab/liveAssetData.ts` |
| the PSX branch, `PSX_SIGNALS`, `isLiveMarket`, the PSX search hint | `src/lib/queryRouter.ts` |
| `PSX_DOMAINS`, the `psx.com.pk` trusted domain | `src/lib/webSearch.ts` |
| the PAK ETF prompt fallback, "LIVE MARKET FORMAT", `psx.com.pk` source labels | `src/app/api/assistant/route.ts` |
| the source chain for "Pakistan ETF (NYSE: PAK)" | `src/lib/marketDataSources.ts` |

**Added (not a replacement feature):**
- `src/lib/stockMarketScope.ts`: the assistant answers a stock-market question with a fixed scope message. It makes no web search, model call or market fetch, and is free, so it runs before the rate limit.
- News drops stock-market headlines (KSE-100, PSX, Wall Street, Nasdaq…) before ranking.

No dedicated stock-market API route existed. No environment variable was specific to the ETF (Yahoo needs no key).

## 5. Navigation and search shortcuts removed

| Surface | Change |
|---|---|
| Menu registry (header, drawer, mobile menu) | indicator link removed |
| Legacy sidebar registry | "KSE-100 Proxy" removed |
| Overview Markets strip | KSE-100 proxy cell and "All markets" link removed. Now four cells (gold, Brent, EUR/PKR, GBP/PKR) in a 4-column grid (`lg:grid-cols-4`). |
| Global search (one index for guests and members) | "Stock Market" and "PSX" keywords removed. The page entry disappears with `SEO_PAGES` and the menu. |
| Assistant | suggested question replaced ("What's the policy rate right now?", in three languages); 135 knowledge-base entries removed; 17 incidental mentions edited; acronym expansions removed |
| Calendar related links | four "KSE-100" links and the "Financial Markets" category link removed |
| Academy | three category cards removed |
| Modal | the unused `PsxComingSoonModal` deleted |

## 6. SEO and sitemap

- **Removed from:**
  - `SEO_PAGES`, so the sitemap and the `/site-map` page;
  - `KPI_SEO_SLUG`;
  - `RELATED_INDICATORS`, both as a key and in three lists;
  - `PUBLIC_CONTENT_PATHS`.
- **Metadata:** the canonical URL, Open Graph, Twitter and FAQ structured data lived on the deleted page and went with it.
- **Copy:** the landing-page and homepage descriptions no longer say "PSX".
- **Verified on a staging-connected build:**
  - 0 stock-market names in `sitemap.xml` or `robots.txt`;
  - 0 in the title, description, canonical, Open Graph, Twitter, JSON-LD or visible text of every published page;
  - 0 links to the removed page.
- **Deindexing.** The page was public and may be indexed. It now returns a real 404, so Google drops it on its next crawls. The owner can speed this up with a removal request in Search Console; it is optional and nothing else is needed.

## 7. Database dependencies

**Read-only inventory, 28 Nov 2026.** Production was targeted explicitly as `jmephdhyglbsetdthgby`, using `--read-only`. No personal data was read.

| Item | Staging | Production |
|---|---|---|
| `market_fallback_snapshots` rows for `pak-etf` | 0 (11 rows, all macro/commodity/FX) | **0** (12 rows) |
| Calendar series or events for KSE-100 / PSX / "Financial Markets" | 0 | 0 (deleted by 0013 in Jul 2026) |
| Official calendar dates for those series | 0 | 0 |
| `cron_run_log` jobs, `source_health_log` sources for stock data | 0 | 0 |
| Functions mentioning `pak-etf` / KSE / PSX | `write_market_fallback_snapshot` (allow-list) | none (0056a not applied there) |

**So:**
- No stock-market records exist in either database.
- The only dependency is the writer's allow-list.
- Applied migrations 0003, 0012, 0013 and 0018 still mention the old series and symbol. They are history and were not modified.
- The `economic_events` category check constraint still allows "Financial Markets", a generic category that is now empty. Changing it would be a schema change for no benefit.

**Saved member data.** A member's saved `investment_allocation` may carry a weight under the removed asset ids (`psx`, `equities`). It was not inspected; reading member profiles is out of bounds.
- The app now drops those keys whenever a profile is read (`src/lib/decisionSupportLab/removedAssets.ts`).
- They disappear from storage the next time the member saves.
- No data was rewritten.

## 8. Cleanup migration prepared

| File | Purpose |
|---|---|
| `supabase/proposed/0059_remove_pak_etf_snapshot_symbol.sql` (`89aa8748…`) | Removes `pak-etf` from the writer's allow-list (12 symbols remain) and deletes any `pak-etf` snapshot row. Refuses to run without 0056a. Post-conditions, otherwise roll back: owner, SECURITY DEFINER, `search_path` and ACL identical; the S-1 helper's definition hash identical; the NULL-safe check present; all 12 symbols present; no other row changed; `anon`-only execution. |
| `supabase/proposed/0059_remove_pak_etf_snapshot_symbol_rollback.sql` (`3585771b…`) | Restores the 13-symbol allow-list. Same post-condition on owner, grants and configuration. Deleted rows are not restored. |
| `supabase/proposed/verify-0059.mjs` | Disposable PostgreSQL (PGlite) test: **26/26**. **Updated 29 Nov (release-readiness audit):** 0059 and its rollback now refuse a writer body other than 0056a's or 0059's exact definition. New hashes: `dec59375…` and `aa405a6d…`. The harness now runs **32/32**. See `docs/peic-release-readiness-audit.md`. |
| `supabase/rollout/production_postcheck_0059.sql` | Read-only Production post-check, validated against staging |

**Staging:**

| Step | Result |
|---|---|
| Read-only pre-state saved (evidence folder) | writer has `pak-etf`; ACL `{postgres=X/postgres,anon=X/postgres}`; helper md5 `f76a9282…` |
| Dry run in a rolled-back transaction | post-conditions passed; staging unchanged afterwards |
| **Applied 16:07:49 UTC** | |
| Post-state | `pak-etf` gone; owner, ACL, `search_path`, SECURITY DEFINER and helper md5 identical; rows unchanged |
| Behaviour probe (rolled back; the secret held in a variable, never printed) | `pak-etf` refused (22023), NULL secret refused (42501), `gold` accepted; the gold row's `captured_at` unchanged afterwards |

**Not recorded in staging's migration history**, like 0056a/0056b: proposed files are not migration versions until adopted.

**Production:** prepared, **not applied.** It is step 8a of `docs/production-rollout-execution-checklist.md`: after 0056a and after this code is deployed, with explicit approval.

## 9. Tests executed

| Suite | Result |
|---|---|
| New regression suite `src/lib/stockMarketRemoval.test.ts` | **56/56**. Covers routes, navigation, search (10 terms), assistant scope, knowledge base, fetches, sitemap/SEO, data providers, the 0059 allow-list, the Decision Lab, saved profiles, remaining indicators, and a source-wide scan. **Mutation check:** re-adding a "Stock Market" search keyword and `pak-etf` to 0059 made 3 tests fail. |
| Assistant routes (incl. 11 new scope cases: no search, no model, no market fetch) | 41/41 (×3 runs) |
| Market snapshot (cron writes only audited symbols; no market fetch) | pass |
| News relevance (stock headlines score 0 and are filtered) | 72/72 |
| Access policy and access surfaces (route count 106 pages / 22 handlers) | 100/100 |
| Datasets | pass |
| **Full Vitest suite** | **3,588 / 3,589** (see §9a) |
| TypeScript | clean (apart from Next's stale generated `.next/dev/types`, which points to the deleted page and is regenerated by the next dev/build) |
| ESLint | 5 errors / 20 warnings: **the baseline**, all in untouched files |
| `verify-0059.mjs` (PGlite) | 26/26 |
| Isolated production build connected to **staging** (copy of the repo; env checked against 14 Production values and the Production host) | compiled; 293 static pages; no stock-market route |
| Build artefacts | 0 fetch-cache entries for `PAK`; 0 server bundles with `pak-etf`, `getPakEtfKpi` or a `PAK` fetch; client bundles only contain the ids `psx`/`equities` inside the saved-profile filter |
| HTTP checks on that build (`/pakistan-stock-market` for guest and Googlebot, sitemap, robots, every published page, 21 remaining pages, the Markets strip, the assistant) | **146/146** |
| Server-side fetch log during those checks | 0 requests to `PAK`, `psx.com.pk` or any KSE/PSX path |
| Browser (Chrome, guest, desktop 1440 and mobile 390): landing page and Overview with menus opened, global search for 8 removed terms ("No matches"), "Gold" still found, removed route 404, every browser request | **50/50**, 0 page errors, 0 horizontal overflow |

### 9a. Full suite (final run)

**3,588 / 3,589 tests pass** (164 files).
- **The one failure is the known Windows line-ending test** `migrationGrants › guard mutant…` (baseline; `docs/migration-grants-line-ending-failure.md`).
- **An earlier full run had one more failure:** the first `/api/assistant` test hit Vitest's 5-second limit while the route and the 1,365-entry knowledge base loaded under full-suite load. The same file passes 41/41 on its own three times in a row, and it passed in the final full run.

## 10. Unrelated indicators still work

- **HTTP:** on the staging-connected build, 21 pages return 200 with a heading:
  - gold, silver, DXY, WTI, Brent, natural gas;
  - US 10-year, fed funds;
  - USD/EUR/GBP/SAR to PKR;
  - interest rate, inflation, GDP, fiscal deficit, current account, reserves, bond yields;
  - the Overview and the landing page.
- **Unit tests (section G):** the same pages are still in `SEO_PAGES`, the menu and the search index; the calendar, the macro-intelligence page and the market job still exist.
- **Snapshot writer:** still accepts all 12 symbols (PGlite and staging probe).
- **Calendar:** CPI, policy-rate, GDP, reserves and auction events are unchanged; only the event-to-page links named "KSE-100" went.
- **Decision Support Lab:**
  - **Four buckets now:** cash, gold, government securities, foreign currency.
  - **Starting weights redistributed:**
    - allocation explorer and scenario simulator: 30/25/30/15 (was 25/20/20/25/10 with equities);
    - Portfolio Purchasing Power: savings 25 and T-Bills 20 (was 20/15, with PSX 10).
  - **Recommended allocations re-based to sum to 100:**
    - conservative 45/15/35/5;
    - moderate 25/25/35/15;
    - aggressive 15/30/25/30.
  - These are illustrative starting points. The owner may want to review them.

## 11. Production

**No Production change.** One read-only inventory query was run, on the target `pak economic intelligence dashboard (jmephdhyglbsetdthgby)`, with `--read-only`.

Nothing was done to Production:
- no migration, write, grant, environment variable or deployment;
- no job trigger, e-mail, subscriber access or `db push`.

Evidence: `C:\Users\farza\peic-incident-s1-evidence\stock-market-inventory-prod.json` and `…\stock-market-removal\`.

## 12. Remaining references and why

| Where | Why it stays |
|---|---|
| `supabase/migrations/0003`, `0012`, `0013`, `0018` | Applied migration history: never rewritten. |
| `supabase/proposed/0056a…` and its PGlite harness | The applied staging state that 0059 changes (13-symbol list); kept as the record and as 0059's starting point. |
| `docs/*` incident, audit and release reports (e.g. `kse100-data-integrity-review.md`, now marked superseded) | Historical record; not erased. Active docs updated: `PROJECT_CONTEXT.md`, `seo-implementation.md`, `thin-pages-priority.md`, the rollout checklist, the remediation status. |
| `scripts/verify_phase10.mjs`, comments in `scripts/generateEconomicCalendarSeed.ts` | Historical notes about the removed calendar series. |
| `src/lib/stockMarketScope.ts`, `REMOVED_PAGE_PATHS` in `accessPolicy.ts`, `removedAssets.ts` | They name stock-market terms in order to refuse, 404 or drop them. They are the only exceptions to the source scan. |
| General phrases such as "the stock market" in economics lessons and quiz distractors, and a few knowledge-base answers (for example, how an IMF review can move markets) | General educational context, allowed by the brief; no index, exchange, instrument or shortcut is named. The PSX and KSE-100 names were taken out of lesson text. |
| `data/sources/government-debt/mof/Annual_Debt_Review_FY26.pdf` | An official source document. |

## 13. Outstanding

1. **Production 0059:** step 8a of the rollout checklist, after 0056a and the deployment; needs approval.
2. **Release:** this removal ships with the branch's approved merge and deploy, after 0056a, as already planned. Until then Production still serves the stock-market page and the ETF cell.
3. **Search Console:** an optional removal request for `/pakistan-stock-market`.
4. **Owner review:** the new Decision Lab starting weights and recommended allocations (§10).
5. **GA4:** no change made or needed.

**Commit.** This work is committed locally on `feat/seo-growth-engine`; see the final response for the commit id. It is not pushed.
