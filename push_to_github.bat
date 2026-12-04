@echo off
cd /d "%~dp0"
echo === Git Status ===
git status -s

set /p COMMIT_MSG="Enter commit message (leave empty for 'Update VivoQuest'): "
if "%COMMIT_MSG%"=="" set COMMIT_MSG=Update VivoQuest

git add -A
git commit -m "%COMMIT_MSG%"
git branch -M main
git push -u origin main

echo.
pause
