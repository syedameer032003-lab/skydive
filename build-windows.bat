@echo off
setlocal EnableExtensions
title Skydive Desktop - win-unpacked Builder

cd /d "%~dp0"

echo ========================================================
echo   Skydive Desktop - Building release\win-unpacked
echo ========================================================
echo.

where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js is not installed. Install Node.js LTS from https://nodejs.org
  pause
  exit /b 1
)

where npm >nul 2>&1
if errorlevel 1 (
  echo [ERROR] npm was not found. Reinstall Node.js LTS from https://nodejs.org
  pause
  exit /b 1
)

if not exist ".env" (
  > ".env" echo GEMINI_API_KEY=
)

echo [1/3] Installing dependencies...
call npm install --legacy-peer-deps
if errorlevel 1 (
  echo [ERROR] Dependency install failed.
  pause
  exit /b 1
)

echo.
echo [2/3] Installing Electron build tools...
call npm install -D electron electron-builder concurrently wait-on
if errorlevel 1 (
  echo [ERROR] Electron tool install failed.
  pause
  exit /b 1
)

echo.
echo [3/3] Building win-unpacked app folder...
call npm run electron:win
if errorlevel 1 (
  echo [ERROR] Build failed. Try running as administrator.
  pause
  exit /b 1
)

echo.
echo Cleaning extra build artifacts, keeping only release\win-unpacked...
for /d %%D in ("%~dp0release\*") do (
  if /I not "%%~nxD"=="win-unpacked" rd /s /q "%%D"
)
for %%F in ("%~dp0release\*") do del /f /q "%%F"

echo.
echo [DONE] Ready: release\win-unpacked\Skydive.exe
if exist "%~dp0release\win-unpacked" explorer "%~dp0release\win-unpacked"
pause
exit /b 0
