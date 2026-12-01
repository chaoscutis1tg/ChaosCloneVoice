"""
================================================================================
MODULE: network.py (Quản lý Mạng LAN, Bảo mật CORS/PNA & Chẩn đoán Phần cứng)
ĐÂY LÀ MODULE GÌ:
    Xử lý các tác vụ liên quan đến mạng nội bộ (tự động dò IP mạng LAN thực tế,
    loại bỏ IP ảo WSL/Hyper-V), cấu hình quyền truy cập Private Network Access (PNA)
    cho trình duyệt Chrome/Edge trên mạng LAN và kiểm tra tương thích Driver GPU NVIDIA.

HƯỚNG PHÁT TRIỂN TIẾP:
    - Thêm cơ chế xác thực API Key hoặc mã PIN nội bộ nếu chia sẻ cho mạng công ty lớn.
    - Tích hợp phát quảng bá mDNS/Bonjour (vd: http://chaos-studio.local) hoặc QR Code
      để điện thoại cùng Wi-Fi quét vào ngay.
================================================================================
"""

import inspect
import socket
import subprocess
from typing import List

import torch
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from .config import DEFAULT_APP_PORT


def apply_cuda_cpu_fallback_guard() -> None:
    """
    Khắc phục lỗi Access Violation (C++ Segfault) trong transformers >= 5.x
    khi môi trường cài bản PyTorch CUDA cao hơn phiên bản NVIDIA Driver hiện có.
    """
    if not torch.cuda.is_available():
        torch.cuda.is_current_stream_capturing = lambda: False
        if hasattr(torch.cuda, "graphs"):
            torch.cuda.graphs.is_current_stream_capturing = lambda: False


def detect_gpu_info() -> dict:
    """
    Trả về thông tin chi tiết của GPU và cảnh báo nếu Driver chưa khớp phiên bản CUDA.
    """
    if torch.cuda.is_available():
        gpu_name = torch.cuda.get_device_name(0)
        vram_gb = round(torch.cuda.get_device_properties(0).total_memory / (1024**3), 1)
        return {
            "gpu_name": f"{gpu_name} ({vram_gb} GB VRAM)",
            "gpu_warning": "",
        }

    try:
        out = subprocess.check_output(
            ["nvidia-smi", "--query-gpu=name,driver_version", "--format=csv,noheader"],
            stderr=subprocess.DEVNULL,
            timeout=3,
            text=True,
        ).strip()
        if out:
            gpu_line = out.splitlines()[0]
            cuda_ver = getattr(torch.version, "cuda", None) or "CPU"
            return {
                "gpu_name": gpu_line,
                "gpu_warning": (
                    f"Phát hiện card rời {gpu_line} nhưng PyTorch (CUDA {cuda_ver}) đang chạy chế độ CPU "
                    f"do chưa khớp phiên bản Driver. Hãy chạy lại install.bat hoặc cập nhật NVIDIA Driver để bật GPU."
                ),
            }
    except Exception:
        pass

    return {"gpu_name": "", "gpu_warning": ""}


def get_lan_ipv4_list() -> List[str]:
    """
    Tự động dò danh sách IPv4 mạng LAN thực tế của máy chủ, ưu tiên dải mạng vật lý
    (192.168.x.x, 10.x.x.x) lên trước các card mạng ảo (WSL, Hyper-V, Docker).
    """
    candidates: List[str] = []
    try:
        hostname = socket.gethostname()
        for info in socket.getaddrinfo(hostname, None, socket.AF_INET):
            ip = str(info[4][0])
            if ip.startswith("127.") or ip.startswith("169.254."):
                continue
            if ip not in candidates:
                candidates.append(ip)
    except Exception:
        pass

    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("10.255.255.255", 1))
            primary_ip = s.getsockname()[0]
            if primary_ip and not primary_ip.startswith("127."):
                if primary_ip in candidates:
                    candidates.remove(primary_ip)
                candidates.insert(0, primary_ip)
    except Exception:
        pass

    def _ip_priority(ip: str) -> int:
        if ip.startswith("192.168."):
            return 0
        if ip.startswith("10."):
            return 1
        return 2

    candidates.sort(key=_ip_priority)
    return candidates


def build_lan_urls(port: int = DEFAULT_APP_PORT) -> List[str]:
    """Tạo danh sách đường dẫn HTTP hoàn chỉnh để truy cập từ các máy khác trong mạng LAN."""
    return [f"http://{ip}:{port}" for ip in get_lan_ipv4_list()]


def wait_and_open_browser(port: int = DEFAULT_APP_PORT, timeout_sec: int = 90) -> None:
    """Đợi máy chủ phản hồi thành công trên cổng `port` rồi tự động mở trình duyệt mặc định."""
    import time
    import urllib.request
    import webbrowser

    url = f"http://127.0.0.1:{port}/api/status"
    target = f"http://localhost:{port}"
    for _ in range(timeout_sec):
        time.sleep(1.0)
        try:
            with urllib.request.urlopen(url, timeout=1.5) as resp:
                if resp.status == 200:
                    webbrowser.open(target)
                    return
        except Exception:
            continue


def release_stale_port(port: int = DEFAULT_APP_PORT) -> None:
    """Giải phóng tiến trình máy chủ cũ đang giữ cổng `port` (nếu có) trước khi khởi động phiên mới."""
    import os

    my_pid = os.getpid()
    try:
        out = subprocess.check_output(["netstat", "-ano"], text=True, stderr=subprocess.DEVNULL)
        for line in out.splitlines():
            if f":{port} " in line and "LISTENING" in line:
                parts = line.split()
                pid = int(parts[-1])
                if pid > 0 and pid != my_pid:
                    print(f"[+] Dang dong phien may chu cu tren cong {port} (PID {pid})...")
                    subprocess.run(
                        ["taskkill", "/F", "/T", "/PID", str(pid)],
                        stdout=subprocess.DEVNULL,
                        stderr=subprocess.DEVNULL,
                    )
    except Exception:
        pass


def configure_lan_cors(app: FastAPI) -> None:
    """
    Đăng ký CORS & Private Network Access (LNA/PNA) cho phép mọi thiết bị trong mạng LAN
    kết nối và đọc header thông số phân tích âm thanh `X-Audio-Analysis`.
    """
    cors_kwargs = dict(
        allow_origins=["*"],
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["Content-Disposition", "X-Audio-Analysis"],
    )
    if "allow_private_network" in inspect.signature(CORSMiddleware.__init__).parameters:
        cors_kwargs["allow_private_network"] = True

    app.add_middleware(CORSMiddleware, **cors_kwargs)

    @app.middleware("http")
    async def _pna_fallback_header(request: Request, call_next):
        response = await call_next(request)
        if request.headers.get("access-control-request-private-network") == "true":
            response.headers.setdefault("Access-Control-Allow-Private-Network", "true")
        return response

