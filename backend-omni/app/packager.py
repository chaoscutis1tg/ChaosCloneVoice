"""
================================================================================
MODULE: packager.py (Trình Đóng Gói 2 Phiên Bản Thương Mại: Bản App 1 Máy & Bản Web LAN)
ĐÂY LÀ MODULE GÌ:
    Công cụ dành riêng cho Chủ sở hữu phần mềm để xuất riêng biệt 2 dòng sản phẩm:
    1. `Bản Ứng Dụng (Chỉ 1 Máy)` (`package_mode = 'desktop'`):
       - Kèm ứng dụng cửa sổ riêng `ChaoStudio.exe` + biểu tượng `chaostudio.ico`.
       - Khóa cứng `edition_mode.json` (`deployment_mode: 'desktop'`): Chỉ hoạt động cục bộ
         `127.0.0.1` trên đúng 1 máy tính duy nhất, không phát mạng LAN cho máy khác.
    2. `Bản Web Mạng LAN (Đa Máy Nội Bộ)` (`package_mode = 'web_lan'`):
       - Chạy trên trình duyệt Web qua `start.bat` (`deployment_mode: 'web_lan'`, không kèm `.exe`).
       - Mở kết nối đa dải mạng LAN cho phép cả phòng thu / văn phòng cùng truy cập sử dụng.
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
    EXPORTS_DIR,
    FRONTEND_DIST_DIR,
    PROJECT_ROOT,
    SAMPLES_DIR,
)
from .engine import voice_engine
from .licensing import get_vendor_contact, is_seller_machine
from .text_processor import DEFAULT_PRONUNCIATION_ENTRIES

CUSTOMER_README_DESKTOP = """# ChaoStudio — Bản Ứng Dụng Cá Nhân (Sử Dụng Trên 1 Máy Tính)

Cảm ơn bạn đã sử dụng **ChaoStudio (Bản Ứng Dụng Desktop)** — phần mềm nhân bản giọng nói Tiếng Việt, dựng hội thoại đa nhân vật và đồng bộ phụ đề `.SRT` hoạt động độc lập, bảo mật 100% trên máy tính của bạn.

---

## 1. Cài đặt môi trường lần đầu (`install.bat`)

1. Giải nén thư mục **ChaoStudio** ra ổ cứng máy tính (ví dụ: `D:\\ChaoStudio`).
2. Nhấp chuột phải vào file **`install.bat`** và chọn **Run as administrator**.
3. Sau khi hoàn tất, biểu tượng ứng dụng **ChaoStudio** sẽ tự động xuất hiện trên Màn hình chính (Desktop).

---

## 2. Mở Ứng Dụng & Kích Hoạt / Gia Hạn Bản Quyền (`ChaoStudio.exe`)

1. Nhấp đúp vào biểu tượng **`ChaoStudio`** trên Desktop (hoặc file **`ChaoStudio.exe`** trong thư mục) để mở cửa sổ ứng dụng độc lập.
2. **Lưu ý phiên bản**: Đây là **Bản Ứng Dụng Cá Nhân (Chỉ 1 Máy)**, hoạt động riêng biệt trên máy tính này (không chia sẻ qua mạng LAN).
3. Mở khóa hoặc Gia hạn License Key:
   - Bấm nút **Sao chép Mã máy** (`CS-XXXX-XXXX-XXXX`) và gửi cho Admin theo thông tin liên hệ trên màn hình.
   - Dán **License Key (`CHAO1...`)** Admin cấp vào ô kích hoạt, tích xác nhận cam kết pháp lý và bấm **Kích Hoạt** để sử dụng.
   - Khi hết hạn gói cũ: Toàn bộ Kho Giọng & dữ liệu vẫn được giữ nguyên 100%; chỉ cần liên hệ Admin nhận Key mới và dán vào là dùng tiếp ngay.
"""

CUSTOMER_README_WEB_LAN = """# ChaoStudio — Bản Web Phòng Thu (Chia Sẻ Nhiều Máy Qua Mạng LAN)

Cảm ơn bạn đã sử dụng **ChaoStudio (Bản Web Mạng LAN)** — hệ thống phòng thu nhân bản giọng nói Tiếng Việt, dựng hội thoại đa nhân vật và đồng bộ phụ đề `.SRT` cho phép **nhiều máy tính & điện thoại trong cùng mạng nội bộ (LAN / Wi-Fi)** truy cập sử dụng chung.

---

## 1. Cài đặt lần đầu trên Máy Chủ Phòng Thu (`install.bat`)

1. Giải nén thư mục **ChaoStudio** ra ổ cứng của máy chủ phòng thu (ví dụ: `D:\\ChaoStudio`).
2. Nhấp chuột phải vào file **`install.bat`** và chọn **Run as administrator** để cài đặt môi trường và tự động mở tường lửa mạng nội bộ (LAN).

---

## 2. Khởi động Máy Chủ Web & Chia sẻ Mạng LAN (`start.bat`)

1. Nhấp đúp vào **`start.bat`** để bật máy chủ Web (trình duyệt tự mở tại `http://localhost:5173`).
2. Kích hoạt hoặc Gia hạn Bản quyền (`Bản Web Mạng LAN`):
   - Sao chép **Mã Thiết Bị** (`CS-XXXX-XXXX-XXXX`) gửi cho Admin theo thông tin liên hệ trên màn hình để nhận Key gói **Bản Web Mạng LAN**.
   - Dán **License Key (`CHAO1...`)**, tích xác nhận cam kết pháp lý và bấm **Kích Hoạt**.
3. Mở trên các máy tính / điện thoại khác trong mạng LAN:
   - Vào mục **Cài đặt Hệ thống** -> sao chép đường dẫn mạng nội bộ (ví dụ `http://192.168.1.x:5173`) và mở trên trình duyệt của các máy khác trong văn phòng để dùng chung Kho Giọng & Từ điển phát âm.
"""


def build_commercial_package_zip(
    selected_demo_profiles: Optional[List[str]] = None,
    package_mode: str = "desktop",
) -> Tuple[str, str]:
    """
    Đóng gói bản thương mại sạch (`.pyc` + `frontend/dist`) theo đúng dòng sản phẩm:
    - `package_mode == 'desktop'` : Bản Ứng Dụng Cá Nhân (Chỉ 1 Máy, có `ChaoStudio.exe`, khóa LAN).
    - `package_mode == 'web_lan'` : Bản Web Mạng LAN (Đa máy nội bộ qua trình duyệt, không kèm `.exe`).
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

    os.makedirs(EXPORTS_DIR, exist_ok=True)
    for old_f in os.listdir(EXPORTS_DIR):
        if old_f.lower().endswith(".zip"):
            try:
                os.remove(os.path.join(EXPORTS_DIR, old_f))
            except OSError:
                pass

    stamp = time.strftime("%Y%m%d_%H%M")
    mode_slug = "Ban_Ung_Dung_1May" if is_desktop_pkg else "Ban_Web_Mang_LAN"
    zip_filename = f"{BRAND_NAME}_{mode_slug}_{stamp}.zip"
    out_zip_path = os.path.join(EXPORTS_DIR, zip_filename)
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

    with tempfile.TemporaryDirectory() as tmp_compile_dir:
        with zipfile.ZipFile(out_zip_path, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
            # 1. File thực thi (chỉ Bản Ứng Dụng 1 Máy mới có ChaoStudio.exe), 2 script .bat & README riêng
            if is_desktop_pkg and os.path.isfile(DESKTOP_EXE_FILE):
                zf.write(DESKTOP_EXE_FILE, arcname=f"{root_arc}/ChaoStudio.exe")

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

    return out_zip_path, zip_filename
