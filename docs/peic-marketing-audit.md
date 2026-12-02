# PEIC marketing and growth audit

29 Nov 2026. Branch `feat/seo-growth-engine` at the release commit `56cdb35` (not deployed). Production `www.pakeconintel.com` runs `main` (`83b5d50`).

**Companion documents:** [SEO opportunity map](peic-seo-opportunity-map.md) · [Content growth strategy](peic-content-growth-strategy.md) · [Growth roadmap](peic-growth-roadmap.md) · [Analytics measurement plan](peic-analytics-measurement-plan.md).

**Evidence labels used throughout:**
- **[V] Verified:** measured or observed in this audit.
- **[E] Evidence-based conclusion.**
- **[H] Hypothesis:** plausible, not measured.
- **[R] Recommendation.**

**No search volumes, rankings, traffic, conversion rates or competitor metrics were available, and none are given.** No Google Search Console or GA4 data was accessible; §10 lists what is needed.

**How the evidence was gathered:**
- **Read-only public GETs of Production.**
- **A crawl of the 40 sitemap URLs** of a production build of the branch, connected to staging.
- **A local browser lab:** desktop 1440 px and mobile 390 px.
- **Repository code and documents.**
- **Public web search (29 Nov)** for the competitor landscape and what currently answers the core queries.

Raw outputs are in `C:\Users\farza\peic-incident-s1-evidence\marketing-audit\`.

---

## 1. Executive summary

PEIC's product is stronger than its marketing surface.

**What it already does well:**
- It already does what the search results for Pakistan's core economic questions lack: the **latest official figure with its source, its date and an explanation**, on one page. The answers there today are mostly official PDFs, news articles that go out of date, or international aggregators. [E]
- The flagship pages (Inflation, Interest Rates, Bond Yields, Government Debt) are deep, sourced and current.

**Three problems hold growth back:**
1. **Search engines can't see almost anything today.** [V]
   - Production's sitemap lists **2 URLs**.
   - Every indicator page answers Googlebot with **307 → /login**.
   - The branch fixes this for 40 public pages, but it isn't deployed, so until it is, PEIC has almost no organic surface.
2. **Credibility leaks on the most visible surfaces.** [V]
   - **The landing page ticker sends zeros in its HTML:** "SBP Policy Rate 0.00%", "CPI 0.0%", "PKR/USD 0.00". It counts up from 0 in the browser, so crawlers, link previews and readers without JavaScript see the zeros.
   - **The trust pages are invisible to visitors:** the landing page's "How we calculate it", "Methodology" and "About" links send them to a login wall.
   - **Three data imports have been stale since 6–16 Nov.**
3. **The features that create return visits are members-only and unmeasured.** [V]
   - Members-only: the economic calendar, Macro Intelligence, the Academy and the comparisons.
   - Not measured: no analytics event covers search, the calendar, source links or CTAs.

**Best opportunities:** deploy the public tier (already built); fix the credibility leaks (small); upgrade about ten high-intent template pages; publish release-driven explainers on a sustainable cadence. All of this is [R], prioritised in the [roadmap](peic-growth-roadmap.md).

## 2. Positioning

**What PEIC solves.** [E]
- Pakistan's economic numbers are scattered: SBP EasyData, SBP PDFs, PBS press-release PDFs, Ministry of Finance reports, news.
- They are often only available as PDFs and are inconsistently dated.
- **PEIC puts them in one place, with the source, the observation date, a freshness state and an explanation.**

**Claims checked against the product:**

| Claim on the landing page | Reality | Verdict |
|---|---|---|
| "Pakistan's economy, in numbers you can act on" | strong data and explanations; "act on" leans toward advice, and PEIC offers no advice | [R] reword to an understanding/decision-support frame |
| "tracked from source data" | true: every public page names its source (39/40; the HTML site map is the exception) [V] | keep |
| "Built on data from SBP, PBS, IMF and the World Bank" | IMF is "referenced for context, not a live feed" (PEIC's own data-sources list) [V] | [R] say "SBP, PBS, the Ministry of Finance and the World Bank; IMF figures are cited, not live" |
| "Free to use" | the core indicator pages become free and public with this release; tools are members-only (free sign-up) | accurate after deploy; [R] say "free indicator pages; free sign-up for tools" |

**Positioning directions considered:**

| Option | Fit |
|---|---|
| "Pakistan economic intelligence in one place" | true but generic; "intelligence" is the brand name, so it adds nothing |
| "A central source for Pakistan's macroeconomic indicators" | accurate but undifferentiated; SBP EasyData *is* the central source |
| "Understand Pakistan's economy through data, context and analysis" | matches the product best (data plus explanation), but leaves out recency and sourcing, the main differentiators |

**[R] Recommended positioning statement:**
> For people who need to know where Pakistan's economy stands, PEIC is the up-to-date, source-labelled home for Pakistan's official economic numbers. Every figure shows where it comes from, when it was published and what it means, in plain language, in English and Urdu.

**[R] Value proposition (one line):** *The latest official number, its history and what it means, in one place.*

**[R] Proof points to show on the page:** the source and date on every figure, freshness badges, a public methodology page, and a release calendar.

## 3. Target audiences

| Audience | Need | PEIC fit today | Recommendation |
|---|---|---|---|
| **Analysts, journalists and finance or business professionals** | a correct, current, citable number fast, plus context | **Strong**: latest values, dates, sources, history, CSV on the flagship pages | **Primary** |
| University students (economics, finance, business) | understand concepts and find data for coursework | **Strong** (Academy, workshops, explainers), but most of it is members-only | **Secondary**: reach them through public explainers; the Academy is the reason to sign up |
| General readers and overseas Pakistanis | "what's the rupee/inflation/remittance doing?" | **Medium**: FX, remittance and inflation pages fit; much competition from banks and FX sites | **Secondary**, through 4–5 specific pages (USD/PKR history, remittances, inflation, gold) |
| Researchers | long series, downloads, methodology | **Medium**: downloads are members-only; methodology gated | **Tertiary**, until downloads and methodology are reachable |
| Businesses and decision-makers | outlook, rates, costs | **Medium**: rates, KIBOR, inflation; no forecasts | **Tertiary**: serve them through the primary audience's pages |
| Investors needing macro context | rates, FX, inflation | **Medium**, within macro scope only (no market data) | Served by the primary pages; **not a separate target**, and no stock-market content |

**Why the primary.** [E] The primary audience's queries match PEIC's strongest assets: the latest figure with source and date, and history. They are also the people most likely to cite and link to a source, which builds authority. Students are the largest group, but the deepest student content is gated. Public explainers can reach them without opening the Academy.

## 4. Technical SEO

**Live Production (29 Nov):** [V]
- `robots.txt` allows everything.
- The sitemap lists 2 URLs (`/`, `/overview`).
- `/inflation-rate-pakistan`, `/pakistan-interest-rate` and `/usd-pkr-exchange-rate` answer Googlebot with **307 → `/login`**, and so does any unknown URL.

**Branch build:** the 40 sitemap URLs were crawled as Googlebot. [V]

| Check | Result |
|---|---|
| Status | 40/40 return 200; `robots.txt` disallows `/api/`, `/auth/` |
| Titles | unique (0 duplicates). **14/40 longer than 60 characters**; the template suffix "— Live Data & Analysis / Live Rate & Trend, Pakistan Context" repeats across pages |
| Descriptions | unique; **32/40 longer than 160 characters** (truncated in results) |
| Canonical | present and self-referencing on 40/40 |
| Robots meta | `index, follow` on all |
| Open Graph / Twitter | `og:title` and `twitter:card` on all; **`og:image` missing on all 40**, so shared links show no image |
| JSON-LD | `WebSite` 40, `FAQPage` 38, `BreadcrumbList` 38, `Dataset` 3; none invalid |
| H1 | exactly one on every page |
| Images | 0 `<img>` (charts are SVG/canvas), so there are no alt-text gaps; chart accessibility relies on the "view as table" toggles that exist on the template pages |
| Internal links | median 52 per page. Two sitemap URLs have no inbound link from other public pages: `/` (normal) and **`/site-map` (orphan)** |
| Redirects | the consolidations work: `/pakistan-economic-indicators` → 301 `/overview`; `/spi-index-pakistan` → 301 `/weekly-inflation-pakistan`; trailing slash → 308 |
| Removed stock-market page | `/pakistan-stock-market` → **404** (correct) |
| **Unknown URL** | `/this-page-does-not-exist` → **307 → /login**. Mistyped or old links, and anything Google probes, look like a login page, not a 404. **[R]** answer 404 for paths that match no route. This is a security-sensitive policy change: discuss before implementing. |
| Language | `lang="en"` everywhere; the Urdu and Roman Urdu interface exists in-app but **no Urdu page is indexable** |
| Page weight (HTML) | median 89 KB; `/pakistan-interest-rate` **1,416 KB**, `/inflation-rate-pakistan` 666 KB, `/pakistan-bond-yields` 519 KB (see `docs/interest-rate-page-performance.md`) |
| Lab performance (local, mobile viewport, no CDN, no throttling: **indicative only, not field data**) | LCP 0.23–2.0 s; **CLS 0** on all 8 pages; uncompressed JavaScript **1.8–2.6 MB** per page; `/inflation-rate-pakistan` has 6,855 DOM nodes |
| Field Core Web Vitals | **not measured.** Needs Search Console's CWV report, or CrUX once there is traffic |

**Members-only, so outside the index by design:** `/about`, `/methodology`, `/contact`, `/economic-calendar`, `/academy`, `/macro-intelligence`, `/comparisons`, `/budget`, the Decision Lab. [V]

**Of these, `/methodology` and `/about` are trust pages that the public landing page links to.** [V] They should be public (see §7). The calendar and explainers are the strongest return-visit and link-earning content (§8).

## 5. Keyword opportunities (summary)

All opportunities are **qualitative hypotheses**: no volume data. See the [SEO opportunity map](peic-seo-opportunity-map.md).

**What answers these queries today** (web search, 29 Nov): [V]
- **Inflation:** PBS press-release PDFs, Trading Economics, news (Dawn, ProPakistani, Business Recorder).
- **Policy rate:** SBP PDFs and news.
- **T-bill yields:** SBP's auction PDF and news (Profit, Dawn).
- **FX history:** Wise and Revolut converters, news "rates today" posts.
- **Public debt:** the Ministry of Finance's Annual Debt Review PDF and news.

The recurring gap is **a current, sourced, dated HTML page with history**. That is PEIC's format. [E]

## 6. Content

| Finding | Evidence |
|---|---|
| Depth is very uneven | Flagship pages run 4,537–7,995 words (Inflation, Interest Rates, Bond Yields); 32 template pages run about 420–680 words (`docs/thin-pages-priority.md`; median 634 across all public pages) [V] |
| Overlap is low | the largest shared 5-word-phrase overlap is 29% (gold vs silver); most pages are under 10% [V] |
| FAQ blocks | on 36/40 public pages [V] |
| Methodology on the page | only **6/40** public pages explain how the figure is calculated or compiled [V] |
| Educational content | Academy lessons, workshops and comparisons exist but are members-only, so none of it earns search traffic or links [V] |
| Freshness | the flagship pages are current. **Three ingestion pipelines are stale** (§11), and stale/delayed badges show on the affected figures [V] |
| Original analysis | Macro Intelligence produces dated, data-derived summaries (members-only) [V]. Making a short weekly summary public is a strong content asset [R] |

See the [content strategy](peic-content-growth-strategy.md) for the pillar plan.

## 7. Trust and source transparency

| Element | State | Evidence |
|---|---|---|
| Source on each figure | yes: source label beside the value (e.g. "SBP EasyData (fallback)"), plus a source line under charts | [V] screenshots |
| Observation date | yes ("31 May 2026", "as of 20 Nov") | [V] |
| Freshness state | yes: "Stale", "Delayed" badges; "Static snapshot captured …" | [V] |
| Official vs derived | partly: some cells say "computed" (e.g. gold per tola) or "Policy rate minus CPI"; no consistent marker | [V] |
| Methodology | a full methodology page exists, but it is **members-only**, and only 6/40 public pages explain the calculation | [V] |
| Revisions | not explained on the template pages (PBS and SBP revise some series) | [E] |
| Disclaimer | **none of the 40 public pages** carries a not-advice statement. The Decision Lab's Recommended Allocation now does. | [V] |
| Landing ticker | **server HTML shows 0 for every value** (count-up animation starts at 0) | [V] `LiveIndicatorTape.tsx` `useState(animate ? 0 : cell.value)`; live Production HTML |
| Landing claims | "IMF" listed as a data source although it is not a live feed | [V] |

**[R] A source-transparency standard** (apply to every published figure). Each figure should show:
- **Value, unit and basis:** for example "% YoY", "PKR per USD, interbank close", "USD billion, end of period".
- **Source**, named exactly: "PBS, CPI press release", "SBP EasyData series TS_GP_…".
- **Observation period and publication date** (two different things).
- **Last checked by PEIC:** when the page last fetched the data.
- **Type:** official / derived (formula shown) / estimate / saved fallback.
- **One link** to the official source.
- **A methodology link** (public).

## 8. User experience and conversion

**Journey today (after deploy):** Google → indicator page → (related links, 52 per page median) → Overview → "Log in" for tools.

| Finding | Evidence | [R] |
|---|---|---|
| The landing page has two strong CTAs ("Open the platform", "How we calculate it"), but **the second hits a login wall** | [V] probe: `/methodology` → 307 /login | make `/methodology` and `/about` public |
| Two visual identities: a dark, high-contrast marketing landing page vs the light, slate-blue app | [V] screenshots `brand_landing_desktop.png`, `brand_overview_desktop.png` | §12 |
| Mobile indicator page reads well: value, source, freshness, chart, "view as table" | [V] `brand_template_mobile.png` | keep as the template standard |
| No feedback route for guests: contact is members-only and is a `mailto:` link | [V] | public `/contact` or a feedback link in the footer |
| The calendar, the reason to return, is members-only | [V] | public read-only "upcoming releases" page; subscriptions stay members-only |
| No share affordance or image | [V] `og:image` missing everywhere | per-indicator OG images (static first) |
| Site search exists in the header, but its use isn't measured | [V] | `search` events (§10) |

**What PEIC should want visitors to do,** in order: read an indicator → check the next release date → come back after the release → sign up for tools (Decision Lab, downloads, alerts). No pop-ups and no interstitials. [R]

## 9. Analytics

Detail in the [measurement plan](peic-analytics-measurement-plan.md). [V]

**Production (`main`):**
- GA4 loads through `@next/third-parties`.
- Only the first page load is sent by code. In-app navigations are counted only by GA4's "page changes based on browser history events" enhanced-measurement setting.
- Full URLs, including query strings, reach GA (fixed on the branch).

**Branch:**
- A privacy wrapper sends origin + path only, plus a manual `page_view` on every route change.
- Six allow-listed custom events: `csv_download`, `dataset_download`, `chart_interaction`, `calculator_use`, `calculator_complete`, `internal_nav`.
- **Missing:** search, calendar, outbound source links, CTAs, share.

**Neither version:**
- has a consent banner or consent mode;
- has a Search Console verification tag in code (it may be verified by DNS; the owner must confirm).

**GA4 setting decision:** keep "Page changes based on browser history events" **ON while `main` is live**. Turn it **OFF on the day this branch is deployed**: the branch sends its own route-change page views, so leaving it on double-counts.

## 10. Evidence needed for a performance analysis

- **Search Console:**
  - property access;
  - Performance export (queries, pages, CTR, position, 16 months);
  - Page indexing report;
  - Core Web Vitals report.
- **GA4:**
  - property access, or exports of acquisition (default channel group), landing pages, engaged sessions and returning users;
  - after the deploy, the custom events.
- **Vercel Web Analytics or Speed Insights,** if enabled. Not queried in this audit: not authorised.
- **Subscriber and signup counts,** aggregate only, owner-provided.

## 11. Competitors and positioning

Public evidence, 29 Nov 2026. No traffic or usage figures are claimed.

| Competitor | Type | Strength | Gap PEIC can fill |
|---|---|---|---|
| **SBP EasyData** ([easydata.sbp.org.pk](https://easydata.sbp.org.pk/)) | official portal | authoritative; very large (the portal reports 24,487 time series); free | a portal, not explanations; hard for non-specialists; no narrative or release context |
| **PBS** ([NSDP](https://www.pbs.gov.pk/nsdp/); CPI press releases, e.g. [Sept 2026 PDF](https://www.pbs.gov.pk/wp-content/uploads/2020/07/Press-Release-September-2026.pdf)) | official | primary CPI, trade and national accounts | PDFs; no history view or explanation |
| **Ministry of Finance** ([Annual Debt Review FY26](https://finance.gov.pk/dpco/Annual_Debt_Review_FY26.pdf)) | official | primary debt and fiscal data | PDFs; basis differences (federal vs general government) confuse readers |
| **Trading Economics** ([Pakistan indicators](https://tradingeconomics.com/pakistan/indicators)) | international aggregator | breadth, ranks on many data queries | generic, not Pakistan-specific explanation; a search snippet showed a dated snapshot |
| **ADB data** ([Pakistan by the Numbers](https://data.adb.org/dashboard/pakistan-numbers), [ARIC](https://aric.adb.org/pakistan/data)) | multilateral | cross-country comparisons | low frequency; not release-driven |
| **FocusEconomics** ([Pakistan](https://www.focus-economics.com/online-store/products/single-country-reports/pakistan-consensus-forecast-report)) | commercial | consensus forecasts | paid |
| **EPBD "Pakistan Economic Dashboard"** (launch coverage: [TechJuice](https://techjuice.pk/epbd-launches-free-pakistan-economic-dashboard-with-75-years-of-data), [Bloom Pakistan](https://bloompakistan.com/75-years-of-pakistans-economic-data-now-just-a-click-away/)) | think-tank dashboard, free | reported: 75+ years, 10 areas, official sources only, flags methodology breaks | **the closest new competitor.** Per coverage, a long-history research tool; PEIC's differentiation is *current* values, release timing and explanation. (Dashboard not opened; details from press coverage.) |
| **News** (Dawn, Business Recorder, Profit, ProPakistani, Express Tribune) | media | speed; rank on "latest" queries | articles are snapshots that date quickly; no history in one place |
| **FX converters** (Wise, Revolut) | commercial | own "USD to PKR" and history queries | no SBP or interbank context, no macro explanation |
| **Community dashboards** (e.g. QAU's [Pakistan Economic Observatory](https://zahid.quarto.pub/pakistan-economy-overview/), independent GitHub dashboards) | academic or hobby | free; clear visuals | irregular updates; some use sample data |

**[E] Where PEIC can win:**
- the **"what is the latest figure and what does it mean"** query;
- **release-driven explanation** (the day CPI or a policy decision lands);
- **trilingual explanation;**
- **one place for rates (policy, KIBOR, T-bills, PIBs).**

**Where it shouldn't fight:** generic currency conversion, and the long-history research archive (EPBD, SBP).

## 12. Brand and visual consistency

| Area | Finding | [R] |
|---|---|---|
| Identity | Marketing landing page: dark navy/black, large display grotesque, violet CTA, glowing particles. App: light slate, blue accents, mono figures. They read as two products. [V] | Keep the dark hero if you prefer it, but bring the app's accent colour and figure styling into the landing page (and vice versa for the CTA), so one system carries over. |
| Figures | Monospaced tabular figures with units and dates are consistent and professional in the app [V] | standard for every surface |
| Freshness badges | "Stale", "Delayed" are clear [V]. The marketing ticker has none | add the badge to the ticker |
| Charts | Clean line charts with source lines and table toggles [V]; the interest-rate pages use richer analytical charts | make the template chart's source line a link |
| Languages | Interface translations exist (en/ur/rm); the leftover "equities" copy was found and fixed this week; public SEO pages are English-only [V] | Urdu pages are a later, deliberate decision (§13) |
| Footer credit | "Developed by Farzam Arif" floats over content on mobile and desktop [V] | move it into the footer so it doesn't cover content |

## 13. Distribution (summary)

Details in the [content strategy](peic-content-growth-strategy.md).

| Channel | Priority | Why |
|---|---|---|
| Search (after the public deploy) | 1 | durable; matches the primary audience's queries |
| LinkedIn, one post per release (CPI, policy rate, reserves, debt) | 2 | primary audience; low cost; every post links to the dated page |
| Direct outreach to economics/finance faculty and student societies (Academy, explainers) | 3 | the secondary audience; earns `.edu.pk` links |
| Journalists: a "how to cite PEIC" page and dated chart images | 3 | links and credibility |
| X / Twitter, WhatsApp channels | 4 | reach; low effort if reusing LinkedIn assets |
| Newsletter | later | needs a product decision (an e-mail system exists for the calendar; reuse needs approval) |

**Rules for every channel:**
- every claim links to a dated page and names the official source;
- no forecasts dressed as facts, no sensational headlines;
- no fake accounts or bought engagement.

## 14. Product-led growth (not implemented here)

| Idea | Size | Note |
|---|---|---|
| Server-render the real ticker values (animate from the real value) | **Quick win** | verified credibility fix |
| Public `/methodology`, `/about`, `/contact` | **Quick win** | policy allow-list change plus review |
| Static OG image per indicator (title + "PEIC") | Quick win | shareability |
| Public read-only "upcoming releases" page | Medium | calendar data exists; subscriptions stay members-only |
| Public weekly economic summary (from Macro Intelligence) | Medium | an original-content engine |
| Downloadable chart image with source and date stamped | Medium | for journalists and students |
| "What changed since your last visit" on indicator pages | Medium | uses existing history |
| Indicator watchlist (members) | Larger | needs a product decision |
| Release reminders (members, opt-in) | Larger | e-mail infrastructure exists; needs a product and privacy decision |
| Urdu public pages for the top 5 indicators | Larger | translation quality and an `hreflang` setup |

## 15. Risk register

| # | Risk | Severity | Impact | Evidence | Owner action |
|---|---|---|---|---|---|
| 1 | **Landing ticker shows 0.00 in its HTML** | High | snippets and link previews show wrong numbers | [V] | code fix (Phase 1) |
| 2 | **Stale ingestion:** `fred-monthly-ingestion`, `netliquidreserves-ingestion` stale since 16 Nov; `pbs-cpi-groups-ingestion` since 6 Nov | High (operational) | stale badges, outdated figures on public pages | [V] Production `cron_run_log` (read-only, 29 Nov) | investigate separately; **not touched in this audit** |
| 3 | Production not indexable (2 URLs) until the branch deploys | High | no organic growth | [V] | deploy decision |
| 4 | Unknown URLs redirect to `/login` | Medium | soft-404s, crawl waste, confusing for mistyped links | [V] | policy review |
| 5 | Trust pages members-only | Medium | weaker trust for search engines and first-time visitors | [V] | allow-list `/methodology`, `/about`, `/contact` |
| 6 | Long titles and descriptions (14 and 32 of 40) | Low–Medium | truncation; repetitive "Live …" claims on monthly data | [V] | rewrite template patterns |
| 7 | "Live" in titles of monthly or annual indicators | Medium | over-claims freshness | [V] titles | use "Latest" + frequency |
| 8 | No `og:image` | Low–Medium | weak social previews | [V] | static images |
| 9 | No disclaimer on public pages | Medium | credibility and liability perception | [V] | a one-line footer statement |
| 10 | Analytics double-counting after the deploy if the GA4 setting stays ON | Medium | inflated page views | [V] code | switch OFF on deploy day |
| 11 | No consent mechanism | Medium (depends on visitor jurisdictions) | compliance perception for EU/UK visitors | [V] | owner and legal decision |
| 12 | Heavy JavaScript (1.8–2.6 MB uncompressed) and 1.4 MB HTML on the interest-rate page | Medium | mobile performance on slow networks | [V] lab | Phase 3 performance work |
| 13 | Landing copy lists the IMF as a data source | Low | over-claim | [V] | copy fix |
| 14 | Stock-market page may linger in Google's index | Low | outdated listing | page returns 404 [V] | optional Search Console removal |
| 15 | Single maintainer for content cadence | Medium | inconsistent publishing | [H] | cadence sized to capacity (strategy doc) |

## 16. Recommendations

See the [growth roadmap](peic-growth-roadmap.md): each item with its problem, evidence, action, benefit, effort, priority, dependencies and success metric, phased over 7 days, 30 days, 90 days and 180 days.

---

## Update, 2 Dec 2026: what the pre-deployment fixes changed

Details and evidence: [pre-deployment fixes](peic-predeployment-marketing-fixes.md). Findings above that are now **resolved on the branch** (not deployed):

| Audit finding | Status |
|---|---|
| §7 Landing ticker shows 0 in the server HTML | **Fixed.** The real value is in the HTML; missing values are left out, never shown as 0; stale or saved values are labelled |
| §7 Methodology is members-only; trust pages behind login | **Fixed.** `/methodology`, `/about` and `/contact` are public by name (default-deny kept) and in the sitemap (now 43 URLs) |
| §7 Methodology gaps (revisions, dates, limitations, market sources) | **Fixed.** New sections: source hierarchy, dates, delays, revisions, official vs calculated, limitations; the visible TODO and the "checks every 15 minutes" claim were removed |
| §7 "IMF" listed as a data source | **Fixed** on the landing hero, About and Methodology (referenced, not a feed) |
| §4 `og:image` missing on all pages | **Fixed.** One brand card, 1200 x 630, in the Open Graph and Twitter metadata of every page |
| §4 "Live" on monthly and weekly data; over-long titles and descriptions | **Fixed** for the 37 indicator pages (titles and descriptions rewritten; "Live" removed). The landing title (92 characters) is left as the owner's tagline |
| §4 `/site-map` orphaned | **Fixed.** Linked from the marketing footer |
| §4 Unknown URLs redirected to sign-in | **Fixed.** A path that matches no route now answers a real 404 |

New findings from the verification (all fixed on the branch unless noted):
- **With JavaScript off, 41 of 43 public pages showed only a loading skeleton** (content was in the HTML but hidden). Now 0 of 43.
- **31 data pages would have frozen at deploy time** (`Cache-Control: s-maxage=31536000`). Now revalidated hourly.
- Public pages linked guests to members-only downloads (raw JSON 401): marked `nofollow` and labelled.
- **Not fixed (decision needed):** GA4 is not loaded on the marketing routes, so the landing, About, Contact and Methodology are not measured.
- **Not fixed (owner action):** SBP daily ingestion and net liquid reserves are stale ([root cause](peic-data-freshness-root-cause.md)).
- **Still open:** no disclaimer on the public pages (0 of 43); thin indicator pages.
