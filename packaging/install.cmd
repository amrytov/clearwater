@echo off
rem Clearwater live wallpaper - installer launcher.
rem Double-click this file. Nothing to configure.
setlocal
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" %*
if errorlevel 1 (
  echo.
  echo Installation failed. See %TEMP%\clearwater-install.log
  pause
)
exit /b 0
