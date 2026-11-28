> **Superseded 28 Nov 2026:** the KSE-100 page, the US-listed ETF proxy and every stock-market feature were removed from PEIC. See `docs/stock-market-feature-removal-report.md`. This review is kept as a historical record.

# KSE-100 page (`/pakistan-stock-market`): data-integrity review

28 Nov 2026.

## What the page shows

- **An explainer** about PSX, the KSE-100 and the KMI-30.
- **One live figure:** the price of a **US-listed ETF** (Global X MSCI Pakistan, NYSE: PAK), because live KSE-100 data requires a PSX licence.
- **The KPI** was labelled "Pakistan ETF Proxy (NYSE: PAK)", with the source note "a US-listed proxy … not the KSE-100 itself".
- **Structured data:** FAQ and breadcrumb only, with no numeric values. The FAQ explains why no live KSE-100 chart is shown.

## Could it mislead?

| Element | Before | Risk |
|---|---|---|
| Title | "Pakistan Stock Market (PSX, KSE-100) — Overview & Analysis" | low: an explainer title, claims no live value |
| Meta description | did not mention that the only live figure is an ETF | **medium**: a search snippet could imply KSE-100 data |
| KPI label | "Pakistan ETF Proxy (NYSE: PAK)" | low, but "proxy" alone can be read as "the index, delayed" |
| Chart title | "KSE-100 Index — Live Chart" while **no chart is rendered** | **medium**: claims a live index chart that does not exist |
| Structured data | FAQ and breadcrumb, no values | none |

## Decision: label correction, not noindex

The page is a legitimate explainer with an honest unavailable notice, so it keeps its value for search. A noindex is not needed.

**Change made** (`src/app/pakistan-stock-market/page.tsx`, wording only; no value, data source or indexing changed):

| Element | After |
|---|---|
| Meta description | "…The only live figure shown is a clearly labelled US-listed ETF proxy (NYSE: PAK), not the index itself." |
| KPI label (ETF value) | "US-listed Pakistan ETF (NYSE: PAK) — proxy, not the KSE-100" |
| Chart title | "KSE-100 Index — chart not available (licensed data)" |

**Tests:** `src/lib/kse100ProxyLabelling.test.ts` (4) checks:
- the description wording;
- the KPI label;
- that no "Live Chart" title appears while `chartData` is null;
- that the plain "KSE-100 Index" label is used only for the no-data state.

These ran together with the SEO technical tests (16/16 in all).

## Related finding

The PAK ETF's live quote is currently **failing**. On the staging-connected app its live fetch fell back, and Production has no `pak-etf` snapshot row. So the page often shows the no-data state ("KSE-100 Index · Data Unavailable"), which is honest. Fix the PAK quote source or retire the KPI: separate work.
