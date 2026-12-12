# SBP EasyData runner — architecture, install and operations (Phase 6)

Status, 12 Dec 2026: **implemented on branch `feat/phase6-sbp-autonomous-ingestion`, validated on Staging, not active anywhere
in Production.** Migration 0066 is applied to Staging only. The laptop task `PEIC SBP Ingestion` (the daily full sweep) is
unchanged and remains the production mechanism and, after any switch-over, the fallback.

## 1. What runs

`scripts/ingestSbp.ts` has two modes. Both share one host lock, one request gate and the same idempotent ledger writes.

| Mode | Command | Job name in `cron_run_log` | What it does | SBP requests |
|---|---|---|---|---|
| Sweep (existing) | `npx tsx scripts/ingestSbp.ts` | `sbp-local-ingestion` | Fetches every SBP series' `/data`, writes only changed periods, then records "data" publication evidence per series | ~22 per run, 5 in parallel |
| Targeted (new) | `npx tsx scripts/ingestSbp.ts --targeted` | `sbp-publication-check` | Reads the ledger and the publication registry; asks SBP `/meta` ("Available Upto") only for series that can have news; ingests exactly the series SBP has published beyond the ledger; verifies the ledger reached that period | at most 6 series per run (highest priority first; the rest wait for the next run, unrecorded): worst case 24 requests, typically 2–6, 2.5 s apart |

Both accept `--only=label1,label2` (labels as in the script, e.g. `remittances,currentAccount`) for manual recovery.

### Safety properties (all tested; see section 8)

- **No duplicates.** Ingestion goes through `ingest_raw_observation` / `resolve_canonical_observation`. A period with the same
  value writes nothing, and a changed value writes one revision with an audit trail. A repeated run is a no-op.
- **Rate limit respected.** SBP's Cloudflare edge blocks bursts: on 12 Dec, about 28 back-to-back requests led to every
  request returning 403, and the block cleared within 45 minutes. The first 403 or 429 trips a circuit breaker: no retry, and no
  further SBP request in that run. The cause is reported as `source-unavailable`.
- **Single instance.** `%TEMP%\peic-sbp-easydata-runner.lock` is created exclusively, and a run that finds it held logs
  `skipped` and exits 0. A lock left behind by a killed run is taken over once its process is gone, or once it is older than
  90 minutes.
- **Bounded.** The script stops itself after 25 minutes and logs a failure; the Task Scheduler limit is 30 minutes.
- **Restart-safe.** It waits for the network before the first request. `StartWhenAvailable` runs a missed trigger after boot
  or wake. All writes are idempotent, so a run cut off midway is simply completed by the next one.
- **Nothing invented.** A publication date comes only from SBP's own `/meta` or `/data`. Where neither has been seen, the
  admin page says **unknown**. Data-endpoint evidence never moves a known published period backwards.

## 2. Publication intelligence (registry + admin + alerts)

Migration `0066_source_publication_registry.sql` adds:

- **`source_publication_status`**: one row per indicator, holding the latest period SBP says it has published, when that
  period was first seen, and the last check and its outcome (`ok`, `source-unavailable`, `credentials-rejected`,
  `metadata-unavailable`, `metadata-ambiguous`).
- **`source_publication_alerts`**: deduplicated alerts, at most one open alert per indicator and condition. Severity only
  ever increases. Alerts resolve automatically when their condition clears, and resolved alerts are purged after 180 days.

Both tables have RLS enabled with no policies, and no grants to `anon` or `authenticated`. Access is only through five
SECURITY DEFINER functions that check the worker secret. The runner needs no service-role key.

The admin **System Health → Data Freshness** table gains three columns: **SBP Published**, **Publication** and **Source
Check**. They separate the four situations:

| Situation | Admin "Publication" | Alert |
|---|---|---|
| A. SBP has not published anything newer | `awaiting publication` (or `current`) | none, ever; `publication-overdue` only once the freshness engine calls the series stale |
| B. SBP published, PEIC has not ingested | `published, not ingested` | `published-not-ingested`: a warning after 12 h, critical after 72 h |
| C. Ingestion is failing | `ingestion failed` | `ingestion-failing`: critical after 3 consecutive failed ingestions |
| D. SBP cannot be reached | `source unavailable` | `source-unavailable`: a warning after 48 h without a successful check (critical after 7 days); a rejected API key is critical at once; a series never checked successfully needs 3 failed checks first |

Alerts are evaluated by the existing Vercel cron `/api/cron/sbp-ingestion-watchdog` (job `sbp-publication-alerts`). The
admin receives **one digest e-mail** per run, covering only alerts that are new or escalated, or that have been open
without a reminder for 72 h. If the registry is not deployed (migration 0066 is absent), this step logs `skipped` and
changes nothing.

## 3. Architecture options (measured 12 Dec 2026)

| Option | Reaches SBP? | Cost | Reliability | Security | Verdict |
|---|---|---|---|---|---|
| **Laptop (current)** | Yes | $0 | Poor: sleep or hibernate, logged-off periods, travel | Credentials in `.env.local` beside the Production values | Keep as the fallback |
| **A. Always-on Windows host** (spare PC or mini-PC) + Task Scheduler | Yes (the same software path as the laptop) | Hardware already owned, or about $150–250 once; about $2–4/month electricity | Good, if on a UPS with auto-logon or "run whether logged on or not" | A dedicated checkout with a minimal `.env.local` (section 5) | **Recommended next step if a machine is available** |
| **B. GitHub-hosted Actions runner** | **Yes, unauthenticated.** Run 48967428185: Windows and Ubuntu runners, `/data` and `/meta`, 3 requests per job, all got SBP's origin 401 (no Cloudflare block). The authenticated path is not yet tested | $0 (public repository) | Scheduled workflows are delayed and sometimes skipped; this needs several cron entries or an external trigger | Secrets in a GitHub Environment restricted to `main` | **Strong candidate.** Needs the owner to add secrets, then one authenticated Staging run |
| B′. GitHub *self-hosted* runner | Yes | $0 + the host | Same as A | **Not recommended**: the repository is public, so pull requests from forks could run code on the host | Rejected |
| **C. Cloud Windows VM** (Azure B2s or AWS t3.small with a Windows licence) | Unverified: data-centre IPs are more likely to be challenged | About $30–70/month + patching | Good | One more server to secure | Not recommended |

**Recommendation.** Run the targeted mode on GitHub-hosted runners (B) once the owner has added the secrets and one
authenticated Staging run has passed. Keep the laptop sweep as the fallback until about 2 weeks of B runs are clean in
`cron_run_log`. Use A if B's authenticated requests turn out to be blocked. Nothing in this phase changes Production; each
step is a separate release decision.

## 4. Install — Option A (Task Scheduler on an always-on Windows host)

1. Install Node 24 LTS and Git. Clone the repository into a **dedicated directory** (for example `C:\peic-runner`), not the
   development checkout. Then run `npm ci`.
2. Create `C:\peic-runner\.env.local` containing **only** these four variables:
   `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NOTIFICATION_WORKER_SECRET`, `SBP_EASYDATA_API_KEY`.
   No service-role key and no other Production values. Restrict the file to the runner account:
   `icacls C:\peic-runner\.env.local /inheritance:r /grant:r "%USERNAME%:R"`.
   Type the values in on the host itself. Never paste them into chat, tickets or Git.
3. Test by hand: `npx tsx scripts/ingestSbp.ts --targeted --only=policyRate`. Expect `1 SBP request(s)` and exit code 0.
4. Render `ops/scheduled-tasks/peic-sbp-publication-check.xml`: replace `{{NODE_EXE}}` (for example
   `C:\Program Files\nodejs\node.exe`) and `{{REPO_DIR}}` (`C:\peic-runner`). Import it with
   `schtasks /Create /XML rendered.xml /TN "PEIC - SBP Publication Check"`.
5. Optionally move the daily sweep here as well (the existing `PEIC SBP Ingestion` task, pointed at `C:\peic-runner`), then
   disable the laptop's copy. Never run both sweeps from two hosts: the ledger stays correct, but the request budget doubles.

**Schedule.** Targeted runs daily at 10:30, 14:30, 18:30 and 22:30 PKT; the sweep stays daily at 08:00 PKT. That is about
22 + 4×(2–6) SBP requests a day, spread out.

## 4b. Option B — first authenticated test on GitHub (Staging only)

The workflow `.github/workflows/sbp-runner-staging-test.yml` is for this test only.

- **What runs it:** pushing `.github/sbp-runner-staging-test/request.txt` to the Phase 6 branch. The file holds 1–6
  comma-separated series labels. There is no schedule and no manual dispatch, and pushing the workflow file itself does
  not run it.
- **Where it runs:** `windows-latest`, using Windows' own `curl.exe`.
- **What it does:** a targeted run, then a repeat run that must write nothing.
- **Safety:**
  - it refuses to start unless the Supabase URL **and** the anon key's own `ref` claim are the Staging project's;
  - it reads secrets from the GitHub Environment `sbp-runner`;
  - runs queue instead of overlapping, and the job is killed at 30 minutes.

Environment secrets (exact names, read by the runner code):

| Secret | Value (Staging) | Where to find it |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | `https://<staging-ref>.supabase.co` | Supabase dashboard → Staging project → Project Settings → API |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | the Staging **legacy anon** key (a JWT) | same page, "Legacy API keys" → `anon` `public` |
| `NOTIFICATION_WORKER_SECRET` | the Staging `notification_worker` secret | Supabase dashboard → **Staging** project → SQL editor: `select value from public.internal_secrets where key = 'notification_worker';` (copy it straight into the GitHub form; do not save it anywhere else) |
| `SBP_EASYDATA_API_KEY` | the SBP EasyData API key | the EasyData portal account (the same key the laptop uses; SBP has no "Staging" key) |

## 5. Credentials

- The runner uses the anon key plus the worker secret, the same rights the laptop runner already has. It does not use a
  service-role key.
- Planned least-privilege follow-up: a dedicated ingestion secret instead of the shared `notification_worker` secret. This
  needs changes to security-definer functions, so it is planned for a later phase.
- GitHub (option B): store the four values as **Environment secrets** in an environment (for example `sbp-runner`) restricted
  to the `main` branch, with no access from `pull_request` workflows.
- Logs never contain secrets. The summary line includes counts and periods only; SBP URLs are logged without `api_key`.

## 6. Logs and diagnosis

- Each run writes one row to `cron_run_log`: `sbp-publication-check` for targeted runs and `sbp-local-ingestion` for sweeps.
  The row holds a one-line summary: counts, newly published periods, recovery results, `N SBP request(s)`, duration and
  `runner=<PEIC_RUNNER_NAME>`.
- Admin: **/admin/system-health** → Data Freshness (Publication and Source Check columns), Cron jobs.
- Task Scheduler "Last Run Result": `0x0` means success or skipped; `0x1` means failure (read the `cron_run_log` row).

| Symptom | Meaning | Action |
|---|---|---|
| `credentials-rejected — SBP rejected the API key (HTTP 401)` | The SBP key is wrong or expired | Renew the key in the EasyData portal and update `.env.local` or the GitHub secret |
| `blocked at SBP's Cloudflare edge (HTTP 403)` / 429 | Rate limit, or the IP is challenged | Wait at least 1 hour; do not loop runs. If it persists on one host, use another option |
| `Database credentials rejected (worker secret); no SBP request was made`, exit 1, **no `cron_run_log` row** | Wrong `NOTIFICATION_WORKER_SECRET` | Correct the secret. The watchdog alerts if runs stop |
| `registry is not deployed (migration 0066)` | Migration missing on that database | Expected before 0066 is released. The sweep still ingests |
| `metadata says X is published but the data endpoint served only Y` | SBP `/meta` is ahead of `/data` | Re-run later; it alerts if it persists for 3 runs |
| `skipped — another run held the host lock` | Overlap | None needed. If it repeats for more than 90 minutes, check for a hung `node` process |

## 7. Recovery, disabling, fallback

- **Recover a series:** `npx tsx scripts/ingestSbp.ts --targeted --only=<label>`. To re-fetch regardless of the registry, use
  `npx tsx scripts/ingestSbp.ts --only=<label>`.
- **Disable:** `schtasks /Change /TN "PEIC - SBP Publication Check" /DISABLE`. On Vercel, the publication-alert step needs no
  switch: it is inert without migration 0066, and the rollback is `supabase/rollbacks/0066_source_publication_registry_down.sql`.
- **Laptop fallback:** the laptop `PEIC SBP Ingestion` task is left untouched. If a new runner misbehaves, disable it; the
  laptop continues exactly as before.

## 8. Validation (Staging, 12 Dec 2026)

These runs used the real runner against Staging (`gtqxrqgwrmcvamhkbpvi`), from this laptop, 18 SBP requests in total, with no
403s. They covered: a first run backfilling 3 series; a repeat run (2 requests, no writes); a lock held by a live process
(`skipped`, exit 0, the other run's lock left in place); a stale lock from a dead process (taken over and released); an
invalid SBP key (`credentials-rejected`, exit 1); an invalid DB secret (exit 1, 0 SBP requests); a sweep recording data
evidence without overwriting `/meta` evidence; and the full alert lifecycle (opened → one digest → targeted recovery →
resolved, nothing re-sent). Evidence is kept outside the repository, in the Phase 6 evidence folder.
