@echo off
title VivoQuest Launcher
cd /d "%~dp0"
echo ==================================================
echo   VivoQuest - starting CARE, Backend and Website
echo ==================================================
echo.
echo [1/4] Checking Docker...
docker info >nul 2>&1
if not errorlevel 1 goto dockerok
echo Docker is not running. Starting Docker Desktop, please wait...
start "" "C:\Program Files\Docker\Docker\Docker Desktop.exe"
:waitdocker
timeout /t 5 /nobreak >nul
docker info >nul 2>&1
if errorlevel 1 goto waitdocker
:dockerok
echo Docker is ready.
echo.
echo [2/4] Starting CARE EMR (first time can take several minutes)...
pushd care\care
docker compose -f docker-compose.yaml -f docker-compose.pre-built.yaml up -d
popd
echo.
echo [3/4] Starting VivoQuest backend and database...
pushd backend
docker compose up -d --build
popd
echo.
echo [4/4] Starting website in a new window...
if not exist "web\node_modules" (
  echo Installing website packages for the first time...
  pushd web
  call npm install
  popd
)
start "VivoQuest Website (close this window to stop)" cmd /k "cd /d %~dp0web && npm run dev"
echo Waiting for the website to start...
timeout /t 15 /nobreak >nul
start http://localhost:3000
echo.
echo ==================================================
echo   Website : http://localhost:3000
echo   Backend : http://localhost:8000/docs
echo   CARE    : http://localhost:9000/ping/
echo   Login   : admin@vivoquest.com
echo ==================================================
echo To stop everything, run stop-vivoquest.bat
echo.
pause
