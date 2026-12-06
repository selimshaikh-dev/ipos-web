
@echo off
setlocal
title iPOS Enterprise - Backend API

echo ======================================================
echo   iPOS Enterprise - Backend Development Server
echo ======================================================
echo.

cd /d "%~dp0Backend" || goto :error

if not exist "iPOS.Api\iPOS.Api.csproj" (
    echo [ERROR] Backend project file was not found.
    goto :error
)

where dotnet >nul 2>&1
if errorlevel 1 (
    echo [ERROR] .NET SDK was not found.
    goto :error
)

echo Environment : Development
echo HTTPS       : https://localhost:7192
echo HTTP        : http://localhost:5244
echo.
echo Starting iPOS Backend API...
echo.

dotnet run --project "iPOS.Api\iPOS.Api.csproj" --launch-profile https

if errorlevel 1 goto :error

endlocal
exit /b 0

:error
echo.
echo [ERROR] Backend startup failed.
pause
endlocal
exit /b 1
