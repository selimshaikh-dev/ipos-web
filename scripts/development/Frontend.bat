
@echo off
setlocal
title iPOS Enterprise - Frontend

echo ======================================================
echo   iPOS Enterprise - Frontend Development Server
echo ======================================================
echo.

cd /d "%~dp0Forntend" || goto :error

if not exist "package.json" (
    echo [ERROR] Frontend package.json was not found.
    goto :error
)

if not exist "node_modules" (
    echo [ERROR] Frontend dependencies are missing.
    echo Run npm ci from the Forntend directory.
    goto :error
)

if not exist "proxy.conf.cjs" (
    echo [ERROR] Secure proxy configuration was not found.
    goto :error
)

if not exist "..\certificates\ipos-lan.pem" (
    echo [ERROR] LAN SSL certificate was not found.
    goto :error
)

if not exist "..\certificates\ipos-lan-key.pem" (
    echo [ERROR] LAN SSL private key was not found.
    goto :error
)

if not exist "..\certificates\backend-dev.crt" (
    echo [ERROR] Backend public certificate was not found.
    goto :error
)

where node >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Node.js was not found.
    goto :error
)

where npm >nul 2>&1
if errorlevel 1 (
    echo [ERROR] npm was not found.
    goto :error
)

set "NODE_OPTIONS=%NODE_OPTIONS% --use-system-ca"
set "NODE_EXTRA_CA_CERTS=%~dp0certificates\backend-dev.crt"

echo HTTPS Port  : 4200
echo LAN Access  : Enabled
echo SSL         : Enabled
echo System CA   : Enabled
echo Backend CA  : Configured
echo API Proxy   : Dedicated Secure HTTPS Agent
echo.
echo Starting iPOS Frontend...
echo.

call npm start -- --host 0.0.0.0 --port 4200 --ssl --ssl-cert "../certificates/ipos-lan.pem" --ssl-key "../certificates/ipos-lan-key.pem" --proxy-config proxy.conf.cjs

if errorlevel 1 goto :error

endlocal
exit /b 0

:error
echo.
echo [ERROR] Frontend startup failed.
pause
endlocal
exit /b 1
