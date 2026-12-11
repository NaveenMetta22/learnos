@echo off
rem learnos launcher for Windows. Double-click it. It checks Node.js, installs what is missing,
rem makes a "learnos" shortcut on your desktop the first time, starts the app and opens your browser.
setlocal
cd /d "%~dp0"
title learnos

where node >nul 2>nul
if errorlevel 1 goto nonode
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=18)?0:1)"
if errorlevel 1 goto oldnode
goto deps

:nonode
echo Node.js is not installed. learnos needs it to run on your computer.
goto getnode
:oldnode
echo Your Node.js is too old. learnos needs version 22.18 or newer.
:getnode
where winget >nul 2>nul
if errorlevel 1 goto manualnode
set /p OK=Install Node.js LTS now with winget? (Y/N)
if /i not "%OK%"=="Y" goto manualnode
winget install -e --id OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements
echo.
echo Node.js is installed. Close this window and double-click learnos again.
pause
exit /b 0
:manualnode
echo Opening the Node.js download page. Install the LTS version, then double-click learnos again.
start "" https://nodejs.org/en/download
pause
exit /b 1

:deps
if not exist node_modules\express goto install
fc /b package-lock.json node_modules\.lock-stamp >nul 2>nul
if errorlevel 1 goto install
goto shortcut
:install
echo Installing learnos (first run or after an update). This takes a minute...
call npm install
if errorlevel 1 (
  echo Install failed. Check your internet connection and try again.
  pause
  exit /b 1
)
copy /y package-lock.json node_modules\.lock-stamp >nul

:shortcut
if exist ".desktop-shortcut-made" goto run
rem the folder goes in through an environment variable, so an apostrophe in the path cannot break the PowerShell quotes
set "LN_DIR=%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$d=[Environment]::GetFolderPath('Desktop'); $s=(New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $d 'learnos.lnk')); $s.TargetPath=(Join-Path $env:LN_DIR 'start-windows.bat'); $s.WorkingDirectory=$env:LN_DIR; $s.Description='Start learnos'; $s.Save()" >nul 2>nul
if not errorlevel 1 (
  echo A "learnos" shortcut is now on your desktop. Use it next time.
  echo made> ".desktop-shortcut-made"
)

:run
echo Starting learnos. Your browser opens by itself. Keep this window open; close it to stop learnos.
call npm start
pause
