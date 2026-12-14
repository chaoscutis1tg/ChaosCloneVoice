"""
================================================================================
MODULE: main.py (Khởi tạo Ứng dụng FastAPI & Máy chủ Thương mại ChaoStudio)
ĐÂY LÀ MODULE GÌ:
    Điểm lắp ghép cao nhất của hệ thống Backend thương mại ChaoStudio:
    1. Tắt hoàn toàn các cổng lộ cấu trúc kỹ thuật (`/docs`, `/redoc`, `/openapi.json`).
    2. Bắt lỗi toàn cục an toàn: Ghi nhật ký kỹ thuật xoay vòng vào `samples/.logs/`
       và chỉ trả thông báo Tiếng Việt thân thiện mang thương hiệu ChaoStudio về UI.
    3. Gắn Security Headers và phục vụ giao diện Production (`frontend/dist`)
       trên cùng 1 cổng duy nhất.
================================================================================
"""

import asyncio
import logging
from logging.handlers import RotatingFileHandler
import mimetypes
import os
import sys
import warnings

if sys.stdout is not None and hasattr(sys.stdout, "reconfigure"):
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
if sys.stderr is not None and hasattr(sys.stderr, "reconfigure"):
    try:
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

warnings.filterwarnings("ignore")

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles

from .config import (
    APP_VERSION,
    BRAND_NAME,
    DEFAULT_APP_PORT,
    FRONTEND_DIST_DIR,
    LOGS_DIR,
    get_deployment_mode,
)
from .engine import voice_engine
from .licensing import is_lan_sharing_allowed
from .network import (
    apply_cuda_cpu_fallback_guard,
    configure_lan_cors,
    ensure_multisubnet_firewall_rule,
)
from .bot_api import bot_router
from .routes import router as api_router

apply_cuda_cpu_fallback_guard()

# Thiết lập hệ thống ghi nhật ký xoay vòng nội bộ an toàn đa tiến trình trên Windows
os.makedirs(LOGS_DIR, exist_ok=True)


class _SafeRotatingFileHandler(RotatingFileHandler):
    def doRollover(self) -> None:
        try:
            super().doRollover()
        except OSError:
            # Bỏ qua êm nếu tiến trình khác trên Windows đang giữ file log trong khoảnh khắc xoay vòng
            pass


_log_mode_slug = "desktop" if get_deployment_mode() == "desktop" else "weblan"
_log_path = os.path.join(LOGS_DIR, f"chaostudio_{_log_mode_slug}.log")
prod_logger = logging.getLogger("chaostudio")
prod_logger.setLevel(logging.INFO)
if not prod_logger.handlers:
    try:
        _handler = _SafeRotatingFileHandler(
            _log_path, maxBytes=2 * 1024 * 1024, backupCount=3, encoding="utf-8", delay=True
        )
        _handler.setFormatter(logging.Formatter("%(asctime)s [%(levelname)s] %(message)s"))
        prod_logger.addHandler(_handler)
    except OSError:
        prod_logger.addHandler(logging.NullHandler())


def create_app() -> FastAPI:
    # Khóa hoàn toàn Swagger/OpenAPI công khai để bảo mật kiến trúc sản phẩm thương mại
    application = FastAPI(
        title=f"{BRAND_NAME} Commercial Edition",
        version=APP_VERSION,
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
    )

    configure_lan_cors(application)
    application.include_router(api_router)
    application.include_router(bot_router)

    @application.middleware("http")
    async def _security_headers_middleware(request: Request, call_next):
        # Chốt chặn tầng mạng: Bản Ứng Dụng (1 Máy) hoặc Key 1 Máy TUYỆT ĐỐI từ chối truy cập từ máy khác trong LAN
        client_ip = (request.client.host if request.client else "") or ""
        if client_ip not in ("127.0.0.1", "::1", "localhost", "") and not is_lan_sharing_allowed():
            return JSONResponse(
                status_code=403,
                content={
                    "detail": (
                        f"Bản Ứng Dụng {BRAND_NAME} chỉ cho phép sử dụng trực tiếp trên 1 máy tính duy nhất. "
                        "Vui lòng sử dụng Bản Web Mạng LAN để truy cập từ nhiều thiết bị."
                    )
                },
            )
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
        response.headers.setdefault("Referrer-Policy", "same-origin")
        return response

    @application.exception_handler(Exception)
    async def _global_exception_guard(request: Request, exc: Exception):
        if isinstance(exc, HTTPException):
            return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail})
        prod_logger.exception("Unhandled error on %s %s: %s", request.method, request.url.path, exc)
        return JSONResponse(
            status_code=500,
            content={
                "detail": f"Hệ thống {BRAND_NAME} gặp gián đoạn xử lý tạm thời. Vui lòng thử lại sau giây lát."
            },
        )

    @application.on_event("startup")
    async def _on_startup() -> None:
        # Khử sạch cảnh báo thừa WinError 10054 của Python 3.10 ProactorEventLoop trên Windows
        # khi trình duyệt ngắt sớm kết nối tải trước (<audio> preload / Range stream)
        try:
            loop = asyncio.get_running_loop()
            prev_handler = loop.get_exception_handler()

            def _quiet_windows_disconnect_handler(ev_loop, context):
                exc = context.get("exception")
                if isinstance(exc, ConnectionResetError) and getattr(exc, "winerror", None) == 10054:
                    return
                if isinstance(exc, OSError) and getattr(exc, "winerror", None) in (10053, 10054):
                    return
                if prev_handler is not None:
                    prev_handler(ev_loop, context)
                else:
                    ev_loop.default_exception_handler(context)

            loop.set_exception_handler(_quiet_windows_disconnect_handler)
        except Exception:
            pass

        if get_deployment_mode() != "desktop":
            ensure_multisubnet_firewall_rule(DEFAULT_APP_PORT)
        voice_engine.start_background_load()

    # Chế độ Thương mại Đóng gói Kín (In-Memory Encrypted Vault): Phục vụ giao diện trực tiếp từ RAM, không lưu file ra đĩa
    mem_assets = getattr(sys, "_chaos_mem_assets", None)
    if isinstance(mem_assets, dict) and "index.html" in mem_assets:
        _mime_map = {
            ".html": "text/html; charset=utf-8",
            ".js": "application/javascript; charset=utf-8",
            ".mjs": "application/javascript; charset=utf-8",
            ".css": "text/css; charset=utf-8",
            ".svg": "image/svg+xml",
            ".png": "image/png",
            ".ico": "image/x-icon",
            ".json": "application/json; charset=utf-8",
            ".woff2": "font/woff2",
            ".webp": "image/webp",
        }

        @application.get("/{full_path:path}", include_in_schema=False)
        async def serve_mem_spa(full_path: str):
            if full_path == "api" or full_path.startswith("api/"):
                raise HTTPException(status_code=404, detail="Không tìm thấy đường dẫn yêu cầu.")
            clean_key = full_path.strip("/").replace("\\", "/")
            if clean_key and clean_key in mem_assets:
                ext = os.path.splitext(clean_key)[1].lower()
                mtype = _mime_map.get(ext) or mimetypes.guess_type(clean_key)[0] or "application/octet-stream"
                hdrs = (
                    {"Cache-Control": "public, max-age=31536000, immutable"}
                    if clean_key.startswith("assets/")
                    else {"Cache-Control": "public, max-age=3600"}
                )
                return Response(content=mem_assets[clean_key], media_type=mtype, headers=hdrs)
            return Response(
                content=mem_assets["index.html"],
                media_type="text/html; charset=utf-8",
                headers={
                    "Cache-Control": "no-cache, no-store, must-revalidate",
                    "Pragma": "no-cache",
                    "Expires": "0",
                },
            )

        return application

    assets_dir = os.path.join(FRONTEND_DIST_DIR, "assets")
    index_html = os.path.join(FRONTEND_DIST_DIR, "index.html")

    if os.path.isdir(FRONTEND_DIST_DIR) and os.path.isfile(index_html):
        if os.path.isdir(assets_dir):
            application.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

        @application.get("/{full_path:path}", include_in_schema=False)
        async def serve_spa(full_path: str):
            if full_path == "api" or full_path.startswith("api/"):
                raise HTTPException(status_code=404, detail="Không tìm thấy đường dẫn yêu cầu.")
            if full_path:
                candidate = os.path.abspath(os.path.join(FRONTEND_DIST_DIR, full_path))
                if candidate.startswith(os.path.abspath(FRONTEND_DIST_DIR)) and os.path.isfile(candidate):
                    return FileResponse(candidate)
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
