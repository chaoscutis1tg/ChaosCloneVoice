@echo off
chcp 65001 >nul
title Chaos Studio - Mo ket noi mang LAN tren Windows Firewall

net session >nul 2>&1
if %errorlevel% neq 0 (
    echo [INFO] Dang yeu cau quyen Administrator de cau hinh Windows Firewall cho mang LAN...
    powershell -NoProfile -Command "Start-Process cmd -ArgumentList '/c \"\"%~f0\"\"' -Verb RunAs"
    exit /b
)

echo ===================================================
echo   CAU HINH WINDOWS FIREWALL CHO CHAOS STUDIO LAN
echo ===================================================
echo.

REM Xoa cac rule cu cua Chaos Studio neu co de tao moi sach se
netsh advfirewall firewall delete rule name="Chaos Studio Frontend LAN (TCP 5173)" >nul 2>&1
netsh advfirewall firewall delete rule name="Chaos Studio Backend LAN (TCP 8000)" >nul 2>&1

REM Mo cong 5173 (Frontend + Proxy API) va 8000 (Backend) cho mang noi bo (LocalSubnet)
netsh advfirewall firewall add rule name="Chaos Studio Frontend LAN (TCP 5173)" dir=in action=allow protocol=TCP localport=5173 remoteip=localsubnet profile=any
netsh advfirewall firewall add rule name="Chaos Studio Backend LAN (TCP 8000)" dir=in action=allow protocol=TCP localport=8000 remoteip=localsubnet profile=any

REM Go bo cac rule Block python.exe / node.exe do Windows tu tao khi bam Cancel hop thoai Firewall
powershell -NoProfile -Command "Get-NetFirewallRule -ErrorAction SilentlyContinue | Where-Object { $_.Direction -eq 'Inbound' -and $_.Action -eq 'Block' -and $_.DisplayName -match '^(python|python\.exe|node|node\.exe)$' } | Disable-NetFirewallRule -ErrorAction SilentlyContinue"

echo.
echo [+] Da mo cong 5173 va 8000 tren mang LAN (LocalSubnet) thanh cong!
for /f "usebackq delims=" %%I in (`powershell -NoProfile -Command "$ips = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' -and $_.InterfaceAlias -notmatch 'vEthernet|WSL|Loopback|VMware|VirtualBox' } | Select-Object -ExpandProperty IPAddress; if ($ips) { $ips | Select-Object -First 1 }"`) do (
    echo [+] Dia chi truy cap tu may khac cung mang LAN: http://%%I:5173
)
echo.
pause

