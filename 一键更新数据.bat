@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ==========================================
echo   DVI Mastery Helper - data sync
echo ==========================================
echo.
where node >nul 2>nul
if errorlevel 1 goto nonode
node "%~dp0sync-plugin.cjs" %*
if errorlevel 1 goto failed
echo.
echo Done. Explorer will open this folder.
start "" explorer.exe "%~dp0."
echo Drag the generated .user.js into Tampermonkey / browser.
echo.
pause
exit /b 0

:nonode
echo [X] Node.js not found. Install it first: https://nodejs.org/
pause
exit /b 1

:failed
echo.
echo [X] Sync failed. Please send the output above to Mornye.
pause
exit /b 1
