@echo off
setlocal
set CONTAINER=supabase_db_fairshare-a1-integration
set DB=fairshare_r42_replay
set LOGDIR=%TEMP%\fairshare-r44-logs-%RANDOM%-%RANDOM%
set BASELINE_INPUT=%TEMP%\fairshare-r44-baseline-input.sql
set CAS_INPUT=%TEMP%\fairshare-r44-cas-input.psql
if not exist "%LOGDIR%" mkdir "%LOGDIR%"
if /I "%~1"=="RESUME" goto RESUME
echo Verifying target identity and clean application state...
docker exec -i %CONTAINER% psql -X -v ON_ERROR_STOP=1 -U supabase_admin -d %DB% -f - < docs\database\r4\recovery\r44_target_guard.sql > "%LOGDIR%\00-target.log" 2>&1
if errorlevel 1 exit /b 1
echo Replaying application baseline with explicit opt-in...
> "%BASELINE_INPUT%" echo SET ROLE postgres;
>> "%BASELINE_INPUT%" echo SELECT set_config('fairshare.baseline_replay','local-staging-only',false);
>> "%BASELINE_INPUT%" type supabase\baseline\20261205_production_baseline.sql
docker exec -i %CONTAINER% psql -X -v ON_ERROR_STOP=1 -U supabase_admin -d %DB% -f - < "%BASELINE_INPUT%" > "%LOGDIR%\01-baseline.log" 2>&1
if errorlevel 1 exit /b 1
docker exec -i %CONTAINER% psql -X -v ON_ERROR_STOP=1 -U supabase_admin -d %DB% -f - < docs\database\r4\recovery\r44_baseline_postcondition.sql > "%LOGDIR%\01-baseline-postcondition.log" 2>&1
if errorlevel 1 exit /b 1
goto CAS_REPLAY
:RESUME
echo Resuming from an already applied baseline...
docker exec -i %CONTAINER% psql -X -v ON_ERROR_STOP=1 -U supabase_admin -d %DB% -f - < docs\database\r4\recovery\r44_baseline_postcondition.sql > "%LOGDIR%\resume-01-baseline-postcondition.log" 2>&1
if errorlevel 1 exit /b 1
docker exec -i %CONTAINER% psql -X -v ON_ERROR_STOP=1 -U supabase_admin -d %DB% -f - < docs\database\r4\recovery\r44_resume_guard.sql > "%LOGDIR%\resume-02-guard.log" 2>&1
if errorlevel 1 exit /b 1
:CAS_REPLAY
echo Replaying CAS recovery with explicit opt-in...
> "%CAS_INPUT%" echo SET ROLE postgres;
>> "%CAS_INPUT%" echo \set r42_local_replay 1
>> "%CAS_INPUT%" type docs\database\r4\recovery\r22_cas_local_replay.psql
docker exec -i %CONTAINER% psql -X -v ON_ERROR_STOP=1 -U supabase_admin -d %DB% -f - < "%CAS_INPUT%" > "%LOGDIR%\02-cas.log" 2>&1
if errorlevel 1 exit /b 1
docker exec -i %CONTAINER% psql -X -v ON_ERROR_STOP=1 -U supabase_admin -d %DB% -f - < docs\database\r4\recovery\r44_cas_postcondition.sql > "%LOGDIR%\02-cas-postcondition.log" 2>&1
if errorlevel 1 exit /b 1
echo Running CAS readonly verification...
docker exec -i %CONTAINER% psql -X -v ON_ERROR_STOP=1 -U supabase_admin -d %DB% -f - < docs\database\r4\recovery\r22_cas_verify_readonly.sql > "%LOGDIR%\03-cas-verify.log" 2>&1
if errorlevel 1 exit /b 1
echo PASS. Logs are in %LOGDIR%
exit /b 0
