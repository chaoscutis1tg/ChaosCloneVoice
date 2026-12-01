@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Chaos Studio v2.5 - Production Server

REM Uu tien duong dan Node.js chuan
if exist "C:\Program Files\nodejs" set "PATH=C:\Program Files\nodejs;%PATH%"
set "PYTHONUTF8=1"
set "PYTHONIOENCODING=utf-8"
set "CHAOS_PORT=5173"

REM Tu dong nhan dien moi truong Python (.venv hoac backend-omni\venv)
set "BACKEND_VENV="
if exist "backend-omni\venv\Scripts\uvicorn.exe" (
    set "BACKEND_VENV=%~dp0backend-omni\venv"
) else if exist ".venv\Scripts\uvicorn.exe" (
    set "BACKEND_VENV=%~dp0.venv"
)

REM Neu chua cai thu vien thi goi install.bat tu dong
if "%BACKEND_VENV%"=="" (
    echo [!] Phat hien he thong chua cai dat. Dang chay install.bat...
    call "%~dp0install.bat"
    if exist "backend-omni\venv\Scripts\uvicorn.exe" set "BACKEND_VENV=%~dp0backend-omni\venv"
    if "%BACKEND_VENV%"=="" if exist ".venv\Scripts\uvicorn.exe" set "BACKEND_VENV=%~dp0.venv"
)

if "%BACKEND_VENV%"=="" (
    echo [LOI] Khong tim thay moi truong Python hop le. Vui long kiem tra lai install.bat!
    pause
    exit /b 1
)

REM Dam bao ban build giao dien Production (frontend\dist) luon san sang
if not exist "frontend\dist\index.html" (
    echo [+] Dang dong goi giao dien Production lan dau...
    cd /d "%~dp0frontend"
    if not exist "node_modules\" call npm install
    call npm run build
    cd /d "%~dp0"
)

REM Do dia chi IPv4 mang LAN vat ly cua may chu
set "LAN_IP="
for /f "usebackq delims=" %%I in (`powershell -NoProfile -Command "$ips = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' -and $_.InterfaceAlias -notmatch 'vEthernet|WSL|Loopback|VMware|VirtualBox' } | Select-Object -ExpandProperty IPAddress; if ($ips) { $ips | Select-Object -First 1 }"`) do set "LAN_IP=%%I"

echo ===================================================================
echo   CHAOS STUDIO v2.5 - MAY CHU PRODUCTION ^(1 CUA SO DUY NHAT^)
echo ===================================================================
echo   - Truy cap tren may nay : http://localhost:%CHAOS_PORT%
if defined LAN_IP (
    echo   - Truy cap qua mang LAN : http://%LAN_IP%:%CHAOS_PORT%
) else (
    echo   - Truy cap qua mang LAN : http://^<IP-LAN-cua-may^>:%CHAOS_PORT%
)
echo ===================================================================
echo   Dang khoi tao mo hinh AI OmniVoice ^& Whisper ASR...
echo   Trinh duyet se tu dong mo ngay khi may chu san sang.
echo   ^(Nhan Ctrl+C hoac dong cua so nay de tat ung dung^)
echo ===================================================================
echo.

REM Tu dong mo trinh duyet ngay khi cong 5173 phan hoi thanh cong (chay ngam)
start "" /b powershell -NoProfile -WindowStyle Hidden -Command "for ($i=0; $i -lt 60; $i++) { Start-Sleep -Seconds 1; try { $r = Invoke-WebRequest -Uri 'http://127.0.0.1:5173/api/status' -UseBasicParsing -TimeoutSec 1 -ErrorAction Stop; if ($r.StatusCode -eq 200) { Start-Process 'http://localhost:5173'; break } } catch {} }"

REM Chay 1 may chu hop nhat duy nhat (phuc vu ca Giao dien Web + REST API tren cong 5173)
cd /d "%~dp0backend-omni"
call "%BACKEND_VENV%\Scripts\activate.bat"
uvicorn main_omni:app --host 0.0.0.0 --port %CHAOS_PORT%

echo.
echo [!] May chu da dung hoat dong.
pause
