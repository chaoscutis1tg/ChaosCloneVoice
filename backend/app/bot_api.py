"""
================================================================================
MODULE: bot_api.py (Cổng Tích Hợp Bot & Tự Động Hóa REST API v1 — Bản Web LAN)
ĐÂY LÀ MODULE GÌ:
    Cung cấp hệ thống REST API `/api/v1/*` chuẩn hóa, thân thiện cho các Bot tự động
    (Telegram, Discord, Zalo, AI Agent, n8n, Make.com, Python/Node.js Auto-Video)
    kết nối qua mạng nội bộ vào máy chủ **ChaoStudio Bản Web Mạng LAN**:
    - Mặc định gọi tự do trong mạng LAN (không yêu cầu API Key), tự động mở theo hạn
      của License Key Bản Web (`CHAO1-WEB...`) đang kích hoạt trên máy chủ.
    - Hỗ trợ tùy chọn bật Mã khóa nội bộ (`LAN Access Token`) cho mạng Wi-Fi dùng chung.
    - Tích hợp Bộ nhớ đệm câu thoại thông minh (`Smart TTS Cache`), Webhook trả kết quả
      tự động cho kịch bản dài và Nhật ký theo dõi hoạt động thời gian thực.
    - Khóa cứng hoàn toàn trên Bản Ứng Dụng Cá Nhân 1 Máy (`ChaoStudio.exe`).
================================================================================
"""

import base64
from collections import deque
import hashlib
import hmac
import json
import os
import re
import secrets
import shutil
import tempfile
import threading
import time
import uuid
from typing import Any, Deque, Dict, List, Optional
from urllib.parse import quote

import torch
from fastapi import APIRouter, Body, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel, Field

from .api_docs_generator import API_INTEGRATION_MD_FILENAME, build_api_integration_markdown
from .audio_analyzer import analyze_audio_signal
from .audio_dsp import encode_audio_bytes, load_mono_waveform
from .config import (
    APP_BUILD_TAG,
    BOT_API_CONFIG_FILE,
    BOT_TTS_CACHE_DIR,
    BRAND_NAME,
    DEFAULT_APP_PORT,
    EMOTION_PROFILES,
    MAX_BOT_TTS_CACHE_ITEMS,
    MAX_TRANSCRIBE_UPLOAD_BYTES,
    OUTPUT_SAMPLE_RATE,
    SUPPORTED_LANGUAGES,
    TARGET_LUFS,
    VOICE_FX_PRESETS,
    VOICE_STYLE_PRESETS,
    get_deployment_mode,
)
from .content_filter import enforce_and_filter_script_before_synthesis
from .engine import voice_engine
from .job_manager import job_manager
from .licensing import (
    check_and_consume_license_quota,
    filter_profiles_by_license,
    get_legal_consent_status,
    get_license_status,
    is_lan_sharing_allowed,
    is_voice_permitted_by_license,
    require_feature_access,
)
from .network import get_lan_ipv4_list
from .text_processor import resolve_profile_emotion_key
from .updater import get_running_build_info

bot_router = APIRouter(prefix="/api/v1", tags=["ChaoStudio Bot Integration API v1"])

_BOT_STATE_LOCK = threading.RLock()
_RECENT_API_LOGS: Deque[Dict[str, Any]] = deque(maxlen=40)
_BOT_STATS: Dict[str, Any] = {
    "day_key": time.strftime("%Y-%m-%d"),
    "total_calls": 0,
    "today_calls": 0,
    "cache_hits": 0,
    "error_calls": 0,
    "in_flight_calls": 0,
}


def load_bot_api_config() -> Dict[str, Any]:
    """Đọc cấu hình bảo vệ LAN Token của cổng Bot API (mặc định tắt để gọi tự do trong mạng LAN)."""
    with _BOT_STATE_LOCK:
        cfg: Dict[str, Any] = {}
        if os.path.isfile(BOT_API_CONFIG_FILE):
            try:
                with open(BOT_API_CONFIG_FILE, "r", encoding="utf-8") as f:
                    loaded = json.load(f)
                if isinstance(loaded, dict):
                    cfg = loaded
            except Exception:
                cfg = {}

        token = str(cfg.get("lan_access_token") or "").strip()
        if len(token) < 12:
            token = f"chao_lan_{secrets.token_hex(12)}"
            cfg["lan_access_token"] = token
            cfg.setdefault("lan_token_enabled", False)
            _write_bot_api_config_unlocked(cfg)

        return {
            "lan_token_enabled": bool(cfg.get("lan_token_enabled", False)),
            "lan_access_token": token,
        }


def _write_bot_api_config_unlocked(cfg: Dict[str, Any]) -> None:
    os.makedirs(os.path.dirname(BOT_API_CONFIG_FILE), exist_ok=True)
    tmp = f"{BOT_API_CONFIG_FILE}.tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(
            {
                "lan_token_enabled": bool(cfg.get("lan_token_enabled", False)),
                "lan_access_token": str(cfg.get("lan_access_token") or ""),
            },
            f,
            ensure_ascii=False,
            indent=2,
        )
    os.replace(tmp, BOT_API_CONFIG_FILE)


def save_bot_api_config(
    lan_token_enabled: Optional[bool] = None,
    regenerate_token: bool = False,
) -> Dict[str, Any]:
    """Cập nhật bật/tắt hoặc tạo lại Mã khóa nội bộ (LAN Access Token)."""
    with _BOT_STATE_LOCK:
        cur = load_bot_api_config()
        if lan_token_enabled is not None:
            cur["lan_token_enabled"] = bool(lan_token_enabled)
        if regenerate_token or not cur.get("lan_access_token"):
            cur["lan_access_token"] = f"chao_lan_{secrets.token_hex(12)}"
        _write_bot_api_config_unlocked(cur)
        return dict(cur)


def _record_bot_api_event(
    client_ip: str,
    endpoint: str,
    voice: str = "",
    chars: int = 0,
    latency_ms: int = 0,
    cached: bool = False,
    status: str = "ok",
) -> None:
    now_local = time.localtime()
    day_now = time.strftime("%Y-%m-%d", now_local)
    time_vn = time.strftime("%H:%M:%S", now_local)
    with _BOT_STATE_LOCK:
        if _BOT_STATS["day_key"] != day_now:
            _BOT_STATS["day_key"] = day_now
            _BOT_STATS["today_calls"] = 0
        _BOT_STATS["total_calls"] += 1
        _BOT_STATS["today_calls"] += 1
        if cached:
            _BOT_STATS["cache_hits"] += 1
        if status != "ok":
            _BOT_STATS["error_calls"] += 1

        _RECENT_API_LOGS.appendleft(
            {
                "id": uuid.uuid4().hex[:8],
                "time_vn": time_vn,
                "client_ip": client_ip or "127.0.0.1",
                "endpoint": endpoint,
                "voice": voice,
                "chars": int(chars),
                "latency_ms": max(0, int(latency_ms)),
                "cached": bool(cached),
                "status": status,
            }
        )


def _get_bot_cache_disk_stats() -> Dict[str, Any]:
    if not os.path.isdir(BOT_TTS_CACHE_DIR):
        return {"cached_items": 0, "cached_size_mb": 0.0}
    cnt = 0
    total_bytes = 0
    try:
        for fn in os.listdir(BOT_TTS_CACHE_DIR):
            fp = os.path.join(BOT_TTS_CACHE_DIR, fn)
            if os.path.isfile(fp):
                total_bytes += os.path.getsize(fp)
                if fn.endswith(".json"):
                    cnt += 1
    except OSError:
        pass
    return {
        "cached_items": cnt,
        "cached_size_mb": round(total_bytes / (1024.0 * 1024.0), 2),
    }


def clear_bot_tts_cache() -> Dict[str, Any]:
    """Xóa toàn bộ bộ nhớ đệm câu thoại của cổng Bot API."""
    with _BOT_STATE_LOCK:
        if os.path.isdir(BOT_TTS_CACHE_DIR):
            shutil.rmtree(BOT_TTS_CACHE_DIR, ignore_errors=True)
        os.makedirs(BOT_TTS_CACHE_DIR, exist_ok=True)
    return {"success": True, **_get_bot_cache_disk_stats()}


def get_bot_api_monitor_snapshot() -> Dict[str, Any]:
    """Lấy số liệu trực tiếp về lưu lượng Bot API, hàng đợi GPU, bộ nhớ đệm và cấu hình LAN Token."""
    q_stats = voice_engine.get_inference_queue_stats()
    cache_disk = _get_bot_cache_disk_stats()
    cfg = load_bot_api_config()
    with _BOT_STATE_LOCK:
        day_now = time.strftime("%Y-%m-%d")
        today_calls = _BOT_STATS["today_calls"] if _BOT_STATS["day_key"] == day_now else 0
        return {
            "total_calls": int(_BOT_STATS["total_calls"]),
            "today_calls": int(today_calls),
            "cache_hits": int(_BOT_STATS["cache_hits"]),
            "error_calls": int(_BOT_STATS["error_calls"]),
            "in_flight_calls": int(_BOT_STATS["in_flight_calls"]),
            "waiting_inferences": q_stats["waiting_inferences"],
            "max_waiters": q_stats["max_waiters"],
            "queued_jobs": job_manager.get_queue_depth(),
            **cache_disk,
            "config": cfg,
            "recent_logs": list(_RECENT_API_LOGS)[:20],
        }


def _lookup_bot_tts_cache(cache_key: str, ext: str) -> Optional[tuple[bytes, Dict[str, Any]]]:
    meta_path = os.path.join(BOT_TTS_CACHE_DIR, f"{cache_key}.json")
    bin_path = os.path.join(BOT_TTS_CACHE_DIR, f"{cache_key}.{ext}")
    if not (os.path.isfile(meta_path) and os.path.isfile(bin_path)):
        return None
    try:
        with open(meta_path, "r", encoding="utf-8") as mf:
            meta = json.load(mf)
        with open(bin_path, "rb") as bf:
            audio_bytes = bf.read()
        now = time.time()
        try:
            os.utime(meta_path, (now, now))
            os.utime(bin_path, (now, now))
        except OSError:
            pass
        if audio_bytes and isinstance(meta, dict):
            return audio_bytes, meta
    except Exception:
        pass
    return None


def _store_bot_tts_cache(cache_key: str, ext: str, audio_bytes: bytes, meta: Dict[str, Any]) -> None:
    if not audio_bytes or len(audio_bytes) > 12 * 1024 * 1024:
        return
    try:
        os.makedirs(BOT_TTS_CACHE_DIR, exist_ok=True)
        meta_path = os.path.join(BOT_TTS_CACHE_DIR, f"{cache_key}.json")
        bin_path = os.path.join(BOT_TTS_CACHE_DIR, f"{cache_key}.{ext}")
        with open(f"{bin_path}.tmp", "wb") as bf:
            bf.write(audio_bytes)
        os.replace(f"{bin_path}.tmp", bin_path)
        with open(f"{meta_path}.tmp", "w", encoding="utf-8") as mf:
            json.dump(meta, mf, ensure_ascii=False)
        os.replace(f"{meta_path}.tmp", meta_path)

        # Giới hạn LRU tối đa MAX_BOT_TTS_CACHE_ITEMS mục để không tốn ổ cứng
        meta_files = []
        for fn in os.listdir(BOT_TTS_CACHE_DIR):
            if fn.endswith(".json"):
                fp = os.path.join(BOT_TTS_CACHE_DIR, fn)
                try:
                    meta_files.append((os.stat(fp).st_mtime, fn[:-5]))
                except OSError:
                    pass
        if len(meta_files) > MAX_BOT_TTS_CACHE_ITEMS:
            meta_files.sort(key=lambda x: x[0])
            for _, old_stem in meta_files[: len(meta_files) - MAX_BOT_TTS_CACHE_ITEMS]:
                for cand_ext in ("json", "mp3", "wav"):
                    cand_p = os.path.join(BOT_TTS_CACHE_DIR, f"{old_stem}.{cand_ext}")
                    try:
                        if os.path.isfile(cand_p):
                            os.remove(cand_p)
                    except OSError:
                        pass
    except Exception:
        pass


class BotTtsRequestPayload(BaseModel):
    text: str = Field(..., description="Nội dung văn bản hoặc lời thoại cần tổng hợp giọng nói")
    voice: Optional[str] = Field(None, description="Tên nhân vật trong /api/v1/voices (bỏ trống sẽ dùng giọng mặc định)")
    emotion: str = Field("normal", description="Sắc thái diễn xuất: normal, happy, sad, angry, crying, surprised, whisper")
    language: str = Field("vi", description="Ngôn ngữ đầu ra: vi, en, zh, ja")
    speed: float = Field(1.0, ge=0.5, le=2.0, description="Tốc độ đọc (0.5 đến 2.0)")
    format: str = Field("mp3", description="Định dạng âm thanh trả về: mp3 hoặc wav")
    response_type: str = Field("audio", description="'audio' (trả file nhị phân trực tiếp) hoặc 'base64' / 'json'")
    voice_fx: str = Field("clean", description="Không gian âm thanh phòng thu")
    temperature: float = Field(0.30, ge=0.05, le=1.2)
    guidance_scale: float = Field(2.45, ge=1.0, le=5.0)
    normalize_numbers: bool = True
    normalize_lufs: bool = True
    target_lufs: float = Field(TARGET_LUFS, ge=-24.0, le=-11.0, description="Chuẩn độ lớn: -14 (TikTok), -16 (YouTube/Podcast), -18 (Sách nói)")
    pause_scale: float = Field(1.0, ge=0.45, le=2.2, description="Hệ số độ dài nhịp nghỉ dấu câu (0.7 nhanh, 1.0 chuẩn, 1.35 chậm)")
    timbre_match: bool = False
    preset_id: str = Field("similarity", description="'similarity' (Giống mẫu gốc nhất - mặc định) hoặc 'natural' (Diễn cảm linh hoạt)")
    denoise: bool = True
    seed: Optional[int] = 42
    use_cache: bool = Field(True, description="Sử dụng bộ nhớ đệm thông minh cho câu thoại trùng lặp")


class BotJobCreatePayload(BaseModel):
    text: str = Field(..., description="Kịch bản đơn, nhiều dòng, Hội thoại Đa vai [Vai]: ... hoặc nội dung .SRT")
    mode: str = Field("auto", description="'auto', 'single', 'batch', 'dialogue', hoặc 'srt'")
    voice: Optional[str] = Field(None, description="Tên giọng mặc định (cho các câu không gắn thẻ [Tên Vai]:)")
    emotion: str = "normal"
    language: str = "vi"
    speed: float = Field(1.0, ge=0.5, le=2.0)
    dialogue_gap_sec: float = Field(0.38, ge=0.0, le=5.0)
    pause_scale: float = Field(1.0, ge=0.45, le=2.2)
    voice_fx: str = "clean"
    preset_id: str = "similarity"
    temperature: float = Field(0.30, ge=0.05, le=1.2)
    guidance_scale: float = Field(2.45, ge=1.0, le=5.0)
    normalize_numbers: bool = True
    normalize_lufs: bool = True
    target_lufs: float = Field(TARGET_LUFS, ge=-24.0, le=-11.0)
    timbre_match: bool = False
    denoise: bool = True
    seed: int = 42
    wait: bool = Field(False, description="Nếu true, chờ tạo xong rồi trả luôn toàn bộ link tải trong 1 lệnh")
    timeout_sec: int = Field(300, ge=5, le=1800, description="Thời gian chờ tối đa khi wait=true (giây)")
    webhook_url: Optional[str] = Field(None, description="URL nhận HTTP POST tự động ngay khi tạo xong kịch bản dài")
    webhook_secret: Optional[str] = Field(None, description="Khóa bí mật ký HMAC-SHA256 vào header X-ChaoStudio-Signature")


class BotJobResumePayload(BaseModel):
    only_failed: bool = Field(False, description="True = chỉ tạo lại các câu lỗi; False = tiếp tục toàn bộ câu chưa hoàn tất")


def _resolve_server_base_url(request: Request) -> str:
    host_hdr = (request.headers.get("host") or "").strip()
    port = DEFAULT_APP_PORT
    if ":" in host_hdr:
        try:
            port = int(host_hdr.rsplit(":", 1)[1])
        except ValueError:
            port = DEFAULT_APP_PORT

    lan_ips = get_lan_ipv4_list()
    if host_hdr and not host_hdr.startswith(("127.0.0.1", "localhost", "[::1]")):
        scheme = request.url.scheme or "http"
        return f"{scheme}://{host_hdr}"
    if lan_ips:
        return f"http://{lan_ips[0]}:{port}"
    return f"http://localhost:{port}"


def _extract_request_lan_token(request: Optional[Request]) -> str:
    if request is None:
        return ""
    hdr_tok = (request.headers.get("x-lan-token") or "").strip()
    if hdr_tok:
        return hdr_tok
    auth = (request.headers.get("authorization") or "").strip()
    if auth.lower().startswith("bearer "):
        return auth[7:].strip()
    q_tok = (request.query_params.get("token") or "").strip()
    return q_tok


def _require_web_lan_bot_access(request: Optional[Request] = None) -> Dict[str, Any]:
    """
    Kiểm tra điều kiện mở cổng Bot API (`/api/v1/*`):
    1. Chỉ hoạt động trên Bản Web Mạng LAN (`deployment_mode != 'desktop'`).
    2. Máy chủ Bản Web đang có License Key `CHAO1-WEB...` hợp lệ còn thời hạn và đã xác nhận Điều khoản.
    3. Mặc định gọi tự do trong mạng LAN; nếu chủ máy chủ bật `lan_token_enabled`, kiểm tra `X-LAN-Token` / `Bearer`.
    """
    if get_deployment_mode() == "desktop":
        raise HTTPException(
            status_code=403,
            detail=(
                f"Cổng tích hợp Bot API (/api/v1/*) chỉ dành riêng cho {BRAND_NAME} Bản Web Mạng LAN (CHAO1-WEB). "
                "Bản Ứng Dụng Cá Nhân 1 Máy không mở cổng API mạng."
            ),
        )

    lic = get_license_status(is_local_request=False)
    if not lic.get("valid"):
        raise HTTPException(
            status_code=403,
            detail=lic.get("reason")
            or f"Máy chủ {BRAND_NAME} Bản Web chưa kích hoạt hoặc đã hết hạn License Key (CHAO1-WEB).",
        )

    if not is_lan_sharing_allowed(lic):
        raise HTTPException(
            status_code=403,
            detail="License Key hiện tại là gói 1 Máy (CHAO1-APP), không hỗ trợ cổng Bot API Mạng LAN (CHAO1-WEB).",
        )

    legal = get_legal_consent_status()
    if not legal.get("accepted"):
        raise HTTPException(
            status_code=403,
            detail=(
                f"Máy chủ {BRAND_NAME} Bản Web đã nạp Key nhưng chưa xác nhận Điều khoản Pháp lý lần đầu. "
                "Vui lòng mở giao diện Web trên máy chủ xác nhận 1 lần duy nhất để mở cổng Bot API."
            ),
        )

    cfg = load_bot_api_config()
    if cfg.get("lan_token_enabled") and request is not None:
        provided = _extract_request_lan_token(request)
        expected = str(cfg.get("lan_access_token") or "")
        if not provided or not hmac.compare_digest(provided, expected):
            raise HTTPException(
                status_code=401,
                detail=(
                    "Máy chủ đang bật bảo vệ Mã khóa nội bộ (LAN Access Token). "
                    "Vui lòng truyền header 'X-LAN-Token: <mã>' hoặc 'Authorization: Bearer <mã>'."
                ),
            )
    return lic


def _get_permitted_profiles_and_default(lic: Dict[str, Any]) -> tuple[Dict[str, Any], str]:
    voice_engine.sync_licensed_voices_from_vault(lic)
    all_profs = voice_engine.load_profiles()
    permitted = filter_profiles_by_license(all_profs, lic)
    first_voice = next(iter(permitted.keys()), "")
    return permitted, first_voice


def _resolve_requested_voice(requested_voice: Optional[str], permitted: Dict[str, Any], lic: Dict[str, Any]) -> str:
    if not permitted:
        raise HTTPException(status_code=400, detail="Kho giọng trên máy chủ hiện đang trống.")

    clean_req = (requested_voice or "").strip()
    if not clean_req:
        return next(iter(permitted.keys()))

    if clean_req in permitted:
        return clean_req

    low = clean_req.lower()
    for k in permitted.keys():
        if k.lower() == low:
            return k

    if not is_voice_permitted_by_license(clean_req, voice_engine.load_profiles(), lic):
        raise HTTPException(
            status_code=403,
            detail=f"Giọng '{clean_req}' không tồn tại hoặc không nằm trong danh sách được License Key hiện tại mở khóa.",
        )
    raise HTTPException(
        status_code=404,
        detail=f"Không tìm thấy giọng nhân vật '{clean_req}'. Hãy gọi GET /api/v1/voices để lấy tên giọng chính xác.",
    )


def _auto_detect_script_mode(raw_text: str, requested_mode: str) -> str:
    m = (requested_mode or "auto").strip().lower()
    if m in ("single", "batch", "dialogue", "srt"):
        return m
    txt = (raw_text or "").strip()
    if "-->" in txt and re.search(r"\d{1,2}:\d{2}:\d{2}", txt):
        return "srt"
    if re.search(r"^\s*\[[^\[\]\n]{1,70}\]\s*[:：]", txt, flags=re.MULTILINE):
        return "dialogue"
    non_empty_lines = [ln for ln in txt.splitlines() if ln.strip()]
    return "batch" if len(non_empty_lines) > 1 else "single"


def _format_bot_job_response(job: Dict[str, Any], base_url: str) -> Dict[str, Any]:
    jid = job["job_id"]
    is_done = job.get("status") in ("completed", "cancelled") and int(job.get("completed_items") or 0) > 0
    downloads = None
    if is_done:
        downloads = {
            "master_wav_url": f"{base_url}/api/v1/jobs/{jid}/master?format=wav",
            "master_mp3_url": f"{base_url}/api/v1/jobs/{jid}/master?format=mp3",
            "srt_standard_url": f"{base_url}/api/v1/jobs/{jid}/srt?style=standard",
            "srt_tiktok_url": f"{base_url}/api/v1/jobs/{jid}/srt?style=short",
            "zip_wav_url": f"{base_url}/api/v1/jobs/{jid}/zip?format=wav",
            "zip_mp3_url": f"{base_url}/api/v1/jobs/{jid}/zip?format=mp3",
            "zip_by_speaker_url": f"{base_url}/api/v1/jobs/{jid}/zip?format=wav&by_speaker=true",
        }

    formatted_items: List[Dict[str, Any]] = []
    for it in job.get("items") or []:
        idx = int(it.get("index", 0))
        it_done = it.get("status") == "completed"
        formatted_items.append(
            {
                "index": idx,
                "status": it.get("status"),
                "speaker": it.get("speaker") or job.get("voice_label") or "",
                "emotion": it.get("emotion") or "normal",
                "text": it.get("line") or "",
                "start_sec": it.get("start_sec"),
                "end_sec": it.get("end_sec"),
                "duration_sec": (it.get("metrics") or {}).get("duration_sec"),
                "error": it.get("error") or "",
                "wav_url": f"{base_url}/api/v1/jobs/{jid}/items/{idx}/audio?format=wav" if it_done else None,
                "mp3_url": f"{base_url}/api/v1/jobs/{jid}/items/{idx}/audio?format=mp3" if it_done else None,
            }
        )

    return {
        "ok": job.get("status") != "failed",
        "job_id": jid,
        "status": job.get("status"),
        "script_mode": job.get("script_mode") or job.get("mode"),
        "voice_label": job.get("voice_label"),
        "total_items": job.get("total_items", 0),
        "completed_items": job.get("completed_items", 0),
        "failed_items": job.get("failed_items_count", 0),
        "resumable_items": job.get("resumable_items_count", 0),
        "duration_sec": (job.get("master_metrics") or {}).get("duration_sec"),
        "lufs_integrated": (job.get("master_metrics") or {}).get("lufs_integrated"),
        "webhook_delivery": job.get("webhook_delivery"),
        "error": job.get("error") or "",
        "status_url": f"{base_url}/api/v1/jobs/{jid}",
        "resume_url": f"{base_url}/api/v1/jobs/{jid}/resume",
        "downloads": downloads,
        "items": formatted_items,
    }


@bot_router.get("/docs.md")
def get_bot_api_markdown_documentation(
    request: Request,
    download: bool = Query(False, description="Đặt true để tải về dưới dạng tệp API_INTEGRATION.md"),
):
    """
    Trả về tài liệu hướng dẫn tích hợp Bot & REST API (`API_INTEGRATION.md`) mới nhất,
    tự động điền sẵn địa chỉ IP LAN thực tế và tên giọng mẫu trên máy chủ hiện tại.
    """
    if get_deployment_mode() == "desktop":
        raise HTTPException(
            status_code=403,
            detail="Tài liệu tích hợp Bot API chỉ dành cho Bản Web Mạng LAN.",
        )

    build_info = get_running_build_info()
    ver_tag = build_info.get("current_version") or APP_BUILD_TAG
    base_url = _resolve_server_base_url(request)

    sample_voice = "Thanh Lương"
    try:
        lic = get_license_status(is_local_request=False)
        if lic.get("valid"):
            _, first_v = _get_permitted_profiles_and_default(lic)
            if first_v:
                sample_voice = first_v
    except Exception:
        pass

    md_text = build_api_integration_markdown(
        version_tag=ver_tag,
        base_url=base_url,
        sample_voice=sample_voice,
    )
    headers = {"Cache-Control": "no-cache"}
    if download:
        headers["Content-Disposition"] = f'attachment; filename="{API_INTEGRATION_MD_FILENAME}"'
    return Response(content=md_text.encode("utf-8"), media_type="text/markdown; charset=utf-8", headers=headers)


@bot_router.get("/health")
def bot_api_health_check(request: Request):
    """Kiểm tra trạng thái hoạt động, phần cứng, hàng đợi, phiên bản và thời hạn License của máy chủ Web LAN."""
    if get_deployment_mode() == "desktop":
        raise HTTPException(
            status_code=403,
            detail="Cổng tích hợp Bot API (/api/v1/*) chỉ dành cho Bản Web Mạng LAN (CHAO1-WEB).",
        )

    lic = get_license_status(is_local_request=False)
    legal = get_legal_consent_status()
    lan_ok = is_lan_sharing_allowed(lic)
    ready_for_bot = bool(lic.get("valid") and legal.get("accepted") and lan_ok)

    permitted_count = 0
    if lic.get("valid"):
        permitted, _ = _get_permitted_profiles_and_default(lic)
        permitted_count = len(permitted)

    raw_dev = getattr(voice_engine.model, "current_device", None) or (
        "cuda:0" if torch.cuda.is_available() else "cpu"
    )
    accel = "gpu" if str(raw_dev).startswith("cuda") else "cpu"
    build_info = get_running_build_info()
    q_stats = voice_engine.get_inference_queue_stats()
    cfg = load_bot_api_config()

    return {
        "ok": ready_for_bot,
        "brand": BRAND_NAME,
        "version": build_info.get("current_version") or APP_BUILD_TAG,
        "api_version": "v1",
        "edition": get_deployment_mode(),
        "base_url": _resolve_server_base_url(request),
        "docs_markdown_url": f"{_resolve_server_base_url(request)}/api/v1/docs.md",
        "engine_ready": bool(voice_engine.model is not None and not voice_engine.loading),
        "engine_loading": bool(voice_engine.loading),
        "acceleration": accel,
        "queue_waiting_inferences": q_stats["waiting_inferences"],
        "queue_jobs_pending": job_manager.get_queue_depth(),
        "lan_token_required": bool(cfg.get("lan_token_enabled")),
        "license_valid": bool(lic.get("valid") and lan_ok),
        "legal_accepted": bool(legal.get("accepted")),
        "license_plan": lic.get("plan_label") or "",
        "license_tier": lic.get("tier") or "vip",
        "expires_date_vn": lic.get("expires_date_vn") or "Vĩnh viễn",
        "available_voices_count": permitted_count,
        "supported_languages": list(SUPPORTED_LANGUAGES.keys()),
        "supported_emotions": list(EMOTION_PROFILES.keys()),
        "supported_voice_fx": sorted(VOICE_FX_PRESETS),
    }


@bot_router.get("/voices")
def bot_api_list_voices(request: Request):
    """Lấy danh sách các Giọng mẫu, Sắc thái, Ngôn ngữ & Không gian âm đang mở khóa cho Bot sử dụng."""
    lic = _require_web_lan_bot_access(request)
    permitted, first_voice = _get_permitted_profiles_and_default(lic)

    voices_out: List[Dict[str, Any]] = []
    for vname, vdata in permitted.items():
        if not isinstance(vdata, dict):
            continue
        emo_dict = vdata.get("emotions") or {}
        raw_labels = vdata.get("emotion_labels") or {}
        emo_labels_clean = {}
        if isinstance(emo_dict, dict):
            for ek in emo_dict.keys():
                meta = raw_labels.get(ek) if isinstance(raw_labels, dict) else None
                if isinstance(meta, dict) and meta.get("label"):
                    emo_labels_clean[ek] = str(meta["label"])
                elif ek in EMOTION_PROFILES:
                    emo_labels_clean[ek] = str(EMOTION_PROFILES[ek]["label"])
                else:
                    emo_labels_clean[ek] = str(ek)
        voices_out.append(
            {
                "name": vname,
                "category": vdata.get("category") or "general",
                "emotions": list(emo_dict.keys()) if isinstance(emo_dict, dict) else ["normal"],
                "emotion_labels": emo_labels_clean,
                "royalty_free": bool(vdata.get("royalty_free")),
                "user_created": bool(vdata.get("user_created")),
            }
        )

    feats = lic.get("features") or {}
    multilingual_enabled = feats.get("multilingual", True) is not False
    langs = list(SUPPORTED_LANGUAGES.keys()) if multilingual_enabled else ["vi"]

    return {
        "ok": True,
        "count": len(voices_out),
        "default_voice": first_voice,
        "voices": voices_out,
        "emotions": list(EMOTION_PROFILES.keys()),
        "languages": langs,
        "voice_fx": sorted(VOICE_FX_PRESETS),
    }


@bot_router.get("/styles")
def bot_api_list_transfer_styles(request: Request):
    """Lấy danh sách 9 kiểu Phong cách biến đổi giọng (`style_id`) cho `/api/v1/voice-convert`."""
    _require_web_lan_bot_access(request)
    return {
        "ok": True,
        "styles": [{"id": sid, **scfg} for sid, scfg in VOICE_STYLE_PRESETS.items()],
    }


@bot_router.post("/tts")
def bot_api_synthesize_direct_tts(payload: BotTtsRequestPayload, request: Request):
    """
    Tạo giọng nói trực tiếp 1 lệnh (Synchronous REST TTS) tối ưu cho Bot Telegram, Discord, AI Agent:
    - Tích hợp Bộ nhớ đệm thông minh (`use_cache=True`): các câu lặp lại trả tức thì trong vài mili-giây.
    - `response_type = "audio"` (mặc định): trả thẳng luồng byte `.MP3` hoặc `.WAV` 48kHz.
    - `response_type = "base64"` / `"json"`: trả JSON chứa `audio_base64` kèm thông số thời lượng & LUFS.
    """
    t0 = time.perf_counter()
    client_ip = (request.client.host if request.client else "") or "127.0.0.1"
    lic = _require_web_lan_bot_access(request)
    if voice_engine.model is None or voice_engine.loading:
        raise HTTPException(
            status_code=503,
            detail=f"Động cơ âm thanh {BRAND_NAME} đang khởi động. Vui lòng thử lại sau vài giây.",
        )

    clean_text = (payload.text or "").strip()
    if not clean_text:
        raise HTTPException(status_code=400, detail="Trường 'text' không được để trống.")

    clean_lang = (payload.language or "vi").strip().lower()
    if clean_lang not in SUPPORTED_LANGUAGES:
        clean_lang = "vi"
    if clean_lang != "vi":
        require_feature_access("multilingual", lic)

    permitted, _ = _get_permitted_profiles_and_default(lic)
    chosen_voice = _resolve_requested_voice(payload.voice, permitted, lic)

    filtered_text = enforce_and_filter_script_before_synthesis(clean_text, lic_status=lic)
    check_and_consume_license_quota(filtered_text, consume_renders=1)

    emo_key = resolve_profile_emotion_key(
        payload.emotion,
        profile_entry=permitted.get(chosen_voice),
        default_emotion="normal",
    )

    fx_key = (payload.voice_fx or "clean").strip().lower()
    if fx_key not in VOICE_FX_PRESETS:
        fx_key = "clean"

    out_fmt = "wav" if (payload.format or "mp3").strip().lower() == "wav" else "mp3"
    clamped_lufs = float(max(-24.0, min(-11.0, float(payload.target_lufs or TARGET_LUFS))))
    clamped_pause = float(max(0.45, min(2.2, float(payload.pause_scale or 1.0))))
    effective_seed = payload.seed if (payload.seed is not None and payload.seed > 0) else None

    ref_path, actual_emotion = voice_engine.resolve_profile_wav_path(chosen_voice, emo_key)
    ref_mtime = int(os.stat(ref_path).st_mtime) if os.path.isfile(ref_path) else 0

    cache_key = ""
    if payload.use_cache and effective_seed is not None:
        sig_raw = json.dumps(
            [
                filtered_text,
                chosen_voice,
                emo_key,
                clean_lang,
                round(float(payload.speed), 3),
                round(float(payload.temperature), 3),
                round(float(payload.guidance_scale), 3),
                fx_key,
                bool(payload.normalize_numbers),
                bool(payload.normalize_lufs),
                round(clamped_lufs, 1),
                round(clamped_pause, 2),
                bool(payload.timbre_match),
                bool(payload.denoise),
                int(effective_seed),
                out_fmt,
                ref_mtime,
            ],
            ensure_ascii=False,
        )
        cache_key = hashlib.sha256(sig_raw.encode("utf-8")).hexdigest()[:32]
        hit = _lookup_bot_tts_cache(cache_key, out_fmt)
        if hit is not None:
            cached_bytes, cached_meta = hit
            lat_ms = int((time.perf_counter() - t0) * 1000)
            _record_bot_api_event(
                client_ip=client_ip,
                endpoint="POST /api/v1/tts",
                voice=chosen_voice,
                chars=len(filtered_text),
                latency_ms=lat_ms,
                cached=True,
                status="ok",
            )
            media_type = str(cached_meta.get("media_type") or ("audio/wav" if out_fmt == "wav" else "audio/mpeg"))
            resp_mode = (payload.response_type or "audio").strip().lower()
            if resp_mode in ("base64", "json"):
                return {
                    "ok": True,
                    "cached": True,
                    "voice": chosen_voice,
                    "emotion": emo_key,
                    "language": clean_lang,
                    "format": out_fmt,
                    "mime_type": media_type,
                    "sample_rate": int(cached_meta.get("sample_rate") or OUTPUT_SAMPLE_RATE),
                    "duration_sec": cached_meta.get("duration_sec"),
                    "lufs_integrated": cached_meta.get("lufs_integrated"),
                    "size_bytes": len(cached_bytes),
                    "audio_base64": base64.b64encode(cached_bytes).decode("ascii"),
                }
            safe_ascii_voice = re.sub(r"[^A-Za-z0-9_-]+", "_", chosen_voice).strip("_") or "Voice"
            fname = f"ChaoStudio_{safe_ascii_voice}_cached.{out_fmt}"
            return Response(
                content=cached_bytes,
                media_type=media_type,
                headers={
                    "Cache-Control": "no-cache",
                    "Content-Disposition": f'inline; filename="{fname}"',
                    "X-Cache": "HIT",
                    "X-Duration-Sec": str(cached_meta.get("duration_sec") or 0),
                    "X-LUFS": str(cached_meta.get("lufs_integrated") or ""),
                    "X-Sample-Rate": str(cached_meta.get("sample_rate") or OUTPUT_SAMPLE_RATE),
                    "X-Voice-Used": quote(chosen_voice),
                },
            )

    with _BOT_STATE_LOCK:
        _BOT_STATS["in_flight_calls"] += 1

    try:
        has_dedicated = voice_engine.has_dedicated_emotion_sample(chosen_voice, emo_key)
        saved_ref_text = voice_engine.get_saved_profile_transcript(chosen_voice, actual_emotion)

        final_wav, sr = voice_engine.synthesize(
            raw_text=filtered_text,
            ref_path=ref_path,
            is_temp_ref=False,
            emotion=emo_key,
            has_dedicated_emotion=has_dedicated,
            speed=float(payload.speed),
            temperature=float(payload.temperature),
            denoise=bool(payload.denoise),
            render_device="auto",
            guidance_scale=float(payload.guidance_scale),
            num_steps=None,
            class_temperature=0.0,
            timbre_match=bool(payload.timbre_match),
            normalize_numbers=bool(payload.normalize_numbers),
            normalize_lufs=bool(payload.normalize_lufs),
            target_lufs=clamped_lufs,
            pause_scale=clamped_pause,
            voice_fx=fx_key,
            language=clean_lang,
            preset_id=str(payload.preset_id or "similarity"),
            seed=effective_seed,
            custom_ref_text=saved_ref_text,
        )

        metrics = analyze_audio_signal(final_wav, sr=sr)
        trace_id = f"bot-tts-{uuid.uuid4().hex[:10]}"
        audio_bytes, media_type, ext = encode_audio_bytes(final_wav, sr=sr, fmt=out_fmt, trace_id=trace_id)

        if cache_key:
            _store_bot_tts_cache(
                cache_key,
                ext,
                audio_bytes,
                {
                    "media_type": media_type,
                    "sample_rate": sr,
                    "duration_sec": metrics.get("duration_sec"),
                    "lufs_integrated": metrics.get("lufs_integrated"),
                },
            )

        lat_ms = int((time.perf_counter() - t0) * 1000)
        _record_bot_api_event(
            client_ip=client_ip,
            endpoint="POST /api/v1/tts",
            voice=chosen_voice,
            chars=len(filtered_text),
            latency_ms=lat_ms,
            cached=False,
            status="ok",
        )
    except Exception:
        lat_ms = int((time.perf_counter() - t0) * 1000)
        _record_bot_api_event(
            client_ip=client_ip,
            endpoint="POST /api/v1/tts",
            voice=chosen_voice,
            chars=len(filtered_text),
            latency_ms=lat_ms,
            cached=False,
            status="error",
        )
        raise
    finally:
        with _BOT_STATE_LOCK:
            _BOT_STATS["in_flight_calls"] = max(0, _BOT_STATS["in_flight_calls"] - 1)

    resp_mode = (payload.response_type or "audio").strip().lower()
    if resp_mode in ("base64", "json"):
        return {
            "ok": True,
            "cached": False,
            "voice": chosen_voice,
            "emotion": emo_key,
            "language": clean_lang,
            "format": ext,
            "mime_type": media_type,
            "sample_rate": sr,
            "duration_sec": metrics.get("duration_sec"),
            "lufs_integrated": metrics.get("lufs_integrated"),
            "size_bytes": len(audio_bytes),
            "audio_base64": base64.b64encode(audio_bytes).decode("ascii"),
        }

    safe_ascii_voice = re.sub(r"[^A-Za-z0-9_-]+", "_", chosen_voice).strip("_") or "Voice"
    fname = f"ChaoStudio_{safe_ascii_voice}_{trace_id[-6:]}.{ext}"
    return Response(
        content=audio_bytes,
        media_type=media_type,
        headers={
            "Cache-Control": "no-cache",
            "Content-Disposition": f'inline; filename="{fname}"',
            "X-Cache": "MISS",
            "X-Duration-Sec": str(metrics.get("duration_sec") or 0),
            "X-LUFS": str(metrics.get("lufs_integrated") or ""),
            "X-Sample-Rate": str(sr),
            "X-Voice-Used": quote(chosen_voice),
        },
    )


@bot_router.post("/jobs")
def bot_api_create_script_job(payload: BotJobCreatePayload, request: Request):
    """
    Khởi tạo phiên dựng kịch bản Hàng loạt / Hội thoại Đa nhân vật / Khớp `.SRT` cho n8n, Make & Auto-Video:
    - Nếu `wait = false` (mặc định): trả ngay `job_id` (và tự bắn `webhook_url` khi hoàn tất nếu có cấu hình).
    - Nếu `wait = true`: chờ render hoàn tất và trả thẳng toàn bộ link tải Master + Câu lẻ + `.SRT` + `.ZIP`.
    """
    t0 = time.perf_counter()
    client_ip = (request.client.host if request.client else "") or "127.0.0.1"
    lic = _require_web_lan_bot_access(request)
    clean_raw = (payload.text or "").strip()
    if not clean_raw:
        raise HTTPException(status_code=400, detail="Trường 'text' không được để trống.")

    clean_lang = (payload.language or "vi").strip().lower()
    if clean_lang not in SUPPORTED_LANGUAGES:
        clean_lang = "vi"
    if clean_lang != "vi":
        require_feature_access("multilingual", lic)

    resolved_mode = _auto_detect_script_mode(clean_raw, payload.mode)
    if resolved_mode == "dialogue":
        require_feature_access("multi_speaker", lic)

    permitted, _ = _get_permitted_profiles_and_default(lic)
    chosen_voice = _resolve_requested_voice(payload.voice, permitted, lic)

    filtered_text = enforce_and_filter_script_before_synthesis(clean_raw, lic_status=lic)
    check_and_consume_license_quota(filtered_text, consume_renders=1)
    base_url = _resolve_server_base_url(request)

    job = job_manager.create_job(
        raw_text=filtered_text,
        is_batch=resolved_mode in ("batch", "dialogue", "srt"),
        script_mode=resolved_mode,
        sample_name=chosen_voice,
        emotion=resolve_profile_emotion_key(
            payload.emotion,
            profile_entry=permitted.get(chosen_voice),
            default_emotion="normal",
        ),
        speed=float(payload.speed),
        temperature=float(payload.temperature),
        denoise=bool(payload.denoise),
        render_device="auto",
        guidance_scale=float(payload.guidance_scale),
        num_steps=None,
        class_temperature=0.04,
        timbre_match=bool(payload.timbre_match),
        normalize_numbers=bool(payload.normalize_numbers),
        normalize_lufs=bool(payload.normalize_lufs),
        target_lufs=float(payload.target_lufs or TARGET_LUFS),
        pause_scale=float(payload.pause_scale or 1.0),
        voice_fx=(payload.voice_fx or "clean").strip().lower(),
        dialogue_gap_sec=float(payload.dialogue_gap_sec),
        seed=int(payload.seed or 42),
        preset_id=payload.preset_id or "natural",
        custom_ref_text=None,
        uploaded_bytes=None,
        uploaded_ext=".wav",
        language=clean_lang,
        webhook_url=payload.webhook_url,
        webhook_secret=payload.webhook_secret,
        webhook_base_url=base_url,
    )

    jid = job["job_id"]
    if payload.wait:
        deadline = time.time() + max(5, min(1800, int(payload.timeout_sec or 300)))
        while time.time() < deadline:
            cur = job_manager.get_job(jid)
            if cur.get("status") in ("completed", "failed", "cancelled"):
                job = cur
                break
            time.sleep(0.45)
        else:
            job = job_manager.get_job(jid)

    _record_bot_api_event(
        client_ip=client_ip,
        endpoint="POST /api/v1/jobs",
        voice=chosen_voice,
        chars=len(filtered_text),
        latency_ms=int((time.perf_counter() - t0) * 1000),
        cached=False,
        status="ok" if job.get("status") != "failed" else "error",
    )
    return _format_bot_job_response(job, base_url)


@bot_router.post("/jobs/{job_id}/resume")
def bot_api_resume_job(
    job_id: str,
    request: Request,
    payload: Optional[BotJobResumePayload] = Body(None),
):
    """Phục hồi tạo nốt các câu chưa hoàn tất hoặc chỉ tạo lại riêng các câu lỗi của phiên `job_id`."""
    _require_web_lan_bot_access(request)
    only_failed = bool(payload.only_failed) if payload else False
    job = job_manager.resume_job(job_id, only_failed=only_failed)
    return _format_bot_job_response(job, _resolve_server_base_url(request))


@bot_router.get("/jobs/{job_id}")
def bot_api_get_job_status(job_id: str, request: Request):
    """Kiểm tra trạng thái tiến trình `job_id` và lấy danh sách URL tải âm thanh + phụ đề."""
    _require_web_lan_bot_access(request)
    job = job_manager.get_job(job_id)
    return _format_bot_job_response(job, _resolve_server_base_url(request))


@bot_router.get("/jobs/{job_id}/master")
def bot_api_download_job_master_audio(
    job_id: str,
    request: Request,
    format: str = Query("wav", description="'wav' hoặc 'mp3'"),
):
    """Tải tệp âm thanh Master ghép hoàn chỉnh của phiên `job_id`."""
    _require_web_lan_bot_access(request)
    master_path, _metrics, stem_name = job_manager.get_master_audio_file(job_id)
    req_fmt = (format or "wav").strip().lower()
    if req_fmt == "mp3":
        mono = load_mono_waveform(master_path, target_sr=OUTPUT_SAMPLE_RATE)
        mp3_bytes, media_type, ext = encode_audio_bytes(
            mono, sr=OUTPUT_SAMPLE_RATE, fmt="mp3", trace_id=f"{job_id}-bot-master"
        )
        return Response(
            content=mp3_bytes,
            media_type=media_type,
            headers={
                "Cache-Control": "no-cache",
                "Content-Disposition": f'attachment; filename="{stem_name}.{ext}"',
            },
        )
    return FileResponse(
        master_path,
        media_type="audio/wav",
        headers={
            "Cache-Control": "no-cache",
            "Content-Disposition": f'attachment; filename="{stem_name}.wav"',
        },
    )


@bot_router.get("/jobs/{job_id}/items/{item_index}/audio")
def bot_api_download_job_item_audio(
    job_id: str,
    item_index: int,
    request: Request,
    format: str = Query("wav", description="'wav' hoặc 'mp3'"),
):
    """Tải tệp âm thanh lẻ của câu thoại thứ `item_index` (bắt đầu từ `0`)."""
    _require_web_lan_bot_access(request)
    wav_path, _metrics, stem_name = job_manager.get_item_audio_file(job_id, item_index)
    req_fmt = (format or "wav").strip().lower()
    if req_fmt == "mp3":
        mono = load_mono_waveform(wav_path, target_sr=OUTPUT_SAMPLE_RATE)
        mp3_bytes, media_type, ext = encode_audio_bytes(
            mono, sr=OUTPUT_SAMPLE_RATE, fmt="mp3", trace_id=f"{job_id}-bot-i{item_index:02d}"
        )
        return Response(
            content=mp3_bytes,
            media_type=media_type,
            headers={
                "Cache-Control": "no-cache",
                "Content-Disposition": f'attachment; filename="{stem_name}.{ext}"',
            },
        )
    return FileResponse(
        wav_path,
        media_type="audio/wav",
        headers={
            "Cache-Control": "no-cache",
            "Content-Disposition": f'attachment; filename="{stem_name}.wav"',
        },
    )


@bot_router.get("/jobs/{job_id}/srt")
def bot_api_download_job_srt(
    job_id: str,
    request: Request,
    style: str = Query("standard", description="'standard' (chuẩn từng câu) hoặc 'short' (TikTok/Shorts 3–5 từ)"),
    max_words: int = Query(4, ge=2, le=8),
):
    """Tải tệp phụ đề `.SRT` khớp thời gian từng câu của phiên `job_id`."""
    _require_web_lan_bot_access(request)
    srt_bytes, filename = job_manager.get_srt_content(job_id, style=style, max_words=max_words)
    return Response(
        content=srt_bytes,
        media_type="application/x-subrip; charset=utf-8",
        headers={
            "Cache-Control": "no-cache",
            "Content-Disposition": f'attachment; filename="{filename}"',
        },
    )


@bot_router.get("/jobs/{job_id}/zip")
def bot_api_download_job_zip(
    job_id: str,
    request: Request,
    format: str = Query("wav", description="'wav' hoặc 'mp3'"),
    by_speaker: bool = Query(False, description="Phân thư mục riêng theo từng Nhân vật"),
):
    """Tải trọn gói `.ZIP` gồm bản ghép Master + toàn bộ câu lẻ + phụ đề `.SRT`."""
    _require_web_lan_bot_access(request)
    zip_bytes, filename = job_manager.build_batch_zip_bytes(
        job_id,
        audio_format=format,
        group_by_speaker=bool(by_speaker),
    )
    return Response(
        content=zip_bytes,
        media_type="application/zip",
        headers={
            "Cache-Control": "no-cache",
            "Content-Disposition": f'attachment; filename="{filename}"',
        },
    )


@bot_router.post("/transcribe")
def bot_api_transcribe_audio_or_video(
    request: Request,
    file: UploadFile = File(...),
    pause_split_sec: float = Form(0.32),
    isolate_vocals: bool = Form(False),
):
    """Tách lời thoại từ tệp âm thanh hoặc video (`.mp3`, `.wav`, `.m4a`, `.mp4`, `.mov`...) sang Văn bản & `.SRT`."""
    t0 = time.perf_counter()
    client_ip = (request.client.host if request.client else "") or "127.0.0.1"
    _require_web_lan_bot_access(request)
    raw_bytes = file.file.read(MAX_TRANSCRIBE_UPLOAD_BYTES + 1)
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Tệp âm thanh/video tải lên đang trống.")
    if len(raw_bytes) > MAX_TRANSCRIBE_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Tệp vượt quá dung lượng tối đa 120 MB.")

    ext = os.path.splitext(file.filename or ".wav")[1].lower() or ".wav"
    tmp_path = ""
    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix=ext) as tmp_in:
            tmp_in.write(raw_bytes)
            tmp_path = tmp_in.name
        result = voice_engine.transcribe_audio_to_script(
            audio_path=tmp_path,
            pause_split_sec=float(pause_split_sec if pause_split_sec is not None else 0.32),
            isolate_vocals=bool(isolate_vocals),
        )
        _record_bot_api_event(
            client_ip=client_ip,
            endpoint="POST /api/v1/transcribe",
            voice="",
            chars=len(result.get("merged_text") or ""),
            latency_ms=int((time.perf_counter() - t0) * 1000),
            cached=False,
            status="ok",
        )
        return {
            "ok": True,
            "source_filename": file.filename or f"audio{ext}",
            **result,
        }
    finally:
        if tmp_path and os.path.exists(tmp_path):
            try:
                os.remove(tmp_path)
            except OSError:
                pass


@bot_router.post("/voice-convert")
def bot_api_convert_voice_and_style(
    request: Request,
    source_file: Optional[UploadFile] = File(None),
    override_script: Optional[str] = Form(None),
    target_voice: Optional[str] = Form(None),
    style_id: str = Form("keep_natural"),
    timing_mode: str = Form("sync_original"),
    speed: float = Form(1.0),
    isolate_vocals: bool = Form(False),
    wait: bool = Form(False),
    timeout_sec: int = Form(300),
):
    """Biến đổi Giọng nói & Phong cách (Style Transfer) từ tệp Audio/Video gốc qua API cho Bot."""
    t0 = time.perf_counter()
    client_ip = (request.client.host if request.client else "") or "127.0.0.1"
    lic = _require_web_lan_bot_access(request)
    require_feature_access("voice_changer_blend", lic)

    permitted, _ = _get_permitted_profiles_and_default(lic)
    chosen_voice = _resolve_requested_voice(target_voice, permitted, lic)

    resolved_style_key = (style_id or "keep_natural").strip().lower()
    if resolved_style_key not in VOICE_STYLE_PRESETS:
        resolved_style_key = "keep_natural"
    style_cfg = VOICE_STYLE_PRESETS[resolved_style_key]

    clean_override = (override_script or "").strip()
    transcription_payload = None

    if clean_override:
        script_for_job = clean_override
        is_srt_script = "-->" in clean_override
        resolved_timing = "sync_original" if is_srt_script else (timing_mode or "natural_style").strip().lower()
        resolved_mode = (
            "srt"
            if is_srt_script
            else ("batch" if len([ln for ln in clean_override.splitlines() if ln.strip()]) > 1 else "single")
        )
    else:
        if source_file is None:
            raise HTTPException(
                status_code=400,
                detail="Vui lòng truyền 'source_file' (tệp âm thanh/video gốc) hoặc 'override_script'.",
            )
        src_bytes = source_file.file.read(MAX_TRANSCRIBE_UPLOAD_BYTES + 1)
        if not src_bytes:
            raise HTTPException(status_code=400, detail="Tệp âm thanh/video nguồn đang trống.")
        if len(src_bytes) > MAX_TRANSCRIBE_UPLOAD_BYTES:
            raise HTTPException(status_code=413, detail="Tệp nguồn vượt quá 120 MB.")

        src_ext = os.path.splitext(source_file.filename or ".wav")[1].lower() or ".wav"
        tmp_src_path = ""
        try:
            with tempfile.NamedTemporaryFile(delete=False, suffix=src_ext) as tmp_src:
                tmp_src.write(src_bytes)
                tmp_src_path = tmp_src.name
            transcription_payload = voice_engine.transcribe_audio_to_script(
                audio_path=tmp_src_path,
                pause_split_sec=0.32,
                isolate_vocals=bool(isolate_vocals),
            )
            transcription_payload["source_filename"] = source_file.filename or f"source{src_ext}"
        finally:
            if tmp_src_path and os.path.exists(tmp_src_path):
                try:
                    os.remove(tmp_src_path)
                except OSError:
                    pass

        resolved_timing = (timing_mode or "sync_original").strip().lower()
        if resolved_timing == "sync_original" and transcription_payload.get("srt_text"):
            script_for_job = transcription_payload["srt_text"]
            resolved_mode = "srt"
        else:
            resolved_timing = "natural_style"
            seg_cnt = int(transcription_payload.get("segment_count") or 1)
            script_for_job = (
                transcription_payload["lines_text"] if seg_cnt > 1 else transcription_payload["merged_text"]
            )
            resolved_mode = "batch" if seg_cnt > 1 else "single"

    user_spd = max(0.5, min(1.8, float(speed or 1.0)))
    final_speed = round(float(max(0.55, min(1.85, user_spd * float(style_cfg["speed_mul"])))), 3)

    script_for_job = enforce_and_filter_script_before_synthesis(script_for_job, lic_status=lic)
    check_and_consume_license_quota(script_for_job, consume_renders=1)

    job = job_manager.create_job(
        raw_text=script_for_job,
        is_batch=resolved_mode in ("batch", "srt"),
        script_mode=resolved_mode,
        sample_name=chosen_voice,
        emotion=str(style_cfg["emotion"]),
        speed=final_speed,
        temperature=float(style_cfg["temperature"]),
        denoise=True,
        render_device="auto",
        guidance_scale=float(style_cfg["guidance_scale"]),
        num_steps=None,
        class_temperature=0.03,
        timbre_match=True,
        normalize_numbers=True,
        normalize_lufs=True,
        voice_fx=str(style_cfg["voice_fx"]),
        dialogue_gap_sec=float(style_cfg["gap_sec"]),
        seed=42,
        preset_id="studio",
        custom_ref_text=None,
        uploaded_bytes=None,
        uploaded_ext=".wav",
    )

    jid = job["job_id"]
    if wait:
        deadline = time.time() + max(5, min(1800, int(timeout_sec or 300)))
        while time.time() < deadline:
            cur = job_manager.get_job(jid)
            if cur.get("status") in ("completed", "failed", "cancelled"):
                job = cur
                break
            time.sleep(0.45)
        else:
            job = job_manager.get_job(jid)

    _record_bot_api_event(
        client_ip=client_ip,
        endpoint="POST /api/v1/voice-convert",
        voice=chosen_voice,
        chars=len(script_for_job),
        latency_ms=int((time.perf_counter() - t0) * 1000),
        cached=False,
        status="ok" if job.get("status") != "failed" else "error",
    )
    base_url = _resolve_server_base_url(request)
    return {
        **_format_bot_job_response(job, base_url),
        "applied_style": {
            "id": resolved_style_key,
            "timing_mode": resolved_timing,
            **style_cfg,
        },
        "transcription": transcription_payload,
    }
