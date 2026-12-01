"""
================================================================================
MODULE: main.py (Khởi tạo Ứng dụng FastAPI & Máy chủ Giao diện Production SPA)
ĐÂY LÀ MODULE GÌ:
    Điểm lắp ghép cao nhất của hệ thống Backend:
    1. Cấu hình chuẩn hóa UTF-8, khóa an toàn CUDA/CPU và mạng LAN CORS/PNA.
    2. Gắn toàn bộ REST API Router (`/api/*`).
    3. Tự động phục vụ bản build giao diện Production (`frontend/dist`) ngay trên
       cùng một máy chủ và cùng một cổng duy nhất — giúp người dùng chỉ cần chạy
       1 cửa sổ duy nhất từ `start.bat`, mở LAN cực nhanh không cần chạy Node dev server.

HƯỚNG PHÁT TRIỂN TIẾP:
    - Đăng ký thêm WebSocket endpoint (`/ws/progress`) nếu muốn đẩy phần trăm tiến độ
      từng bước giải mã (diffusion steps) theo thời gian thực lên giao diện.
================================================================================
"""

import os
import sys
import warnings

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

warnings.filterwarnings("ignore")

from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from .config import DEFAULT_APP_PORT, FRONTEND_DIST_DIR
from .engine import voice_engine
from .network import (
    apply_cuda_cpu_fallback_guard,
    configure_lan_cors,
    ensure_multisubnet_firewall_rule,
)
from .routes import router as api_router

apply_cuda_cpu_fallback_guard()


def create_app() -> FastAPI:
    application = FastAPI(
        title="Chaos Studio - AI Voice Cloning & Acoustic Analyzer",
        version="2.5.0",
    )

    configure_lan_cors(application)
    application.include_router(api_router)

    @application.on_event("startup")
    def _on_startup() -> None:
        # Đảm bảo tường lửa đa dải mạng được mở 1 lần duy nhất lúc khởi động và nạp AI ở luồng nền
        ensure_multisubnet_firewall_rule(DEFAULT_APP_PORT)
        voice_engine.start_background_load()

    # Phục vụ giao diện tĩnh bản Production nếu thư mục `frontend/dist` đã được build
    assets_dir = os.path.join(FRONTEND_DIST_DIR, "assets")
    index_html = os.path.join(FRONTEND_DIST_DIR, "index.html")

    if os.path.isdir(FRONTEND_DIST_DIR) and os.path.isfile(index_html):
        if os.path.isdir(assets_dir):
            application.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

        @application.get("/{full_path:path}", include_in_schema=False)
        async def serve_spa(full_path: str):
            if full_path == "api" or full_path.startswith("api/"):
                from fastapi import HTTPException

                raise HTTPException(status_code=404, detail="API endpoint not found")
            # Phục vụ các file tĩnh ở gốc dist (favicon.svg, icons.svg...) nếu tồn tại
            if full_path:
                candidate = os.path.abspath(os.path.join(FRONTEND_DIST_DIR, full_path))
                if candidate.startswith(os.path.abspath(FRONTEND_DIST_DIR)) and os.path.isfile(candidate):
                    return FileResponse(candidate)
            # Mọi đường dẫn điều hướng React Router trả về index.html (luôn lấy bản mới nhất không lưu cache cũ)
            return FileResponse(
                index_html,
                headers={
                    "Cache-Control": "no-cache, no-store, must-revalidate",
                    "Pragma": "no-cache",
                    "Expires": "0",
                },
            )

    return application


app = create_app()

