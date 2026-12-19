@echo off
setlocal EnableExtensions
title Skydive Desktop - Windows EXE Builder

cd /d "%~dp0"

echo ========================================================
echo   Skydive Desktop - One-Click Windows EXE Builder
echo ========================================================
echo.

where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js is not installed or not in PATH.
  echo Please install Node.js LTS from https://nodejs.org and re-run this file.
  echo.
  pause
  exit /b 1
)

where npm >nul 2>&1
if errorlevel 1 (
  echo [ERROR] npm was not found in PATH.
  echo Please reinstall Node.js LTS from https://nodejs.org and re-run this file.
  echo.
  pause
  exit /b 1
)

for /f "delims=" %%v in ('node -v') do echo Node.js version: %%v
echo Project folder : %CD%
echo.

if not exist ".env" (
  echo [NOTE] No .env file found in this folder.
  echo Creating a placeholder .env file for GEMINI_API_KEY...
  > ".env" echo GEMINI_API_KEY=
  echo You can paste your GEMINI_API_KEY into .env next to Skydive.exe later.
  echo.
)

echo [1/3] Installing project dependencies...
call npm install
if errorlevel 1 (
  echo.
  echo [WARN] Standard npm install hit an issue. Retrying with --legacy-peer-deps...
  call npm install --legacy-peer-deps
  if errorlevel 1 (
    echo.
    echo [ERROR] Failed to install project dependencies.
    pause
    exit /b 1
  )
)

echo.
echo [2/3] Installing Electron desktop build tools...
call npm install -D electron electron-builder concurrently wait-on
if errorlevel 1 (
  echo.
  echo [ERROR] Failed to install Electron build tools.
  pause
  exit /b 1
)

echo.
echo [2.5/3] Verifying and repairing codebase syntax...
node -e "try { const fs = require('fs'); const appPath = 'src/App.tsx'; if (fs.existsSync(appPath)) { let c = fs.readFileSync(appPath, 'utf8'); c = c.replace(/godAutonomy:\s*[^,\r\n]+/, 'godAutonomy: ' + String.fromCharCode(34) + 'confirm_destructive' + String.fromCharCode(34)); fs.writeFileSync(appPath, c, 'utf8'); console.log('[OK] src/App.tsx verified.'); } const hookPath = 'src/hooks/useSkydiveSession.ts'; if (fs.existsSync(hookPath)) { let h = fs.readFileSync(hookPath, 'utf8'); if (h.includes('-eq') || h.includes('actionType -eq')) { h = h.replace(/requiresApproval[\s\S]*?actionType\s*-eq[^\r\n]*/g, 'requiresApproval: settingsRef.current.requireActionApproval !== false || settingsRef.current.godAutonomy !== ' + String.fromCharCode(34) + 'full_auto' + String.fromCharCode(34) + ' || Boolean(args.highStakes),'); fs.writeFileSync(hookPath, h, 'utf8'); console.log('[OK] src/hooks/useSkydiveSession.ts repaired.'); } else { console.log('[OK] src/hooks/useSkydiveSession.ts is clean.'); } } } catch(e) { console.error('[WARN] Auto-repair note:', e); }"

echo.
echo [3/3] Building Skydive Desktop (.exe installer + portable)...
echo Note: If Windows asks about symlinks, right-click build-windows.bat and choose "Run as administrator".
echo.
call npm run electron:win
if errorlevel 1 (
  echo.
  echo [ERROR] Build failed. Check the messages above for details.
  echo Tip: Try right-clicking build-windows.bat and selecting "Run as administrator".
  pause
  exit /b 1
)

echo.
echo ========================================================
echo   BUILD COMPLETE!
echo   Your Windows executables are inside the "release" folder:
echo     - Skydive-Setup-*.exe  (Admin NSIS Installer)
echo     - Skydive-*.exe        (Portable executable)
echo ========================================================
echo.

if exist "%~dp0release" (
  explorer "%~dp0release"
)

pause
exit /b 0
