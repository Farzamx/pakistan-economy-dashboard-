# Table privilege hardening (0058): final review

28 Nov 2026. **Ready for separate owner approval. NOT applied to staging or Production.**

## What 0058 does

`supabase/proposed/0058_table_privilege_hardening.sql`:
- **Removes:** `revoke all` from `anon` and `authenticated` on the 25 public tables, listed explicitly, not "all tables in schema".
- **Grants back exactly:**
  - `anon`: `SELECT` on `economic_events`, `economic_event_series`, `economic_event_impact_stats`.
  - `authenticated`: `SELECT/INSERT/UPDATE` on `user_preferences` and `user_economic_profile`; `SELECT/INSERT` on `calculation_snapshots` and `profile_history`.
- **Unchanged:** `service_role` and the owner.
- **Safety:** pre-conditions (all 25 tables exist with row level security on) and a post-condition (the exact privilege set) roll everything back on any mismatch.

## Evidence

| Check | Result |
|---|---|
| Caller matrix (repository) | 6 tables touched directly: 2 by the anon-key server code, 4 by the signed-in browser client. Everything else only through SECURITY DEFINER functions. |
| **Real member session** on staging | 32/32 (`docs/staging-member-session-verification.md`); member flows use only the privileges 0058 keeps |
| **Dry run on staging:** 0058's statements plus the guest and member flow checks in **one rolled-back transaction** | 0058's post-condition passed inside the transaction. Guest: public reads OK; `subscribers`, `internal_secrets` and writes refused; **TRUNCATE false**. Member: own-table reads OK; insert privilege OK; `subscribers` refused; **TRUNCATE false**. After rollback, staging's table grants were unchanged (verified with the capture script). |
| **Rollback** | `0058_capture_rollback_grants.sql` (read-only), run just before applying, outputs the environment's exact rollback: revoke all, then re-grant what was there. **Fixed today:** the first version only re-granted, so privileges 0058 added would have survived a rollback. |
| **Rollback in a disposable database** (`supabase/proposed/verify-0058.mjs`, PGlite) | **15/15:** Production-like and staging-like starting grants. Capture, apply 0058, apply the captured rollback: every table's ACL identical (as a set of grantee/privilege entries); 0058 re-runnable afterwards; a default (NULL) ACL is flagged, not silently dropped. |
| Capture on staging (read-only) | 75 statements (25 revokes, 50 grants), no default-ACL tables |

## Validation of every removed privilege

| Removed | From | Why it is safe |
|---|---|---|
| INSERT/UPDATE/DELETE/TRUNCATE/REFERENCES/TRIGGER/MAINTAIN | `anon` on all 25 | no anon client writes any table directly; all writes go through definer functions |
| SELECT | `anon` on the 22 non-public tables | no anon client reads them directly; row level security already returns no rows |
| everything except the reviewed grants | `authenticated` | the member session uses only the four user tables (verified) |
| TRUNCATE | both roles, everywhere | never used; bypasses row level security |

## Remaining before applying

1. Owner approval.
2. On staging, in order:
   1. run the capture script and keep its output;
   2. apply 0058;
   3. re-run the member-session test and the guest checks;
   4. keep the captured output as the rollback.
3. Add the `economic_event_impact_stats` anon SELECT line to the analyzer's reviewed list, then move the file into `supabase/migrations/` with the next free number.
4. Production, in a quiet window: capture, then apply, verify and monitor.
