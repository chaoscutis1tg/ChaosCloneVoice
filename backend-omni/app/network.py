"""
================================================================================
MODULE: network.py (Quản lý Mạng LAN, Bảo mật CORS/PNA & Tự động Nhận diện GPU)
ĐÂY LÀ MODULE GÌ:
    Xử lý các tác vụ liên quan đến mạng nội bộ (tự động dò IP mạng LAN thực tế,
    loại bỏ IP ảo WSL/Hyper-V), cấu hình quyền truy cập Private Network Access (PNA)
    cho trình duyệt trên mạng LAN, và tự động nhận diện mọi dòng Card đồ họa
    (NVIDIA RTX 20/30/40/50-series, GTX, Workstation hoặc máy chỉ dùng CPU Intel/AMD)
    cùng phiên bản Driver để chọn đúng gói PyTorch CUDA/CPU tương thích nhất.

HƯỚNG PHÁT TRIỂN TIẾP:
    - Thêm cơ chế xác thực API Key hoặc mã PIN nội bộ nếu chia sẻ cho mạng công ty lớn.
    - Tích hợp phát quảng bá mDNS/Bonjour (vd: http://chaos-studio.local) hoặc QR Code
      để điện thoại cùng Wi-Fi quét vào ngay.
================================================================================
"""

import inspect
import os
import shutil
import socket
import subprocess
import sys
import time
from typing import Dict, List

try:
    import torch
except ImportError:
    torch = None  # Cho phép gọi trực tiếp từ install.bat trước khi cài đặt PyTorch

from .config import DEFAULT_APP_PORT, FRONTEND_DIST_DIR, PROJECT_ROOT

# Bộ nhớ đệm TTL 60 giây cho thông tin Card mạng & Tường lửa để `/api/status` phản hồi tức thì (< 1ms)
_NET_CACHE: Dict[str, object] = {
    "ts": 0.0,
    "interfaces": [],
    "firewall": {},
}


def apply_cuda_cpu_fallback_guard() -> None:
    """
    Khắc phục lỗi Access Violation (C++ Segfault) trong transformers >= 5.x
    khi môi trường cài bản PyTorch CUDA cao hơn phiên bản NVIDIA Driver hiện có.
    """
    if torch is not None and not torch.cuda.is_available():
        torch.cuda.is_current_stream_capturing = lambda: False
        if hasattr(torch.cuda, "graphs"):
            torch.cuda.graphs.is_current_stream_capturing = lambda: False


def probe_nvidia_hardware() -> Dict[str, object]:
    """
    Dò thông tin phần cứng GPU NVIDIA thực tế thông qua `nvidia-smi` (hoạt động độc lập
    kể cả khi chưa cài PyTorch). Trả về tên card, phiên bản Driver và Compute Capability.
    """
    smi_path = shutil.which("nvidia-smi")
    if not smi_path:
        program_files = os.environ.get("ProgramFiles", r"C:\Program Files")
        fallback_smi = os.path.join(program_files, "NVIDIA Corporation", "NVSMI", "nvidia-smi.exe")
        if os.path.exists(fallback_smi):
            smi_path = fallback_smi

    if not smi_path:
        return {
            "has_nvidia": False,
            "gpu_name": "",
            "driver_version": "",
            "driver_major": 0,
            "compute_cap": 0.0,
        }

    try:
        out = subprocess.check_output(
            [smi_path, "--query-gpu=name,driver_version,compute_cap", "--format=csv,noheader"],
            stderr=subprocess.DEVNULL,
            timeout=4,
            text=True,
        ).strip()
        if out:
            first_line = out.splitlines()[0]
            parts = [p.strip() for p in first_line.split(",")]
            gpu_name = parts[0] if len(parts) > 0 else "NVIDIA GPU"
            driver_ver = parts[1] if len(parts) > 1 else "0.0"
            comp_str = parts[2] if len(parts) > 2 else "0.0"

            drv_major_str = driver_ver.split(".")[0]
            drv_major = int(drv_major_str) if drv_major_str.isdigit() else 0
            try:
                comp_cap = float(comp_str)
            except ValueError:
                comp_cap = 0.0

            return {
                "has_nvidia": True,
                "gpu_name": gpu_name,
                "driver_version": driver_ver,
                "driver_major": drv_major,
                "compute_cap": comp_cap,
            }
    except Exception:
        pass

    return {
        "has_nvidia": False,
        "gpu_name": "",
        "driver_version": "",
        "driver_major": 0,
        "compute_cap": 0.0,
    }


def recommend_pytorch_wheel() -> Dict[str, str]:
    """
    Tự động ánh xạ dòng Card đồ họa & phiên bản NVIDIA Driver sang kênh PyTorch chuẩn xác:
      - Máy không có GPU NVIDIA rời (Intel / AMD) -> `cpu`
      - RTX 50-series Blackwell (`compute_cap >= 10.0`):
          + Driver >= 580 -> `cu130`
          + Driver <  580 -> `cu128` (yêu cầu tối thiểu Driver >= 570 cho kiến trúc Blackwell)
      - Các dòng RTX 40 / 30 / 20 / GTX 16xx / Quadro / Tesla:
          + Driver >= 580 -> `cu130`
          + Driver >= 570 -> `cu128`
          + Driver >= 560 -> `cu126` (VD: RTX 3060 Driver 560.94)
          + Driver >= 545 -> `cu124`
          + Driver >= 525 -> `cu121`
          + Driver <  525 -> `cpu` (kèm khuyến nghị cập nhật Driver NVIDIA)
    """
    hw = probe_nvidia_hardware()
    if not hw["has_nvidia"]:
        return {
            "tag": "cpu",
            "index_url": "https://download.pytorch.org/whl/cpu",
            "summary": "Khong phat hien GPU NVIDIA roi -> Su dung ban PyTorch CPU toi uu nhe",
            "gpu_name": "",
        }

    name = str(hw["gpu_name"])
    drv_ver = str(hw["driver_version"])
    drv_major = int(hw["driver_major"])
    cc = float(hw["compute_cap"])

    if cc >= 10.0:
        tag = "cu130" if drv_major >= 580 else "cu128"
    elif drv_major >= 580:
        tag = "cu130"
    elif drv_major >= 570:
        tag = "cu128"
    elif drv_major >= 560:
        tag = "cu126"
    elif drv_major >= 545:
        tag = "cu124"
    elif drv_major >= 525:
        tag = "cu121"
    else:
        tag = "cpu"

    index_url = f"https://download.pytorch.org/whl/{tag}"
    if tag == "cpu":
        summary = f"{name} (Driver {drv_ver} qua cu < 525) -> Tam dung CPU (Hay cap nhat NVIDIA Driver)"
    else:
        summary = f"{name} (Driver {drv_ver}, Compute {cc}) -> Tu dong chon PyTorch {tag.upper()}"

    return {
        "tag": tag,
        "index_url": index_url,
        "summary": summary,
        "gpu_name": name,
    }


def ensure_matching_pytorch_installed() -> int:
    """
    Đảm bảo phiên bản `torch` và `torchaudio` trong môi trường Python hiện tại khớp với
    phần cứng GPU & Driver của máy. Trả về `0` nếu thành công.
    """
    rec = recommend_pytorch_wheel()
    expected_tag = rec["tag"]
    index_url = rec["index_url"]
    print(f"[+] Nhan dien Phan cung : {rec['summary']}")
    print(f"[+] Kenh PyTorch        : {index_url}")

    already_ok = False
    need_clean_uninstall = False

    try:
        import importlib
        t_mod = importlib.import_module("torch")
        importlib.import_module("torchaudio")
        ver_str = str(getattr(t_mod, "__version__", "")).lower()
        cuda_ok = bool(t_mod.cuda.is_available())

        if expected_tag == "cpu":
            already_ok = True
        elif cuda_ok:
            already_ok = True
        else:
            # Đã cài torch nhưng không bật được CUDA (do lệch bản cu130 vs cu126 hoặc bản +cpu)
            need_clean_uninstall = True
            print(f"[!] Phat hien PyTorch hien tai ({ver_str}) chua khop Driver -> Dang dong bo sang {expected_tag}...")
    except ImportError:
        already_ok = False

    if already_ok:
        print("[+] PyTorch hien tai da tuong thich hoan hao voi phan cung may!")
        return 0

    if need_clean_uninstall:
        subprocess.run(
            [sys.executable, "-m", "pip", "uninstall", "-y", "torch", "torchaudio", "torchvision"],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )

    cmd = [
        sys.executable,
        "-m",
        "pip",
        "install",
        "--upgrade",
        "torch",
        "torchaudio",
        "--index-url",
        index_url,
    ]
    res = subprocess.run(cmd)
    return res.returncode


def needs_pytorch_driver_repair() -> bool:
    """
    Kiểm tra nhanh khi chạy `start.bat`: Nếu máy có card NVIDIA hỗ trợ CUDA (Driver >= 525)
    nhưng môi trường Python đang gắn nhầm gói PyTorch khác kênh (ví dụ pull code sang máy khác
    hoặc lệch cu130 / cpu) khiến `torch.cuda.is_available() == False`, trả về `True`.
    """
    rec = recommend_pytorch_wheel()
    expected_tag = rec["tag"]
    if expected_tag == "cpu":
        return False
    if torch is None:
        return True
    if torch.cuda.is_available():
        return False
    ver_str = str(getattr(torch, "__version__", "")).lower()
    # Chỉ yêu cầu cài sửa tự động nếu tag hiện tại chưa đúng expected_tag (chống lặp vô hạn)
    return f"+{expected_tag}" not in ver_str


def detect_gpu_info() -> dict:
    """
    Trả về thông tin chi tiết của GPU và cảnh báo nếu Driver chưa khớp phiên bản CUDA.
    """
    if torch is not None and torch.cuda.is_available():
        gpu_name = torch.cuda.get_device_name(0)
        vram_gb = round(torch.cuda.get_device_properties(0).total_memory / (1024**3), 1)
        return {
            "gpu_name": f"{gpu_name} ({vram_gb} GB VRAM)",
            "gpu_warning": "",
        }

    hw = probe_nvidia_hardware()
    if hw["has_nvidia"]:
        rec = recommend_pytorch_wheel()
        cuda_ver = getattr(torch.version, "cuda", None) if torch is not None else None
        cuda_label = cuda_ver or "CPU"
        return {
            "gpu_name": f"{hw['gpu_name']}, Driver {hw['driver_version']}",
            "gpu_warning": (
                f"Phát hiện card rời {hw['gpu_name']} (Driver {hw['driver_version']}) nhưng PyTorch (CUDA {cuda_label}) "
                f"đang chạy chế độ CPU. Hãy chạy lại install.bat để tự động đồng bộ bản {rec['tag'].upper()} hoặc cập nhật NVIDIA Driver."
            ),
        }

    return {"gpu_name": "", "gpu_warning": ""}


def get_network_interfaces_detail() -> List[Dict[str, str]]:
    """
    Dò toàn bộ các giao diện mạng IPv4 khả dụng (Ethernet, Wi-Fi, VLAN phụ, Tailscale/ZeroTier/Radmin VPN),
    loại bỏ card ảo nội bộ WSL/Hyper-V Default Switch để hiển thị rõ cho các máy khác dải mạng truy cập.
    """
    interfaces: List[Dict[str, str]] = []
    seen_ips = set()
    ignored_virtual_ips = set()

    # 1. Phân tích chi tiết từ `ipconfig` trên Windows để biết tên Card mạng & bỏ qua Hyper-V/WSL ảo
    if os.name == "nt":
        try:
            raw = subprocess.check_output(["ipconfig"], text=True, stderr=subprocess.DEVNULL, errors="ignore")
            current_adapter = "Network Adapter"
            for line in raw.splitlines():
                stripped = line.strip()
                if not stripped:
                    continue
                if not line.startswith(" ") and stripped.endswith(":"):
                    current_adapter = stripped[:-1].strip()
                    continue

                if "IPv4" in stripped and ":" in stripped:
                    ip_part = stripped.split(":", 1)[1].strip()
                    ip_clean = ip_part.split("(")[0].strip()
                    lower_adp = current_adapter.lower()
                    # Ghi nhận IP của Switch ảo nội bộ (Hyper-V / WSL / Docker) để loại khỏi danh sách hiển thị
                    if any(k in lower_adp for k in ("default switch", "wsl", "docker", "loopback", "vmware", "virtualbox")):
                        if ip_clean:
                            ignored_virtual_ips.add(ip_clean)
                        continue

                    if (
                        ip_clean
                        and not ip_clean.startswith("127.")
                        and not ip_clean.startswith("169.254.")
                        and ip_clean not in seen_ips
                    ):
                        seen_ips.add(ip_clean)
                        interfaces.append({"adapter": current_adapter, "ip": ip_clean})
        except Exception:
            pass

    # 2. Dự phòng qua socket chuẩn đa nền tảng
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("10.255.255.255", 1))
            primary_ip = s.getsockname()[0]
            if (
                primary_ip
                and not primary_ip.startswith("127.")
                and primary_ip not in seen_ips
                and primary_ip not in ignored_virtual_ips
            ):
                seen_ips.add(primary_ip)
                interfaces.insert(0, {"adapter": "Mạng chính (Primary)", "ip": primary_ip})
    except Exception:
        pass

    try:
        hostname = socket.gethostname()
        for info in socket.getaddrinfo(hostname, None, socket.AF_INET):
            ip = str(info[4][0])
            if ip.startswith("127.") or ip.startswith("169.254.") or ip in seen_ips or ip in ignored_virtual_ips:
                continue
            seen_ips.add(ip)
            interfaces.append({"adapter": "Card mạng nội bộ", "ip": ip})
    except Exception:
        pass

    def _iface_priority(item: Dict[str, str]) -> int:
        ip = item["ip"]
        if ip.startswith("192.168."):
            return 0
        if ip.startswith("10."):
            return 1
        if ip.startswith("100.") or ip.startswith("26."):  # Tailscale / Radmin VPN xuyên dải mạng
            return 2
        return 3

    interfaces.sort(key=_iface_priority)
    return interfaces


def get_lan_ipv4_list() -> List[str]:
    """
    Trả về danh sách IPv4 thực tế của máy chủ để truy cập từ cả cùng lớp mạng (192.168.1.x)
    lẫn khác lớp mạng / VLAN / Router phụ (192.168.2.x, 10.x.x.x, VPN...).
    """
    return [item["ip"] for item in get_network_interfaces_detail()]


def inspect_firewall_multisubnet(port: int = DEFAULT_APP_PORT) -> Dict[str, object]:
    """
    Kiểm tra quy tắc Tường lửa Windows trên cổng `port`:
    Phát hiện xem quy tắc cũ có đang bị giới hạn `LocalSubnet` (chặn các máy khác dải như .2.x) hay đã mở `Any`.
    """
    rule_name = f"Chaos Studio Production LAN {port}"
    if os.name != "nt":
        return {"ok": True, "multi_subnet": True, "detail": "Non-Windows OS"}

    try:
        out = subprocess.check_output(
            ["netsh", "advfirewall", "firewall", "show", "rule", f"name={rule_name}"],
            stderr=subprocess.DEVNULL,
            text=True,
            errors="ignore",
        )
        low = out.lower()
        if "localsubnet" in low:
            return {
                "ok": False,
                "multi_subnet": False,
                "detail": (
                    "Tường lửa Windows hiện chỉ cho phép cùng lớp mạng (LocalSubnet), đang chặn các dải khác "
                    "(VD: 192.168.2.x, 10.x.x.x). Hãy chạy start.bat hoặc install.bat bằng quyền Administrator 1 lần để mở toàn dải."
                ),
            }
        if "enabled:" in low and "yes" in low:
            return {
                "ok": True,
                "multi_subnet": True,
                "detail": "Đã mở kết nối Đa Dải Mạng (Cho phép mọi lớp mạng 192.168.x.x, 10.x.x.x, VLAN & VPN).",
            }
    except Exception:
        pass

    return {
        "ok": False,
        "multi_subnet": False,
        "detail": (
            f"Chưa mở cổng {port} cho đa dải mạng trên Windows Firewall. "
            "Hãy chạy chuột phải -> Run as administrator vào start.bat hoặc install.bat 1 lần."
        ),
    }


def ensure_multisubnet_firewall_rule(port: int = DEFAULT_APP_PORT) -> bool:
    """
    Mở cổng mạng đa dải IP (`remoteip=any`, `edge=yes`, `profile=any`) trên Windows Firewall
    khi tiến trình có quyền Administrator — khắc phục triệt để lỗi máy ở dải `.2.x` / VLAN khác
    không vào được máy chủ ở dải `.1.x`.
    """
    if os.name != "nt":
        return True

    status = inspect_firewall_multisubnet(port)
    if status.get("multi_subnet"):
        return True

    # Kiểm tra quyền Admin hợp lệ
    admin_check = subprocess.run(
        ["net", "session"],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    if admin_check.returncode != 0:
        return False

    rule_name = f"Chaos Studio Production LAN {port}"
    py_rule_name = "Chaos Studio Python MultiSubnet"
    subprocess.run(
        ["netsh", "advfirewall", "firewall", "delete", "rule", f"name={rule_name}"],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    res = subprocess.run(
        [
            "netsh",
            "advfirewall",
            "firewall",
            "add",
            "rule",
            f"name={rule_name}",
            "dir=in",
            "action=allow",
            "protocol=TCP",
            f"localport={port},8000",
            "remoteip=any",
            "edge=yes",
            "profile=any",
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    # Cho phép luôn thực thi python.exe hiện tại nhận kết nối xuyên NAT / khác dải mạng
    subprocess.run(
        ["netsh", "advfirewall", "firewall", "delete", "rule", f"name={py_rule_name}"],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    subprocess.run(
        [
            "netsh",
            "advfirewall",
            "firewall",
            "add",
            "rule",
            f"name={py_rule_name}",
            "dir=in",
            "action=allow",
            f"program={sys.executable}",
            "remoteip=any",
            "edge=yes",
            "profile=any",
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    return res.returncode == 0


def get_cached_network_and_firewall(port: int = DEFAULT_APP_PORT, ttl_sec: float = 60.0) -> Dict[str, object]:
    """
    Lấy thông tin danh sách Card mạng LAN & trạng thái Tường lửa qua bộ nhớ đệm 60 giây
    giúp endpoint `/api/status` phản hồi trong < 1ms mà không gọi lặp lại tiến trình hệ thống.
    """
    now = time.time()
    if (now - float(_NET_CACHE.get("ts", 0.0))) < ttl_sec and _NET_CACHE.get("interfaces"):
        return {
            "interfaces": _NET_CACHE["interfaces"],
            "firewall": _NET_CACHE["firewall"],
        }

    ifaces = get_network_interfaces_detail()
    fw = inspect_firewall_multisubnet(port)
    _NET_CACHE["ts"] = now
    _NET_CACHE["interfaces"] = ifaces
    _NET_CACHE["firewall"] = fw
    return {"interfaces": ifaces, "firewall": fw}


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


def configure_lan_cors(app) -> None:
    """
    Đăng ký CORS & Private Network Access (LNA/PNA) cho phép mọi thiết bị trong mạng LAN
    kết nối và đọc header thông số phân tích âm thanh `X-Audio-Analysis`.
    """
    from fastapi import Request
    from fastapi.middleware.cors import CORSMiddleware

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


if __name__ == "__main__":
    # Hỗ trợ gọi trực tiếp từ install.bat / start.bat: `python -m app.network <lenh>`
    action = sys.argv[1] if len(sys.argv) > 1 else ""
    if action == "install-pytorch":
        sys.exit(ensure_matching_pytorch_installed())
    elif action == "check-pytorch-mismatch":
        # Trả mã thoát 2 nếu cần tự động đồng bộ lại PyTorch CUDA cho khớp card GPU hiện tại
        sys.exit(2 if needs_pytorch_driver_repair() else 0)
    elif action == "lan-ip":
        ips = get_lan_ipv4_list()
        print(ips[0] if ips else "localhost")
    elif action == "check-dist-fresh":
        dist_index = os.path.join(FRONTEND_DIST_DIR, "index.html")
        src_dir = os.path.join(PROJECT_ROOT, "frontend", "src")
        if not os.path.isfile(dist_index):
            sys.exit(2)
        dist_mtime = os.path.getmtime(dist_index)
        for root_d, _, files in os.walk(src_dir):
            for fn in files:
                if os.path.getmtime(os.path.join(root_d, fn)) > dist_mtime + 0.5:
                    sys.exit(2)
        sys.exit(0)
    elif action == "ensure-firewall":
        port_arg = int(sys.argv[2]) if len(sys.argv) > 2 and sys.argv[2].isdigit() else DEFAULT_APP_PORT
        ok = ensure_multisubnet_firewall_rule(port_arg)
        fw_info = inspect_firewall_multisubnet(port_arg)
        if fw_info.get("multi_subnet"):
            print(f"[+] Tuong lua Da Dai Mang (Cong {port_arg}): Da mo cho moi lop mang (192.168.x.x, 10.x.x.x, VLAN, VPN)")
        else:
            print(f"[!] Luu y Tuong lua: {fw_info.get('detail')}")
        sys.exit(0 if ok else 0)
    elif action == "gpu-status":
        if torch is not None and torch.cuda.is_available():
            print(f"[+] Kich hoat tang toc GPU CUDA thanh cong: {torch.cuda.get_device_name(0)}")
        else:
            rec = recommend_pytorch_wheel()
            print(f"[i] Che do van hanh hien tai: CPU ({rec['summary']})")

