# PEIC Search Console and organic search audit

2 Dec 2026. Production `www.pakeconintel.com` at commit `61cc5cd`.

Written for: the project owner, who is the only person who can open Search Console.

**Access: none.** No Google Search Console integration is connected to this environment (checked: no such tool is available), and I cannot sign in to it. **Everything below is therefore technical observation of the live site plus a checklist for you. No indexing, impression, click, CTR or position figure exists in this document, because none was available.** Where a table says "Unknown [N]", it means exactly that.

Labels: **[V]** verified on the live site (read-only requests, 2 Dec 2026) · **[N]** not accessible · **[R]** recommendation · **[O]** owner action.

## 1. What a search engine can see today **[V]**

| Check | Result |
|---|---|
| Public pages | 43 URLs, all `200` for a normal visitor and for a `Googlebot` user agent, no login redirect |
| `sitemap.xml` | 43 absolute canonical URLs, nothing protected, no stock-market entries |
| `robots.txt` | `Allow: /`; `Disallow: /api/` and `/auth/`; names the sitemap. It blocks no public page |
| Canonical | Every page has a self-referencing canonical on `https://www.pakeconintel.com` |
| `noindex` | None on any of the 43 pages. `/login`, `/signup`, `/forgot-password` are `noindex, nofollow` on purpose |
| Host and protocol | `http` and non-`www` redirect with `308` to `https://www…`; one case (`http://pakeconintel.com/path`) takes two hops |
| Trailing slash | `/overview/` redirects `308` to `/overview` |
| Case and unknown paths | `/Overview`, `/index`, any unknown path: real `404` |
| Removed stock pages | `/pakistan-stock-market`, `/kse-100-index`, `/pak-etf`, `/pakistan-etf`: `404` |
| Old consolidated URLs | `301` to the surviving page in one hop (for example `/spi-index-pakistan`) |
| Members pages | `307` to `/login?redirect=…`, which is `noindex`; links to them from public pages are `nofollow` in the shared templates |
| `/home` | `200`, `index, follow`, canonical points to `/` (duplicate of the landing page, handled by the canonical; not in the sitemap) |
| Structured data | `WebSite` on all 43; `FAQPage` and `BreadcrumbList` on the Overview and the 37 indicator pages; all parse. No ratings, reviews or invented dates |
| Rendering without JavaScript | All 43 pages show their content in the HTML a crawler receives (fixed on 2 Dec; it was 2 of 43) |
| Titles and descriptions | Unique; 3 titles over 60 characters (landing 92, Overview 66, debt 61); 2 descriptions over 160 (Overview 185, landing 161) |
| Social preview | One brand card at `/og/peic-share.png` on every page |
| Search tool visibility | A web search (not Google) for the domain and brand returned no result for the site. **Weak evidence**: that tool is not Google, and the pages became public only on 2 Dec |

**Nothing found here is a genuine technical error that stops indexing.** What remains is the unknown: whether and how fast Google indexes 43 new URLs on a domain whose public surface was two pages until 2 December.

## 2. Classification of what Search Console is likely to show

Use these classes when you read the Page indexing report. The expected status is a prediction from the technical state, **not a measurement**.

| Class | Meaning | What to expect in Search Console | Action |
|---|---|---|---|
| 1. Genuine technical error | Server error, soft 404, blocked by robots, broken canonical | None expected | If any appears, send me the URL |
| 2. Intentional exclusion | Excluded on purpose | `/login`, `/signup`, `/forgot-password` ("Excluded by noindex tag"); members pages ("Page with redirect"); removed stock pages and unknown URLs ("Not found (404)"); `/api/…` ("Blocked by robots.txt"); old consolidated URLs ("Page with redirect") | **No action.** Do not request indexing for these |
| 3. Duplicate or canonical | Google picks another URL as canonical | `/home` ("Alternate page with proper canonical tag"); possibly the EUR and GBP pages if Google judges them near-duplicates | Fine for `/home`. For the pairs, see the thin-page decision |
| 4. Low-value or thin | "Crawled, currently not indexed" or "Discovered, currently not indexed" | Most likely for the grade C and D pages and `/contact`, `/site-map` | Improve or consolidate (see the content audit); do not mass-request indexing |
| 5. Temporary delay | New URLs not yet crawled | Likely for many of the 43 in the first weeks | Submit the sitemap, inspect a few URLs, wait 2–4 weeks before judging |
| 6. Needs owner investigation | Anything unexpected | n/a | Send me the URL and the report text |

## 3. URL-level action list (all 43 sitemap URLs)

Current index status is **Unknown [N]** for every row. "Class" uses the table above.

| URL | Index status | Technical state [V] | Class | Recommended action | Code change | Priority |
|---|---|---|---|---|---|---|
| `/overview` | Unknown [N] | 200 guest and Googlebot; self canonical; no noindex; FAQ and breadcrumb data; in sitemap | 5 Indexing delay possible | Request indexing in URL Inspection after the sitemap is submitted; confirm the rendered HTML shows the content. | No | P1 |
| `/` | Unknown [N] | 200 guest and Googlebot; self canonical; no noindex; in sitemap | 5 Indexing delay possible | Request indexing in URL Inspection after the sitemap is submitted; confirm the rendered HTML shows the content. | No | P1 |
| `/site-map` | Unknown [N] | 200 guest and Googlebot; self canonical; no noindex; in sitemap | 1/4 Utility | Fine to be indexed; low value. If Google leaves it out, no action. | No | P3 |
| `/methodology` | Unknown [N] | 200 guest and Googlebot; self canonical; no noindex; in sitemap | 5 Indexing delay possible | Request indexing in URL Inspection after the sitemap is submitted; confirm the rendered HTML shows the content. | No | P2 |
| `/about` | Unknown [N] | 200 guest and Googlebot; self canonical; no noindex; in sitemap | 5 Indexing delay possible | Request indexing in URL Inspection after the sitemap is submitted; confirm the rendered HTML shows the content. | No | P2 |
| `/contact` | Unknown [N] | 200 guest and Googlebot; self canonical; no noindex; in sitemap | 4 Utility, thin by design | No action; "Crawled, not indexed" would be acceptable. | No | P3 |
| `/gdp-growth-pakistan` | Unknown [N] | 200 guest and Googlebot; self canonical; no noindex; FAQ and breadcrumb data; in sitemap | 5 Indexing delay possible | Submit via sitemap; inspect one page per cluster; expect staggered indexing. | No | P2 |
| `/inflation-rate-pakistan` | Unknown [N] | 200 guest and Googlebot; self canonical; no noindex; FAQ and breadcrumb data; in sitemap | 5 Indexing delay possible | Request indexing in URL Inspection after the sitemap is submitted; confirm the rendered HTML shows the content. | No | P2 |
| `/pakistan-interest-rate` | Unknown [N] | 200 guest and Googlebot; self canonical; no noindex; FAQ and breadcrumb data; in sitemap | 5 Indexing delay possible | Request indexing in URL Inspection after the sitemap is submitted; confirm the rendered HTML shows the content. | No | P2 |
| `/usd-pkr-exchange-rate` | Unknown [N] | 200 guest and Googlebot; self canonical; no noindex; FAQ and breadcrumb data; in sitemap | 5 Indexing delay possible | Submit via sitemap; inspect one page per cluster; expect staggered indexing. | No | P2 |
| `/foreign-exchange-reserves-pakistan` | Unknown [N] | 200 guest and Googlebot; self canonical; no noindex; FAQ and breadcrumb data; in sitemap | 5 Indexing delay possible | Submit via sitemap; inspect one page per cluster; expect staggered indexing. | No | P2 |
| `/current-account-deficit-pakistan` | Unknown [N] | 200 guest and Googlebot; self canonical; no noindex; FAQ and breadcrumb data; in sitemap | 5 Indexing delay possible | Submit via sitemap; inspect one page per cluster; expect staggered indexing. | No | P2 |
| `/pakistan-bond-yields` | Unknown [N] | 200 guest and Googlebot; self canonical; no noindex; FAQ and breadcrumb data; in sitemap | 5 Indexing delay possible | Request indexing in URL Inspection after the sitemap is submitted; confirm the rendered HTML shows the content. | No | P2 |
| `/pakistan-kibor-rates` | Unknown [N] | 200 guest and Googlebot; self canonical; no noindex; FAQ and breadcrumb data; in sitemap | 5 Indexing delay possible | Request indexing in URL Inspection after the sitemap is submitted; confirm the rendered HTML shows the content. | No | P2 |
| `/pakistan-t-bill-rates` | Unknown [N] | 200 guest and Googlebot; self canonical; no noindex; FAQ and breadcrumb data; in sitemap | 5 Indexing delay possible | Request indexing in URL Inspection after the sitemap is submitted; confirm the rendered HTML shows the content. | No | P2 |
| `/pakistan-government-debt` | Unknown [N] | 200 guest and Googlebot; self canonical; no noindex; FAQ and breadcrumb data; in sitemap | 5 Indexing delay possible | Request indexing in URL Inspection after the sitemap is submitted; confirm the rendered HTML shows the content. | No | P2 |
| `/pakistan-remittances` | Unknown [N] | 200 guest and Googlebot; self canonical; no noindex; FAQ and breadcrumb data; in sitemap | 5 Indexing delay possible | Submit via sitemap; inspect one page per cluster; expect staggered indexing. | No | P2 |
| `/gold-price-pakistan` | Unknown [N] | 200 guest and Googlebot; self canonical; no noindex; FAQ and breadcrumb data; in sitemap | 5 Indexing delay possible | Submit via sitemap; inspect one page per cluster; expect staggered indexing. | No | P2 |
| `/pakistan-external-debt` | Unknown [N] | 200 guest and Googlebot; self canonical; no noindex; FAQ and breadcrumb data; in sitemap | 5 Indexing delay possible | Submit via sitemap; inspect one page per cluster; expect staggered indexing. | No | P2 |
| `/pakistan-trade-deficit` | Unknown [N] | 200 guest and Googlebot; self canonical; no noindex; FAQ and breadcrumb data; in sitemap | 5 Indexing delay possible | Submit via sitemap; inspect one page per cluster; expect staggered indexing. | No | P2 |
| `/sar-to-pkr-exchange-rate` | Unknown [N] | 200 guest and Googlebot; self canonical; no noindex; FAQ and breadcrumb data; in sitemap | 4 Possible thin content | Keep indexed. Improve Pakistan-specific content; if "Crawled, currently not indexed" persists after 4 weeks, consolidate. | Content only | P2 |
| `/pakistan-fiscal-deficit` | Unknown [N] | 200 guest and Googlebot; self canonical; no noindex; FAQ and breadcrumb data; in sitemap | 5 Indexing delay possible | Submit via sitemap; inspect one page per cluster; expect staggered indexing. | No | P2 |
| `/pakistan-food-inflation` | Unknown [N] | 200 guest and Googlebot; self canonical; no noindex; FAQ and breadcrumb data; in sitemap | 5 Indexing delay possible | Submit via sitemap; inspect one page per cluster; expect staggered indexing. | No | P2 |
| `/fdi-in-pakistan` | Unknown [N] | 200 guest and Googlebot; self canonical; no noindex; FAQ and breadcrumb data; in sitemap | 5 Indexing delay possible | Submit via sitemap; inspect one page per cluster; expect staggered indexing. | No | P2 |
| `/eur-to-pkr-exchange-rate` | Unknown [N] | 200 guest and Googlebot; self canonical; no noindex; FAQ and breadcrumb data; in sitemap | 3/4 Duplicate or thin | Decide: merge into a PKR rates hub (301) or noindex until improved. Watch for "Duplicate, Google chose different canonical" or "Crawled, currently not indexed". | Yes, only if the owner chooses | P2 |
| `/gbp-to-pkr-exchange-rate` | Unknown [N] | 200 guest and Googlebot; self canonical; no noindex; FAQ and breadcrumb data; in sitemap | 3/4 Duplicate or thin | Decide: merge into a PKR rates hub (301) or noindex until improved. Watch for "Duplicate, Google chose different canonical" or "Crawled, currently not indexed". | Yes, only if the owner chooses | P2 |
| `/weekly-inflation-pakistan` | Unknown [N] | 200 guest and Googlebot; self canonical; no noindex; FAQ and breadcrumb data; in sitemap | 5 Indexing delay possible | Submit via sitemap; inspect one page per cluster; expect staggered indexing. | No | P2 |
| `/pakistan-core-inflation` | Unknown [N] | 200 guest and Googlebot; self canonical; no noindex; FAQ and breadcrumb data; in sitemap | 5 Indexing delay possible | Submit via sitemap; inspect one page per cluster; expect staggered indexing. | No | P2 |
| `/pakistan-wholesale-inflation` | Unknown [N] | 200 guest and Googlebot; self canonical; no noindex; FAQ and breadcrumb data; in sitemap | 5 Indexing delay possible | Submit via sitemap; inspect one page per cluster; expect staggered indexing. | No | P2 |
| `/pakistan-bank-reserves` | Unknown [N] | 200 guest and Googlebot; self canonical; no noindex; FAQ and breadcrumb data; in sitemap | 5 Indexing delay possible | Submit via sitemap; inspect one page per cluster; expect staggered indexing. | No | P2 |
| `/pakistan-money-supply` | Unknown [N] | 200 guest and Googlebot; self canonical; no noindex; FAQ and breadcrumb data; in sitemap | 5 Indexing delay possible | Submit via sitemap; inspect one page per cluster; expect staggered indexing. | No | P2 |
| `/pakistan-exports` | Unknown [N] | 200 guest and Googlebot; self canonical; no noindex; FAQ and breadcrumb data; in sitemap | 5 Indexing delay possible | Submit via sitemap; inspect one page per cluster; expect staggered indexing. | No | P2 |
| `/pakistan-imports` | Unknown [N] | 200 guest and Googlebot; self canonical; no noindex; FAQ and breadcrumb data; in sitemap | 5 Indexing delay possible | Submit via sitemap; inspect one page per cluster; expect staggered indexing. | No | P2 |
| `/pakistan-real-effective-exchange-rate` | Unknown [N] | 200 guest and Googlebot; self canonical; no noindex; FAQ and breadcrumb data; in sitemap | 5 Indexing delay possible | Submit via sitemap; inspect one page per cluster; expect staggered indexing. | No | P2 |
| `/pakistan-lsm-growth` | Unknown [N] | 200 guest and Googlebot; self canonical; no noindex; FAQ and breadcrumb data; in sitemap | 5 Indexing delay possible | Submit via sitemap; inspect one page per cluster; expect staggered indexing. | No | P2 |
| `/pakistan-private-credit-growth` | Unknown [N] | 200 guest and Googlebot; self canonical; no noindex; FAQ and breadcrumb data; in sitemap | 5 Indexing delay possible | Submit via sitemap; inspect one page per cluster; expect staggered indexing. | No | P2 |
| `/silver-price-pakistan` | Unknown [N] | 200 guest and Googlebot; self canonical; no noindex; FAQ and breadcrumb data; in sitemap | 4 Possible thin content | Keep indexed. Improve Pakistan-specific content; if "Crawled, currently not indexed" persists after 4 weeks, consolidate. | Content only | P2 |
| `/us-dollar-index` | Unknown [N] | 200 guest and Googlebot; self canonical; no noindex; FAQ and breadcrumb data; in sitemap | 4 Possible thin content | Keep indexed. Improve Pakistan-specific content; if "Crawled, currently not indexed" persists after 4 weeks, consolidate. | Content only | P2 |
| `/wti-crude-oil-price` | Unknown [N] | 200 guest and Googlebot; self canonical; no noindex; FAQ and breadcrumb data; in sitemap | 4 Possible thin content | Keep indexed. Improve Pakistan-specific content; if "Crawled, currently not indexed" persists after 4 weeks, consolidate. | Content only | P2 |
| `/brent-crude-oil-price` | Unknown [N] | 200 guest and Googlebot; self canonical; no noindex; FAQ and breadcrumb data; in sitemap | 4 Possible thin content | Keep indexed. Improve Pakistan-specific content; if "Crawled, currently not indexed" persists after 4 weeks, consolidate. | Content only | P2 |
| `/natural-gas-price` | Unknown [N] | 200 guest and Googlebot; self canonical; no noindex; FAQ and breadcrumb data; in sitemap | 3/4 Duplicate or thin | Decide: merge into a PKR rates hub (301) or noindex until improved. Watch for "Duplicate, Google chose different canonical" or "Crawled, currently not indexed". | Yes, only if the owner chooses | P2 |
| `/us-10-year-treasury-yield` | Unknown [N] | 200 guest and Googlebot; self canonical; no noindex; FAQ and breadcrumb data; in sitemap | 4 Possible thin content | Keep indexed. Improve Pakistan-specific content; if "Crawled, currently not indexed" persists after 4 weeks, consolidate. | Content only | P2 |
| `/fed-funds-rate` | Unknown [N] | 200 guest and Googlebot; self canonical; no noindex; FAQ and breadcrumb data; in sitemap | 4 Possible thin content | Keep indexed. Improve Pakistan-specific content; if "Crawled, currently not indexed" persists after 4 weeks, consolidate. | Content only | P2 |

### Other URL families

| Family | Index status | Reason | Action | Priority |
|---|---|---|---|---|
| `/home` | Unknown [N] (expected: alternate with canonical) | Duplicate of `/` by design | None | P3 |
| `/login`, `/signup`, `/forgot-password`, `/reset-password` | Expected "Excluded by noindex" | Intentional | None | P3 |
| Members pages (`/budget`, `/decision-support-lab`, `/economic-calendar`, `/academy`, …) | Expected "Page with redirect" | Default-deny: they need an account | None. See §7 for a decision on a public calendar | P3 |
| `/api/…`, `/auth/…` | Expected "Blocked by robots.txt" | Not content | None | P3 |
| Removed stock-market URLs | Expected "Not found (404)" | Removed by owner decision | None; do **not** redirect them to another page | P3 |
| Old consolidated URLs (`/spi-index-pakistan`, `/pakistan-economic-indicators`, `/pakistan-economic-dashboard`) | Expected "Page with redirect" | `301` consolidation | None | P3 |
| `/og/peic-share.png` | Image, not a page | Social card | None | P3 |

## 4. Owner checklist **[O]**

Do these in order. None needs code.

1. **Verify the property.** Search Console, Add property. A **Domain** property (verified by a DNS TXT record) covers `www`, non-`www`, `http` and `https` in one view. The repository contains no verification tag, so use DNS (or add a URL-prefix property with the HTML-file or DNS method).
2. **Submit the sitemap** only after you have checked the live site: Sitemaps, enter `sitemap.xml`, Submit. It should read "Success" with **43 discovered URLs**. A different number means something changed; tell me.
3. **Inspect four URLs** with URL Inspection, "Test live URL": `/`, `/overview`, `/inflation-rate-pakistan`, `/pakistan-interest-rate`. For each: "URL is available to Google", user-declared canonical equals Google-selected canonical, and "View tested page, HTML" shows the page text (not a skeleton). The landing page's server HTML contained an app header before the 2 Dec fix; it should now show only the marketing header.
4. **Do not request indexing for all 43.** Request it for the four above; let the sitemap handle the rest.
5. **After 7 days**, open Pages (Indexing). Note counts for Indexed, "Crawled, currently not indexed", "Discovered, currently not indexed", "Duplicate", "Alternate page with proper canonical tag", "Page with redirect", "Not found (404)". Send me the screenshot or the exported CSV (no personal data in it).
6. **After 14 days**, open Performance. Export: queries, pages, countries, devices, dates (16 months is not available yet; use what exists). Send the CSVs.
7. **Core Web Vitals and Mobile usability**: field data needs enough Chrome traffic; for a new site these reports may say "not enough data". That is normal.
8. **Also check:** Settings, Crawl stats (response codes, host status), and Security and Manual actions (should be empty).

## 5. What I will analyse once there is data **[R]**

- **High-impression, low-CTR queries** → rewrite that page's title and description (titles and descriptions already avoid "Live").
- **Queries at positions 8–20** → strengthen the page that already ranks (add the missing sub-topic) before creating a new page.
- **Pages with impressions but few clicks** → check the snippet and whether the page answers the query above the fold.
- **Country and device split** → whether Pakistan mobile is the main audience (expected, not measured).
- **Declining pages** → compare against data-freshness incidents (stale pages can lose trust signals).
- **Cannibalisation** → queries where two PEIC pages alternate (likely EUR/GBP/SAR, gold/silver, Brent/WTI).

No search volumes, ranking claims or traffic forecasts will be made without that data.

## 6. Technical observations that Search Console will not tell you **[V]**

- Public pages link to 62 distinct members-only URLs. Those links send a crawler to the `noindex` sign-in page. In the shared templates they are `nofollow`; I did not check every custom page. **Low risk** (they appear only as "Page with redirect"), but a visitor-facing "members" label is already shown on the template pages.
- The dataset-download links on the inflation and interest-rate pages return a JSON `401` to a guest; they are now `nofollow` and labelled "sign-in required" (released 2 Dec).
- The site footer's copyright year uses the current date at render time. For one 15-minute window around 1 January a cached page could disagree with the browser's year and trigger a hydration warning. Low priority; noted in the technical audit.

## 7. Decisions needed from you **[O]**

1. **EUR/GBP/SAR and Henry Hub**: merge into a single PKR exchange-rates hub (with `301` redirects) or leave them and `noindex` the thin ones. Keeping them as they are is the lowest-risk choice for now; the cost is possible "Crawled, not indexed" entries.
2. **A public economic calendar**: the calendar is the page most likely to earn repeat visits and links, and it is members-only. Making it public needs an access-policy change and its own review; **not changed here**.
3. **A public data-status page** (last successful update per source), for trust and for your own monitoring.
