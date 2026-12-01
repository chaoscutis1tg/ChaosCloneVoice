@echo off
if /i not "%~1"=="__CHAOS_KEEP_OPEN__" (
    cmd /k ""%~f0" __CHAOS_KEEP_OPEN__"
    exit /b
)

chcp 65001 >nul
cd /d "%~dp0"
title Chaos Studio v2.5 - Production Server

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
echo [!] Phat hien Card do hoa GPU chua dong bo voi phien ban PyTorch hien tai!
"%VENV_PY%" --version 2>nul | findstr /C:"3.10" >nul
if errorlevel 1 goto :rebuild_py310_gpu

echo [+] Dang tu dong cai dat goi PyTorch CUDA tuong thich nhat voi Card va Driver cua may...
"%VENV_PY%" -m app.network install-pytorch
goto :gpu_checked

:rebuild_py310_gpu
echo [+] Dang khoi tao moi truong Python 3.10 chuan de bat tang toc GPU CUDA cho may nay...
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

REM Lay dia chi IP mang LAN vat ly chinh xac qua module network.py
set "LAN_IP=localhost"
set "TMP_IP_FILE=%TEMP%\chaos_lan_ip.txt"
"%VENV_PY%" -m app.network lan-ip > "%TMP_IP_FILE%" 2>nul
if exist "%TMP_IP_FILE%" (
    set /p LAN_IP=<"%TMP_IP_FILE%"
    del /f /q "%TMP_IP_FILE%" >nul 2>&1
)

echo ===================================================================
echo   CHAOS STUDIO v2.5 - MAY CHU PRODUCTION (1 CUA SO DUY NHAT)
echo ===================================================================
echo   - Moi truong Python     : %BACKEND_VENV%
echo   - Truy cap tren may nay : http://localhost:%CHAOS_PORT%
echo   - Truy cap qua mang LAN : http://%LAN_IP%:%CHAOS_PORT%
echo ===================================================================
"%VENV_PY%" -m app.network gpu-status
"%VENV_PY%" -m app.network ensure-firewall %CHAOS_PORT%
echo ===================================================================
echo   Dang khoi tao mo hinh AI OmniVoice va Whisper ASR...
echo   Trinh duyet se tu dong mo ngay khi may chu san sang.
echo   (Cua so nay luon giu mo de ban xem log. Dong X de tat ung dung)
echo ===================================================================
echo.

REM Giai phong phien may chu cu tren cong 5173 (neu con chay ngam) de tranh xung dot cong
"%VENV_PY%" -c "from app.network import release_stale_port; release_stale_port(%CHAOS_PORT%)"

REM Chay ngam luong tu mo trinh duyet ngay khi may chu san sang
start "" /b "%VENV_PY%" -c "from app.network import wait_and_open_browser; wait_and_open_browser(%CHAOS_PORT%)"

REM Chay may chu hop nhat ho tro Da Dai Mang / NAT / Router phu (0.0.0.0 + Proxy Headers)
"%VENV_PY%" -m uvicorn main_omni:app --host 0.0.0.0 --port %CHAOS_PORT% --proxy-headers --forwarded-allow-ips=* --timeout-keep-alive 65

echo.
echo ===================================================================
echo [!] May chu da dung hoat dong (Ma thoat: %errorlevel%).
echo     Man hinh duoc giu nguyen de ban kiem tra thong bao phia tren.
echo ===================================================================
pause
