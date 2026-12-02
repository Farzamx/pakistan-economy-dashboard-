# PEIC content and SEO audit

2 Dec 2026. Audited on the live Production site (commit `61cc5cd`, read-only requests); improvements are on branch `feat/seo-growth-engine`, **not deployed**.

Written for: the project owner and whoever writes or edits PEIC's pages.

Labels: **[V]** verified · **[L]** implemented locally, not deployed · **[R]** recommendation · **[O]** owner action · **[N]** not accessible or not tested.

## 1. Method and limits

- **What I measured [V]:** for each of the 43 public pages, the server HTML a crawler receives: visible text, headings, FAQ count, tables, internal links, structured data, and whether the text covers the indicator content standard (§3). Raw data: `peic-incident-s1-evidence\growth-phase\content_audit_prod.json`.
- **What I judged:** the grades (§4) combine those measurements with the earlier thin-page analysis (`docs/thin-pages-priority.md`, which measured own-content words and phrase overlap between pages) and a reading of sample pages. **I did not read every sentence of every page**; grades are a structured judgement, not a score from a tool.
- **Words** in the table include the site's own navigation text (about 350 words), so use them to compare pages, not as page-specific content.
- **Not available [N]:** search volumes, rankings, click data. Keyword work below is **qualitative**: it is built from intent and from what the search results showed for a handful of queries on 2 Dec 2026, not from measured demand.

## 2. Findings in one view

| Measure (43 public pages) | Before (live today) | After (local branch) |
|---|---|---|
| Says how to read a rise or a fall | 15 pages | all 31 template pages (+ the six custom pages already did in part) |
| Has a methodology or limitations block | 14 of 43 | all 31 template pages |
| Carries a disclaimer | 1 (Methodology) | all 43 (short form; full text on `/methodology#disclaimer`) |
| Links to the Methodology | 4 | 43 |
| Calls delayed or scheduled data "live" or "real-time" | 12 pages | 0 (source guard test) |
| Grades A / B / C / D | 6 / 9 / 25 / 3 | 7 / 26 / 7 / 3 |

("Before" counts come from the live crawl; the grade change comes from the content that was added, not from new data.) **Pages did not become longer data pages**; they became better explained and more honest. The remaining C and D pages need real data or a consolidation decision, not more boilerplate.

## 3. Indicator-page content standard

Every indicator page should answer these nine questions. The **(L)** column shows how the local branch now covers each.

| # | The page should explain | Source of the answer on the page | Status |
|---|---|---|---|
| 1 | What it measures (definition, unit) | Page's own explanation | Present on all pages [V] |
| 2 | Why it matters | "Why it matters" disclosure | Present on 34 of 37 indicator pages [V] |
| 3 | How it affects Pakistan | Same, plus the new reading guide | Reading guide added to all 31 template pages [L] |
| 4 | Who publishes it | "About the data": Source | Present [V] |
| 5 | How often it updates | "About the data": Frequency | Present [V] |
| 6 | Latest observation and date | "About the data": Latest observation, plus freshness badge | Present [V] |
| 7 | How to read an increase or decrease | New "How to read a rise or a fall" (higher / lower) | Added to all 31 template pages [L]; the 6 custom pages have their own |
| 8 | Important limitations | "Limitations" (page's own or profile) | All 31 template pages [L] |
| 9 | Related indicators | "Related pages" | Present [V] |

Added to every public page [L]: a link to the Methodology and the public disclaimer (§6). The registry is `src/lib/indicatorProfiles.ts`; the wording uses definitions and reading guidance only (no figures, dates or forecasts), matches the data layer and the Methodology page, and never calls a delayed quote live. A test fails if that changes.

## 4. Page-by-page audit (all 43)

Grades: **A** strong, useful and sufficiently differentiated · **B** good, needs improvement · **C** thin or missing important context · **D** duplicate, misleading or low-value. "Before" is the live site; "After" is the local branch. The flags show what the page was **missing before** (I = how to read, W = why it matters, L = limitations, M = methodology link, D = disclaimer; ✗ = missing, · = present).

| # | Page | Words* | FAQ | Tables | Before | After | Missing before (I W L M D) | Title / description chars | Action |
|---|---|---|---|---|---|---|---|---|---|
| 1 | `/overview` | 1468 | 4 | 1 | B | B | · ✗ ✗ ✗ ✗ | 66 / 185 | The flagship dashboard. Strong data coverage; the first screen needs one sentence on what the figures are and how current they are. |
| 2 | `/` | 633 | 0 | 0 | B | B | ✗ ✗ ✗ · ✗ | 92 / 161 | Hero, ticker and source strip are clear; the tape now shows stale and saved figures honestly. Add one line on what is free and what needs an account. |
| 3 | `/site-map` | 605 | 0 | 0 | B | B | ✗ ✗ ✗ ✗ ✗ | 48 / 95 | Utility page. Fine; keep it linked from the footer. |
| 4 | `/methodology` | 2117 | 0 | 1 | B | A | ✗ ✗ · · · | 51 / 149 | Rewritten on 2 Dec: hierarchy, dates, delays, revisions, limitations, disclaimer. Add an indicator-by-indicator source table later. |
| 5 | `/about` | 327 | 0 | 0 | B | B | ✗ ✗ ✗ · ✗ | 45 / 63 | Short and honest. Add what PEIC does not do (no advice, no forecasts). Contact mailbox is unconfirmed. |
| 6 | `/contact` | 68 | 0 | 0 | B | B | ✗ ✗ ✗ · ✗ | 47 / 66 | Thin by design (72 words). Keep a single mechanism; add expected reply handling only after the owner confirms the mailbox. |
| 7 | `/gdp-growth-pakistan` | 943 | 4 | 1 | B | B | · · · ✗ ✗ | 49 / 151 | Has analysis, methodology and limitations. Add quarterly versus annual and provisional versus final explanation. |
| 8 | `/inflation-rate-pakistan` | 10405 | 4 | 27 | A | A | · · · ✗ ✗ | 54 / 139 | Purpose-built, ledger-first; strongest page. Needs the 12-group import after each PBS release. |
| 9 | `/pakistan-interest-rate` | 12578 | 5 | 24 | A | A | · · · ✗ ✗ | 54 / 159 | Purpose-built, 12 sections, tables and charts; HTML 1.4 MB (81 KB Brotli). |
| 10 | `/usd-pkr-exchange-rate` | 987 | 5 | 1 | B | B | · · · ✗ ✗ | 45 / 107 | Highest-intent FX page. Add fiscal-year change table and a link to reserves and the REER; wording on the interbank rate corrected. |
| 11 | `/foreign-exchange-reserves-pakistan` | 1126 | 5 | 1 | C | B | ✗ · · ✗ ✗ | 48 / 139 | Longest template page; has analysis and limitations. Add an import-cover explainer. |
| 12 | `/current-account-deficit-pakistan` | 664 | 4 | 1 | C | B | ✗ · ✗ ✗ ✗ | 46 / 148 | Core balance-of-payments query, thin. Add rolling 12-month sum and fiscal-year-to-date once the series is verified. |
| 13 | `/pakistan-bond-yields` | 5567 | 5 | 7 | A | A | ✗ ✗ · ✗ ✗ | 49 / 144 | Yield-curve explorer; strong. |
| 14 | `/pakistan-kibor-rates` | 1430 | 5 | 2 | A | A | · · · ✗ ✗ | 51 / 140 | Purpose-built with fixed SBP archive; says when it was last read. |
| 15 | `/pakistan-t-bill-rates` | 1213 | 5 | 1 | A | A | · ✗ · ✗ ✗ | 55 / 140 | Purpose-built; every auction since 2004. |
| 16 | `/pakistan-government-debt` | 1766 | 5 | 2 | A | A | ✗ ✗ · ✗ ✗ | 61 / 147 | Quarterly stocks since 2009; definitions explained. |
| 17 | `/pakistan-remittances` | 691 | 4 | 1 | C | B | ✗ · ✗ ✗ ✗ | 45 / 129 | Very common query. Add fiscal-year totals and Eid seasonality from the SBP series. |
| 18 | `/gold-price-pakistan` | 1113 | 5 | 1 | C | B | ✗ · · ✗ ✗ | 44 / 138 | Very high consumer intent. Shares text with silver (29 % phrase overlap measured earlier); differentiate. Conversion is stated; local bullion rates differ. |
| 19 | `/pakistan-external-debt` | 784 | 4 | 1 | C | B | · · ✗ ✗ ✗ | 47 / 125 | Cross-link the government-debt page; avoid duplicating its numbers. |
| 20 | `/pakistan-trade-deficit` | 738 | 4 | 1 | C | B | ✗ · ✗ ✗ ✗ | 47 / 125 | Make it the hub for exports and imports (one table, both series). |
| 21 | `/sar-to-pkr-exchange-rate` | 739 | 4 | 0 | C | C | ✗ · ✗ ✗ ✗ | 44 / 139 | No history. Improve only together with remittances (confirm Saudi Arabia's share from SBP), otherwise treat as D. |
| 22 | `/pakistan-fiscal-deficit` | 892 | 4 | 1 | C | B | ✗ · · ✗ ✗ | 48 / 145 | Annual series; cross-link the debt page and budget explainers. |
| 23 | `/pakistan-food-inflation` | 1044 | 4 | 1 | C | B | · · ✗ ✗ ✗ | 48 / 131 | Add urban versus rural only if a source exists; link SPI and CPI. |
| 24 | `/fdi-in-pakistan` | 677 | 4 | 1 | C | B | ✗ · ✗ ✗ ✗ | 48 / 157 | Add fiscal-year totals and source-country split only if SBP publishes them in the series used. |
| 25 | `/eur-to-pkr-exchange-rate` | 658 | 4 | 0 | D | D | ✗ · ✗ ✗ ✗ | 44 / 132 | One number, no history, near-duplicate of GBP. Recommend a combined PKR rates hub (301) or noindex until improved. Owner decision. |
| 26 | `/gbp-to-pkr-exchange-rate` | 662 | 4 | 0 | D | D | ✗ · ✗ ✗ ✗ | 44 / 141 | As EUR. |
| 27 | `/weekly-inflation-pakistan` | 938 | 4 | 1 | C | B | ✗ · ✗ ✗ ✗ | 54 / 146 | The SPI consolidation target; add the item-level table if the spreadsheet is parsed. |
| 28 | `/pakistan-core-inflation` | 814 | 4 | 1 | C | B | ✗ · ✗ ✗ ✗ | 52 / 137 | Add core versus headline chart and link the real-rate section of the Interest Rate page. |
| 29 | `/pakistan-wholesale-inflation` | 768 | 4 | 1 | C | B | ✗ · ✗ ✗ ✗ | 44 / 141 | WPI versus CPI pass-through explainer. |
| 30 | `/pakistan-bank-reserves` | 697 | 3 | 1 | C | B | · · ✗ ✗ ✗ | 50 / 149 | Only a short series; explain SBP versus bank reserves with the reserves page. |
| 31 | `/pakistan-money-supply` | 945 | 4 | 1 | B | B | · · · ✗ ✗ | 48 / 135 | Weekly M2; link the M2 research dataset. |
| 32 | `/pakistan-exports` | 672 | 3 | 1 | C | B | ✗ · ✗ ✗ ✗ | 38 / 133 | Differentiate from imports: textile share and monthly YoY chart if sourced. |
| 33 | `/pakistan-imports` | 698 | 3 | 1 | C | B | ✗ · ✗ ✗ ✗ | 38 / 141 | Petroleum share and the link to the Brent page if sourced. |
| 34 | `/pakistan-real-effective-exchange-rate` | 800 | 4 | 1 | C | B | · · ✗ ✗ ✗ | 53 / 152 | Explain index base and over- or under-valuation carefully. |
| 35 | `/pakistan-lsm-growth` | 753 | 4 | 1 | C | B | ✗ · ✗ ✗ ✗ | 41 / 149 | Sector breakdown only if sourced. |
| 36 | `/pakistan-private-credit-growth` | 751 | 3 | 1 | C | B | ✗ · ✗ ✗ ✗ | 51 / 154 | Link to policy-rate transmission on the Interest Rate page. |
| 37 | `/silver-price-pakistan` | 1055 | 4 | 1 | C | C | ✗ · · ✗ ✗ | 46 / 148 | Differentiate from gold (industrial demand, per-tola price). |
| 38 | `/us-dollar-index` | 1124 | 5 | 1 | C | C | · · ✗ ✗ ✗ | 43 / 143 | Link DXY to the rupee and reserves. |
| 39 | `/wti-crude-oil-price` | 1004 | 4 | 1 | C | C | ✗ · ✗ ✗ ✗ | 41 / 138 | Overlaps Brent; keep indexed but differentiate or consolidate. |
| 40 | `/brent-crude-oil-price` | 984 | 4 | 1 | C | C | ✗ · ✗ ✗ ✗ | 43 / 128 | Make Brent the Pakistan-relevant oil page (import bill, petrol prices); point WTI at it. |
| 41 | `/natural-gas-price` | 988 | 4 | 1 | D | D | · · ✗ ✗ ✗ | 51 / 146 | US benchmark; thin Pakistan angle (LNG is largely oil-linked). Rewrite around LNG, or noindex until improved. Owner decision. |
| 42 | `/us-10-year-treasury-yield` | 1046 | 3 | 1 | C | C | · · ✗ ✗ ✗ | 47 / 140 | Weak Pakistan intent and crowded results; improve with an external-borrowing angle or move to D. |
| 43 | `/fed-funds-rate` | 1103 | 4 | 1 | C | C | ✗ · ✗ ✗ ✗ | 39 / 149 | Link to the SBP-Fed differential on the Interest Rate page. |

\* Words include the site's navigation text.

**Reading the grades honestly.** After the local changes most template pages are **B**, not **A**: they now explain themselves, but their data depth is modest (one headline figure, one chart, one table). Moving them to **A** needs verified extra data (fiscal-year totals, components, seasonality), which is not invented here and is listed per page in the Action column.

## 5. Keyword and content strategy (qualitative)

**Principles.** One page per search intent; no programmatic pages; improve the page that already exists before writing a new one; every claim traceable to a source. Primary and secondary keywords below are **candidate phrasings** drawn from the page topics and the search results seen on 2 Dec 2026; **none has measured volume**. Confirm with Search Console queries (see the Search Console audit) before investing.

| # | Cluster | Primary keyword | Secondary keywords | Intent | Target page | Content gap | Recommended title (≤ 60 chars) | Recommended meta description | Internal links | Priority |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Inflation and CPI | Pakistan inflation rate | Pakistan CPI; core inflation Pakistan; food inflation Pakistan; SPI weekly | Look up a figure, understand it | `/inflation-rate-pakistan` (hub); `/pakistan-core-inflation`, `/pakistan-food-inflation`, `/pakistan-wholesale-inflation`, `/weekly-inflation-pakistan` | The 12-group CPI breakdown is imported by hand and can lag; add "what changed this month" | Keep: "Pakistan Inflation Rate (CPI) — Latest Data & Analysis" (53) | Keep (current text is accurate) | Core, food, SPI, WPI, interest rate (real rate), Methodology | P1 |
| 2 | SBP policy rate | SBP policy rate | State Bank of Pakistan interest rate; Pakistan interest rate; KIBOR | Look up, history | `/pakistan-interest-rate`; `/pakistan-kibor-rates` | An explainer "how the SBP sets the policy rate" (new, sourced to SBP) | Keep (54) | Keep | KIBOR, T-bills, bond yields, inflation (real rate) | P1 |
| 3 | FX reserves | Pakistan foreign exchange reserves | SBP reserves; net liquid reserves; forex reserves Pakistan | Look up, judge adequacy | `/foreign-exchange-reserves-pakistan`; `/pakistan-bank-reserves` | Import-cover explainer; **data currently stale** (owner action) | Keep (48) | Keep | Current account, remittances, USD/PKR, external debt | P1 |
| 4 | USD/PKR | USD to PKR | Dollar rate in Pakistan; interbank rate; PKR exchange rate | Look up the rate | `/usd-pkr-exchange-rate` (hub for EUR, GBP, SAR) | Fiscal-year change table; interbank versus open-market explanation | Keep: "USD to PKR Exchange Rate Today — Rate & Trend" (46) | "Today's USD to PKR interbank rate (delayed market quote), the monthly-average trend, and what moves the rupee." **[L]** | Reserves, REER, remittances, gold | P1 |
| 5 | Public debt | Pakistan public debt | Pakistan debt to GDP; external debt Pakistan; domestic debt | Understand size and risk | `/pakistan-government-debt` (domestic and total); `/pakistan-external-debt` | Make the two pages complementary, not duplicates | Keep | Keep | Fiscal deficit, interest rate, current account | P2 |
| 6 | Fiscal deficit | Pakistan fiscal deficit | Budget deficit Pakistan | Understand | `/pakistan-fiscal-deficit` | Link budget explainers (members) | Keep | Keep | Debt, interest rate, GDP | P2 |
| 7 | Current account | Pakistan current account deficit | Balance of payments Pakistan; trade deficit | Look up, understand | `/current-account-deficit-pakistan` (hub); `/pakistan-trade-deficit`, `/pakistan-exports`, `/pakistan-imports` | Rolling 12-month sum and fiscal-year-to-date (thinnest page) | Keep (57) | Keep | Remittances, reserves, trade, oil | P1 |
| 8 | GDP and output | Pakistan GDP growth | Pakistan economy growth rate; LSM growth | Understand | `/gdp-growth-pakistan`; `/pakistan-lsm-growth` | Quarterly versus annual; provisional versus final | Keep | Keep | Inflation, interest rate, credit | P2 |
| 9 | Remittances | Pakistan remittances | Workers' remittances; SAR to PKR | Look up, understand | `/pakistan-remittances` | Fiscal-year totals; Eid seasonality (from the SBP series) | Keep | Keep | Current account, reserves, USD/PKR, SAR/PKR | P1 |
| 10 | T-bills and bonds | Pakistan T-bill rates | PIB yields; yield curve Pakistan; government bond yield Pakistan | Look up auction results; study the curve | `/pakistan-t-bill-rates` (auctions); `/pakistan-bond-yields` (curve explorer) | Keep the two distinct: auctions versus curve | Keep | Keep | Policy rate, KIBOR, debt | P2 |
| 11 | Gold in rupees | Gold price in Pakistan | Gold rate per tola; gold price today | Look up | `/gold-price-pakistan` | **Intent mismatch risk:** searchers often want local bullion-market (sarafa) rates; PEIC shows the international price converted to rupees | "Gold Price in Pakistan: International Price in PKR" (49) **[L]** | "The international gold price converted to rupees per gram and tola at the latest USD/PKR rate (delayed quote). Not a local sarafa rate." **[L]** | USD/PKR, silver, DXY | P1 |
| 12 | Silver in rupees | Silver price in Pakistan | Silver rate per tola | Look up | `/silver-price-pakistan` | Same mismatch; differentiate from gold | "Silver Price in Pakistan: International Price in PKR" (51) **[L]** | As gold | Gold, USD/PKR | P2 |
| 13 | Oil | Brent crude oil price | Oil price Pakistan; WTI price | Understand import-bill impact | `/brent-crude-oil-price`; `/wti-crude-oil-price` | Make Brent the Pakistan page; link to the import bill | Keep | Keep | Imports, current account, inflation | P2 |
| 14 | Economic calendar | Pakistan economic calendar | SBP monetary policy meeting dates; PBS release dates | Plan around releases | **No public page** (calendar is members-only) | A public calendar is the most link-worthy page PEIC could offer [O] | n/a | n/a | Policy rate, inflation | P2 |
| 15 | IMF programmes | IMF programme Pakistan | IMF Pakistan review; Extended Fund Facility Pakistan | Understand | **No page** | One sourced explainer built from IMF primary documents | n/a | n/a | Reserves, debt, fiscal deficit | P2 |
| 16 | Policy explainers | Monetary policy Pakistan | Fiscal policy Pakistan | Learn | Academy (members) | A public, short "How Pakistan's monetary policy works" | n/a | n/a | Policy rate, inflation | P3 |

Notes: titles above marked **[L]** are implemented locally; "Keep" means the current title was reviewed and is accurate. Pairs that could compete (EUR/GBP/SAR; WTI/Brent; gold/silver) are kept distinct by the Action column rather than by new pages.

**What not to do:** create a page per currency pair or per commodity variant, a page per indicator-and-province combination, or any page that restates the same figure under another name.

## 6. Public disclaimer **[L]**

Short form (every public page, foot of page, links to the full statement):

> PEIC provides economic information for general and educational purposes. It is not personalised financial, investment, tax or legal advice. Figures come from the sources named on each page and may be delayed, revised or unavailable; indicators PEIC calculates can differ from official published figures. PEIC is an independent service, not affiliated with or endorsed by the State Bank of Pakistan, the Pakistan Bureau of Statistics, the Finance Division, the IMF, the World Bank or any other institution it names.

Full form: `/methodology#disclaimer`. The wording claims no legal approval, licence or partnership. **It has not been reviewed by a lawyer**; if PEIC grows or handles money-related decisions for users, get legal review of the text **[O]**.

## 7. Wording corrections **[L]**

Found by scanning every live page for "live", "real-time" and stock terms:

- "Live" on commodity and exchange-rate pages (for example "converted at the live USD/PKR rate", "the live price updates throughout the day") → "latest" and "a delayed quote that refreshes through the day".
- "The earliest real-time signal" on the SPI page → "the earliest weekly signal".
- "Live data is temporarily unavailable" fallbacks → "Data is temporarily unavailable".
- "Open the full live dashboard" in three languages → "Open the full dashboard".
- No stock-market term appears on any live page; the only matches were generic uses of "stock" (stock of debt, stock of reserves) and "equity stakes" in the FDI explanation.

A source test now fails if a public indicator page or shared template contains a positive "live" or "real-time" claim.

## 8. Highest-impact content work, in order **[R]**

1. Add verified fiscal-year totals and components to current account, remittances, exports/imports/trade, FDI (needs the SBP series checked, not invented).
2. Decide on EUR/GBP/SAR and Henry Hub (merge, noindex or enrich).
3. Differentiate gold from silver and Brent from WTI.
4. Write two sourced explainers: "How the SBP sets the policy rate" and "IMF programmes and Pakistan's economy".
5. Consider a public economic calendar and a public data-status page (access-policy decisions).

**Success measures** (once Search Console data exists): share of the 43 URLs indexed; impressions and clicks per cluster page; CTR on the pages whose titles changed; average position for the cluster's top three queries; and, from analytics, the share of sessions that open a second indicator page.
