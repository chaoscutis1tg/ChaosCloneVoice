"""
================================================================================
MODULE: packager.py (Trình Biên Dịch & Mã Hóa Kín 100% Nhị Phân Vào 1 File .EXE Duy Nhất)
ĐÂY LÀ MODULE GÌ:
    Bảo vệ tuyệt đối tài sản trí tuệ & mã nguồn thương mại của Chủ sở hữu ChaoStudio:
    1. KHÔNG xuất bất kỳ thư mục `backend/`, `frontend/`, file `.py`, `.pyc`, `.js`, `.css`,
       `.html`, `.bat` hay `requirements.txt` nào ra gói giao cho khách hàng!
    2. Toàn bộ Bytecode đã tối ưu (`optimize=2`, xóa sạch comment/docstring, loại bỏ hoàn toàn
       module `packager`) cùng toàn bộ giao diện Web được nén `zlib` và MÃ HÓA 256-BIT
       (`SHA-256 CTR Keystream + HMAC-SHA256` với khóa ngẫu nhiên riêng mỗi lần xuất), sau đó
       NHÚNG THẲNG làm tài nguyên nhị phân bên trong file thực thi `.EXE`!
    3. Khi khách chạy `.EXE`, dữ liệu giải mã trực tiếp trên RAM và truyền qua đường ống ẩn
       (`Anonymous Stdin Pipe`) thẳng vào bộ nạp `In-Memory MetaPathFinder` trên RAM
       (`sys.dont_write_bytecode = True`) -> 0% mã nguồn hay `.pyc` chạm xuống ổ cứng máy khách!
    4. Tự động lưu riêng 2 bản thương mại vào thư mục `production/`:
       - `production/Ban_Ung_Dung_1_May/ChaoStudioApplication.zip` -> Chỉ chứa `ChaoStudio.exe`
       - `production/Ban_Web_Mang_LAN/ChaoStudioWebsite.zip`      -> Chỉ chứa `ChaoStudio_WebLAN.exe`
================================================================================
"""

import argparse
import base64
import hashlib
import hmac
import io
import json
import marshal
import os
import re
import struct
import subprocess
import sys
import tempfile
import threading
import time
import unicodedata
import wave
import zipfile
import zlib
from typing import Dict, List, Optional, Tuple

if __package__ in (None, ""):
    sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))
    from app.api_docs_generator import (
        API_INTEGRATION_MD_FILENAME,
        build_api_integration_markdown,
    )
    from app.config import (
        APP_BUILD_TAG,
        APP_ICON_FILE,
        BACKEND_DIR,
        BRAND_NAME,
        EXPORTS_DIR,
        FRONTEND_DIST_DIR,
        PRODUCTION_DESKTOP_DIR,
        PRODUCTION_WEB_LAN_DIR,
        PROJECT_ROOT,
        SAMPLES_DIR,
        VENDOR_CONTACT_FILE,
    )
    from app.text_processor import DEFAULT_PRONUNCIATION_ENTRIES
else:
    from .api_docs_generator import (
        API_INTEGRATION_MD_FILENAME,
        build_api_integration_markdown,
    )
    from .config import (
        APP_BUILD_TAG,
        APP_ICON_FILE,
        BACKEND_DIR,
        BRAND_NAME,
        EXPORTS_DIR,
        FRONTEND_DIST_DIR,
        PRODUCTION_DESKTOP_DIR,
        PRODUCTION_WEB_LAN_DIR,
        PROJECT_ROOT,
        SAMPLES_DIR,
        VENDOR_CONTACT_FILE,
    )
    from .text_processor import DEFAULT_PRONUNCIATION_ENTRIES


def _read_vendor_contact_safe() -> Dict[str, str]:
    default_vc = {
        "admin_name": "Admin ChaoStudio",
        "phone_zalo": "",
        "contact_link": "",
        "support_note": "Liên hệ Admin kèm Mã Thiết Bị bên trên để nhận hoặc gia hạn License Key mới.",
    }
    if os.path.isfile(VENDOR_CONTACT_FILE):
        try:
            with open(VENDOR_CONTACT_FILE, "r", encoding="utf-8") as f:
                raw = json.load(f)
            if isinstance(raw, dict):
                return {
                    "admin_name": str(raw.get("admin_name") or default_vc["admin_name"]).strip()[:80],
                    "phone_zalo": str(raw.get("phone_zalo") or "").strip()[:80],
                    "contact_link": str(raw.get("contact_link") or "").strip()[:160],
                    "support_note": str(raw.get("support_note") or default_vc["support_note"]).strip()[:240],
                }
        except Exception:
            pass
    return default_vc

CSC_COMPILER_PATH = r"C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"

CUSTOMER_README_DESKTOP = """# ChaoStudio — Bản Ứng Dụng Cá Nhân (Sử Dụng Trên 1 Máy Tính)

Cảm ơn bạn đã sử dụng **ChaoStudio** — ứng dụng nhân bản giọng nói Tiếng Việt, dựng hội thoại đa nhân vật và đồng bộ phụ đề `.SRT` hoạt động độc lập, bảo mật 100% trên máy tính của bạn.

---

## Hướng Dẫn Sử Dụng (Chỉ Cần Bấm `ChaoStudio.exe`)

1. Giải nén thư mục **ChaoStudio** ra ổ cứng máy tính (ví dụ: `D:\\ChaoStudio`).
2. Nhấp đúp trực tiếp vào **`ChaoStudio.exe`**:
   - **Lần mở đầu tiên (chỉ 1 lần duy nhất)**: Ứng dụng tự động hiển thị giao diện cài đặt môi trường & tối ưu phần cứng, tự tạo biểu tượng **ChaoStudio** trên Màn hình chính (Desktop) rồi mở thẳng vào ứng dụng.
   - **Từ lần mở thứ 2 trở đi**: Nhấp đúp biểu tượng **ChaoStudio** là mở thẳng Phòng Thu ngay lập tức.
3. **Kích hoạt hoặc Gia hạn Bản quyền**:
   - Bấm **Sao chép Mã máy** (`CS-XXXX-XXXX-XXXX`) gửi cho Admin theo thông tin liên hệ trên màn hình để nhận **License Key Bản Ứng Dụng (`CHAO1-APP...`)**.
   - Dán License Key, tích xác nhận cam kết pháp lý và bấm **Kích Hoạt** để sử dụng.
   - *Lưu ý*: Đây là **Bản Ứng Dụng Cá Nhân (Chỉ 1 Máy)**; khi hết hạn gói cũ, toàn bộ Kho Giọng & dữ liệu trong thư mục `samples/` vẫn giữ nguyên 100%, chỉ cần dán Key mới từ Admin là dùng tiếp ngay.
"""

CUSTOMER_README_WEB_LAN = """# ChaoStudio — Bản Web Phòng Thu & Cổng Tích Hợp Bot API (Mạng LAN Đa Máy)

Cảm ơn bạn đã sử dụng **ChaoStudio (Bản Web Mạng LAN)** — hệ thống phòng thu nhân bản giọng nói Tiếng Việt, dựng hội thoại đa nhân vật, đồng bộ phụ đề `.SRT` và **cổng tích hợp Bot / Tự động hóa REST API (`/api/v1`)** cho phép **nhiều máy tính, điện thoại và hệ thống Bot tự động trong cùng mạng nội bộ (LAN / Wi-Fi)** truy cập sử dụng chung.

---

## Hướng Dẫn Cài Đặt & Khởi Chạy Máy Chủ (`ChaoStudio_WebLAN.exe`)

1. Giải nén thư mục **ChaoStudio** ra ổ cứng của máy chủ phòng thu (ví dụ: `D:\\ChaoStudio_LAN`). Bên trong gồm:
   - **`ChaoStudio_WebLAN.exe`**: Tệp thực thi máy chủ Web & Bot API độc lập.
   - **`API_INTEGRATION.md`**: Tài liệu hướng dẫn chi tiết gọi REST API (`/api/v1/*`) cho Bot Telegram, Discord, AI Agent, n8n, Make, Python, Node.js (tự động được cập nhật mới mỗi khi bấm Update phiên bản).
   - **`README.md`**: Hướng dẫn cài đặt và vận hành nhanh.
2. Nhấp đúp vào **`ChaoStudio_WebLAN.exe`**:
   - **Lần mở đầu tiên (chỉ 1 lần duy nhất)**: Ứng dụng tự động hiển thị tiến trình cài đặt môi trường & tối ưu phần cứng `0% -> 100%`, tự tạo biểu tượng **ChaoStudio Web LAN** trên Màn hình chính (Desktop), sau đó bật **Bảng Điều Khiển Máy Chủ Web Mạng LAN & Bot API** (cổng cố định `5173`) và mở trình duyệt tại `http://localhost:5173`.
   - Bấm nút **Mở Firewall LAN** trên cửa sổ máy chủ để mở cổng `5173` cho các máy khác & Bot trong mạng nội bộ kết nối vào.
   - Có thể bấm **Ẩn xuống Khay Tray** để máy chủ chạy gọn dưới góc phải màn hình và tích **Tự chạy ngầm cùng Windows (Server Bot 24/7)** nếu muốn máy chủ luôn sẵn sàng cho Bot gọi tự động.
3. **Kích hoạt Bản quyền, Chia sẻ LAN & Tích hợp Bot API**:
   - Sao chép **Mã Thiết Bị** (`CS-XXXX-XXXX-XXXX`) gửi cho Admin để nhận **License Key Bản Web Mạng LAN** (`CHAO1-WEB...`), dán kích hoạt và xác nhận Điều khoản trên trình duyệt máy chủ.
   - Gửi đường dẫn mạng LAN (ví dụ `http://192.168.1.x:5173`) cho các máy khác mở trên trình duyệt, hoặc xem ngay tệp **`API_INTEGRATION.md`** (hoặc mục **Cài đặt hệ thống -> Cổng Tích Hợp Bot & REST API**) để tích hợp Bot tự động không cần mã API Key!
"""

# Trình nạp chạy 100% trên RAM (In-Memory Loader) truyền qua đường ống ẩn vào Python (-B: tắt ghi __pycache__)
IN_MEMORY_PYTHON_BOOTSTRAP = r"""
import base64
import importlib.abc
import importlib.machinery
import json
import marshal
import os
import sys
import zlib

sys.dont_write_bytecode = True

_raw_compressed = sys.stdin.buffer.read()
_vault = json.loads(zlib.decompress(_raw_compressed).decode("utf-8"))

_MODULES = {}
for _mname, _minfo in _vault["modules"].items():
    _MODULES[_mname] = {
        "is_pkg": bool(_minfo["is_pkg"]),
        "code": base64.b64decode(_minfo["code"]),
    }

_ASSETS = {k: base64.b64decode(v) for k, v in _vault["assets"].items()}
sys._chaos_mem_assets = _ASSETS
sys._chaos_locked_edition = str(_vault.get("edition", "desktop"))
sys._chaos_build_meta = _vault.get("build_meta") or {}


class _ChaosMemLoader(importlib.abc.Loader):
    def create_module(self, spec):
        return None

    def exec_module(self, module):
        entry = _MODULES[module.__name__]
        if entry["is_pkg"]:
            module.__path__ = []
            module.__package__ = module.__name__
        else:
            module.__package__ = module.__name__.rpartition(".")[0]
        code_obj = marshal.loads(entry["code"])
        exec(code_obj, module.__dict__)


_LOADER = _ChaosMemLoader()


class _ChaosMemFinder(importlib.abc.MetaPathFinder):
    def find_spec(self, fullname, path=None, target=None):
        entry = _MODULES.get(fullname)
        if entry is None:
            return None
        return importlib.machinery.ModuleSpec(
            fullname,
            _LOADER,
            origin=f"<chaostudio:{fullname}>",
            is_package=entry["is_pkg"],
        )


sys.meta_path.insert(0, _ChaosMemFinder())

_port = int(os.environ.get("CHAOS_PORT", "5173"))
_role = os.environ.get("CHAOS_PROCESS_ROLE", "").strip().lower()
_app_root = os.path.abspath(os.environ.get("CHAOS_APP_ROOT") or os.getcwd())
_samples_dir = os.path.join(_app_root, "samples")
_logs_dir = os.path.join(_samples_dir, ".logs")
os.makedirs(_logs_dir, exist_ok=True)

# Tắt hoàn toàn thanh tiến trình Console (tqdm) và chuyển hướng stdout/stderr an toàn vào file log:
# Ngăn chặn tuyệt đối lỗi treo ống dẫn 4KB (Pipe Deadlock) hoặc lỗi [Errno 22] Invalid argument
# khi tiến trình Python chạy ẩn dưới ứng dụng Windows GUI (.EXE không có cửa sổ CMD).
os.environ["TQDM_DISABLE"] = "1"
os.environ["HF_HUB_DISABLE_PROGRESS_BARS"] = "1"
try:
    _rt_log_name = "runtime_ui.log" if _role == "desktop_ui" else "runtime_server.log"
    _rt_stream = open(os.path.join(_logs_dir, _rt_log_name), "a", encoding="utf-8", errors="replace", buffering=1)
    sys.stdout = _rt_stream
    sys.stderr = _rt_stream
except OSError:
    _devnull = open(os.devnull, "w", encoding="utf-8", errors="replace")
    sys.stdout = _devnull
    sys.stderr = _devnull

# Lưu toàn bộ danh mục giọng mẫu mã hóa trên RAM (chỉ giải nén ra đĩa đúng giọng được License Key cấp phép)
_defaults = _vault.get("defaults") or {}
sys._chaos_voice_catalog = {
    "catalog_profiles": _vault.get("catalog_profiles") or (_defaults.get("demo_profiles") or {}),
    "default_profiles": _defaults.get("demo_profiles") or {},
    "bundled_wavs": _vault.get("bundled_wavs") or {},
}

# Khởi tạo dữ liệu cơ bản trong samples/ (bảo toàn tuyệt đối 100% mọi giọng riêng của khách hàng trên máy)
if _role != "desktop_ui":
    os.makedirs(_samples_dir, exist_ok=True)
    _dict_file = os.path.join(_samples_dir, "pronunciation_dict.json")
    if not os.path.isfile(_dict_file) and _defaults.get("pronunciation_dict"):
        try:
            with open(_dict_file, "w", encoding="utf-8") as _f:
                json.dump(_defaults["pronunciation_dict"], _f, ensure_ascii=False, indent=2)
        except OSError:
            pass

    _vc_file = os.path.join(_samples_dir, "vendor_contact.json")
    if _defaults.get("vendor_contact"):
        try:
            with open(_vc_file, "w", encoding="utf-8") as _f:
                json.dump(_defaults["vendor_contact"], _f, ensure_ascii=False, indent=2)
        except OSError:
            pass

    if sys._chaos_locked_edition == "web_lan" and _defaults.get("api_integration_md"):
        _api_md_file = os.path.join(_app_root, "API_INTEGRATION.md")
        try:
            with open(_api_md_file, "w", encoding="utf-8") as _f:
                _f.write(str(_defaults["api_integration_md"]))
        except OSError:
            pass

if sys._chaos_locked_edition == "desktop":
    from app.desktop_app import launch_desktop_ui_window, run_desktop_backend_server
    if _role == "desktop_ui":
        launch_desktop_ui_window(port=_port)
    else:
        run_desktop_backend_server(port=_port)
else:
    import uvicorn
    from app.main import app as _fastapi_app
    uvicorn.run(
        _fastapi_app,
        host="0.0.0.0",
        port=_port,
        proxy_headers=True,
        forwarded_allow_ips="*",
        timeout_keep_alive=65,
        access_log=False,
        log_level="warning",
    )
"""


def _xor_sha256_ctr_stream(data: bytes, key32: bytes, nonce16: bytes) -> bytes:
    """Mã hóa / giải mã dòng 256-bit bằng `SHA-256(key || nonce || counter_u32_le)`."""
    out = bytearray(len(data))
    total = len(data)
    offset = 0
    counter = 0
    while offset < total:
        ks = hashlib.sha256(key32 + nonce16 + struct.pack("<I", counter)).digest()
        chunk_len = min(32, total - offset)
        for i in range(chunk_len):
            out[offset + i] = data[offset + i] ^ ks[i]
        offset += chunk_len
        counter += 1
    return bytes(out)


def _build_compact_demo_wav(src_wav_path: str) -> Tuple[bytes, bool]:
    """
    Chuẩn hóa & cắt gọn file giọng mẫu đóng gói kèm bộ cài về đoạn tham chiếu tối ưu (~9.5 giây, 24kHz PCM_16):
    - Trả về `(wav_bytes, was_cropped)` để nếu file mẫu dài (> 15.0s) bị rút gọn cửa sổ vàng,
      bộ đóng gói tự động gỡ transcript cũ của file dài giúp máy khách nhận diện khớp 1:1 đoạn đã cắt.
    - Nén gọn các file mẫu thô dung lượng lớn (VD: 28 MB -> ~360 KB) và lưu cache đĩa theo mtime/size
      để nhúng toàn bộ danh mục giọng mã hóa 256-bit vào `.EXE` chỉ trong dưới 1 giây.
    """
    cache_file = ""
    meta_file = ""
    try:
        st = os.stat(src_wav_path)
        cache_dir = os.path.join(EXPORTS_DIR, ".compact_wav_cache")
        os.makedirs(cache_dir, exist_ok=True)
        cache_key = hashlib.sha256(
            f"v5_pure45hz:{os.path.basename(src_wav_path)}:{st.st_size}:{st.st_mtime_ns}".encode("utf-8")
        ).hexdigest()[:24]
        cache_file = os.path.join(cache_dir, f"{cache_key}.wav")
        meta_file = os.path.join(cache_dir, f"{cache_key}.cropped")
        if os.path.isfile(cache_file) and os.path.getsize(cache_file) > 256:
            with open(cache_file, "rb") as cf:
                return cf.read(), os.path.isfile(meta_file)
    except Exception:
        cache_file = ""
        meta_file = ""

    try:
        import soundfile as _sf

        if __package__ in (None, ""):
            from app.audio_dsp import clean_and_trim_reference, load_mono_waveform
            from app.config import DEFAULT_SAMPLE_RATE, REF_MAX_DURATION_SEC
        else:
            from .audio_dsp import clean_and_trim_reference, load_mono_waveform
            from .config import DEFAULT_SAMPLE_RATE, REF_MAX_DURATION_SEC

        mono = load_mono_waveform(src_wav_path, target_sr=DEFAULT_SAMPLE_RATE, max_duration_sec=75.0)
        # Nếu file mẫu đã chuẩn hóa gọn (<= 15.0s), giữ nguyên vẹn 100% để khớp từng mili-giây với lời mẫu gốc
        was_cropped = False
        if 0 < len(mono) <= int(15.0 * DEFAULT_SAMPLE_RATE):
            trimmed = mono
        else:
            was_cropped = True
            trimmed = clean_and_trim_reference(
                mono, sr=DEFAULT_SAMPLE_RATE, apply_denoise=True, max_dur=REF_MAX_DURATION_SEC
            )
        buf = io.BytesIO()
        _sf.write(buf, trimmed, DEFAULT_SAMPLE_RATE, format="WAV", subtype="PCM_16")
        data = buf.getvalue()
        if len(data) > 256:
            if cache_file:
                try:
                    with open(cache_file, "wb") as wf_c:
                        wf_c.write(data)
                    if was_cropped and meta_file:
                        with open(meta_file, "wb") as mf:
                            mf.write(b"1")
                    elif meta_file and os.path.isfile(meta_file):
                        os.remove(meta_file)
                except OSError:
                    pass
            return data, was_cropped
    except Exception:
        pass

    try:
        if os.path.getsize(src_wav_path) <= 1_500_000:
            with open(src_wav_path, "rb") as rf:
                return rf.read(), False
        with wave.open(src_wav_path, "rb") as wf:
            params = wf.getparams()
            limit_frames = int(max(1, params.framerate) * 10)
            was_cropped_fb = params.nframes > limit_frames
            max_frames = min(params.nframes, limit_frames)
            frames = wf.readframes(max_frames)
        out_buf = io.BytesIO()
        with wave.open(out_buf, "wb") as out_wf:
            out_wf.setnchannels(params.nchannels)
            out_wf.setsampwidth(params.sampwidth)
            out_wf.setframerate(params.framerate)
            out_wf.writeframes(frames)
        return out_buf.getvalue(), was_cropped_fb
    except Exception:
        with open(src_wav_path, "rb") as rf:
            return rf.read(), False


def _build_compact_demo_wav_bytes(src_wav_path: str) -> bytes:
    """Wrapper tương thích ngược trả về bytes WAV đã nén gọn."""
    data, _ = _build_compact_demo_wav(src_wav_path)
    return data


def _build_encrypted_core_pak(
    mode_clean: str,
    demo_profiles_out: Dict[str, Dict],
    bundled_wavs_bytes: Optional[Dict[str, bytes]] = None,
    catalog_profiles_out: Optional[Dict[str, Dict]] = None,
    build_version: str = "",
    build_source: str = "local",
) -> Tuple[bytes, bytes, bytes]:
    """
    Biên dịch toàn bộ Backend (`app/*.py`, loại bỏ `packager.py`) + Giao diện (`frontend/dist`)
    thành gói nhị phân nén & mã hóa 256-bit `CSPK` kèm khóa ngẫu nhiên riêng mỗi lần đóng gói.
    Trả về `(pak_bytes, key_masked_bytes, mask_bytes)`.
    """
    backend_app_dir = os.path.join(BACKEND_DIR, "app")
    is_desktop_pkg = mode_clean == "desktop"

    modules_payload: Dict[str, Dict] = {}
    for fn in sorted(os.listdir(backend_app_dir)):
        if not fn.endswith(".py") or fn in ("packager.py", "seller_crm.py"):
            continue
        if not is_desktop_pkg and fn == "desktop_app.py":
            continue
        stem = fn[:-3]
        is_pkg = stem == "__init__"
        mod_name = "app" if is_pkg else f"app.{stem}"
        src_path = os.path.join(backend_app_dir, fn)
        with open(src_path, "r", encoding="utf-8") as f:
            src_code = f.read()
        code_obj = compile(src_code, filename=f"<chaostudio:{mod_name}>", mode="exec", optimize=2)
        modules_payload[mod_name] = {
            "is_pkg": is_pkg,
            "code": base64.b64encode(marshal.dumps(code_obj)).decode("ascii"),
        }

    assets_payload: Dict[str, str] = {}
    for walk_root, _, files in os.walk(FRONTEND_DIST_DIR):
        for fn in files:
            full_p = os.path.join(walk_root, fn)
            rel_p = os.path.relpath(full_p, FRONTEND_DIST_DIR).replace("\\", "/")
            with open(full_p, "rb") as f:
                assets_payload[rel_p] = base64.b64encode(f.read()).decode("ascii")

    bundled_wavs_b64: Dict[str, str] = {}
    for wfn, wbytes in (bundled_wavs_bytes or {}).items():
        if wfn and wbytes:
            bundled_wavs_b64[os.path.basename(wfn)] = base64.b64encode(wbytes).decode("ascii")

    vault_obj = {
        "edition": mode_clean,
        "build_meta": {
            "build_version": (build_version or APP_BUILD_TAG).strip(),
            "build_source": (build_source or "local").strip(),
            "built_at_ts": int(time.time()),
        },
        "modules": modules_payload,
        "assets": assets_payload,
        "bundled_wavs": bundled_wavs_b64,
        "catalog_profiles": catalog_profiles_out if catalog_profiles_out is not None else demo_profiles_out,
        "defaults": {
            "demo_profiles": demo_profiles_out,
            "pronunciation_dict": {"entries": DEFAULT_PRONUNCIATION_ENTRIES},
            "vendor_contact": _read_vendor_contact_safe(),
            "api_integration_md": (
                build_api_integration_markdown(version_tag=(build_version or APP_BUILD_TAG).strip())
                if mode_clean == "web_lan"
                else ""
            ),
        },
    }
    raw_json = json.dumps(vault_obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    compressed = zlib.compress(raw_json, level=9)

    key32 = os.urandom(32)
    mask32 = os.urandom(32)
    key_masked = bytes(a ^ b for a, b in zip(key32, mask32))
    nonce16 = os.urandom(16)

    ciphertext = _xor_sha256_ctr_stream(compressed, key32, nonce16)
    mac32 = hmac.new(key32, nonce16 + ciphertext, hashlib.sha256).digest()
    pak_bytes = b"CSPK" + nonce16 + mac32 + ciphertext
    return pak_bytes, key_masked, mask32


def _generate_standalone_csharp_source(
    mode_clean: str,
    key_masked: bytes,
    mask32: bytes,
    bootstrap_b64: str,
) -> str:
    """Sinh mã C# biên dịch ra file `.EXE` độc lập nhúng kín toàn bộ `core.pak` + Giao diện cài đặt."""
    is_desktop = "true" if mode_clean == "desktop" else "false"
    km_csv = ", ".join(f"0x{b:02X}" for b in key_masked)
    mk_csv = ", ".join(f"0x{b:02X}" for b in mask32)
    prod_title = (
        "ChaoStudio Desktop Edition (Single PC)"
        if mode_clean == "desktop"
        else "ChaoStudio Web LAN Server Edition"
    )
    mutex_name = (
        "Local\\\\ChaoStudioStandaloneDesktopMutex"
        if mode_clean == "desktop"
        else "Local\\\\ChaoStudioStandaloneWebLanMutex"
    )

    return rf"""
using Microsoft.Win32;
using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("ChaoStudio")]
[assembly: AssemblyDescription("ChaoStudio - Phong Thu & San Xuat Giong Thoai AI")]
[assembly: AssemblyCompany("ChaoStudio Commercial")]
[assembly: AssemblyProduct("{prod_title}")]
[assembly: AssemblyCopyright("Copyright (c) 2026 ChaoStudio")]
[assembly: AssemblyVersion("3.0.0.0")]
[assembly: AssemblyFileVersion("3.0.0.0")]

namespace ChaoStudioStandalone
{{
    internal static class NativeWin32
    {{
        [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
        public static extern int SetCurrentProcessExplicitAppUserModelID(string AppID);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        public static extern IntPtr FindWindow(string lpClassName, string lpWindowName);

        [DllImport("user32.dll")]
        public static extern bool SetForegroundWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

        [DllImport("dwmapi.dll")]
        public static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
        public static extern IntPtr CreateJobObject(IntPtr lpJobAttributes, string lpName);

        [DllImport("kernel32.dll")]
        public static extern bool SetInformationJobObject(IntPtr hJob, int infoType, IntPtr lpJobObjectInfo, uint cbJobObjectInfoLength);

        [DllImport("kernel32.dll")]
        public static extern bool AssignProcessToJobObject(IntPtr hJob, IntPtr hProcess);

        [DllImport("kernel32.dll")]
        public static extern bool CloseHandle(IntPtr hObject);

        [StructLayout(LayoutKind.Sequential)]
        private struct JOBOBJECT_BASIC_LIMIT_INFORMATION
        {{
            public long PerProcessUserTimeLimit;
            public long PerJobUserTimeLimit;
            public uint LimitFlags;
            public UIntPtr MinimumWorkingSetSize;
            public UIntPtr MaximumWorkingSetSize;
            public uint ActiveProcessLimit;
            public UIntPtr Affinity;
            public uint PriorityClass;
            public uint SchedulingClass;
        }}

        [StructLayout(LayoutKind.Sequential)]
        private struct IO_COUNTERS
        {{
            public ulong ReadOperationCount;
            public ulong WriteOperationCount;
            public ulong OtherOperationCount;
            public ulong ReadTransferCount;
            public ulong WriteTransferCount;
            public ulong OtherTransferCount;
        }}

        [StructLayout(LayoutKind.Sequential)]
        private struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION
        {{
            public JOBOBJECT_BASIC_LIMIT_INFORMATION BasicLimitInformation;
            public IO_COUNTERS IoInfo;
            public UIntPtr ProcessMemoryLimit;
            public UIntPtr JobMemoryLimit;
            public UIntPtr PeakProcessMemoryUsed;
            public UIntPtr PeakJobMemoryUsed;
        }}

        public static IntPtr CreateKillOnCloseJob()
        {{
            try
            {{
                IntPtr hJob = CreateJobObject(IntPtr.Zero, null);
                if (hJob == IntPtr.Zero) return IntPtr.Zero;
                JOBOBJECT_EXTENDED_LIMIT_INFORMATION info = new JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
                // 0x2000 = KILL_ON_JOB_CLOSE (dọn sạch tiến trình con khi bấm [X])
                // 0x0800 = BREAKAWAY_OK (cho phép riêng tiến trình Auto-Updater tách độc lập khi nâng cấp 1 chạm)
                info.BasicLimitInformation.LimitFlags = 0x2000 | 0x0800;
                int len = Marshal.SizeOf(typeof(JOBOBJECT_EXTENDED_LIMIT_INFORMATION));
                IntPtr ptr = Marshal.AllocHGlobal(len);
                try
                {{
                    Marshal.StructureToPtr(info, ptr, false);
                    SetInformationJobObject(hJob, 9, ptr, (uint)len);
                }}
                finally {{ Marshal.FreeHGlobal(ptr); }}
                return hJob;
            }}
            catch {{ return IntPtr.Zero; }}
        }}

        public static void ApplyDarkTitleBar(IntPtr hwnd)
        {{
            if (hwnd == IntPtr.Zero) return;
            try
            {{
                int dark = 1;
                DwmSetWindowAttribute(hwnd, 20, ref dark, sizeof(int));
                DwmSetWindowAttribute(hwnd, 19, ref dark, sizeof(int));
            }}
            catch {{ }}
        }}
    }}

    internal static class VaultCrypto
    {{
        private static readonly byte[] _KM = new byte[] {{ {km_csv} }};
        private static readonly byte[] _MK = new byte[] {{ {mk_csv} }};
        public const string BOOT_B64 = "{bootstrap_b64}";

        public static byte[] DecryptEmbeddedCorePak()
        {{
            Assembly asm = Assembly.GetExecutingAssembly();
            byte[] pak;
            using (Stream s = asm.GetManifestResourceStream("ChaoStudio.CorePak"))
            {{
                if (s == null) throw new InvalidOperationException("Khong tim thay goi loi ung dung.");
                pak = new byte[s.Length];
                int read = 0;
                while (read < pak.Length)
                {{
                    int r = s.Read(pak, read, pak.Length - read);
                    if (r <= 0) break;
                    read += r;
                }}
            }}

            if (pak.Length < 52 || pak[0] != (byte)'C' || pak[1] != (byte)'S' || pak[2] != (byte)'P' || pak[3] != (byte)'K')
                throw new InvalidOperationException("Goi du lieu ung dung khong hop le.");

            byte[] key = new byte[32];
            for (int i = 0; i < 32; i++) key[i] = (byte)(_KM[i] ^ _MK[i]);

            byte[] nonce = new byte[16];
            Buffer.BlockCopy(pak, 4, nonce, 0, 16);
            byte[] expectedMac = new byte[32];
            Buffer.BlockCopy(pak, 20, expectedMac, 0, 32);
            int ctLen = pak.Length - 52;
            byte[] ct = new byte[ctLen];
            Buffer.BlockCopy(pak, 52, ct, 0, ctLen);

            byte[] macInput = new byte[16 + ctLen];
            Buffer.BlockCopy(nonce, 0, macInput, 0, 16);
            Buffer.BlockCopy(ct, 0, macInput, 16, ctLen);
            using (HMACSHA256 h = new HMACSHA256(key))
            {{
                byte[] actualMac = h.ComputeHash(macInput);
                int diff = 0;
                for (int i = 0; i < 32; i++) diff |= (actualMac[i] ^ expectedMac[i]);
                if (diff != 0) throw new InvalidOperationException("Xac thuc chu ky toan ven ung dung that bai.");
            }}

            byte[] pt = new byte[ctLen];
            using (SHA256 sha = SHA256.Create())
            {{
                byte[] blockIn = new byte[52];
                Buffer.BlockCopy(key, 0, blockIn, 0, 32);
                Buffer.BlockCopy(nonce, 0, blockIn, 32, 16);
                int offset = 0;
                uint counter = 0;
                while (offset < ctLen)
                {{
                    byte[] cBytes = BitConverter.GetBytes(counter);
                    Buffer.BlockCopy(cBytes, 0, blockIn, 48, 4);
                    byte[] ks = sha.ComputeHash(blockIn);
                    int chunk = Math.Min(32, ctLen - offset);
                    for (int i = 0; i < chunk; i++)
                        pt[offset + i] = (byte)(ct[offset + i] ^ ks[i]);
                    offset += chunk;
                    counter++;
                }}
            }}
            Array.Clear(key, 0, key.Length);
            return pt;
        }}

        public static Bitmap LoadEmbeddedLogoPng()
        {{
            try
            {{
                using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("ChaoStudio.LogoPng"))
                {{
                    if (s != null) return new Bitmap(Image.FromStream(s));
                }}
            }}
            catch {{ }}
            return null;
        }}

        public static string EnsureRuntimeIconExtracted(string runtimeDir)
        {{
            try
            {{
                Directory.CreateDirectory(runtimeDir);
                string icoOut = Path.Combine(runtimeDir, "chaostudio.ico");
                using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("ChaoStudio.AppIco"))
                {{
                    if (s != null)
                    {{
                        using (FileStream fs = new FileStream(icoOut, FileMode.Create, FileAccess.Write))
                        {{
                            s.CopyTo(fs);
                        }}
                        return icoOut;
                    }}
                }}
            }}
            catch {{ }}
            return Application.ExecutablePath;
        }}
    }}

    internal sealed class OceanProgressBar : Control
    {{
        private int _value = 0;
        private float _shimmerPos = -0.35f;

        public int Value
        {{
            get {{ return _value; }}
            set
            {{
                int clamped = Math.Max(0, Math.Min(100, value));
                if (_value != clamped) {{ _value = clamped; Invalidate(); }}
            }}
        }}

        public OceanProgressBar()
        {{
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            Height = 12;
        }}

        public void AdvanceShimmer()
        {{
            _shimmerPos += 0.045f;
            if (_shimmerPos > 1.35f) _shimmerPos = -0.35f;
            Invalidate();
        }}

        protected override void OnPaint(PaintEventArgs e)
        {{
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            Rectangle rect = new Rectangle(0, 0, Width - 1, Height - 1);
            if (rect.Width <= 2 || rect.Height <= 2) return;

            using (GraphicsPath trackPath = BuildRoundRect(rect, Height / 2))
            using (SolidBrush trackBrush = new SolidBrush(Color.FromArgb(235, 246, 251)))
            using (Pen trackBorder = new Pen(Color.FromArgb(184, 205, 224), 1f))
            {{
                g.FillPath(trackBrush, trackPath);
                int fillW = (int)Math.Round((Width - 2) * (_value / 100.0));
                if (fillW > 4)
                {{
                    Rectangle fillRect = new Rectangle(1, 1, Math.Max(6, fillW), Height - 2);
                    using (GraphicsPath fillPath = BuildRoundRect(fillRect, (Height - 2) / 2))
                    using (LinearGradientBrush grad = new LinearGradientBrush(
                        new Rectangle(0, 0, Math.Max(20, Width), Height),
                        Color.FromArgb(74, 154, 194),
                        Color.FromArgb(142, 202, 230),
                        LinearGradientMode.Horizontal))
                    {{
                        ColorBlend cb = new ColorBlend();
                        cb.Colors = new Color[] {{ Color.FromArgb(74, 154, 194), Color.FromArgb(107, 184, 220), Color.FromArgb(142, 202, 230) }};
                        cb.Positions = new float[] {{ 0f, 0.55f, 1f }};
                        grad.InterpolationColors = cb;
                        g.FillPath(grad, fillPath);

                        if (_value > 0 && _value < 100)
                        {{
                            int sw = Math.Max(32, fillRect.Width / 3);
                            int sx = (int)(_shimmerPos * fillRect.Width);
                            Rectangle sRect = new Rectangle(sx, 0, sw, Height);
                            Region oldClip = g.Clip;
                            g.SetClip(fillPath);
                            using (LinearGradientBrush sBrush = new LinearGradientBrush(
                                sRect,
                                Color.FromArgb(0, 255, 255, 255),
                                Color.FromArgb(0, 255, 255, 255),
                                LinearGradientMode.Horizontal))
                            {{
                                ColorBlend scb = new ColorBlend();
                                scb.Colors = new Color[] {{ Color.FromArgb(0, 255, 255, 255), Color.FromArgb(85, 255, 255, 255), Color.FromArgb(0, 255, 255, 255) }};
                                scb.Positions = new float[] {{ 0f, 0.5f, 1f }};
                                sBrush.InterpolationColors = scb;
                                g.FillRectangle(sBrush, sRect);
                            }}
                            g.Clip = oldClip;
                        }}
                    }}
                }}
                g.DrawPath(trackBorder, trackPath);
            }}
        }}

        private static GraphicsPath BuildRoundRect(Rectangle r, int radius)
        {{
            GraphicsPath gp = new GraphicsPath();
            int d = Math.Max(2, Math.Min(Math.Min(r.Width, r.Height), radius * 2));
            gp.AddArc(r.X, r.Y, d, d, 180, 90);
            gp.AddArc(r.Right - d, r.Y, d, d, 270, 90);
            gp.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
            gp.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
            gp.CloseFigure();
            return gp;
        }}
    }}

    internal sealed class FirstTimeSetupForm : Form
    {{
        private readonly string _runtimeDir;
        private readonly string _icoPath;
        private readonly bool _isDesktopEdition;
        private readonly bool _previewOnly;
        private readonly Label _lblStatus;
        private readonly Label _lblPercent;
        private readonly OceanProgressBar _progressBar;
        private readonly Button _btnRetry;
        private readonly System.Windows.Forms.Timer _animTimer;
        private volatile bool _isInstalling = false;
        private volatile bool _installSucceeded = false;
        private volatile int _floorPct = 0;
        private volatile int _ceilPct = 4;
        private int _displayPct = 0;
        private int _creepTicks = 0;

        public FirstTimeSetupForm(string runtimeDir, string icoPath, bool isDesktopEdition, bool previewOnly = false)
        {{
            _runtimeDir = runtimeDir;
            _icoPath = icoPath;
            _isDesktopEdition = isDesktopEdition;
            _previewOnly = previewOnly;

            Text = "ChaoStudio";
            StartPosition = FormStartPosition.CenterScreen;
            FormBorderStyle = FormBorderStyle.FixedSingle;
            MaximizeBox = false;
            BackColor = Color.FromArgb(247, 248, 250);
            ForeColor = Color.FromArgb(43, 58, 85);
            Font = new Font("Segoe UI", 9.5f);
            ClientSize = new Size(444, 150);

            try
            {{
                if (File.Exists(_icoPath)) Icon = new Icon(_icoPath, new Size(48, 48));
                else Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            }}
            catch {{ }}

            Panel card = new Panel();
            card.Location = new Point(18, 18);
            card.Size = new Size(408, 114);
            card.BackColor = Color.FromArgb(250, 249, 245);
            card.Paint += (s, e) =>
            {{
                using (Pen bp = new Pen(Color.FromArgb(220, 230, 238), 1f))
                    e.Graphics.DrawRectangle(bp, 0, 0, card.Width - 1, card.Height - 1);
                using (LinearGradientBrush ta = new LinearGradientBrush(new Rectangle(0, 0, card.Width, 3), Color.FromArgb(107, 184, 220), Color.FromArgb(168, 230, 207), LinearGradientMode.Horizontal))
                    e.Graphics.FillRectangle(ta, 0, 0, card.Width, 3);
            }};
            Controls.Add(card);

            PictureBox pic = new PictureBox();
            pic.Location = new Point(20, 20);
            pic.Size = new Size(38, 38);
            pic.SizeMode = PictureBoxSizeMode.Zoom;
            pic.Image = VaultCrypto.LoadEmbeddedLogoPng();
            card.Controls.Add(pic);

            _lblStatus = new Label();
            _lblStatus.UseMnemonic = false;
            _lblStatus.Location = new Point(66, 27);
            _lblStatus.Size = new Size(242, 26);
            _lblStatus.Font = new Font("Segoe UI", 11.2f, FontStyle.Bold);
            _lblStatus.ForeColor = Color.FromArgb(43, 58, 85);
            _lblStatus.Text = "\u0110ang c\u00e0i \u0111\u1eb7t...";
            card.Controls.Add(_lblStatus);

            _lblPercent = new Label();
            _lblPercent.Location = new Point(312, 27);
            _lblPercent.Size = new Size(76, 26);
            _lblPercent.TextAlign = ContentAlignment.MiddleRight;
            _lblPercent.Font = new Font("Consolas", 12.0f, FontStyle.Bold);
            _lblPercent.ForeColor = Color.FromArgb(31, 98, 138);
            _lblPercent.Text = "0%";
            card.Controls.Add(_lblPercent);

            _progressBar = new OceanProgressBar();
            _progressBar.Location = new Point(20, 76);
            _progressBar.Size = new Size(368, 13);
            card.Controls.Add(_progressBar);

            _btnRetry = new Button();
            _btnRetry.Location = new Point(296, 24);
            _btnRetry.Size = new Size(92, 30);
            _btnRetry.FlatStyle = FlatStyle.Flat;
            _btnRetry.BackColor = Color.FromArgb(85, 165, 206);
            _btnRetry.ForeColor = Color.FromArgb(250, 249, 245);
            _btnRetry.FlatAppearance.BorderColor = Color.FromArgb(107, 184, 220);
            _btnRetry.Font = new Font("Segoe UI", 8.8f, FontStyle.Bold);
            _btnRetry.Text = "Th\u1eed l\u1ea1i";
            _btnRetry.Visible = false;
            _btnRetry.Click += (s, e) => StartInstall();
            card.Controls.Add(_btnRetry);

            _animTimer = new System.Windows.Forms.Timer();
            _animTimer.Interval = 50;
            _animTimer.Tick += OnAnimTick;

            Shown += (s, e) =>
            {{
                if (_previewOnly)
                {{
                    _displayPct = 58;
                    _progressBar.Value = 58;
                    _lblPercent.Text = "58%";
                }}
                else
                {{
                    _animTimer.Start();
                    StartInstall();
                }}
            }};
            FormClosing += (s, e) => {{ _animTimer.Stop(); }};
        }}

        private void OnAnimTick(object sender, EventArgs e)
        {{
            if (!_isInstalling && !_installSucceeded) return;
            _progressBar.AdvanceShimmer();

            int targetFloor = _floorPct;
            int targetCeil = _ceilPct;
            if (_displayPct < targetFloor)
            {{
                _displayPct = Math.Min(targetFloor, _displayPct + Math.Max(1, (targetFloor - _displayPct + 2) / 3));
                _creepTicks = 0;
            }}
            else if (_isInstalling && _displayPct < targetCeil - 1)
            {{
                _creepTicks++;
                if (_creepTicks >= 26) // ~1.3s
                {{
                    _displayPct++;
                    _creepTicks = 0;
                }}
            }}

            _progressBar.Value = _displayPct;
            _lblPercent.Text = _displayPct.ToString() + "%";
        }}

        private void SetRange(int floorPct, int ceilPct)
        {{
            int f = Math.Max(0, Math.Min(100, floorPct));
            int c = Math.Max(f, Math.Min(100, ceilPct));
            if (f > _floorPct) _floorPct = f;
            _ceilPct = c;
        }}

        private void Fail()
        {{
            if (InvokeRequired) {{ BeginInvoke(new Action(Fail)); return; }}
            _isInstalling = false;
            _lblStatus.Font = new Font("Segoe UI", 9.5f, FontStyle.Bold);
            _lblStatus.ForeColor = Color.FromArgb(184, 66, 59);
            _lblStatus.Text = "Gi\u00e1n \u0111o\u1ea1n m\u1ea1ng \u2014 b\u1ea5m Th\u1eed l\u1ea1i";
            _lblPercent.Visible = false;
            _btnRetry.Visible = true;
        }}

        private void StartInstall()
        {{
            if (_isInstalling) return;
            _isInstalling = true;
            _btnRetry.Visible = false;
            _lblPercent.Visible = true;
            _lblStatus.Font = new Font("Segoe UI", 11.2f, FontStyle.Bold);
            _lblStatus.ForeColor = Color.FromArgb(43, 58, 85);
            _lblStatus.Text = "\u0110ang c\u00e0i \u0111\u1eb7t...";
            Thread t = new Thread(DoInstall);
            t.IsBackground = true;
            t.Start();
        }}

        private int RunCmd(string exe, string args, string cwd, int p0, int p1)
        {{
            SetRange(p0, p1);
            ProcessStartInfo psi = new ProcessStartInfo(exe, args);
            psi.WorkingDirectory = cwd;
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            psi.RedirectStandardOutput = true;
            psi.RedirectStandardError = true;
            psi.StandardOutputEncoding = Encoding.UTF8;
            psi.StandardErrorEncoding = Encoding.UTF8;
            psi.EnvironmentVariables["PYTHONUTF8"] = "1";
            psi.EnvironmentVariables["PIP_DISABLE_PIP_VERSION_CHECK"] = "1";
            int n = 0;
            using (Process p = new Process())
            {{
                p.StartInfo = psi;
                DataReceivedEventHandler h = (s, e) =>
                {{
                    if (!string.IsNullOrWhiteSpace(e.Data))
                    {{
                        int c = Interlocked.Increment(ref n);
                        int pct = Math.Min(p1, p0 + (int)Math.Round((p1 - p0) * (1.0 - Math.Exp(-c / 20.0))));
                        SetRange(pct, p1);
                    }}
                }};
                p.OutputDataReceived += h;
                p.ErrorDataReceived += h;
                p.Start();
                p.BeginOutputReadLine();
                p.BeginErrorReadLine();
                p.WaitForExit();
                if (p.ExitCode == 0) SetRange(p1, p1);
                return p.ExitCode;
            }}
        }}

        private static string DetectPyTorchTag()
        {{
            string smi = "nvidia-smi";
            string pf = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            string pfSmi = Path.Combine(pf, "NVIDIA Corporation", "NVSMI", "nvidia-smi.exe");
            if (File.Exists(pfSmi)) smi = pfSmi;
            try
            {{
                ProcessStartInfo psi = new ProcessStartInfo(smi, "--query-gpu=driver_version,compute_cap --format=csv,noheader");
                psi.UseShellExecute = false;
                psi.CreateNoWindow = true;
                psi.RedirectStandardOutput = true;
                using (Process p = Process.Start(psi))
                {{
                    string line = (p.StandardOutput.ReadLine() ?? "").Trim();
                    p.WaitForExit(4000);
                    if (p.ExitCode == 0 && !string.IsNullOrEmpty(line))
                    {{
                        string[] parts = line.Split(',');
                        int drvMajor = 0;
                        int.TryParse(parts[0].Trim().Split('.')[0], out drvMajor);
                        if (drvMajor >= 570) return "cu128";
                        if (drvMajor >= 560) return "cu126";
                        if (drvMajor >= 545) return "cu124";
                        if (drvMajor >= 525) return "cu121";
                    }}
                }}
            }}
            catch {{ }}
            return "cpu";
        }}

        private static string FindSystemPy310()
        {{
            string la = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string pf = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            string[] cands = new string[] {{
                Path.Combine(la, "Programs", "Python", "Python310", "python.exe"),
                Path.Combine(pf, "Python310", "python.exe"),
                @"C:\Python310\python.exe"
            }};
            foreach (string c in cands) if (File.Exists(c)) return c;
            foreach (string cmd in new string[] {{ "py|-3.10 -c \"import sys; print(sys.executable)\"", "python3.10|-c \"import sys; print(sys.executable)\"" }})
            {{
                try
                {{
                    string[] kv = cmd.Split('|');
                    ProcessStartInfo psi = new ProcessStartInfo(kv[0], kv[1]);
                    psi.UseShellExecute = false; psi.CreateNoWindow = true; psi.RedirectStandardOutput = true;
                    using (Process p = Process.Start(psi))
                    {{
                        string o = p.StandardOutput.ReadToEnd().Trim();
                        p.WaitForExit(4000);
                        if (p.ExitCode == 0 && File.Exists(o)) return o;
                    }}
                }}
                catch {{ }}
            }}
            return null;
        }}

        private string InstallPython310Fallback()
        {{
            try
            {{
                RunCmd("winget", "install --id Python.Python.3.10 -e --source winget --accept-package-agreements --accept-source-agreements --silent", _runtimeDir, 4, 14);
            }}
            catch {{ }}
            string found = FindSystemPy310();
            if (found != null) return found;

            // Fallback trực tiếp từ python.org cho các máy Windows 10 chưa có winget
            try
            {{
                ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072;
                string installerPath = Path.Combine(_runtimeDir, "python-3.10.11-amd64.exe");
                using (WebClient wc = new WebClient())
                {{
                    wc.DownloadFile("https://www.python.org/ftp/python/3.10.11/python-3.10.11-amd64.exe", installerPath);
                }}
                if (File.Exists(installerPath))
                {{
                    RunCmd(installerPath, "/quiet InstallAllUsers=0 PrependPath=0 Include_test=0", _runtimeDir, 10, 16);
                    try {{ File.Delete(installerPath); }} catch {{ }}
                }}
            }}
            catch {{ }}
            return FindSystemPy310();
        }}

        private void CreateShortcut()
        {{
            try
            {{
                string exe = Application.ExecutablePath;
                string root = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
                string lnkName = _isDesktopEdition ? "ChaoStudio.lnk" : "ChaoStudio Web LAN.lnk";
                string ps = "$dt=[Environment]::GetFolderPath('Desktop'); $w=New-Object -ComObject WScript.Shell; " +
                            "$s=$w.CreateShortcut((Join-Path $dt '" + lnkName + "')); " +
                            "$s.TargetPath='" + exe.Replace("'", "''") + "'; " +
                            "$s.WorkingDirectory='" + root.Replace("'", "''") + "'; " +
                            "$s.IconLocation='" + _icoPath.Replace("'", "''") + "'; " +
                            "$s.Save()";
                ProcessStartInfo psi = new ProcessStartInfo("powershell.exe", "-NoProfile -ExecutionPolicy Bypass -Command \"" + ps + "\"");
                psi.UseShellExecute = false; psi.CreateNoWindow = true;
                using (Process p = Process.Start(psi)) {{ if (p != null) p.WaitForExit(8000); }}
            }}
            catch {{ }}
        }}

        private void DoInstall()
        {{
            try
            {{
                Directory.CreateDirectory(_runtimeDir);
                SetRange(2, 16);
                string py310 = FindSystemPy310();
                if (py310 == null)
                {{
                    py310 = InstallPython310Fallback();
                    if (py310 == null) {{ Fail(); return; }}
                }}

                string venvDir = Path.Combine(_runtimeDir, "venv");
                string venvPy = Path.Combine(venvDir, "Scripts", "python.exe");
                SetRange(16, 24);
                if (!File.Exists(venvPy))
                {{
                    if (RunCmd(py310, "-m venv \"" + venvDir + "\"", _runtimeDir, 16, 24) != 0 || !File.Exists(venvPy))
                    {{ Fail(); return; }}
                }}

                RunCmd(venvPy, "-m pip install --upgrade pip", _runtimeDir, 24, 28);
                if (_isDesktopEdition)
                {{
                    if (RunCmd(venvPy, "-m pip install fastapi uvicorn python-multipart soundfile scipy librosa pywebview", _runtimeDir, 28, 45) != 0)
                    {{ Fail(); return; }}
                }}
                else
                {{
                    if (RunCmd(venvPy, "-m pip install fastapi uvicorn python-multipart soundfile scipy librosa", _runtimeDir, 28, 43) != 0)
                    {{ Fail(); return; }}
                    RunCmd(venvPy, "-m pip install pywebview", _runtimeDir, 43, 45);
                }}

                string tag = DetectPyTorchTag();
                int ptRes = RunCmd(venvPy, "-m pip install --upgrade torch torchaudio --index-url https://download.pytorch.org/whl/" + tag, _runtimeDir, 45, 72);
                if (ptRes != 0 && tag != "cu126" && tag != "cpu")
                {{
                    ptRes = RunCmd(venvPy, "-m pip install --upgrade torch torchaudio --index-url https://download.pytorch.org/whl/cu126", _runtimeDir, 52, 72);
                }}
                if (ptRes != 0 && tag != "cpu")
                {{
                    ptRes = RunCmd(venvPy, "-m pip install --upgrade torch torchaudio --index-url https://download.pytorch.org/whl/cpu", _runtimeDir, 56, 72);
                }}
                if (ptRes != 0) {{ Fail(); return; }}

                if (RunCmd(venvPy, "-m pip install omnivoice", _runtimeDir, 72, 86) != 0)
                {{ Fail(); return; }}

                // Tải sẵn & xác thực lõi tổng hợp giọng AI ngay trong bước cài đặt (mô hình bóc băng phụ tải an toàn không chặn khởi động)
                string warmImports = _isDesktopEdition
                    ? "import uvicorn, fastapi, webview, torch, omnivoice"
                    : "import uvicorn, fastapi, torch, omnivoice";
                string warmCode = "-c \"" + warmImports + "; from huggingface_hub import snapshot_download; snapshot_download('k2-fsa/OmniVoice'); exec('try:\\n snapshot_download(\\'openai/whisper-large-v3-turbo\\')\\nexcept Exception:\\n pass'); print('READY_OK')\"";
                if (RunCmd(venvPy, warmCode, _runtimeDir, 86, 98) != 0)
                {{ Fail(); return; }}

                File.WriteAllText(Path.Combine(venvDir, ".chaostudio_ready"), "v2:" + DateTime.UtcNow.ToString("o"));
                CreateShortcut();

                _floorPct = 100;
                _ceilPct = 100;
                while (_displayPct < 100) {{ Thread.Sleep(35); }}
                _installSucceeded = true;
                _isInstalling = false;
                Thread.Sleep(400);
                BeginInvoke(new Action(() => {{ DialogResult = DialogResult.OK; Close(); }}));
            }}
            catch
            {{
                Fail();
            }}
        }}
    }}

    internal sealed class WebLanServerForm : Form
    {{
        private const string STARTUP_REG_KEY = @"Software\Microsoft\Windows\CurrentVersion\Run";
        private const string STARTUP_REG_VAL = "ChaoStudioWebLAN";
        public const string WAKE_EVENT_NAME = @"Local\ChaoStudioWebLanWakeEvent";

        private readonly Process _serverProc;
        private readonly string _lanUrl;
        private readonly string _localUrl;
        private readonly string _appRoot;
        private readonly bool _startMinimized;
        private readonly Label _lblStatus;
        private readonly CheckBox _chkStartup;
        private readonly NotifyIcon _trayIcon;
        private readonly ContextMenuStrip _trayMenu;
        private EventWaitHandle _wakeEvent;
        private volatile bool _allowExit = false;
        private bool _shownTrayTipOnce = false;

        public WebLanServerForm(Process serverProc, int port, string icoPath, string venvPy, string appRoot, bool startMinimized)
        {{
            _serverProc = serverProc;
            _appRoot = appRoot;
            _startMinimized = startMinimized;
            _localUrl = "http://localhost:" + port;
            _lanUrl = "http://" + DetectPrimaryLanIp() + ":" + port;

            Text = "ChaoStudio \u2014 M\u00e1y Ch\u1ee7 Web Ph\u00f2ng Thu (M\u1ea1ng LAN)";
            StartPosition = FormStartPosition.CenterScreen;
            FormBorderStyle = FormBorderStyle.FixedSingle;
            MaximizeBox = false;
            BackColor = Color.FromArgb(247, 248, 250);
            ForeColor = Color.FromArgb(43, 58, 85);
            Font = new Font("Segoe UI", 9.5f);
            ClientSize = new Size(584, 326);

            Icon appIcon = null;
            try
            {{
                if (File.Exists(icoPath)) appIcon = new Icon(icoPath, new Size(48, 48));
                else appIcon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
                if (appIcon != null) Icon = appIcon;
            }}
            catch {{ }}

            Panel card = new Panel();
            card.Location = new Point(18, 16);
            card.Size = new Size(548, 294);
            card.BackColor = Color.FromArgb(250, 249, 245);
            card.Paint += (s, e) =>
            {{
                using (Pen bp = new Pen(Color.FromArgb(220, 230, 238), 1f))
                    e.Graphics.DrawRectangle(bp, 0, 0, card.Width - 1, card.Height - 1);
                using (LinearGradientBrush ta = new LinearGradientBrush(new Rectangle(0, 0, card.Width, 3), Color.FromArgb(107, 184, 220), Color.FromArgb(168, 230, 207), LinearGradientMode.Horizontal))
                    e.Graphics.FillRectangle(ta, 0, 0, card.Width, 3);
            }};
            Controls.Add(card);

            PictureBox pic = new PictureBox();
            pic.Location = new Point(18, 16);
            pic.Size = new Size(46, 46);
            pic.SizeMode = PictureBoxSizeMode.Zoom;
            pic.Image = VaultCrypto.LoadEmbeddedLogoPng();
            card.Controls.Add(pic);

            Label title = new Label();
            title.UseMnemonic = false;
            title.Location = new Point(74, 15);
            title.Size = new Size(456, 25);
            title.Font = new Font("Segoe UI", 11.8f, FontStyle.Bold);
            title.ForeColor = Color.FromArgb(43, 58, 85);
            title.Text = "ChaoStudio \u2014 M\u00e1y Ch\u1ee7 Web M\u1ea1ng LAN & Bot API";
            card.Controls.Add(title);

            _lblStatus = new Label();
            _lblStatus.UseMnemonic = false;
            _lblStatus.Location = new Point(75, 42);
            _lblStatus.Size = new Size(456, 22);
            _lblStatus.Font = new Font("Segoe UI", 8.8f, FontStyle.Bold);
            _lblStatus.ForeColor = Color.FromArgb(140, 90, 18);
            _lblStatus.Text = "\u25cf \u0110ang kh\u1edfi \u0111\u1ed9ng m\u00e1y ch\u1ee7 Web & c\u1ed5ng Bot API...";
            card.Controls.Add(_lblStatus);

            Label lblLocal = new Label();
            lblLocal.Location = new Point(20, 76);
            lblLocal.Size = new Size(510, 22);
            lblLocal.Font = new Font("Consolas", 9.6f);
            lblLocal.ForeColor = Color.FromArgb(91, 110, 138);
            lblLocal.Text = "Tr\u00ean m\u00e1y ch\u1ee7 n\u00e0y : " + _localUrl;
            card.Controls.Add(lblLocal);

            Label lblLan = new Label();
            lblLan.Location = new Point(20, 102);
            lblLan.Size = new Size(510, 22);
            lblLan.Font = new Font("Consolas", 9.9f, FontStyle.Bold);
            lblLan.ForeColor = Color.FromArgb(31, 98, 138);
            lblLan.Text = "Web & Bot API LAN: " + _lanUrl + "  (/api/v1/tts)";
            card.Controls.Add(lblLan);

            Label note = new Label();
            note.Location = new Point(20, 130);
            note.Size = new Size(510, 32);
            note.Font = new Font("Segoe UI", 8.1f);
            note.ForeColor = Color.FromArgb(91, 110, 138);
            note.Text = "C\u00e1c m\u00e1y t\u00ednh, \u0111i\u1ec7n tho\u1ea1i v\u00e0 Bot t\u1ef1 \u0111\u1ed9ng trong m\u1ea1ng LAN g\u1ecdi tr\u1ef1c ti\u1ebfp qua \u0111\u1ecba ch\u1ec9 tr\u00ean (kh\u00f4ng c\u1ea7n API Key khi Key CHAO1-WEB c\u00f2n h\u1ea1n). B\u1ea5m \u1ea8n xu\u1ed1ng Khay Tray \u0111\u1ec3 ch\u1ea1y ng\u1ea7m 24/7.";
            card.Controls.Add(note);

            Button btnOpen = MakeBtn("M\u1edf Giao Di\u1ec7n Web", new Point(20, 174), new Size(132, 34), Color.FromArgb(74, 154, 194), Color.FromArgb(250, 249, 245));
            btnOpen.Click += (s, e) => {{ OpenLocalWeb(); }};
            card.Controls.Add(btnOpen);

            Button btnCopy = MakeBtn("Ch\u00e9p Link LAN", new Point(160, 174), new Size(116, 34), Color.FromArgb(235, 246, 251), Color.FromArgb(31, 98, 138));
            btnCopy.Click += (s, e) =>
            {{
                try {{ Clipboard.SetText(_lanUrl); btnCopy.Text = "\u2713 \u0110\u00e3 ch\u00e9p!"; }} catch {{ }}
            }};
            card.Controls.Add(btnCopy);

            Button btnDocs = MakeBtn("File API (.MD)", new Point(284, 174), new Size(114, 34), Color.FromArgb(235, 246, 251), Color.FromArgb(31, 98, 138));
            btnDocs.Click += (s, e) => {{ OpenApiIntegrationDoc(); }};
            card.Controls.Add(btnDocs);

            Button btnFw = MakeBtn("M\u1edf Firewall LAN", new Point(406, 174), new Size(122, 34), Color.FromArgb(231, 247, 240), Color.FromArgb(42, 125, 95));
            btnFw.Click += (s, e) =>
            {{
                try
                {{
                    string cmd = "/c netsh advfirewall firewall delete rule name=\"Chaos Studio Production LAN " + port + "\" >nul 2>&1 & " +
                                 "netsh advfirewall firewall add rule name=\"Chaos Studio Production LAN " + port + "\" dir=in action=allow protocol=TCP localport=" + port + " remoteip=any edge=yes profile=any & " +
                                 "netsh advfirewall firewall delete rule name=\"Chaos Studio Python MultiSubnet\" >nul 2>&1 & " +
                                 "netsh advfirewall firewall add rule name=\"Chaos Studio Python MultiSubnet\" dir=in action=allow program=\"" + venvPy + "\" remoteip=any edge=yes profile=any";
                    ProcessStartInfo psi = new ProcessStartInfo("cmd.exe", cmd);
                    psi.Verb = "runas";
                    psi.UseShellExecute = true;
                    psi.WindowStyle = ProcessWindowStyle.Hidden;
                    Process.Start(psi);
                    btnFw.Text = "\u2713 \u0110\u00e3 m\u1edf LAN";
                }}
                catch {{ }}
            }};
            card.Controls.Add(btnFw);

            _chkStartup = new CheckBox();
            _chkStartup.Location = new Point(22, 224);
            _chkStartup.Size = new Size(354, 24);
            _chkStartup.Font = new Font("Segoe UI", 8.5f, FontStyle.Regular);
            _chkStartup.ForeColor = Color.FromArgb(43, 58, 85);
            _chkStartup.Text = "T\u1ef1 kh\u1edfi \u0111\u1ed9ng ng\u1ea7m c\u00f9ng Windows (Ch\u1ea1y Server Bot 24/7)";
            _chkStartup.Checked = IsWindowsStartupEnabled();
            _chkStartup.CheckedChanged += (s, e) => SetWindowsStartupEnabled(_chkStartup.Checked);
            card.Controls.Add(_chkStartup);

            Button btnTray = MakeBtn("\u1ea8n xu\u1ed1ng Khay Tray", new Point(384, 220), new Size(144, 30), Color.FromArgb(242, 245, 249), Color.FromArgb(71, 88, 114));
            btnTray.Click += (s, e) => {{ HideToSystemTray(true); }};
            card.Controls.Add(btnTray);

            Label subFoot = new Label();
            subFoot.Location = new Point(20, 260);
            subFoot.Size = new Size(508, 20);
            subFoot.Font = new Font("Segoe UI", 7.8f);
            subFoot.ForeColor = Color.FromArgb(118, 134, 158);
            subFoot.Text = "T\u00e0i li\u1ec7u t\u00edch h\u1ee3p Bot t\u1ef1 \u0111\u1ed9ng l\u01b0u t\u1ea1i: API_INTEGRATION.md (c\u00f9ng th\u01b0 m\u1ee5c ChaoStudio_WebLAN.exe)";
            card.Controls.Add(subFoot);

            _trayMenu = new ContextMenuStrip();
            _trayMenu.Items.Add("M\u1edf B\u1ea3ng \u0110i\u1ec1u Khi\u1ec3n M\u00e1y Ch\u1ee7", null, (s, e) => RestoreFromSystemTray());
            _trayMenu.Items.Add("M\u1edf Giao Di\u1ec7n Web Ph\u00f2ng Thu", null, (s, e) => OpenLocalWeb());
            _trayMenu.Items.Add("M\u1edf T\u00e0i Li\u1ec7u Bot API (.MD)", null, (s, e) => OpenApiIntegrationDoc());
            _trayMenu.Items.Add(new ToolStripSeparator());
            _trayMenu.Items.Add("T\u1eaft H\u1eb3n M\u00e1y Ch\u1ee7 ChaoStudio", null, (s, e) => {{ _allowExit = true; Close(); }});

            _trayIcon = new NotifyIcon();
            _trayIcon.Text = "ChaoStudio Web LAN & Bot API (C\u1ed5ng " + port + ")";
            _trayIcon.Icon = appIcon ?? SystemIcons.Application;
            _trayIcon.ContextMenuStrip = _trayMenu;
            _trayIcon.Visible = true;
            _trayIcon.DoubleClick += (s, e) => RestoreFromSystemTray();

            Resize += (s, e) =>
            {{
                if (WindowState == FormWindowState.Minimized)
                {{
                    HideToSystemTray(true);
                }}
            }};

            StartWakeEventListener();

            Shown += (s, e) =>
            {{
                if (_startMinimized)
                {{
                    HideToSystemTray(false);
                }}

                Thread waiter = new Thread(() =>
                {{
                    for (int i = 0; i < 90; i++)
                    {{
                        Thread.Sleep(800);
                        try
                        {{
                            HttpWebRequest req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + port + "/api/status");
                            req.Proxy = null;
                            req.Timeout = 1500;
                            using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                            {{
                                if ((int)resp.StatusCode == 200)
                                {{
                                    try
                                    {{
                                        BeginInvoke(new Action(() =>
                                        {{
                                            _lblStatus.ForeColor = Color.FromArgb(42, 125, 95);
                                            _lblStatus.Text = "\u25cf M\u00e1y ch\u1ee7 Web LAN & Bot API \u0111ang ho\u1ea1t \u0111\u1ed9ng \u1ed5n \u0111\u1ecbnh (C\u1ed5ng " + port + ")";
                                        }}));
                                    }}
                                    catch {{ }}
                                    if (!_startMinimized && Environment.GetEnvironmentVariable("CHAOS_NO_AUTO_BROWSER") != "1")
                                    {{
                                        OpenLocalWeb();
                                    }}
                                    return;
                                }}
                            }}
                        }}
                        catch {{ }}
                    }}
                }});
                waiter.IsBackground = true;
                waiter.Start();
            }};

            FormClosing += (s, e) =>
            {{
                if (e.CloseReason == CloseReason.UserClosing && !_allowExit)
                {{
                    DialogResult ans = MessageBox.Show(
                        this,
                        "B\u1ea1n mu\u1ed1n thu nh\u1ecf M\u00e1y ch\u1ee7 xu\u1ed1ng Khay h\u1ec7 th\u1ed1ng (System Tray) \u0111\u1ec3 Web LAN & Bot API ti\u1ebfp t\u1ee5c ho\u1ea1t \u0111\u1ed9ng 24/7 kh\u00f4ng?\n\n" +
                        "\u2022 Ch\u1ecdn [Yes]: Thu nh\u1ecf ch\u1ea1y ng\u1ea7m d\u01b0\u1edbi g\u00f3c ph\u1ea3i m\u00e0n h\u00ecnh\n" +
                        "\u2022 Ch\u1ecdn [No]: T\u1eaft h\u1eb3n M\u00e1y ch\u1ee7 Web & Bot API\n" +
                        "\u2022 Ch\u1ecdn [Cancel]: Quay l\u1ea1i",
                        "ChaoStudio \u2014 M\u00e1y Ch\u1ee7 Web & Bot API",
                        MessageBoxButtons.YesNoCancel,
                        MessageBoxIcon.Question
                    );
                    if (ans == DialogResult.Yes)
                    {{
                        e.Cancel = true;
                        HideToSystemTray(true);
                        return;
                    }}
                    if (ans == DialogResult.Cancel)
                    {{
                        e.Cancel = true;
                        return;
                    }}
                    _allowExit = true;
                }}

                try {{ if (_trayIcon != null) {{ _trayIcon.Visible = false; _trayIcon.Dispose(); }} }} catch {{ }}
                try {{ if (_wakeEvent != null) _wakeEvent.Close(); }} catch {{ }}
                try {{ if (_serverProc != null && !_serverProc.HasExited) _serverProc.Kill(); }} catch {{ }}
            }};
        }}

        private void OpenLocalWeb()
        {{
            try {{ Process.Start(_localUrl); }} catch {{ }}
        }}

        private void OpenApiIntegrationDoc()
        {{
            try
            {{
                string mdFile = Path.Combine(_appRoot, "API_INTEGRATION.md");
                if (File.Exists(mdFile))
                {{
                    Process.Start("notepad.exe", "\"" + mdFile + "\"");
                    return;
                }}
            }}
            catch {{ }}
            try {{ Process.Start(_localUrl + "/api/v1/docs.md"); }} catch {{ }}
        }}

        private void HideToSystemTray(bool showTip)
        {{
            try
            {{
                ShowInTaskbar = false;
                Hide();
                if (showTip && !_shownTrayTipOnce && _trayIcon != null)
                {{
                    _shownTrayTipOnce = true;
                    _trayIcon.ShowBalloonTip(
                        2800,
                        "ChaoStudio Web LAN & Bot API",
                        "M\u00e1y ch\u1ee7 v\u1eabn \u0111ang ch\u1ea1y ng\u1ea7m. Nh\u1ea5p \u0111\u00fap bi\u1ec3u t\u01b0\u1ee3ng C\u00e1o Chao \u1edf g\u00f3c ph\u1ea3i \u0111\u1ec3 m\u1edf l\u1ea1i.",
                        ToolTipIcon.Info
                    );
                }}
            }}
            catch {{ }}
        }}

        private void RestoreFromSystemTray()
        {{
            try
            {{
                ShowInTaskbar = true;
                Show();
                WindowState = FormWindowState.Normal;
                Activate();
                NativeWin32.SetForegroundWindow(Handle);
            }}
            catch {{ }}
        }}

        private void StartWakeEventListener()
        {{
            try
            {{
                bool created;
                _wakeEvent = new EventWaitHandle(false, EventResetMode.AutoReset, WAKE_EVENT_NAME, out created);
                Thread t = new Thread(() =>
                {{
                    while (!_allowExit)
                    {{
                        try
                        {{
                            if (_wakeEvent != null && _wakeEvent.WaitOne(1000))
                            {{
                                if (!_allowExit && !IsDisposed)
                                {{
                                    BeginInvoke(new Action(RestoreFromSystemTray));
                                }}
                            }}
                        }}
                        catch {{ break; }}
                    }}
                }});
                t.IsBackground = true;
                t.Start();
            }}
            catch {{ }}
        }}

        private static bool IsWindowsStartupEnabled()
        {{
            try
            {{
                using (RegistryKey rk = Registry.CurrentUser.OpenSubKey(STARTUP_REG_KEY, false))
                {{
                    if (rk == null) return false;
                    string val = (rk.GetValue(STARTUP_REG_VAL) as string) ?? "";
                    return val.IndexOf(Application.ExecutablePath, StringComparison.OrdinalIgnoreCase) >= 0;
                }}
            }}
            catch {{ return false; }}
        }}

        private static void SetWindowsStartupEnabled(bool enable)
        {{
            try
            {{
                using (RegistryKey rk = Registry.CurrentUser.OpenSubKey(STARTUP_REG_KEY, true))
                {{
                    if (rk == null) return;
                    if (enable)
                        rk.SetValue(STARTUP_REG_VAL, "\"" + Application.ExecutablePath + "\" --minimized");
                    else
                        rk.DeleteValue(STARTUP_REG_VAL, false);
                }}
            }}
            catch {{ }}
        }}

        private static Button MakeBtn(string text, Point loc, Size sz, Color bg, Color fg)
        {{
            Button b = new Button();
            b.Location = loc;
            b.Size = sz;
            b.FlatStyle = FlatStyle.Flat;
            b.BackColor = bg;
            b.ForeColor = fg;
            b.FlatAppearance.BorderColor = Color.FromArgb(184, 205, 224);
            b.Font = new Font("Segoe UI", 8.3f, FontStyle.Bold);
            b.Text = text;
            b.Cursor = Cursors.Hand;
            return b;
        }}

        private static string DetectPrimaryLanIp()
        {{
            try
            {{
                using (Socket sock = new Socket(AddressFamily.InterNetwork, SocketType.Dgram, 0))
                {{
                    sock.Connect("10.255.255.255", 65530);
                    IPEndPoint ep = sock.LocalEndPoint as IPEndPoint;
                    if (ep != null) return ep.Address.ToString();
                }}
            }}
            catch {{ }}
            return "localhost";
        }}
    }}

    static class Program
    {{
        private const bool IS_DESKTOP_EDITION = {is_desktop};

        private static bool FocusExisting()
        {{
            if (!IS_DESKTOP_EDITION)
            {{
                try
                {{
                    EventWaitHandle wh = EventWaitHandle.OpenExisting(WebLanServerForm.WAKE_EVENT_NAME);
                    wh.Set();
                    wh.Close();
                    return true;
                }}
                catch {{ }}
            }}

            string[] titles = IS_DESKTOP_EDITION
                ? new string[] {{
                    "ChaoStudio \u2014 Ph\u00f2ng Thu & S\u1ea3n Xu\u1ea5t Gi\u1ecdng Tho\u1ea1i AI",
                    "ChaoStudio \u2014 Ph\u00f2ng Thu & S\u1ea3n Xu\u1ea5t Gi\u1ecdng Tho\u1ea1i AI (B\u1ea3n Qu\u1ea3n Tr\u1ecb)"
                }}
                : new string[] {{
                    "ChaoStudio \u2014 M\u00e1y Ch\u1ee7 Web Ph\u00f2ng Thu (M\u1ea1ng LAN)"
                }};
            foreach (string t in titles)
            {{
                IntPtr h = NativeWin32.FindWindow(null, t);
                if (h != IntPtr.Zero)
                {{
                    NativeWin32.ShowWindow(h, 9);
                    NativeWin32.SetForegroundWindow(h);
                    return true;
                }}
            }}
            return false;
        }}

        private static bool IsVenvReady(string venvDir)
        {{
            if (string.IsNullOrEmpty(venvDir) || !Directory.Exists(venvDir)) return false;
            if (!File.Exists(Path.Combine(venvDir, "Scripts", "python.exe"))) return false;
            if (File.Exists(Path.Combine(venvDir, ".chaostudio_ready"))) return true;
            string sp = Path.Combine(venvDir, "Lib", "site-packages");
            bool webviewOk = !IS_DESKTOP_EDITION || Directory.Exists(Path.Combine(sp, "webview"));
            return Directory.Exists(Path.Combine(sp, "omnivoice"))
                && Directory.Exists(Path.Combine(sp, "uvicorn"))
                && Directory.Exists(Path.Combine(sp, "fastapi"))
                && webviewOk;
        }}

        private static string ResolvePythonExe(string runtimeDir, string appRoot)
        {{
            string envVenv = Environment.GetEnvironmentVariable("CHAOS_SHARED_VENV");
            string[] cands = new string[] {{
                envVenv ?? "",
                Path.Combine(runtimeDir, "venv"),
                Path.Combine(appRoot, "backend", "venv")
            }};
            foreach (string vd in cands)
            {{
                if (IsVenvReady(vd))
                {{
                    string fb = Path.Combine(vd, "Scripts", "python.exe");
                    if (File.Exists(fb)) return fb;
                }}
            }}
            return null;
        }}

        private static bool IsPortCompletelyFree(int port)
        {{
            try
            {{
                using (TcpClient probe = new TcpClient())
                {{
                    IAsyncResult ar = probe.BeginConnect("127.0.0.1", port, null, null);
                    if (ar.AsyncWaitHandle.WaitOne(75) && probe.Connected)
                    {{
                        return false;
                    }}
                }}
            }}
            catch {{ }}

            IPAddress[] bindAddrs = new IPAddress[] {{ IPAddress.Loopback, IPAddress.Any }};
            foreach (IPAddress addr in bindAddrs)
            {{
                TcpListener listener = null;
                try
                {{
                    listener = new TcpListener(addr, port);
                    listener.ExclusiveAddressUse = true;
                    listener.Start();
                    listener.Stop();
                }}
                catch
                {{
                    return false;
                }}
                finally
                {{
                    try {{ if (listener != null) listener.Stop(); }} catch {{ }}
                }}
            }}
            return true;
        }}

        private static int PickAvailableLocalPort(int preferredPort)
        {{
            for (int p = preferredPort; p < preferredPort + 45; p++)
            {{
                if (IsPortCompletelyFree(p)) return p;
            }}
            TcpListener ephem = new TcpListener(IPAddress.Loopback, 0);
            ephem.Start();
            int assigned = ((IPEndPoint)ephem.LocalEndpoint).Port;
            ephem.Stop();
            return assigned;
        }}

        private static Process SpawnInMemoryVaultProcess(string pyExe, string appRoot, string icoPath, int port, string role)
        {{
            byte[] compressedVault = VaultCrypto.DecryptEmbeddedCorePak();
            string pyCmd =
                "-B -c \"import base64,zlib; exec(zlib.decompress(base64.b64decode('" +
                VaultCrypto.BOOT_B64 +
                "')).decode('utf-8'))\"";

            ProcessStartInfo psi = new ProcessStartInfo();
            psi.FileName = pyExe;
            psi.Arguments = pyCmd;
            psi.WorkingDirectory = appRoot;
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            psi.RedirectStandardInput = true;
            psi.EnvironmentVariables["PYTHONUTF8"] = "1";
            psi.EnvironmentVariables["PYTHONIOENCODING"] = "utf-8";
            psi.EnvironmentVariables["PYTHONDONTWRITEBYTECODE"] = "1";
            psi.EnvironmentVariables["NO_PROXY"] = "127.0.0.1,localhost";
            psi.EnvironmentVariables["WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"] = "--lang=vi --proxy-bypass-list=<-loopback>;127.0.0.1;localhost --autoplay-policy=no-user-gesture-required";
            psi.EnvironmentVariables["CHAOS_APP_ROOT"] = appRoot;
            psi.EnvironmentVariables["CHAOS_ICON_PATH"] = icoPath;
            psi.EnvironmentVariables["CHAOS_EXE_PATH"] = Application.ExecutablePath;
            psi.EnvironmentVariables["CHAOS_LAUNCHER_PID"] = Process.GetCurrentProcess().Id.ToString();
            psi.EnvironmentVariables["CHAOS_PORT"] = port.ToString();
            psi.EnvironmentVariables["CHAOS_PROCESS_ROLE"] = role;
            psi.EnvironmentVariables["CHAOS_RUNTIME_MODE"] = IS_DESKTOP_EDITION ? "desktop" : "web_lan";

            Process proc = Process.Start(psi);
            try
            {{
                proc.StandardInput.BaseStream.Write(compressedVault, 0, compressedVault.Length);
                proc.StandardInput.BaseStream.Flush();
                proc.StandardInput.BaseStream.Close();
            }}
            catch (IOException) {{ }}
            finally
            {{
                Array.Clear(compressedVault, 0, compressedVault.Length);
            }}
            return proc;
        }}

        [STAThread]
        static void Main(string[] args)
        {{
            try {{ NativeWin32.SetCurrentProcessExplicitAppUserModelID("ChaoStudio.CommercialApp.3.0"); }} catch {{ }}
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            string appRoot = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
            string runtimeDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "ChaoStudio",
                "runtime"
            );
            string icoPath = VaultCrypto.EnsureRuntimeIconExtracted(runtimeDir);

            // Preview setup screen for UI verification
            if (args != null && args.Length > 0 && args[0] == "--preview-setup")
            {{
                using (FirstTimeSetupForm pf = new FirstTimeSetupForm(runtimeDir, icoPath, IS_DESKTOP_EDITION, true))
                {{
                    Application.Run(pf);
                }}
                return;
            }}

            int port = 5173;
            string envPort = Environment.GetEnvironmentVariable("CHAOS_PORT");
            bool explicitPort = !string.IsNullOrEmpty(envPort) && int.TryParse(envPort, out port);

            // Headless verification mode for automated testing of the encrypted RAM server
            if (args != null && args.Length > 0 && args[0] == "--headless-server-check")
            {{
                string pyCheck = ResolvePythonExe(runtimeDir, appRoot);
                if (pyCheck == null) Environment.Exit(2);
                IntPtr hCheckJob = NativeWin32.CreateKillOnCloseJob();
                try
                {{
                    using (Process p = SpawnInMemoryVaultProcess(pyCheck, appRoot, icoPath, port, "desktop_server"))
                    {{
                        if (hCheckJob != IntPtr.Zero && p != null)
                        {{
                            try {{ NativeWin32.AssignProcessToJobObject(hCheckJob, p.Handle); }} catch {{ }}
                        }}
                        if (p != null) p.WaitForExit();
                    }}
                }}
                finally
                {{
                    if (hCheckJob != IntPtr.Zero)
                    {{
                        try {{ NativeWin32.CloseHandle(hCheckJob); }} catch {{ }}
                    }}
                }}
                return;
            }}

            if (FocusExisting()) return;

            bool createdNew = false;
            using (Mutex mutex = new Mutex(true, "{mutex_name}", out createdNew))
            {{
                if (!createdNew) {{ FocusExisting(); return; }}

                string pyExe = ResolvePythonExe(runtimeDir, appRoot);
                if (pyExe == null)
                {{
                    using (FirstTimeSetupForm setup = new FirstTimeSetupForm(runtimeDir, icoPath, IS_DESKTOP_EDITION))
                    {{
                        if (setup.ShowDialog() != DialogResult.OK) return;
                    }}
                    pyExe = ResolvePythonExe(runtimeDir, appRoot);
                    if (pyExe == null)
                    {{
                        MessageBox.Show("Kh\u00f4ng t\u00ecm th\u1ea5y m\u00f4i tr\u01b0\u1eddng kh\u1edfi ch\u1ea1y ChaoStudio. Vui l\u00f2ng m\u1edf l\u1ea1i \u1ee9ng d\u1ee5ng.", "ChaoStudio", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                        return;
                    }}
                }}

                IntPtr hJob = NativeWin32.CreateKillOnCloseJob();
                try
                {{
                    if (IS_DESKTOP_EDITION)
                    {{
                        int activePort = explicitPort ? port : PickAvailableLocalPort(port);
                        Process serverProc = SpawnInMemoryVaultProcess(pyExe, appRoot, icoPath, activePort, "desktop_server");
                        if (hJob != IntPtr.Zero && serverProc != null)
                        {{
                            try {{ NativeWin32.AssignProcessToJobObject(hJob, serverProc.Handle); }} catch {{ }}
                        }}

                        Process uiProc = null;
                        try
                        {{
                            uiProc = SpawnInMemoryVaultProcess(pyExe, appRoot, icoPath, activePort, "desktop_ui");
                            if (hJob != IntPtr.Zero && uiProc != null)
                            {{
                                try {{ NativeWin32.AssignProcessToJobObject(hJob, uiProc.Handle); }} catch {{ }}
                            }}
                            if (uiProc != null) uiProc.WaitForExit();
                        }}
                        finally
                        {{
                            try {{ if (uiProc != null && !uiProc.HasExited) uiProc.Kill(); }} catch {{ }}
                            try {{ if (serverProc != null && !serverProc.HasExited) serverProc.Kill(); }} catch {{ }}
                        }}
                    }}
                    else
                    {{
                        bool startMin = false;
                        if (args != null)
                        {{
                            foreach (string a in args)
                            {{
                                if (a == "--minimized" || a == "--tray") {{ startMin = true; break; }}
                            }}
                        }}
                        int activeWebPort = explicitPort ? port : PickAvailableLocalPort(port);
                        Process proc = SpawnInMemoryVaultProcess(pyExe, appRoot, icoPath, activeWebPort, "web_lan_server");
                        if (hJob != IntPtr.Zero && proc != null)
                        {{
                            try {{ NativeWin32.AssignProcessToJobObject(hJob, proc.Handle); }} catch {{ }}
                        }}
                        using (WebLanServerForm srvForm = new WebLanServerForm(proc, activeWebPort, icoPath, pyExe, appRoot, startMin))
                        {{
                            Application.Run(srvForm);
                        }}
                    }}
                }}
                catch (Exception ex)
                {{
                    MessageBox.Show("Kh\u00f4ng th\u1ec3 kh\u1edfi \u0111\u1ed9ng ChaoStudio:\n" + ex.Message, "ChaoStudio", MessageBoxButtons.OK, MessageBoxIcon.Error);
                }}
                finally
                {{
                    if (hJob != IntPtr.Zero)
                    {{
                        try {{ NativeWin32.CloseHandle(hJob); }} catch {{ }}
                    }}
                }}
            }}
        }}
    }}
}}
"""


def _compile_standalone_customer_exe(
    mode_clean: str,
    demo_profiles_out: Dict[str, Dict],
    out_exe_path: str,
    bundled_wavs_bytes: Optional[Dict[str, bytes]] = None,
    catalog_profiles_out: Optional[Dict[str, Dict]] = None,
    build_version: str = "",
    build_source: str = "local",
) -> None:
    """Biên dịch file `.EXE` độc lập nhúng toàn bộ gói lõi đã mã hóa 256-bit `core.pak`."""
    if not os.path.isfile(CSC_COMPILER_PATH):
        raise RuntimeError(
            "Không tìm thấy trình biên dịch hệ thống Windows (.NET Framework csc.exe)."
        )

    pak_bytes, key_masked, mask32 = _build_encrypted_core_pak(
        mode_clean,
        demo_profiles_out,
        bundled_wavs_bytes=bundled_wavs_bytes,
        catalog_profiles_out=catalog_profiles_out,
        build_version=build_version or APP_BUILD_TAG,
        build_source=build_source or "local",
    )
    boot_compressed = zlib.compress(IN_MEMORY_PYTHON_BOOTSTRAP.encode("utf-8"), level=9)
    bootstrap_b64 = base64.b64encode(boot_compressed).decode("ascii")

    cs_source = _generate_standalone_csharp_source(
        mode_clean=mode_clean,
        key_masked=key_masked,
        mask32=mask32,
        bootstrap_b64=bootstrap_b64,
    )

    logo_png = os.path.join(FRONTEND_DIST_DIR, "logo-icon.png")
    if not os.path.isfile(logo_png):
        logo_png = os.path.join(PROJECT_ROOT, "frontend", "public", "logo-icon.png")

    with tempfile.TemporaryDirectory() as tmp_dir:
        pak_file = os.path.join(tmp_dir, "core.pak")
        with open(pak_file, "wb") as f:
            f.write(pak_bytes)

        cs_file = os.path.join(tmp_dir, "StandaloneLauncher.cs")
        with open(cs_file, "w", encoding="utf-8-sig") as f:
            f.write(cs_source)

        cmd = [
            CSC_COMPILER_PATH,
            "/nologo",
            "/target:winexe",
            "/optimize+",
            "/platform:anycpu",
            f"/out:{out_exe_path}",
            "/r:System.Windows.Forms.dll",
            "/r:System.Drawing.dll",
            f"/resource:{pak_file},ChaoStudio.CorePak",
        ]
        if os.path.isfile(APP_ICON_FILE):
            cmd.append(f"/win32icon:{APP_ICON_FILE}")
            cmd.append(f"/resource:{APP_ICON_FILE},ChaoStudio.AppIco")
        if os.path.isfile(logo_png):
            cmd.append(f"/resource:{logo_png},ChaoStudio.LogoPng")

        cmd.append(cs_file)
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=30)
        if res.returncode != 0:
            raise RuntimeError(f"Lỗi biên dịch nhị phân thương mại:\n{res.stdout}\n{res.stderr}")


DESKTOP_PRODUCTION_ZIP_NAME = "ChaoStudioApplication.zip"
WEB_LAN_PRODUCTION_ZIP_NAME = "ChaoStudioWebsite.zip"
PRODUCTION_MANIFEST_FILE = os.path.join(SAMPLES_DIR, ".production_manifest.json")
_PACKAGER_BUILD_LOCK = threading.RLock()


def _norm_voice_label(val: str) -> str:
    return re.sub(r"\s+", " ", unicodedata.normalize("NFC", str(val or "")).strip()).lower()


def _compute_current_catalog_snapshot() -> Tuple[List[str], str]:
    """Trả về `(danh_sách_tên_giọng_hợp_lệ, mã_băm_sha256_kho_giọng)` hiện tại trên máy Admin."""
    raw_profiles: Dict = {}
    try:
        if __package__ in (None, ""):
            from app.engine import voice_engine as _ve
        else:
            from .engine import voice_engine as _ve
        raw_profiles = _ve.load_profiles()
    except Exception:
        prof_p = os.path.join(SAMPLES_DIR, "profiles.json")
        if os.path.isfile(prof_p):
            try:
                with open(prof_p, "r", encoding="utf-8") as pf:
                    loaded = json.load(pf)
                if isinstance(loaded, dict):
                    raw_profiles = loaded
            except Exception:
                raw_profiles = {}

    valid_names: List[str] = []
    hash_records: List[Dict] = []
    for pname, pdata in raw_profiles.items():
        if not isinstance(pdata, dict):
            continue
        emo_entries: List[Tuple[str, str, int]] = []
        for ek, wfn in sorted((pdata.get("emotions") or {}).items()):
            full_wp = os.path.join(SAMPLES_DIR, wfn) if wfn else ""
            if wfn and os.path.isfile(full_wp):
                try:
                    wsize = int(os.path.getsize(full_wp))
                except OSError:
                    wsize = 0
                emo_entries.append((str(ek), str(wfn), wsize))
        if emo_entries:
            valid_names.append(pname)
            hash_records.append(
                {
                    "name": unicodedata.normalize("NFC", pname),
                    "category": str(pdata.get("category") or ""),
                    "royalty_free": bool(pdata.get("royalty_free")),
                    "emotions": emo_entries,
                    "transcripts": sorted((pdata.get("transcripts") or {}).items()),
                    "emotion_labels": sorted(
                        (
                            str(k),
                            str(v.get("label") if isinstance(v, dict) else v),
                        )
                        for k, v in (pdata.get("emotion_labels") or {}).items()
                    ),
                }
            )

    digest = hashlib.sha256(
        json.dumps(hash_records, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    ).hexdigest()
    return valid_names, digest


def _load_production_manifest_unlocked() -> Dict:
    if os.path.isfile(PRODUCTION_MANIFEST_FILE):
        try:
            with open(PRODUCTION_MANIFEST_FILE, "r", encoding="utf-8") as mf:
                data = json.load(mf)
            if isinstance(data, dict):
                return data
        except Exception:
            pass
    return {}


def _save_production_manifest_entry_unlocked(
    mode_clean: str,
    zip_path: str,
    embedded_voices: List[str],
    catalog_sha256: str,
) -> None:
    try:
        manifest = _load_production_manifest_unlocked()
        st = os.stat(zip_path)
        manifest[mode_clean] = {
            "zip_size": int(st.st_size),
            "zip_mtime_ns": int(st.st_mtime_ns),
            "catalog_sha256": catalog_sha256,
            "embedded_voices": list(embedded_voices),
            "embedded_voice_count": len(embedded_voices),
            "updated_ts": int(time.time()),
        }
        tmp_m = f"{PRODUCTION_MANIFEST_FILE}.tmp"
        with open(tmp_m, "w", encoding="utf-8") as wf:
            json.dump(manifest, wf, ensure_ascii=False, indent=2)
        os.replace(tmp_m, PRODUCTION_MANIFEST_FILE)
    except Exception:
        pass


def get_production_packages_status() -> Dict[str, Dict]:
    """Đọc trạng thái hiện có & mức độ đồng bộ kho giọng của 2 gói `.ZIP` thương mại trong `production/`."""
    os.makedirs(PRODUCTION_DESKTOP_DIR, exist_ok=True)
    os.makedirs(PRODUCTION_WEB_LAN_DIR, exist_ok=True)

    desktop_zip = os.path.join(PRODUCTION_DESKTOP_DIR, DESKTOP_PRODUCTION_ZIP_NAME)
    web_zip = os.path.join(PRODUCTION_WEB_LAN_DIR, WEB_LAN_PRODUCTION_ZIP_NAME)
    current_voices, current_sha256 = _compute_current_catalog_snapshot()
    manifest = _load_production_manifest_unlocked()
    prof_file = os.path.join(SAMPLES_DIR, "profiles.json")
    prof_mtime = os.path.getmtime(prof_file) if os.path.isfile(prof_file) else 0.0

    def _stat_zip(p: str, rel_folder: str, mode_key: str) -> Dict:
        exists = os.path.isfile(p)
        embedded_voices: List[str] = []
        sha_matches = False
        if exists:
            st = os.stat(p)
            m_entry = manifest.get(mode_key) if isinstance(manifest.get(mode_key), dict) else None
            if (
                m_entry
                and int(m_entry.get("zip_size") or -1) == int(st.st_size)
                and isinstance(m_entry.get("embedded_voices"), list)
            ):
                embedded_voices = [str(x) for x in m_entry["embedded_voices"] if str(x).strip()]
                sha_matches = str(m_entry.get("catalog_sha256") or "") == current_sha256
            elif st.st_mtime >= prof_mtime and st.st_size > 1024 * 1024:
                # Bản .ZIP được biên dịch sau lần sửa profiles.json gần nhất
                embedded_voices = list(current_voices)
                sha_matches = True

        emb_norm = {_norm_voice_label(v) for v in embedded_voices}
        missing_voices = [v for v in current_voices if _norm_voice_label(v) not in emb_norm] if exists else list(current_voices)
        in_sync = bool(exists and sha_matches and not missing_voices)

        return {
            "exists": exists,
            "filename": os.path.basename(p),
            "folder": rel_folder,
            "relative_path": f"{rel_folder}/{os.path.basename(p)}",
            "full_path": p,
            "size_kb": round(os.path.getsize(p) / 1024, 1) if exists else 0,
            "updated_at": time.strftime("%d/%m/%Y %H:%M", time.localtime(os.path.getmtime(p))) if exists else "",
            "embedded_voice_count": len(embedded_voices) if exists else 0,
            "total_catalog_voices": len(current_voices),
            "missing_voices": missing_voices,
            "in_sync": in_sync,
        }

    desk_stat = _stat_zip(desktop_zip, "production/Ban_Ung_Dung_1_May", "desktop")
    web_stat = _stat_zip(web_zip, "production/Ban_Web_Mang_LAN", "web_lan")
    union_missing: List[str] = []
    seen_m: set[str] = set()
    for mv in desk_stat["missing_voices"] + web_stat["missing_voices"]:
        mv_n = _norm_voice_label(mv)
        if mv_n not in seen_m:
            seen_m.add(mv_n)
            union_missing.append(mv)

    return {
        "desktop": desk_stat,
        "web_lan": web_stat,
        "total_catalog_voices": len(current_voices),
        "all_in_sync": bool(desk_stat["in_sync"] and web_stat["in_sync"]),
        "missing_voices": union_missing,
    }


def ensure_production_packages_include_voices(
    required_voices: Optional[List[str]] = None,
) -> Tuple[bool, Dict]:
    """
    Đảm bảo cả 2 bộ cài `.ZIP` trong `production/` luôn nhúng đầy đủ 100% các giọng
    mà Admin vừa tích chọn khi bấm Tạo License Key (tự động đóng gói lại trong ~4 giây
    nếu Admin vừa thêm/sửa giọng mới trong Kho Giọng mà chưa bấm Cập nhật production/).
    """
    with _PACKAGER_BUILD_LOCK:
        status = get_production_packages_status()
        if status.get("all_in_sync"):
            return False, status

        dist_index = os.path.join(FRONTEND_DIST_DIR, "index.html")
        if not os.path.isfile(dist_index):
            return False, status

        need_rebuild = not (status["desktop"]["exists"] and status["web_lan"]["exists"])
        if not need_rebuild:
            if required_voices is None:
                need_rebuild = not status.get("all_in_sync")
            else:
                missing_norm = {_norm_voice_label(v) for v in (status.get("missing_voices") or [])}
                req_norm = {_norm_voice_label(v) for v in required_voices if str(v).strip()}
                if not status.get("all_in_sync") and (not req_norm or bool(req_norm & missing_norm)):
                    need_rebuild = True
                elif not status.get("all_in_sync"):
                    # Đồng bộ luôn cả kho giọng mới vào production/ để Admin gửi bản cài lúc nào cũng khớp 100%
                    need_rebuild = True

        if need_rebuild:
            updated_status = build_both_production_packages()
            return True, updated_status
        return False, status


def build_commercial_package_zip(
    selected_demo_profiles: Optional[List[str]] = None,
    package_mode: str = "desktop",
) -> Tuple[str, str]:
    """
    Biên dịch bộ cài `.ZIP` thương mại KHÉP KÍN 100% (0% thư mục `backend`/`frontend`/`.py`/`.pyc`/`.js` trên đĩa):
    - `package_mode == 'desktop'` -> `production/Ban_Ung_Dung_1_May/ChaoStudioApplication.zip`
      (Chỉ gồm `ChaoStudio.exe` + `README.md` [+ `samples/*.wav` nếu tặng kèm giọng Demo]).
    - `package_mode == 'web_lan'` -> `production/Ban_Web_Mang_LAN/ChaoStudioWebsite.zip`
      (Chỉ gồm `ChaoStudio_WebLAN.exe` + `README.md` [+ `samples/*.wav` nếu tặng kèm giọng Demo]).
    """
    from fastapi import HTTPException
    from .licensing import is_seller_machine

    if not is_seller_machine():
        raise HTTPException(
            status_code=403,
            detail="Chức năng xuất bộ cài thương mại chỉ khả dụng trên máy Chủ sở hữu phần mềm.",
        )

    dist_index = os.path.join(FRONTEND_DIST_DIR, "index.html")
    if not os.path.isfile(dist_index):
        raise HTTPException(
            status_code=400,
            detail="Chưa tìm thấy bản biên dịch giao diện (frontend/dist). Hãy chạy npm run build trước.",
        )

    mode_clean = "web_lan" if (package_mode or "").strip().lower() == "web_lan" else "desktop"
    is_desktop_pkg = mode_clean == "desktop"

    with _PACKAGER_BUILD_LOCK:
        target_dir = PRODUCTION_DESKTOP_DIR if is_desktop_pkg else PRODUCTION_WEB_LAN_DIR
        os.makedirs(target_dir, exist_ok=True)
        for old_f in os.listdir(target_dir):
            if old_f.lower().endswith(".zip"):
                try:
                    os.remove(os.path.join(target_dir, old_f))
                except OSError:
                    pass

        zip_filename = DESKTOP_PRODUCTION_ZIP_NAME if is_desktop_pkg else WEB_LAN_PRODUCTION_ZIP_NAME
        out_zip_path = os.path.join(target_dir, zip_filename)
        tmp_zip_path = f"{out_zip_path}.tmp"
        root_arc = BRAND_NAME

        from .engine import voice_engine

        all_profiles: Dict = voice_engine.load_profiles()
        _, catalog_sha256 = _compute_current_catalog_snapshot()
        wanted_names = set(selected_demo_profiles or [])
        if not wanted_names:
            wanted_names = {
                k for k, v in all_profiles.items() if isinstance(v, dict) and v.get("royalty_free")
            }

        # Nhúng mã hóa 256-bit TOÀN BỘ danh mục giọng của Admin trực tiếp vào bên trong `core.pak` của 1 file `.EXE` duy nhất
        # (0% file `.wav` lộ ngoài `.ZIP` khi chưa nhập Key — nhập Key nào tự giải mã mở đúng danh sách giọng của Key đó!)
        catalog_profiles_out: Dict[str, Dict] = {}
        catalog_wav_bytes_map: Dict[str, bytes] = {}
        catalog_wav_cropped_map: Dict[str, bool] = {}
        demo_profiles_out: Dict[str, Dict] = {}

        for pname, pdata in all_profiles.items():
            if not isinstance(pdata, dict):
                continue
            clean_emotions: Dict[str, str] = {}
            for emo_k, wav_fn in (pdata.get("emotions") or {}).items():
                full_wav_p = os.path.join(SAMPLES_DIR, wav_fn) if wav_fn else ""
                if wav_fn and os.path.isfile(full_wav_p):
                    clean_emotions[emo_k] = wav_fn
                    if wav_fn not in catalog_wav_bytes_map:
                        w_bytes, w_cropped = _build_compact_demo_wav(full_wav_p)
                        catalog_wav_bytes_map[wav_fn] = w_bytes
                        catalog_wav_cropped_map[wav_fn] = w_cropped
            if clean_emotions:
                raw_emo_labels = pdata.get("emotion_labels") or {}
                clean_emo_labels = {
                    str(ek): dict(meta)
                    for ek, meta in raw_emo_labels.items()
                    if str(ek) in clean_emotions and isinstance(meta, dict)
                } if isinstance(raw_emo_labels, dict) else {}
                clean_transcripts = {
                    str(tk): str(tv)
                    for tk, tv in (pdata.get("transcripts") or {}).items()
                    if str(tk) in clean_emotions
                    and tv
                    and not catalog_wav_cropped_map.get(clean_emotions[str(tk)], False)
                }
                prof_item = {
                    "emotions": clean_emotions,
                    "transcripts": clean_transcripts,
                    "emotion_labels": clean_emo_labels,
                    "category": pdata.get("category", ""),
                    "royalty_free": bool(pdata.get("royalty_free")),
                    "bundled_demo": True,
                }
                catalog_profiles_out[pname] = prof_item
                if pname in wanted_names:
                    demo_profiles_out[pname] = prof_item

        exe_arc_name = "ChaoStudio.exe" if is_desktop_pkg else "ChaoStudio_WebLAN.exe"
        readme_text = CUSTOMER_README_DESKTOP if is_desktop_pkg else CUSTOMER_README_WEB_LAN

        with tempfile.TemporaryDirectory() as tmp_build_dir:
            compiled_exe_path = os.path.join(tmp_build_dir, exe_arc_name)
            _compile_standalone_customer_exe(
                mode_clean=mode_clean,
                demo_profiles_out=demo_profiles_out,
                out_exe_path=compiled_exe_path,
                bundled_wavs_bytes=catalog_wav_bytes_map,
                catalog_profiles_out=catalog_profiles_out,
                build_version=APP_BUILD_TAG,
                build_source="local",
            )

            with zipfile.ZipFile(tmp_zip_path, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
                # Bộ cài .ZIP thương mại gồm 1 file thực thi .EXE mã hóa kín + Hướng dẫn (Bản Web kèm thêm API_INTEGRATION.md cho Bot)
                zf.write(compiled_exe_path, arcname=f"{root_arc}/{exe_arc_name}")
                zf.writestr(f"{root_arc}/README.md", readme_text.encode("utf-8"))
                if not is_desktop_pkg:
                    api_md = build_api_integration_markdown(version_tag=APP_BUILD_TAG)
                    zf.writestr(f"{root_arc}/{API_INTEGRATION_MD_FILENAME}", api_md.encode("utf-8"))

        os.replace(tmp_zip_path, out_zip_path)
        _save_production_manifest_entry_unlocked(
            mode_clean=mode_clean,
            zip_path=out_zip_path,
            embedded_voices=list(catalog_profiles_out.keys()),
            catalog_sha256=catalog_sha256,
        )
        return out_zip_path, zip_filename


def build_both_production_packages(
    selected_demo_profiles: Optional[List[str]] = None,
) -> Dict[str, Dict]:
    """Đóng gói và lưu đồng thời cả 2 bản (`Bản App 1 Máy` & `Bản Web Mạng LAN`) vào thư mục `production/`."""
    build_commercial_package_zip(selected_demo_profiles=selected_demo_profiles, package_mode="desktop")
    build_commercial_package_zip(selected_demo_profiles=selected_demo_profiles, package_mode="web_lan")
    return get_production_packages_status()


def build_ci_release_assets(version_tag: str, out_dir: str) -> Dict[str, str]:
    """
    Chế độ đóng gói tự động trên GitHub Actions (`windows-latest` — chỉ dùng thư viện chuẩn Python 3.10 + `.NET csc.exe`):
    Tạo 2 gói `.ZIP` mã hóa 256-bit (không lộ bất kỳ file mã nguồn hay giọng mẫu riêng tư nào),
    kèm bảng băm `SHA256SUMS.txt` và nội dung ghi chú phát hành `RELEASE_NOTES.md` gắn lên GitHub Releases.
    """
    dist_index = os.path.join(FRONTEND_DIST_DIR, "index.html")
    if not os.path.isfile(dist_index):
        raise RuntimeError(f"Chưa tìm thấy frontend/dist/index.html tại {dist_index}. Hãy chạy npm run build trước.")

    clean_ver = re.sub(r"[^A-Za-z0-9._-]", "", (version_tag or "v3.0.0").strip()) or "v3.0.0"
    os.makedirs(out_dir, exist_ok=True)
    root_arc = BRAND_NAME

    # Nhúng mã hóa 256-bit TOÀN BỘ kho giọng mẫu vào `core.pak` của `.EXE` (0% lộ file `.wav` ra ngoài `.ZIP`)
    # để khách tải bản GitHub Release cũng mở khóa được 100% các giọng mà Admin đã tích chọn trong License Key!
    ci_catalog_profiles: Dict[str, Dict] = {}
    ci_demo_profiles: Dict[str, Dict] = {}
    ci_catalog_wav_bytes: Dict[str, bytes] = {}
    ci_catalog_wav_cropped: Dict[str, bool] = {}
    prof_json_path = os.path.join(SAMPLES_DIR, "profiles.json")
    if os.path.isfile(prof_json_path):
        try:
            with open(prof_json_path, "r", encoding="utf-8") as pf:
                raw_profs = json.load(pf)
            if isinstance(raw_profs, dict):
                for pname, pdata in raw_profs.items():
                    if not isinstance(pdata, dict):
                        continue
                    clean_emos: Dict[str, str] = {}
                    for ek, wfn in (pdata.get("emotions") or {}).items():
                        full_wp = os.path.join(SAMPLES_DIR, wfn) if wfn else ""
                        if wfn and os.path.isfile(full_wp):
                            clean_emos[ek] = wfn
                            if wfn not in ci_catalog_wav_bytes:
                                cw_bytes, cw_cropped = _build_compact_demo_wav(full_wp)
                                ci_catalog_wav_bytes[wfn] = cw_bytes
                                ci_catalog_wav_cropped[wfn] = cw_cropped
                    if clean_emos:
                        is_rf = bool(pdata.get("royalty_free"))
                        raw_emo_labels = pdata.get("emotion_labels") or {}
                        clean_emo_labels = (
                            {
                                str(ek_l): dict(meta_l)
                                for ek_l, meta_l in raw_emo_labels.items()
                                if str(ek_l) in clean_emos and isinstance(meta_l, dict)
                            }
                            if isinstance(raw_emo_labels, dict)
                            else {}
                        )
                        ci_clean_tx = {
                            str(tk): str(tv)
                            for tk, tv in (pdata.get("transcripts") or {}).items()
                            if str(tk) in clean_emos
                            and tv
                            and not ci_catalog_wav_cropped.get(clean_emos[str(tk)], False)
                        }
                        prof_obj = {
                            "emotions": clean_emos,
                            "transcripts": ci_clean_tx,
                            "emotion_labels": clean_emo_labels,
                            "category": pdata.get("category", ""),
                            "royalty_free": is_rf,
                            "bundled_demo": True,
                        }
                        ci_catalog_profiles[pname] = prof_obj
                        if is_rf:
                            ci_demo_profiles[pname] = prof_obj
        except Exception:
            pass

    specs = [
        ("desktop", "ChaoStudio.exe", DESKTOP_PRODUCTION_ZIP_NAME, CUSTOMER_README_DESKTOP),
        ("web_lan", "ChaoStudio_WebLAN.exe", WEB_LAN_PRODUCTION_ZIP_NAME, CUSTOMER_README_WEB_LAN),
    ]

    built_files: List[Tuple[str, str, str, float]] = []
    with tempfile.TemporaryDirectory() as tmp_dir:
        for mode_clean, exe_name, zip_name, readme_txt in specs:
            exe_out = os.path.join(tmp_dir, exe_name)
            _compile_standalone_customer_exe(
                mode_clean=mode_clean,
                demo_profiles_out=ci_demo_profiles,
                out_exe_path=exe_out,
                bundled_wavs_bytes=ci_catalog_wav_bytes,
                catalog_profiles_out=ci_catalog_profiles,
                build_version=clean_ver,
                build_source="ci",
            )
            zip_out = os.path.join(out_dir, zip_name)
            with zipfile.ZipFile(zip_out, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
                zf.write(exe_out, arcname=f"{root_arc}/{exe_name}")
                zf.writestr(f"{root_arc}/README.md", readme_txt.encode("utf-8"))
                if mode_clean == "web_lan":
                    ci_api_md = build_api_integration_markdown(version_tag=clean_ver)
                    zf.writestr(f"{root_arc}/{API_INTEGRATION_MD_FILENAME}", ci_api_md.encode("utf-8"))

            with open(zip_out, "rb") as f:
                sha256_hex = hashlib.sha256(f.read()).hexdigest()
            size_kb = round(os.path.getsize(zip_out) / 1024.0, 1)
            built_files.append((mode_clean, zip_name, sha256_hex, size_kb))

    sums_path = os.path.join(out_dir, "SHA256SUMS.txt")
    with open(sums_path, "w", encoding="utf-8") as f:
        for _, zname, digest, _ in built_files:
            f.write(f"{digest}  {zname}\n")

    desk_info = built_files[0]
    web_info = built_files[1]
    notes_md = (
        f"## {BRAND_NAME} {clean_ver} — Bản Phát Hành Production Chính Thức Mới Nhất\n\n"
        f"Tải trực tiếp đúng bộ cài `.ZIP` Production mới nhất phù hợp với nhu cầu sử dụng ở mục **Assets** bên dưới:\n\n"
        f"| Gói Production tải về (Assets) | Phiên bản & Phạm vi sử dụng | Cách mở sử dụng |\n"
        f"| :--- | :--- | :--- |\n"
        f"| **`{desk_info[1]}`** (`{desk_info[3]} KB`) | **Bản Ứng Dụng Cá Nhân (Chỉ 1 Máy)** — Khóa bảo mật cục bộ trên 1 máy tính duy nhất | Giải nén & nhấp đúp **`ChaoStudio.exe`** (Lần đầu tự hiện giao diện cài đặt 0–100% 1 lần duy nhất rồi mở thẳng App) |\n"
        f"| **`{web_info[1]}`** (`{web_info[3]} KB`) | **Bản Web Phòng Thu & Bot API (Mạng LAN Đa Máy)** — Chia sẻ cho nhiều máy tính, điện thoại & tích hợp Bot REST API `/api/v1` | Giải nén & nhấp đúp **`ChaoStudio_WebLAN.exe`** trên máy chủ (kèm tài liệu **`API_INTEGRATION.md`**) |\n\n"
        f"### Mã kiểm tra toàn vẹn (SHA-256)\n"
        f"```text\n"
        f"{desk_info[2]}  {desk_info[1]}\n"
        f"{web_info[2]}  {web_info[1]}\n"
        f"```\n"
    )
    notes_path = os.path.join(out_dir, "RELEASE_NOTES.md")
    with open(notes_path, "w", encoding="utf-8") as f:
        f.write(notes_md)

    return {
        "version": clean_ver,
        "desktop_zip": os.path.join(out_dir, desk_info[1]),
        "web_lan_zip": os.path.join(out_dir, web_info[1]),
        "sha256_file": sums_path,
        "release_notes": notes_path,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=f"{BRAND_NAME} Commercial Binary Release Builder")
    parser.add_argument("--ci-release", action="store_true", help="Build encrypted .ZIP assets for GitHub Releases")
    parser.add_argument("--version", default="v3.0.0", help="Release version tag (e.g. v3.0.1)")
    parser.add_argument("--out-dir", default="release_assets", help="Output folder for GitHub Release assets")
    args = parser.parse_args()

    if args.ci_release:
        result = build_ci_release_assets(version_tag=args.version, out_dir=os.path.abspath(args.out_dir))
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        parser.print_help()
