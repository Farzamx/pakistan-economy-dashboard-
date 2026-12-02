# PEIC growth and marketing audit

2 Dec 2026. Production `www.pakeconintel.com` runs commit `61cc5cd`. This work is on branch `feat/seo-growth-engine` and is **not deployed**.

Written for: the project owner, to decide what to ship and what to do next.

Companion documents: [Search Console audit](peic-search-console-audit.md) · [Content and SEO audit](peic-content-seo-audit.md) · [Analytics and conversion audit](peic-analytics-conversion-audit.md) · [Technical quality audit](peic-technical-quality-audit.md) · [Data freshness action plan](peic-data-freshness-action-plan.md) · [30/60/90 roadmap](peic-growth-roadmap-30-60-90.md) · [Final report](peic-growth-phase-final-report.md).

Labels: **[V]** verified in this phase · **[L]** implemented locally, not deployed · **[R]** recommendation · **[O]** owner action · **[N]** not accessible or not tested.

No search volumes, rankings, traffic or conversion figures were available, and none are given.

## 1. Executive summary

PEIC is a working, honest and unusually transparent Pakistan economy dashboard, and since 2 Dec it is publicly crawlable (43 URLs). Its main gaps are not features. They are:

1. **Trust and explanation** on the 31 template indicator pages: 26 of them had no methodology or limitations, 28 of 43 pages did not say how to read a rise or a fall, and 42 of 43 pages carried no disclaimer **[V]**. These are fixed locally **[L]**.
2. **Honesty of wording**: indicator pages still called delayed market quotes "live" and the weekly SPI "real-time". Corrected locally, with a test that stops it returning **[L]**.
3. **Measurement**: nothing on the marketing pages (landing, About, Contact, Methodology) was measured, and the GA4 history-events setting still has to be switched off by the owner **[V][O]**. Marketing measurement and two privacy-safe events are built locally **[L]**.
4. **Data freshness**: the owner's laptop scheduler is the weak point; the weekly tasks lack the safeguards the SBP task already has **[V]**. A plan and a logging wrapper are ready; nothing was run or changed **[R][O]**.
5. **Discoverability is unknown**: the web search tool found no result for the domain, but that is weak evidence (it is not Google, and the pages became public on 2 Dec). Only Search Console can tell **[N][O]**.

None of these needs a new feature, a new paid service or hundreds of new pages.

## 2. Current marketing position **[V]**

| Element | State today |
|---|---|
| What the site is | An independent dashboard of Pakistan's key economic indicators with source, date and freshness shown on each figure |
| Public surface | 43 canonical URLs: landing, Overview, site map, 3 trust pages, 37 indicator pages. Everything else needs an account (default-deny) |
| Tools | Decision Support Lab, Budget, Comparisons, Calendar, Academy: members only |
| Brand assets | One social card (brand only, no data), consistent dark marketing theme, light app theme |
| Claims made | "Pakistan's economy, in numbers you can act on"; "built on data from SBP, PBS and the World Bank, with IMF references"; "free to use" |
| Social proof | None, and none should be invented |
| Contact | One mailbox (`feedback.peic@gmail.com`) and LinkedIn; the mailbox is **unconfirmed** [O] |
| Newsletter, sign-up funnel | Account sign-up exists; no newsletter (correctly: no consent and delivery design yet) |

## 3. Strengths and weaknesses

**Strengths [V]**
- Source and freshness are on the figure, not in a footnote: "as of 6 Nov · stale" on the landing ticker; badges on every indicator.
- A single Methodology page that matches the code (sources, dates, delays, revisions, limitations).
- Default-deny access control, removed stock-market scope, a 404 policy backed by a route inventory, and a privacy-first analytics wrapper.
- Six purpose-built indicator pages (interest rate, inflation, KIBOR, T-bills, bond yields, government debt) that are the most detailed pages on the site. (No comparison with other sites' depth was measured.)

**Weaknesses [V]**
- 25 of 43 pages were thin or missing context before this phase (grade C); 3 are near-duplicates (D).
- Several one-number pages (EUR, GBP, SAR) and a US benchmark page (Henry Hub) have little Pakistan-specific value.
- Data freshness depends on one laptop.
- No evidence of audience: no Search Console, no analytics reading was accessible.
- A pre-existing hydration error on `/` (diagnosed, fixed locally; see the technical audit).

## 4. Competitor and alternatives research

Sources: web searches on 2 Dec 2026 (the search tool is US-only and is not Google), with the pages the results pointed to. I did not test competitor sites in a browser, so UX comparisons below are limited to what their own descriptions state. **No claim of superiority is made.**

| Alternative | What it is (as described by its publisher or press) | Coverage and cadence | Cost | Where PEIC can differ |
|---|---|---|---|---|
| **SBP EasyData** (easydata.sbp.org.pk) | The State Bank's official data portal: "over 3.11 million data points on 24,487 time-series" | Very broad; official; API needs sign-in | Free | It is the source PEIC reads. PEIC adds plain-English explanation, cross-source context and freshness labels on top |
| **Pakistan Economy Dashboard** (Finance Division, launched 2 Oct 2024) | An official interactive platform for transparency and analysis; Finance Division describes it as real-time monitoring and dissemination; includes forecasts from a Finance Division model | Government-wide data | Free | Official and likely deeper on fiscal data. PEIC is independent and does not forecast |
| **EPBD Pakistan Economic Dashboard** (think-tank) | Free hub of 75 years of official statistics; says it does not estimate or fill in figures | Long history across many topics | Free | Long history; PEIC should not compete on archive depth |
| **ADB "Pakistan: By the Numbers"** | Short dashboard: GDP growth, per-capita GDP, inflation, current account, downloadable | Few headline indicators | Free | PEIC covers more indicators and daily-to-weekly series |
| **IMF national summary data page** | Pakistan's core macro data under the e-GDDS | Official, slow-moving | Free | Context source only |
| **Trading Economics** | Aggregator: "20 million indicators from 196 countries"; Pakistan indicator pages | Broad, global, fast; forecasts | Free pages, paid data and API | Appeared in the results for Pakistan inflation and interest-rate queries. PEIC's angle: Pakistan-first explanations, named official sources, no paywalled forecasts |
| **FocusEconomics, CEIC** | Paid consensus forecasts and databases | Institutional research | Paid | Not a comparable audience; different job |
| **Community dashboards** (university and personal projects) | One notes that it uses fallback sample data where needed | Small, static | Free | PEIC's stale, delayed and saved-figure labels are the differentiator in honesty |

**What can honestly be said:** PEIC is a free, independent, Pakistan-first reading layer over official sources, which names the source and freshness of every figure and explains it in plain English. **What cannot be said without evidence:** that it is more accurate, more complete, faster or more trusted than any of the above.

## 5. Positioning **[R]**

**Positioning statement (for the landing page and About):**

> PEIC (Pakistan Economic Intelligence Center) is an independent service that brings Pakistan's key economic figures (inflation, the policy rate, reserves, the rupee, debt, trade and commodity prices) into one place. It shows where each figure comes from and how current it is, and explains what it means in plain English. It points to the official source and does not replace it.

- **Who it serves:** households, small-business owners, students, journalists and analysts who need a number and its meaning, not a spreadsheet.
- **Problem:** official data is spread across several institutions in formats built for analysts; finance sites rarely say how fresh or how derived a figure is.
- **Why source transparency matters:** a figure with no date or origin cannot be trusted or cited.
- **Not claimed:** real-time data, institutional-grade research, comprehensive coverage, official status, forecasts.

The current landing line "Pakistan's economy, in numbers you can act on" suggests advice. **[R]** Keep it only if the disclaimer stays visible (now implemented), or soften it to "in numbers you can trace".

## 6. Organic growth opportunities (no volumes available)

Qualitative, from the search landscape and the page audit. Ranked by fit, not by traffic.

1. **Pakistan-first explanations of the figures people look up** (inflation, policy rate, reserves, USD/PKR, remittances, gold in rupees): intent is high and the six purpose-built pages already compete well on depth.
2. **"How to read it" and "what it means for you" blocks** on every indicator page (now added locally). Useful on their own; also the kind of content that earns snippets.
3. **Cluster hubs and internal links**: trade (exports, imports, trade balance), prices (CPI, core, food, WPI, SPI), external accounts (reserves, current account, remittances, REER), money (M2, credit, rates). Link within a cluster, not across 37 pages at random.
4. **Explainers for questions with no page yet**: IMF programmes and Pakistan's economy; how SBP sets the policy rate; what a current account deficit means. Three to five well-sourced explainers, not programmatic pages.
5. **Consolidation of thin pages**: a single PKR exchange-rates hub would serve EUR, GBP and SAR better than three one-number pages (owner decision).
6. **Freshness as a feature**: a public "data status" page showing the last successful update of each source (recommended; needs an access-policy decision).

## 7. Risks to growth

| Risk | Evidence | Effect |
|---|---|---|
| Stale core data after a missed ingestion | SBP daily series stale 28 Nov – 2 Dec | The landing page honestly shows "stale", which looks like neglect |
| Duplicate and thin pages | 3 grade D, 7 grade C | Google may consolidate or ignore them |
| Pre-existing hydration error on `/` | Reproduced on Production | Possible layout flash; no known ranking effect |
| Over-claiming | "live", "real-time", "act on" wording | Trust and, for finance topics, quality-rater risk |
| No audience data | No Search Console or analytics access | Decisions rest on technical evidence only |

## 8. What was changed in this phase

See the [final report](peic-growth-phase-final-report.md). In short **[L]**: indicator guidance and methodology on 31 pages, a public disclaimer on every public page, corrected "live/real-time" wording, marketing-page analytics with two fixed-label events, and a route-tree fix for the homepage hydration error. Nothing was deployed.
