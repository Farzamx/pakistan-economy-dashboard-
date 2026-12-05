# PEIC technical quality audit

2 Dec 2026. Production at commit `61cc5cd`, audited read-only. Fixes are on branch `feat/seo-growth-engine` and are **not deployed**.

Written for: the project owner and whoever maintains the code.

Labels: **[V]** verified · **[L]** implemented locally and tested, not deployed · **[R]** recommendation · **[O]** owner action · **[N]** not accessible or not tested.

## 1. Homepage React error #418 **[V][L]**

### What was seen

On the live landing page `/` the browser console logged **React error #418** (a hydration mismatch: the server's HTML did not match what React rendered in the browser) on desktop and mobile. The page recovered and displayed correctly, but the server HTML of `/` contained the **app header** ("Skip to main content", Overview, Indicators, Markets…) above the marketing hero; with JavaScript off a visitor saw both headers.

### Evidence, step by step

| Step | Observation |
|---|---|
| 1 | The live custom domain served `/` HTML of about 110 KB with the app chrome; the same deployment's own URL served about 101 KB without it |
| 2 | `/home` (same landing component, same revalidation) was always correct |
| 3 | The **previous** Production deployment (`83b5d50`), read through its deployment URL, was correct when freshly built but contained the same app chrome after it had been regenerated: so the defect **predates** the 2 Dec release |
| 4 | Conclusion: the **build-time** copy is correct; the copy produced when Vercel **regenerates `/` at runtime** (revalidate window 900 s) is wrong |
| 5 | The server-side choice of chrome came from `usePathname()` in `ConditionalAppChrome`: marketing pages got none, anything else got `AppShell`. The regenerated HTML contains `AppShell`, so on the server `usePathname()` did **not** return `/` during regeneration |
| 6 | Locally, neither a fresh build nor a regeneration (forced with a 4-second revalidate) nor Next's "minimal mode" with `x-matched-path` headers reproduced it |

### What is and is not proven

- **Proven:** the symptom, that it is in the runtime-regenerated HTML of `/` only, that it predates this release, and that the decision rested on the URL string.
- **Not proven:** the exact pathname value Vercel passes during regeneration. I could not reproduce that locally, and reproducing it on a Preview would have required pushing a branch, which this phase forbids. The Next.js documentation does warn that with a Proxy and prerendering `usePathname()` can disagree between server and client.

### Update, 4 Dec 2026: the trigger is now proven **[V]**

A read of the live, regenerated `/` shows the page's flight data carrying `"c":["","index"]`: Vercel regenerates the root page with the server pathname **`/index`**, which was not in the marketing list, so the app header was chosen. `/home` and `/about` show their own names, and the route tree of `/` is the root page, which is what the fix reads. The "not proven" line above is kept as the record of 2 Dec. The fix has still **not** run on Vercel.

### The fix **[L]**

The chrome is now chosen from the **route tree**, not the URL: `useSelectedLayoutSegments()` describes which page was rendered. `/` has no child segment and the other four marketing pages have exactly one (`home`, `about`, `contact`, `methodology`). Whatever pathname the server happens to see, the same page tree gives the same chrome on server and client.

I did not suppress the error or hide the warning, and `/` on Production is unchanged.

### Verification (local production build) **[V]**

| Check | Result |
|---|---|
| Unit tests: marketing recognised from segments for pathnames `/`, `/index`, empty, null, `/_not-found`, `/page`; app pages never get marketing chrome | pass |
| Server HTML of all 44 routes (43 public + `/home`): app chrome only on non-marketing routes; exactly one `<main>` on each | 0 mismatches |
| Client navigation landing → overview → back → methodology, desktop and mobile | right chrome at each step; one skip link; no duplicate header |
| Console during that walk | no hydration or React errors |
| JavaScript disabled | all 43 pages show content, none a skeleton |

### What still has to be confirmed on Vercel **[O/R]**

Because the trigger could not be reproduced locally, the fix is verified for **correctness of the decision**, not yet for the **Vercel regeneration path**. After deployment, wait until `/` is older than 15 minutes (the response `Age` header above 900), request it, and check: no `Skip to main content` in the HTML, and no React #418 in a browser console. I can run that read-only check once it is deployed. If it still fails, the fallback is to make the marketing pages their own route group with their own layout.

Side note found on the way: the footer prints `new Date().getFullYear()`. For about 15 minutes after midnight on 1 January a cached page could show the old year and the browser the new one, which would log a hydration warning. **Low priority [R]**: render the year in a small client component.

## 2. Performance

### Lab measurement of the live site, mobile profile **[V]**

Conditions: mobile viewport, CPU 4x slowdown, about Slow 4G, cold cache, median of 3, Google's script blocked. **Lab data on a loaded laptop; directional only.**

| Page | FCP (ms) | LCP (ms) | CLS | JavaScript KB | Requests | Same page, local fixed build: JS KB / requests |
|---|---|---|---|---|---|---|
| `/` | 4540 | 6756 | 0.002 | 570 | 37 | 421 / 30 |
| `/overview` | 3672 | 4756 | 0 | 450 | 24 | 443 / 24 |
| `/inflation-rate-pakistan` | 1876 | 2604 | 0 | 538 | 27 | 532 / 27 |
| `/pakistan-interest-rate` | 2524 | 3528 | 0 | 557 | 28 | 549 / 28 |
| `/usd-pkr-exchange-rate` | 2396 | 4244 | 0 | 492 | 24 | 487 / 24 |
| `/methodology` | 3848 | 3848 | 0 | 215 | 35 | 158 / 29 |
**The landing page is heavier on Production than in the fixed local build** (570 KB of JavaScript and 37 requests, against 421 KB and 30). That is consistent with the homepage hydration bug: when the regenerated HTML carries the app shell, the browser also fetches the app shell's code. The Overview and the three indicator pages match their local counterparts within about 2 %. Methodology differs by about 57 KB, which earlier runs showed to be timing noise in the throttled window (with the network idle both builds load the same scripts). **This is an association, not a proven cause, and it is lab data**; the local build is also a different server, so use it only as a hint. If the fix removes the difference after deployment, the same measurement will show it.


### What the local runs showed **[V]**

- JavaScript transferred is unchanged by this phase's changes except **+5 KB on the landing page** (analytics now mounted there); request counts are unchanged; CLS is 0 on every page.
- Largest Contentful Paint moved between runs by up to a few hundred milliseconds on pages whose structure did not change, so **no LCP effect of the analytics move can be claimed, in either direction**.
- Field data (Core Web Vitals from real visitors: LCP, INP, CLS) **was not accessible [N]**; Search Console's Core Web Vitals report and CrUX will show it once there is enough traffic.

### Structure and size **[V]**

| Item | Finding |
|---|---|
| `/pakistan-interest-rate` | 1.4 MB of HTML uncompressed, but **81 KB with Brotli**; 1.17 MB of it is the chart data embedded for the interactive charts (10,709 dated rows) |
| Other pages | Median HTML 89 KB uncompressed |
| JavaScript | About 416–550 KB transferred per page, shared chunks; no unusually large single chunk |
| Caching | Indicator pages revalidate hourly (`s-maxage=3600`); before 2 Dec, 31 data pages were cached for a year and would have frozen at deploy time |
| Loading skeleton | Before 2 Dec the root loading boundary made 41 of 43 public pages show only a skeleton without JavaScript; fixed |
| Fonts and images | Fonts are served from the site itself by Next.js; the one social image is 160 KB and is not loaded by pages |

### Recommendations **[R]**

1. Wait for field data before optimising. Only if field LCP or INP is poor on the interest-rate page, thin its chart data (a product decision).
2. Keep security headers and caching rules as they are; nothing here needs them weakened.

## 3. Accessibility

axe-core (WCAG 2.x A and AA plus best practices) was run in a real browser on 15 page types, desktop and mobile (30 scans). Automated tools find only part of the problems; **manual keyboard testing and screen-reader testing were not done [N]**.

| Finding | Before | After the local fixes | Status |
|---|---|---|---|
| **No `<main>` landmark on indicator pages and the site map** (10 of 15 page types) | Present | **Fixed** [L] | |
| **Skip link goes nowhere**: "Skip to main content" targets `#main-content`, which existed only on the Overview | Present on every other app page | **Fixed** [L]: the five shared layouts and the site map now have `<main id="main-content">` | Real keyboard-accessibility defect |
| Two banner landmarks (page header outside any landmark) | 18 | **0** [L] | |
| Landmarks without unique names | 18 | **0** [L] | |
| Content outside landmarks ("region") | 96 elements | 20 (the skip link itself and similar) | Low |
| Scrollable region not keyboard-focusable | 3 (landing indicator strip, Methodology table, bond-yields table) | 1 (bond-yields table) | The strip and the table are now focusable and named [L]; one left [R] |
| **Colour contrast** | 172 elements on 21 page views | 172 | **Not fixed** [R]: mostly secondary text, small badges and the site map's lighter text; a design-token change that touches every page |
| Links distinguished only by colour inside text | 18 on 6 pages | 18 | **Not fixed** [R]: add an underline to in-text links |
| Heading order (an `h4` after an `h2`) | 6 on 4 pages | 6 | Low [R] |

Marketing pages (`/`, `/about`, `/contact`, `/methodology`) had **no violations on desktop** before and after.

## 4. Technical SEO checks **[V]**

| Check | Result |
|---|---|
| `sitemap.xml`, `robots.txt`, canonicals, `noindex`, redirects, 404s, removed stock routes | all as expected; detail in the Search Console audit |
| Open Graph and Twitter | brand card on all 43; `og:url` equals the canonical |
| JSON-LD | `WebSite` on 43; `FAQPage` and `BreadcrumbList` on 38 (Overview and the 37 indicator pages); all parse; each describes visible content (the FAQ is visible; the breadcrumb is visible); no ratings, reviews or dates invented |
| Headings | exactly one `<h1>` on each of the 43 pages |
| Duplicate titles and descriptions | none; two descriptions over 160 characters, three titles over 60 |
| Image alt text | no public page contains an `<img>` element (charts are SVG with labelled controls); the social card is a metadata image |
| Crawlable HTML, no JavaScript | all 43 pages show content in the HTML |
| Private routes | `307` to sign-in or `401`; no private data in any structured data |
| Stock-market terms | none in navigation, search, sitemap, SEO or the pages; only generic "stock of debt/reserves" and "equity stakes" in an FDI definition |
| "Live" or "real-time" claims | none left after the local fixes; a source test guards it |

## 5. Mobile **[V]**

At 390 px: no horizontal overflow on the landing page, the three trust pages, the 404 page, an indicator page, the Overview or the site map. The landing page's indicator strip scrolls sideways by design and is now a labelled, focusable region.

## 6. Other observations

- The Interest Rate and Inflation pages are the heaviest; neither shows a layout shift (CLS 0).
- Console warnings: Recharts reports "width(-1) and height(-1)" on indicator pages before the chart container is measured; harmless, no visible effect, pre-existing.
- Hobby-plan Vercel keeps only one hour of runtime logs, which limits after-the-fact diagnosis **[R]**: consider a longer-retention plan or a log drain when traffic grows.
