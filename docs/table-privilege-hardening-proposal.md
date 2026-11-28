# Table privilege hardening proposal (0058)

> **Superseded by `docs/table-privilege-hardening-final-review.md` (28 Nov 2026, later the same day): real member session, transactional dry run and verified rollback.**

28 Nov 2026. **Prepared and tested as checks; NOT applied to staging or Production.**

## Finding

All 25 public tables have row level security ON, and the policies are correct (`auth.uid() = user_id` on user tables; public read on three reference tables). But the roles hold far more than the app uses:

| | Production | Staging |
|---|---|---|
| `anon` and `authenticated` on every table | SELECT, INSERT, UPDATE, DELETE, TRUNCATE (plus REFERENCES, TRIGGER, MAINTAIN), from old defaults | TRUNCATE, REFERENCES, TRIGGER, MAINTAIN only (newer defaults) |
| Through the REST API | row level security blocks every row it should | row level security blocks every row it should |

TRUNCATE is **not** subject to row level security; the REST API does not expose it.

## Caller matrix (repository, verified)

| Table | Client | Needed privilege |
|---|---|---|
| `economic_events`, `economic_event_series` | server, anon key (14 files) | `anon` SELECT |
| `user_preferences`, `user_economic_profile` | signed-in browser client (`src/lib/supabase/*`) | `authenticated` SELECT, INSERT, UPDATE |
| `calculation_snapshots`, `profile_history` | signed-in browser client | `authenticated` SELECT, INSERT |
| `economic_event_impact_stats` | no caller; its policy declares public read | `anon` SELECT (kept, conservative) |
| the other 18 | only SECURITY DEFINER functions (run as the owner) | none |

This matches the reviewed model in `src/lib/migrationGrants.test.ts`, which was already written for this purpose. 0054's "optional block" proposed the same for six tables.

## Files

| File | Purpose |
|---|---|
| `supabase/proposed/0058_table_privilege_hardening.sql` | revoke all from `anon` and `authenticated` on the 25 tables, then grant exactly the rows above. Pre-condition: all 25 tables exist with row level security on. Post-condition: the exact privilege set, or roll back. `service_role` is unchanged. |
| `supabase/proposed/0058_capture_rollback_grants.sql` | **read-only**; run immediately before applying, in that environment. It prints a revoke for every table followed by the GRANT statements that recreate the current grants; that output *is* the rollback. **Superseded detail:** see `docs/table-privilege-hardening-final-review.md` (corrected 28 Nov to revoke first; 75 statements on staging; exact restore verified in PGlite, 15/15). |
| `supabase/proposed/0058_flow_checks.sql` | guest and member checks (rolled back): run before and after |

### Flow checks today on staging (executed, rolled back)

**Guest:**
- reads `economic_events` and `economic_event_series`: OK;
- `subscribers` and `internal_secrets`: refused;
- inserting events and updating preferences: refused;
- **holds TRUNCATE on `subscribers`: true** (0058 makes this false).

**Member** (synthetic user):
- reads own rows of the four user tables: OK;
- inserting own preferences passes the privilege check (then stops on a foreign key for the synthetic user);
- `subscribers`: refused;
- **holds TRUNCATE: true**.

## Why not applied

The required justification is incomplete:
- **No real signed-in session.** The member checks used database role switching, not a real browser session.
- **No deployed-app check.** The app has not been checked end to end against staging after the change.

**Before applying:**
1. Staging: capture, apply, run the flow checks, then log in as a test member on a staging-connected build and use the Decision Lab (preferences, profile, snapshots, history).
2. Update `src/lib/migrationGrants.test.ts` to add the `economic_event_impact_stats` anon SELECT line, then move the file into `supabase/migrations/` with the next free number.
3. Production: capture, apply, verify, monitor.
