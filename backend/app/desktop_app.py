"""
================================================================================
MODULE: desktop_app.py (Ứng dụng Desktop Độc Lập ChaoStudio cho Windows)
ĐÂY LÀ MODULE GÌ:
    Biến ChaoStudio thành ứng dụng Desktop thực thụ có cửa sổ riêng, biểu tượng riêng
    (`ChaoStudio.exe`), không chạy trên thanh địa chỉ trình duyệt:
    1. Mở tức thì cửa sổ App Desktop giao diện Dark Ocean (kèm màn hình chào mượt mà)
       trong lúc khởi tạo ngầm máy chủ xử lý giọng nói AI.
    2. Tự động gắn Dark Titlebar chuẩn Windows 10/11, biểu tượng `chaostudio.ico`,
       hộp thoại Lưu file (`Save As...`) chuẩn Windows cho `.WAV`/`.MP3`/`.SRT`/`.ZIP`
       và cấp quyền Micro trực tiếp cho phòng thu.
    3. Chống mở trùng nhiều cửa sổ (tự động đưa cửa sổ đang mở lên trước) và tự động
       giải phóng sạch bộ nhớ GPU/RAM ngay khi người dùng đóng cửa sổ App `[X]`.
================================================================================
"""

import ctypes
from ctypes import wintypes
import os
import subprocess
import sys
import threading
import time
import urllib.request
from typing import Optional

from .config import (
    APP_ICON_FILE,
    BRAND_NAME,
    DEFAULT_APP_PORT,
    DESKTOP_EXE_FILE,
    LOGS_DIR,
    PROJECT_ROOT,
)
from .licensing import is_seller_machine

_LOADED_WIN32_ICONS: list[int] = []


def _set_windows_app_user_model_id() -> None:
    """Định danh tiến trình là ứng dụng độc lập ChaoStudio trên Windows Taskbar (không gom nhóm vào Python)."""
    if os.name != "nt":
        return
    try:
        ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID("ChaoStudio.DesktopApp.3.0")
    except Exception:
        pass


def _ensure_gui_stdio_safe() -> None:
    """
    Khi chạy qua `pythonw.exe` (không có cửa sổ CMD), `sys.stdout` và `sys.stderr` là `None`.
    Chuyển hướng an toàn vào file log xoay vòng để PyTorch / Uvicorn không bao giờ lỗi I/O.
    """
    os.makedirs(LOGS_DIR, exist_ok=True)
    log_file = os.path.join(LOGS_DIR, "desktop_app.log")
    need_stdout = sys.stdout is None
    need_stderr = sys.stderr is None
    if not need_stdout:
        try:
            sys.stdout.fileno()
        except Exception:
            need_stdout = True
    if not need_stderr:
        try:
            sys.stderr.fileno()
        except Exception:
            need_stderr = True

    if need_stdout or need_stderr:
        stream = open(log_file, "a", encoding="utf-8", buffering=1)
        if need_stdout:
            sys.stdout = stream
        if need_stderr:
            sys.stderr = stream


def _is_local_server_alive(port: int) -> bool:
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with opener.open(f"http://127.0.0.1:{port}/api/status", timeout=1.2) as resp:
            return resp.status == 200
    except Exception:
        return False


def _focus_existing_app_window(titles: list[str]) -> bool:
    """Nếu cửa sổ App ChaoStudio đã mở sẵn, đưa cửa sổ đó lên tiền cảnh thay vì mở trùng."""
    if os.name != "nt":
        return False
    try:
        user32 = ctypes.windll.user32
        for t in titles:
            hwnd = user32.FindWindowW(None, t)
            if hwnd:
                user32.ShowWindow(hwnd, 9)  # SW_RESTORE
                user32.SetForegroundWindow(hwnd)
                return True
    except Exception:
        pass
    return False


def _apply_windows_dark_titlebar_and_icon(window_title: str) -> None:
    """
    Bật thanh tiêu đề tối (Immersive Dark Mode) và gắn trực tiếp Icon 3D `chaostudio.ico`
    ở cấp hạt nhân Win32 (`WM_SETICON` + `SetClassLongPtrW`), thay thế hoàn toàn icon Python mặc định.
    """
    if os.name != "nt":
        return
    try:
        user32 = ctypes.windll.user32
        hwnd = 0
        for _ in range(30):
            hwnd = user32.FindWindowW(None, window_title)
            if hwnd:
                break
            time.sleep(0.05)
        if not hwnd:
            return

        val = ctypes.c_int(1)
        # DWMWA_USE_IMMERSIVE_DARK_MODE = 20 (Win11 & Win10 20H1+), fallback 19
        ctypes.windll.dwmapi.DwmSetWindowAttribute(
            wintypes.HWND(hwnd), 20, ctypes.byref(val), ctypes.sizeof(val)
        )
        ctypes.windll.dwmapi.DwmSetWindowAttribute(
            wintypes.HWND(hwnd), 19, ctypes.byref(val), ctypes.sizeof(val)
        )

        if os.path.isfile(APP_ICON_FILE):
            LoadImageW = user32.LoadImageW
            LoadImageW.argtypes = [
                wintypes.HINSTANCE,
                wintypes.LPCWSTR,
                wintypes.UINT,
                ctypes.c_int,
                ctypes.c_int,
                wintypes.UINT,
            ]
            LoadImageW.restype = wintypes.HANDLE

            SendMessageW = user32.SendMessageW
            SendMessageW.argtypes = [
                wintypes.HWND,
                wintypes.UINT,
                wintypes.WPARAM,
                wintypes.LPARAM,
            ]
            SendMessageW.restype = wintypes.LPARAM

            IMAGE_ICON = 1
            LR_LOADFROMFILE = 0x0010
            WM_SETICON = 0x0080
            ICON_SMALL = 0
            ICON_BIG = 1

            sm_cx = user32.GetSystemMetrics(49) or 16  # SM_CXSMICON (DPI-aware)
            sm_cy = user32.GetSystemMetrics(50) or 16  # SM_CYSMICON
            lg_cx = user32.GetSystemMetrics(11) or 32  # SM_CXICON
            lg_cy = user32.GetSystemMetrics(12) or 32  # SM_CYICON

            hicon_small = LoadImageW(None, APP_ICON_FILE, IMAGE_ICON, sm_cx, sm_cy, LR_LOADFROMFILE)
            hicon_big = LoadImageW(None, APP_ICON_FILE, IMAGE_ICON, lg_cx, lg_cy, LR_LOADFROMFILE)

            if hicon_small:
                _LOADED_WIN32_ICONS.append(hicon_small)
                SendMessageW(hwnd, WM_SETICON, ICON_SMALL, hicon_small)
            if hicon_big:
                _LOADED_WIN32_ICONS.append(hicon_big)
                SendMessageW(hwnd, WM_SETICON, ICON_BIG, hicon_big)

            # Đồng bộ luôn Class Icon của cửa sổ WinForms để Alt+Tab & Taskbar nhận 100%
            set_cls = getattr(user32, "SetClassLongPtrW", None) or getattr(user32, "SetClassLongW", None)
            if set_cls is not None:
                set_cls.argtypes = [wintypes.HWND, ctypes.c_int, wintypes.LPARAM]
                set_cls.restype = wintypes.LPARAM
                if hicon_big:
                    set_cls(hwnd, -14, hicon_big)    # GCLP_HICON
                if hicon_small:
                    set_cls(hwnd, -34, hicon_small)  # GCLP_HICONSM
    except Exception:
        pass


SPLASH_HTML = """<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    height: 100vh;
    display: flex;
    align-items: center;
    justify-content: center;
    font-family: 'Segoe UI', Inter, system-ui, sans-serif;
    background: radial-gradient(circle at 50% 35%, #0e2238 0%, #09111b 70%);
    color: #f1f5f9;
    user-select: none;
    overflow: hidden;
  }
  .box {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 18px;
    padding: 38px 46px;
    border-radius: 20px;
    background: rgba(14, 25, 41, 0.92);
    border: 1px solid rgba(56, 189, 248, 0.30);
    box-shadow: 0 24px 60px rgba(2, 8, 20, 0.75);
    text-align: center;
  }
  .eq {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: 46px;
    width: 64px;
    border-radius: 16px;
    background: linear-gradient(135deg, #0284c7, #0ea5e9, #2dd4bf);
    box-shadow: 0 8px 24px rgba(14, 165, 233, 0.35);
  }
  .eq span {
    width: 4px;
    border-radius: 99px;
    background: #ffffff;
    animation: wave 1.1s ease-in-out infinite;
  }
  .eq span:nth-child(1) { height: 14px; animation-delay: 0.0s; }
  .eq span:nth-child(2) { height: 26px; animation-delay: 0.15s; }
  .eq span:nth-child(3) { height: 32px; animation-delay: 0.3s; }
  .eq span:nth-child(4) { height: 22px; animation-delay: 0.45s; }
  .eq span:nth-child(5) { height: 14px; animation-delay: 0.6s; }
  @keyframes wave {
    0%, 100% { transform: scaleY(0.55); opacity: 0.75; }
    50% { transform: scaleY(1.08); opacity: 1; }
  }
  h1 { font-size: 22px; font-weight: 700; letter-spacing: -0.02em; color: #f0f9ff; }
  p { font-size: 13.5px; color: #94a3b8; }
  .bar {
    width: 240px;
    height: 4px;
    border-radius: 99px;
    background: rgba(148, 163, 184, 0.18);
    overflow: hidden;
    margin-top: 4px;
  }
  .fill {
    width: 45%;
    height: 100%;
    border-radius: 99px;
    background: linear-gradient(90deg, #0284c7, #38bdf8, #2dd4bf);
    animation: slide 1.35s ease-in-out infinite;
  }
  @keyframes slide {
    0% { transform: translateX(-110%); }
    100% { transform: translateX(240%); }
  }
</style>
</head>
<body>
  <div class="box">
    <svg width="72" height="72" viewBox="0 0 64 64" fill="none" style="filter: drop-shadow(0 10px 26px rgba(14,165,233,0.38));">
      <defs>
        <linearGradient id="sC" x1="12" y1="12" x2="48" y2="54" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#e0f2fe"/>
          <stop offset="45%" stop-color="#38bdf8"/>
          <stop offset="100%" stop-color="#0284c7"/>
        </linearGradient>
        <linearGradient id="sP" x1="26" y1="16" x2="38" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#f0fdfa"/>
          <stop offset="55%" stop-color="#5eead4"/>
          <stop offset="100%" stop-color="#14b8a6"/>
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="15" fill="#061222" stroke="#38bdf8" stroke-opacity="0.58" stroke-width="1.6"/>
      <path d="M34.5 14.2A18 18 0 1 0 47.2 41.5" stroke="url(#sC)" stroke-width="5.2" stroke-linecap="round"/>
      <g transform="rotate(-17 32 32)">
        <line x1="24" y1="28" x2="24" y2="36" stroke="url(#sP)" stroke-width="3.6" stroke-linecap="round"/>
        <line x1="30.8" y1="21" x2="30.8" y2="42.5" stroke="url(#sP)" stroke-width="4.2" stroke-linecap="round"/>
        <line x1="37.8" y1="24.5" x2="37.8" y2="40" stroke="url(#sP)" stroke-width="3.9" stroke-linecap="round"/>
        <line x1="44.5" y1="28.5" x2="44.5" y2="36" stroke="url(#sP)" stroke-width="3.3" stroke-linecap="round"/>
      </g>
      <path d="M47 12.2c0 3.2 1.5 4.7 4.7 4.7-3.2 0-4.7 1.5-4.7 4.7 0-3.2-1.5-4.7-4.7-4.7 3.2 0 4.7-1.5 4.7-4.7Z" fill="#ecfeff"/>
      <path d="M52.3 21.1c0 1.6.8 2.4 2.4 2.4-1.6 0-2.4.8-2.4 2.4 0-1.6-.8-2.4-2.4-2.4 1.6 0 2.4-.8 2.4-2.4Z" fill="#99f6e4"/>
    </svg>
    <div>
      <h1>ChaoStudio</h1>
      <p style="margin-top:6px;">Đang khởi động Phòng Thu &amp; Sản Xuất Giọng Thoại AI...</p>
    </div>
    <div class="bar"><div class="fill"></div></div>
  </div>
</body>
</html>
"""


def create_windows_desktop_shortcut() -> str:
    """Tạo biểu tượng khởi chạy nhanh `ChaoStudio` trên Màn hình chính (Windows Desktop)."""
    if os.name != "nt":
        raise RuntimeError("Chỉ hỗ trợ tạo biểu tượng Desktop trên hệ điều hành Windows.")

    target_exe = DESKTOP_EXE_FILE if os.path.isfile(DESKTOP_EXE_FILE) else os.path.join(PROJECT_ROOT, "start.bat")
    icon_file = APP_ICON_FILE if os.path.isfile(APP_ICON_FILE) else target_exe

    ps_script = f"""
$desktop = [Environment]::GetFolderPath('Desktop')
$lnkPath = Join-Path $desktop '{BRAND_NAME}.lnk'
$wsh = New-Object -ComObject WScript.Shell
$sc = $wsh.CreateShortcut($lnkPath)
$sc.TargetPath = '{target_exe}'
$sc.WorkingDirectory = '{PROJECT_ROOT}'
$sc.IconLocation = '{icon_file}'
$sc.Description = '{BRAND_NAME} - Phòng Thu & Sản Xuất Giọng Thoại AI'
$sc.Save()
Write-Output $lnkPath
"""
    res = subprocess.run(
        ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", ps_script],
        capture_output=True,
        text=True,
        timeout=15,
    )
    if res.returncode != 0:
        raise RuntimeError(res.stderr.strip() or "Không thể tạo biểu tượng ra Màn hình chính.")
    return res.stdout.strip()


def _launch_edge_app_fallback(app_url: str, server_owned: bool, uvicorn_srv: Optional[object]) -> None:
    """Phương án dự phòng tự động nếu máy Windows doanh nghiệp tắt WebView2: mở cửa sổ Edge/Chrome App không thanh địa chỉ."""
    candidates = [
        os.path.expandvars(r"%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"),
        os.path.expandvars(r"%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"),
        os.path.expandvars(r"%ProgramFiles%\Google\Chrome\Application\chrome.exe"),
        os.path.expandvars(r"%LocalAppData%\Google\Chrome\Application\chrome.exe"),
    ]
    for _ in range(60):
        if _is_local_server_alive(DEFAULT_APP_PORT):
            break
        time.sleep(0.3)

    for browser_bin in candidates:
        if os.path.isfile(browser_bin):
            user_profile_dir = os.path.join(LOGS_DIR, "app_window_profile")
            proc = subprocess.Popen(
                [
                    browser_bin,
                    f"--app={app_url}",
                    f"--user-data-dir={user_profile_dir}",
                    "--window-size=1380,860",
                    "--no-first-run",
                    "--no-default-browser-check",
                ]
            )
            proc.wait()
            if server_owned and uvicorn_srv is not None:
                uvicorn_srv.should_exit = True
            return


def launch_desktop_app() -> None:
    """Điểm khởi chạy chính của ứng dụng Desktop `ChaoStudio.exe` (Khóa cứng chế độ 1 Máy `127.0.0.1`)."""
    os.environ["CHAOS_RUNTIME_MODE"] = "desktop"
    _set_windows_app_user_model_id()
    _ensure_gui_stdio_safe()

    publisher_title = f"{BRAND_NAME} — Phòng Thu & Sản Xuất Giọng Thoại AI (Bản Quản Trị)"
    customer_title = f"{BRAND_NAME} — Phòng Thu & Sản Xuất Giọng Thoại AI"
    win_title = publisher_title if is_seller_machine() else customer_title

    if _focus_existing_app_window([publisher_title, customer_title]):
        return

    port = DEFAULT_APP_PORT
    app_url = f"http://127.0.0.1:{port}"
    already_running = _is_local_server_alive(port)
    uvicorn_server = None

    if not already_running:
        import uvicorn
        from .main import app as fastapi_app

        cfg = uvicorn.Config(
            fastapi_app,
            host="127.0.0.1",
            port=port,
            log_level="warning",
            access_log=False,
        )
        uvicorn_server = uvicorn.Server(cfg)

        def _run_server() -> None:
            try:
                uvicorn_server.run()
            except Exception as exc:
                print(f"[{BRAND_NAME} Desktop] Loi khoi dong may chu noi bo: {exc}")

        srv_thread = threading.Thread(target=_run_server, name="ChaoStudioDesktopServer", daemon=True)
        srv_thread.start()

    try:
        import webview

        webview.settings["ALLOW_DOWNLOADS"] = True
        webview.settings["OPEN_EXTERNAL_LINKS_IN_BROWSER"] = True
        webview.settings["SHOW_DEFAULT_MENUS"] = False

        window = webview.create_window(
            title=win_title,
            url=app_url if already_running else None,
            html=None if already_running else SPLASH_HTML,
            width=1380,
            height=860,
            min_size=(980, 640),
            background_color="#09111b",
            text_select=True,
        )

        def _configure_native_form_and_load() -> None:
            _apply_windows_dark_titlebar_and_icon(win_title)

            # Gắn Icon ChaoStudio.ico an toàn trên luồng UI WinForms & tự động cấp quyền Micro/Clipboard cục bộ
            try:
                native_form = getattr(window, "native", None)
                if native_form is not None and os.path.isfile(APP_ICON_FILE):
                    from System import Action
                    from System.Drawing import Icon as NetIcon

                    def _set_net_icon():
                        native_form.Icon = NetIcon(APP_ICON_FILE)

                    if getattr(native_form, "InvokeRequired", False):
                        native_form.Invoke(Action(_set_net_icon))
                    else:
                        _set_net_icon()

                browser_ctrl = getattr(native_form, "browser", None) if native_form is not None else None
                wv2 = getattr(browser_ctrl, "webview", None) if browser_ctrl is not None else None
                if wv2 is not None:
                    from Microsoft.Web.WebView2.Core import CoreWebView2PermissionState

                    def _on_perm(sender, args):
                        uri_str = str(args.Uri)
                        if "127.0.0.1" in uri_str or "localhost" in uri_str:
                            args.State = CoreWebView2PermissionState.Allow

                    for _ in range(25):
                        if getattr(wv2, "CoreWebView2", None) is not None:
                            wv2.CoreWebView2.PermissionRequested += _on_perm
                            break
                        time.sleep(0.1)
            except Exception:
                pass

            if not already_running:
                for _ in range(120):
                    if _is_local_server_alive(port):
                        time.sleep(0.15)
                        window.load_url(app_url)
                        return
                    time.sleep(0.25)

        webview.start(
            func=_configure_native_form_and_load,
            gui="edgechromium",
            debug=False,
            private_mode=False,
            storage_path=os.path.join(LOGS_DIR, "webview_cache"),
        )
    except Exception as exc:
        print(f"[{BRAND_NAME} Desktop] Chuyen sang che do cua so App du phong: {exc}")
        _launch_edge_app_fallback(app_url, server_owned=not already_running, uvicorn_srv=uvicorn_server)
        return
    finally:
        if not already_running and uvicorn_server is not None:
            uvicorn_server.should_exit = True
            time.sleep(0.35)
            os._exit(0)


if __name__ == "__main__":
    launch_desktop_app()

