# PEIC deployment readiness checklist

2 Dec 2026. Branch `feat/seo-growth-engine`. Nothing here has been done on Production; every Production step needs the owner's explicit approval.

Written for: the owner, on deployment day.

Companion reports: [pre-deployment fixes](peic-predeployment-marketing-fixes.md) · [data freshness](peic-data-freshness-root-cause.md) · [release preparation](peic-release-preparation-report.md) · [remediation status](peic-comprehensive-remediation-status.md) · [GA4 owner guide](ga4-owner-action-guide.md).

## 1. Gate summary

| Gate | State | Note |
|---|---|---|
| Code verified (tsc, ESLint, full suite, build, HTTP, browser) | ready | results in the pre-deployment fixes report |
| Public access policy (default-deny, 43 public URLs, 404 for unknown paths) | ready | |
| Trust pages public (Methodology, About, Contact) | ready | owner to confirm the contact mailbox is monitored (section 2) |
| Landing ticker (real values in the HTML, stale values labelled) | ready | |
| Public pages show content without JavaScript | ready | was 2 of 43; now 43 of 43 |
| Public data pages refresh hourly | ready | 31 pages previously frozen at deploy time |
| **SBP daily ingestion fresh** | **not ready** | last success 28 Nov; watchdog failing since 30 Nov (section 2, item 1) |
| Net liquid reserves fresh | not ready | about 3 weeks behind; weekly task not running |
| Production database steps (0056b, 0057, 0058, 0059) | not applied | each needs separate approval, sequence in section 4 |
| GA4 setting | owner action on deploy day | section 5 |
| Search Console | owner action after the deploy | section 6 |

## 2. Before deployment (owner)

1. **Get SBP ingestion running again** (about 10 minutes). The Overview and most public pages read SBP data that stopped updating on 28 Nov. Run the SBP ingestion in a terminal on the laptop (the same command the "PEIC SBP Ingestion" task runs, `npm run ingest:sbp`) and confirm a `sbp-local-ingestion` row with status `success` appears and tomorrow's watchdog turns green. Details and the cause: [data freshness](peic-data-freshness-root-cause.md).
2. **Harden the scheduled tasks** (same report, section 6): "Start only if a network is available", a start delay, output logs, and a Thursday trigger for net liquid reserves.
3. **Optional, recommended:** run the three weekly ingestions once by hand (net liquid reserves, FRED, World Bank) so the public pages launch with current figures. This is a Production write and was not done.
4. **Confirm the contact mailbox** `feedback.peic@gmail.com` (already in the code, not invented) is monitored. The Contact page tells visitors to write to it for data corrections. I cannot send a test message from here.
5. **Decide on the 12-group CPI import** (activate the task or run by hand after each PBS release). The Methodology page currently says it is imported by hand.
6. **Re-run the full test suite on an idle machine** (OneDrive load made the default 5-second timeout flaky). Use `npx vitest run --testTimeout=30000`.

## 3. Deployment-day order (needs approval at each step)

Use the sequence in [remediation status, section 8](peic-comprehensive-remediation-status.md). In brief:

1. Read-only Production pre-checks (catalog, grants, helper, secret).
2. 0056a: **already applied** (29 Nov).
3. Merge and deploy the branch (this is the step that makes the SEO pages public).
4. Observe one natural `global-markets-freshness` run (`write_market_fallback_snapshot` returns 204).
5. 0056b, then 0059, then 0057 in a quiet window, each with its read-only post-check.
6. Later and separately: 0058 and the secret rotation.

Never: `supabase db push` against Production.

## 4. Smoke test immediately after the deploy (read-only)

Run against `https://www.pakeconintel.com` as a guest (no cookie):

| Check | Expect |
|---|---|
| `/robots.txt` | 200, points at `/sitemap.xml`, does not block any public page |
| `/sitemap.xml` | 200, 43 URLs: landing, Overview, site map, three trust pages and the 37 indicator pages |
| Each sitemap URL | 200 as a guest and with a Googlebot user agent, self canonical, no `noindex`, `og:image` = `/og/peic-share.png` |
| `/og/peic-share.png` | 200, `image/png`, 1200 x 630 |
| `/` | server HTML contains the five ticker values and no `0.00%` |
| JavaScript off: `/`, `/overview`, any indicator page | real content visible, no grey skeleton |
| `/no-such-page`, `/pakistan-stock-market`, `/kse-100-index`, `/pak-etf` | 404 (not a login redirect) |
| `/budget`, `/decision-support-lab`, `/admin/system-health` | 307 to `/login?redirect=...` |
| `/api/datasets/sbp-policy-rate`, `/api/admin/health`, a research-dataset file | 401 with `{"error":"login_required"}` |
| An indicator page's `Cache-Control` | `s-maxage=3600` (not a year) |
| Share `/` and one indicator page in a link-preview checker | the PEIC card appears |

## 5. GA4 deployment-day checklist (owner; no GA4 setting was changed here)

Why the order matters: Production `main` uses `@next/third-parties` and relies on GA4's "Page changes based on browser history events" setting for in-app navigation. The branch sends its own page views. With the setting still on after the deploy, every in-app navigation would be counted twice.

Before the deploy:
- [ ] Note the current setting: Admin, Data streams, the web stream, Enhanced measurement, gear icon, "Page changes based on browser history events" (expected: on).
- [ ] Note that the property's data-retention and consent settings are untouched.

Immediately after the deploy:
- [ ] Switch **"Page changes based on browser history events" off**. Leave every other setting alone.
- [ ] Open GA4 DebugView (or Tag Assistant with the Google Analytics Debugger extension) and browse `/overview`, then an indicator page, then back and forward.
- [ ] Expect exactly one `page_view` per navigation, with `page_location` = origin + path (no query, no fragment) and `page_referrer` = the previous page's origin + path.
- [ ] Open `/overview?token=test` and confirm `token` never appears in any event.
- [ ] Click a "Download" link on an indicator page and expect one `dataset_download` event with only a dataset id and a path.
- [ ] After 24 hours, check Reports, Engagement, Pages and screens: no duplicated paths, no URLs containing `?`.

Known measurement gap (owner decision): analytics is deliberately not loaded on the marketing routes (`/`, `/home`, `/about`, `/contact`, `/methodology`) to protect their load speed. Visits to those pages are therefore not counted; the first counted page view of a visit that starts there is the first app page. If you want the landing page measured, it needs a short follow-up change and a performance re-test.

There is no consent banner; whether one is required depends on where your visitors are and is your decision.

## 6. Search Console (owner, after the deploy and smoke test)

- [ ] Verify the property (domain property by DNS TXT record, or URL-prefix property); the repository contains no verification tag.
- [ ] Submit `https://www.pakeconintel.com/sitemap.xml` only after the smoke test passes. **Not done in this task.**
- [ ] Use URL inspection on `/`, `/overview` and one indicator page; confirm "Page is indexable" and the rendered HTML shows the content.
- [ ] Watch Pages, Indexing for "Blocked due to unauthorized request (401)": the dataset download links on public pages are marked `nofollow` for this reason.

## 7. Rollback

- Vercel: promote the previous production deployment (rollback to `83b5d50`). This restores the old access policy (two public URLs) and the old GA behaviour, so switch GA4's history-events setting back **on** at the same time.
- Database steps have their own rollback files under `supabase/rollout/`; never run a rollback as a test on Production.

## 8. Accepted, documented limitations

- Net liquid reserves and SBP daily series are stale until the owner re-runs ingestion (section 2).
- The 37 indicator pages are thin by design (median 828 words); an expansion plan exists in the content strategy.
- `/pakistan-interest-rate` HTML is 1.4 MB uncompressed (81 KB over the wire with Brotli); reducing it means thinning chart data and is deferred.
- The landing page title is 92 characters (brand tagline); search engines will truncate it.
- 62 links on public pages lead to members-only pages and send a guest to sign in. That is the intended funnel.
