@echo off
setlocal
cd /d "%~dp0"
set "REPROCAST_NODE=node.exe"
where.exe node.exe >nul 2>&1
if errorlevel 1 set "REPROCAST_NODE=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe"
"%REPROCAST_NODE%" --version >nul 2>&1
if errorlevel 1 (
  echo Install Node.js 22.13 or later from https://nodejs.org/ and try again.
  pause
  exit /b 1
)
echo Open the address below in your browser. Keep this window open while using Reprocast.
"%REPROCAST_NODE%" --env-file-if-exists=.env bin\repro.mjs serve
if errorlevel 1 pause
endlocal
