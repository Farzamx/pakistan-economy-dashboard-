@echo off
rem PEIC ingestion wrapper for Windows Task Scheduler (growth phase, 2 Dec 2026; docs/peic-data-freshness-action-plan.md).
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
rem It waits up to about 3 minutes for the network (pinging a neutral host), so a run triggered by wake or logon does not start before the network is up,
rem then runs the same command the task ran before, appends everything it prints to a log file with timestamps, and returns the script's exit code
rem so Task Scheduler still records success or failure. It never prints environment values.
rem
rem Override the node location with PEIC_NODE if it moves (the existing tasks use F:\node.exe).

setlocal
set "SCRIPT=%~1"
if "%SCRIPT%"=="" (
  echo usage: run-ingestion.cmd ^<scriptName without .ts^>
  exit /b 2
)
if not defined PEIC_NODE set "PEIC_NODE=F:\node.exe"
set "REPO=C:\ECONOMY DASHBOARD\pakistan-economy-dashboard"
set "LOGDIR=C:\peic-logs"
if not exist "%LOGDIR%" mkdir "%LOGDIR%"
set "LOG=%LOGDIR%\%SCRIPT%.log"

echo [%date% %time%] START %SCRIPT% >> "%LOG%"

set /a TRIES=0
:waitnet
ping -n 1 -w 2000 1.1.1.1 >nul 2>&1
if not errorlevel 1 goto netok
set /a TRIES+=1
if %TRIES% GEQ 18 (
  echo [%date% %time%] NO NETWORK after %TRIES% attempts: continuing anyway, the script will report its own failure >> "%LOG%"
  goto run
)
timeout /t 10 /nobreak >nul
goto waitnet
:netok
echo [%date% %time%] network ok after %TRIES% waits >> "%LOG%"

:run
cd /d "%REPO%"
"%PEIC_NODE%" "%REPO%\node_modules\tsx\dist\cli.mjs" "%REPO%\scripts\%SCRIPT%.ts" >> "%LOG%" 2>&1
set "RC=%ERRORLEVEL%"
echo [%date% %time%] END %SCRIPT% exit=%RC% >> "%LOG%"
endlocal & exit /b %RC%
