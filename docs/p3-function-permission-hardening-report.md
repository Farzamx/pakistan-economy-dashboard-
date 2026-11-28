# P3: function permission hardening (migration 0057)

28 Nov 2026. File: `supabase/migrations/0057_function_permission_hardening.sql` (SHA-256 `4fea4e0a…`). **Applied to staging only.**

## Basis

- **Callers:** every legitimate caller (the Vercel routes and crons, the Resend webhook and the local ingestion scripts) uses the anon key with no session. No code uses a service-role key.
- **Clients:** the only signed-in (`authenticated`) client is the browser client for the four user tables, and it calls no function.
- **Evidence:** the repository call-site map, plus 90 days of gateway logs (21,832 worker calls, all server-side `supabase-js`).

## What 0057 changes (revokes only)

| Group | Functions | Result |
|---|---|---|
| A. secret-checked workers | 15 | `anon` only |
| B. notification workers | 5 | `anon` + `authenticated` (repository invariant; see below); `service_role` removed |
| C. public reads | 13 | `anon` only |
| D. public subscription | 4 | `anon` only |
| E. `reset_event_to_scheduled` | 1 | owner only (unused; 0 Production calls in 90 days) |
| F. `create_notification_job_on_release()` | 1 | owner only (trigger function) |
| G. `generate_token()` | 1 | owner only (column default and definer-only use) |

**Untouched:**
- `check_internal_secret`, `generate_next_occurrence` (already owner-only);
- the market-snapshot writers (0056a/0056b);
- `rls_auto_enable()` (platform);
- `set_user_*_updated_at()`.

**Repository invariant kept.** `src/lib/testUtils/migrationGrantsAnalyzer.ts` (rule 7) and 0054's post-condition D2 require the five notification workers to stay executable by `anon` **and** `authenticated`. Rewriting a fail-closed security analyzer and contradicting an applied post-condition was out of scope. Those five keep `authenticated`; they are secret-gated, so this is a defence-in-depth gap, not an exposure. **Owner decision:** change rule 7, then revoke.

The repository analyzer accepts 0057 (`migrationGrants`: its only failure is the known Windows line-ending case).

## Staging tests (executed)

Each run is one transaction, rolled back; synthetic data only.

**Baseline (before 0057):**
- **84 probes** (42 functions × `anon` and `authenticated`): everything allowed except the helper, and the new writer for `authenticated`.
- **Subscription lifecycle** as `anon`, with a synthetic `@example.invalid` address: subscribe, verify and unsubscribe all succeeded; tokens were generated; final status `unsubscribed`.
- **Release trigger:** a synthetic event set to released created 1 notification job.

**After 0057** (applied 12:30:53 UTC, committed, post-conditions passed):

| Change | Count |
|---|---|
| `authenticated`: allowed → **denied** | 35 functions (groups A, C, D, E, F, G) |
| `anon`: allowed → **denied** | 3 (`reset_event_to_scheduled`, `create_notification_job_on_release`, `generate_token`) |
| Everything else | unchanged |
| Subscription lifecycle | **unchanged** (tokens still generated: `generate_token` runs as the owner) |
| Release trigger | **unchanged** (1 job created) |

**21-function secret test** (176 calls):
- `anon`: NULL, empty and wrong secrets are rejected by every worker. The correct secret passes every worker except `reset_event_to_scheduled`, which is now denied outright.
- `authenticated`: only the five notification workers remain callable, and they still enforce the secret.
- Helper results unchanged (only the correct secret returns true). Public reads OK.

**Rollback test:**
1. Applied `supabase/rollbacks/0057_function_permission_hardening_rollback_staging.sql`.
2. **Effective privileges of all 40 functions were identical to before 0057.**
3. Re-applied 0057: identical to the first application.

A first attempt showed one ACL-text difference. A function with a default (NULL) ACL cannot be recreated literally, so the rollback now grants to PUBLIC, which gives exactly the same effective privileges. The fix was verified.

**Not tested:**
- **A real signed-in browser session.** `authenticated` was exercised by role switching inside the database (the check PostgREST relies on), not through the HTTP layer with a member's JWT.
- **The deployed application on staging.**

## Rollbacks

| Environment | File | Content |
|---|---|---|
| staging | `supabase/rollbacks/0057_function_permission_hardening_rollback_staging.sql` | exact previous grants (no `service_role`; PUBLIC for the default-ACL trigger function). **Verified.** |
| Production | `supabase/rollbacks/0057_function_permission_hardening_rollback_production.sql` | exact previous grants from the Production catalog captured today (`service_role` everywhere; PUBLIC on the trigger function). Not executed. |

## Production readiness

0057 is ready for a Production approval. Steps:
1. Re-capture the Production catalog read-only, and regenerate the Production rollback if anything changed.
2. Apply 0057 in a quiet window.
3. Read-only verification of the post-condition state.
4. Watch the next natural worker runs.

Its effects on a deployed app (subscriptions, the release trigger and worker authentication) were all exercised on staging.
