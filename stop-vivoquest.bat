@echo off
title VivoQuest Stop
cd /d "%~dp0"
echo Stopping backend...
pushd backend
docker compose down
popd
echo Stopping CARE...
pushd care\care
docker compose -f docker-compose.yaml -f docker-compose.pre-built.yaml down
popd
echo.
echo Done. Please close the "VivoQuest Website" window yourself.
echo Your data is kept. Next time just run start-vivoquest.bat.
pause
