@echo off
rem PEIC ingestion wrapper for Windows Task Scheduler (growth phase, 2 Dec 2026; corrected 4 Dec 2026; docs/peic-data-freshness-action-plan.md).
rem
rem STATUS: A FILE IN THE REPOSITORY. NOTHING USES IT until the owner points a task at it (see the action plan, section 5). It changes no task.
rem
rem WHY. The ingestion tasks run a script with no output redirection, and the scripts write a database log row only at the END of a run. A run that
rem cannot start properly (no network just after wake or logon, a drive that is not ready) therefore leaves no trace at all: on 23 Nov 2026 three tasks
rem failed in the same second with exit code 1 and nothing explained why. This wrapper keeps a log file and the exit code of every run.
rem
rem USAGE (the task's "Program/script" is cmd.exe; "Add arguments" is):
rem     /c ""C:\ECONOMY DASHBOARD\pakistan-economy-dashboard\ops\ingestion-wrapper\run-ingestion.cmd" ingestFred"
rem The one argument is the script's name without .ts: ingestSbp, ingestNetLiquidReserves, ingestFred, ingestWorldBank, ingestYahooGold.
rem
rem It waits up to about 3.5 minutes for the network (pinging a neutral host), so a run triggered by wake or logon does not start before the network is
rem up, then runs the same command the task ran before, appends everything the script prints to a log file with timestamps, and returns the script's
rem exit code so Task Scheduler still records success or failure. The wrapper itself prints no environment value. The log holds whatever the script
rem prints: the ingestion scripts do not print keys (SBP errors report exit codes only; a failed fetch does not include the request URL), but treat the
rem log folder as private and do not share a log without reading it.
rem
rem Optional overrides, for a moved node.exe and for testing without real ingestion: PEIC_NODE, PEIC_REPO, PEIC_LOGDIR, PEIC_PING_HOST, PEIC_MAX_TRIES.
rem The delay uses ping, not "timeout": timeout exits immediately with an error when input is redirected, which would skip the wait unattended.

setlocal
set "SCRIPT=%~1"
if "%SCRIPT%"=="" (
  echo usage: run-ingestion.cmd ^<scriptName without .ts^>
  exit /b 2
)
if not defined PEIC_NODE set "PEIC_NODE=F:\node.exe"
if not defined PEIC_REPO set "PEIC_REPO=C:\ECONOMY DASHBOARD\pakistan-economy-dashboard"
if not defined PEIC_LOGDIR set "PEIC_LOGDIR=C:\peic-logs"
if not defined PEIC_PING_HOST set "PEIC_PING_HOST=1.1.1.1"
if not defined PEIC_MAX_TRIES set "PEIC_MAX_TRIES=18"
if not exist "%PEIC_LOGDIR%" mkdir "%PEIC_LOGDIR%"
set "LOG=%PEIC_LOGDIR%\%SCRIPT%.log"

echo [%date% %time%] START %SCRIPT% >> "%LOG%"

set /a TRIES=0
:waitnet
ping -n 1 -w 2000 %PEIC_PING_HOST% >nul 2>&1
if not errorlevel 1 goto netok
set /a TRIES+=1
if %TRIES% GEQ %PEIC_MAX_TRIES% (
  echo [%date% %time%] NO NETWORK after %TRIES% attempts: continuing anyway, the script will report its own failure >> "%LOG%"
  goto run
)
rem about 10 seconds
ping -n 11 127.0.0.1 >nul 2>&1
goto waitnet
:netok
echo [%date% %time%] network ok after %TRIES% waits >> "%LOG%"

:run
cd /d "%PEIC_REPO%"
if errorlevel 1 (
  echo [%date% %time%] END %SCRIPT% exit=3 repository folder not found >> "%LOG%"
  exit /b 3
)
"%PEIC_NODE%" "%PEIC_REPO%\node_modules\tsx\dist\cli.mjs" "%PEIC_REPO%\scripts\%SCRIPT%.ts" >> "%LOG%" 2>&1
set "RC=%ERRORLEVEL%"
echo [%date% %time%] END %SCRIPT% exit=%RC% >> "%LOG%"
endlocal & exit /b %RC%
