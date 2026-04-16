@echo off
REM Meet Controller — relay server launcher (Windows)

cd /d "%~dp0"

where node >nul 2>&1
if errorlevel 1 (
  echo Node.js not found. Install from https://nodejs.org and try again.
  pause
  exit /b 1
)

if not exist "node_modules\" (
  echo Installing dependencies...
  npm install
)

echo Starting Meet Controller relay server...
node server.js
pause
