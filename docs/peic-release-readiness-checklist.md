# PEIC release readiness checklist

5 Dec 2026. Release candidate: branch `feat/seo-growth-engine`, code commit `0a7cfe5` (on top of `1f16e40`), plus the documentation commit that adds this file. Production today: `61cc5cd`.

Written for: the owner, as the go/no-go sheet.

Legend: ✅ done and verified locally · ⚠️ done with a caveat · 🟦 owner action · 🔍 post-deploy verification · ⛔ blocker

## Gate 1: code quality

| | Item | Evidence |
|---|---|---|
| ✅ | Full test suite 3,700 / 3,700 | `peic-regression-test-report.md` §2.1 |
| ✅ | Security tests 578 / 578; no change to access control, auth, APIs, database, configuration, dependencies | `peic-security-regression-report.md` |
| ✅ | Production build (staging-connected, isolation-checked) 293 / 293 pages | regression report §2.4 |
| ✅ | ESLint: 0 problems in the 51 changed files | §2.3 |
| ⚠️ | TypeScript clean except a stale, git-ignored generated file | §2.2 |
| ⚠️ | Whole-repo ESLint: 25 pre-existing problems in unchanged files | §2.3 |
| ✅ | No remaining test failure; the line-ending failure fixed in the test only | §4 |

## Gate 2: behaviour

| | Item | Evidence |
|---|---|---|
| ✅ | 43 public pages, sitemap, canonicals, no `noindex`, status matrix 25 / 25 | §2.5 |
| ✅ | No skeleton without JavaScript (43 / 43) | §2.6 |
| ✅ | Correct header and one `<main>` on 44 routes; navigation both ways, desktop and mobile, no hydration error | §2.6 |
| ✅ | Indicator guidance agrees with each page; disclaimer on 43; no "live" claims; gold/silver say "international price" | audit §2 |
| ✅ | Stock-market pages 404, absent everywhere | security report §5 |
| ✅ | Database: every function called exists on Production (static) | security report §6 |
| ⚠️ | Accessibility: 42 contrast findings from two app-wide colours; manual testing not done | regression report §2.8 |
| ✅ | Performance: +4 KB script on marketing pages only | §2.9 |

## Gate 3: owner decisions before the deploy

| | Item | Where |
|---|---|---|
| 🟦 | Keep or revert Google Analytics on the five marketing pages (reverses the August 2026 choice) | owner checklist A1 |
| 🟦 | GA4: switch off "Page changes based on browser history events" (now; it double-counts on the live release) | A2 |
| 🟦 | Authorise the deploy and the route (Preview, then merge to `main`) | A3 |
| 🟦 | Note the rollback deployment (`61cc5cd`) | A4 |

## Gate 4: after the deploy

| | Item | Where |
|---|---|---|
| 🔍 | Deployment commit and domain alias; 43 pages; status matrix | post-deploy plan §1 |
| 🔍 | **Homepage regeneration check, at least 15 minutes after the deploy** (no app header in a regenerated `/`, no React #418) | §2 |
| 🔍 | GA4 DebugView: one page view per navigation, event labels only | §4 |
| 🔍 | Member and admin sign-in, one members-only page, one download | owner checklist B3 |
| 🔍 | Repeat the homepage check the next day | §5 |

## Not gating the deploy, but urgent

| | Item |
|---|---|
| 🟦 | SBP task ended abnormally on 3 Dec and missed 4 Dec; weekly reserves, FRED and World Bank tasks have failed since 23 Nov (owner checklist §C) |
| 🟦 | Search Console, contact mailbox, privacy notice and consent, disclaimer legal review, contrast colours, thin pages (owner checklist §D) |

## Blockers

⛔ **None found.**

## Decision

**READY AFTER OWNER ACTIONS** (A1–A4). The code is not the obstacle; the open points are your decisions and the GA4 setting.
