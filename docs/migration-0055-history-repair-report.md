# Migration 0055: repository history and staging history repair

28 Nov 2026.

## Repository

- **New file:** `supabase/migrations/0055_check_internal_secret_null_safe.sql` (SHA-256 `1a7b21a1…`). Everything from `begin;` to the end is **byte-identical** to the applied v2 proposal (`supabase/proposed/0055_check_internal_secret_null_safe_v2.sql`, SHA-256 `3fbcfb5b…`); the SQL portion's SHA-256 is `a4fbca4f…`. Only the header changed. It records:
  - staging applied 2026-11-28 07:22:41 UTC;
  - Production applied 09:15:03 UTC;
  - deployed helper fingerprint `f76a9282…`;
  - the source hash;
  - "never `db push` Production".
- **Test:** `src/lib/internalSecretGuard.test.ts` now strips SQL comments, respecting string literals, before looking for the unsafe `if not public.check_internal_secret` pattern. It checks the committed migration, and proves that:
  - a comment describing the pattern is ignored;
  - real code using it is still detected;
  - `--` inside a string literal is kept;
  - the committed statements equal the applied v2.
- **Renamed:** the snapshot proposals are now `0056a_market_snapshot_secret_writer.sql` and `0056b_revoke_legacy_market_snapshot_writer.sql`, with matching rollbacks; references were updated. The local harness (`verify-0055.mjs`) passes 39/39 with the new names.
- **Kept in `supabase/proposed/`:** 0056a and 0056b. The CLI accepts only numeric versions, so a letter-suffixed file in `supabase/migrations/` would be skipped. They also roll out in two separated stages. When adopted for Production they should be committed as numeric migrations.

## Staging migration history (`gtqxrqgwrmcvamhkbpvi`)

| Step | Result |
|---|---|
| Confirm 0055 present | helper md5 `f76a9282…` (the fixed body); NULL bypass false (verified this morning) |
| Confirm 0054 present | helper owner-only; `anon` SELECT on the calendar tables; `authenticated` user-table grants: all true |
| History before | 53 rows, 0001–0053 |
| `supabase migration repair 0054 0055 --status applied --remote=gtqxrqgwrmcvamhkbpvi` | "Repaired migration history: [0054 0055] => applied". Neither migration was re-run. |
| History after | 55 rows; 0054 `explicit_privileges` (9 statements) and 0055 `check_internal_secret_null_safe` (5 statements) recorded |

**Not recorded:** 0057 (applied to staging) is **not** in staging's history; only 0054 and 0055 were authorised. A future `db push` to staging would re-run 0057, which is idempotent and self-verifying.

## Production

No history table exists, and none was created or baselined. **Rule: never `supabase db push` against Production.**

**Warning:** `supabase/.temp/linked-project.json` (git-ignored, created 8 Aug) links this checkout to **Production**. Any `supabase` command run with `--linked`, or a bare `--remote`, targets Production. See `docs/production-testing-isolation-report.md`.
