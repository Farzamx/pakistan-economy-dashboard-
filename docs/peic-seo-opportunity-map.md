# PEIC SEO opportunity map

29 Nov 2026. **Every opportunity here is a qualitative hypothesis.**
- No search volumes, keyword difficulty, rankings or traffic were available, and none are estimated.
- "What answers today" comes from public web searches on 29 Nov 2026. A search tool's results are not Google's ranking for a Pakistani user; Search Console will replace these hypotheses with measured impressions.

**Evidence column:**
- **[S]** web search observation, 29 Nov;
- **[C]** crawl of the branch build (word counts from `docs/thin-pages-priority.md` and the 29 Nov crawl);
- **[P]** PEIC data holdings.

**Statuses:**
- **"Validated"** means only that PEIC holds the data and that the result page lacks the format. It does not mean demand was measured.
- **"Hypothesis"** means unverified.

**Priority:**
- **P1:** strong intent and strong PEIC data, page exists or is cheap;
- **P2:** good fit, more work;
- **P3:** later.

## Pillar 1: Pakistan economic indicators

| Keyword group | Intent | Audience | Existing route | Gap | Proposed | Priority | Internal links | Evidence | Status |
|---|---|---|---|---|---|---|---|---|---|
| pakistan inflation rate · CPI pakistan · inflation rate pakistan [month] | latest value + history | all | `/inflation-rate-pakistan` (7,995 words, rich) | none on depth. Title says "Live" for a monthly series; release-day explanation missing | monthly "CPI [month]: what changed" note linked from the page; title "Latest (monthly)" | **P1** | core / food / weekly SPI / policy rate | [S] PBS PDFs, Trading Economics, news answer today. [P] PBS CPI | validated |
| core inflation pakistan · NFNE | definition + value | analysts, students | `/pakistan-core-inflation` (template) | methodology (urban vs rural NFNE) thin | add the urban/rural explanation and SBP's use of it | P2 | inflation, policy rate | [C] | hypothesis |
| food inflation pakistan | latest | general | `/pakistan-food-inflation` (461 words) | thin; "updated" wording missing [C] | upgrade: contribution to headline, perishables | P2 | inflation, SPI | [C] | hypothesis |
| weekly inflation pakistan · SPI | weekly latest | general, journalists | `/weekly-inflation-pakistan` | consolidated with `/spi-index-pakistan` (301) [C] | weekly note; methodology (51 items, income quintiles) | P2 | CPI | [C] | validated |
| pakistan gdp growth · GDP growth rate pakistan [FY] | latest + history | students, analysts | `/gdp-growth-pakistan` | **data gap**: annual World Bank series only; no quarterly PBS national accounts [P] | add official provisional and final FY growth from PBS (needs a dataset decision) | P2 (blocked on data) | LSM, fiscal | [P] | hypothesis |
| LSM growth pakistan | latest | analysts | `/pakistan-lsm-growth` | thin | explain weights and revisions | P3 | GDP | [C] | hypothesis |
| pakistan macroeconomic indicators · pakistan economy dashboard | navigational, overview | all | `/overview` (1,212 words) | `/pakistan-economic-indicators` and `/pakistan-economic-dashboard` 301 to it [C] | keep one hub; add "what changed this week" | **P1** | all indicators | [C] | validated |
| pakistan economic outlook | analysis, forecasts | business, journalists | none | PEIC holds no forecasts | a dated public *summary of official outlooks* (SBP MPS, MoF monthly outlook) with links; never PEIC's own forecasts | P3 | overview, policy rate | [S] MoF publishes monthly economic updates | hypothesis |

## Pillar 2: Monetary policy, interest rates and government securities

| Keyword group | Intent | Audience | Existing route | Gap | Proposed | Priority | Internal links | Evidence | Status |
|---|---|---|---|---|---|---|---|---|---|
| pakistan interest rate · SBP policy rate · policy rate today · policy rate history | latest + history | analysts, business, general | `/pakistan-interest-rate` (7,335 words) | page weight 1.4 MB HTML [C]; decision-day explainer | MPC-day note ("why SBP moved to X%") with the decision date and MPS link | **P1** | KIBOR, T-bills, inflation, real rate | [S] SBP PR (26 Oct 2026: +50 bp to 12%) and news answer today. [P] policy series | validated |
| KIBOR today · KIBOR rates · 6 month KIBOR | latest fixing + history | business borrowers, analysts | `/pakistan-kibor-rates` (1,199 words; new) | methodology wording on the page [C] | "What is KIBOR and how is it set" explainer (public) | **P1** | interest rate, T-bills | [S] the search tool found no current KIBOR page; an old ProPakistani article answered | validated |
| T-bill rates · T-bill auction results · latest T-bill yield | latest auction | analysts, savers | `/pakistan-t-bill-rates` (new) | "updated" text missing [C]; auction-day note | fortnightly "auction result" note; how auctions work | **P1** | PIB, KIBOR, policy rate | [S] SBP auction PDF, Profit and Dawn articles answer | validated |
| PIB yields · bond yields pakistan · yield curve pakistan | latest + curve | analysts | `/pakistan-bond-yields` (4,537 words) | FAQ missing [C] | add FAQ; link the curve to the decision days | P2 | T-bills, policy rate | [C] | validated |
| real interest rate pakistan | concept + value | students, analysts | Overview cell; section on the interest-rate page | no standalone answer | an explainer with the live calculation (policy rate minus CPI), derived and labelled as such | P2 | inflation, policy | [P] | hypothesis |
| national savings rates · NSC profit rates | savers | general | none | not held by PEIC | **don't pursue** until there is an official dataset (avoid an unsourced page) | — | — | — | out of scope |

## Pillar 3: Public finance and government debt

| Keyword group | Intent | Audience | Existing route | Gap | Proposed | Priority | Internal links | Evidence | Status |
|---|---|---|---|---|---|---|---|---|---|
| pakistan public debt · government debt pakistan · debt to GDP pakistan | latest + definitions | journalists, students | `/pakistan-government-debt` (1,553 words; new) | **basis confusion**: federal vs general government, gross vs net | a "Which debt number is right?" explainer (definitions, MoF vs SBP) | **P1** | fiscal deficit, external debt | [S] the MoF Annual Debt Review PDF and news answer; sources state different bases | validated |
| pakistan fiscal deficit [FY] | latest | journalists, analysts | `/pakistan-fiscal-deficit` (template) | federal vs overall deficit; provisional vs final | upgrade with basis labels and FY table | **P1** | debt, budget | [S] reports differ (Rs3.31tr overall vs Rs4.763tr federal, both in coverage on 29 Nov) | validated |
| pakistan budget [FY] · where does tax money go | explainer | general, students | `/budget/*` (members-only) | not indexable | open 1–2 budget explainers after a content review | P2 | fiscal deficit, debt | [C] | hypothesis |
| pakistan external debt | latest | analysts | `/pakistan-external-debt` | template | upgrade: maturity, creditor mix if sourced | P3 | reserves, debt | [C] | hypothesis |

## Pillar 4: External sector and currency

| Keyword group | Intent | Audience | Existing route | Gap | Proposed | Priority | Internal links | Evidence | Status |
|---|---|---|---|---|---|---|---|---|---|
| USD to PKR · dollar rate pakistan · USD PKR history | latest + history | general, overseas Pakistanis | `/usd-pkr-exchange-rate` (template) | very crowded (banks, Wise/Revolut, news); "Live" from a market quote vs the SBP rate | **history and context angle**: interbank vs open market; SBP monthly average; drivers | P2 | reserves, remittances, current account | [S] Wise/Revolut and news "rates today" answer | validated |
| EUR/GBP/SAR to PKR | latest | overseas Pakistanis | 3 template pages (466–469 words) | thin | keep; add remittance context for SAR and GBP | P3 | remittances | [C] | hypothesis |
| pakistan foreign exchange reserves · SBP reserves this week | weekly latest | journalists, analysts | `/foreign-exchange-reserves-pakistan` | **stale pipeline risk** (net liquid reserves stale since 16 Nov) | weekly note once the pipeline is fixed; SBP vs banks vs total | **P1** (after the data fix) | import cover, current account | [P], cron evidence | validated |
| pakistan current account deficit [month/FY] | latest | analysts | `/current-account-deficit-pakistan` (497 words) | thinnest high-intent page | FY-to-date, 12-month sum, components | **P1** | trade, remittances | [C] | validated |
| pakistan remittances [month] | latest | general, overseas | `/pakistan-remittances` | thin | FY totals, top source countries (SBP publishes), Eid seasonality | **P1** | SAR, GBP, current account | [C] | validated |
| pakistan exports / imports / trade deficit | latest | business | 3 template pages | overlap 16% (exports vs imports) | make `/pakistan-trade-deficit` the hub | P2 | current account | [C] | validated |
| REER pakistan | concept + index | analysts | `/pakistan-real-effective-exchange-rate` | template | explainer: what REER > 100 means | P3 | USD/PKR | [C] | hypothesis |

## Pillar 5: Economic calendar

| Keyword group | Intent | Audience | Existing route | Gap | Proposed | Priority | Internal links | Evidence | Status |
|---|---|---|---|---|---|---|---|---|---|
| pakistan economic calendar · SBP monetary policy meeting dates · CPI release date pakistan | upcoming dates | journalists, analysts | `/economic-calendar` (**members-only**) | not indexable | **public read-only "upcoming releases" page**; alerts stay members-only | **P1** (needs an access decision) | every indicator's "next release" | [C] | validated (data exists) |
| next SBP meeting | single date | all | calendar | as above | the same page, with an anchor per series | P1 | policy rate | [C] | hypothesis |

## Pillar 6: Economic education

| Keyword group | Intent | Audience | Existing route | Gap | Proposed | Priority | Internal links | Evidence | Status |
|---|---|---|---|---|---|---|---|---|---|
| what is inflation / CPI vs SPI vs WPI | concept | students | Academy (members-only) | not indexable | 3–5 **public** explainers with live PEIC charts; the Academy stays the member path | P2 | indicator pages | [C] | hypothesis |
| how SBP controls inflation · policy rate explained | concept | students, general | Academy, workshops (members-only) | as above | public explainer | P2 | interest rate | [C] | hypothesis |
| inflation calculator pakistan · rupee value then vs now | tool | general, students | Decision Lab (members-only) | not indexable | a public inflation calculator based on the official CPI (Stage 1 proposal) | P2 | inflation | [S] thin third-party calculators answered in the Stage 1 audit | hypothesis |

## Technical items affecting every group

| Item | Status | Priority |
|---|---|---|
| Deploy the public tier (40 sitemap URLs) | built, not deployed | **P1** |
| Server-render the landing ticker values | verified defect | **P1** |
| Titles under about 60 characters; descriptions under about 155; replace "Live" with "Latest · monthly / weekly / daily" | 14 / 32 of 40 too long | P1 |
| `og:image` per page | missing on 40/40 | P2 |
| `/site-map` has no inbound link | orphan | P2 (link from the footer) |
| Unknown URLs → 404 instead of the login redirect | verified; policy decision | P2 |
| Public `/methodology`, `/about`, `/contact` | members-only | **P1** |
| `Dataset` JSON-LD on the pages with real tables and CSV (KIBOR, T-bills, debt, interest rate) | 3 pages have it | P2 |
| Search Console: verify, submit the sitemap, monitor indexing of the 40 URLs and the 404 of the removed page | owner | **P1** |
