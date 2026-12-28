@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js 20 or newer is required. Install it from https://nodejs.org/
  exit /b 1
)

for /f %%V in ('node -p "Number(process.versions.node.split('.')[0])"') do set NODE_MAJOR=%%V
if %NODE_MAJOR% LSS 20 (
  echo [ERROR] Node.js 20 or newer is required. Detected major version %NODE_MAJOR%.
  exit /b 1
)

if not exist "node_modules\@modelcontextprotocol\sdk\package.json" (
  where npm >nul 2>nul
  if errorlevel 1 (
    echo [ERROR] npm was not found. Reinstall Node.js with npm included.
    exit /b 1
  )
  echo Installing Scenario Brain dependencies...
  call npm install --ignore-scripts --no-audit --no-fund
  if errorlevel 1 exit /b %errorlevel%
)

node src\cli.js %*
exit /b %errorlevel%
