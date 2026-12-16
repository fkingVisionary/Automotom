@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul || goto missing
where npm >nul 2>nul || goto missing
where git >nul 2>nul || goto missing
where tar >nul 2>nul || goto missing
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)" || goto missing
echo Starting EAE. First launch installs OSIRIS dependencies. Leave this window open.
echo Once Ready appears, open http://127.0.0.1:3060 and select Markets.
node osiris.mjs
if errorlevel 1 pause
exit /b
:missing
echo Install Node.js 24 with npm and Git for Windows. Windows tar is also required.
pause
exit /b 1
