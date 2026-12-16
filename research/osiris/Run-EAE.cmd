@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul || goto missing
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)" || goto missing
echo Starting EAE. Collecting direct feeds. Leave this window open.
echo Once the address appears, open http://127.0.0.1:4357.
node start.mjs
if errorlevel 1 pause
exit /b
:missing
echo Install Node.js 24.
pause
exit /b 1
