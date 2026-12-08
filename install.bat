@echo off
if /i not "%~1"=="__CHAOS_KEEP_OPEN__" if /i not "%~1"=="__CHAOS_SUBCALL__" (
    cmd /k ""%~f0" __CHAOS_KEEP_OPEN__"
    exit /b
)

chcp 65001 >nul
cd /d "%~dp0"
title ChaoStudio - Cai dat va Dong goi Ban Thuong Mai

echo ===================================================================
echo     CHAOSTUDIO - TRINH CAI DAT TU DONG (COMMERCIAL EDITION)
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
REM  [2/4] KIEM TRA GIAO DIEN PRODUCTION
REM ===================================================================
echo.
echo [2/4] Kiem tra goi Giao dien Web ChaoStudio...
if not exist "%~dp0frontend\package.json" if exist "%~dp0frontend\dist\index.html" (
    echo [+] Giao dien Thuong Mai ChaoStudio da duoc dong goi toi uu san sang!
    goto :ui_dist_ready
)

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

:ui_dist_ready

REM ===================================================================
REM  [3/4] CAI DAT DONG CO AI CHAOSTUDIO VA TU DONG TOI UU PHAN CUNG
REM ===================================================================
echo.
echo [3/4] Cai dat Dong co Giong noi ChaoStudio AI va bo xu ly am hoc...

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

echo [+] Moi truong Python   : %TARGET_VENV%
echo.

"%VENV_PY%" -m pip install --upgrade pip
"%VENV_PY%" -m pip install fastapi uvicorn python-multipart soundfile scipy librosa pywebview

REM Tu dong nhan dien moi dong Card do hoa GPU/Driver (RTX 20/30/40/50, GTX hoac CPU) va cai PyTorch tuong thich
cd /d "%~dp0backend-omni"
"%VENV_PY%" -m app.network install-pytorch
if errorlevel 1 goto :err_pytorch

"%VENV_PY%" -m pip install omnivoice
"%VENV_PY%" -m app.network gpu-status
cd /d "%~dp0"

REM ===================================================================
REM  [4/4] CAU HINH MANG THEO PHIEN BAN (BAN APP 1 MAY vs BAN WEB MANG LAN)
REM ===================================================================
if exist "%~dp0backend-omni\app\edition_mode.json" (
    findstr /I /C:"\"desktop\"" "%~dp0backend-omni\app\edition_mode.json" >nul 2>&1
    if not errorlevel 1 (
        echo.
        echo [4/4] Cau hinh che do Ung dung Ca nhan ^(1 May doc lap - Bao mat cuc bo 127.0.0.1^)...
        goto :install_done
    )
)
echo.
echo [4/4] Mo cong ket noi Da Dai Mang (192.168.1.x, 192.168.2.x, 10.x.x.x, VLAN, VPN)...
net session >nul 2>&1
if errorlevel 1 goto :no_admin_fw

netsh advfirewall firewall delete rule name="Chaos Studio Production LAN 5173" >nul 2>&1
netsh advfirewall firewall add rule name="Chaos Studio Production LAN 5173" dir=in action=allow protocol=TCP localport=5173,8000 remoteip=any edge=yes profile=any >nul
netsh advfirewall firewall delete rule name="Chaos Studio Python MultiSubnet" >nul 2>&1
netsh advfirewall firewall add rule name="Chaos Studio Python MultiSubnet" dir=in action=allow program="%VENV_PY%" remoteip=any edge=yes profile=any >nul
powershell -NoProfile -Command "Get-NetFirewallRule -ErrorAction SilentlyContinue | Where-Object { $_.Direction -eq 'Inbound' -and $_.Action -eq 'Block' -and ($_.DisplayName -eq 'python.exe' -or $_.DisplayName -eq 'python' -or $_.DisplayName -eq 'node.exe') } | Disable-NetFirewallRule -ErrorAction SilentlyContinue"
echo [+] Da mo cong 5173 cho TOAN BO cac dai mang (RemoteIP=Any, Edge=Yes) thanh cong!
goto :install_done

:no_admin_fw
echo [i] Luu y: De cac may o KHAC dai mang (VD: 192.168.2.x, 10.x.x.x) truy cap duoc,
echo     hay click chuot phai vao start.bat hoac install.bat chon "Run as administrator" 1 lan.

:install_done
echo.
if exist "%~dp0ChaoStudio.exe" (
    echo [+] Dang tao bieu tuong Ung dung ChaoStudio tren Man hinh chinh ^(Desktop^)...
    powershell -NoProfile -ExecutionPolicy Bypass -Command "$dt=[Environment]::GetFolderPath('Desktop'); $w=New-Object -ComObject WScript.Shell; $s=$w.CreateShortcut((Join-Path $dt 'ChaoStudio.lnk')); $s.TargetPath='%~dp0ChaoStudio.exe'; $s.WorkingDirectory='%~dp0'; if(Test-Path '%~dp0backend-omni\app\assets\chaostudio.ico'){$s.IconLocation='%~dp0backend-omni\app\assets\chaostudio.ico'}; $s.Description='ChaoStudio - Phong Thu & San Xuat Giong Thoai AI'; $s.Save()" >nul 2>&1
    echo ===================================================================
    echo   HOAN TAT CAI DAT UNG DUNG CHAOSTUDIO!
    echo   - Mo Ung dung Desktop ^(1 May^): Nhap dup vao ChaoStudio.exe ^(hoac icon tren Desktop^)
    echo ===================================================================
) else (
    echo ===================================================================
    echo   HOAN TAT CAI DAT CHAOSTUDIO ^(BAN WEB MANG LAN^)!
    echo   - Chay file start.bat de mo trinh duyet Web va chia se cho cac may trong mang LAN.
    echo ===================================================================
)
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

:err_pytorch
cd /d "%~dp0"
echo.
echo [LOI] Khong the tai goi tang toc phan cung cho may nay! Vui long kiem tra ket noi mang.
pause
exit /b 1
