"""
================================================================================
MODULE: packager.py (Trình Đóng Gói & Lưu Trữ 2 Bản Production: Bản App 1 Máy & Bản Web LAN)
ĐÂY LÀ MODULE GÌ:
    Công cụ dành riêng cho Chủ sở hữu phần mềm để xuất và lưu trực tiếp 2 dòng sản phẩm
    vào thư mục `production/` sẵn sàng gửi cho khách hàng:
    1. `production/Ban_Ung_Dung_1_May/ChaoStudio_Ban_Ung_Dung_1May.zip`:
       - Khách hàng giải nén và CHỈ CẦN NHẤP ĐÚP `ChaoStudio.exe` là sử dụng ngay (không có file `.bat`).
       - Lần đầu mở, `ChaoStudio.exe` tự hiển thị Giao diện Cài đặt Đồ họa (chỉ cài 1 lần duy nhất)
         rồi tự mở thẳng vào ứng dụng; các lần sau bấm là mở ngay tức thì.
       - Khóa cứng `edition_mode.json` (`deployment_mode: 'desktop'`): Chỉ hoạt động cục bộ `127.0.0.1`
         trên đúng 1 máy tính duy nhất, chặn & ẩn hoàn toàn mạng LAN.
    2. `production/Ban_Web_Mang_LAN/ChaoStudio_Ban_Web_Mang_LAN.zip`:
       - Chạy máy chủ Web trên trình duyệt qua `install.bat` & `start.bat` (không kèm `.exe`).
       - Mở kết nối đa dải mạng LAN cho phép nhiều máy tính & điện thoại cùng phòng thu sử dụng.
================================================================================
"""

import json
import os
import py_compile
import tempfile
import time
import zipfile
from typing import Dict, List, Optional, Tuple

from fastapi import HTTPException

from .config import (
    APP_ICON_FILE,
    BACKEND_DIR,
    BRAND_NAME,
    DESKTOP_EXE_FILE,
    FRONTEND_DIST_DIR,
    PRODUCTION_DESKTOP_DIR,
    PRODUCTION_WEB_LAN_DIR,
    PROJECT_ROOT,
    SAMPLES_DIR,
)
from .engine import voice_engine
from .licensing import get_vendor_contact, is_seller_machine
from .text_processor import DEFAULT_PRONUNCIATION_ENTRIES

CUSTOMER_README_DESKTOP = """# ChaoStudio — Bản Ứng Dụng Cá Nhân (Sử Dụng Trên 1 Máy Tính)

Cảm ơn bạn đã sử dụng **ChaoStudio** — ứng dụng nhân bản giọng nói Tiếng Việt, dựng hội thoại đa nhân vật và đồng bộ phụ đề `.SRT` hoạt động độc lập, bảo mật 100% trên máy tính của bạn.

---

## Cách Sử Dụng (Chỉ Cần Bấm `ChaoStudio.exe`)

1. Giải nén thư mục **ChaoStudio** ra ổ cứng máy tính (ví dụ: `D:\\ChaoStudio`).
2. Nhấp đúp trực tiếp vào ứng dụng **`ChaoStudio.exe`**:
   - **Lần mở đầu tiên (chỉ 1 lần duy nhất)**: Ứng dụng tự động hiển thị giao diện cài đặt & tối ưu phần cứng của máy, tự tạo biểu tượng **ChaoStudio** ngoài Màn hình chính (Desktop) rồi tự động mở thẳng vào ứng dụng.
   - **Từ lần mở thứ 2 trở đi**: Nhấp đúp biểu tượng **ChaoStudio** trên Desktop (hoặc `ChaoStudio.exe`) là mở thẳng Phòng Thu ngay lập tức.
3. **Kích hoạt hoặc Gia hạn Bản quyền**:
   - Bấm **Sao chép Mã máy** (`CS-XXXX-XXXX-XXXX`) trên màn hình ứng dụng gửi cho Admin để nhận **License Key (`CHAO1...`)**.
   - Dán License Key vào ô kích hoạt, tích xác nhận cam kết pháp lý và bấm **Kích Hoạt** để sử dụng.
   - *Lưu ý*: Đây là **Bản Ứng Dụng Cá Nhân (Chỉ 1 Máy)**; khi hết hạn gói cũ, toàn bộ Kho Giọng & dữ liệu vẫn giữ nguyên 100%, chỉ cần dán Key mới từ Admin là dùng tiếp ngay.
"""

CUSTOMER_README_WEB_LAN = """# ChaoStudio — Bản Web Phòng Thu (Chia Sẻ Nhiều Máy Qua Mạng LAN)

Cảm ơn bạn đã sử dụng **ChaoStudio (Bản Web Mạng LAN)** — hệ thống phòng thu nhân bản giọng nói Tiếng Việt, dựng hội thoại đa nhân vật và đồng bộ phụ đề `.SRT` cho phép **nhiều máy tính & điện thoại trong cùng mạng nội bộ (LAN / Wi-Fi)** truy cập sử dụng chung.

---

## 1. Cài đặt lần đầu trên Máy Chủ Phòng Thu (`install.bat`)

1. Giải nén thư mục **ChaoStudio** ra ổ cứng của máy chủ phòng thu (ví dụ: `D:\\ChaoStudio`).
2. Nhấp chuột phải vào file **`install.bat`** và chọn **Run as administrator** (chỉ chạy 1 lần đầu tiên) để cài đặt môi trường và tự động mở tường lửa mạng nội bộ (LAN).

---

## 2. Khởi động Máy Chủ Web & Chia sẻ Mạng LAN (`start.bat`)

1. Nhấp đúp vào **`start.bat`** để bật máy chủ Web (trình duyệt tự mở tại `http://localhost:5173`).
2. Kích hoạt hoặc Gia hạn Bản quyền (`Bản Web Mạng LAN`):
   - Sao chép **Mã Thiết Bị** (`CS-XXXX-XXXX-XXXX`) gửi cho Admin theo thông tin liên hệ trên màn hình để nhận Key gói **Bản Web Mạng LAN**.
   - Dán **License Key (`CHAO1...`)**, tích xác nhận cam kết pháp lý và bấm **Kích Hoạt**.
3. Mở trên các máy tính / điện thoại khác trong mạng LAN:
   - Vào mục **Cài đặt Hệ thống** -> sao chép đường dẫn mạng nội bộ (ví dụ `http://192.168.1.x:5173`) và mở trên trình duyệt của các máy khác trong văn phòng để dùng chung Kho Giọng & Từ điển phát âm.
"""


def get_production_packages_status() -> Dict[str, Dict]:
    """Đọc trạng thái hiện có của 2 gói `.ZIP` trong thư mục `production/`."""
    os.makedirs(PRODUCTION_DESKTOP_DIR, exist_ok=True)
    os.makedirs(PRODUCTION_WEB_LAN_DIR, exist_ok=True)

    desktop_zip = os.path.join(PRODUCTION_DESKTOP_DIR, f"{BRAND_NAME}_Ban_Ung_Dung_1May.zip")
    web_zip = os.path.join(PRODUCTION_WEB_LAN_DIR, f"{BRAND_NAME}_Ban_Web_Mang_LAN.zip")

    def _stat_zip(p: str, rel_folder: str) -> Dict:
        exists = os.path.isfile(p)
        return {
            "exists": exists,
            "filename": os.path.basename(p),
            "folder": rel_folder,
            "relative_path": f"{rel_folder}/{os.path.basename(p)}",
            "full_path": p,
            "size_kb": round(os.path.getsize(p) / 1024, 1) if exists else 0,
            "updated_at": time.strftime("%d/%m/%Y %H:%M", time.localtime(os.path.getmtime(p))) if exists else "",
        }

    return {
        "desktop": _stat_zip(desktop_zip, "production/Ban_Ung_Dung_1_May"),
        "web_lan": _stat_zip(web_zip, "production/Ban_Web_Mang_LAN"),
    }


def build_commercial_package_zip(
    selected_demo_profiles: Optional[List[str]] = None,
    package_mode: str = "desktop",
) -> Tuple[str, str]:
    """
    Đóng gói bản thương mại sạch (`.pyc` + `frontend/dist`) và lưu trực tiếp vào thư mục `production/`:
    - `package_mode == 'desktop'` -> `production/Ban_Ung_Dung_1_May/ChaoStudio_Ban_Ung_Dung_1May.zip`
      (Chỉ có `ChaoStudio.exe` tự cài giao diện đồ họa lần đầu, KHÔNG kèm `.bat`, khóa cứng 1 Máy).
    - `package_mode == 'web_lan'` -> `production/Ban_Web_Mang_LAN/ChaoStudio_Ban_Web_Mang_LAN.zip`
      (Kèm `install.bat` & `start.bat` phát Web mạng LAN đa máy, KHÔNG kèm `.exe`).
    """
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

    target_dir = PRODUCTION_DESKTOP_DIR if is_desktop_pkg else PRODUCTION_WEB_LAN_DIR
    os.makedirs(target_dir, exist_ok=True)
    for old_f in os.listdir(target_dir):
        if old_f.lower().endswith(".zip"):
            try:
                os.remove(os.path.join(target_dir, old_f))
            except OSError:
                pass

    mode_slug = "Ban_Ung_Dung_1May" if is_desktop_pkg else "Ban_Web_Mang_LAN"
    zip_filename = f"{BRAND_NAME}_{mode_slug}.zip"
    out_zip_path = os.path.join(target_dir, zip_filename)
    root_arc = BRAND_NAME

    backend_app_dir = os.path.join(BACKEND_DIR, "app")
    app_py_files = [
        fn
        for fn in sorted(os.listdir(backend_app_dir))
        if fn.endswith(".py") and (is_desktop_pkg or fn != "desktop_app.py")
    ]

    all_profiles = voice_engine.load_profiles()
    wanted_names = set(selected_demo_profiles or [])
    demo_profiles_out: Dict[str, Dict] = {}
    demo_wav_files: set[str] = set()

    for pname, pdata in all_profiles.items():
        if pname not in wanted_names or not isinstance(pdata, dict):
            continue
        clean_emotions: Dict[str, str] = {}
        for emo_k, wav_fn in (pdata.get("emotions") or {}).items():
            if wav_fn and os.path.isfile(os.path.join(SAMPLES_DIR, wav_fn)):
                clean_emotions[emo_k] = wav_fn
                demo_wav_files.add(wav_fn)
        if clean_emotions:
            demo_profiles_out[pname] = {
                "emotions": clean_emotions,
                "transcripts": dict(pdata.get("transcripts") or {}),
                "category": pdata.get("category", ""),
            }

    readme_text = CUSTOMER_README_DESKTOP if is_desktop_pkg else CUSTOMER_README_WEB_LAN

    tmp_zip_path = f"{out_zip_path}.tmp"
    with tempfile.TemporaryDirectory() as tmp_compile_dir:
        with zipfile.ZipFile(tmp_zip_path, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
            # 1. Phân tách triệt để cách khởi chạy 2 phiên bản:
            #    - Bản App 1 Máy: CHỈ có `ChaoStudio.exe` (tự cài đặt bằng giao diện đồ họa lần đầu, không kèm .bat).
            #    - Bản Web Mạng LAN: Kèm `install.bat` & `start.bat` để chạy máy chủ Web nội bộ (không kèm .exe).
            if is_desktop_pkg:
                if not os.path.isfile(DESKTOP_EXE_FILE):
                    raise HTTPException(
                        status_code=400,
                        detail="Chưa tìm thấy file ChaoStudio.exe để đóng gói Bản Ứng Dụng.",
                    )
                zf.write(DESKTOP_EXE_FILE, arcname=f"{root_arc}/ChaoStudio.exe")
            else:
                for root_script in ("install.bat", "start.bat"):
                    src_script = os.path.join(PROJECT_ROOT, root_script)
                    if os.path.isfile(src_script):
                        zf.write(src_script, arcname=f"{root_arc}/{root_script}")

            zf.writestr(f"{root_arc}/README.md", readme_text.encode("utf-8"))

            if os.path.isfile(APP_ICON_FILE):
                zf.write(APP_ICON_FILE, arcname=f"{root_arc}/backend-omni/app/assets/chaostudio.ico")

            # Ghi file khóa chế độ phiên bản cố định (`desktop` = 1 máy | `web_lan` = mạng LAN)
            zf.writestr(
                f"{root_arc}/backend-omni/app/edition_mode.json",
                json.dumps({"deployment_mode": mode_clean}, indent=2).encode("utf-8"),
            )

            # 2. Danh sách thư viện Backend + Entrypoint main_omni.pyc & Package app/*.pyc (KHÔNG kèm .py)
            req_txt = os.path.join(BACKEND_DIR, "requirements.txt")
            if os.path.isfile(req_txt):
                zf.write(req_txt, arcname=f"{root_arc}/backend-omni/requirements.txt")

            entry_src = os.path.join(BACKEND_DIR, "main_omni.py")
            entry_pyc = os.path.join(tmp_compile_dir, "main_omni.pyc")
            py_compile.compile(
                entry_src,
                cfile=entry_pyc,
                dfile="main_omni.py",
                doraise=True,
                optimize=2,
            )
            zf.write(entry_pyc, arcname=f"{root_arc}/backend-omni/main_omni.pyc")

            for fn in app_py_files:
                src_py = os.path.join(backend_app_dir, fn)
                stem = fn[:-3]
                compiled_pyc = os.path.join(tmp_compile_dir, f"{stem}.pyc")
                py_compile.compile(
                    src_py,
                    cfile=compiled_pyc,
                    dfile=f"app/{fn}",
                    doraise=True,
                    optimize=2,
                )
                zf.write(compiled_pyc, arcname=f"{root_arc}/backend-omni/app/{stem}.pyc")

            # 3. Giao diện Web đã biên dịch tĩnh `frontend/dist`
            for walk_root, _, files in os.walk(FRONTEND_DIST_DIR):
                for fn in files:
                    full_p = os.path.join(walk_root, fn)
                    rel_p = os.path.relpath(full_p, FRONTEND_DIST_DIR).replace("\\", "/")
                    zf.write(full_p, arcname=f"{root_arc}/frontend/dist/{rel_p}")

            # 4. Kho giọng Demo hợp pháp + Từ điển phát âm + Thông tin liên hệ Admin
            zf.writestr(
                f"{root_arc}/samples/profiles.json",
                json.dumps(demo_profiles_out, ensure_ascii=False, indent=2).encode("utf-8"),
            )
            zf.writestr(
                f"{root_arc}/samples/pronunciation_dict.json",
                json.dumps({"entries": DEFAULT_PRONUNCIATION_ENTRIES}, ensure_ascii=False, indent=2).encode("utf-8"),
            )
            zf.writestr(
                f"{root_arc}/samples/vendor_contact.json",
                json.dumps(get_vendor_contact(), ensure_ascii=False, indent=2).encode("utf-8"),
            )
            for wav_fn in sorted(demo_wav_files):
                zf.write(
                    os.path.join(SAMPLES_DIR, wav_fn),
                    arcname=f"{root_arc}/samples/{wav_fn}",
                )

        os.replace(tmp_zip_path, out_zip_path)

    return out_zip_path, zip_filename


def build_both_production_packages(
    selected_demo_profiles: Optional[List[str]] = None,
) -> Dict[str, Dict]:
    """Đóng gói và lưu đồng thời cả 2 bản (`Bản App 1 Máy` & `Bản Web Mạng LAN`) vào thư mục `production/`."""
    build_commercial_package_zip(selected_demo_profiles=selected_demo_profiles, package_mode="desktop")
    build_commercial_package_zip(selected_demo_profiles=selected_demo_profiles, package_mode="web_lan")
    return get_production_packages_status()
