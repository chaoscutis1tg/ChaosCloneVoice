@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Chaos Studio - Cai dat & Dong goi Production

echo ===================================================================
echo     CHAOS STUDIO v2.5 - TRINH CAI DAT TU DONG ^(PRODUCTION^)
echo ===================================================================
echo.

REM Uu tien duong dan Node.js chuan va don dep file rac System32 neu co quyen Admin
if exist "C:\Program Files\nodejs" set "PATH=C:\Program Files\nodejs;%PATH%"
if exist "C:\Windows\System32\Node.js" del /f /q "C:\Windows\System32\Node.js" >nul 2>&1

REM ===================================================================
REM  [1/4] KIEM TRA VA CAI DAT PYTHON
REM ===================================================================
echo [1/4] Kiem tra moi truong Python...
set "PY_CMD="

py -3.10 --version >nul 2>&1
if %errorlevel% equ 0 (
    set "PY_CMD=py -3.10"
    goto :python_ready
)

where python3.10 >nul 2>&1
if %errorlevel% equ 0 (
    set "PY_CMD=python3.10"
    goto :python_ready
)

for %%P in (
    "%LOCALAPPDATA%\Programs\Python\Python310\python.exe"
    "%PROGRAMFILES%\Python310\python.exe"
    "C:\Python310\python.exe"
) do (
    if exist %%P (
        set "PY_CMD=%%~P"
        goto :python_ready
    )
)

REM Neu chua co Python 3.10 nhung da co san .venv hoat dong thi tai su dung
if exist ".venv\Scripts\python.exe" (
    set "PY_CMD=%~dp0.venv\Scripts\python.exe"
    goto :python_ready
)

echo [!] Khong tim thay Python 3.10. Dang tu dong cai dat qua winget...
winget install --id Python.Python.3.10 -e --source winget --accept-package-agreements --accept-source-agreements
if errorlevel 1 (
    echo [LOI] Khong the tu dong cai dat Python 3.10.
    echo Vui long tai tu https://www.python.org/downloads/release/python-31011/ ^(tich chon Add Python to PATH^).
    pause
    exit /b 1
)
set "PATH=%LOCALAPPDATA%\Programs\Python\Python310\;%LOCALAPPDATA%\Programs\Python\Python310\Scripts\;%PATH%"
if exist "%LOCALAPPDATA%\Programs\Python\Python310\python.exe" (
    set "PY_CMD=%LOCALAPPDATA%\Programs\Python\Python310\python.exe"
) else (
    set "PY_CMD=py -3.10"
)

:python_ready
echo [+] Su dung Python: %PY_CMD%

REM ===================================================================
REM  [2/4] KIEM TRA NODE.JS & DONG GOI GIAO DIEN PRODUCTION (VITE BUILD)
REM ===================================================================
echo.
echo [2/4] Kiem tra Node.js va dong goi Giao dien Production...
node -v >nul 2>&1
if errorlevel 1 (
    echo [!] Khong tim thay Node.js. Dang tu dong cai dat qua winget...
    winget install --id OpenJS.NodeJS -e --source winget --accept-package-agreements --accept-source-agreements
    if errorlevel 1 (
        echo [LOI] Khong the cai dat Node.js. Vui long tai tu https://nodejs.org
        pause
        exit /b 1
    )
    if exist "C:\Program Files\nodejs" set "PATH=C:\Program Files\nodejs;%PATH%"
)

cd /d "%~dp0frontend"
call npm install
if errorlevel 1 (
    echo [LOI] Loi khi cai dat thu vien Giao dien ^(npm install^).
    pause
    exit /b 1
)
echo [+] Dang bien dich ban Giao dien Production toi uu ^(frontend\dist^)...
call npm run build
cd /d "%~dp0"

REM ===================================================================
REM  [3/4] CAI DAT BACKEND AI & TU DONG CHON PYTORCH CUDA THEO DRIVER
REM ===================================================================
echo.
echo [3/4] Cai dat thu vien AI OmniVoice ^& DSP phan tich am hoc...

set "TARGET_VENV=%~dp0backend-omni\venv"
if not exist "backend-omni\venv\Scripts\python.exe" (
    if exist ".venv\Scripts\python.exe" (
        set "TARGET_VENV=%~dp0.venv"
    ) else (
        echo [+] Dang khoi tao moi truong ao backend-omni\venv...
        "%PY_CMD%" -m venv "%~dp0backend-omni\venv"
    )
)

REM Tu dong nhan dien phien ban NVIDIA Driver de chon ban CUDA tuong thich nhat
set "CUDA_URL=https://download.pytorch.org/whl/cu124"
for /f "usebackq tokens=1 delims=." %%D in (`nvidia-smi --query-gpu=driver_version --format=csv,noheader 2^>nul`) do (
    if %%D GEQ 580 (
        set "CUDA_URL=https://download.pytorch.org/whl/cu130"
    ) else if %%D GEQ 560 (
        set "CUDA_URL=https://download.pytorch.org/whl/cu126"
    )
)
echo [+] Moi truong Python: %TARGET_VENV%
echo [+] Kenh PyTorch CUDA phu hop voi Driver: %CUDA_URL%

call "%TARGET_VENV%\Scripts\activate.bat"
python -m pip install --upgrade pip
pip install fastapi uvicorn python-multipart soundfile scipy librosa
pip install --upgrade torch torchaudio --index-url %CUDA_URL%
pip install omnivoice
call deactivate

REM ===================================================================
REM  [4/4] CAU HINH TUONG LUA WINDOWS CHO MANG LAN (NEU CO QUYEN ADMIN)
REM ===================================================================
echo.
echo [4/4] Kiem tra quyen mo cong mang LAN ^(TCP 5173^) tren Windows Firewall...
net session >nul 2>&1
if %errorlevel% equ 0 (
    netsh advfirewall firewall delete rule name="Chaos Studio Production LAN (TCP 5173)" >nul 2>&1
    netsh advfirewall firewall add rule name="Chaos Studio Production LAN (TCP 5173)" dir=in action=allow protocol=TCP localport=5173 remoteip=localsubnet profile=any >nul
    powershell -NoProfile -Command "Get-NetFirewallRule -ErrorAction SilentlyContinue | Where-Object { $_.Direction -eq 'Inbound' -and $_.Action -eq 'Block' -and $_.DisplayName -match '^(python|python\.exe|node|node\.exe)$' } | Disable-NetFirewallRule -ErrorAction SilentlyContinue"
    echo [+] Da mo cong mang LAN 5173 tren Windows Firewall thanh cong!
) else (
    echo [i] Luu y: Neu can mo tuong lua cho may khac trong mang LAN truy cap,
    echo     ban co the click chuot phai vao install.bat -^> "Run as administrator" 1 lan.
)

echo.
echo ===================================================================
echo   HOAN TAT CAI DAT BAN PRODUCTION CHAOS STUDIO!
echo   Hay chay file start.bat de bat dau su dung ngay.
echo ===================================================================
pause
