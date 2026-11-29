@echo off
cd /d "%~dp0"
if not exist "node_modules" (
  echo Installing TableCraft dependencies for first run...
  call npm install
)
if not exist "dist\index.html" (
  echo Building TableCraft frontend...
  call npm run build
)
echo Starting TableCraft Local Server on http://localhost:3000 ...
start "" "http://localhost:3000"
set NODE_ENV=production
call npm start
pause
