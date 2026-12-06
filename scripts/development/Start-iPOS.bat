
@echo off
setlocal
title iPOS Enterprise - Development Launcher

echo ======================================================
echo.
echo          iPOS ENTERPRISE BUSINESS SUITE
echo              Development Launcher
echo.
echo ======================================================
echo.

cd /d "%~dp0" || goto :error

if not exist "Backend.bat" (
    echo [ERROR] Backend.bat was not found.
    goto :error
)

if not exist "Frontend.bat" (
    echo [ERROR] Frontend.bat was not found.
    goto :error
)

echo [1/2] Launching Backend API...
start "iPOS Backend API" cmd /k call "%~dp0Backend.bat"

echo [2/2] Launching Frontend Application...
start "iPOS Frontend" cmd /k call "%~dp0Frontend.bat"

echo.
echo ======================================================
echo   iPOS server launch commands dispatched.
echo ======================================================
echo.
echo Backend : https://localhost:7192
echo Desktop : https://localhost:4200
echo Mobile  : https://192.168.0.105:4200
echo.
echo Check both server windows for successful startup.
echo Keep both server windows open while using iPOS.
echo.
echo ======================================================
echo   Think Enterprise. Design Premium.
echo   Build Secure. Deliver Excellence.
echo ======================================================
echo.

pause
endlocal
exit /b 0

:error
echo.
echo [ERROR] iPOS launcher could not start.
pause
endlocal
exit /b 1
