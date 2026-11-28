# `NOTIFICATION_WORKER_SECRET` rotation plan

28 Nov 2026. **Plan only. Nothing rotated, read, printed or changed.**

## Facts

| | |
|---|---|
| Stored in | `public.internal_secrets` row `notification_worker` (the only key). Production: 64 characters, last updated 2026-06-29. Staging: 64 characters. |
| Used by | Vercel env `NOTIFICATION_WORKER_SECRET` (Production; Preview scoping to be confirmed by the owner); the owner's local `.env.local` (the ingestion scripts) |
| Not used by | GitHub Actions (they call Vercel with `CRON_SECRET`) |
| Callers | about 30 call sites covering 21 functions; since M1, also `write_market_fallback_snapshot` |
| Exposure | S-1 never revealed the secret; there is no evidence of a leak. Rotation is **optional**. |
| Overlap today | **none**: `check_internal_secret` compares one stored value |

## Design: temporary two-value overlap

### 1. Migration (staging first)
Make the helper accept the value of `notification_worker` **or** of an optional `notification_worker_next` row when `p_key = 'notification_worker'`:
- **Stay NULL-safe:** return false for a NULL key or secret; compare with `coalesce(... , false)`; ignore an empty or absent `_next` row.
- **Post-conditions** (as in 0055 v2): NULL, wrong and unknown input → false; the current value → true (compared in place); the helper stays owner-only.

### 2. Generate the new value locally
Generate a value of at least 32 random bytes, for example `openssl rand -hex 32` piped straight into the clipboard or the Vercel CLI. It is never echoed, logged, or stored in the repository or shell history.

### 3. Staging test
1. Insert `notification_worker_next` on staging.
2. Confirm that **both** values authenticate and that NULL, wrong and empty values do not, using the in-database comparison pattern from the S-1 runbooks (values are never output).
3. Run the 21-function test with each value.

### 4. Production
1. Apply the helper migration.
2. Insert `_next` (SQL editor, owner).
3. Update Vercel `NOTIFICATION_WORKER_SECRET` to the new value and redeploy.
4. Update the local `.env.local` for the ingestion scripts.

### 5. Verify with natural runs
Wait for at least:
- one GitHub calendar sync;
- the Vercel 18:00 and 20:00 jobs;
- one local ingestion run.

Pass condition: every call to the 21 functions returns 200/204, with 0 `unauthorized` in the Postgres logs.

### 6. Promote and retire
1. Set `notification_worker` to the new value and delete `_next`, in one transaction.
2. Optionally revert the helper to single-value.
3. Check: the old value no longer authenticates (in-database comparison); the next natural runs still succeed. Any later `unauthorized` from an unknown source means someone still holds the old value.

### 7. Rollback
- **Before step 6:** delete `_next`. The old value never stopped working.
- **After step 6:** set the row back to the old value (kept offline by the owner until step 5 has passed) and redeploy Vercel with it.

## Downtime

Zero downtime is **expected but not demonstrated**. It depends on step 3 passing and on Vercel serving the redeployed variable to new invocations. In-flight runs during the redeploy keep using whichever value they started with, and both values work in the overlap window. Claim it only after step 5 is observed.

## Approvals needed

- the helper migration (staging, then Production);
- inserting the `_next` row on each;
- the Vercel environment change and redeploy;
- the `.env.local` change (owner);
- promotion and retirement.
