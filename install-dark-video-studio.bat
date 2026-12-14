@echo off
setlocal
title Dark Video Studio - dependency installer
cd /d "%~dp0"

set "INSTALLER=%~dp0install-dark-video-studio.ps1"
if not exist "%INSTALLER%" (
  echo Could not find install-dark-video-studio.ps1 next to this file.
  pause
  exit /b 2
)

where pwsh.exe >nul 2>nul
if %errorlevel%==0 (
  pwsh.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%INSTALLER%" %*
) else (
  powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%INSTALLER%" %*
)
set "RESULT=%errorlevel%"
if not "%RESULT%"=="0" echo Installer ended with code %RESULT%.
pause
exit /b %RESULT%
