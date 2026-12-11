@echo off
rem One-file installer for Windows. Save this file anywhere (for example your desktop) and double-click it.
rem It downloads learnos into your user folder, then runs the launcher, which installs Node.js if needed,
rem installs learnos, puts a "learnos" shortcut on your desktop and opens the app.
rem The maintainer sets REPO below to the GitHub address before publishing.
setlocal
set "REPO=https://github.com/NaveenMetta22/learnos"
set "DEST=%USERPROFILE%\learnos"

if exist "%DEST%\start-windows.bat" goto launch
if exist "%DEST%" (
  echo The folder %DEST% already exists but is not learnos. Nothing was changed.
  echo Rename or remove that folder yourself, then run this file again.
  pause
  exit /b 1
)
echo Downloading learnos into %DEST% ...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; $z=Join-Path $env:TEMP 'learnos.zip'; $t=Join-Path $env:TEMP 'learnos-unzip'; Invoke-WebRequest -UseBasicParsing ($env:REPO + '/archive/refs/heads/main.zip') -OutFile $z; if (Test-Path $t) { Remove-Item $t -Recurse -Force }; Expand-Archive $z $t; $src=Get-ChildItem $t -Directory | Select-Object -First 1; Move-Item $src.FullName $env:DEST; Remove-Item $z, $t -Recurse -Force"
if errorlevel 1 (
  echo Download failed. Check your internet connection, or download the ZIP from %REPO% yourself.
  pause
  exit /b 1
)

:launch
call "%DEST%\start-windows.bat"
