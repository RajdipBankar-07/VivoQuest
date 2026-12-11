@echo off
title CARE EMR Launcher
cd /d "%~dp0"
echo ==================================================
echo   CARE EMR - starting Backend and Frontend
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
echo [2/4] Starting CARE EMR backend (Docker)...
pushd care\care
docker compose -f docker-compose.yaml -f docker-compose.pre-built.yaml up -d
popd
echo.
echo [3/4] Checking CARE frontend configuration...
if not exist "care\care_fe\.env.local" (
  echo REACT_CARE_API_URL=http://127.0.0.1:9000> "care\care_fe\.env.local"
)
if not exist "care\care_fe\node_modules" (
  echo Installing CARE frontend packages for the first time...
  pushd care\care_fe
  call npm install
  popd
)
echo.
echo [4/4] Starting CARE frontend in a new window...
start "CARE EMR Frontend (close this window to stop)" cmd /k "cd /d %~dp0care\care_fe && npm run dev"
echo Waiting for CARE frontend to start...
timeout /t 15 /nobreak >nul
start http://localhost:4000
echo.
echo ==================================================
echo   CARE Frontend : http://localhost:4000
echo   CARE Backend  : http://localhost:9000/ping/
echo   MinIO         : http://localhost:9100
echo   Login         : vivoquest_admin / TestPassword123!
echo ==================================================
echo.
pause
