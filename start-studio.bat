@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 20 or newer is required.
  pause
  exit /b 1
)
if not exist "node_modules" (
  echo Installing Scenario Brain dependencies...
  call npm install
  if errorlevel 1 exit /b 1
)
start "" "http://127.0.0.1:4173"
node web/server.js
