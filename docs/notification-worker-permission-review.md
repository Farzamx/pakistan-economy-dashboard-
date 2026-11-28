# Notification worker functions: `authenticated` EXECUTE review

28 Nov 2026. **Proposal only. No grant, migration or analyzer rule was changed.**

## The five functions

After 0057 they are the only secret-checked functions that `authenticated` can still execute:

| Function | Caller | Client |
|---|---|---|
| `get_pending_notification_jobs(text, integer)` | `src/lib/notifications/notificationJobWorker.ts` | anon key, no session |
| `claim_notification_job_work(text, uuid)` | same | anon key, no session |
| `get_pending_email_log_batch(text, uuid, integer)` | same | anon key, no session |
| `record_email_batch_results(text, uuid, jsonb)` | same | anon key, no session |
| `update_email_delivery_status(text, text, text, text)` | `src/app/api/webhooks/resend/route.ts` | anon key, no session |

## Why they keep `authenticated`

- **Migration 0054, post-condition D2,** requires every overload of these five to be executable by `anon` **and** `authenticated` (and not PUBLIC). 0054's header says it *keeps* the grants 0007/0011 gave them. It records existing behaviour; it does not identify a caller that needs `authenticated`.
- **The repository analyzer, rule 7** (`src/lib/testUtils/migrationGrantsAnalyzer.ts`), enforces the same rule (`CONFIG.workerFunctions` in `src/lib/migrationGrants.test.ts`).

## Evidence about real use

| Question | Answer | Basis |
|---|---|---|
| Does any signed-in code call them? | **No** | Call-site map: all callers use `createPublicDataClient()` (anon key, no session) |
| Does a real member session call them? | **No** | Staging member-session test: the browser made REST calls only to `user_preferences` and `user_economic_profile` |
| Production traffic | 90 days of gateway logs: every call was server-side `supabase-js` from AWS (the Vercel app), with no browser client | Production logs, read-only |
| Are the secret checks correct? | **Yes** (S-1 fixed) | Staging 176-call test: with `authenticated`, NULL, empty and wrong secrets are rejected by all five, and the correct secret passes |

## Classification

| | All five |
|---|---|
| Required by current repository policy | **Yes** (0054 D2, analyzer rule 7) |
| Required by actual application behaviour | **No** |
| Retained only for compatibility | **Yes** (with the policy above) |
| Candidate for later removal | **Yes** |

## Proposal for later removal (separate approval)

1. **Change the analyzer first:** rule 7 becomes "worker functions are executable by `anon` and NOT by `authenticated` or PUBLIC". Add a reviewed note that 0054 D2 describes the state as of 0054 only.
2. **New migration (next free number):** `revoke execute on function … from authenticated;` for the five, with a post-condition, plus a rollback re-granting `authenticated`.
3. **Never re-apply 0054 afterwards.** Its D2 post-condition would then fail, by design. Staging's history records 0054 as applied, and Production is never `db push`ed.
4. **Test on staging:** the 21-function test, plus one natural notification run through the worker.

**Compatibility risk:** low. No code path uses `authenticated` for them. The only risk is a future feature calling them from a signed-in client, which would be a design error, since they require the server secret.
