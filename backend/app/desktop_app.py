"""
================================================================================
MODULE: desktop_app.py (Ứng dụng Desktop Độc Lập ChaoStudio cho Windows)
ĐÂY LÀ MODULE GÌ:
    Vận hành bản Ứng dụng Desktop độc lập (`ChaoStudio.exe` — Khóa cứng 1 Máy `127.0.0.1`)
    theo kiến trúc **Tách Biệt 2 Tiến Trình (Dual-Process Isolation)**:
    1. **Tiến trình Máy chủ AI ngầm (`run_desktop_backend_server`)**: Chạy độc lập
       FastAPI + Uvicorn + Động cơ Giọng AI trên tiến trình riêng, không bao giờ chiếm
       khóa Python GIL của luồng giao diện cửa sổ.
    2. **Tiến trình Cửa sổ Giao diện nhẹ (`launch_desktop_ui_window`)**: Chỉ nạp riêng
       `pywebview` (WebView2), mở cửa sổ tức thì (< 0.5s), luôn mượt 60 FPS không bao giờ
       bị treo `(Not Responding)` kể cả khi đang tải/nạp mô hình AI hay kết xuất hàng loạt.
    3. Tự động chọn cổng `127.0.0.1` trống nếu cổng `5173` đang bận, tự bỏ qua System Proxy
       cho kết nối nội bộ, gắn Dark Titlebar + Icon 3D `chaostudio.ico` không chặn luồng,
       và tự động giải phóng sạch tiến trình máy chủ ngầm ngay khi đóng cửa sổ `[X]`.
================================================================================
"""

import ctypes
from ctypes import wintypes
import json
import os
import socket
import subprocess
import sys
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
    """Định danh tiến trình là ứng dụng độc lập ChaoStudio trên Windows Taskbar."""
    if os.name != "nt":
        return
    try:
        ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID("ChaoStudio.DesktopApp.3.0")
    except Exception:
        pass


def _configure_loopback_proxy_bypass() -> None:
    """Đảm bảo WebView2 và Python kết nối thẳng `127.0.0.1`, bật ngôn ngữ `vi` chuẩn cho bộ gõ Tiếng Việt."""
    os.environ["NO_PROXY"] = "127.0.0.1,localhost"
    os.environ["no_proxy"] = "127.0.0.1,localhost"
    bypass_flags = "--lang=vi --proxy-bypass-list=<-loopback>;127.0.0.1;localhost --autoplay-policy=no-user-gesture-required"
    existing_args = os.environ.get("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", "").strip()
    if "--proxy-bypass-list=" not in existing_args:
        os.environ["WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"] = (
            f"{existing_args} {bypass_flags}".strip() if existing_args else bypass_flags
        )


def _ensure_gui_stdio_safe(log_filename: str = "desktop_app.log") -> None:
    """Chuyển hướng an toàn `stdout`/`stderr` vào file log khi chạy ngầm không có cửa sổ Console."""
    os.makedirs(LOGS_DIR, exist_ok=True)
    log_file = os.path.join(LOGS_DIR, log_filename)

    def _is_stream_usable(st) -> bool:
        if st is None:
            return False
        try:
            fd = st.fileno()
            if os.name == "nt":
                import msvcrt

                h = msvcrt.get_osfhandle(fd)
                if h in (0, -1, -2):
                    return False
            st.write("")
            st.flush()
            return True
        except Exception:
            return False

    need_stdout = not _is_stream_usable(sys.stdout)
    need_stderr = not _is_stream_usable(sys.stderr)

    if need_stdout or need_stderr:
        stream = open(log_file, "a", encoding="utf-8", errors="replace", buffering=1)
        if need_stdout:
            sys.stdout = stream
        if need_stderr:
            sys.stderr = stream


def _probe_local_chaostudio_server(port: int, timeout_sec: float = 1.0) -> Optional[dict]:
    """Kiểm tra cổng `127.0.0.1:port` có phải máy chủ ChaoStudio đang phản hồi hợp lệ hay không."""
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with opener.open(f"http://127.0.0.1:{port}/api/status", timeout=timeout_sec) as resp:
            if resp.status != 200:
                return None
            data = json.loads(resp.read().decode("utf-8"))
            if isinstance(data, dict) and data.get("brand") == BRAND_NAME:
                return data
    except Exception:
        pass
    return None


def _is_local_server_alive(port: int) -> bool:
    return _probe_local_chaostudio_server(port, timeout_sec=1.2) is not None


def _is_tcp_port_free(port: int) -> bool:
    """
    Kiểm tra cổng TCP thực sự trống trên Windows (chống lỗi Dual-Binding giữa `0.0.0.0` và `127.0.0.1`):
    1. Thử kết nối nhanh `127.0.0.1:port` (nếu có dịch vụ đang lắng nghe -> bận).
    2. Kiểm tra khóa độc quyền (`SO_EXCLUSIVEADDRUSE`) trên cả `127.0.0.1` và `0.0.0.0`.
    """
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        probe.settimeout(0.08)
        if probe.connect_ex(("127.0.0.1", port)) == 0:
            return False

    excl_opt = getattr(socket, "SO_EXCLUSIVEADDRUSE", None)
    for bind_host in ("127.0.0.1", "0.0.0.0"):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            if excl_opt is not None:
                try:
                    s.setsockopt(socket.SOL_SOCKET, excl_opt, 1)
                except OSError:
                    pass
            try:
                s.bind((bind_host, port))
            except OSError:
                return False
    return True


def pick_desktop_port(preferred_port: int = DEFAULT_APP_PORT, allow_reuse_same_edition: bool = False) -> tuple[int, bool]:
    """
    Chọn cổng cục bộ `127.0.0.1` an toàn cho ứng dụng Desktop:
    - Chỉ tái sử dụng máy chủ sẵn có nếu cổng đó ĐANG CHẠY ĐÚNG chế độ `desktop` (tuyệt đối không dùng nhầm máy chủ `web_lan`).
    - Nếu cổng ưu tiên đang trống hoàn toàn trên cả `127.0.0.1` và `0.0.0.0` -> dùng cổng ưu tiên.
    - Nếu cổng ưu tiên đang bận (VD: đang mở Bản Web Mạng LAN trên `5173`) -> tự cấp cổng trống mới (`5174`...) để chạy song song an toàn.
    Trả về `(port, reuse_existing_server)`.
    """
    if _is_tcp_port_free(preferred_port):
        return preferred_port, False

    if allow_reuse_same_edition:
        info = _probe_local_chaostudio_server(preferred_port)
        if info is not None and info.get("deployment_mode") == "desktop":
            is_pub = bool(info.get("edition") == "publisher")
            if is_pub == is_seller_machine():
                return preferred_port, True

    for candidate in range(preferred_port + 1, preferred_port + 40):
        if _is_tcp_port_free(candidate):
            return candidate, False

    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1]), False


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


def _apply_windows_dark_titlebar_and_icon_nonblocking(window_title: str) -> None:
    """
    Bật thanh tiêu đề tối (Immersive Dark Mode) và gắn Icon 3D `chaostudio.ico` bằng
    `SendMessageTimeoutW` (`SMTO_ABORTIFHUNG`) không bao giờ gây khóa chéo (deadlock) với luồng UI WinForms.
    """
    if os.name != "nt":
        return
    try:
        user32 = ctypes.windll.user32
        hwnd = 0
        for _ in range(40):
            hwnd = user32.FindWindowW(None, window_title)
            if hwnd:
                break
            time.sleep(0.05)
        if not hwnd:
            return

        val = ctypes.c_int(0)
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

            SendMessageTimeoutW = user32.SendMessageTimeoutW
            SendMessageTimeoutW.argtypes = [
                wintypes.HWND,
                wintypes.UINT,
                wintypes.WPARAM,
                wintypes.LPARAM,
                wintypes.UINT,
                wintypes.UINT,
                ctypes.POINTER(ctypes.c_size_t),
            ]
            SendMessageTimeoutW.restype = wintypes.LPARAM

            IMAGE_ICON = 1
            LR_LOADFROMFILE = 0x0010
            WM_SETICON = 0x0080
            ICON_SMALL = 0
            ICON_BIG = 1
            SMTO_ABORTIFHUNG = 0x0002

            sm_cx = user32.GetSystemMetrics(49) or 16
            sm_cy = user32.GetSystemMetrics(50) or 16
            lg_cx = user32.GetSystemMetrics(11) or 32
            lg_cy = user32.GetSystemMetrics(12) or 32

            hicon_small = LoadImageW(None, APP_ICON_FILE, IMAGE_ICON, sm_cx, sm_cy, LR_LOADFROMFILE)
            hicon_big = LoadImageW(None, APP_ICON_FILE, IMAGE_ICON, lg_cx, lg_cy, LR_LOADFROMFILE)
            msg_res = ctypes.c_size_t(0)

            if hicon_small:
                _LOADED_WIN32_ICONS.append(hicon_small)
                SendMessageTimeoutW(
                    hwnd, WM_SETICON, ICON_SMALL, hicon_small, SMTO_ABORTIFHUNG, 250, ctypes.byref(msg_res)
                )
            if hicon_big:
                _LOADED_WIN32_ICONS.append(hicon_big)
                SendMessageTimeoutW(
                    hwnd, WM_SETICON, ICON_BIG, hicon_big, SMTO_ABORTIFHUNG, 250, ctypes.byref(msg_res)
                )

            set_cls = getattr(user32, "SetClassLongPtrW", None) or getattr(user32, "SetClassLongW", None)
            if set_cls is not None:
                set_cls.argtypes = [wintypes.HWND, ctypes.c_int, wintypes.LPARAM]
                set_cls.restype = wintypes.LPARAM
                if hicon_big:
                    set_cls(hwnd, -14, hicon_big)
                if hicon_small:
                    set_cls(hwnd, -34, hicon_small)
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
    font-family: 'Segoe UI', system-ui, -apple-system, sans-serif;
    background: radial-gradient(circle at 50% 32%, #EBF6FB 0%, #F7F8FA 72%);
    color: #2B3A55;
    user-select: none;
    overflow: hidden;
  }
  .box {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 18px;
    padding: 38px 48px;
    border-radius: 22px;
    background: #FAF9F5;
    border: 1px solid #DCE6EE;
    box-shadow: 0 18px 46px rgba(43, 58, 85, 0.09);
    text-align: center;
  }
  .fox-halo {
    width: 84px;
    height: 84px;
    border-radius: 24px;
    background: #EBF6FB;
    border: 1px solid #B8CDE0;
    display: flex;
    align-items: center;
    justify-content: center;
    box-shadow: 0 8px 22px rgba(107, 184, 220, 0.20);
  }
  h1 { font-size: 23px; font-weight: 750; letter-spacing: -0.02em; color: #2B3A55; }
  p { font-size: 13.8px; color: #5B6E8A; }
  .bar {
    width: 244px;
    height: 6px;
    border-radius: 99px;
    background: #E4EEF6;
    overflow: hidden;
    margin-top: 4px;
  }
  .fill {
    width: 46%;
    height: 100%;
    border-radius: 99px;
    background: linear-gradient(90deg, #55A5CE, #8ECAE6, #A8E6CF);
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
    <div class="fox-halo">
      <svg xmlns="http://www.w3.org/2000/svg" width="58" height="58" viewBox="0 0 256 256">
        <path d="M50 110C44 86 42 61 50 41C54 30 61 33 70 45L98 80Q128 70 158 80L186 45C195 33 202 30 206 41C214 61 212 86 206 110L218 105Q229 120 215 128L229 124Q229 141 216 146L228 145Q224 159 210 163L219 169Q208 185 190 187L194 194Q174 205 154 203Q128 210 102 203Q82 205 62 194L66 187Q48 185 37 169L46 163Q32 159 28 145L40 146Q27 141 27 124L41 128Q27 120 38 105Z" fill="#FAF9F5" stroke="#365F91" stroke-width="6" stroke-linejoin="round"/>
        <path d="M59 55Q61 75 84 94L64 116Q54 93 59 55Z M197 55Q195 75 172 94L192 116Q202 93 197 55Z M128 91C116 91 113 105 128 119C143 105 140 91 128 91ZM112 104C104 94 94 98 99 109L117 119ZM144 104C152 94 162 98 157 109L139 119Z" fill="#8ECAE6"/>
        <path d="M48 147l13 5m-12 7 12 1m147-13-13 5m12 7-12 1" stroke="#8ECAE6" stroke-width="4" stroke-linecap="round"/>
        <g fill="#2B3A55">
          <ellipse cx="89" cy="145" rx="18" ry="23"/><ellipse cx="167" cy="145" rx="18" ry="23"/>
          <path d="M76 132Q66 132 63 123Q64 140 77 142ZM180 132Q190 132 193 123Q192 140 179 142Z"/>
          <path d="M122 168Q128 164 134 168Q132 173 128 173Q124 173 122 168Z"/>
          <path d="M116 177q6 7 12 0q6 7 12 0" fill="none" stroke="#2B3A55" stroke-width="3" stroke-linecap="round"/>
          <circle cx="82" cy="137" r="3.5" fill="#FAF9F5"/><circle cx="160" cy="137" r="3.5" fill="#FAF9F5"/>
        </g>
      </svg>
    </div>
    <div>
      <h1>ChaoStudio</h1>
      <p style="margin-top:6px;">Đang mở Phòng Thu &amp; Sản Xuất Giọng Thoại AI...</p>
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

    ps_script = """
$desktop = [Environment]::GetFolderPath('Desktop')
$lnkPath = Join-Path $desktop ($env:CHAOS_LNK_NAME + '.lnk')
$wsh = New-Object -ComObject WScript.Shell
$sc = $wsh.CreateShortcut($lnkPath)
$sc.TargetPath = $env:CHAOS_LNK_TARGET
$sc.WorkingDirectory = $env:CHAOS_LNK_WORKDIR
$sc.IconLocation = $env:CHAOS_LNK_ICON
$sc.Description = $env:CHAOS_LNK_DESC
$sc.Save()
Write-Output $lnkPath
"""
    ps_env = os.environ.copy()
    ps_env["CHAOS_LNK_NAME"] = BRAND_NAME
    ps_env["CHAOS_LNK_TARGET"] = target_exe
    ps_env["CHAOS_LNK_WORKDIR"] = PROJECT_ROOT
    ps_env["CHAOS_LNK_ICON"] = icon_file
    ps_env["CHAOS_LNK_DESC"] = f"{BRAND_NAME} - Phòng Thu & Sản Xuất Giọng Thoại AI"
    res = subprocess.run(
        ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", ps_script],
        stdin=subprocess.DEVNULL,
        env=ps_env,
        capture_output=True,
        text=True,
        timeout=15,
    )
    if res.returncode != 0:
        raise RuntimeError(res.stderr.strip() or "Không thể tạo biểu tượng ra Màn hình chính.")
    return res.stdout.strip()


def _launch_edge_app_fallback(port: int, server_proc: Optional[subprocess.Popen] = None) -> None:
    """Phương án dự phòng tự động nếu máy Windows tắt WebView2: mở cửa sổ Edge/Chrome App không thanh địa chỉ."""
    app_url = f"http://127.0.0.1:{port}"
    candidates = [
        os.path.expandvars(r"%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"),
        os.path.expandvars(r"%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"),
        os.path.expandvars(r"%ProgramFiles%\Google\Chrome\Application\chrome.exe"),
        os.path.expandvars(r"%LocalAppData%\Google\Chrome\Application\chrome.exe"),
    ]
    for _ in range(120):
        if _is_local_server_alive(port):
            break
        if server_proc is not None and server_proc.poll() is not None:
            break
        time.sleep(0.3)

    fb_w, fb_h, _fb_min, _fb_scr = _resolve_adaptive_desktop_window_geometry()
    for browser_bin in candidates:
        if os.path.isfile(browser_bin):
            user_profile_dir = os.path.join(LOGS_DIR, "app_window_profile")
            proc = subprocess.Popen(
                [
                    browser_bin,
                    f"--app={app_url}",
                    f"--user-data-dir={user_profile_dir}",
                    f"--window-size={fb_w},{fb_h}",
                    "--no-first-run",
                    "--no-default-browser-check",
                    "--proxy-bypass-list=<-loopback>;127.0.0.1;localhost",
                ],
                stdin=subprocess.DEVNULL,
            )
            proc.wait()
            return


def _resolve_adaptive_desktop_window_geometry(screens_list=None):
    """
    Tính toán kích thước & màn hình hiển thị tối ưu cho cả Màn hình Ngang (Full HD / 2K / Laptop 1366x768)
    lẫn Màn hình Xoay Dọc (Vertical Full HD 1080x1920, 125% DPI 864x1536, Vertical QHD 1440x2560)
    và chế độ chia đôi màn hình (Windows Snap Left/Right/Top/Bottom):
    - Tự động nhận diện đúng màn hình nơi con trỏ chuột đang đứng (hỗ trợ thiết lập 2-3 màn hình ngang + dọc).
    - Trên màn hình dọc (`height > width`), tự thu gọn bề ngang vừa khít màn hình và mở rộng chiều dọc
      để không bao giờ tràn cửa sổ ra ngoài mép màn hình 1080px.
    - Hạ `min_size` xuống `(420, 520)` để người dùng tự do chia đôi cửa sổ cạnh CapCut / Premiere Pro.
    """
    chosen_screen = None
    sw, sh = 1920, 1080

    if screens_list:
        chosen_screen = screens_list[0]
        if os.name == "nt" and len(screens_list) > 1:
            try:
                pt = wintypes.POINT()
                if ctypes.windll.user32.GetCursorPos(ctypes.byref(pt)):
                    cx, cy = int(pt.x), int(pt.y)
                    matched = None
                    for s in screens_list:
                        if s.x <= cx < (s.x + s.width) and s.y <= cy < (s.y + s.height):
                            matched = s
                            break
                    if matched is None:
                        try:
                            dpi = ctypes.windll.user32.GetDpiForSystem() or 96
                        except Exception:
                            dpi = 96
                        scale = max(1.0, float(dpi) / 96.0)
                        lx, ly = int(cx / scale), int(cy / scale)
                        for s in screens_list:
                            if s.x <= lx < (s.x + s.width) and s.y <= ly < (s.y + s.height):
                                matched = s
                                break
                    if matched is not None:
                        chosen_screen = matched
            except Exception:
                pass
        sw = max(480, int(getattr(chosen_screen, "width", 1920) or 1920))
        sh = max(540, int(getattr(chosen_screen, "height", 1080) or 1080))
    elif os.name == "nt":
        try:
            rect = wintypes.RECT()
            # SPI_GETWORKAREA = 0x0030 (trừ sẵn thanh Taskbar ngang hoặc dọc)
            if ctypes.windll.user32.SystemParametersInfoW(0x0030, 0, ctypes.byref(rect), 0):
                sw = max(480, int(rect.right - rect.left))
                sh = max(540, int(rect.bottom - rect.top))
            else:
                sw = max(480, int(ctypes.windll.user32.GetSystemMetrics(0)))
                sh = max(540, int(ctypes.windll.user32.GetSystemMetrics(1)))
        except Exception:
            sw, sh = 1920, 1080

    usable_w = max(380, sw - 40)
    usable_h = max(500, sh - 68)

    if sh > sw:
        # Màn hình xoay dọc (VD: Vertical Full HD 1080x1920, 864x1536 @125%, 1440x2560)
        win_w = min(usable_w, min(1160, max(680, int(sw * 0.93))))
        win_h = min(usable_h, min(1520, max(720, int(sh * 0.84))))
    else:
        # Màn hình ngang chuẩn / rộng / laptop (1920x1080, 1366x768, 2560x1440, Ultrawide)
        win_w = min(usable_w, min(1420, max(920, int(sw * 0.84))))
        win_h = min(usable_h, min(900, max(600, int(sh * 0.85))))

    min_w = min(420, usable_w)
    min_h = min(520, usable_h)
    return int(win_w), int(win_h), (int(min_w), int(min_h)), chosen_screen


def run_desktop_backend_server(port: int = DEFAULT_APP_PORT) -> None:
    """
    TIẾN TRÌNH 1 (Chạy ngầm hoàn toàn độc lập với cửa sổ UI):
    Khởi chạy FastAPI + Uvicorn + Động cơ Giọng AI khóa cứng tại `127.0.0.1:<port>`.
    """
    os.environ["CHAOS_RUNTIME_MODE"] = "desktop"
    os.environ["CHAOS_PORT"] = str(int(port))
    _configure_loopback_proxy_bypass()
    _ensure_gui_stdio_safe("desktop_server.log")

    import uvicorn
    from .main import app as fastapi_app

    uvicorn.run(
        fastapi_app,
        host="127.0.0.1",
        port=int(port),
        log_level="warning",
        access_log=False,
        timeout_keep_alive=65,
    )


def launch_desktop_ui_window(
    port: int = DEFAULT_APP_PORT,
    server_proc: Optional[subprocess.Popen] = None,
) -> None:
    """
    TIẾN TRÌNH 2 (Cửa sổ Giao diện thuần nhẹ — 0% PyTorch / Uvicorn):
    Chỉ nạp `pywebview`, hiển thị tức thì màn hình chào Dark Ocean mượt 60 FPS và chuyển
    thẳng vào giao diện Phòng Thu ngay khi tiến trình máy chủ nội bộ phản hồi.
    """
    os.environ["CHAOS_RUNTIME_MODE"] = "desktop"
    _set_windows_app_user_model_id()
    _configure_loopback_proxy_bypass()
    _ensure_gui_stdio_safe("desktop_ui.log")

    publisher_title = f"{BRAND_NAME} — Phòng Thu & Sản Xuất Giọng Thoại AI (Bản Quản Trị)"
    customer_title = f"{BRAND_NAME} — Phòng Thu & Sản Xuất Giọng Thoại AI"
    win_title = publisher_title if is_seller_machine() else customer_title

    if _focus_existing_app_window([publisher_title, customer_title]):
        return

    app_url = f"http://127.0.0.1:{int(port)}"
    already_alive = _is_local_server_alive(int(port))

    try:
        import webview

        webview.settings["ALLOW_DOWNLOADS"] = True
        webview.settings["OPEN_EXTERNAL_LINKS_IN_BROWSER"] = True
        webview.settings["SHOW_DEFAULT_MENUS"] = False

        win_w, win_h, win_min_size, target_screen = _resolve_adaptive_desktop_window_geometry(
            getattr(webview, "screens", None)
        )
        create_kwargs = {
            "title": win_title,
            "url": app_url if already_alive else None,
            "html": None if already_alive else SPLASH_HTML,
            "width": win_w,
            "height": win_h,
            "min_size": win_min_size,
            "background_color": "#F7F8FA",
            "text_select": True,
        }
        if target_screen is not None:
            create_kwargs["screen"] = target_screen

        window = webview.create_window(**create_kwargs)

        def _background_window_bootstrap() -> None:
            _apply_windows_dark_titlebar_and_icon_nonblocking(win_title)

            if not already_alive:
                for _ in range(360):
                    if server_proc is not None and server_proc.poll() is not None:
                        window.load_html(
                            SPLASH_HTML.replace(
                                "Đang mở Phòng Thu &amp; Sản Xuất Giọng Thoại AI...",
                                "Không thể khởi động động cơ nội bộ. Vui lòng đóng và mở lại ứng dụng.",
                            )
                        )
                        return
                    if _is_local_server_alive(int(port)):
                        try:
                            window.events.loaded.clear()
                        except Exception:
                            pass
                        window.load_url(app_url)
                        break
                    time.sleep(0.25)

            # Cấu hình trên đúng luồng STA UI: cấp quyền Micro, mở khóa hoàn toàn IME gõ Tiếng Việt,
            # cho phép menu chuột phải Sao chép/Dán và tự chuyển tiêu điểm bàn phím thẳng vào vùng soạn thảo WebView2
            try:
                window.events.loaded.wait(12)
                native_form = getattr(window, "native", None)
                if native_form is not None:
                    import System.Windows.Forms as WinForms
                    from System import Action
                    from System.Reflection import BindingFlags
                    from Microsoft.Web.WebView2.Core import (
                        CoreWebView2MoveFocusReason,
                        CoreWebView2PermissionState,
                    )

                    def _configure_webview_ime_and_permissions_on_ui_thread() -> None:
                        try:
                            native_form.ImeMode = WinForms.ImeMode.NoControl
                            browser_ctrl = getattr(native_form, "browser", None)
                            wv2 = getattr(browser_ctrl, "webview", None) if browser_ctrl is not None else None
                            if wv2 is None:
                                return

                            wv2.ImeMode = WinForms.ImeMode.NoControl
                            core_wv2 = getattr(wv2, "CoreWebView2", None)
                            if core_wv2 is not None:
                                settings = core_wv2.Settings
                                # Bật luồng phím chuẩn Chromium & menu chuột phải Cắt/Sao chép/Dán văn bản Tiếng Việt
                                # (vẫn khóa cứng AreDevToolsEnabled = False để bảo vệ mã nguồn thương mại)
                                settings.AreDevToolsEnabled = False
                                settings.AreDefaultContextMenusEnabled = True
                                settings.AreBrowserAcceleratorKeysEnabled = True

                                def _on_perm(sender, args):
                                    uri_str = str(args.Uri)
                                    if "127.0.0.1" in uri_str or "localhost" in uri_str:
                                        args.State = CoreWebView2PermissionState.Allow

                                core_wv2.PermissionRequested += _on_perm

                            # Trích xuất CoreWebView2Controller để đồng bộ tiêu điểm IME với UniKey / EVKey / Windows Telex
                            ctrl_field = wv2.GetType().GetField(
                                "_coreWebView2Controller",
                                BindingFlags.Instance | BindingFlags.NonPublic,
                            )
                            wv2_controller = ctrl_field.GetValue(wv2) if ctrl_field is not None else None

                            def _sync_ime_focus(*_args):
                                try:
                                    wv2.Focus()
                                    if wv2_controller is not None:
                                        wv2_controller.MoveFocus(CoreWebView2MoveFocusReason.Programmatic)
                                except Exception:
                                    pass

                            if wv2_controller is not None:
                                def _guard_devtools_accelerators(sender, args):
                                    try:
                                        vk = int(args.VirtualKey)
                                        # Chặn F12 (0x7B) và F5 (0x74) vô tình làm mất kịch bản đang gõ;
                                        # giữ nguyên 100% tổ hợp gõ Tiếng Việt, Backspace, VK_PACKET Unicode, Ctrl+C/V/X/A/Z
                                        if vk in (0x7B, 0x74):
                                            args.Handled = True
                                    except Exception:
                                        pass

                                wv2_controller.AcceleratorKeyPressed += _guard_devtools_accelerators

                            wv2.NavigationCompleted += _sync_ime_focus
                            native_form.Activated += _sync_ime_focus
                            _sync_ime_focus()
                        except Exception:
                            pass

                    native_form.BeginInvoke(Action(_configure_webview_ime_and_permissions_on_ui_thread))
            except Exception:
                pass

        # Tách thư mục bộ nhớ đệm WebView2 theo từng thư mục cài đặt để không khóa file khi mở khác bản
        wv_cache_dir = os.path.join(LOGS_DIR, f"webview_cache_{int(port)}")
        webview.start(
            func=_background_window_bootstrap,
            gui="edgechromium",
            debug=False,
            private_mode=False,
            storage_path=wv_cache_dir,
        )
    except Exception as exc:
        print(f"[{BRAND_NAME} Desktop] Chuyen sang che do cua so App du phong: {exc}")
        _launch_edge_app_fallback(int(port), server_proc=server_proc)


def launch_desktop_app() -> None:
    """
    Điểm khởi chạy dành cho môi trường phát triển (`d:\\ChaosCloneVoice\\ChaoStudio.exe`):
    Tự động tách tiến trình Máy chủ AI ngầm (`--backend-only`) và tiến trình Cửa sổ Giao diện.
    """
    _set_windows_app_user_model_id()
    publisher_title = f"{BRAND_NAME} — Phòng Thu & Sản Xuất Giọng Thoại AI (Bản Quản Trị)"
    customer_title = f"{BRAND_NAME} — Phòng Thu & Sản Xuất Giọng Thoại AI"
    if _focus_existing_app_window([publisher_title, customer_title]):
        return

    port, reuse_existing = pick_desktop_port(DEFAULT_APP_PORT, allow_reuse_same_edition=True)
    server_proc: Optional[subprocess.Popen] = None

    if not reuse_existing:
        py_exe = sys.executable
        if py_exe.lower().endswith("pythonw.exe"):
            cand_py = os.path.join(os.path.dirname(py_exe), "python.exe")
            if os.path.isfile(cand_py):
                py_exe = cand_py

        env = os.environ.copy()
        env["CHAOS_RUNTIME_MODE"] = "desktop"
        env["CHAOS_PORT"] = str(port)
        env["PYTHONUTF8"] = "1"
        creation_flags = 0x08000000 if os.name == "nt" else 0  # CREATE_NO_WINDOW
        backend_cwd = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))

        server_proc = subprocess.Popen(
            [py_exe, "-m", "app.desktop_app", "--backend-only", str(port)],
            cwd=backend_cwd,
            env=env,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            creationflags=creation_flags,
        )

    try:
        launch_desktop_ui_window(port=port, server_proc=server_proc)
    finally:
        if server_proc is not None and server_proc.poll() is None:
            try:
                server_proc.terminate()
                server_proc.wait(timeout=3)
            except Exception:
                try:
                    server_proc.kill()
                except Exception:
                    pass


if __name__ == "__main__":
    if len(sys.argv) >= 2 and sys.argv[1] == "--backend-only":
        srv_port = int(sys.argv[2]) if len(sys.argv) >= 3 else DEFAULT_APP_PORT
        run_desktop_backend_server(port=srv_port)
    elif len(sys.argv) >= 2 and sys.argv[1] == "--ui-only":
        ui_port = int(sys.argv[2]) if len(sys.argv) >= 3 else DEFAULT_APP_PORT
        launch_desktop_ui_window(port=ui_port)
    else:
        launch_desktop_app()
