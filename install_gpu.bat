@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Chaos Studio - Cap nhat PyTorch GPU (CUDA)

echo ===================================================
echo   CAI DAT / SUA LOI PYTORCH CUDA CHO CARD NVIDIA
echo ===================================================
echo.

set "TARGET_VENV="
if exist "backend-omni\venv\Scripts\python.exe" (
    set "TARGET_VENV=%~dp0backend-omni\venv"
) else if exist ".venv\Scripts\python.exe" (
    set "TARGET_VENV=%~dp0.venv"
)

if "%TARGET_VENV%"=="" (
    echo [LOI] Khong tim thay moi truong Python ^(backend-omni\venv hoac .venv^).
    echo Vui long chay install.bat truoc!
    pause
    exit /b
)

REM Tu dong chon ban CUDA tuong thich voi NVIDIA Driver hien tai
set "CUDA_INDEX=https://download.pytorch.org/whl/cu124"
for /f "usebackq tokens=1 delims=." %%D in (`nvidia-smi --query-gpu=driver_version --format=csv,noheader 2^>nul`) do (
    if %%D GEQ 580 (
        set "CUDA_INDEX=https://download.pytorch.org/whl/cu130"
    ) else if %%D GEQ 560 (
        set "CUDA_INDEX=https://download.pytorch.org/whl/cu126"
    )
)

echo [+] Moi truong Python: %TARGET_VENV%
echo [+] Nguon cai dat CUDA phu hop voi Driver: %CUDA_INDEX%
echo.

call "%TARGET_VENV%\Scripts\activate.bat"
pip uninstall -y torch torchaudio
pip install torch torchaudio --index-url %CUDA_INDEX%
python -c "import torch; print('CUDA Available:', torch.cuda.is_available(), '| Device:', torch.cuda.get_device_name(0) if torch.cuda.is_available() else 'CPU')"
call deactivate

echo.
echo ===================================================
echo  Hoan tat! Khoi dong lai start.bat de su dung GPU.
echo ===================================================
pause

