@echo off
setlocal
title Dark Video Studio - stop local stack
cd /d "%~dp0"
where pwsh.exe >nul 2>nul
if %errorlevel%==0 (
  pwsh.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0stop-dark-video-studio-all.ps1" %*
) else (
  powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0stop-dark-video-studio-all.ps1" %*
)
set "RESULT=%errorlevel%"
if not "%RESULT%"=="0" echo Stop completed with errors. Review the message above.
pause
exit /b %RESULT%
