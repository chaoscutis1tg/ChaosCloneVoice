@echo off
if /i not "%~1"=="__CHAOS_KEEP_OPEN__" (
    cmd /k ""%~f0" __CHAOS_KEEP_OPEN__"
    exit /b
)

chcp 65001 >nul
cd /d "%~dp0"
if exist "%~dp0.seller_private_key.json" (
    title ChaoStudio - Ban Quan Tri ^& Phat Hanh [Publisher Edition]
    set "EDITION_BANNER=CHAOSTUDIO - BAN QUAN TRI & PHAT HANH (CHU SO HUU)"
) else (
    title ChaoStudio - Phong Thu Giong Thoai AI [Ban Nguoi Dung]
    set "EDITION_BANNER=CHAOSTUDIO - PHONG THU GIONG THOAI AI (BAN NGUOI DUNG)"
)

REM Uu tien duong dan Node.js chuan va cau hinh UTF-8 cho Python
if exist "C:\Program Files\nodejs" set "PATH=C:\Program Files\nodejs;%PATH%"
set "PYTHONUTF8=1"
set "PYTHONIOENCODING=utf-8"
set "CHAOS_PORT=5173"

REM Tu dong nhan dien moi truong Python (uu tien backend-omni\venv, du phong .venv)
set "BACKEND_VENV="
if exist "%~dp0backend-omni\venv\Scripts\python.exe" (
    set "BACKEND_VENV=%~dp0backend-omni\venv"
    goto :check_uvicorn
)
if exist "%~dp0.venv\Scripts\python.exe" (
    set "BACKEND_VENV=%~dp0.venv"
    goto :check_uvicorn
)
goto :need_install

:check_uvicorn
"%BACKEND_VENV%\Scripts\python.exe" -c "import uvicorn, fastapi, omnivoice" >nul 2>&1
if not errorlevel 1 goto :venv_ok

:need_install
echo [!] Phat hien he thong chua cai dat day du. Dang chay install.bat...
call "%~dp0install.bat" __CHAOS_SUBCALL__
if exist "%~dp0backend-omni\venv\Scripts\python.exe" set "BACKEND_VENV=%~dp0backend-omni\venv"
if "%BACKEND_VENV%"=="" if exist "%~dp0.venv\Scripts\python.exe" set "BACKEND_VENV=%~dp0.venv"

if "%BACKEND_VENV%"=="" (
    echo.
    echo [LOI] Khong tim thay moi truong Python hop le. Vui long kiem tra thong bao loi tren man hinh!
    pause
    exit /b 1
)

:venv_ok
set "VENV_PY=%BACKEND_VENV%\Scripts\python.exe"

REM Kiem tra tu dong: Neu may co Card GPU NVIDIA nhung PyTorch dang lech phien ban Driver (VD khi chuyen sang may khac)
cd /d "%~dp0backend-omni"
"%VENV_PY%" -m app.network check-pytorch-mismatch
if errorlevel 2 goto :auto_sync_gpu
goto :gpu_checked

:auto_sync_gpu
echo.
echo [!] Phat hien Card do hoa roi chua dong bo tang toc phan cung hien tai!
"%VENV_PY%" --version 2>nul | findstr /C:"3.10" >nul
if errorlevel 1 goto :rebuild_py310_gpu

echo [+] Dang tu dong dong bo goi tang toc phan cung cho Card do hoa cua may...
"%VENV_PY%" -m app.network install-pytorch
goto :gpu_checked

:rebuild_py310_gpu
echo [+] Dang khoi tao moi truong tieu chuan de bat tang toc Card do hoa cho may nay...
cd /d "%~dp0"
call "%~dp0install.bat" __CHAOS_SUBCALL__
if exist "%~dp0backend-omni\venv\Scripts\python.exe" (
    set "BACKEND_VENV=%~dp0backend-omni\venv"
    set "VENV_PY=%~dp0backend-omni\venv\Scripts\python.exe"
)

:gpu_checked
cd /d "%~dp0backend-omni"

REM Tu dong kiem tra neu ma nguon giao dien moi vua duoc git pull ve thi bien dich lai ngay (<1s)
"%VENV_PY%" -m app.network check-dist-fresh
if not errorlevel 2 goto :dist_ok

echo [+] Phat hien cap nhat giao dien moi. Dang dong goi ban Production...
cd /d "%~dp0frontend"
if not exist "node_modules\" call npm install
call npm run build
cd /d "%~dp0backend-omni"

:dist_ok

REM Nhan dien che do phien ban: Ban Ung Dung (Chi 1 May 127.0.0.1) vs Ban Web Mang LAN (0.0.0.0)
set "BIND_HOST=0.0.0.0"
set "CHAOS_RUNTIME_MODE=web_lan"
if exist "%~dp0backend-omni\app\edition_mode.json" (
    findstr /I /C:"\"desktop\"" "%~dp0backend-omni\app\edition_mode.json" >nul 2>&1
    if not errorlevel 1 (
        if exist "%~dp0ChaoStudio.exe" (
            echo [+] Dang khoi dong cua so Ung dung ChaoStudio ^(Che do 1 May doc lap^)...
            start "" "%~dp0ChaoStudio.exe"
            exit /b 0
        )
        set "BIND_HOST=127.0.0.1"
        set "CHAOS_RUNTIME_MODE=desktop"
    )
)

REM Lay dia chi IP mang LAN vat ly chinh xac qua module network.py
set "LAN_IP=localhost"
if "%BIND_HOST%"=="0.0.0.0" (
    set "TMP_IP_FILE=%TEMP%\chaos_lan_ip.txt"
    "%VENV_PY%" -m app.network lan-ip > "%TMP_IP_FILE%" 2>nul
    if exist "%TMP_IP_FILE%" (
        set /p LAN_IP=<"%TMP_IP_FILE%"
        del /f /q "%TMP_IP_FILE%" >nul 2>&1
    )
)

echo ===================================================================
echo   %EDITION_BANNER%
echo ===================================================================
echo   - Truy cap tren may nay : http://localhost:%CHAOS_PORT%
if "%BIND_HOST%"=="0.0.0.0" (
    echo   - Truy cap qua mang LAN : http://%LAN_IP%:%CHAOS_PORT%
) else (
    echo   - Pham vi hoat dong     : Chi 1 may tinh ca nhan ^(Khong chia se LAN^)
)
echo ===================================================================
"%VENV_PY%" -m app.network gpu-status
if "%BIND_HOST%"=="0.0.0.0" "%VENV_PY%" -m app.network ensure-firewall %CHAOS_PORT%
echo ===================================================================
echo   Dang khoi tao Dong co Giong noi ChaoStudio AI...
echo   Trinh duyet se tu dong mo ngay khi he thong san sang.
echo   (Cua so nay luon giu mo de giam sat. Dong X khi ngung su dung)
echo ===================================================================
echo.

REM Giai phong phien may chu cu tren cong 5173 (neu con chay ngam) de tranh xung dot cong
"%VENV_PY%" -c "from app.network import release_stale_port; release_stale_port(%CHAOS_PORT%)"

REM Chay ngam luong tu mo trinh duyet ngay khi may chu san sang
start "" /b "%VENV_PY%" -c "from app.network import wait_and_open_browser; wait_and_open_browser(%CHAOS_PORT%)"

set /a RESTART_COUNT=0
:watchdog_loop
"%VENV_PY%" -m uvicorn main_omni:app --host %BIND_HOST% --port %CHAOS_PORT% --proxy-headers --forwarded-allow-ips=* --timeout-keep-alive 65 --no-access-log
set "EXIT_CODE=%errorlevel%"
if "%EXIT_CODE%"=="0" goto :server_stopped

set /a RESTART_COUNT+=1
if %RESTART_COUNT% GEQ 5 goto :server_stopped
echo.
echo [ChaoStudio Watchdog] Phat hien gian doan bat ngo (Ma: %EXIT_CODE%). Dang tu phuc hoi sau 3 giay (Lan %RESTART_COUNT%/5)...
timeout /t 3 /nobreak >nul
goto :watchdog_loop

:server_stopped
echo.
echo ===================================================================
echo [!] May chu ChaoStudio da dung hoat dong (Ma thoat: %EXIT_CODE%).
echo     Man hinh duoc giu nguyen de ban kiem tra thong bao phia tren.
echo ===================================================================
pause
