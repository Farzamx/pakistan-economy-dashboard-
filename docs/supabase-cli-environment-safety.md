# Supabase CLI environment safety

28 Nov 2026.

## Finding (before)

`supabase/.temp/linked-project.json`, created 8 Aug and git-ignored, linked this checkout to **Production** (`jmephdhyglbsetdthgby`). Any `supabase` command that relies on the link, meaning `--linked` or a bare `--remote` (including `db push`, `migration repair`, `db query`), targeted Production by default.

## Change (local only; nothing changed in any Supabase project)

1. **Backed up** the previous link file privately, outside the repository: `C:\Users\farza\peic-incident-s1-evidence\cli-link-backup\linked-project.production.<timestamp>.json`. It holds the ref, name and organisation ID only, no credentials.
2. **Re-linked to staging:** `npx supabase@3.1.0 link gtqxrqgwrmcvamhkbpvi --workdir <repo>`. It wrote local files under `supabase/.temp/` (link file, project-ref, versions, pooler URL), all git-ignored.
3. **Verified:** `npx supabase db query --remote -f <select version> --read-only` reports `Target: project peic_staging (gtqxrqgwrmcvamhkbpvi)` and PostgreSQL 17.11.

No repository workflow depends on the link: no `--linked` in `.github/`, `scripts/` or `package.json`, and `supabase/.temp/` is in `.gitignore`.

## Rules from now on

- **Routine commands** default to staging.
- **Production work** (only when approved) must name it explicitly on **every** command: `--remote=jmephdhyglbsetdthgby`, ideally through a wrapper that refuses any other ref and refuses SQL mentioning staging. The 28 Nov S-1 runs used exactly that.
- **Never** `supabase db push` against Production (it has no migration-history table and would replay 0001…).
- **Read-only Production checks:** `db query --remote=jmephdhyglbsetdthgby --read-only -f <file>` (runs as `supabase_read_only_user`).

## Undo (if ever needed)

Copy the backup file back to `supabase/.temp/linked-project.json`, or run `supabase link jmephdhyglbsetdthgby`. Not recommended.
