@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0r44_runtime_security_runner.ps1"
exit /b %ERRORLEVEL%
