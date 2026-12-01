@echo off
if /i not "%~1"=="__CHAOS_KEEP_OPEN__" if /i not "%~1"=="__CHAOS_SUBCALL__" (
    cmd /k ""%~f0" __CHAOS_KEEP_OPEN__"
    exit /b
)

chcp 65001 >nul
cd /d "%~dp0"
title Chaos Studio v2.5 - Cai dat va Dong goi Production

echo ===================================================================
echo     CHAOS STUDIO v2.5 - TRINH CAI DAT TU DONG (PRODUCTION)
echo ===================================================================
echo.

REM Uu tien duong dan Node.js chuan va don dep file rac System32 neu co quyen Admin
if exist "C:\Program Files\nodejs" set "PATH=C:\Program Files\nodejs;%PATH%"
if exist "C:\Windows\System32\Node.js" del /f /q "C:\Windows\System32\Node.js" >nul 2>&1

REM ===================================================================
REM  [1/4] KIEM TRA VA CAI DAT PYTHON 3.10
REM ===================================================================
echo [1/4] Kiem tra moi truong Python 3.10...
set "PY_CMD="

py -3.10 --version >nul 2>&1
if not errorlevel 1 (
    set "PY_CMD=py -3.10"
    goto :python_ready
)

where python3.10 >nul 2>&1
if not errorlevel 1 (
    set "PY_CMD=python3.10"
    goto :python_ready
)

if exist "%LOCALAPPDATA%\Programs\Python\Python310\python.exe" (
    set "PY_CMD="%LOCALAPPDATA%\Programs\Python\Python310\python.exe""
    goto :python_ready
)
if exist "%PROGRAMFILES%\Python310\python.exe" (
    set "PY_CMD="%PROGRAMFILES%\Python310\python.exe""
    goto :python_ready
)
if exist "C:\Python310\python.exe" (
    set "PY_CMD="C:\Python310\python.exe""
    goto :python_ready
)

echo [!] Khong tim thay Python 3.10. Dang tu dong cai dat qua winget...
winget install --id Python.Python.3.10 -e --source winget --accept-package-agreements --accept-source-agreements
if errorlevel 1 goto :err_python

set "PATH=%LOCALAPPDATA%\Programs\Python\Python310\;%LOCALAPPDATA%\Programs\Python\Python310\Scripts\;%PATH%"
if exist "%LOCALAPPDATA%\Programs\Python\Python310\python.exe" (
    set "PY_CMD="%LOCALAPPDATA%\Programs\Python\Python310\python.exe""
) else (
    set "PY_CMD=py -3.10"
)

:python_ready
echo [+] Su dung Python: %PY_CMD%

REM ===================================================================
REM  [2/4] KIEM TRA NODE.JS VA DONG GOI GIAO DIEN PRODUCTION
REM ===================================================================
echo.
echo [2/4] Kiem tra Node.js va dong goi Giao dien Production...
node -v >nul 2>&1
if not errorlevel 1 goto :node_ready

echo [!] Khong tim thay Node.js. Dang tu dong cai dat qua winget...
winget install --id OpenJS.NodeJS -e --source winget --accept-package-agreements --accept-source-agreements
if errorlevel 1 goto :err_node
if exist "C:\Program Files\nodejs" set "PATH=C:\Program Files\nodejs;%PATH%"

:node_ready
cd /d "%~dp0frontend"
call npm install
if errorlevel 1 goto :err_npm_install

echo [+] Dang bien dich ban Giao dien Production toi uu...
call npm run build
if errorlevel 1 goto :err_npm_build
cd /d "%~dp0"

REM ===================================================================
REM  [3/4] CAI DAT BACKEND AI VA TU DONG CHON PYTORCH CUDA THEO DRIVER
REM ===================================================================
echo.
echo [3/4] Cai dat thu vien AI OmniVoice va DSP phan tich am hoc...

set "TARGET_VENV=%~dp0backend-omni\venv"
if not exist "%TARGET_VENV%\Scripts\python.exe" goto :create_venv

"%TARGET_VENV%\Scripts\python.exe" --version 2>nul | findstr /C:"3.10" >nul
if not errorlevel 1 goto :venv_ready

echo [!] Moi truong cu sai phien ban Python. Dang tao lai voi Python 3.10...
rmdir /s /q "%TARGET_VENV%"

:create_venv
echo [+] Dang khoi tao moi truong ao Python 3.10 tai backend-omni\venv...
%PY_CMD% -m venv "%TARGET_VENV%"
if errorlevel 1 goto :err_venv

:venv_ready
set "VENV_PY=%TARGET_VENV%\Scripts\python.exe"

REM Dung chinh Python trong venv de do phien ban NVIDIA Driver va in ra kenh CUDA chuan
set "CUDA_URL=https://download.pytorch.org/whl/cu124"
set "TMP_CUDA_FILE=%TEMP%\chaos_cuda_url.txt"
"%VENV_PY%" -c "import shutil,subprocess; u='https://download.pytorch.org/whl/cu124'; smi=shutil.which('nvidia-smi'); out=subprocess.run([smi,'--query-gpu=driver_version','--format=csv,noheader'],capture_output=True,text=True) if smi else None; v=(out.stdout.strip().splitlines() or ['0'])[0].split('.')[0] if out else '0'; m=int(v) if v.isdigit() else 0; print('https://download.pytorch.org/whl/cu130' if m>=580 else ('https://download.pytorch.org/whl/cu126' if m>=560 else u))" > "%TMP_CUDA_FILE%" 2>nul
if exist "%TMP_CUDA_FILE%" (
    set /p CUDA_URL=<"%TMP_CUDA_FILE%"
    del /f /q "%TMP_CUDA_FILE%" >nul 2>&1
)

echo [+] Moi truong Python : %TARGET_VENV%
echo [+] Kenh PyTorch CUDA : %CUDA_URL%
echo.

"%VENV_PY%" -m pip install --upgrade pip
"%VENV_PY%" -m pip install fastapi uvicorn python-multipart soundfile scipy librosa
"%VENV_PY%" -m pip install --upgrade torch torchaudio --index-url %CUDA_URL%
"%VENV_PY%" -m pip install omnivoice
"%VENV_PY%" -c "import torch; print('[+] Kiem tra GPU CUDA:', torch.cuda.is_available(), '-', torch.cuda.get_device_name(0) if torch.cuda.is_available() else 'Chay che do CPU')"

REM ===================================================================
REM  [4/4] CAU HINH TUONG LUA WINDOWS CHO MANG LAN (NEU CO QUYEN ADMIN)
REM ===================================================================
echo.
echo [4/4] Kiem tra quyen mo cong mang LAN 5173 tren Windows Firewall...
net session >nul 2>&1
if errorlevel 1 goto :no_admin_fw

netsh advfirewall firewall delete rule name="Chaos Studio Production LAN 5173" >nul 2>&1
netsh advfirewall firewall add rule name="Chaos Studio Production LAN 5173" dir=in action=allow protocol=TCP localport=5173 remoteip=localsubnet profile=any >nul
powershell -NoProfile -Command "Get-NetFirewallRule -ErrorAction SilentlyContinue | Where-Object { $_.Direction -eq 'Inbound' -and $_.Action -eq 'Block' -and ($_.DisplayName -eq 'python.exe' -or $_.DisplayName -eq 'python' -or $_.DisplayName -eq 'node.exe') } | Disable-NetFirewallRule -ErrorAction SilentlyContinue"
echo [+] Da mo cong mang LAN 5173 tren Windows Firewall thanh cong!
goto :install_done

:no_admin_fw
echo [i] Luu y: Neu muon mo tuong lua cho may khac trong mang LAN truy cap,
echo     ban co the click chuot phai vao install.bat chon "Run as administrator" 1 lan.

:install_done
echo.
echo ===================================================================
echo   HOAN TAT CAI DAT BAN PRODUCTION CHAOS STUDIO!
echo   Hay chay file start.bat de bat dau su dung ngay.
echo ===================================================================
if /i not "%~1"=="__CHAOS_SUBCALL__" pause
exit /b 0

:err_python
echo.
echo [LOI] Khong the tu dong cai dat Python 3.10.
echo Vui long tai tu https://www.python.org/downloads/release/python-31011/ va tich chon Add Python to PATH.
pause
exit /b 1

:err_node
echo.
echo [LOI] Khong the cai dat Node.js. Vui long tai tu https://nodejs.org
pause
exit /b 1

:err_npm_install
cd /d "%~dp0"
echo.
echo [LOI] Cai dat thu vien Giao dien npm install that bai!
pause
exit /b 1

:err_npm_build
cd /d "%~dp0"
echo.
echo [LOI] Bien dich Giao dien Production npm run build that bai!
pause
exit /b 1

:err_venv
echo.
echo [LOI] Khong the tao moi truong ao Python 3.10!
pause
exit /b 1
