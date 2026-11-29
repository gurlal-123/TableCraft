@echo off
cd /d "%~dp0"
if not exist "node_modules" (
  echo Installing dependencies...
  call npm install
)
echo Building TableCraft Windows (.exe) installer in release\ ...
call npm run dist:win
echo Done! Check the "release" folder for TableCraft Setup.exe
explorer release
pause
