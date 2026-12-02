# PEIC data freshness: root cause and repair plan

Investigated 29 Nov – 2 Dec 2026. **Read-only.** Nothing was triggered, re-run, backfilled or rescheduled, and no Production data, secret, schedule or migration was changed.

Written for: the owner, who decides which repairs to authorise.

## 1. Summary

| Pipeline | Stale? | Last successful run | Latest stored observation | Root cause | Confidence |
|---|---|---|---|---|---|
| Net liquid FX reserves (weekly) | **Yes, about 3 weeks behind** | 16 Nov 03:30 UTC | week of 6 Nov 2026 | The owner's laptop did not run the weekly task on 23 Nov (catch-up run failed instantly) or on 30 Nov | Run history: confirmed. Why the 23 Nov run failed: probable (see 4) |
| FRED monthly (Fed funds, US CPI, commodities) | Partly. Fed funds is current; US CPI YoY cannot advance (see 3.2) | 16 Nov 03:45 UTC | Fed funds 2026-10-31; US CPI YoY 2026-09-30 | Same scheduler failure; small data impact | Confirmed (history), probable (cause) |
| PBS CPI groups (12-group breakdown) | **No data is missing today**; the job is not scheduled | 6 Nov 17:27 UTC (the only run ever) | 2026-10-31 (current) | Never scheduled, by design: task template not registered, the script refuses `--write` without `PEIC_CONFIRM_WRITE_HOST`, activation is an open owner decision | Confirmed |
| **SBP daily ingestion (new finding)** | **Yes, since 28 Nov** | 28 Nov 07:03 UTC | about 28 Nov | Daily task on the laptop: last run 1 Dec ended `0x8007042B` (process ended unexpectedly); 2 Dec 08:00 run did not occur | Run history and task state: confirmed. Cause: probable |
| World Bank GDP | No | 22 Nov | current | Weekly task missed 23 and 30 Nov but data changes a few times a year | Confirmed |
| Yahoo gold (monthly) | No | 22 Nov | current | Monthly | Confirmed |

The three jobs named in the brief share one cause: the weekly Windows scheduled tasks on the owner's laptop. SBP's daily ingestion, which the Overview and most public pages depend on, is now affected by the same cause and is the most urgent item.

## 2. How data reaches the site

- **Ingestion runs locally.** SBP EasyData is blocked by Cloudflare for Vercel and GitHub (`docs/local-ingestion-setup.md`), so Windows Task Scheduler tasks on the owner's laptop run `scripts/ingest*.ts` and write to Production Supabase. Vercel crons only run the watchdogs, FX revalidation, the calendar sync and notifications.
- **Every job writes a row to `cron_run_log` only at the end** of a successful or failed run (`logCronRun`). A task that cannot start, loses the network early, or is killed leaves **no row**. That is why "no row" and "task did not run" look identical.
- **Scripts exit before logging** on a missing `NOTIFICATION_WORKER_SECRET` or `FRED_API_KEY`, and `main().catch` prints and exits 1 without a log row.
- **Watchdogs** (`src/lib/ingestionWatchdog.ts`, Vercel cron 09:00 UTC, run time about 09:11) raise an alert when the last success is older than `staleAfterHours`: SBP 36 h, FRED, net liquid reserves and PBS CPI groups 216 h (9 days), Yahoo gold 912 h.

## 3. Evidence

### 3.1 Net liquid reserves and FRED

`cron_run_log` (read-only, job name, start time and status only):

| Job | Runs in the last 60 days | Last run | Last success |
|---|---|---|---|
| `netliquidreserves-ingestion` | Mondays 03:30 UTC: 19 Oct, 2 Nov, 16 Nov (all success) | 16 Nov | 16 Nov |
| `fred-monthly-ingestion` | Mondays 03:45 UTC: 19 Oct, 2 Nov, 16 Nov (all success) | 16 Nov | 16 Nov |

The Mondays of 9 Nov, 23 Nov and 30 Nov have no row. The 23 Nov catch-up attempt left no row either (section 4).

Stored data (`canonical_observations`, period only): net liquid reserves latest **2026-11-06**; Fed funds latest **2026-10-31**; US CPI YoY latest **2026-09-30**. SBP has since published newer weekly reserves (week ended 13 Nov, reported publicly by TechJuice and Mettis), so the reserves gap is genuine.

**FRED US CPI:** BLS published October 2026 CPI on 10 Nov. The stored series cannot produce its 12-month change because the year-earlier month (October 2025) is not in the series, so a re-run would not advance `usCpiInflation` either. This needs a data decision (show the monthly index, or the three-month annualised rate), not a re-run.

### 3.2 PBS CPI groups

One run ever: 6 Nov 17:27 UTC (the F.2b incident). 26 series, latest 2026-10-31. October is the latest month PBS has published (November CPI is due about 1 Dec 2026), so **no values are missing yet**. The watchdog's weekly floor has been failing daily since 15 Nov because a never-scheduled job never logs.

### 3.3 SBP daily ingestion (new)

| Date (UTC) | `sbp-local-ingestion` | `sbp-ingestion-watchdog` |
|---|---|---|
| 21 – 28 Nov | success on 21, 22, 23, 24, 25, 26, 28 | success |
| 29 Nov | no run | success (36 h window) |
| **30 Nov** | no run | **failure** |
| **1 Dec** | no run logged | **failure** |

The watchdog is working as designed and has been alerting since 30 Nov.

### 3.4 Task Scheduler (local, read-only, 2 Dec 2026)

| Task | Last run (local) | Last result | Next run | Missed |
|---|---|---|---|---|
| PEIC SBP Ingestion | 1 Dec 08:46:55 | `0x8007042B` (process ended unexpectedly) | 3 Dec 08:00 | 1 |
| PEIC - Net Liquid FX Reserves Ingestion | 23 Nov 13:15:02 | `0x1` | 7 Dec 08:30 | 1 |
| PEIC - FRED Monthly Ingestion | 23 Nov 13:15:02 | `0x1` | 7 Dec 08:45 | 1 |
| PEIC - World Bank GDP Ingestion | 23 Nov 13:15:02 | `0x1` | 7 Dec 08:15 | 1 |
| PEIC - Yahoo Gold Monthly Ingestion | 22 Nov 13:57:31 | `0x0` | 3 Dec 09:00 | 0 |

All three weekly tasks have `StartWhenAvailable` and `WakeToRun` set, Monday triggers (08:15 / 08:30 / 08:45 Pakistan time), and no output-log redirection.

## 4. Root cause

1. **The machine was not running and connected when the tasks fired.** A laptop that is off, asleep or offline at 08:15–08:45 on a Monday misses the run. `StartWhenAvailable` should then run the task at the next opportunity, but the catch-up on 23 Nov at 13:15:02 failed for all three tasks **at the same second**, including the World Bank task, which needs no API key. A failure that identical across unrelated scripts points to the environment at that moment (network not yet up after wake or logon), not to any script or credential. The tasks then wrote no row because both the network fetch and the log write need the network.
2. **The 30 Nov Monday run did not happen at all** (last run still 23 Nov), and the SBP task's 1 Dec run was terminated mid-run (`0x8007042B`, "The process terminated unexpectedly"), consistent with the laptop sleeping, shutting down or the user logging off during the run.
3. **No log survives a failed start.** Tasks do not redirect output and the scripts log only at the end, so the cause of the 23 Nov failure **cannot be proven from available evidence**. It is the most probable explanation, not a confirmed one.
4. **Detection works, recovery does not.** The watchdogs found every stale job within 1 – 3 days. Nothing automated restarts a missed job.

### Not the cause

- Credentials: the required variable names exist in the laptop's `.env.local` (values were not read); all tasks use the same set.
- Code regressions: the scripts ran successfully on 16 Nov and 28 Nov with unchanged logic.
- Production database: no errors, constraint failures or permission failures appear in the run log.

## 5. Impact on the public site

- **Net liquid reserves** shows "stale" on the Overview and the landing ticker will label it " · stale" once the freshness engine marks it a problem. It is the one visibly stale series on public pages.
- **SBP-sourced daily series** (policy rate, USD/PKR interbank, T-bill yields) will show as stale once past their windows, which will happen before or soon after deployment unless the SBP task runs again.
- **Monthly series** (CPI, reserves, remittances, trade) are current relative to what SBP and PBS have published.
- The landing ticker now labels stale or saved values instead of presenting them as current (see `docs/peic-predeployment-marketing-fixes.md`).

## 6. Repair plan (not executed)

### Owner actions (laptop)

1. Run `npm run ingest:sbp` now in a terminal (or let the 3 Dec 08:00 task run) and confirm a `sbp-local-ingestion` success row appears. **Needed before deployment so the Overview is not stale on day one.**
2. In Task Scheduler, for each PEIC task, enable **Start only if the following network connection is available** and **Run task as soon as possible after a scheduled start is missed** (already set). Add a **Delay task for up to 5 minutes** to the trigger so it does not fire during wake-up. Keep the laptop on charge and awake at the trigger time, or move the weekly triggers to a time it is reliably on.
3. Redirect each task's output to a log file (append `>> C:\peic-logs\<task>.log 2>&1` to the command the task already runs). Without this the next failure will be as undiagnosable as the last.
4. Net liquid reserves: SBP publishes weekly (usually on a Thursday), so add a Thursday trigger (or run daily and rely on idempotent writes) so a missed Monday does not cost a week.
5. Run the three weekly ingestions once manually after the SBP run, in this order: net liquid reserves, FRED, World Bank. This is a write to Production and was **not** done here.
6. Decide on PBS CPI groups: activate the task (needs `PEIC_CONFIRM_WRITE_HOST` and registering the template) or accept manual runs after each PBS release. Until then the Methodology page says the 12-group breakdown is imported by hand.

### Code changes (small, reviewable, none applied)

1. **Log failures**: wrap `main()` in each `scripts/ingest*.ts` so a fatal error writes a `failure` row to `cron_run_log` (best effort) before exiting 1. Today a failure is indistinguishable from a missed run.
2. **Pre-flight**: fail with a readable message and a non-zero code when the network is unreachable, instead of an unhandled fetch error.
3. **Watchdog message**: include the Task Scheduler task name and `LastTaskResult` hint in the alert text so the owner knows where to look.
4. **FRED US CPI**: store the monthly index and compute the 12-month change only when both months exist, or show the three-month annualised change when they do not.

### Longer term

Move the weekly jobs to a hosted runner where the source allows it (FRED, World Bank and Yahoo can run from a hosted runner; SBP EasyData is blocked for Vercel and GitHub, so SBP stays on the laptop or moves to a self-hosted runner with its own network egress).

## 7. What was and was not done

Done (all read-only):

- `cron_run_log` queried through the read-only wrapper, target confirmed as the Production project, only job name, start time and status columns.
- `canonical_observations` queried for latest observation period per indicator only.
- Local Task Scheduler state read; `.env.local` variable **names** checked, values never read.
- Public pages fetched with ordinary GET requests.

Not done: no import was triggered or re-run, no backfill, no cron schedule change, no migration, no secret change, no deploy, no push.

Evidence files (outside the repo): `C:\Users\farza\peic-incident-s1-evidence\freshness\` and `...\predeploy-fixes\`.
