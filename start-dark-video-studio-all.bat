@echo off
setlocal
title Dark Video Studio - start local stack
cd /d "%~dp0"
where pwsh.exe >nul 2>nul
if %errorlevel%==0 (
  pwsh.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-dark-video-studio-all.ps1" %*
) else (
  powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-dark-video-studio-all.ps1" %*
)
set "RESULT=%errorlevel%"
if not "%RESULT%"=="0" echo Startup completed with errors. See .studio\local-servers\logs.
pause
exit /b %RESULT%
