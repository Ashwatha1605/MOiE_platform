@echo off
setlocal enabledelayedexpansion
title MOiE Mentoring Platform Launcher

cd /d "%~dp0"

echo ============================================================
echo   MOiE Mentoring Platform Launcher
echo   Backend : http://localhost:8001
echo   Frontend: http://localhost:5174
echo ============================================================
echo.

:: Check if COE Hub backend (:8000) is running
powershell -NoProfile -Command "try { $c = New-Object System.Net.Sockets.TcpClient('127.0.0.1', 8000); $c.Close(); exit 0 } catch { exit 1 }" >nul 2>&1
if %errorlevel%==0 (
    echo [OK] COE Hub backend detected on http://10.10.23.13:8000 ^(Live Bridge Mode^)
) else (
    echo [INFO] COE Hub backend not detected on :8000 ^(will use Seeded Fallback until COE Hub starts^)
)
echo.

:: Ensure frontend dependencies are installed
if not exist "frontend\node_modules" (
    echo [SETUP] Installing frontend dependencies...
    pushd frontend
    call npm install
    popd
)

:: Start MOiE Platform Backend (:8001)
echo [START] Launching MOiE Backend on http://localhost:8001 ...
start "MOiE Platform Backend (:8001)" cmd /k "cd /d ""%~dp0"" && python -m uvicorn backend.main:app --host 0.0.0.0 --port 8001 --reload"

:: Wait briefly for backend startup
timeout /t 3 /nobreak >nul

:: Start MOiE Platform Frontend (:5174)
echo [START] Launching MOiE Frontend on http://localhost:5174 ...
start "MOiE Platform Frontend (:5174)" cmd /k "cd /d ""%~dp0frontend"" && npm run dev"

:: Wait briefly then open in browser
timeout /t 3 /nobreak >nul
echo [OPEN] Opening http://localhost:5174 in your browser...
start "" "http://localhost:5174"

echo.
echo Both MOiE Platform windows are running!
echo Close the two server windows whenever you want to stop them.
echo.
pause
