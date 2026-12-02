# PEIC growth roadmap

29 Nov 2026. Built from `docs/peic-marketing-audit.md`.
- **[V]** verified problem; **[H]** hypothesis.
- Effort: S (under 1 day), M (1–5 days), L (over a week).
- Nothing here is implemented. Each code item needs its own approval and testing.

**Workstreams:**
- **ENG:** code;
- **OWN:** owner decision or account action;
- **CON:** content;
- **OPS:** data pipelines.

## Phase 1: immediate (0–7 days)

| # | Problem | Evidence | Action | Benefit | Effort | Priority | Dependencies | Success metric | WS |
|---|---|---|---|---|---|---|---|---|---|
| 1.1 | Production has 2 indexable URLs | [V] live sitemap; indicator pages 307 → login | complete the approved rollout through the deploy of `56cdb35` (checklist step 4) | 40 indexable pages | S (the release is built) | **P1** | owner approval, GA4 timing (1.4) | 40 URLs eligible in Search Console | OWN |
| 1.2 | Landing ticker HTML shows 0.00 | [V] `LiveIndicatorTape.tsx`; Production HTML | render the real value on the server; animate only after mount, from the real value | correct snippets and previews | S | **P1** | review + test | server HTML contains the real values (test) | ENG |
| 1.3 | Trust pages behind login | [V] `/methodology`, `/about`, `/contact` → 307 | add them to the public allow-list (after a content review of each) | trust; the landing CTAs work | S | **P1** | access-policy review + tests | 200 for guests; in the sitemap | ENG/OWN |
| 1.4 | GA4 double-count risk after the deploy | [V] code comparison | switch the history-events setting OFF on deploy day; verify in DebugView | clean page views | S | **P1** | 1.1 | exactly one `page_view` per navigation in DebugView | OWN |
| 1.5 | Search Console readiness | [V] no meta tag in code | confirm verification; submit the sitemap after the deploy; watch the indexing report | visibility into search | S | **P1** | 1.1 | sitemap submitted; indexing report available | OWN |
| 1.6 | Three stale pipelines | [V] `cron_run_log`, 29 Nov | investigate fred-monthly, netliquidreserves and pbs-cpi-groups ingestion separately (no change in this task) | accurate public figures | M | **P1** | operational access | 0 pipelines stale for more than one cadence | OPS |
| 1.7 | Over-long titles and descriptions; "Live" on monthly data | [V] 14/40 titles over 60 characters, 32/40 descriptions over 160 | rewrite the template title and description patterns: "Latest · monthly/weekly/daily" | CTR (hypothesis), accuracy | S | P2 | — | lengths within limits (test); CTR trend in Search Console | ENG/CON |
| 1.8 | Copy over-claims | [V] "IMF" as a data source; "numbers you can act on" | adjust the landing copy (audit §2) | credibility | S | P2 | — | copy updated | CON |
| 1.9 | No disclaimer on public pages | [V] 0/40 | a one-line footer statement: "Information, not investment advice. Figures from the official sources named on each page." | credibility | S | P2 | — | present on all public pages | ENG |

## Phase 2: organic growth foundation (1–4 weeks)

| # | Problem | Evidence | Action | Benefit | Effort | Priority | Dependencies | Success metric | WS |
|---|---|---|---|---|---|---|---|---|---|
| 2.1 | Thin high-intent template pages | [V] about 420–680 words (`docs/thin-pages-priority.md`) | upgrade the A-list: current account, remittances, exports, imports, trade deficit, reserves, fiscal deficit, food inflation, USD/PKR, GDP | depth and intent match | M each | **P1** | data checks; 1.6 for reserves | impressions and clicks per page (Search Console) | CON/ENG |
| 2.2 | Keyword-to-page mapping | — | adopt `docs/peic-seo-opportunity-map.md`; one canonical page per intent | no cannibalisation | S | P1 | — | each P1 group has exactly one target URL | CON |
| 2.3 | No release-day notes | [H] | start the note template (150–300 words, dated, sourced) for CPI and policy-rate days | timely queries, links | M (template) | P1 | content standard | notes published per release | CON/ENG |
| 2.4 | No social images | [V] `og:image` missing 40/40 | static OG image per indicator (title + brand) | share previews | S–M | P2 | design | OG image on all public pages | ENG |
| 2.5 | Unknown URLs redirect to login | [V] | 404 for paths that match no route (keep login for real members-only routes) | crawl hygiene | M | P2 | security review | 404 on unknown paths | ENG |
| 2.6 | Measurement gaps | [V] no search, CTA or source-link events | implement the taxonomy (`docs/peic-analytics-measurement-plan.md` §3) | decisions from data | M | P2 | owner approval of the taxonomy | events visible in GA4 | ENG |
| 2.7 | LinkedIn distribution not started | [H] | one post per release with the chart image and link | primary audience reach | S per post | P2 | 2.3 | referral sessions from LinkedIn | CON |
| 2.8 | `/site-map` orphan | [V] | link it from the footer | crawl paths | S | P3 | — | inbound link present | ENG |

## Phase 3: audience growth (1–3 months)

| # | Action | Why | Effort | Priority | Dependencies | Metric |
|---|---|---|---|---|---|---|
| 3.1 | Public read-only "upcoming releases" page (alerts stay members-only) | a return-visit reason; calendar queries | M | P1 | access decision | page views; returning users |
| 3.2 | Public weekly economic snapshot (from Macro Intelligence) | original content; a shareable series | M | P1 | content standard | weekly views; referrals |
| 3.3 | 5 public education explainers with live charts | student audience; links | M each | P2 | 2.2 | impressions; `.edu.pk` referrals |
| 3.4 | Chart image download, stamped with source and date | journalists, students | M | P2 | design | `chart_image_download` |
| 3.5 | Performance: split heavy pages (interest rates 1.4 MB HTML); reduce client JavaScript | mobile users | M–L | P2 | `docs/interest-rate-page-performance.md` | Core Web Vitals pass rate |
| 3.6 | Newsletter **feasibility** (no build without a product decision) | owned channel | S (assessment) | P3 | owner | decision recorded |
| 3.7 | University outreach (faculty, societies) | the secondary audience | S per contact | P2 | 3.3 | referral sessions |

## Phase 4: long-term authority (3–6 months)

| # | Goal | Actions | Metric |
|---|---|---|---|
| 4.1 | A recognised source for current Pakistan figures | consistent release notes; a public methodology and corrections log; "how to cite PEIC" | referring domains (Search Console links report); citations in media |
| 4.2 | Topical authority in rates and inflation | complete Pillars 1–2 (explainers, notes, upgraded pages) | share of impressions for the pillar queries |
| 4.3 | Partnerships | university courses using PEIC pages; think-tank data references (attributed) | partner referrals |
| 4.4 | Urdu reach | Urdu versions of the top 5 explainers or pages, with `hreflang` | Urdu-page impressions |
| 4.5 | Sustainable acquisition | measured mix: organic, LinkedIn, referral | organic share of sessions (after the baseline) |

## Milestones

| By | Milestone |
|---|---|
| **7 days** | The public tier deployed (if approved); ticker fix; trust pages public; GA4 setting switched on deploy day; Search Console sitemap submitted; pipeline investigation started |
| **30 days** | 5 of the 10 A-list pages upgraded; CPI and policy-rate notes running; OG images; the event taxonomy live; first Search Console baseline (4 weeks) |
| **90 days** | All 10 A-list pages upgraded; public release calendar; weekly snapshot; 3 explainers; first KPI targets set from the baseline |
| **180 days** | All six pillars covered; a corrections log and "how to cite"; performance work done on the heaviest pages; an Urdu decision taken; a review of channel mix from measured data |

## KPIs

As defined in `docs/peic-analytics-measurement-plan.md` §7. **No targets until baselines exist.**

---

## Update, 2 Dec 2026

| # | Status |
|---|---|
| 1.2 Landing ticker 0.00 | **Done** on the branch (server-rendered real values; `docs/peic-predeployment-marketing-fixes.md`) |
| 1.3 Trust pages behind login | **Done** on the branch (public by name; content reviewed and corrected) |
| 1.4 GA4 double-count risk | **Verified in a browser** with a stubbed script: one page view per navigation, back and forward included, no query strings. Still an owner step on deploy day (`docs/peic-deployment-readiness-checklist.md`, section 5) |
| 1.6 Three stale pipelines | **Diagnosed, not repaired** (`docs/peic-data-freshness-root-cause.md`). New: SBP daily ingestion has also stopped (last success 28 Nov), so item 1 of the repair plan is now the most urgent |
| 1.7 Titles, descriptions, "Live" | **Done** for the 37 indicator pages |
| 1.8 Copy over-claims | **Done** for the IMF claim; "numbers you can act on" left as the owner's tagline |
| 1.9 No disclaimer on public pages | **Open** |

Added to Phase 1: set a `revalidate` on every data page (done), keep public pages free of loading boundaries (done, guarded by a test), and decide whether to measure the marketing routes in GA4 (open).

---

## Update, 2 Dec 2026 (growth phase)

The sequencing has moved to [`peic-growth-roadmap-30-60-90.md`](peic-growth-roadmap-30-60-90.md). Status of the Phase 1 items above after the growth phase (local branch, **not deployed**):

| # | Status |
|---|---|
| 1.2, 1.3, 1.7, 1.8 | Released on 2 Dec (`61cc5cd`) |
| 1.4 GA4 double-count | Still an owner step on the day the new analytics code is live; the new code also measures the marketing pages |
| 1.5 Search Console | Owner checklist written (`peic-search-console-audit.md`); no access from here |
| 1.6 Stale pipelines | Root cause refined from the real task definitions (`peic-data-freshness-action-plan.md`); SBP recovered 2 Dec; reserves, FRED and World Bank still stale |
| 1.9 No public disclaimer | **Done locally**: short disclaimer on all 43 public pages, full text at `/methodology#disclaimer` |

New in this phase: indicator guidance on all 31 template pages, wording corrections ("live", "real-time"), an accessibility fix (skip link target and `<main>`), the homepage hydration fix, and two fixed-label analytics events.
