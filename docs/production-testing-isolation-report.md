# Keeping Production out of development and testing

28 Nov 2026.

## Findings

| # | Finding | Evidence |
|---|---|---|
| 1 | **Testing on Production e-mailed real subscribers.** On 1 Jul, `scripts/verify_sync_hardening.mjs` (it loads `.env.local`, which is Production) released a test event, and the worker e-mailed 4 subscribers. | Production notification history (read-only) |
| 2 | **Local processes write to Production.** For example, 24 market-snapshot writes in a week came from a Pakistani consumer network, and the local ingestion scripts write by design. | gateway logs |
| 3 | **The Supabase CLI in this checkout is linked to Production.** `supabase/.temp/linked-project.json` (8 Aug) names `jmephdhyglbsetdthgby`, so `--linked`, a bare `--remote`, or `db push` would hit Production. | file inspection (not modified) |
| 4 | **Local `.env.local` is Production.** Any `next dev` or `next start` from this checkout reads and writes Production. | earlier sessions |

## Safeguards added (code, tested)

| Safeguard | Where | Test |
|---|---|---|
| Scripts say which database they target and refuse Production for test and verification scripts. Unknown targets are refused too. Opt-in requires the exact value `PEIC_ALLOW_PRODUCTION_TEST=<script>@jmephdhyglbsetdthgby`, set for one run. | `scripts/lib/databaseTarget.mjs` | `src/lib/productionTestingIsolation.test.ts` |
| `verify_sync_hardening.mjs` prints its target and exits (code 2) before any request when pointed at Production | the script | a real child process with fake credentials refuses before section 1 |
| The notification worker never e-mails from a Preview, Vercel development, `next dev` or test runtime. It checks **before listing or claiming any job**, so jobs stay queued for Production. It acts only on positive evidence of a non-production runtime, so Production is never affected. Override: `PEIC_ALLOW_NON_PRODUCTION_EMAIL=I_UNDERSTAND_THIS_EMAILS_REAL_SUBSCRIBERS`. | `src/lib/notifications/notificationJobWorker.ts` | blocked and allowed cases; ordering in the source |
| Migration 0057 (staging) makes `reset_event_to_scheduled` owner-only, so the old test path cannot run through the API at all | `supabase/migrations/0057_*` | staging suite |

The isolation tests pass 8/8.

**Not changed:**
- The ingestion scripts. They are legitimate Production writers with their own tested entry barrier (`scripts/ingestScriptsEntrySafety.test.ts`).
- Production environment variables.
- Read-only diagnostic workflows.

## Recommended owner actions (not done)

1. **Re-link the CLI to staging, or unlink it:** `npx supabase link --project-ref gtqxrqgwrmcvamhkbpvi`, or delete `supabase/.temp/linked-project.json`. Always pass an explicit `--remote=<ref>`.
2. **Give local development a staging environment:** keep Production values out of `.env.local` and use a separate, explicitly named file for the deliberate Production ingestion runs.
3. **Seed staging with synthetic subscribers only.** No real addresses should ever be on staging.
4. **Rule:** no write or verification script runs against Production without the opt-in above and a written reason.
