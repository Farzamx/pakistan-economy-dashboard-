# PEIC analytics measurement plan

29 Nov 2026. **Proposal only.**
- Nothing in GA4, Search Console or the code was changed by this plan.
- No GA4 or Search Console data was accessible to this audit, so no baseline figures are given.

## 1. Current instrumentation (verified in code)

| | Production (`main`, `83b5d50`) | Branch (`feat/seo-growth-engine`, release commit `56cdb35`) |
|---|---|---|
| GA4 loader | `@next/third-parties` `<GoogleAnalytics gaId>` in `AppShell.tsx` | `PrivacyGoogleAnalytics.tsx`: inline bootstrap, `send_page_view: false`, then a **manual** first `page_view` |
| URL sent to GA | **full URL, including the query string** (a token in `/subscriptions/manage?token=…` could reach GA; fixed on the branch) | origin + path only (`analyticsUrl`); every event inherits it |
| In-app navigations (Next.js client routing) | **not sent by code.** Counted only if GA4's enhanced measurement "Page changes based on browser history events" is ON | **sent by code:** one `page_view` per path change (`usePathname` effect) |
| Custom events | none | `csv_download`, `dataset_download`, `chart_interaction`, `calculator_use`, `calculator_complete`, `internal_nav`. Allow-listed parameters; labels and paths only; never typed values (`src/lib/analytics/events.ts`, `AnalyticsListener.tsx`) |
| Consent | none | none |
| Search Console | no verification meta tag in code; the owner should confirm DNS verification | the same |
| Tag Manager | not present | not present |

## 2. The GA4 setting "Page changes based on browser history events"

**What it does.** GA4's enhanced measurement listens to `pushState`, `replaceState` and `popstate`. On each change it sends its own `page_view`. That includes changes that only touch the query string or hash.

**What this means for each code version:**

| Code live | Setting ON | Setting OFF |
|---|---|---|
| `main` (today) | in-app navigations are counted (they are the only source of those page views); query or hash changes are also counted, with the full URL | **in-app navigations are lost**; only first loads are counted |
| Branch (after the deploy) | **double-counting**: the code's page view plus GA's; extra page views on query or hash changes | exactly one page view per navigation, sanitised |

**Recommendation for the owner, who makes the decision:**
- **Do not switch it off before the branch is deployed.**
- **Switch it off on the day of the deploy**, then verify in DebugView. The steps are in `docs/ga4-owner-action-guide.md`, which now carries this timing note.

## 3. Proposed event taxonomy (not implemented)

Use the same pattern as today: an explicit allow-list, label and path parameters only, and **no free text a visitor typed**.

| Event | Trigger | Parameters | Purpose | Privacy note |
|---|---|---|---|---|
| `page_view` + `page_category` (a parameter, not a new event) | every page | `page_category`: indicator / note / explainer / tool / calendar / account | engagement by content type | label only |
| `site_search` | search submitted or a result chosen | `results_count` (number), `result_path` (when a result is clicked) | unmet information needs (`results_count = 0`), popular destinations | **don't send the query text**: visitors may type names or personal details. If queries are wanted, send only a match against a fixed list of known terms. |
| `source_link_click` | click on an outbound link to an official source | `domain` (sbp.org.pk, pbs.gov.pk, finance.gov.pk …), `page_path` | interest in primary sources; a trust signal | domain only, not the full URL |
| `calendar_event_view` | opening a calendar event (public page, once built) | `series` (slug) | release interest | label |
| `cta_click` | click on an element marked `data-track="cta"` | `cta_id` (fixed: open_platform, methodology, signup, …), `page_path` | conversion | label |
| `share_click` / `chart_image_download` | share or download of a chart image (once built) | `chart`, `page_path` | shareability | label |
| `article_read` | 60% scroll depth on notes and explainers | `page_path` | content engagement | path |
| `indicator_compare` | the comparison tool used (members) | `comparison` (slug) | tool usage | label |
| `signup_start`, `signup_complete` | auth funnel | none | conversion | no e-mail address or id |
| `return_visit` | **don't build.** GA4 already reports new vs returning users | — | — | — |

**Key events (conversions) to mark in GA4:** `signup_complete`, `cta_click` (open_platform), `source_link_click`, `chart_image_download`.

## 4. Privacy

- **Keep the branch's rule:** origin + path only on every hit; parameters on an allow-list; no profile values, amounts, e-mail addresses, tokens or typed text.
- **Consent:** there is no consent mechanism today.
  - PEIC's audience includes overseas Pakistanis (UK, EU, Gulf).
  - **Owner decision, with legal advice if needed:** add Google Consent Mode v2 with a minimal banner for regions that require one, or keep analytics in a cookieless or limited mode there.
  - **This plan doesn't take a legal position.**
- **IP and user identifiers:** don't set `user_id`. Don't send Supabase user ids to GA.
- **Retention:** owner to confirm the GA4 data-retention setting (2 or 14 months).

## 5. Measurement gaps

1. **Search Console** not connected to this work: no queries, CTR, positions, indexing or Core Web Vitals.
2. **No baseline traffic data** in this audit (GA4 not accessible).
3. **Members-only tools are measured; public growth actions are not:** search, CTA, source links and share have no events.
4. **No field performance data:** only a local lab measurement exists.
5. **No funnel from public page to signup.**

## 6. Owner decisions

1. GA4 history-events setting: OFF on the branch's deploy day (§2).
2. Search Console: confirm verification; submit `https://www.pakeconintel.com/sitemap.xml` after the deploy; grant read access if a later audit should use real query data.
3. Consent approach for EU/UK visitors (§4).
4. Approve the event taxonomy (§3) before implementation.
5. Data retention period in GA4.

## 7. KPI framework

Baselines first; targets only after 4–8 weeks of data.

| Area | KPI | Source | Baseline |
|---|---|---|---|
| Acquisition | organic clicks, impressions, CTR, average position (by page group) | Search Console | establish after the deploy |
| Acquisition | referral, direct and social sessions | GA4 (default channel group) | establish |
| Engagement | engaged sessions; engagement rate by `page_category` | GA4 | establish |
| Engagement | returning users (28-day) | GA4 | establish |
| Engagement | `internal_nav` per session; `site_search` with 0 results | GA4 | establish after implementation |
| Conversion | `cta_click` (open_platform), `signup_complete` | GA4 | establish |
| Conversion | `source_link_click`, `chart_image_download`, `csv_download` | GA4 | establish |
| SEO health | indexed public URLs (of 40), excluded, crawl errors | Search Console | expect 40 eligible after the deploy |
| SEO health | Core Web Vitals pass rate (mobile) | Search Console / CrUX | establish |
| SEO health | valid structured data (FAQ, Breadcrumb, Dataset) | Search Console enhancements | establish |
| Data trust | public pages showing a "stale" badge; pipelines stale for more than one cadence | app + `cron_run_log` | currently 3 pipelines stale (29 Nov) |
