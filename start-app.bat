@echo off
title VivoQuest Mobile App (Expo)
cd /d "%~dp0app"
echo ==================================================
echo   VivoQuest Mobile App (Expo Go)
echo ==================================================
echo.
if not exist "node_modules" (
  echo Installing app packages for the first time...
  call npm install --legacy-peer-deps
)
echo Make sure your phone and laptop are on the same Wi-Fi.
echo Backend URL in app\src\config.ts auto-detects your laptop IP.
echo Scan the QR code below using Expo Go on your phone.
echo.
call node scripts\generate-build-info.js
call npx expo start --clear
pause
