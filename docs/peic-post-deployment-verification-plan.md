# PEIC post-deployment verification plan

4 Dec 2026. For use **only after you authorise a deployment**. Nothing here has been run against a deployment of the new code.

Written for: the owner, and whoever runs the checks after the deploy. Every check is read-only: public requests and a browser. None writes anything or triggers a job.

## 0. Before the deploy

1. Note the current Production deployment as the rollback target (release `61cc5cd`, `dpl_3JLDnnaRqAErShp6dgjwqXJhMqC9` as recorded on 2 Dec; confirm in Vercel).
2. **GA4: if "Page changes based on browser history events" is still on, switch it off now** (section 4, step 1). It does not need to wait for the deploy: the current release already sends its own page views.
3. A push to `main` normally deploys Production automatically (on 21 Nov it did not, and a manual Production deploy was needed). Do not push until you intend to deploy, and check the Vercel dashboard afterwards.

## 1. Immediately after the deploy is Ready (first 10 minutes)

| # | Check | Pass condition |
|---|---|---|
| 1.1 | Deployment commit | The Production deployment shows the commit you approved and is aliased to `www.pakeconintel.com` |
| 1.2 | `/sitemap.xml` | 200, 43 URLs |
| 1.3 | `/robots.txt` | 200; disallows only `/api/` and `/auth/` |
| 1.4 | All 43 sitemap URLs, as a guest and with a Googlebot user agent | 200, self canonical, no `noindex` |
| 1.5 | `/pakistan-stock-market`, `/kse-100-index`, `/psx`, `/pak-etf`, `/pakistan-etf`, an unknown path | 404 |
| 1.6 | `/budget`, `/decision-support-lab`, `/admin/system-health` | 307 to `/login?redirect=…` |
| 1.7 | `/api/datasets/sbp-policy-rate`, `/api/admin/health`, a research-dataset file, `/api/cron/weekly-intelligence` without a secret | 401 |
| 1.8 | `/`, `/overview`, one indicator page with JavaScript off | content visible; no grey skeleton |
| 1.9 | Disclaimer | present at the foot of `/`, an indicator page, `/overview`, `/site-map`; `/methodology#disclaimer` jumps to the section |
| 1.10 | Corrected content | `/pakistan-fiscal-deficit`: "Higher (less negative) … smaller deficit"; `/fdi-in-pakistan`: "net foreign direct investment"; `/gold-price-pakistan`: "(Latest International Price)" and no "spot price" |
| 1.11 | Contrast and links | the "Developed by" badge (light theme) is readable; in-text links on `/pakistan-government-debt` and `/overview` are underlined |

## 2. The homepage regeneration check (the one that matters most)

**Why it cannot be done earlier:** the defect only appears when Vercel regenerates `/` at runtime. The copy built at deploy time was always correct.

**What is already known (verified on Production, 4 Dec):** the regenerated copy of the current release is rendered with server pathname `/index` (`"c":["","index"]` in the page's flight data) while its route tree is the root page. The fix reads the route tree.

**Steps:**
1. Wait at least **15 minutes** after the deploy (the `/` revalidation window is 900 s).
2. Request `https://www.pakeconintel.com/` once (this may still return the old copy and start a regeneration). Wait 60 seconds and request it again.
3. Confirm the response is a regenerated copy: either its `Age` header is smaller than the time since the deploy, or its flight data contains `"c":["","index"]`. A build-time copy shows `"c":["",""]` and proves nothing.
4. **Pass:** that regenerated copy does **not** contain the text `Skip to main content` (the app header), and does contain the marketing header and the ticker.
5. In a desktop browser and a phone-sized window, open `/` with the console open. **Pass:** no `Minified React error #418` and no hydration warning.
6. Open `/home`, `/about`, `/methodology`, `/contact`: marketing header only. Open `/overview` and an indicator page: app header, one only.
7. Click "Open the platform", then Back. The header changes correctly both ways.
8. Repeat step 4 the next day.

A one-line way to read what steps 3 and 4 need (read-only):

```bash
curl -s -D - https://www.pakeconintel.com/ -o page.html | grep -iE "^(age|x-vercel-cache)"
grep -o '\\"c\\":\[[^]]*\]' page.html | head -1
grep -c "Skip to main content" page.html
```

**If it fails:** do not patch Production by hand. Roll back (section 6) and report the three outputs above. The fallback design is a separate layout for the marketing pages.

## 3. Content and metadata spot checks

| Check | Pass condition |
|---|---|
| Gold and silver titles | "… International Price in PKR"; description says not a local sarafa rate |
| Social preview of `/` and one indicator page | the PEIC card |
| Indicator page "About the data" | "How to read a rise or a fall", "How it is compiled", "Limitations", Methodology link |
| Landing ticker | five real values with as-of dates; stale cells labelled; no `0.00` |
| Keyboard | Tab once on an indicator page: "Skip to main content" appears; Enter moves focus to the page content |

## 4. Analytics (owner; same day)

1. **If not already done** (it can be done before the deploy), GA4: Admin → Data streams → the web stream → Enhanced measurement (gear) → Page views → Show advanced settings → **untick "Page changes based on browser history events"**. Save. Change nothing else.
2. GA4 DebugView (with Tag Assistant or the Google Analytics Debugger extension): visit `/`, then `/overview`, an indicator page, Back, Forward.
3. **Pass:** exactly one `page_view` per navigation; `page_location` is origin plus path (no `?`); the landing page now appears.
4. Click "Open the platform": one `cta_clicked` (`cta=open-platform`). Click the footer e-mail link: one `contact_clicked` (`channel=email`); no address anywhere in the event.
5. Open `/overview?token=test`: the word `token` appears in no event.
6. After 24 hours: Pages and screens shows no path containing `?`.
7. Consent: there is no consent control on the site, so there is nothing to test until you decide on one (owner checklist).

## 5. Over the following days

| When | Check |
|---|---|
| First natural `global-markets-freshness` run after the deploy | a success row; snapshot timestamps advance; the writer called is `write_market_fallback_snapshot` (still pending from the 2 Dec release; needed before `0056b`, not for this deploy). **Never trigger it by hand** |
| Next day | repeat the homepage check (section 2, step 4) |
| After the sitemap is submitted | Search Console: 43 discovered URLs; the four inspected URLs are "available to Google" |
| Weekly | stale labels match reality; watchdog alerts |

## 6. Rollback

Promote the previous Production deployment (release `61cc5cd`) in Vercel. This release changes no database object, environment variable or access rule, so a rollback is the code only. **If you have already switched the GA4 history-event setting off**, that stays correct for `61cc5cd` as well (it already sends its own page views).
