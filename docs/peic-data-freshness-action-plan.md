# PEIC data freshness action plan

2 Dec 2026. Read-only investigation. **I ran no ingestion, triggered no job, changed no Windows Task Scheduler setting and wrote nothing to Production.** Supersedes the repair section of `docs/peic-data-freshness-root-cause.md` with what was learned from the actual task definitions.

Written for: the owner, who has to make the changes on the ingestion laptop.

Labels: **[V]** verified · **[L]** file added locally (not registered, not run) · **[R]** recommendation · **[O]** owner action · **[N]** not accessible or not tested.

## 1. Where each pipeline stands (2 Dec 2026, 16:02 UTC) **[V]**

| Pipeline | Latest stored observation | Last successful run (UTC) | Watchdog | Public effect |
|---|---|---|---|---|
| SBP daily (rates, CPI via SBP, reserves, trade, M2, credit …) | M2 and private credit 20 Nov; policy rate 26 Oct; monthly series to 31 Oct | **2 Dec 07:50** (recovered; before that 28 Nov 07:03) | green since 2 Dec | Current; daily series were stale 29 Nov – 2 Dec |
| Net liquid reserves (weekly, SBP) | **6 Nov** | 16 Nov 03:30 | failing | Shown as "stale" on the landing page and Overview; about four weeks behind |
| FRED monthly | Fed funds 31 Oct; US CPI 30 Sep | 16 Nov 03:45 | failing | Small effect; US CPI's 12-month change cannot advance (year-earlier month not stored) |
| World Bank GDP | annual, 2025 | 22 Nov 08:57 | green | Current (annual data) |
| Yahoo gold (monthly) | 31 Oct | 22 Nov 08:57 | green | Current |
| PBS CPI groups (12-group breakdown) | 31 Oct | 6 Nov 17:27 (the only run ever) | failing by design | Current: October is the latest PBS month |

("Failing" watchdogs are the alert doing its job: a stale job raises one daily.)

## 2. Why they fail: the task definitions **[V]**

Read from the laptop's Task Scheduler (names, settings and command lines only; no secrets):

| Setting | SBP task (works best) | Net liquid reserves, FRED, World Bank (all three read; the monthly gold task has the same settings) |
|---|---|---|
| Triggers | Daily 08:00 **and** at logon (2-minute delay) | Weekly, Monday 08:15–08:45 only (gold: one monthly trigger) |
| Run only if a network is available | **Yes** | **No** |
| Restart on failure | **3 times** | **0** |
| Start when available (catch up a missed run) | Yes | Yes |
| Wake to run | Yes | Yes |
| Run as | Interactive (only while you are logged on) | Interactive (same) |
| Output redirected to a file | No | No |
| Command | `F:\node.exe …\tsx\dist\cli.mjs …\scripts\<name>.ts` | same pattern |

What that explains:

1. **23 Nov, 13:15:02.** `StartWhenAvailable` ran all three weekly tasks at the same second after a missed Monday. They have no network condition and no retry, so if the network was not yet up they failed at once (exit code 1) and, because each script writes its database log row only at the **end**, left no trace. That matches the evidence exactly (three tasks, same second, no log rows). It is the best-supported explanation; **it is not proven**, because no log exists.
2. **30 Nov.** The Monday trigger did not run at all (last run still 23 Nov). The tasks run only while you are logged on, and they have no second trigger to catch a missed one except the next Monday.
3. **1 Dec.** The SBP task, which does have the safeguards, was ended mid-run (`0x8007042B`, "the process terminated unexpectedly"): consistent with the machine sleeping, shutting down or you logging off during the run. **Not proven.** It recovered when run by hand on 2 Dec.
4. **A weekly cadence is fragile for a weekly source.** SBP publishes the weekly reserves once a week; one missed Monday costs a full week.

## 3. What does not need to change

- **Scripts and watchdogs.** They worked: every stale job was caught within one to three days. Retry and isolation inside a run are in place (per `docs/local-ingestion-setup.md`).
- **Database writes.** No error, constraint or permission failure appears in the run log.
- **Credentials.** The required names exist; all tasks use the same set.

I considered making the scripts write a failure row to the database on a fatal error. **I did not**: when the network is down (the likely cause) the log write fails too, and when the secret is missing the script cannot authenticate. A local log file captures both cases, which is what the wrapper below does.

## 4. Recommendations **[R]**

### 4.1 Persistent logs and clear timestamps **[L]**

`ops/ingestion-wrapper/run-ingestion.cmd` (added, not registered). It waits up to about three and a half minutes for the network, then runs the same command the task ran, appends everything to `C:\peic-logs\<script>.log` with start and end timestamps and the exit code, and returns that exit code so Task Scheduler still records success or failure. It prints no environment values.

### 4.2 Network condition, startup delay and retries

Give the weekly tasks the safeguards the SBP task already has: **run only if a network is available**, **restart up to 3 times at 10-minute intervals**, and a **second trigger at logon with a 2-minute delay** so a missed run is picked up as soon as you log in.

### 4.3 Schedule

| Job | Today | Recommended |
|---|---|---|
| SBP daily | Daily 08:00 + logon | Keep. Add the wrapper |
| Net liquid reserves | Monday 08:30 | **Thursday 08:30** (SBP's weekly release is usually Thursday) **and** Monday 08:30 as the catch-up, plus logon |
| FRED | Monday 08:45 | Monday 08:45 + logon (monthly data; weekly collection is enough) |
| World Bank | Monday 08:15 | Keep weekly + logon (annual data) |
| Yahoo gold | monthly | Keep |
| PBS CPI groups | not scheduled | Your decision (§6); template at `ops/scheduled-tasks/peic-pbs-cpi-groups-ingestion.xml` |

### 4.4 Watchdog alerts

The watchdog already raises one alert per stale job per day. Recommended wording change, **not implemented**: add the task name and "check `C:\peic-logs\<script>.log` and Task Scheduler's Last Run Result" to the alert, so the owner knows where to look.

### 4.5 A visible freshness dashboard

- **Exists [V]:** `/admin/system-health` (admin only) shows ingestion and freshness; every public indicator shows its own freshness badge.
- **Recommended:** a short public **data-status page**: for each source, the last successful update and its expected rhythm, using the same freshness engine as the badges. It reassures visitors when a figure is stale and costs no new data. It needs an access-policy decision and its own review, so **it is not built here**.

### 4.6 Longer term

FRED, World Bank and Yahoo can run from a hosted runner (for example a scheduled GitHub Action) because they are reachable from there; SBP EasyData is blocked for Vercel and GitHub (`docs/local-ingestion-setup.md`), so SBP and the weekly reserves stay on the laptop or move to a self-hosted runner. That is a cost and secrets decision for you; nothing was set up.

## 5. Owner steps, in order **[O]**

Read each step before running anything. I have run none of them.

**Step 1: put the wrapper where the tasks can use it.** The file is already in the repository at `C:\ECONOMY DASHBOARD\pakistan-economy-dashboard\ops\ingestion-wrapper\run-ingestion.cmd` (after the branch is merged; until then it exists only on the feature branch). If you prefer to copy it, it only needs the repository and `F:\node.exe`.

**Step 2: harden the three weekly tasks** (the monthly gold task would benefit from the same two settings; add it to the list if you want) (PowerShell, as the user who owns the tasks; it changes settings only, not commands):

```powershell
$names = 'PEIC - Net Liquid FX Reserves Ingestion','PEIC - FRED Monthly Ingestion','PEIC - World Bank GDP Ingestion'
foreach ($n in $names) {
  $t = Get-ScheduledTask -TaskName $n
  $t.Settings.RunOnlyIfNetworkAvailable = $true
  $t.Settings.RestartCount = 3
  $t.Settings.RestartInterval = 'PT10M'
  # -User matters: without it the trigger means "any user logs on", which needs an elevated (administrator) prompt.
  $logon = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
  $logon.Delay = 'PT2M'
  Set-ScheduledTask -TaskName $n -Settings $t.Settings -Trigger (@($t.Triggers) + $logon) | Out-Null
}
Get-ScheduledTask -TaskName $names | Select-Object TaskName, @{n='Network';e={$_.Settings.RunOnlyIfNetworkAvailable}}, @{n='Restarts';e={$_.Settings.RestartCount}}, @{n='Triggers';e={$_.Triggers.Count}}
```

Check the last command's output shows `Network True`, `Restarts 3`, `Triggers 2` for each. If `Set-ScheduledTask` complains about the trigger type, make the same change in the Task Scheduler window: Conditions tab, "Start only if the following network connection is available"; Settings tab, "If the task fails, restart every 10 minutes, up to 3 times"; Triggers tab, New, "At log on", Delay task for 2 minutes. (On 4 Dec the task object this builds was validated in memory, without registering anything: two triggers, network condition on, three restarts every 10 minutes. **`Set-ScheduledTask` itself has not been run**, so verify the result as described.) Run it once: running it twice would add a second log-on trigger.

**Step 3: point each task at the wrapper** (Actions tab, Edit): Program `cmd.exe`, Arguments `/c ""C:\ECONOMY DASHBOARD\pakistan-economy-dashboard\ops\ingestion-wrapper\run-ingestion.cmd" ingestNetLiquidReserves` (use `ingestFred` and `ingestWorldBank` for the other two; `ingestSbp` for the SBP task, optional). Start in: the repository folder.

**Step 4: add the Thursday trigger** for the reserves task (Triggers tab: New, Weekly, Thursday 08:30).

**Step 5: refresh the data once, by hand, in this order** (this is a Production write you are authorising, not me): net liquid reserves, FRED, World Bank. Use the same command each task runs, or run each task from Task Scheduler ("Run").

**Step 6: confirm.**
- Task Scheduler: Last Run Result `0x0` for each.
- `C:\peic-logs\<script>.log`: a `START` line, the script's output, an `END … exit=0` line.
- Next morning (after 09:11 UTC) the watchdogs for reserves and FRED turn green.
- The landing ticker's FX reserves cell loses its "stale" label once the stored week is recent.

**Step 7: decide on the PBS 12-group import.** Either register the task from the template (needs the `PEIC_CONFIRM_WRITE_HOST` setting and a review of `docs/pbs-cpi-ingestion-operations.md`), or run the import by hand after each monthly PBS release and keep saying so on the Methodology page (it does today).

## 6. Decisions **[O]**

1. PBS CPI groups: schedule or run by hand (Step 7).
2. A public data-status page (§4.5).
3. Move FRED, World Bank and Yahoo to a hosted runner (§4.6).

## 7. What the public site does meanwhile **[V]**

It never invents a value. A figure past its window carries a "stale" label (landing ticker, indicator badge); a stored snapshot is labelled "saved figure"; a series with no valid value is left out. No stale figure was replaced, edited or hidden in this phase.

## 8. How I will know it worked **[R]**

Success rows in `cron_run_log` at the expected cadence (daily for SBP, weekly for the rest); no watchdog failure for 14 consecutive days; `C:\peic-logs` containing an `END … exit=0` for every trigger; and no "stale" label on a series whose source has published.
