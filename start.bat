@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Chaos Studio - Voice Cloning

REM Uu tien duong dan Node.js chuan de tranh xung dot file System32
if exist "C:\Program Files\nodejs" set "PATH=C:\Program Files\nodejs;%PATH%"

REM Canh bao neu co file Node.js rac trong System32
if exist "C:\Windows\System32\Node.js" (
    echo [CANH BAO] Phat hien file C:\Windows\System32\Node.js dang chan lenh node!
    echo Ban co the chay file fix_system32_node.bat voi quyen Admin de xoa no.
    echo.
)

REM Tu dong nhan dien moi truong Python (.venv hoac backend-omni\venv)
set "BACKEND_VENV="
if exist "backend-omni\venv\Scripts\uvicorn.exe" (
    set "BACKEND_VENV=%~dp0backend-omni\venv"
) else if exist ".venv\Scripts\uvicorn.exe" (
    set "BACKEND_VENV=%~dp0.venv"
)

set "NEED_INSTALL=0"
if not exist "frontend\node_modules\" set "NEED_INSTALL=1"
if "%BACKEND_VENV%"=="" set "NEED_INSTALL=1"

if "%NEED_INSTALL%"=="1" (
    echo ===================================================
    echo  Phat hien chua cai dat day du thu vien.
    echo  Dang tien hanh cai dat tu dong...
    echo ===================================================
    echo.
    call install.bat
    if exist "backend-omni\venv\Scripts\uvicorn.exe" set "BACKEND_VENV=%~dp0backend-omni\venv"
    if "%BACKEND_VENV%"=="" if exist ".venv\Scripts\uvicorn.exe" set "BACKEND_VENV=%~dp0.venv"
)

if "%BACKEND_VENV%"=="" (
    echo [LOI] Khong tim thay moi truong Python chua uvicorn ^(backend-omni\venv hoac .venv^).
    echo Vui long chay lai install.bat truoc!
    pause
    exit /b
)

REM Lay dia chi IP LAN chinh cua may de hien thi
set "LAN_IP="
for /f "usebackq delims=" %%I in (`powershell -NoProfile -Command "$ips = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' -and $_.InterfaceAlias -notmatch 'vEthernet|WSL|Loopback|VMware|VirtualBox' } | Select-Object -ExpandProperty IPAddress; if ($ips) { $ips | Select-Object -First 1 }"`) do set "LAN_IP=%%I"

echo.
echo ===================================================
echo  Dang khoi dong Chaos Studio...
echo  Python Venv: %BACKEND_VENV%
echo ===================================================
echo.

echo [1/2] Starting Frontend ^(Port 5173 + LAN API Proxy^)...
start "Chaos Studio - Frontend" cmd /k "cd /d "%~dp0frontend" && set "PATH=C:\Program Files\nodejs;%PATH%" && npm run dev -- --host 0.0.0.0 --port 5173"

echo [2/2] Starting Backend OmniVoice ^(Port 8000^)...
start "Chaos Studio - Backend OmniVoice" cmd /k "cd /d "%~dp0backend-omni" && set "PYTHONUTF8=1" && set "PYTHONIOENCODING=utf-8" && call "%BACKEND_VENV%\Scripts\activate.bat" && uvicorn main_omni:app --host 0.0.0.0 --port 8000"

echo.
echo ===================================================
echo  Tat ca dich vu da duoc khoi dong!
echo  - Tren may nay:    http://localhost:5173
if defined LAN_IP (
    echo  - Qua mang LAN:    http://%LAN_IP%:5173
) else (
    echo  - Qua mang LAN:    http://^<IP-LAN-cua-may^>:5173
)
echo  - Backend API:     http://127.0.0.1:8000
echo ===================================================
echo  Neu may khac trong LAN bi Tuong lua Windows chan,
echo  hay chay file: fix_lan_firewall.bat ^(Quyen Admin^)
echo  Tat cac cua so den ^(CMD^) de dung ung dung.
echo ===================================================
pause
