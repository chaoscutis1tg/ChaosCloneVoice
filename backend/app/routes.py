"""
================================================================================
MODULE: routes.py (REST API Thương mại ChaoStudio, Bản quyền HWID & Pháp lý)
ĐÂY LÀ MODULE GÌ:
    Cung cấp toàn bộ API giao tiếp cho ChaoStudio với lớp bảo vệ Bản quyền & Pháp lý:
    - `GET    /api/status`                     : Trạng thái ChaoStudio AI, Bản quyền, Pháp lý & LAN.
    - `GET    /api/license/status`             : Chi tiết Mã Thiết Bị (HWID) & thời hạn Bản quyền.
    - `POST   /api/license/activate`           : Kích hoạt Mã Bản Quyền (`CHAO1...`) trên máy khách.
    - `POST   /api/license/issue`              : Cấp Mã Bản Quyền cho khách (Chỉ máy Chủ sở hữu).
    - `POST   /api/legal/accept`               : Xác nhận đồng ý Điều khoản Pháp lý Việt Nam.
    - `POST   /api/profiles`                   : Lưu giọng mẫu mới (bắt buộc cam kết quyền sử dụng).
    - `POST   /api/jobs` & các API âm thanh    : Tạo giọng, ghép Master, xuất `.WAV`/`.MP3`/`.SRT`.
================================================================================
"""

import base64
import io
import json
import os
import re
import sys
import tempfile
import time
import uuid
import zipfile
from typing import Dict, List, Optional

import soundfile as sf
import torch
from fastapi import APIRouter, Body, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel

from .ai_director import chao_director
from .audio_analyzer import (
    analyze_audio_signal,
    encode_metrics_header,
    evaluate_voice_sample_quality,
    extract_golden_reference_segment,
)
from .audio_dsp import (
    clean_and_trim_reference,
    encode_audio_bytes,
    isolate_vocal_from_background_music,
    load_mono_waveform,
)
from .config import (
    APP_VERSION,
    BRAND_NAME,
    DEFAULT_APP_PORT,
    DEFAULT_SAMPLE_RATE,
    DESKTOP_EXE_FILE,
    EMOTION_PROFILES,
    EXPORTS_DIR,
    FRONTEND_DIST_DIR,
    MAX_TRANSCRIBE_UPLOAD_BYTES,
    MAX_UPLOAD_BYTES,
    OUTPUT_SAMPLE_RATE,
    PREMIUM_FEATURE_KEYS,
    PRODUCTION_DESKTOP_DIR,
    PRODUCTION_WEB_LAN_DIR,
    SAMPLES_DIR,
    SUPPORTED_LANGUAGES,
    TARGET_LUFS,
    VOICE_STYLE_PRESETS,
    get_deployment_mode,
)
from .content_filter import (
    enforce_and_filter_script_before_synthesis,
    load_content_filter_settings,
    reset_content_filter_settings,
    save_content_filter_settings,
    scan_script_content,
)
from .emotion_transfer import bake_character_emotion_bank
from .engine import voice_engine
from .job_manager import job_manager
from .licensing import (
    accept_legal_terms,
    acknowledge_ui_notice,
    activate_license_key,
    check_and_consume_license_quota,
    deactivate_license_key,
    filter_profiles_by_license,
    get_legal_consent_status,
    get_license_status,
    get_machine_hwid,
    get_vendor_contact,
    is_lan_sharing_allowed,
    is_seller_machine,
    is_voice_permitted_by_license,
    issue_license_key,
    require_commercial_access,
    require_feature_access,
    save_vendor_contact,
)
from .network import get_cached_network_and_firewall, get_lan_ipv4_list
from .smart_dialogue import auto_cast_raw_story_to_dialogue
from .script_importer import (
    delete_studio_draft,
    list_studio_drafts,
    parse_document_to_studio_script,
    save_studio_draft,
)
from .text_processor import (
    load_pronunciation_dict,
    preview_spoken_script_lines,
    save_pronunciation_dict,
    split_long_story_into_chunks,
)
from .updater import (
    check_for_updates,
    get_running_build_info,
    get_update_job_status,
    trigger_one_click_update,
)

router = APIRouter(prefix="/api", tags=["ChaoStudio Commercial API"])


class TranscriptUpdatePayload(BaseModel):
    sample_name: str
    emotion: str = "normal"
    transcript: str = ""


class ProfileMetaUpdatePayload(BaseModel):
    old_name: str
    new_name: Optional[str] = None
    category: Optional[str] = None


class PronunciationEntryModel(BaseModel):
    term: str
    pronunciation: str
    enabled: bool = True
    note: str = ""


class PronunciationDictPayload(BaseModel):
    entries: List[PronunciationEntryModel]


class LicenseActivatePayload(BaseModel):
    license_key: str
    accept_legal: bool = False


class AckUiNoticePayload(BaseModel):
    notice_id: str


class LicenseIssuePayload(BaseModel):
    target_hwid: str
    customer_name: str = "Khách hàng ChaoStudio"
    customer_contact: str = ""
    customer_note: str = ""
    plan: str = "lifetime"
    scope: str = "single_pc"
    duration_days: Optional[int] = None
    duration_seconds: Optional[int] = None
    allowed_voices: Optional[List[str]] = None
    allowed_voice_emotions: Optional[Dict[str, List[str]]] = None
    max_chars_per_job: Optional[int] = None
    max_renders: Optional[int] = None
    force_anti_scam: bool = False
    tier: str = "vip"
    allowed_features: Optional[List[str]] = None
    price_vnd: Optional[int] = None


class CustomerPriceUpdatePayload(BaseModel):
    price_vnd: int


class CustomerProfileUpdatePayload(BaseModel):
    customer_name: Optional[str] = None
    customer_contact: Optional[str] = None
    customer_note: Optional[str] = None


class SellerBackupRestorePayload(BaseModel):
    backup: Dict
    merge: bool = True


class ResumeJobPayload(BaseModel):
    only_failed: bool = False


class PreviewSpokenPayload(BaseModel):
    text: str
    language: str = "vi"
    normalize_numbers: bool = True


class BotConfigUpdatePayload(BaseModel):
    lan_token_enabled: Optional[bool] = None
    regenerate_token: bool = False


class SellerPricingUpdatePayload(BaseModel):
    single_pc: Optional[Dict[str, int]] = None
    lan_server: Optional[Dict[str, int]] = None


class CustomerHwidTransferPayload(BaseModel):
    new_hwid: str
    reason: str = ""


class ContentFilterRuleModel(BaseModel):
    term: str
    replacement: str = ""
    group: str = "custom"
    enabled: bool = True


class ContentFilterUpdatePayload(BaseModel):
    anti_scam_enabled: Optional[bool] = None
    safe_word_mode: Optional[str] = None
    groups: Optional[Dict[str, bool]] = None
    rules: Optional[List[ContentFilterRuleModel]] = None


class ContentScanPayload(BaseModel):
    text: str


class VoiceBlendPreviewPayload(BaseModel):
    voice_a: str
    voice_b: str
    ratio_b: float = 0.45
    pitch_semitones: float = 0.0
    sample_text: str = ""


class VoiceBlendSavePayload(BaseModel):
    new_name: str
    voice_a: str
    voice_b: str
    ratio_b: float = 0.45
    pitch_semitones: float = 0.0
    category: str = ""


class StudioDraftSavePayload(BaseModel):
    id: Optional[str] = None
    title: str = ""
    script_text: str
    script_mode: str = "single"
    selected_profile: str = ""
    selected_emotion: str = "normal"
    speed: float = 1.0
    voice_fx: str = "clean"


class GenerateTakesPayload(BaseModel):
    text: str
    sample_name: str
    emotion: str = "normal"
    speed: float = 1.0
    voice_fx: str = "clean"
    language: str = "vi"


class ApplyTakePayload(BaseModel):
    session_id: str
    take_index: int


class VoiceComboSavePayload(BaseModel):
    name: str
    voices: List[str]
    voice_emotions: Optional[Dict[str, List[str]]] = None


class RetrySingleItemPayload(BaseModel):
    text: Optional[str] = None
    speaker: Optional[str] = None
    emotion: Optional[str] = None
    speed: Optional[float] = None
    gain_db: Optional[float] = None


class AutoCastScriptPayload(BaseModel):
    text: str
    default_narrator: str = ""


class EpisodeInputModel(BaseModel):
    title: str = ""
    text: str
    script_mode: str = "batch"


class EpisodeBatchCreatePayload(BaseModel):
    episodes: List[EpisodeInputModel]
    sample_name: Optional[str] = None
    emotion: str = "normal"
    speed: float = 1.0
    language: str = "vi"
    voice_fx: str = "clean"
    dialogue_gap_sec: float = 0.38
    preset_id: str = "natural"


class VendorContactPayload(BaseModel):
    admin_name: str = "Admin ChaoStudio"
    phone_zalo: str = ""
    contact_link: str = ""
    support_note: str = ""


class LegalAcceptPayload(BaseModel):
    accepted_by: str = "Người sử dụng hợp pháp"
    scrolled_to_end: bool = False


class StorySplitPayload(BaseModel):
    text: str
    max_chars: int = 240


class CommercialExportPayload(BaseModel):
    demo_profiles: List[str] = []
    package_mode: str = "desktop"


class DirectFolderExportPayload(BaseModel):
    target_dir: str
    audio_format: str = "wav"
    include_master: bool = True
    include_items: bool = True
    include_srt: bool = True
    subfolder_name: str = ""


def _is_loopback_request(request: Request) -> bool:
    client_host = (request.client.host if request.client else "") or ""
    return client_host in ("127.0.0.1", "::1", "localhost")


def _require_local_seller(request: Request) -> None:
    if not (is_seller_machine() and _is_loopback_request(request)):
        raise HTTPException(
            status_code=403,
            detail="Trang quản trị cấp mã bản quyền chỉ dành riêng cho máy Chủ sở hữu (localhost).",
        )


def _serve_audio_file_or_mp3(
    wav_path: str,
    metrics: dict,
    stem_name: str,
    fmt: str = "wav",
    download: bool = False,
    trace_id: Optional[str] = None,
):
    req_fmt = (fmt or "wav").strip().lower()
    headers = {"Cache-Control": "no-cache"}
    if metrics:
        headers["X-Audio-Analysis"] = encode_metrics_header(metrics)

    if req_fmt == "mp3":
        mono = load_mono_waveform(wav_path, target_sr=OUTPUT_SAMPLE_RATE)
        mp3_bytes, media_type, ext = encode_audio_bytes(
            mono, sr=OUTPUT_SAMPLE_RATE, fmt="mp3", trace_id=trace_id
        )
        headers["Content-Disposition"] = f'attachment; filename="{stem_name}.{ext}"'
        return Response(content=mp3_bytes, media_type=media_type, headers=headers)

    if download:
        headers["Content-Disposition"] = f'attachment; filename="{stem_name}.wav"'
    return FileResponse(wav_path, media_type="audio/wav", headers=headers)


def _get_current_ui_bundle_id() -> str:
    try:
        mem_assets = getattr(sys, "_chaos_mem_assets", None)
        if isinstance(mem_assets, dict) and "index.html" in mem_assets:
            raw_html = mem_assets["index.html"].decode("utf-8", errors="ignore")
            m = re.search(r"/assets/(index-[^\"']+)", raw_html)
            return m.group(1) if m else "mem"
        idx_path = os.path.join(FRONTEND_DIST_DIR, "index.html")
        if os.path.isfile(idx_path):
            with open(idx_path, "r", encoding="utf-8", errors="ignore") as f:
                raw_html = f.read(2048)
            m = re.search(r"/assets/(index-[^\"']+)", raw_html)
            if m:
                return m.group(1)
            return str(int(os.path.getmtime(idx_path)))
    except Exception:
        pass
    return ""


@router.get("/status")
async def get_system_status(request: Request):
    host_header = request.headers.get("host", "")
    port = DEFAULT_APP_PORT
    if ":" in host_header:
        try:
            req_port = int(host_header.rsplit(":", 1)[1])
            if req_port != 8000:
                port = req_port
        except ValueError:
            pass

    net_bundle = get_cached_network_and_firewall(port)
    lan_interfaces = net_bundle["interfaces"]
    lan_ips = [item["ip"] for item in lan_interfaces] or get_lan_ipv4_list()
    lan_urls = [f"http://{ip}:{port}" for ip in lan_ips]
    fw_status = net_bundle["firewall"]

    raw_dev = getattr(voice_engine.model, "current_device", None) or (
        "cuda:0" if torch.cuda.is_available() else "cpu"
    )
    accel_mode = "gpu" if str(raw_dev).startswith("cuda") else "cpu"

    is_local = _is_loopback_request(request)
    lic_status = get_license_status(is_local_request=is_local)
    legal_status = get_legal_consent_status()
    is_unlocked = bool(lic_status.get("valid") and legal_status.get("accepted"))
    if lic_status.get("valid"):
        voice_engine.sync_licensed_voices_from_vault(lic_status)
    all_profiles = voice_engine.load_profiles()
    accessible_profiles = filter_profiles_by_license(all_profiles, lic_status) if is_unlocked else {}
    total_profiles = len(accessible_profiles)
    is_publisher_edition = bool(lic_status.get("is_seller_machine"))
    dep_mode = get_deployment_mode()
    lan_allowed = is_lan_sharing_allowed(lic_status)

    if is_publisher_edition:
        ed_label = "Bản Quản Trị & Phát Hành"
    elif not lan_allowed or dep_mode == "desktop":
        ed_label = "Bản Ứng Dụng • 1 Máy"
    else:
        ed_label = "Bản Web • Mạng LAN"

    return {
        "brand": BRAND_NAME,
        "version": APP_VERSION,
        "build_version": get_running_build_info().get("current_version", APP_VERSION),
        "ui_bundle_id": _get_current_ui_bundle_id(),
        "edition": "publisher" if is_publisher_edition else ("desktop" if not lan_allowed else "web_lan"),
        "edition_label": ed_label,
        "deployment_mode": dep_mode,
        "lan_allowed": lan_allowed,
        "ready": voice_engine.model is not None and not voice_engine.loading,
        "loading": voice_engine.loading,
        "init_stage": voice_engine.init_stage,
        "asr_ready": getattr(voice_engine.model, "_asr_pipe", None) is not None,
        "error": (
            f"Chưa thể nạp động cơ giọng nói {BRAND_NAME} (hãy kiểm tra kết nối mạng lần đầu hoặc bộ nhớ máy rồi bấm 'Thử nạp lại')."
            if voice_engine.load_error
            else None
        ),
        "acceleration_mode": accel_mode,
        "hardware_accelerated": torch.cuda.is_available(),
        "hardware_name": voice_engine.gpu_info.get("gpu_name", ""),
        "hardware_notice": voice_engine.gpu_info.get("gpu_warning", ""),
        "lan_ips": lan_ips if (is_unlocked and lan_allowed) else [],
        "lan_urls": lan_urls if (is_unlocked and lan_allowed) else [],
        "lan_interfaces": (
            [
                {"adapter": item["adapter"], "ip": item["ip"], "url": f"http://{item['ip']}:{port}"}
                for item in lan_interfaces
            ]
            if (is_unlocked and lan_allowed)
            else []
        ),
        "firewall": fw_status,
        "total_profiles": total_profiles if is_unlocked else 0,
        "cached_prompts": voice_engine.count_cached_prompts() if is_unlocked else 0,
        "active_job": job_manager.get_active_job_summary() if is_unlocked else None,
        "license": lic_status,
        "legal": legal_status,
        "vendor_contact": get_vendor_contact(),
        "has_desktop_app": os.path.isfile(DESKTOP_EXE_FILE),
        "supported_languages": SUPPORTED_LANGUAGES,
        "premium_feature_keys": PREMIUM_FEATURE_KEYS,
        "ai_director": (
            chao_director.get_public_status(
                is_local_admin=is_local,
                client_temp_key=request.headers.get("X-Chao-Client-Gemini-Key", ""),
            )
            if is_unlocked
            else None
        ),
    }


@router.post("/engine/retry")
def retry_voice_engine_startup():
    restarted = voice_engine.retry_background_load()
    return {
        "success": True,
        "restarted": restarted,
        "ready": voice_engine.model is not None and not voice_engine.loading,
        "loading": voice_engine.loading,
        "init_stage": voice_engine.init_stage,
    }


@router.get("/system/update/check")
def check_software_update_endpoint(
    request: Request,
    force: bool = Query(False, description="Bỏ qua cache 15 phút để kiểm tra trực tiếp trên GitHub Releases"),
):
    return check_for_updates(force=bool(force), is_local_request=_is_loopback_request(request))


@router.get("/system/update/status")
def read_software_update_progress():
    return get_update_job_status()


@router.post("/system/update/apply")
def apply_one_click_software_update(request: Request):
    host_header = request.headers.get("host", "")
    port = int(os.environ.get("CHAOS_PORT", str(DEFAULT_APP_PORT)) or DEFAULT_APP_PORT)
    if ":" in host_header:
        try:
            req_p = int(host_header.rsplit(":", 1)[1])
            if req_p > 0:
                port = req_p
        except ValueError:
            pass

    has_active_job = job_manager.get_active_job_summary() is not None
    return trigger_one_click_update(
        is_local_request=_is_loopback_request(request),
        has_active_synthesis_job=has_active_job,
        active_port=port,
    )


@router.get("/license/status")
async def read_license_status(request: Request):
    return {
        "license": get_license_status(is_local_request=_is_loopback_request(request)),
        "legal": get_legal_consent_status(),
    }


@router.post("/license/activate")
def activate_commercial_license(payload: LicenseActivatePayload, request: Request):
    info = activate_license_key(
        payload.license_key,
        accept_terms=False,
        is_local_request=_is_loopback_request(request),
    )
    voice_engine.sync_licensed_voices_from_vault(info)
    return {
        "success": True,
        "license": info,
        "legal": get_legal_consent_status(),
        "requires_legal_modal": True,
    }


@router.post("/license/deactivate")
def deactivate_commercial_license(request: Request):
    info = deactivate_license_key(is_local_request=_is_loopback_request(request))
    return {"success": True, "license": info}


@router.post("/license/ack-notice")
def acknowledge_ui_notice_endpoint(payload: AckUiNoticePayload):
    acked = acknowledge_ui_notice(payload.notice_id)
    return {"success": True, "acknowledged_notices": acked}


@router.get("/seller/info")
def seller_management_info(request: Request):
    _require_local_seller(request)
    from .packager import get_production_packages_status
    from .seller_crm import get_all_voice_combos, get_seller_pricing, list_seller_customers

    profs = voice_engine.load_profiles()
    voice_catalog_details: Dict[str, Dict] = {}
    for k, v in profs.items():
        if not isinstance(v, dict):
            continue
        emos_map = v.get("emotions") if isinstance(v.get("emotions"), dict) else {}
        labels_map = v.get("emotion_labels") if isinstance(v.get("emotion_labels"), dict) else {}
        emo_keys = list(emos_map.keys())
        base_ek = "normal" if "normal" in emos_map else (emo_keys[0] if emo_keys else "normal")
        emo_items = []
        # Đưa giọng gốc lên vị trí đầu tiên để Admin nhìn rõ nhất
        ordered_keys = ([base_ek] + [ek for ek in emo_keys if ek != base_ek]) if emo_keys else ["normal"]
        for ek in ordered_keys:
            custom_meta = labels_map.get(ek) if isinstance(labels_map.get(ek), dict) else {}
            lbl = (
                str(custom_meta.get("label") or "").strip()
                or str((EMOTION_PROFILES.get(ek) or {}).get("label") or "")
                or ("Bình thường" if ek == "normal" else ek)
            )
            emo_items.append(
                {
                    "id": str(ek),
                    "label": lbl,
                    "is_base": str(ek) == str(base_ek),
                }
            )
        voice_catalog_details[k] = {
            "category": str(v.get("category") or ""),
            "royalty_free": bool(v.get("royalty_free")),
            "base_emotion": str(base_ek),
            "emotions": emo_items,
        }

    return {
        "hwid": get_machine_hwid(),
        "deployment_mode": get_deployment_mode(),
        "voices": list(profs.keys()),
        "voice_emotion_counts": {
            k: len((v.get("emotions") or {}))
            for k, v in profs.items()
            if isinstance(v, dict)
        },
        "voice_catalog_details": voice_catalog_details,
        "royalty_free_voices": [
            k for k, v in profs.items() if isinstance(v, dict) and v.get("royalty_free")
        ],
        "voice_combos": get_all_voice_combos(profs),
        "customers_data": list_seller_customers(),
        "pricing_defaults": get_seller_pricing(),
        "premium_feature_keys": PREMIUM_FEATURE_KEYS,
        "vendor_contact": get_vendor_contact(),
        "production_packages": get_production_packages_status(),
    }


@router.put("/seller/contact")
def seller_update_vendor_contact(payload: VendorContactPayload, request: Request):
    _require_local_seller(request)
    saved = save_vendor_contact(
        admin_name=payload.admin_name,
        phone_zalo=payload.phone_zalo,
        contact_link=payload.contact_link,
        support_note=payload.support_note,
    )
    return {"success": True, "vendor_contact": saved}


@router.post("/license/issue")
def seller_issue_commercial_license(payload: LicenseIssuePayload, request: Request):
    _require_local_seller(request)
    from .packager import ensure_production_packages_include_voices
    from .seller_crm import list_seller_customers, record_issued_customer_license

    issued = issue_license_key(
        target_hwid=payload.target_hwid,
        customer_name=payload.customer_name,
        plan=payload.plan,
        scope=payload.scope,
        duration_days=payload.duration_days,
        duration_seconds=payload.duration_seconds,
        allowed_voices=payload.allowed_voices,
        allowed_voice_emotions=payload.allowed_voice_emotions,
        max_chars_per_job=payload.max_chars_per_job,
        max_renders=payload.max_renders,
        force_anti_scam=bool(payload.force_anti_scam),
        tier=payload.tier,
        allowed_features=payload.allowed_features,
    )
    customer_rec = record_issued_customer_license(
        issued,
        customer_contact=payload.customer_contact,
        customer_note=payload.customer_note,
        price_vnd=payload.price_vnd,
    )
    auto_synced, prod_status = ensure_production_packages_include_voices(
        required_voices=issued.get("allowed_voices"),
    )
    return {
        "success": True,
        "issued": issued,
        "customer_record": customer_rec,
        "customers_data": list_seller_customers(),
        "production_auto_synced": auto_synced,
        "production_packages": prod_status,
    }


@router.get("/seller/customers")
def seller_list_customers_endpoint(request: Request):
    _require_local_seller(request)
    from .seller_crm import list_seller_customers

    return list_seller_customers()


@router.get("/seller/customers/export-csv")
def seller_export_customers_csv_endpoint(request: Request):
    _require_local_seller(request)
    from .seller_crm import export_seller_customers_csv_bytes

    csv_bytes, fname = export_seller_customers_csv_bytes()
    return Response(
        content=csv_bytes,
        media_type="text/csv; charset=utf-8",
        headers={
            "Cache-Control": "no-cache",
            "Content-Disposition": f'attachment; filename="{fname}"',
        },
    )


@router.delete("/seller/customers/{customer_id}")
def seller_delete_customer_endpoint(customer_id: str, request: Request):
    _require_local_seller(request)
    from .seller_crm import delete_seller_customer

    return {"success": True, "customers_data": delete_seller_customer(customer_id)}


@router.patch("/seller/customers/{customer_id}/price")
def seller_update_customer_price_endpoint(
    customer_id: str,
    payload: CustomerPriceUpdatePayload,
    request: Request,
):
    _require_local_seller(request)
    from .seller_crm import update_customer_order_price

    return {
        "success": True,
        "customers_data": update_customer_order_price(customer_id, payload.price_vnd),
    }


@router.patch("/seller/customers/{customer_id}/profile")
def seller_update_customer_profile_endpoint(
    customer_id: str,
    payload: CustomerProfileUpdatePayload,
    request: Request,
):
    _require_local_seller(request)
    from .seller_crm import update_customer_profile_info

    return {
        "success": True,
        "customers_data": update_customer_profile_info(
            record_id=customer_id,
            customer_name=payload.customer_name,
            customer_contact=payload.customer_contact,
            customer_note=payload.customer_note,
        ),
    }


@router.get("/seller/backup/export")
def seller_export_master_backup_endpoint(request: Request):
    _require_local_seller(request)
    from .seller_crm import export_seller_master_backup

    raw_bytes, fname = export_seller_master_backup()
    return Response(
        content=raw_bytes,
        media_type="application/json; charset=utf-8",
        headers={
            "Cache-Control": "no-cache",
            "Content-Disposition": f'attachment; filename="{fname}"',
        },
    )


@router.post("/seller/backup/restore")
def seller_restore_master_backup_endpoint(
    payload: SellerBackupRestorePayload,
    request: Request,
):
    _require_local_seller(request)
    from .seller_crm import restore_seller_master_backup

    restored = restore_seller_master_backup(
        bundle=payload.backup,
        merge=bool(payload.merge),
        all_profiles=voice_engine.load_profiles(),
    )
    return {"success": True, **restored}


@router.get("/system/bot-monitor")
def get_system_bot_api_monitor_endpoint(request: Request):
    from .bot_api import get_bot_api_monitor_snapshot

    client_ip = (request.client.host if request.client else "") or ""
    is_local = client_ip in ("127.0.0.1", "::1", "localhost", "")
    snap = get_bot_api_monitor_snapshot()
    if not is_local and snap.get("config", {}).get("lan_access_token"):
        # Ẩn chuỗi khóa bí mật nếu người xem đang truy cập từ máy trạm phụ trong mạng LAN
        tok = str(snap["config"]["lan_access_token"])
        snap["config"] = {
            **snap["config"],
            "lan_access_token": f"{tok[:11]}...{tok[-4:]}" if len(tok) > 15 else "***",
            "masked_remote": True,
        }
    snap["can_edit_config"] = is_local
    return snap


@router.put("/system/bot-config")
def update_system_bot_api_config_endpoint(
    payload: BotConfigUpdatePayload,
    request: Request,
):
    client_ip = (request.client.host if request.client else "") or ""
    if client_ip not in ("127.0.0.1", "::1", "localhost", ""):
        raise HTTPException(
            status_code=403,
            detail="Chỉ máy chủ gốc (localhost) mới được phép thay đổi cài đặt Mã khóa nội bộ LAN.",
        )
    from .bot_api import get_bot_api_monitor_snapshot, save_bot_api_config

    save_bot_api_config(
        lan_token_enabled=payload.lan_token_enabled,
        regenerate_token=bool(payload.regenerate_token),
    )
    return {"success": True, "monitor": get_bot_api_monitor_snapshot()}


@router.post("/system/bot-cache/clear")
def clear_system_bot_api_cache_endpoint(request: Request):
    client_ip = (request.client.host if request.client else "") or ""
    if client_ip not in ("127.0.0.1", "::1", "localhost", ""):
        raise HTTPException(
            status_code=403,
            detail="Chỉ máy chủ gốc (localhost) mới được phép xóa bộ nhớ đệm Bot API.",
        )
    from .bot_api import clear_bot_tts_cache, get_bot_api_monitor_snapshot

    clear_bot_tts_cache()
    return {"success": True, "monitor": get_bot_api_monitor_snapshot()}


@router.post("/text/preview-spoken")
def preview_spoken_vietnamese_text_endpoint(payload: PreviewSpokenPayload):
    require_commercial_access()
    return preview_spoken_script_lines(
        raw_text=payload.text,
        language=payload.language,
        normalize_numbers=bool(payload.normalize_numbers),
    )


@router.put("/seller/pricing")
def seller_update_pricing_defaults_endpoint(
    payload: SellerPricingUpdatePayload,
    request: Request,
):
    _require_local_seller(request)
    from .seller_crm import save_seller_pricing

    raw_map = {}
    if payload.single_pc is not None:
        raw_map["single_pc"] = payload.single_pc
    if payload.lan_server is not None:
        raw_map["lan_server"] = payload.lan_server
    saved = save_seller_pricing(raw_map)
    return {"success": True, "pricing_defaults": saved}


@router.post("/seller/customers/{customer_id}/transfer-hwid")
def seller_transfer_customer_hwid_endpoint(
    customer_id: str,
    payload: CustomerHwidTransferPayload,
    request: Request,
):
    _require_local_seller(request)
    from .seller_crm import list_seller_customers, transfer_customer_hwid

    issued, updated_rec = transfer_customer_hwid(
        record_id=customer_id,
        new_hwid=payload.new_hwid,
        reason=payload.reason,
    )
    return {
        "success": True,
        "issued": issued,
        "customer_record": updated_rec,
        "customers_data": list_seller_customers(),
    }


@router.post("/seller/combos")
def seller_save_voice_combo_endpoint(payload: VoiceComboSavePayload, request: Request):
    _require_local_seller(request)
    from .seller_crm import save_custom_voice_combo

    combos = save_custom_voice_combo(
        payload.name,
        payload.voices,
        voice_engine.load_profiles(),
        voice_emotions=payload.voice_emotions,
    )
    return {"success": True, "voice_combos": combos}


@router.delete("/seller/combos/{combo_id}")
def seller_delete_voice_combo_endpoint(combo_id: str, request: Request):
    _require_local_seller(request)
    from .seller_crm import delete_custom_voice_combo

    combos = delete_custom_voice_combo(combo_id, voice_engine.load_profiles())
    return {"success": True, "voice_combos": combos}


@router.post("/license/prepare-package")
def seller_prepare_commercial_package(payload: CommercialExportPayload, request: Request):
    _require_local_seller(request)
    from .packager import build_commercial_package_zip, get_production_packages_status

    zip_path, zip_filename = build_commercial_package_zip(
        selected_demo_profiles=payload.demo_profiles,
        package_mode=payload.package_mode,
    )
    return {
        "success": True,
        "filename": zip_filename,
        "saved_path": zip_path,
        "package_mode": payload.package_mode,
        "production_packages": get_production_packages_status(),
        "download_url": f"/api/license/download-package/{zip_filename}",
    }


@router.post("/license/build-production")
def seller_build_both_production_folders(payload: CommercialExportPayload, request: Request):
    _require_local_seller(request)
    from .packager import build_both_production_packages

    status_map = build_both_production_packages(selected_demo_profiles=payload.demo_profiles)
    return {
        "success": True,
        "production_packages": status_map,
    }


@router.get("/license/download-package/{filename}")
def seller_download_prepared_package(filename: str, request: Request):
    _require_local_seller(request)
    safe_name = os.path.basename(filename)
    candidate_dirs = [PRODUCTION_DESKTOP_DIR, PRODUCTION_WEB_LAN_DIR, EXPORTS_DIR]
    resolved_zip = None
    for base_d in candidate_dirs:
        cand = os.path.abspath(os.path.join(base_d, safe_name))
        if cand.startswith(os.path.abspath(base_d)) and os.path.isfile(cand):
            resolved_zip = cand
            break
    if not resolved_zip:
        raise HTTPException(status_code=404, detail="Không tìm thấy bản đóng gói yêu cầu.")
    return FileResponse(
        resolved_zip,
        media_type="application/zip",
        filename=safe_name,
        headers={"Content-Disposition": f'attachment; filename="{safe_name}"'},
    )


@router.post("/license/export-package")
def seller_export_commercial_package(payload: CommercialExportPayload, request: Request):
    _require_local_seller(request)
    from .packager import build_commercial_package_zip

    zip_path, zip_filename = build_commercial_package_zip(
        selected_demo_profiles=payload.demo_profiles,
        package_mode=payload.package_mode,
    )
    return FileResponse(
        zip_path,
        media_type="application/zip",
        filename=zip_filename,
        headers={"Content-Disposition": f'attachment; filename="{zip_filename}"'},
    )


@router.post("/desktop/shortcut")
def create_desktop_shortcut_endpoint(request: Request):
    if not _is_loopback_request(request):
        raise HTTPException(
            status_code=403,
            detail="Chỉ có thể tạo biểu tượng Desktop trực tiếp trên máy chủ cài ứng dụng.",
        )
    if not os.path.isfile(DESKTOP_EXE_FILE):
        raise HTTPException(
            status_code=400,
            detail="Bản Web Mạng LAN khởi chạy qua start.bat (không sử dụng file ứng dụng Desktop riêng).",
        )
    from .desktop_app import create_windows_desktop_shortcut

    lnk_path = create_windows_desktop_shortcut()
    return {"success": True, "shortcut_path": lnk_path}


@router.post("/text/split-story")
def split_long_story_endpoint(payload: StorySplitPayload):
    require_commercial_access()
    clamped_max = max(120, min(500, int(payload.max_chars or 240)))
    chunks = split_long_story_into_chunks(payload.text, max_chars=clamped_max)
    return {"chunks": chunks, "count": len(chunks)}


@router.post("/script/auto-cast")
def auto_cast_raw_story_endpoint(payload: AutoCastScriptPayload):
    """Phân vai & đoán cảm xúc tự động 1 chạm từ truyện/kịch bản thô sang cú pháp Đa Vai."""
    require_commercial_access()
    lic_now = get_license_status()
    require_feature_access("multi_speaker", lic_now)
    voice_engine.sync_licensed_voices_from_vault(lic_now)
    accessible = filter_profiles_by_license(voice_engine.load_profiles(), lic_now)
    return auto_cast_raw_story_to_dialogue(
        raw_text=payload.text,
        available_profiles=accessible,
        default_narrator=payload.default_narrator,
    )


@router.post("/text/import-document")
def import_script_from_document_endpoint(file: UploadFile = File(...)):
    """Nhập kịch bản trực tiếp từ file Microsoft Word (.DOCX), Excel (.XLSX), .CSV, .SRT hoặc .TXT."""
    require_commercial_access()
    raw_bytes = file.file.read(MAX_UPLOAD_BYTES + 1)
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Tệp kịch bản tải lên đang trống.")
    if len(raw_bytes) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Tệp kịch bản vượt quá giới hạn 30 MB.")

    lic_now = get_license_status()
    voice_engine.sync_licensed_voices_from_vault(lic_now)
    permitted = filter_profiles_by_license(voice_engine.load_profiles(), lic_now)
    return parse_document_to_studio_script(
        filename=file.filename or "script.txt",
        raw_bytes=raw_bytes,
        known_profiles=list(permitted.keys()),
    )


@router.get("/drafts")
def list_studio_drafts_endpoint():
    require_commercial_access()
    return {"drafts": list_studio_drafts()}


@router.post("/drafts")
def save_studio_draft_endpoint(payload: StudioDraftSavePayload):
    require_commercial_access()
    saved = save_studio_draft(
        title=payload.title,
        script_text=payload.script_text,
        script_mode=payload.script_mode,
        selected_profile=payload.selected_profile,
        selected_emotion=payload.selected_emotion,
        speed=payload.speed,
        voice_fx=payload.voice_fx,
        draft_id=payload.id,
    )
    return {"success": True, "draft": saved, "drafts": list_studio_drafts()}


@router.delete("/drafts/{draft_id}")
def delete_studio_draft_endpoint(draft_id: str):
    require_commercial_access()
    return {"success": True, "drafts": delete_studio_draft(draft_id)}


@router.get("/content-filters")
def read_content_filters_endpoint():
    require_commercial_access()
    return load_content_filter_settings(lic_status=get_license_status())


@router.put("/content-filters")
def update_content_filters_endpoint(payload: ContentFilterUpdatePayload):
    require_commercial_access()
    raw_dict = {}
    if payload.anti_scam_enabled is not None:
        raw_dict["anti_scam_enabled"] = payload.anti_scam_enabled
    if payload.safe_word_mode is not None:
        raw_dict["safe_word_mode"] = payload.safe_word_mode
    if payload.groups is not None:
        raw_dict["groups"] = payload.groups
    if payload.rules is not None:
        raw_dict["rules"] = [
            (r.model_dump() if hasattr(r, "model_dump") else r.dict()) for r in payload.rules
        ]
    saved = save_content_filter_settings(raw_dict, lic_status=get_license_status())
    return {"success": True, **saved}


@router.post("/content-filters/reset")
def reset_content_filters_endpoint():
    require_commercial_access()
    saved = reset_content_filter_settings(lic_status=get_license_status())
    return {"success": True, **saved}


@router.post("/content-filters/scan")
def scan_script_content_endpoint(payload: ContentScanPayload):
    require_commercial_access()
    return scan_script_content(payload.text, lic_status=get_license_status())


@router.post("/legal/accept")
def accept_commercial_legal_terms(payload: LegalAcceptPayload, request: Request):
    legal = accept_legal_terms(
        accepted_by=payload.accepted_by,
        scrolled_to_end=bool(payload.scrolled_to_end),
    )
    lic_now = get_license_status(is_local_request=_is_loopback_request(request))
    if lic_now.get("valid"):
        voice_engine.sync_licensed_voices_from_vault(lic_now)
    return {"success": True, "legal": legal}


@router.post("/cache/clear")
async def clear_voice_cache():
    require_commercial_access()
    removed_prompts = voice_engine.clear_cache()
    removed_jobs = job_manager.clear_finished_jobs()
    return {
        "success": True,
        "removed": removed_prompts,
        "removed_jobs": removed_jobs,
    }


@router.get("/pronunciation-dict")
async def get_custom_pronunciation_dict():
    require_commercial_access()
    return {"entries": load_pronunciation_dict()}


@router.put("/pronunciation-dict")
def update_custom_pronunciation_dict(payload: PronunciationDictPayload):
    require_commercial_access()
    raw_list = [
        (item.model_dump() if hasattr(item, "model_dump") else item.dict())
        for item in payload.entries
    ]
    saved = save_pronunciation_dict(raw_list)
    return {"success": True, "entries": saved}


@router.get("/system/backup/export")
def export_user_studio_backup():
    """
    Sao lưu 1 chạm toàn bộ dữ liệu cá nhân của người dùng ra 1 tệp `.ZIP`:
    - Toàn bộ Giọng mẫu riêng do người dùng tự tải lên / thu âm (`user_created: True`, kèm lời mẫu & phân nhóm).
    - Toàn bộ Từ điển Phát âm Riêng (`pronunciation_dict.json`).
    - Tuyệt đối KHÔNG xuất các file `.wav` thuộc kho giọng bản quyền đóng gói của nhà phát hành (`bundled_demo`).
    """
    require_commercial_access()
    cat = getattr(sys, "_chaos_voice_catalog", None)
    catalog_names_norm = set()
    if isinstance(cat, dict):
        for ck in (cat.get("catalog_profiles") or {}).keys():
            catalog_names_norm.add(voice_engine._norm_profile_name(ck))

    all_profs = voice_engine.load_profiles()
    export_profiles = {}
    wav_files_to_pack = {}

    for pname, pdata in all_profs.items():
        if not isinstance(pdata, dict):
            continue
        if pdata.get("bundled_demo"):
            continue
        norm_p = voice_engine._norm_profile_name(pname)
        is_custom = bool(pdata.get("user_created")) or (
            not is_seller_machine() and norm_p not in catalog_names_norm
        )
        if not is_custom:
            continue

        clean_emos = {}
        for emo_k, wf_name in (pdata.get("emotions") or {}).items():
            base_wf = os.path.basename(str(wf_name or ""))
            full_wf = os.path.join(SAMPLES_DIR, base_wf)
            if base_wf and os.path.isfile(full_wf):
                clean_emos[str(emo_k)] = base_wf
                wav_files_to_pack[base_wf] = full_wf
        if not clean_emos:
            continue

        export_profiles[pname] = {
            "emotions": clean_emos,
            "transcripts": dict(pdata.get("transcripts") or {}),
            "emotion_labels": dict(pdata.get("emotion_labels") or {}),
            "category": str(pdata.get("category") or ""),
            "user_created": True,
        }

    dict_entries = load_pronunciation_dict()
    filter_cfg = load_content_filter_settings(lic_status=get_license_status())
    manifest = {
        "format": "chaostudio_user_backup_v1",
        "brand": BRAND_NAME,
        "version": APP_VERSION,
        "exported_at": int(time.time()),
        "voice_count": len(export_profiles),
        "dict_entry_count": len(dict_entries),
    }

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2))
        zf.writestr("custom_profiles.json", json.dumps(export_profiles, ensure_ascii=False, indent=2))
        zf.writestr("pronunciation_dict.json", json.dumps(dict_entries, ensure_ascii=False, indent=2))
        zf.writestr("content_filters.json", json.dumps(filter_cfg, ensure_ascii=False, indent=2))
        for base_wf, full_wf in wav_files_to_pack.items():
            zf.write(full_wf, arcname=f"wavs/{base_wf}")

    fname = f"ChaoStudio_Backup_{time.strftime('%Y%m%d_%H%M')}.zip"
    return Response(
        content=buf.getvalue(),
        media_type="application/zip",
        headers={
            "Cache-Control": "no-cache",
            "Content-Disposition": f'attachment; filename="{fname}"',
        },
    )


@router.post("/system/backup/restore")
def restore_user_studio_backup(file: UploadFile = File(...)):
    """
    Khôi phục kho giọng riêng & từ điển phát âm từ tệp `.ZIP` sao lưu của ChaoStudio:
    - Chống Zip-Slip & giới hạn dung lượng giải nén an toàn.
    - Xác thực từng file âm thanh `.wav` bằng DSP (chuẩn hóa 24kHz Mono PCM_16).
    - Không ghi đè lên các giọng mẫu đóng gói bản quyền của nhà phát hành.
    """
    require_commercial_access()
    raw_bytes = file.file.read(MAX_TRANSCRIBE_UPLOAD_BYTES + 1)
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Tệp sao lưu tải lên đang trống.")
    if len(raw_bytes) > MAX_TRANSCRIBE_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Tệp sao lưu vượt quá dung lượng cho phép (120 MB).")

    try:
        zf = zipfile.ZipFile(io.BytesIO(raw_bytes), "r")
    except zipfile.BadZipFile:
        raise HTTPException(status_code=400, detail="Tệp tải lên không phải định dạng .ZIP hợp lệ.")

    with zf:
        total_uncompressed = sum(info.file_size for info in zf.infolist())
        if total_uncompressed > MAX_TRANSCRIBE_UPLOAD_BYTES * 2:
            raise HTTPException(status_code=413, detail="Nội dung giải nén vượt quá giới hạn an toàn.")

        namelist = set(zf.namelist())
        if "manifest.json" not in namelist or (
            "custom_profiles.json" not in namelist and "pronunciation_dict.json" not in namelist
        ):
            raise HTTPException(
                status_code=400,
                detail="Tệp .ZIP này không phải bản sao lưu hợp lệ của ChaoStudio.",
            )

        try:
            raw_profs = (
                json.loads(zf.read("custom_profiles.json").decode("utf-8"))
                if "custom_profiles.json" in namelist
                else {}
            )
        except Exception:
            raw_profs = {}

        try:
            raw_dict = (
                json.loads(zf.read("pronunciation_dict.json").decode("utf-8"))
                if "pronunciation_dict.json" in namelist
                else []
            )
        except Exception:
            raw_dict = []

        cat = getattr(sys, "_chaos_voice_catalog", None)
        protected_voice_norms = set()
        protected_wav_names = set()
        if isinstance(cat, dict):
            for ck, cv in (cat.get("catalog_profiles") or {}).items():
                protected_voice_norms.add(voice_engine._norm_profile_name(ck))
                if isinstance(cv, dict):
                    for cwf in (cv.get("emotions") or {}).values():
                        if cwf:
                            protected_wav_names.add(os.path.basename(str(cwf)).lower())

        restored_voices = 0
        with voice_engine.profile_lock:
            current_profs = voice_engine.load_profiles()
            for ex_k, ex_v in current_profs.items():
                if isinstance(ex_v, dict) and (ex_v.get("bundled_demo") or not ex_v.get("user_created")):
                    if is_seller_machine() or ex_v.get("bundled_demo"):
                        protected_voice_norms.add(voice_engine._norm_profile_name(ex_k))
                        for ewf in (ex_v.get("emotions") or {}).values():
                            if ewf:
                                protected_wav_names.add(os.path.basename(str(ewf)).lower())

            if isinstance(raw_profs, dict):
                for pname, pdata in raw_profs.items():
                    clean_pname = str(pname or "").strip()[:80]
                    if not clean_pname or not isinstance(pdata, dict):
                        continue
                    target_name = clean_pname
                    if voice_engine._norm_profile_name(target_name) in protected_voice_norms:
                        target_name = f"{clean_pname} (Cá nhân)"

                    restored_emos = {}
                    for emo_k, wf_rel in (pdata.get("emotions") or {}).items():
                        base_wf = os.path.basename(str(wf_rel or ""))
                        arc_key = f"wavs/{base_wf}"
                        if not base_wf or arc_key not in namelist:
                            continue
                        wav_bytes = zf.read(arc_key)
                        if not wav_bytes or len(wav_bytes) > MAX_UPLOAD_BYTES:
                            continue

                        safe_stem = re.sub(r'[<>:"/\\|?*]+', "_", target_name.replace(" ", "_"))
                        safe_emo = re.sub(r"[^a-zA-Z0-9_-]+", "", str(emo_k or "normal")) or "normal"
                        dst_wf = f"{safe_stem}_{safe_emo}.wav"
                        if dst_wf.lower() in protected_wav_names:
                            dst_wf = f"user_{dst_wf}"

                        with tempfile.NamedTemporaryFile(delete=False, suffix=".wav") as tmp_w:
                            tmp_w.write(wav_bytes)
                            tmp_w_path = tmp_w.name
                        try:
                            mono_24k = load_mono_waveform(tmp_w_path, target_sr=DEFAULT_SAMPLE_RATE)
                            if len(mono_24k) < int(0.3 * DEFAULT_SAMPLE_RATE):
                                continue
                            sf.write(
                                os.path.join(SAMPLES_DIR, dst_wf),
                                mono_24k,
                                DEFAULT_SAMPLE_RATE,
                                subtype="PCM_16",
                            )
                            restored_emos[safe_emo] = dst_wf
                        finally:
                            if os.path.exists(tmp_w_path):
                                try:
                                    os.remove(tmp_w_path)
                                except OSError:
                                    pass

                    if restored_emos:
                        prev_entry = current_profs.get(target_name) if isinstance(current_profs.get(target_name), dict) else {}
                        merged_emos = dict(prev_entry.get("emotions") or {})
                        merged_emos.update(restored_emos)
                        merged_tx = dict(prev_entry.get("transcripts") or {})
                        for tk, tv in (pdata.get("transcripts") or {}).items():
                            if tv and str(tv).strip():
                                merged_tx[str(tk)] = str(tv).strip()

                        merged_labels = dict(prev_entry.get("emotion_labels") or {})
                        for lk, lv in (pdata.get("emotion_labels") or {}).items():
                            if lk in merged_emos and isinstance(lv, dict):
                                merged_labels[str(lk)] = dict(lv)

                        current_profs[target_name] = {
                            "emotions": merged_emos,
                            "transcripts": merged_tx,
                            "emotion_labels": merged_labels,
                            "category": str(pdata.get("category") or prev_entry.get("category") or ""),
                            "user_created": True,
                            "consent_verified_at": int(time.time()),
                        }
                        restored_voices += 1

            if restored_voices > 0:
                voice_engine.save_profiles(current_profs)
                voice_engine.clear_cache()

        restored_dict_count = 0
        if isinstance(raw_dict, list) and raw_dict:
            existing_dict = load_pronunciation_dict()
            by_term = {str(item.get("term", "")).strip().lower(): dict(item) for item in existing_dict if isinstance(item, dict) and str(item.get("term", "")).strip()}
            for item in raw_dict:
                if not isinstance(item, dict):
                    continue
                term = str(item.get("term") or "").strip()
                pron = str(item.get("pronunciation") or "").strip()
                if not term or not pron:
                    continue
                by_term[term.lower()] = {
                    "term": term,
                    "pronunciation": pron,
                    "enabled": bool(item.get("enabled", True)),
                    "note": str(item.get("note") or ""),
                }
                restored_dict_count += 1
            if restored_dict_count > 0:
                save_pronunciation_dict(list(by_term.values()))

        if "content_filters.json" in namelist:
            try:
                raw_cf = json.loads(zf.read("content_filters.json").decode("utf-8"))
                if isinstance(raw_cf, dict):
                    save_content_filter_settings(raw_cf, lic_status=get_license_status())
            except Exception:
                pass

    return {
        "success": True,
        "restored_voices": restored_voices,
        "restored_dict_entries": restored_dict_count,
    }


@router.get("/profiles")
async def get_profiles(request: Request):
    require_commercial_access()
    lic_status = get_license_status(is_local_request=_is_loopback_request(request))
    voice_engine.sync_licensed_voices_from_vault(lic_status)
    return {"profiles": filter_profiles_by_license(voice_engine.load_profiles(), lic_status)}


@router.post("/profiles")
def create_or_update_profile(
    name: str = Form(...),
    emotion: str = Form("normal"),
    category: Optional[str] = Form(None),
    ref_transcript: Optional[str] = Form(None),
    voice_consent: bool = Form(False),
    file: UploadFile = File(...),
):
    require_commercial_access()
    if not voice_consent:
        raise HTTPException(
            status_code=400,
            detail="Vui lòng tích xác nhận bạn có quyền sử dụng hợp pháp giọng mẫu này theo quy định pháp luật.",
        )

    raw_bytes = file.file.read(MAX_UPLOAD_BYTES + 1)
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="File âm thanh tải lên đang trống hoặc không hợp lệ.")
    if len(raw_bytes) > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=413,
            detail="File âm thanh tải lên vượt quá dung lượng tối đa cho phép (30 MB).",
        )

    suffix = os.path.splitext(file.filename or ".wav")[1] or ".wav"
    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
        tmp.write(raw_bytes)
        tmp_path = tmp.name

    try:
        profile = voice_engine.add_or_update_profile_audio(
            name=name,
            emotion=emotion,
            temp_upload_path=tmp_path,
            ref_transcript=ref_transcript,
            category=category,
            consent_confirmed=True,
        )
        return {"success": True, "profile": profile}
    finally:
        if os.path.exists(tmp_path):
            try:
                os.remove(tmp_path)
            except OSError:
                pass


@router.post("/profiles/evaluate")
def evaluate_uploaded_voice_sample(file: UploadFile = File(...)):
    require_commercial_access()
    raw_bytes = file.file.read(MAX_UPLOAD_BYTES + 1)
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="File âm thanh tải lên đang trống.")
    if len(raw_bytes) > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=413,
            detail="File âm thanh vượt quá dung lượng tối đa cho phép (30 MB).",
        )
    suffix = os.path.splitext(file.filename or ".wav")[1] or ".wav"
    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
        tmp.write(raw_bytes)
        tmp_path = tmp.name

    try:
        mono_24k = load_mono_waveform(tmp_path, target_sr=DEFAULT_SAMPLE_RATE)
        if len(mono_24k) < int(0.3 * DEFAULT_SAMPLE_RATE):
            raise HTTPException(
                status_code=400,
                detail="File tải lên không phải âm thanh hợp lệ, đã bị hỏng hoặc ngắn dưới 0.3 giây.",
            )
        report = evaluate_voice_sample_quality(mono_24k, sr=DEFAULT_SAMPLE_RATE)
        return {"report": report}
    finally:
        if os.path.exists(tmp_path):
            try:
                os.remove(tmp_path)
            except OSError:
                pass


@router.post("/profiles/optimize-sample")
def optimize_uploaded_voice_sample(
    file: UploadFile = File(...),
    trim_start_sec: Optional[float] = Form(-1.0),
    trim_end_sec: Optional[float] = Form(-1.0),
    clean_bgm: Optional[bool] = Form(False),
):
    """Tự động cắt lấy 'Đoạn Mẫu Vàng 6–10 giây' sạch rõ nhất (hỗ trợ lọc giảm tạp âm / nhạc nền) và chấm điểm Trước -> Sau."""
    require_commercial_access()
    raw_bytes = file.file.read(MAX_UPLOAD_BYTES + 1)
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="File âm thanh tải lên đang trống.")
    if len(raw_bytes) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="File âm thanh vượt quá giới hạn 30 MB.")

    suffix = os.path.splitext(file.filename or ".wav")[1] or ".wav"
    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
        tmp.write(raw_bytes)
        tmp_path = tmp.name

    try:
        raw_mono_24k = load_mono_waveform(tmp_path, target_sr=DEFAULT_SAMPLE_RATE)
        if len(raw_mono_24k) < int(0.4 * DEFAULT_SAMPLE_RATE):
            raise HTTPException(status_code=400, detail="File mẫu quá ngắn (dưới 0.4 giây) để tối ưu.")
        orig_rep_before_clean = evaluate_voice_sample_quality(raw_mono_24k, sr=DEFAULT_SAMPLE_RATE)
        if clean_bgm:
            mono_24k = isolate_vocal_from_background_music(tmp_path, target_sr=DEFAULT_SAMPLE_RATE)
            mono_24k = clean_and_trim_reference(mono_24k, sr=DEFAULT_SAMPLE_RATE, apply_denoise=True)
        else:
            mono_24k = raw_mono_24k
        t_start = float(trim_start_sec if trim_start_sec is not None else -1.0)
        t_end = float(trim_end_sec if trim_end_sec is not None else -1.0)
        opt = extract_golden_reference_segment(
            mono_24k,
            sr=DEFAULT_SAMPLE_RATE,
            trim_start_sec=t_start,
            trim_end_sec=t_end,
        )
        opt["original_report"] = orig_rep_before_clean
        trimmed_arr = opt["trimmed_wav"]
        wav_buf = io.BytesIO()
        sf.write(wav_buf, trimmed_arr, DEFAULT_SAMPLE_RATE, format="WAV", subtype="PCM_16")
        b64_wav = base64.b64encode(wav_buf.getvalue()).decode("ascii")
        is_manual = t_start >= 0.0 and t_end > t_start + 0.5
        return {
            "success": True,
            "mode": "manual" if is_manual else "auto_golden",
            "clean_bgm": bool(clean_bgm),
            "start_sec": opt["start_sec"],
            "end_sec": opt["end_sec"],
            "original_duration_sec": opt["original_duration_sec"],
            "trimmed_duration_sec": round(len(trimmed_arr) / float(DEFAULT_SAMPLE_RATE), 2),
            "original_report": opt["original_report"],
            "optimized_report": opt["optimized_report"],
            "audio_base64": b64_wav,
            "mime_type": "audio/wav",
        }
    finally:
        if os.path.exists(tmp_path):
            try:
                os.remove(tmp_path)
            except OSError:
                pass


@router.patch("/profiles/meta")
def update_profile_meta(payload: ProfileMetaUpdatePayload):
    require_commercial_access()
    lic_now = get_license_status()
    voice_engine.sync_licensed_voices_from_vault(lic_now)
    if not is_voice_permitted_by_license(payload.old_name, voice_engine.load_profiles(), lic_now):
        raise HTTPException(
            status_code=403,
            detail="Mã Bản Quyền hiện tại không bao gồm quyền chỉnh sửa giọng mẫu này.",
        )
    return voice_engine.update_profile_metadata(
        old_name=payload.old_name,
        new_name=payload.new_name,
        category=payload.category,
    )


@router.post("/profiles/blend-preview")
def preview_blended_character_voice(payload: VoiceBlendPreviewPayload):
    """Nghe thử màu giọng nhân vật mới được pha trộn từ 2 nhân vật nguồn (`Voice Blender`)."""
    require_commercial_access()
    lic_now = get_license_status()
    require_feature_access("voice_changer_blend", lic_now)
    voice_engine.sync_licensed_voices_from_vault(lic_now)
    all_profs = voice_engine.load_profiles()
    for vname in (payload.voice_a, payload.voice_b):
        if not is_voice_permitted_by_license(vname, all_profs, lic_now):
            raise HTTPException(
                status_code=403,
                detail=f"Mã Bản Quyền hiện tại không bao gồm quyền sử dụng giọng '{vname}'.",
            )

    blended_24k, carrier_tx = voice_engine.build_blended_voice_reference(
        voice_a=payload.voice_a,
        voice_b=payload.voice_b,
        ratio_b=payload.ratio_b,
        pitch_semitones=payload.pitch_semitones,
    )
    test_text = (payload.sample_text or "").strip()
    if test_text and voice_engine.model is not None and not voice_engine.loading:
        filtered_txt = enforce_and_filter_script_before_synthesis(test_text[:280], lic_status=lic_now)
        check_and_consume_license_quota(filtered_txt, consume_renders=1)
        with tempfile.NamedTemporaryFile(delete=False, suffix=".wav") as tmp_ref:
            sf.write(tmp_ref.name, blended_24k, DEFAULT_SAMPLE_RATE, subtype="PCM_16")
            tmp_ref_path = tmp_ref.name
        try:
            out_wav, out_sr = voice_engine.synthesize(
                raw_text=filtered_txt,
                ref_path=tmp_ref_path,
                is_temp_ref=True,
                emotion="normal",
                has_dedicated_emotion=True,
                speed=1.0,
                temperature=0.30,
                denoise=True,
                render_device="auto",
                guidance_scale=2.45,
                num_steps=None,
                class_temperature=0.0,
                timbre_match=False,
                normalize_numbers=True,
                normalize_lufs=True,
                voice_fx="clean",
                seed=42,
                custom_ref_text=carrier_tx or None,
                preset_id="similarity",
            )
        finally:
            if os.path.exists(tmp_ref_path):
                try:
                    os.remove(tmp_ref_path)
                except OSError:
                    pass
    else:
        out_wav, out_sr = blended_24k, DEFAULT_SAMPLE_RATE

    buf = io.BytesIO()
    sf.write(buf, out_wav, out_sr, format="WAV", subtype="PCM_16")
    return Response(content=buf.getvalue(), media_type="audio/wav")


@router.post("/profiles/blend-save")
def save_blended_character_voice(payload: VoiceBlendSavePayload):
    """Lưu thẳng Giọng Nhân Vật Pha Trộn mới vào Kho Giọng cá nhân."""
    require_commercial_access()
    lic_now = get_license_status()
    require_feature_access("voice_changer_blend", lic_now)
    voice_engine.sync_licensed_voices_from_vault(lic_now)
    all_profs = voice_engine.load_profiles()
    for vname in (payload.voice_a, payload.voice_b):
        if not is_voice_permitted_by_license(vname, all_profs, lic_now):
            raise HTTPException(
                status_code=403,
                detail=f"Mã Bản Quyền hiện tại không bao gồm quyền sử dụng giọng '{vname}'.",
            )
    saved = voice_engine.save_blended_voice_profile(
        new_name=payload.new_name,
        voice_a=payload.voice_a,
        voice_b=payload.voice_b,
        ratio_b=payload.ratio_b,
        pitch_semitones=payload.pitch_semitones,
        category=payload.category,
    )
    return {"success": True, **saved}


@router.delete("/profiles")
def delete_profile_endpoint(
    sample_name: str = Query(...),
    emotion: Optional[str] = Query(None),
):
    require_commercial_access()
    lic_now = get_license_status()
    voice_engine.sync_licensed_voices_from_vault(lic_now)
    if not is_voice_permitted_by_license(sample_name, voice_engine.load_profiles(), lic_now):
        raise HTTPException(
            status_code=403,
            detail="Mã Bản Quyền hiện tại không bao gồm quyền thao tác trên giọng mẫu này.",
        )
    return voice_engine.delete_profile_or_emotion(sample_name=sample_name, emotion=emotion)


@router.get("/profiles/transcript")
def get_or_detect_profile_transcript(
    sample_name: str = Query(...),
    emotion: str = Query("normal"),
):
    require_commercial_access()
    lic_now = get_license_status()
    voice_engine.sync_licensed_voices_from_vault(lic_now)
    if not is_voice_permitted_by_license(sample_name, voice_engine.load_profiles(), lic_now):
        raise HTTPException(
            status_code=403,
            detail="Mã Bản Quyền hiện tại không bao gồm quyền sử dụng giọng mẫu này.",
        )
    return voice_engine.inspect_or_transcribe_profile(sample_name, emotion)


@router.put("/profiles/transcript")
def save_profile_transcript(payload: TranscriptUpdatePayload):
    require_commercial_access()
    lic_now = get_license_status()
    voice_engine.sync_licensed_voices_from_vault(lic_now)
    if not is_voice_permitted_by_license(payload.sample_name, voice_engine.load_profiles(), lic_now):
        raise HTTPException(
            status_code=403,
            detail="Mã Bản Quyền hiện tại không bao gồm quyền chỉnh sửa giọng mẫu này.",
        )
    return voice_engine.save_custom_profile_transcript(
        sample_name=payload.sample_name,
        emotion=payload.emotion,
        transcript=payload.transcript,
    )


@router.get("/samples")
async def list_raw_samples(request: Request):
    require_commercial_access()
    lic_status = get_license_status(is_local_request=_is_loopback_request(request))
    voice_engine.sync_licensed_voices_from_vault(lic_status)
    permitted = filter_profiles_by_license(voice_engine.load_profiles(), lic_status)
    allowed_files: set[str] = set()
    for pdata in permitted.values():
        if isinstance(pdata, dict):
            for wfn in (pdata.get("emotions") or {}).values():
                if wfn and wfn.lower().endswith(".wav"):
                    allowed_files.add(wfn[:-4])
    files = [f[:-4] for f in os.listdir(SAMPLES_DIR) if f.lower().endswith(".wav") and f[:-4] in allowed_files]
    return {"samples": files}


@router.get("/reference-audio")
def get_reference_audio_preview(
    sample_name: str = Query(..., description="Tên nhân vật trong kho mẫu"),
    emotion: str = Query("normal", description="Cảm xúc của nhân vật"),
    cleaned: bool = Query(True, description="Xem mẫu đã qua bộ lọc chuẩn hóa hay mẫu thô"),
):
    require_commercial_access()
    lic_now = get_license_status()
    voice_engine.sync_licensed_voices_from_vault(lic_now)
    if not is_voice_permitted_by_license(sample_name, voice_engine.load_profiles(), lic_now):
        raise HTTPException(
            status_code=403,
            detail="Mã Bản Quyền hiện tại không bao gồm quyền nghe hoặc sử dụng giọng mẫu này.",
        )
    wav_path, actual_emotion = voice_engine.resolve_profile_wav_path(sample_name, emotion)
    mono = load_mono_waveform(wav_path, target_sr=DEFAULT_SAMPLE_RATE, max_duration_sec=75.0)
    real_dur = len(mono) / float(max(1, DEFAULT_SAMPLE_RATE))

    if cleaned:
        preview_wav = clean_and_trim_reference(
            mono,
            sr=DEFAULT_SAMPLE_RATE,
            apply_denoise=True,
            skip_window_crop=(real_dur <= 15.0),
        )
    else:
        preview_wav = mono[: int(15.0 * DEFAULT_SAMPLE_RATE)]

    metrics = analyze_audio_signal(preview_wav, sr=DEFAULT_SAMPLE_RATE)
    metrics["source_type"] = "reference"
    metrics["label"] = f"{sample_name} ({actual_emotion})"

    buf = io.BytesIO()
    sf.write(buf, preview_wav, DEFAULT_SAMPLE_RATE, format="WAV", subtype="PCM_16")

    return Response(
        content=buf.getvalue(),
        media_type="audio/wav",
        headers={"X-Audio-Analysis": encode_metrics_header(metrics)},
    )


@router.get("/jobs")
async def list_recent_jobs():
    require_commercial_access()
    return {"jobs": job_manager.list_jobs_history()}


@router.post("/audio/transcribe")
def transcribe_uploaded_audio_to_script(
    file: UploadFile = File(...),
    pause_split_sec: Optional[float] = Form(0.32),
    isolate_vocals: Optional[bool] = Form(False),
):
    """Bóc băng file âm thanh/video có sẵn thành từng dòng thoại & phụ đề .SRT khớp mốc giây CapCut."""
    require_commercial_access()
    require_feature_access("voice_changer_blend")
    raw_bytes = file.file.read(MAX_TRANSCRIBE_UPLOAD_BYTES + 1)
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Tệp âm thanh tải lên đang trống.")
    if len(raw_bytes) > MAX_TRANSCRIBE_UPLOAD_BYTES:
        raise HTTPException(
            status_code=413,
            detail="Tệp âm thanh/video vượt quá dung lượng tối đa cho phép (120 MB).",
        )

    ext = os.path.splitext(file.filename or ".wav")[1].lower() or ".wav"
    tmp_path = ""
    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix=ext) as tmp_in:
            tmp_in.write(raw_bytes)
            tmp_path = tmp_in.name
        result = voice_engine.transcribe_audio_to_script(
            audio_path=tmp_path,
            pause_split_sec=pause_split_sec if pause_split_sec is not None else 0.32,
            isolate_vocals=bool(isolate_vocals),
        )
        result["source_filename"] = file.filename or f"audio{ext}"
        return result
    finally:
        if tmp_path and os.path.exists(tmp_path):
            try:
                os.remove(tmp_path)
            except OSError:
                pass


@router.get("/voice-styles")
async def list_voice_style_presets():
    """Trả về danh sách các kiểu Phong cách Biến đổi Giọng (Voice-to-Voice Style Transfer)."""
    require_commercial_access()
    styles = [
        {"id": sid, **scfg}
        for sid, scfg in VOICE_STYLE_PRESETS.items()
    ]
    return {"styles": styles}


@router.post("/voice-convert")
def convert_voice_and_style(
    source_file: Optional[UploadFile] = File(None),
    override_script: Optional[str] = Form(None),
    target_sample_name: Optional[str] = Form(None),
    target_voice_file: Optional[UploadFile] = File(None),
    target_voice_consent: Optional[bool] = Form(False),
    style_id: Optional[str] = Form("keep_natural"),
    timing_mode: Optional[str] = Form("sync_original"),
    speed: Optional[float] = Form(1.0),
    emotion_override: Optional[str] = Form(None),
    voice_fx_override: Optional[str] = Form(None),
    render_device: Optional[str] = Form("auto"),
    seed: Optional[int] = Form(42),
    isolate_vocals: Optional[bool] = Form(False),
):
    """
    Biến đổi trực tiếp từ một tệp âm thanh / bản thu giọng nói gốc sang Giọng nhân vật khác & Phong cách khác:
    1. Nếu truyền `source_file` (và chưa có `override_script`): tự động phân tách khoảng thở VAD + bóc băng Tiếng Việt
       sạch ảo giác kèm mốc thời gian `.SRT` chính xác từng câu.
    2. Áp dụng thông số sắc thái, tiết tấu, độ biểu cảm & không gian âm của `style_id` (Thuyết minh phim, Podcast,
       Phát thanh viên, Cổ trang, Quảng cáo, Xúc động, Thì thầm, Bộ đàm...).
    3. Hỗ trợ 2 chế độ giữ nhịp:
       - `'sync_original'` : Khớp khít mốc thời gian từng câu của file gốc (WSOLA Time-Sync cho video CapCut).
       - `'natural_style'` : Thả nhịp đọc & khoảng nghỉ tự nhiên theo đúng phong cách mới.
    """
    require_commercial_access()
    require_feature_access("voice_changer_blend")

    target_name = (target_sample_name or "").strip() or None
    uploaded_target_bytes = None
    uploaded_target_ext = ".wav"

    if target_name:
        lic_now = get_license_status()
        voice_engine.sync_licensed_voices_from_vault(lic_now)
        if not is_voice_permitted_by_license(target_name, voice_engine.load_profiles(), lic_now):
            raise HTTPException(
                status_code=403,
                detail=f"Mã Bản Quyền hiện tại không bao gồm quyền chuyển sang giọng mẫu '{target_name}'.",
            )
    elif target_voice_file is not None:
        if not target_voice_consent:
            raise HTTPException(
                status_code=400,
                detail="Vui lòng tích xác nhận quyền sử dụng hợp pháp đối với tệp giọng đích tải lên.",
            )
        uploaded_target_bytes = target_voice_file.file.read(MAX_UPLOAD_BYTES + 1)
        if not uploaded_target_bytes:
            raise HTTPException(status_code=400, detail="Tệp giọng mẫu đích tải lên đang trống.")
        if len(uploaded_target_bytes) > MAX_UPLOAD_BYTES:
            raise HTTPException(status_code=413, detail="Tệp giọng mẫu đích vượt quá 30 MB.")
        uploaded_target_ext = os.path.splitext(target_voice_file.filename or ".wav")[1] or ".wav"
    else:
        raise HTTPException(
            status_code=400,
            detail="Vui lòng chọn Giọng đích trong Kho Giọng hoặc tải lên tệp mẫu giọng đích.",
        )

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
        resolved_mode = "srt" if is_srt_script else (
            "batch" if len([ln for ln in clean_override.splitlines() if ln.strip()]) > 1 else "single"
        )
    else:
        if source_file is None:
            raise HTTPException(
                status_code=400,
                detail="Vui lòng tải lên tệp âm thanh/video gốc hoặc thu âm giọng cần biến đổi.",
            )
        src_bytes = source_file.file.read(MAX_TRANSCRIBE_UPLOAD_BYTES + 1)
        if not src_bytes:
            raise HTTPException(status_code=400, detail="Tệp âm thanh nguồn đang trống.")
        if len(src_bytes) > MAX_TRANSCRIBE_UPLOAD_BYTES:
            raise HTTPException(
                status_code=413,
                detail="Tệp âm thanh/video nguồn vượt quá dung lượng tối đa (120 MB).",
            )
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
            if seg_cnt > 1:
                script_for_job = transcription_payload["lines_text"]
                resolved_mode = "batch"
            else:
                script_for_job = transcription_payload["merged_text"]
                resolved_mode = "single"

    user_spd = max(0.5, min(1.8, float(speed if speed is not None else 1.0)))
    final_speed = round(float(max(0.55, min(1.85, user_spd * float(style_cfg["speed_mul"])))), 3)
    final_emo = (emotion_override or "").strip().lower() or str(style_cfg["emotion"])
    final_fx = (voice_fx_override or "").strip().lower() or str(style_cfg["voice_fx"])

    lic_active = get_license_status()
    script_for_job = enforce_and_filter_script_before_synthesis(script_for_job, lic_status=lic_active)
    check_and_consume_license_quota(script_for_job, consume_renders=1)

    job = job_manager.create_job(
        raw_text=script_for_job,
        is_batch=resolved_mode in ("batch", "srt"),
        script_mode=resolved_mode,
        sample_name=target_name,
        emotion=final_emo,
        speed=final_speed,
        temperature=float(style_cfg["temperature"]),
        denoise=True,
        render_device=render_device or "auto",
        guidance_scale=float(style_cfg["guidance_scale"]),
        num_steps=None,
        class_temperature=0.0,
        timbre_match=False,
        normalize_numbers=True,
        normalize_lufs=True,
        voice_fx=final_fx,
        dialogue_gap_sec=float(style_cfg["gap_sec"]),
        seed=seed if seed is not None else 42,
        preset_id="similarity" if final_emo == "normal" else "studio",
        custom_ref_text=None,
        uploaded_bytes=uploaded_target_bytes,
        uploaded_ext=uploaded_target_ext,
    )
    return {
        "job": job,
        "transcription": transcription_payload,
        "applied_style": {
            "id": resolved_style_key,
            "timing_mode": resolved_timing,
            **style_cfg,
        },
    }


@router.post("/jobs")
def create_background_job(
    request: Request,
    text: str = Form(...),
    is_batch: bool = Form(False),
    script_mode: Optional[str] = Form(None),
    file: Optional[UploadFile] = File(None),
    sample_name: Optional[str] = Form(None),
    emotion: Optional[str] = Form("normal"),
    speed: Optional[float] = Form(1.0),
    temperature: Optional[float] = Form(0.30),
    denoise: Optional[bool] = Form(True),
    render_device: Optional[str] = Form("auto"),
    guidance_scale: Optional[float] = Form(2.45),
    num_steps: Optional[int] = Form(0),
    class_temperature: Optional[float] = Form(0.0),
    timbre_match: Optional[bool] = Form(False),
    normalize_numbers: Optional[bool] = Form(True),
    normalize_lufs: Optional[bool] = Form(True),
    target_lufs: Optional[float] = Form(TARGET_LUFS),
    pause_scale: Optional[float] = Form(1.0),
    voice_fx: Optional[str] = Form("clean"),
    dialogue_gap_sec: Optional[float] = Form(0.38),
    seed: Optional[int] = Form(42),
    preset_id: Optional[str] = Form("similarity"),
    custom_ref_text: Optional[str] = Form(None),
    language: Optional[str] = Form("vi"),
    cinematic_acting: Optional[bool] = Form(False),
):
    require_commercial_access()
    lic_active = get_license_status(is_local_request=_is_loopback_request(request))
    clean_lang = (language or "vi").strip().lower()
    if clean_lang not in SUPPORTED_LANGUAGES:
        clean_lang = "vi"
    if clean_lang != "vi":
        require_feature_access("multilingual", lic_active)
    if (script_mode or "").strip().lower() == "dialogue":
        require_feature_access("multi_speaker", lic_active)
    if bool(cinematic_acting):
        require_feature_access("ai_director", lic_active)
    filtered_text = enforce_and_filter_script_before_synthesis(text, lic_status=lic_active)
    check_and_consume_license_quota(filtered_text, consume_renders=1)

    uploaded_bytes = None
    uploaded_ext = ".wav"
    if file is not None and not sample_name:
        uploaded_bytes = file.file.read(MAX_UPLOAD_BYTES + 1)
        if not uploaded_bytes:
            raise HTTPException(status_code=400, detail="File âm thanh mẫu tải lên đang trống.")
        if len(uploaded_bytes) > MAX_UPLOAD_BYTES:
            raise HTTPException(
                status_code=413,
                detail="File âm thanh mẫu vượt quá dung lượng tối đa cho phép (30 MB).",
            )
        uploaded_ext = os.path.splitext(file.filename or ".wav")[1] or ".wav"

    safe_speed = max(0.5, min(2.0, float(speed if speed is not None else 1.0)))
    safe_temp = max(0.0, min(1.5, float(temperature if temperature is not None else 0.30)))
    safe_guidance = max(1.0, min(5.0, float(guidance_scale if guidance_scale is not None else 2.45)))
    safe_cls_temp = max(0.0, min(1.0, float(class_temperature if class_temperature is not None else 0.0)))
    safe_gap = max(0.0, min(5.0, float(dialogue_gap_sec if dialogue_gap_sec is not None else 0.38)))
    safe_target_lufs = max(-24.0, min(-11.0, float(target_lufs if target_lufs is not None else TARGET_LUFS)))
    safe_pause_scale = max(0.45, min(2.2, float(pause_scale if pause_scale is not None else 1.0)))

    job = job_manager.create_job(
        raw_text=filtered_text,
        is_batch=bool(is_batch),
        script_mode=script_mode,
        sample_name=sample_name,
        emotion=emotion or "normal",
        speed=safe_speed,
        temperature=safe_temp,
        denoise=True if denoise is None else bool(denoise),
        render_device=render_device or "auto",
        guidance_scale=safe_guidance,
        num_steps=max(4, min(64, int(num_steps))) if (num_steps and num_steps > 0) else None,
        class_temperature=safe_cls_temp,
        timbre_match=False if timbre_match is None else bool(timbre_match),
        normalize_numbers=True if normalize_numbers is None else bool(normalize_numbers),
        normalize_lufs=True if normalize_lufs is None else bool(normalize_lufs),
        target_lufs=safe_target_lufs,
        pause_scale=safe_pause_scale,
        voice_fx=voice_fx or "clean",
        dialogue_gap_sec=safe_gap,
        seed=seed if seed is not None else 42,
        preset_id=preset_id or "similarity",
        custom_ref_text=custom_ref_text,
        uploaded_bytes=uploaded_bytes,
        uploaded_ext=uploaded_ext,
        language=clean_lang,
        cinematic_acting=bool(cinematic_acting),
        client_gemini_key=request.headers.get("X-Chao-Client-Gemini-Key", ""),
    )
    return {"job": job}


@router.get("/jobs/latest")
async def get_latest_background_job():
    require_commercial_access()
    return {"job": job_manager.get_latest_job()}


@router.get("/jobs/{job_id}")
async def get_background_job_detail(job_id: str):
    require_commercial_access()
    return {"job": job_manager.get_job(job_id)}


@router.delete("/jobs/{job_id}")
def delete_background_job(job_id: str):
    require_commercial_access()
    return job_manager.delete_job(job_id)


@router.post("/jobs/{job_id}/cancel")
def cancel_background_job(job_id: str):
    require_commercial_access()
    return {"job": job_manager.cancel_job(job_id)}


@router.post("/jobs/{job_id}/resume")
def resume_background_job(
    job_id: str,
    payload: Optional[ResumeJobPayload] = Body(default=None),
):
    require_commercial_access()
    only_failed = bool(payload.only_failed) if payload else False
    return {"job": job_manager.resume_job(job_id, only_failed=only_failed)}


@router.get("/jobs/{job_id}/items/{item_index}/audio")
def get_job_item_audio(
    job_id: str,
    item_index: int,
    format: str = Query("wav"),
    download: bool = Query(False),
):
    require_commercial_access()
    wav_path, metrics, stem_name = job_manager.get_item_audio_file(job_id, item_index)
    return _serve_audio_file_or_mp3(
        wav_path,
        metrics,
        stem_name,
        fmt=format,
        download=download,
        trace_id=f"{job_id}-item{item_index + 1:02d}",
    )


@router.get("/jobs/{job_id}/master-audio")
def get_job_master_audio(
    job_id: str,
    format: str = Query("wav"),
    download: bool = Query(False),
):
    require_commercial_access()
    master_path, metrics, stem_name = job_manager.get_master_audio_file(job_id)
    return _serve_audio_file_or_mp3(
        master_path,
        metrics,
        stem_name,
        fmt=format,
        download=download,
        trace_id=f"{job_id}-master",
    )


@router.get("/jobs/{job_id}/srt")
def download_job_subtitles_srt(
    job_id: str,
    style: str = Query("standard", description="'standard' (từng câu đầy đủ) hoặc 'short' (nhịp ngắn 3-5 chữ TikTok/Shorts)"),
    max_words: int = Query(4, ge=2, le=8),
):
    require_commercial_access()
    srt_bytes, filename = job_manager.get_srt_content(job_id, style=style, max_words=max_words)
    return Response(
        content=srt_bytes,
        media_type="application/x-subrip; charset=utf-8",
        headers={
            "Cache-Control": "no-cache",
            "Content-Disposition": f'attachment; filename="{filename}"',
        },
    )


@router.post("/jobs/{job_id}/items/{item_index}/retry")
def retry_job_single_item(
    job_id: str,
    item_index: int,
    payload: Optional[RetrySingleItemPayload] = Body(default=None),
):
    require_commercial_access()
    edited_txt = payload.text if payload else None
    if edited_txt is not None:
        lic_active = get_license_status()
        edited_txt = enforce_and_filter_script_before_synthesis(edited_txt, lic_status=lic_active)
        check_and_consume_license_quota(edited_txt, consume_renders=1)
    else:
        check_and_consume_license_quota("retry", consume_renders=1)
    return {
        "job": job_manager.retry_single_item(
            job_id,
            item_index,
            new_text=edited_txt,
            new_speaker=payload.speaker if payload else None,
            new_emotion=payload.emotion if payload else None,
            new_speed=payload.speed if payload else None,
            new_gain_db=payload.gain_db if payload else None,
        )
    }


@router.post("/takes/generate")
def generate_three_acting_takes_endpoint(payload: GenerateTakesPayload):
    require_commercial_access()
    lic_active = get_license_status()
    clean_lang = (payload.language or "vi").strip().lower()
    if clean_lang not in SUPPORTED_LANGUAGES:
        clean_lang = "vi"
    if clean_lang != "vi":
        require_feature_access("multilingual", lic_active)
    filtered_txt = enforce_and_filter_script_before_synthesis(payload.text, lic_status=lic_active)
    check_and_consume_license_quota(filtered_txt, consume_renders=1)
    return job_manager.generate_three_acting_takes(
        text=filtered_txt,
        sample_name=payload.sample_name,
        emotion=payload.emotion,
        speed=payload.speed,
        voice_fx=payload.voice_fx,
        language=clean_lang,
    )


@router.get("/takes/{session_id}/{take_index}/audio")
def get_acting_take_audio_endpoint(
    session_id: str,
    take_index: int,
    format: str = Query("wav"),
    download: bool = Query(False),
):
    require_commercial_access()
    wav_path, metrics, stem_name = job_manager.get_take_audio_file(session_id, take_index)
    return _serve_audio_file_or_mp3(
        wav_path,
        metrics,
        stem_name,
        fmt=format,
        download=download,
        trace_id=f"{session_id}-t{take_index + 1}",
    )


@router.post("/jobs/{job_id}/items/{item_index}/apply-take")
def apply_acting_take_to_job_item_endpoint(
    job_id: str,
    item_index: int,
    payload: ApplyTakePayload,
):
    require_commercial_access()
    return {
        "job": job_manager.apply_take_to_job_item(
            job_id=job_id,
            item_index=item_index,
            session_id=payload.session_id,
            take_index=payload.take_index,
        )
    }


@router.get("/jobs/{job_id}/zip")
def download_job_batch_zip(
    job_id: str,
    format: str = Query("wav"),
    by_speaker: bool = Query(False, description="Phân thư mục riêng theo từng Nhân vật để kéo tách Track CapCut/Premiere"),
):
    require_commercial_access()
    zip_bytes, filename = job_manager.build_batch_zip_bytes(
        job_id,
        audio_format=format,
        group_by_speaker=bool(by_speaker),
    )
    return Response(
        content=zip_bytes,
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/jobs/{job_id}/timeline")
def download_job_editor_timeline_package(
    job_id: str,
    target: str = Query("premiere", description="'premiere' (Premiere Pro / DaVinci Resolve .XML) hoặc 'capcut' (Dự án CapCut PC .ZIP)"),
):
    """Xuất Timeline Đa Track chuyên nghiệp cho Premiere Pro / DaVinci Resolve (.XML) hoặc CapCut PC (draft_content.json)."""
    require_commercial_access()
    require_feature_access("pro_export_queue")
    zip_bytes, filename = job_manager.export_timeline_package(job_id, editor_target=target)
    return Response(
        content=zip_bytes,
        media_type="application/zip",
        headers={
            "Cache-Control": "no-cache",
            "Content-Disposition": f'attachment; filename="{filename}"',
        },
    )


@router.get("/system/export-folder")
def get_direct_export_folder_info(request: Request):
    """Lấy đường dẫn thư mục ổ cứng hoặc Server NAS đã lưu gần nhất trên máy chủ/ứng dụng cục bộ."""
    is_local = _is_loopback_request(request)
    if not is_local:
        return {"is_local_host": False, "last_export_dir": ""}
    from .desktop_app import get_windows_default_downloads_dir, load_last_export_dir

    remembered = load_last_export_dir() or get_windows_default_downloads_dir()
    return {"is_local_host": True, "last_export_dir": remembered}


@router.post("/system/pick-export-folder")
def pick_direct_export_folder_endpoint(request: Request):
    """Mở hộp thoại Windows Explorer trên máy cục bộ để chọn thư mục ổ cứng hoặc Server NAS (`\\\\IP_NAS\\Share`)."""
    if not _is_loopback_request(request):
        raise HTTPException(
            status_code=403,
            detail="Thao tác mở hộp thoại chọn thư mục trực tiếp chỉ áp dụng trên máy cài đặt chính.",
        )
    require_commercial_access()
    from .desktop_app import pick_windows_export_folder_dialog

    chosen = pick_windows_export_folder_dialog()
    return {"selected_dir": chosen, "cancelled": not bool(chosen)}


@router.post("/jobs/{job_id}/export-to-folder")
def export_job_directly_to_folder_or_nas(
    job_id: str,
    payload: DirectFolderExportPayload,
    request: Request,
):
    """
    Xuất thẳng toàn bộ âm thanh đã tạo (Master + từng câu lẻ + phụ đề `.SRT`) sang ổ cứng hoặc Server NAS
    (`\\\\192.168.1.x\\Share\\...` hoặc ổ mạng ánh xạ `Z:\\...`) bằng luồng hệ điều hành gốc ngoài Chromium Sandbox.
    """
    if not _is_loopback_request(request):
        raise HTTPException(
            status_code=403,
            detail="Chức năng ghi thẳng vào thư mục ổ cứng / Server NAS chỉ thực hiện trực tiếp từ máy chạy ứng dụng.",
        )
    require_commercial_access()

    from .desktop_app import (
        ensure_nas_directory_exists,
        format_nas_write_error_vietnamese,
        save_last_export_dir,
        strip_extended_win32_prefix,
        write_file_to_destination_nas_safe,
    )

    raw_target_dir = (payload.target_dir or "").strip()
    if not raw_target_dir:
        raise HTTPException(
            status_code=400,
            detail="Vui lòng nhập hoặc chọn đường dẫn thư mục ổ cứng / Server NAS (VD: \\\\192.168.1.100\\Share\\Voice hoặc D:\\Voice).",
        )

    clean_sub = re.sub(r'[<>:"/\\|?*\x00-\x1f]+', "_", (payload.subfolder_name or "").strip()).strip(" ._")
    dest_dir_input = os.path.join(raw_target_dir, clean_sub) if clean_sub else raw_target_dir
    fmt = "mp3" if (payload.audio_format or "wav").strip().lower() == "mp3" else "wav"

    job = job_manager.get_job(job_id)
    items = job.get("items") or []
    completed_items = [it for it in items if it.get("status") == "completed"]
    if not completed_items:
        raise HTTPException(status_code=400, detail="Chưa có câu thoại nào hoàn tất trong phiên này để lưu.")

    try:
        norm_dir = ensure_nas_directory_exists(dest_dir_input)
        friendly_dir = strip_extended_win32_prefix(norm_dir)
        saved_files: List[str] = []

        if payload.include_master and job.get("master_audio_url"):
            try:
                m_path, _m_metrics, m_stem = job_manager.get_master_audio_file(job_id)
                safe_m_stem = re.sub(r'[<>:"/\\|?*\x00-\x1f]+', "_", m_stem or "Master").strip(" ._") or "Master"
                m_fname = f"00_{safe_m_stem}.{fmt}"
                m_dest = os.path.join(friendly_dir, m_fname)
                if fmt == "mp3":
                    mono = load_mono_waveform(m_path, target_sr=OUTPUT_SAMPLE_RATE)
                    mp3_bytes, _, _ = encode_audio_bytes(
                        mono, sr=OUTPUT_SAMPLE_RATE, fmt="mp3", trace_id=f"{job_id}-nas-master"
                    )
                    write_file_to_destination_nas_safe(m_dest, raw_bytes=mp3_bytes, remember_dir=False)
                else:
                    write_file_to_destination_nas_safe(m_dest, src_local_file=m_path, remember_dir=False)
                saved_files.append(m_fname)
            except HTTPException:
                pass

        if payload.include_items:
            for it in completed_items:
                idx = int(it.get("index", 0))
                it_wav_path, _it_metrics, it_stem = job_manager.get_item_audio_file(job_id, idx)
                safe_stem = re.sub(r'[<>:"/\\|?*\x00-\x1f]+', "_", it_stem or f"Cau_{idx + 1:02d}").strip(" ._")
                it_fname = f"{safe_stem}.{fmt}"
                it_dest = os.path.join(friendly_dir, it_fname)
                if fmt == "mp3":
                    mono_it = load_mono_waveform(it_wav_path, target_sr=OUTPUT_SAMPLE_RATE)
                    it_mp3, _, _ = encode_audio_bytes(
                        mono_it, sr=OUTPUT_SAMPLE_RATE, fmt="mp3", trace_id=f"{job_id}-nas-{idx + 1:02d}"
                    )
                    write_file_to_destination_nas_safe(it_dest, raw_bytes=it_mp3, remember_dir=False)
                else:
                    write_file_to_destination_nas_safe(it_dest, src_local_file=it_wav_path, remember_dir=False)
                saved_files.append(it_fname)

        if payload.include_srt:
            try:
                srt_std, srt_std_name = job_manager.get_srt_content(job_id, style="standard")
                write_file_to_destination_nas_safe(
                    os.path.join(friendly_dir, srt_std_name),
                    raw_bytes=srt_std,
                    remember_dir=False,
                )
                saved_files.append(srt_std_name)

                srt_short, srt_short_name = job_manager.get_srt_content(job_id, style="short", max_words=4)
                write_file_to_destination_nas_safe(
                    os.path.join(friendly_dir, srt_short_name),
                    raw_bytes=srt_short,
                    remember_dir=False,
                )
                saved_files.append(srt_short_name)
            except Exception:
                pass

        save_last_export_dir(raw_target_dir)
        return {
            "success": True,
            "saved_dir": friendly_dir,
            "saved_count": len(saved_files),
            "files": saved_files,
        }
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=400,
            detail=format_nas_write_error_vietnamese(dest_dir_input, exc),
        )


@router.post("/episodes/batch")
def create_multi_episode_render_queue_endpoint(payload: EpisodeBatchCreatePayload):
    """Xếp hàng từ 2 đến 15 tập kịch bản chạy nối tiếp tự động & gom tải 1 gói .ZIP phân thư mục từng Tập."""
    require_commercial_access()
    lic_active = get_license_status()
    require_feature_access("pro_export_queue", lic_active)

    clean_lang = (payload.language or "vi").strip().lower()
    if clean_lang not in SUPPORTED_LANGUAGES:
        clean_lang = "vi"
    if clean_lang != "vi":
        require_feature_access("multilingual", lic_active)

    prepared_eps: List[Dict] = []
    for idx, ep in enumerate(payload.episodes or []):
        raw_t = (ep.text or "").strip()
        if not raw_t:
            continue
        mode_k = (ep.script_mode or "batch").strip().lower()
        if mode_k == "dialogue":
            require_feature_access("multi_speaker", lic_active)
        filtered_ep = enforce_and_filter_script_before_synthesis(raw_t, lic_status=lic_active)
        check_and_consume_license_quota(filtered_ep, consume_renders=1)
        prepared_eps.append(
            {
                "title": (ep.title or f"Tập {idx + 1}").strip(),
                "raw_text": filtered_ep,
                "script_mode": mode_k,
            }
        )

    if not prepared_eps:
        raise HTTPException(status_code=400, detail="Vui lòng nhập nội dung cho ít nhất 1 tập kịch bản.")

    return job_manager.create_multi_episode_batch(
        episodes=prepared_eps,
        shared_params={
            "sample_name": payload.sample_name,
            "emotion": payload.emotion or "normal",
            "speed": max(0.5, min(2.0, float(payload.speed or 1.0))),
            "language": clean_lang,
            "voice_fx": payload.voice_fx or "clean",
            "dialogue_gap_sec": max(0.0, min(5.0, float(payload.dialogue_gap_sec or 0.38))),
            "preset_id": payload.preset_id or "similarity",
        },
    )


@router.get("/episodes/{batch_group_id}")
def read_multi_episode_queue_status_endpoint(batch_group_id: str):
    require_commercial_access()
    return job_manager.get_episode_batch_status(batch_group_id)


@router.get("/episodes/{batch_group_id}/zip")
def download_multi_episode_queue_zip_endpoint(
    batch_group_id: str,
    format: str = Query("wav"),
):
    require_commercial_access()
    require_feature_access("pro_export_queue")
    zip_bytes, filename = job_manager.build_episode_batch_zip_bytes(batch_group_id, audio_format=format)
    return Response(
        content=zip_bytes,
        media_type="application/zip",
        headers={
            "Cache-Control": "no-cache",
            "Content-Disposition": f'attachment; filename="{filename}"',
        },
    )


@router.post("/clone")
def clone_voice_endpoint(
    text: str = Form(...),
    file: Optional[UploadFile] = File(None),
    sample_name: Optional[str] = Form(None),
    emotion: Optional[str] = Form("normal"),
    speed: Optional[float] = Form(1.0),
    temperature: Optional[float] = Form(0.30),
    denoise: Optional[bool] = Form(True),
    render_device: Optional[str] = Form("auto"),
    guidance_scale: Optional[float] = Form(2.45),
    num_steps: Optional[int] = Form(0),
    class_temperature: Optional[float] = Form(0.0),
    timbre_match: Optional[bool] = Form(False),
    normalize_numbers: Optional[bool] = Form(True),
    normalize_lufs: Optional[bool] = Form(True),
    target_lufs: Optional[float] = Form(TARGET_LUFS),
    pause_scale: Optional[float] = Form(1.0),
    voice_fx: Optional[str] = Form("clean"),
    output_format: Optional[str] = Form("wav"),
    seed: Optional[int] = Form(42),
    custom_ref_text: Optional[str] = Form(None),
    language: Optional[str] = Form("vi"),
):
    require_commercial_access()
    lic_active = get_license_status()
    clean_lang = (language or "vi").strip().lower()
    if clean_lang not in SUPPORTED_LANGUAGES:
        clean_lang = "vi"
    if clean_lang != "vi":
        require_feature_access("multilingual", lic_active)
    filtered_text = enforce_and_filter_script_before_synthesis(text, lic_status=lic_active)
    check_and_consume_license_quota(filtered_text, consume_renders=1)
    is_temp_input = False
    has_dedicated = False
    saved_ref_text = (custom_ref_text or "").strip() or None
    if sample_name:
        voice_engine.sync_licensed_voices_from_vault(get_license_status())
        if not is_voice_permitted_by_license(sample_name, voice_engine.load_profiles()):
            raise HTTPException(
                status_code=403,
                detail=f"Mã Bản Quyền hiện tại không bao gồm quyền sử dụng giọng mẫu '{sample_name}'.",
            )
        ref_path, actual_emotion = voice_engine.resolve_profile_wav_path(sample_name, emotion or "normal")
        has_dedicated = voice_engine.has_dedicated_emotion_sample(sample_name, emotion or "normal")
        if not saved_ref_text:
            saved_ref_text = voice_engine.get_saved_profile_transcript(sample_name, actual_emotion)
    elif file is not None:
        raw_up = file.file.read(MAX_UPLOAD_BYTES + 1)
        if not raw_up:
            raise HTTPException(status_code=400, detail="File âm thanh mẫu tải lên đang trống.")
        if len(raw_up) > MAX_UPLOAD_BYTES:
            raise HTTPException(status_code=413, detail="File âm thanh mẫu vượt quá 30 MB.")
        suffix = os.path.splitext(file.filename or ".wav")[1] or ".wav"
        with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp_in:
            tmp_in.write(raw_up)
            ref_path = tmp_in.name
            is_temp_input = True
        has_dedicated = (emotion or "normal") == "normal"
    else:
        raise HTTPException(status_code=400, detail="Vui lòng chọn nhân vật hoặc tải lên file giọng mẫu.")

    try:
        final_wav, sr = voice_engine.synthesize(
            raw_text=filtered_text,
            ref_path=ref_path,
            is_temp_ref=is_temp_input,
            emotion=emotion or "normal",
            has_dedicated_emotion=has_dedicated,
            speed=speed if speed is not None else 1.0,
            temperature=temperature if temperature is not None else 0.30,
            denoise=True if denoise is None else bool(denoise),
            render_device=render_device or "auto",
            guidance_scale=guidance_scale if guidance_scale is not None else 2.45,
            num_steps=num_steps if (num_steps and num_steps > 0) else None,
            class_temperature=class_temperature if class_temperature is not None else 0.0,
            timbre_match=False if timbre_match is None else bool(timbre_match),
            normalize_numbers=True if normalize_numbers is None else bool(normalize_numbers),
            normalize_lufs=True if normalize_lufs is None else bool(normalize_lufs),
            voice_fx=voice_fx or "clean",
            language=clean_lang,
            seed=seed if (seed is not None and seed > 0) else None,
            custom_ref_text=saved_ref_text,
        )

        metrics = analyze_audio_signal(final_wav, sr=sr)
        metrics["source_type"] = "cloned"
        metrics["label"] = sample_name or "Giọng tải lên"

        trace_id = f"clone-{uuid.uuid4().hex[:10]}"
        audio_bytes, media_type, _ = encode_audio_bytes(
            final_wav, sr=sr, fmt=output_format or "wav", trace_id=trace_id
        )
        return Response(
            content=audio_bytes,
            media_type=media_type,
            headers={"X-Audio-Analysis": encode_metrics_header(metrics)},
        )
    except HTTPException:
        raise
    except Exception as exc:
        print(f"[ChaoStudio] Loi xu ly giong: {exc}")
        raise HTTPException(
            status_code=500,
            detail=f"Hệ thống {BRAND_NAME} không thể xử lý câu thoại này. Vui lòng kiểm tra lại văn bản hoặc giọng mẫu.",
        )
    finally:
        if is_temp_input and os.path.exists(ref_path):
            try:
                os.remove(ref_path)
            except OSError:
                pass


class EmotionForgeSavePayload(BaseModel):
    take_id: str
    save_mode: str = "attach_emotion"  # "attach_emotion" | "new_profile"
    target_profile_name: str = ""
    tag_label: str = ""
    slot_mode: str = "auto_new"        # "auto_new" | "overwrite"
    new_profile_name: str = ""
    category: Optional[str] = None


@router.get("/emotions/catalog")
def get_emotion_forge_catalog_endpoint():
    """Trả về 10 nhóm sắc thái cảm xúc chuẩn kèm công thức mặc định & bộ câu mẫu gợi ý theo từng cảm xúc."""
    require_commercial_access()
    catalog = []
    for ek, cfg in EMOTION_PROFILES.items():
        catalog.append(
            {
                "id": ek,
                "label": cfg.get("label", ek),
                "default_recipe": {
                    "pitch_semitones": float(cfg.get("forge_pitch_st", 0.0)),
                    "warmth_breath": float(cfg.get("forge_warmth", 0.0)),
                    "tremor_intensity": float(cfg.get("forge_tremor", 0.0)),
                    "speed": float(cfg.get("speed_mul", 1.0)),
                },
                "sample_prompts": list(cfg.get("sample_prompts") or []),
            }
        )
    return {"emotions": catalog}


@router.post("/emotions/forge")
def forge_emotion_voice_options_endpoint(
    request: Request,
    base_emotion: str = Form("gentle"),
    sample_name: Optional[str] = Form(None),
    source_emotion: Optional[str] = Form("normal"),
    file: Optional[UploadFile] = File(None),
    voice_consent: Optional[bool] = Form(False),
    preview_text: Optional[str] = Form(None),
    option_count: Optional[int] = Form(3),
    round_index: Optional[int] = Form(0),
    auto_tune: Optional[bool] = Form(True),
    pitch_semitones: Optional[float] = Form(None),
    warmth_breath: Optional[float] = Form(None),
    tremor_intensity: Optional[float] = Form(None),
    speed: Optional[float] = Form(None),
    language: Optional[str] = Form("vi"),
    render_device: Optional[str] = Form("auto"),
):
    """
    Sinh 3 phương án biến thể cảm xúc khác nhau trên mỗi lượt bấm từ 1 giọng gốc (từ Kho Giọng hoặc file tải lên / thu Micro).
    """
    require_commercial_access()
    lic_active = get_license_status(is_local_request=_is_loopback_request(request))

    clean_lang = (language or "vi").strip().lower()
    if clean_lang not in SUPPORTED_LANGUAGES:
        clean_lang = "vi"
    if clean_lang != "vi":
        require_feature_access("multilingual", lic_active)

    clean_sample = (sample_name or "").strip() or None
    tmp_ref_path: Optional[str] = None

    try:
        if file is not None:
            if not voice_consent:
                raise HTTPException(
                    status_code=400,
                    detail="Vui lòng tích xác nhận quyền sử dụng hợp pháp đối với giọng mẫu gốc tải lên.",
                )
            raw_bytes = file.file.read(MAX_UPLOAD_BYTES + 1)
            if not raw_bytes:
                raise HTTPException(status_code=400, detail="File giọng mẫu gốc tải lên đang trống.")
            if len(raw_bytes) > MAX_UPLOAD_BYTES:
                raise HTTPException(status_code=413, detail="File giọng mẫu gốc vượt quá giới hạn 30 MB.")
            ext = os.path.splitext(file.filename or ".wav")[1] or ".wav"
            with tempfile.NamedTemporaryFile(delete=False, suffix=ext) as tmp_f:
                tmp_f.write(raw_bytes)
                tmp_ref_path = tmp_f.name
        elif clean_sample:
            voice_engine.sync_licensed_voices_from_vault(lic_active)
            if not is_voice_permitted_by_license(clean_sample, voice_engine.load_profiles(), lic_active):
                raise HTTPException(
                    status_code=403,
                    detail=f"Mã Bản Quyền hiện tại không bao gồm quyền sử dụng giọng gốc '{clean_sample}'.",
                )
        else:
            raise HTTPException(
                status_code=400,
                detail="Vui lòng chọn Nhân vật gốc trong Kho Giọng hoặc tải lên file mẫu giọng gốc.",
            )

        raw_txt = (preview_text or "").strip()
        if raw_txt:
            raw_txt = enforce_and_filter_script_before_synthesis(raw_txt[:420], lic_status=lic_active)
            check_and_consume_license_quota(raw_txt, consume_renders=1)
        else:
            check_and_consume_license_quota("Câu mẫu thử sắc thái cảm xúc.", consume_renders=1)

        return voice_engine.forge_emotion_options(
            base_emotion=base_emotion,
            sample_name=clean_sample,
            source_emotion=(source_emotion or "normal").strip(),
            temp_ref_path=tmp_ref_path,
            preview_text=raw_txt or None,
            option_count=int(option_count or 3),
            round_index=int(round_index or 0),
            auto_tune=True if auto_tune is None else bool(auto_tune),
            pitch_semitones=pitch_semitones,
            warmth_breath=warmth_breath,
            tremor_intensity=tremor_intensity,
            speed=speed,
            language=clean_lang,
            render_device=render_device or "auto",
        )
    finally:
        if tmp_ref_path and os.path.exists(tmp_ref_path):
            try:
                os.remove(tmp_ref_path)
            except OSError:
                pass


@router.get("/emotions/forge/{take_id}/audio")
def stream_forged_emotion_option_audio(
    take_id: str,
    format: str = Query("wav"),
    download: bool = Query(False),
):
    """Phát hoặc tải về phương án giọng cảm xúc vừa sinh thử (`.WAV` 48kHz hoặc `.MP3`)."""
    require_commercial_access()
    wav_path = voice_engine.get_forged_take_audio_path(take_id, kind="play")
    return _serve_audio_file_or_mp3(
        wav_path=wav_path,
        metrics={},
        stem_name=f"ChaoStudio_EmotionOption_{take_id[:8]}",
        fmt=format,
        download=download,
    )


@router.post("/emotions/forge/save")
def save_forged_emotion_option_endpoint(payload: EmotionForgeSavePayload, request: Request):
    """Gắn Tag cảm xúc (hỗ trợ đa biến thể Nhẹ nhàng 1, Nhẹ nhàng 2...) và lưu vào Nhân vật gốc hoặc tách Nhân vật mới."""
    require_commercial_access()
    lic_now = get_license_status(is_local_request=_is_loopback_request(request))
    voice_engine.sync_licensed_voices_from_vault(lic_now)

    all_profs = voice_engine.load_profiles()
    if payload.save_mode != "new_profile" and payload.target_profile_name:
        matched = voice_engine._match_profile_key(all_profs, payload.target_profile_name)
        if matched and not is_voice_permitted_by_license(matched, all_profs, lic_now):
            raise HTTPException(
                status_code=403,
                detail=f"Mã Bản Quyền hiện tại không bao gồm quyền chỉnh sửa nhân vật '{matched}'.",
            )

    saved = voice_engine.save_forged_emotion_variant(
        take_id=payload.take_id,
        save_mode=payload.save_mode,
        target_profile_name=payload.target_profile_name,
        tag_label=payload.tag_label,
        slot_mode=payload.slot_mode,
        new_profile_name=payload.new_profile_name,
        category=payload.category,
    )
    updated_permitted = filter_profiles_by_license(voice_engine.load_profiles(), lic_now)
    return {
        "success": True,
        "saved": saved,
        "profiles": updated_permitted,
    }


@router.post("/profiles/attach-emotion-file")
def attach_direct_emotion_file_to_profile_endpoint(
    request: Request,
    target_profile_name: str = Form(...),
    base_emotion: str = Form("gentle"),
    tag_label: Optional[str] = Form(""),
    slot_mode: Optional[str] = Form("auto_new"),
    auto_trim_golden: Optional[bool] = Form(True),
    clean_bgm: Optional[bool] = Form(False),
    ref_transcript: Optional[str] = Form(None),
    category: Optional[str] = Form(None),
    voice_consent: bool = Form(False),
    file: UploadFile = File(...),
):
    """
    Thêm trực tiếp tệp âm thanh có sẵn (.WAV / .MP3 / .M4A...) vào mục Sắc thái cảm xúc của nhân vật
    mà KHÔNG cần tạo lại qua AI.
    """
    require_commercial_access()
    if not voice_consent:
        raise HTTPException(
            status_code=400,
            detail="Vui lòng tích xác nhận bạn có quyền sử dụng hợp pháp tệp giọng mẫu này.",
        )

    lic_now = get_license_status(is_local_request=_is_loopback_request(request))
    voice_engine.sync_licensed_voices_from_vault(lic_now)
    all_profs = voice_engine.load_profiles()
    matched = voice_engine._match_profile_key(all_profs, target_profile_name)
    if matched and not is_voice_permitted_by_license(matched, all_profs, lic_now):
        raise HTTPException(
            status_code=403,
            detail=f"Mã Bản Quyền hiện tại không bao gồm quyền chỉnh sửa nhân vật '{matched}'.",
        )

    raw_bytes = file.file.read(MAX_UPLOAD_BYTES + 1)
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="File âm thanh tải lên đang trống.")
    if len(raw_bytes) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="File âm thanh vượt quá dung lượng tối đa cho phép (30 MB).")

    suffix = os.path.splitext(file.filename or ".wav")[1] or ".wav"
    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
        tmp.write(raw_bytes)
        tmp_path = tmp.name

    try:
        saved = voice_engine.attach_direct_emotion_audio_file(
            target_profile_name=target_profile_name,
            temp_upload_path=tmp_path,
            base_emotion=base_emotion,
            tag_label=tag_label or "",
            slot_mode=slot_mode or "auto_new",
            auto_trim_golden=True if auto_trim_golden is None else bool(auto_trim_golden),
            clean_bgm=bool(clean_bgm),
            ref_transcript=ref_transcript,
            category=category,
            consent_confirmed=True,
        )
        updated_permitted = filter_profiles_by_license(voice_engine.load_profiles(), lic_now)
        return {
            "success": True,
            "saved": saved,
            "profiles": updated_permitted,
        }
    finally:
        if os.path.exists(tmp_path):
            try:
                os.remove(tmp_path)
            except OSError:
                pass


# ==============================================================================
# NHÓM API ĐẠO DIỄN CÁO CHAO AI & ĐÚC BỘ MẪU CẢM XÚC ĐIỆN ẢNH
# ==============================================================================


class AiDirectorConfigUpdatePayload(BaseModel):
    preferred_provider: Optional[str] = None
    gemini_api_key: Optional[str] = None
    gemini_text_model: Optional[str] = None
    gemini_tts_model: Optional[str] = None
    local_tier: Optional[str] = None
    allow_lan_client_key: Optional[bool] = None
    cinematic_acting_enabled: Optional[bool] = None


class AiDirectorTestKeyPayload(BaseModel):
    api_key: str = ""


class AiDirectorLocalDownloadPayload(BaseModel):
    tier: str = "lite_1b"


class AiDirectorAssistPayload(BaseModel):
    task_type: str = "act_direct"
    script_text: str = ""
    script_mode: str = "single"
    target_emotion: str = "normal"
    selected_profile: str = ""
    custom_instruction: str = ""
    language: str = "vi"


class AiDirectorQuickAddPronunciationPayload(BaseModel):
    entries: List[PronunciationEntryModel]


class AiDirectorBakeEmotionBankPayload(BaseModel):
    profile_name: str
    emotions: Optional[List[str]] = None
    custom_prompts: Optional[Dict[str, str]] = None
    persona_note: str = ""
    overwrite_existing: bool = False


@router.get("/ai-director/status")
def get_ai_director_status_endpoint(request: Request):
    require_commercial_access()
    is_local = _is_loopback_request(request)
    client_k = request.headers.get("X-Chao-Client-Gemini-Key", "")
    return chao_director.get_public_status(is_local_admin=is_local, client_temp_key=client_k)


@router.put("/ai-director/config")
def update_ai_director_config_endpoint(payload: AiDirectorConfigUpdatePayload, request: Request):
    require_commercial_access()
    is_local = _is_loopback_request(request)
    lic_now = get_license_status(is_local_request=is_local)
    require_feature_access("ai_director", lic_now)

    raw_updates = (
        payload.model_dump(exclude_none=True)
        if hasattr(payload, "model_dump")
        else payload.dict(exclude_none=True)
    )
    updated = chao_director.update_config(raw_updates, is_local_admin=is_local)
    client_k = request.headers.get("X-Chao-Client-Gemini-Key", "")
    if client_k:
        updated = chao_director.get_public_status(is_local_admin=is_local, client_temp_key=client_k)
    return {"success": True, **updated}


@router.post("/ai-director/test-key")
def test_ai_director_google_key_endpoint(payload: AiDirectorTestKeyPayload, request: Request):
    require_commercial_access()
    is_local = _is_loopback_request(request)
    lic_now = get_license_status(is_local_request=is_local)
    require_feature_access("ai_director", lic_now)
    client_k = request.headers.get("X-Chao-Client-Gemini-Key", "")
    return chao_director.test_google_api_connection(
        candidate_key=payload.api_key,
        client_temp_key=client_k,
        is_local_admin=is_local,
    )


@router.post("/ai-director/discover-models")
def discover_ai_director_google_models_endpoint(payload: AiDirectorTestKeyPayload, request: Request):
    require_commercial_access()
    is_local = _is_loopback_request(request)
    lic_now = get_license_status(is_local_request=is_local)
    require_feature_access("ai_director", lic_now)
    client_k = request.headers.get("X-Chao-Client-Gemini-Key", "")
    disc = chao_director.discover_google_models(
        candidate_key=payload.api_key,
        client_temp_key=client_k,
        persist_to_server=bool(is_local and not (payload.api_key or "").strip()),
    )
    return {
        "success": True,
        **disc,
        "status": chao_director.get_public_status(is_local_admin=is_local, client_temp_key=client_k),
    }


@router.post("/ai-director/local-model/download")
def start_local_brain_download_endpoint(payload: AiDirectorLocalDownloadPayload, request: Request):
    require_commercial_access()
    is_local = _is_loopback_request(request)
    if not is_local:
        raise HTTPException(
            status_code=403,
            detail="Chỉ Quản trị viên trên Máy chủ gốc mới được tải dữ liệu Bộ não Cục bộ vào ổ cứng máy chủ.",
        )
    lic_now = get_license_status(is_local_request=True)
    require_feature_access("ai_director", lic_now)
    dl_state = chao_director.start_local_model_download(payload.tier)
    return {"success": True, "download": dl_state}


@router.post("/ai-director/local-model/cancel")
def cancel_local_brain_download_endpoint(request: Request):
    require_commercial_access()
    if not _is_loopback_request(request):
        raise HTTPException(status_code=403, detail="Chỉ Máy chủ gốc mới được dừng tiến trình tải mô hình.")
    return {"success": True, "download": chao_director.cancel_local_model_download()}


@router.delete("/ai-director/local-model/{tier}")
def delete_local_brain_endpoint(tier: str, request: Request):
    require_commercial_access()
    if not _is_loopback_request(request):
        raise HTTPException(status_code=403, detail="Chỉ Máy chủ gốc mới được gỡ dữ liệu Bộ não Cục bộ.")
    res = chao_director.delete_local_model(tier)
    return {"success": True, **res, "status": chao_director.get_public_status(is_local_admin=True)}


@router.post("/ai-director/assist")
def run_ai_director_assistant_endpoint(payload: AiDirectorAssistPayload, request: Request):
    require_commercial_access()
    is_local = _is_loopback_request(request)
    lic_now = get_license_status(is_local_request=is_local)
    require_feature_access("ai_director", lic_now)
    voice_engine.sync_licensed_voices_from_vault(lic_now)
    permitted_profiles = filter_profiles_by_license(voice_engine.load_profiles(), lic_now)
    client_k = request.headers.get("X-Chao-Client-Gemini-Key", "")

    return chao_director.run_director_task(
        task_type=payload.task_type,
        script_text=payload.script_text,
        script_mode=payload.script_mode,
        target_emotion=payload.target_emotion,
        selected_profile=payload.selected_profile,
        available_profiles=permitted_profiles,
        custom_instruction=payload.custom_instruction,
        language=payload.language,
        client_temp_key=client_k,
        lic_status=lic_now,
    )


@router.post("/ai-director/pronunciation-quick-add")
def quick_add_ai_pronunciations_endpoint(payload: AiDirectorQuickAddPronunciationPayload):
    require_commercial_access()
    current = load_pronunciation_dict()
    existing_map = {str(e.get("term") or "").strip().lower(): dict(e) for e in current if e.get("term")}
    added_cnt = 0
    for item in payload.entries:
        t_clean = str(item.term or "").strip()
        p_clean = str(item.pronunciation or "").strip()
        if not t_clean or not p_clean:
            continue
        if t_clean.lower() not in existing_map:
            added_cnt += 1
        existing_map[t_clean.lower()] = {
            "term": t_clean,
            "pronunciation": p_clean,
            "enabled": True,
            "note": str(item.note or "Đề xuất từ Đạo diễn Cáo Chao").strip(),
        }
    saved = save_pronunciation_dict(list(existing_map.values()))
    return {"success": True, "added_count": added_cnt, "entries": saved}


@router.post("/ai-director/bake-emotion-bank")
def bake_character_emotion_bank_endpoint(payload: AiDirectorBakeEmotionBankPayload, request: Request):
    require_commercial_access()
    is_local = _is_loopback_request(request)
    lic_now = get_license_status(is_local_request=is_local)
    require_feature_access("ai_director", lic_now)
    voice_engine.sync_licensed_voices_from_vault(lic_now)
    all_profs = voice_engine.load_profiles()
    matched = voice_engine._match_profile_key(all_profs, payload.profile_name)
    if not matched or not is_voice_permitted_by_license(matched, all_profs, lic_now):
        raise HTTPException(
            status_code=403,
            detail=f"Mã Bản Quyền hiện tại không bao gồm quyền thao tác trên nhân vật '{payload.profile_name}'.",
        )
    client_k = request.headers.get("X-Chao-Client-Gemini-Key", "")
    baked = bake_character_emotion_bank(
        voice_engine=voice_engine,
        profile_name=matched,
        emotions_to_bake=payload.emotions,
        custom_prompts=payload.custom_prompts,
        custom_persona_note=payload.persona_note,
        overwrite_existing=bool(payload.overwrite_existing),
        client_temp_key=client_k,
    )
    updated_permitted = filter_profiles_by_license(voice_engine.load_profiles(), lic_now)
    return {
        "success": True,
        **baked,
        "profiles": updated_permitted,
    }
