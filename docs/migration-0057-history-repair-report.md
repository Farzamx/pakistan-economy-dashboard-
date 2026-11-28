# Migration 0057: staging history repair

28 Nov 2026, staging `gtqxrqgwrmcvamhkbpvi` only.

## Pre-checks (all passed)

| Check | Result |
|---|---|
| Project | `peic_staging (gtqxrqgwrmcvamhkbpvi)`, echoed by every call |
| 0057 SQL hash | `4fea4e0a…`, unchanged since it was applied at 12:30:53 UTC (and since commit `1590380`) |
| 0057 effect present | live function catalog vs the verified post-0057 state: **0 ACL differences** across 46 functions |
| History before | 55 rows (0001–0055); last entries 0053, 0054, 0055 |
| Later migrations depending on the gap | none: 0057 is the newest file in `supabase/migrations/` |

## Repair

`npx supabase@3.1.0 migration repair 0057 --status applied --remote=gtqxrqgwrmcvamhkbpvi --workdir <repo>` at 13:08:55 UTC:

> "Repaired migration history: [0057] => applied"

0057 was **not** re-run.

## After

| Check | Result |
|---|---|
| History | **56 rows**; last is `0057 function_permission_hardening` (45 statements recorded) |
| Database state | function catalog vs before the repair: **0 differences** (the repair wrote only the history table) |

## Remaining history notes

- **0056a/0056b** (applied to staging) are intentionally **not** in the numbered history. The CLI accepts only numeric versions. They live in `supabase/proposed/` until their Production rollout, when they become numbered migrations.
- **Production** has no migration-history table, and none was created.
