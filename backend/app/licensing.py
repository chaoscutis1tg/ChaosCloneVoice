"""
================================================================================
MODULE: licensing.py (Quản lý Bản quyền Mã máy HWID RSA-2048 & Pháp lý Thương mại)
ĐÂY LÀ MODULE GÌ:
    Bảo vệ bản quyền phần mềm thương mại ChaoStudio và tuân thủ pháp luật Việt Nam:
    1. Mã Thiết Bị (HWID `CS-XXXX-XXXX-XXXX`): Trích xuất định danh phần cứng/hệ điều hành
       cố định của máy khách (không thay đổi khi đổi mạng Wi-Fi / LAN).
    2. Chữ ký số Bất đối xứng RSA-2048 tách biệt hoàn toàn 2 dòng sản phẩm:
       - Bản Ứng Dụng 1 Máy (`single_pc`): `CHAO1-APP.<payload>.<signature>`
       - Bản Web Mạng LAN (`lan_server`):  `CHAO1-WEB.<payload>.<signature>`
       - Trong mã nguồn giao khách CHỈ chứa Khóa Công Khai (`PUBLIC_MODULUS_N`),
         khách hàng không thể tự sinh, làm giả hay dùng chéo Key giữa 2 phiên bản.
       - Chỉ máy Chủ sở hữu có file `.seller_private_key.json` (đã chặn trong `.gitignore`)
         mới có quyền cấp Mã Bản Quyền (3 Ngày / 7 Ngày / Tháng / Năm / Vĩnh viễn).
    3. Lưu trữ bằng chứng chấp thuận Điều khoản Pháp lý & Nghị định 13/2023/NĐ-CP
       về dữ liệu sinh trắc học giọng nói (`samples/.legal_consent.json`).
================================================================================
"""

import argparse
import base64
import hashlib
import hmac
import json
import math
import os
import platform
import re
import sys
import threading
import time
import unicodedata
import zlib
from typing import Dict, List, Optional

from fastapi import HTTPException

from .config import (
    BRAND_NAME,
    LEGAL_CONSENT_FILE,
    LICENSE_FILE,
    LICENSE_LEDGER_FILE,
    PREMIUM_FEATURE_KEYS,
    SAMPLES_DIR,
    SELLER_PRIVATE_KEY_FILE,
    VENDOR_CONTACT_FILE,
    get_active_legal_consent_file,
    get_active_license_file,
    get_deployment_mode,
)

UI_ACK_NOTICES_FILE = os.path.join(SAMPLES_DIR, ".ui_ack_notices.json")

# Khóa công khai RSA-2048 dùng để xác thực chữ ký License Key Offline trên máy khách
PUBLIC_EXPONENT_E = 65537
PUBLIC_MODULUS_N_HEX = (
    "7aabc0eddf2964a3085c35b5efa688cc12d338039b9dd1f159f3906cf5327671"
    "a08d6153bea3586459fe730d9baf46a5108edd4d69e75d54edb8a5de57252b92"
    "63a935d6d9d15303f76dda6151ed7242a360f4da5feeec6a8c2cc8a39f4c0081"
    "ce06259de5c4235e9d7a81f7adc42a32fd0fa61f1641efcba906405400738d57"
    "e72b4985239f7b83b0804cf5ec6944b986a27f9bcdc44367518067064f0888ab"
    "ce85ecbdd717f6d9b3363792b274a77e3705bbaf415dff8b38e255b1d73a7a83"
    "a32a3fdc7f9d8c4b7fb34aec132e2ec29c57ec32c82ddd3063dd2f8b89b49810"
    "3e5cbb992799d79aed880809afddc0b84020a79b31d25fd956bebedab8f2c685"
)
PUBLIC_MODULUS_N = int(PUBLIC_MODULUS_N_HEX, 16)
RSA_BLOCK_LEN = 256
SIGNATURE_DOMAIN = b"ChaoStudio-Commercial-License-RSA2048-SHA256:"

LEGAL_TERMS_VERSION = "2026.2"

PLAN_LABELS = {
    "demo": "Gói Trải nghiệm (24 giờ)",
    "days_3": "Gói 3 Ngày",
    "trial": "Gói Dùng thử (7 ngày)",
    "monthly": "Gói 1 Tháng",
    "yearly": "Gói 1 Năm",
    "custom": "Gói Tùy chỉnh",
    "lifetime": "Bản quyền Vĩnh viễn",
}

PLAN_DEFAULT_DAYS = {
    "demo": 1,
    "days_3": 3,
    "trial": 7,
    "monthly": 30,
    "yearly": 365,
    "custom": 30,
    "lifetime": 0,
}

PLAN_ALIASES = {
    "demo_24h": "demo",
    "3d": "days_3",
    "3days": "days_3",
    "trial_3d": "days_3",
    "pro_monthly": "monthly",
    "studio_yearly": "yearly",
}

SCOPE_LABELS = {
    "single_pc": "Bản Ứng Dụng (Chỉ 1 Máy)",
    "lan_server": "Bản Web (Mạng LAN Đa Máy)",
}

TIER_LABELS = {
    "vip": "Đầy đủ tính năng",
    "basic": "Gói Cơ bản",
}

KEY_PREFIX_BY_SCOPE = {
    "single_pc": "CHAO1-APP",
    "lan_server": "CHAO1-WEB",
}

EDITION_REQUIRED_SCOPE = {
    "desktop": "single_pc",
    "web_lan": "lan_server",
}

DEFAULT_VENDOR_CONTACT = {
    "admin_name": "Đỗ Văn Khoa",
    "phone_zalo": "0867094975",
    "contact_link": "dovankhoa091@gmail.com",
    "support_note": "Liên hệ Admin kèm Mã Thiết Bị bên trên để nhận hoặc gia hạn License Key mới.",
}

_LICENSE_LOCK = threading.RLock()
_CACHED_HWID: Optional[str] = None


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def _b64url_decode(txt: str) -> bytes:
    pad = "=" * ((4 - (len(txt) % 4)) % 4)
    return base64.urlsafe_b64decode((txt + pad).encode("ascii"))


def _compute_key_hashes(raw_key: str) -> tuple[str, str]:
    """Trả về `(full_sha256, short_fingerprint_16)` của một chuỗi License Key đã chuẩn hóa."""
    clean = re.sub(r"\s+", "", (raw_key or "").strip())
    if not clean:
        return "", ""
    digest = hashlib.sha256(clean.encode("utf-8")).hexdigest()
    return digest, digest[:16]


def _decode_signed_payload_json(payload_bytes: bytes) -> Dict:
    """Giải nén (nếu payload nén zlib cho danh sách nhiều giọng) và đọc JSON an toàn."""
    raw = zlib.decompress(payload_bytes) if payload_bytes[:1] == b"\x78" else payload_bytes
    if len(raw) > 65536:
        raise ValueError("Kích thước dữ liệu Key vượt ngưỡng cho phép.")
    return json.loads(raw.decode("utf-8"))


def _resolve_edition_storage_unlocked(target_edition: Optional[str] = None) -> tuple[str, str, str]:
    """
    Xác định cặp file lưu License & Pháp lý tách biệt hoàn toàn giữa 2 phiên bản:
    - `desktop` (Bản Ứng Dụng 1 Máy): `.license_app.json` & `.legal_consent_app.json`
    - `web_lan` (Bản Web Mạng LAN):   `.license_web.json` & `.legal_consent_web.json`
    Tự động di trú file `.license.json` cũ (nếu có) sang đúng phiên bản khớp chữ ký `scope`.
    """
    edition = (target_edition or get_deployment_mode() or "web_lan").strip().lower()
    if edition not in ("desktop", "web_lan"):
        edition = "web_lan"
    lic_path = get_active_license_file(edition)
    legal_path = get_active_legal_consent_file(edition)
    req_scope = EDITION_REQUIRED_SCOPE[edition]

    if not os.path.isfile(lic_path) and os.path.isfile(LICENSE_FILE):
        try:
            with open(LICENSE_FILE, "r", encoding="utf-8") as f:
                legacy_saved = json.load(f)
            legacy_key = re.sub(r"\s+", "", str(legacy_saved.get("license_key") or "").strip())
            parts = legacy_key.split(".")
            if len(parts) == 3:
                payload = _decode_signed_payload_json(_b64url_decode(parts[1]))
                if str(payload.get("s", "")).strip().lower() == req_scope:
                    with open(lic_path, "w", encoding="utf-8") as wf:
                        json.dump(legacy_saved, wf, ensure_ascii=False, indent=2)
                    if not os.path.isfile(legal_path) and os.path.isfile(LEGAL_CONSENT_FILE):
                        with open(LEGAL_CONSENT_FILE, "r", encoding="utf-8") as lf:
                            legacy_legal = json.load(lf)
                        with open(legal_path, "w", encoding="utf-8") as wlf:
                            json.dump(legacy_legal, wlf, ensure_ascii=False, indent=2)
        except Exception:
            pass

    return edition, lic_path, legal_path


def _load_license_ledger_unlocked() -> Dict:
    if os.path.isfile(LICENSE_LEDGER_FILE):
        try:
            with open(LICENSE_LEDGER_FILE, "r", encoding="utf-8") as f:
                data = json.load(f)
            if isinstance(data, dict):
                return {
                    "highest_seen_ts": float(data.get("highest_seen_ts") or 0.0),
                    "retired_keys": dict(data.get("retired_keys") or {}),
                    "usage_counts": dict(data.get("usage_counts") or {}),
                }
        except Exception:
            pass
    return {"highest_seen_ts": 0.0, "retired_keys": {}, "usage_counts": {}}


def _save_license_ledger_unlocked(ledger: Dict) -> None:
    try:
        tmp = f"{LICENSE_LEDGER_FILE}.tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(ledger, f, ensure_ascii=False, indent=2)
        os.replace(tmp, LICENSE_LEDGER_FILE)
    except Exception:
        pass


def _retire_key_in_ledger_unlocked(
    raw_key: str,
    reason: str,
    expires_at: int = 0,
    expires_date_vn: str = "",
) -> None:
    full_hash, _ = _compute_key_hashes(raw_key)
    if not full_hash:
        return
    ledger = _load_license_ledger_unlocked()
    now_ts = time.time()
    ledger["highest_seen_ts"] = max(float(ledger.get("highest_seen_ts") or 0.0), now_ts)
    existing = ledger["retired_keys"].get(full_hash) or {}
    # Nếu từng bị đánh dấu 'expired' thì giữ nguyên nhãn 'expired' ưu tiên cao nhất
    final_reason = "expired" if existing.get("reason") == "expired" else reason
    ledger["retired_keys"][full_hash] = {
        "reason": final_reason,
        "retired_at": int(now_ts),
        "expires_at": int(expires_at or existing.get("expires_at") or 0),
        "expires_date_vn": expires_date_vn or str(existing.get("expires_date_vn") or ""),
    }
    _save_license_ledger_unlocked(ledger)


def normalize_hwid(raw_hwid: str) -> str:
    clean = re.sub(r"[^A-Z0-9]", "", (raw_hwid or "").upper())
    if clean == "ANY":
        return "ANY"
    if clean.startswith("CS") and len(clean) == 14:
        body = clean[2:]
        return f"CS-{body[0:4]}-{body[4:8]}-{body[8:12]}"
    return (raw_hwid or "").strip().upper()


def get_machine_hwid() -> str:
    """Lấy Mã Thiết Bị (HWID) cố định của máy tính hiện tại theo chuẩn `CS-XXXX-XXXX-XXXX`."""
    global _CACHED_HWID
    if _CACHED_HWID:
        return _CACHED_HWID

    seed_parts = []
    if os.name == "nt":
        try:
            import winreg

            access = winreg.KEY_READ | getattr(winreg, "KEY_WOW64_64KEY", 0)
            with winreg.OpenKey(
                winreg.HKEY_LOCAL_MACHINE,
                r"SOFTWARE\Microsoft\Cryptography",
                0,
                access,
            ) as reg_key:
                guid, _ = winreg.QueryValueEx(reg_key, "MachineGuid")
                if guid:
                    seed_parts.append(str(guid).strip().lower())
        except Exception:
            pass

    if not seed_parts:
        seed_parts.append(platform.node().strip().lower())
        seed_parts.append(os.environ.get("PROCESSOR_IDENTIFIER", "").strip().lower())

    digest = hashlib.sha256(("ChaoStudio-HWID-v1|" + "|".join(seed_parts)).encode("utf-8")).hexdigest().upper()
    _CACHED_HWID = f"CS-{digest[0:4]}-{digest[4:8]}-{digest[8:12]}"
    return _CACHED_HWID


def is_seller_machine() -> bool:
    """Chỉ trả về `True` trên máy gốc của Chủ sở hữu có chứa file khóa bí mật `.seller_private_key.json`."""
    return os.path.isfile(SELLER_PRIVATE_KEY_FILE)


def _build_pkcs1_digest_block(payload_bytes: bytes) -> bytes:
    """Đóng gói khối đệm PKCS#1 v1.5 chuẩn 256 byte (`0x00 0x01 0xFF... 0x00 || Domain || SHA256`)."""
    digest = hashlib.sha256(payload_bytes).digest()
    tail = b"\x00" + SIGNATURE_DOMAIN + digest
    pad_len = RSA_BLOCK_LEN - 2 - len(tail)
    return b"\x00\x01" + (b"\xff" * pad_len) + tail


def get_vendor_contact() -> Dict:
    """Đọc thông tin liên hệ Admin hiển thị trên màn hình Kích hoạt / Gia hạn Bản quyền của khách."""
    with _LICENSE_LOCK:
        if os.path.isfile(VENDOR_CONTACT_FILE):
            try:
                with open(VENDOR_CONTACT_FILE, "r", encoding="utf-8") as f:
                    raw = json.load(f)
                if isinstance(raw, dict):
                    return {
                        "admin_name": str(raw.get("admin_name") or DEFAULT_VENDOR_CONTACT["admin_name"]).strip()[:80],
                        "phone_zalo": str(raw.get("phone_zalo") or "").strip()[:80],
                        "contact_link": str(raw.get("contact_link") or "").strip()[:160],
                        "support_note": str(
                            raw.get("support_note") or DEFAULT_VENDOR_CONTACT["support_note"]
                        ).strip()[:240],
                    }
            except Exception:
                pass
        return dict(DEFAULT_VENDOR_CONTACT)


def save_vendor_contact(
    admin_name: str = "",
    phone_zalo: str = "",
    contact_link: str = "",
    support_note: str = "",
) -> Dict:
    """Lưu thông tin liên hệ Admin (Zalo / SĐT / Link hỗ trợ) để đóng gói kèm bản giao khách."""
    with _LICENSE_LOCK:
        payload = {
            "admin_name": (admin_name or DEFAULT_VENDOR_CONTACT["admin_name"]).strip()[:80],
            "phone_zalo": (phone_zalo or "").strip()[:80],
            "contact_link": (contact_link or "").strip()[:160],
            "support_note": (support_note or DEFAULT_VENDOR_CONTACT["support_note"]).strip()[:240],
        }
        tmp = f"{VENDOR_CONTACT_FILE}.tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(payload, f, ensure_ascii=False, indent=2)
        os.replace(tmp, VENDOR_CONTACT_FILE)
        return payload


def _norm_voice_lookup_key(val: str) -> str:
    return re.sub(r"\s+", " ", unicodedata.normalize("NFC", str(val or "")).strip()).lower()


def _normalize_allowed_voice_emotions_map(
    raw_map: Optional[Dict],
    allowed_voices: Optional[List[str]] = None,
    voices_mode: str = "selected",
) -> Dict[str, List[str]]:
    """
    Chuẩn hóa bản đồ phân quyền cảm xúc theo từng nhân vật:
    `{ "Ngọc Hoa": ["normal", "gentle"], ... }`.
    """
    if not isinstance(raw_map, dict) or not raw_map:
        return {}

    canonical_by_norm: Dict[str, str] = {}
    if voices_mode == "selected" and isinstance(allowed_voices, list):
        for v in allowed_voices:
            vn = _norm_voice_lookup_key(v)
            if vn:
                canonical_by_norm[vn] = unicodedata.normalize("NFC", str(v)).strip()[:80]

    out: Dict[str, List[str]] = {}
    for raw_char, raw_emos in raw_map.items():
        c_clean = unicodedata.normalize("NFC", str(raw_char or "")).strip()[:80]
        c_norm = _norm_voice_lookup_key(c_clean)
        if not c_norm:
            continue
        if voices_mode == "selected":
            if c_norm not in canonical_by_norm:
                continue
            c_clean = canonical_by_norm[c_norm]

        if not isinstance(raw_emos, (list, tuple, set)):
            continue
        emo_list: List[str] = []
        seen_e: set[str] = set()
        for e_item in raw_emos:
            ek = re.sub(r"[^a-zA-Z0-9_-]+", "", str(e_item or "").strip().lower())[:48]
            if ek and ek not in seen_e:
                seen_e.add(ek)
                emo_list.append(ek)
        if emo_list:
            out[c_clean] = emo_list
    return out


def _count_extra_unlocked_emotions(ve_map: Optional[Dict[str, List[str]]]) -> int:
    if not isinstance(ve_map, dict):
        return 0
    total = 0
    for elist in ve_map.values():
        if isinstance(elist, list):
            total += sum(1 for ek in elist if str(ek).strip().lower() != "normal")
    return total


def load_acknowledged_ui_notices() -> List[str]:
    """Đọc danh sách mã thông báo giao diện người dùng đã xem/đóng (lưu bền vững trên ổ cứng qua mọi lần tắt mở App)."""
    with _LICENSE_LOCK:
        if os.path.isfile(UI_ACK_NOTICES_FILE):
            try:
                with open(UI_ACK_NOTICES_FILE, "r", encoding="utf-8") as f:
                    data = json.load(f)
                if isinstance(data, dict) and isinstance(data.get("acked"), list):
                    return [str(x).strip()[:160] for x in data["acked"] if str(x).strip()][:150]
            except Exception:
                pass
        return []


def acknowledge_ui_notice(notice_id: str) -> List[str]:
    """Đánh dấu người dùng đã nhận thông tin thông báo (VD: thông báo cập nhật Key thêm giọng) để không lặp lại khi mở lại App."""
    clean_id = re.sub(r"\s+", " ", str(notice_id or "").strip())[:160]
    with _LICENSE_LOCK:
        current = load_acknowledged_ui_notices()
        if clean_id and clean_id not in current:
            current = [clean_id] + current[:149]
            try:
                os.makedirs(os.path.dirname(UI_ACK_NOTICES_FILE), exist_ok=True)
                tmp = f"{UI_ACK_NOTICES_FILE}.tmp"
                with open(tmp, "w", encoding="utf-8") as wf:
                    json.dump(
                        {"acked": current, "updated_at": int(time.time())},
                        wf,
                        ensure_ascii=False,
                        indent=2,
                    )
                os.replace(tmp, UI_ACK_NOTICES_FILE)
            except Exception:
                pass
        return current


def issue_license_key(
    target_hwid: str,
    customer_name: str = "Khách hàng ChaoStudio",
    plan: str = "lifetime",
    scope: str = "single_pc",
    duration_days: Optional[int] = None,
    duration_seconds: Optional[int] = None,
    allowed_voices: Optional[List[str]] = None,
    allowed_voice_emotions: Optional[Dict[str, List[str]]] = None,
    max_chars_per_job: Optional[int] = None,
    max_renders: Optional[int] = None,
    force_anti_scam: bool = False,
    tier: str = "vip",
    allowed_features: Optional[List[str]] = None,
) -> Dict:
    """
    Cấp Mã Bản Quyền (`CHAO1...`) ký bằng Khóa Bí Mật RSA-2048.
    Hàm này chỉ hoạt động trên máy Chủ sở hữu có file `.seller_private_key.json`.
    """
    if not is_seller_machine():
        raise HTTPException(
            status_code=403,
            detail="Chức năng cấp mã bản quyền chỉ khả dụng trên máy Chủ sở hữu phần mềm.",
        )

    norm_hwid = normalize_hwid(target_hwid)
    if norm_hwid != "ANY" and not re.match(r"^CS-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$", norm_hwid):
        raise HTTPException(
            status_code=400,
            detail="Mã thiết bị không đúng định dạng (Ví dụ hợp lệ: CS-8A4F-29D1-E7C0).",
        )

    clean_customer = (customer_name or "Khách hàng ChaoStudio").strip()[:80]
    raw_plan = (plan or "lifetime").strip().lower()
    plan_key = PLAN_ALIASES.get(raw_plan, raw_plan)
    if plan_key not in PLAN_LABELS:
        plan_key = "lifetime"

    scope_key = (scope or "single_pc").strip().lower()
    if scope_key not in SCOPE_LABELS:
        scope_key = "single_pc"

    days = (
        max(1, min(3650, int(duration_days)))
        if (duration_days is not None and int(duration_days) > 0)
        else PLAN_DEFAULT_DAYS[plan_key]
    )
    if plan_key == "lifetime" and duration_seconds is None:
        days = 0

    now_ts = int(time.time())
    if duration_seconds is not None and int(duration_seconds) > 0:
        exp_ts = now_ts + int(duration_seconds)
    else:
        exp_ts = 0 if days == 0 else (now_ts + days * 86400)

    with open(SELLER_PRIVATE_KEY_FILE, "r", encoding="utf-8") as f:
        sec = json.load(f)
    priv_d = int(sec["d_hex"], 16)
    mod_n = int(sec["n_hex"], 16)

    if allowed_voices is None:
        clean_voices: List[str] = ["*"]
        voices_mode = "all"
    else:
        raw_v_list = [
            unicodedata.normalize("NFC", str(v)).strip()
            for v in allowed_voices
            if str(v).strip()
        ]
        if "*" in raw_v_list:
            clean_voices = ["*"]
            voices_mode = "all"
        else:
            seen_v: set[str] = set()
            clean_voices = []
            for item_v in raw_v_list:
                v_low = re.sub(r"\s+", " ", item_v).lower()
                if v_low not in seen_v:
                    seen_v.add(v_low)
                    clean_voices.append(item_v[:80])
            voices_mode = "selected"

    if max_chars_per_job is not None:
        resolved_max_chars = max(0, min(50000, int(max_chars_per_job)))
    else:
        resolved_max_chars = 250 if plan_key == "demo" else 0

    if max_renders is not None:
        resolved_max_renders = max(0, min(100000, int(max_renders)))
    else:
        resolved_max_renders = 15 if plan_key == "demo" else 0

    all_feat_keys = list(PREMIUM_FEATURE_KEYS.keys())
    tier_key = "basic" if str(tier or "vip").strip().lower() == "basic" else "vip"
    if allowed_features is None:
        clean_features = [] if tier_key == "basic" else list(all_feat_keys)
    else:
        req_fset = {str(x).strip() for x in allowed_features if str(x).strip()}
        clean_features = [fk for fk in all_feat_keys if fk in req_fset]

    emotion_granular = allowed_voice_emotions is not None
    clean_ve_map = (
        _normalize_allowed_voice_emotions_map(
            allowed_voice_emotions,
            allowed_voices=clean_voices,
            voices_mode=voices_mode,
        )
        if emotion_granular
        else {}
    )
    compact_ve_payload = {
        vc_name: emo_arr
        for vc_name, emo_arr in clean_ve_map.items()
        if emo_arr != ["normal"]
    }
    extra_emo_cnt = _count_extra_unlocked_emotions(clean_ve_map)

    payload_obj = {
        "h": norm_hwid,
        "c": clean_customer,
        "p": plan_key,
        "s": scope_key,
        "i": now_ts,
        "e": exp_ts,
        "v": clean_voices,
    }
    if emotion_granular:
        payload_obj["ev"] = 1
        if compact_ve_payload:
            payload_obj["ve"] = compact_ve_payload
    if resolved_max_chars > 0:
        payload_obj["mc"] = resolved_max_chars
    if resolved_max_renders > 0:
        payload_obj["mr"] = resolved_max_renders
    if force_anti_scam:
        payload_obj["fas"] = 1
    if tier_key != "vip" or len(clean_features) < len(all_feat_keys):
        payload_obj["t"] = tier_key
        payload_obj["ft"] = clean_features
        payload_obj["fv"] = 2

    raw_json_bytes = json.dumps(payload_obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    payload_bytes = zlib.compress(raw_json_bytes, level=9) if len(raw_json_bytes) > 320 else raw_json_bytes
    block_int = int.from_bytes(_build_pkcs1_digest_block(payload_bytes), "big")
    sig_int = pow(block_int, priv_d, mod_n)
    sig_bytes = sig_int.to_bytes(RSA_BLOCK_LEN, "big")

    key_prefix = KEY_PREFIX_BY_SCOPE[scope_key]
    license_key = f"{key_prefix}.{_b64url_encode(payload_bytes)}.{_b64url_encode(sig_bytes)}"
    return {
        "license_key": license_key,
        "key_prefix": key_prefix,
        "hwid": norm_hwid,
        "customer_name": clean_customer,
        "plan": plan_key,
        "plan_label": PLAN_LABELS.get(plan_key, "Thương mại"),
        "scope": scope_key,
        "scope_label": SCOPE_LABELS[scope_key],
        "tier": tier_key,
        "tier_label": TIER_LABELS[tier_key],
        "allowed_features": clean_features,
        "features": {fk: (fk in clean_features) for fk in all_feat_keys},
        "allowed_voices_mode": voices_mode,
        "allowed_voices": [] if voices_mode == "all" else clean_voices,
        "emotion_granular": emotion_granular,
        "allowed_voice_emotions": clean_ve_map,
        "extra_emotion_count": extra_emo_cnt,
        "max_chars_per_job": resolved_max_chars,
        "max_renders": resolved_max_renders,
        "force_anti_scam": bool(force_anti_scam),
        "issued_at": now_ts,
        "expires_at": exp_ts,
        "duration_days": days,
    }


def verify_license_key(
    license_key: str,
    current_hwid: Optional[str] = None,
    last_seen_ts: float = 0.0,
    target_edition: Optional[str] = None,
) -> Dict:
    """
    Xác thực chữ ký RSA-2048, kiểm tra tách biệt 2 chiều Key Bản Web (`CHAO1-WEB`) vs Key Bản App (`CHAO1-APP`),
    đối chiếu Mã Thiết Bị (HWID), sổ cái thu hồi và thời hạn bản quyền Offline.
    """
    hwid = current_hwid or get_machine_hwid()
    raw = re.sub(r"\s+", "", (license_key or "").strip())
    full_hash, key_fp = _compute_key_hashes(raw)
    edition = (target_edition or get_deployment_mode() or "web_lan").strip().lower()
    if edition not in ("desktop", "web_lan"):
        edition = "web_lan"
    required_scope = EDITION_REQUIRED_SCOPE[edition]
    required_prefix = KEY_PREFIX_BY_SCOPE[required_scope]

    all_feat_keys = list(PREMIUM_FEATURE_KEYS.keys())
    base_fail = {
        "valid": False,
        "state": "invalid",
        "hwid": hwid,
        "key_fingerprint": key_fp,
        "customer_name": "",
        "plan": "",
        "plan_label": "Chưa kích hoạt",
        "scope": required_scope,
        "scope_label": SCOPE_LABELS[required_scope],
        "tier": "vip",
        "tier_label": TIER_LABELS["vip"],
        "allowed_features": [],
        "features": {fk: False for fk in all_feat_keys},
        "required_scope": required_scope,
        "required_key_prefix": required_prefix,
        "expires_at": 0,
        "expires_date_vn": "",
        "days_remaining": 0,
        "hours_remaining": 0,
        "expiring_soon": False,
    }

    if not raw:
        return {**base_fail, "reason": "Chưa nhập Mã Bản Quyền."}

    parts = raw.split(".")
    if len(parts) != 3 or parts[0] not in ("CHAO1-APP", "CHAO1-WEB", "CHAO1"):
        return {
            **base_fail,
            "reason": f"Định dạng Mã Bản Quyền không hợp lệ (phiên bản này sử dụng mã bắt đầu bằng {required_prefix}.).",
        }

    try:
        payload_bytes = _b64url_decode(parts[1])
        sig_bytes = _b64url_decode(parts[2])
        if len(sig_bytes) != RSA_BLOCK_LEN:
            return {**base_fail, "reason": "Chữ ký bản quyền bị hỏng hoặc không hợp lệ."}

        sig_int = int.from_bytes(sig_bytes, "big")
        if sig_int <= 0 or sig_int >= PUBLIC_MODULUS_N:
            return {**base_fail, "reason": "Chữ ký số không hợp lệ."}

        recovered_bytes = pow(sig_int, PUBLIC_EXPONENT_E, PUBLIC_MODULUS_N).to_bytes(RSA_BLOCK_LEN, "big")
        expected_bytes = _build_pkcs1_digest_block(payload_bytes)
        if not hmac.compare_digest(recovered_bytes, expected_bytes):
            return {**base_fail, "reason": "Mã Bản Quyền không hợp lệ (sai chữ ký xác thực)."}

        payload = _decode_signed_payload_json(payload_bytes)
    except Exception:
        return {**base_fail, "reason": "Không thể giải mã Mã Bản Quyền."}

    raw_scope = str(payload.get("s", "")).strip().lower()
    if raw_scope not in SCOPE_LABELS:
        return {**base_fail, "reason": "Mã Bản Quyền thiếu định danh phiên bản hợp lệ."}

    if (parts[0] == "CHAO1-APP" and raw_scope != "single_pc") or (
        parts[0] == "CHAO1-WEB" and raw_scope != "lan_server"
    ):
        return {
            **base_fail,
            "reason": "Mã Bản Quyền không hợp lệ (tiền tố phiên bản bị chỉnh sửa không khớp chữ ký số).",
        }

    scope_key = raw_scope

    # CHỐT CHẶN 2 CHIỀU TUYỆT ĐỐI: Key Bản Web (CHAO1-WEB) và Key Bản Ứng Dụng (CHAO1-APP) KHÔNG ĐƯỢC DÙNG CHÉO
    if edition == "desktop" and scope_key != "single_pc":
        return {
            **base_fail,
            "state": "wrong_edition",
            "scope": scope_key,
            "scope_label": SCOPE_LABELS[scope_key],
            "reason": (
                "Mã Bản Quyền này là Key của Bản Web Mạng LAN (CHAO1-WEB), không sử dụng được cho Bản Ứng Dụng 1 Máy. "
                "Vui lòng nhập đúng Key Bản Ứng Dụng (CHAO1-APP) do Admin cấp."
            ),
        }

    if edition == "web_lan" and scope_key != "lan_server":
        return {
            **base_fail,
            "state": "wrong_edition",
            "scope": scope_key,
            "scope_label": SCOPE_LABELS[scope_key],
            "reason": (
                "Mã Bản Quyền này là Key của Bản Ứng Dụng 1 Máy (CHAO1-APP), không sử dụng được cho Bản Web Mạng LAN. "
                "Vui lòng nhập đúng Key Bản Web (CHAO1-WEB) do Admin cấp."
            ),
        }

    lic_hwid = normalize_hwid(str(payload.get("h", "")))
    if lic_hwid != "ANY" and lic_hwid != hwid:
        return {
            **base_fail,
            "reason": f"Mã Bản Quyền này được cấp cho thiết bị khác ({lic_hwid}), không khớp với máy hiện tại ({hwid}).",
        }

    now_ts = time.time()
    issued_ts = float(payload.get("i", 0))
    exp_ts = int(payload.get("e", 0))
    raw_plan = str(payload.get("p", "lifetime")).strip().lower()
    plan_key = PLAN_ALIASES.get(raw_plan, raw_plan)

    exp_date_vn = (
        time.strftime("%d/%m/%Y %H:%M", time.localtime(exp_ts))
        if exp_ts > 0
        else "Vĩnh viễn"
    )
    resolved_plan_label = PLAN_LABELS.get(plan_key, "Bản quyền Thương mại")

    with _LICENSE_LOCK:
        ledger = _load_license_ledger_unlocked()
        highest_seen = float(ledger.get("highest_seen_ts") or 0.0)
        retired_entry = (ledger.get("retired_keys") or {}).get(full_hash)
        renders_used = int((ledger.get("usage_counts") or {}).get(full_hash) or 0)

    # Bảo vệ chống lùi đồng hồ hệ thống (so sánh với cả mốc issued_ts, last_seen_ts và highest_seen_ts)
    ref_floor = max(issued_ts, float(last_seen_ts or 0.0), highest_seen)
    if now_ts + 3600 < ref_floor:
        return {
            **base_fail,
            "state": "clock_tamper",
            "reason": "Đồng hồ hệ thống trên máy đang bị lùi ngày giờ bất thường. Vui lòng đồng bộ lại đúng giờ Windows.",
        }

    effective_now = max(now_ts, highest_seen)

    if exp_ts > 0 and effective_now > exp_ts:
        with _LICENSE_LOCK:
            _retire_key_in_ledger_unlocked(raw, reason="expired", expires_at=exp_ts, expires_date_vn=exp_date_vn)
        return {
            **base_fail,
            "state": "expired",
            "customer_name": str(payload.get("c", "")),
            "plan": plan_key,
            "plan_label": "Đã hết hạn",
            "previous_plan_label": resolved_plan_label,
            "scope": scope_key,
            "scope_label": SCOPE_LABELS[scope_key],
            "expires_at": exp_ts,
            "expires_date_vn": exp_date_vn,
            "reason": (
                f"Mã Bản Quyền ({resolved_plan_label}) đã hết hạn vào lúc {exp_date_vn} và không thể tiếp tục sử dụng. "
                "Vui lòng liên hệ Admin để nhận Key mới."
            ),
        }

    if retired_entry:
        ret_reason = str(retired_entry.get("reason") or "replaced")
        if ret_reason == "expired":
            return {
                **base_fail,
                "state": "expired",
                "customer_name": str(payload.get("c", "")),
                "plan": plan_key,
                "plan_label": "Đã hết hạn",
                "previous_plan_label": resolved_plan_label,
                "scope": scope_key,
                "scope_label": SCOPE_LABELS[scope_key],
                "expires_at": exp_ts,
                "expires_date_vn": exp_date_vn,
                "reason": (
                    f"Mã Bản Quyền ({resolved_plan_label}) đã hết hạn sử dụng và không thể kích hoạt lại. "
                    "Vui lòng nhập Key mới do Admin cấp."
                ),
            }
        return {
            **base_fail,
            "state": "revoked",
            "customer_name": str(payload.get("c", "")),
            "plan": plan_key,
            "plan_label": "Key cũ đã thu hồi",
            "scope": scope_key,
            "scope_label": SCOPE_LABELS[scope_key],
            "expires_at": exp_ts,
            "expires_date_vn": exp_date_vn,
            "reason": (
                "Mã Bản Quyền cũ này không còn hiệu lực do đã được thay thế hoặc gỡ khỏi thiết bị. "
                "Vui lòng nhập License Key mới nhất."
            ),
        }
 
    if exp_ts > 0:
        rem_sec = max(1.0, float(exp_ts) - effective_now)
        days_rem = max(1, int(math.ceil(rem_sec / 86400.0)))
        hours_rem = max(1, int(math.ceil(rem_sec / 3600.0)))
        total_dur = max(1.0, float(exp_ts) - float(issued_ts)) if issued_ts > 0 else float(days_rem * 86400)
        warn_window = 86400.0 if total_dur <= (3 * 86400 + 60) else (3 * 86400.0)
        expiring_soon = rem_sec <= warn_window
    else:
        days_rem = -1  # Vĩnh viễn
        hours_rem = -1
        expiring_soon = False

    raw_v = payload.get("v")
    if raw_v is None or (isinstance(raw_v, list) and "*" in raw_v):
        allowed_voices_mode = "all"
        allowed_voices_list: List[str] = []
    elif isinstance(raw_v, list):
        allowed_voices_mode = "selected"
        allowed_voices_list = [str(x).strip() for x in raw_v if str(x).strip()]
    else:
        allowed_voices_mode = "all"
        allowed_voices_list = []

    emotion_granular_val = bool(payload.get("ev"))
    clean_ve_decoded = (
        _normalize_allowed_voice_emotions_map(
            payload.get("ve") if isinstance(payload.get("ve"), dict) else {},
            allowed_voices=allowed_voices_list,
            voices_mode=allowed_voices_mode,
        )
        if emotion_granular_val
        else {}
    )
    extra_emo_decoded = _count_extra_unlocked_emotions(clean_ve_decoded)

    max_chars_val = max(0, int(payload.get("mc") or 0))
    max_renders_val = max(0, int(payload.get("mr") or 0))
    force_anti_scam_val = bool(payload.get("fas"))
    renders_rem = max(0, max_renders_val - renders_used) if max_renders_val > 0 else -1

    raw_tier = str(payload.get("t") or "vip").strip().lower()
    tier_val = "basic" if raw_tier == "basic" else "vip"
    raw_ft = payload.get("ft")
    feat_ver = int(payload.get("fv") or 1)
    if raw_ft is None:
        feat_set = set() if tier_val == "basic" else set(all_feat_keys)
    elif isinstance(raw_ft, list):
        feat_set = {str(x).strip() for x in raw_ft if str(x).strip() in PREMIUM_FEATURE_KEYS}
        if feat_ver < 2 and tier_val == "vip":
            feat_set.add("ai_director")
    else:
        feat_set = set(all_feat_keys)
    features_map = {fk: (fk in feat_set) for fk in all_feat_keys}
    allowed_features_list = [fk for fk in all_feat_keys if features_map[fk]]

    return {
        "valid": True,
        "state": "active",
        "hwid": hwid,
        "licensed_hwid": lic_hwid,
        "key_fingerprint": key_fp,
        "key_prefix": KEY_PREFIX_BY_SCOPE[scope_key],
        "required_scope": required_scope,
        "required_key_prefix": required_prefix,
        "customer_name": str(payload.get("c", "Khách hàng ChaoStudio")),
        "plan": plan_key,
        "plan_label": resolved_plan_label,
        "scope": scope_key,
        "scope_label": SCOPE_LABELS[scope_key],
        "tier": tier_val,
        "tier_label": TIER_LABELS[tier_val],
        "allowed_features": allowed_features_list,
        "features": features_map,
        "allowed_voices_mode": allowed_voices_mode,
        "allowed_voices": allowed_voices_list,
        "emotion_granular": emotion_granular_val,
        "allowed_voice_emotions": clean_ve_decoded,
        "extra_emotion_count": extra_emo_decoded,
        "max_chars_per_job": max_chars_val,
        "max_renders": max_renders_val,
        "renders_used": renders_used,
        "renders_remaining": renders_rem,
        "force_anti_scam": force_anti_scam_val,
        "issued_at": int(issued_ts),
        "expires_at": exp_ts,
        "expires_date_vn": exp_date_vn,
        "days_remaining": days_rem,
        "hours_remaining": hours_rem,
        "expiring_soon": expiring_soon,
        "reason": "",
    }


def get_license_status(is_local_request: bool = True) -> Dict:
    """
    Đọc và kiểm tra trạng thái bản quyền hiện tại của đúng phiên bản đang chạy (`desktop` vs `web_lan`):
    - KHÔNG tự động mở khóa ngầm: Mọi thiết bị khi chưa nhập Mã Bản Quyền hợp lệ đều ở trạng thái Khóa (`valid=False`).
    - Bản Ứng Dụng (`desktop`) đọc `.license_app.json` (chỉ nhận `CHAO1-APP`); Bản Web (`web_lan`) đọc `.license_web.json` (chỉ nhận `CHAO1-WEB`).
    - Cờ `is_seller_machine` chỉ bật khi truy cập trực tiếp tại máy Chủ sở hữu (`localhost`) có chứa khóa bí mật.
    """
    with _LICENSE_LOCK:
        hwid = get_machine_hwid()
        seller_mode = bool(is_seller_machine() and is_local_request)
        edition, lic_path, _ = _resolve_edition_storage_unlocked()
        def_sc = EDITION_REQUIRED_SCOPE[edition]
        req_prefix = KEY_PREFIX_BY_SCOPE[def_sc]

        if not os.path.isfile(lic_path):
            return {
                "valid": False,
                "state": "unactivated",
                "hwid": hwid,
                "customer_name": "",
                "plan": "",
                "plan_label": "Chưa kích hoạt",
                "scope": def_sc,
                "scope_label": SCOPE_LABELS[def_sc],
                "tier": "vip",
                "tier_label": TIER_LABELS["vip"],
                "allowed_features": [],
                "features": {fk: False for fk in PREMIUM_FEATURE_KEYS},
                "required_scope": def_sc,
                "required_key_prefix": req_prefix,
                "expires_at": 0,
                "days_remaining": 0,
                "reason": (
                    f"Phần mềm chưa kích hoạt bản quyền. Vui lòng nhập License Key {req_prefix} hợp lệ để mở khóa sử dụng."
                ),
                "is_seller_machine": seller_mode,
                "acknowledged_notices": load_acknowledged_ui_notices(),
            }

        try:
            with open(lic_path, "r", encoding="utf-8") as f:
                saved = json.load(f)
            raw_key = str(saved.get("license_key", ""))
            last_seen = float(saved.get("last_seen_ts", 0.0))
        except Exception:
            raw_key = ""
            last_seen = 0.0

        info = verify_license_key(raw_key, current_hwid=hwid, last_seen_ts=last_seen, target_edition=edition)
        info["is_seller_machine"] = seller_mode
        info["acknowledged_notices"] = load_acknowledged_ui_notices()

        # Cập nhật mốc thời gian hoạt động hợp lệ gần nhất & sổ cái chống lùi giờ
        now_cur = time.time()
        ledger = _load_license_ledger_unlocked()
        if now_cur > float(ledger.get("highest_seen_ts") or 0.0) + 120:
            ledger["highest_seen_ts"] = now_cur
            _save_license_ledger_unlocked(ledger)

        if info["valid"] and now_cur > last_seen + 1800:
            try:
                tmp = f"{lic_path}.tmp"
                with open(tmp, "w", encoding="utf-8") as f:
                    json.dump(
                        {
                            "license_key": raw_key,
                            "activated_at": saved.get("activated_at", int(now_cur)),
                            "last_seen_ts": int(now_cur),
                        },
                        f,
                        ensure_ascii=False,
                        indent=2,
                    )
                os.replace(tmp, lic_path)
            except Exception:
                pass
        return info


def activate_license_key(
    license_key: str,
    accept_terms: bool = False,
    is_local_request: bool = True,
) -> Dict:
    """
    Kích hoạt Mã Bản Quyền mới xuống đĩa (tách biệt theo từng phiên bản `desktop` vs `web_lan`):
    - Từ chối ngay lập tức nếu nhập sai loại Key phiên bản (`CHAO1-APP` vs `CHAO1-WEB`), Key hết hạn hoặc Key cũ đã thu hồi.
    - Tự động thu hồi Key cũ trước đó của phiên bản hiện tại vào sổ cái để không bao giờ dùng lại được Key cũ.
    - Mặc định `accept_terms=False` để bắt buộc hiển thị Modal Điều khoản & Miễn trừ trách nhiệm
      (yêu cầu người dùng cuộn đọc hết 100% rồi mới bấm Đồng ý & Xác nhận).
    """
    with _LICENSE_LOCK:
        edition, lic_path, legal_path = _resolve_edition_storage_unlocked()
        clean_key = re.sub(r"\s+", "", (license_key or "").strip())
        info = verify_license_key(clean_key, target_edition=edition)
        if not info["valid"]:
            if info.get("state") == "expired":
                exp_str = f" (hết hạn lúc {info['expires_date_vn']})" if info.get("expires_date_vn") else ""
                raise HTTPException(
                    status_code=400,
                    detail=(
                        f"Mã Bản Quyền (License Key) này đã hết hạn sử dụng{exp_str} và không thể sử dụng được nữa. "
                        "Vui lòng liên hệ Admin để nhận Key mới."
                    ),
                )
            raise HTTPException(status_code=400, detail=info["reason"] or "Mã Bản Quyền không hợp lệ.")

        # Nếu trên phiên bản này đang có một Key cũ khác với Key mới vừa nhập -> Đưa Key cũ vào sổ cái thu hồi vĩnh viễn
        old_raw_key = ""
        if os.path.isfile(lic_path):
            try:
                with open(lic_path, "r", encoding="utf-8") as f:
                    prev_saved = json.load(f)
                old_raw_key = re.sub(r"\s+", "", str(prev_saved.get("license_key") or "").strip())
            except Exception:
                old_raw_key = ""

        if old_raw_key and old_raw_key != clean_key:
            old_check = verify_license_key(old_raw_key, target_edition=edition)
            old_reason = "expired" if old_check.get("state") == "expired" else "replaced"
            _retire_key_in_ledger_unlocked(
                old_raw_key,
                reason=old_reason,
                expires_at=int(old_check.get("expires_at") or 0),
                expires_date_vn=str(old_check.get("expires_date_vn") or ""),
            )

        now_ts = int(time.time())
        ledger = _load_license_ledger_unlocked()
        ledger["highest_seen_ts"] = max(float(ledger.get("highest_seen_ts") or 0.0), float(now_ts))
        _save_license_ledger_unlocked(ledger)

        tmp = f"{lic_path}.tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(
                {
                    "license_key": clean_key,
                    "key_fingerprint": info["key_fingerprint"],
                    "key_prefix": info.get("key_prefix", ""),
                    "scope": info["scope"],
                    "hwid": info["hwid"],
                    "customer_name": info["customer_name"],
                    "activated_at": now_ts,
                    "last_seen_ts": now_ts,
                },
                f,
                ensure_ascii=False,
                indent=2,
            )
        os.replace(tmp, lic_path)

        # Mỗi lần nhập Key mới thành công: đặt lại trạng thái chờ cuộn đọc & đồng ý Modal Pháp lý cho Key này
        if accept_terms:
            accept_legal_terms(
                accepted_by=info["customer_name"] or "Người sử dụng hợp pháp",
                scrolled_to_end=True,
            )
        else:
            if os.path.isfile(legal_path):
                try:
                    os.remove(legal_path)
                except OSError:
                    pass

        info["is_seller_machine"] = bool(is_seller_machine() and is_local_request)
        info["acknowledged_notices"] = load_acknowledged_ui_notices()
        return info


def deactivate_license_key(is_local_request: bool = True) -> Dict:
    """Gỡ Mã Bản Quyền hiện tại của phiên bản đang chạy, thu hồi vào sổ cái chống dùng lại và khóa phần mềm."""
    with _LICENSE_LOCK:
        edition, lic_path, legal_path = _resolve_edition_storage_unlocked()
        if os.path.isfile(lic_path):
            try:
                with open(lic_path, "r", encoding="utf-8") as f:
                    prev_saved = json.load(f)
                old_raw_key = re.sub(r"\s+", "", str(prev_saved.get("license_key") or "").strip())
                if old_raw_key:
                    old_check = verify_license_key(old_raw_key, target_edition=edition)
                    old_reason = "expired" if old_check.get("state") == "expired" else "deactivated"
                    _retire_key_in_ledger_unlocked(
                        old_raw_key,
                        reason=old_reason,
                        expires_at=int(old_check.get("expires_at") or 0),
                        expires_date_vn=str(old_check.get("expires_date_vn") or ""),
                    )
            except Exception:
                pass
            try:
                os.remove(lic_path)
            except OSError:
                pass
        if os.path.isfile(legal_path):
            try:
                os.remove(legal_path)
            except OSError:
                pass
        return get_license_status(is_local_request=is_local_request)


def _get_active_key_fingerprint_unlocked(lic_path: str) -> str:
    if os.path.isfile(lic_path):
        try:
            with open(lic_path, "r", encoding="utf-8") as f:
                saved = json.load(f)
            raw_key = str(saved.get("license_key") or "")
            _, fp = _compute_key_hashes(raw_key)
            return fp
        except Exception:
            pass
    return ""


def get_legal_consent_status() -> Dict:
    """
    Kiểm tra người dùng trên máy chủ đã cuộn đọc hết 100% và đồng ý Điều khoản Dịch vụ &
    Miễn trừ trách nhiệm đối với **chính License Key đang kích hoạt hiện tại** hay chưa.
    """
    with _LICENSE_LOCK:
        _, lic_path, legal_path = _resolve_edition_storage_unlocked()
        active_fp = _get_active_key_fingerprint_unlocked(lic_path)
        if os.path.isfile(legal_path):
            try:
                with open(legal_path, "r", encoding="utf-8") as f:
                    data = json.load(f)
                saved_fp = str(data.get("key_fingerprint") or "")
                fp_matches = (not active_fp) or (saved_fp == active_fp)
                if (
                    data.get("accepted")
                    and data.get("scrolled_to_end") is True
                    and data.get("terms_version") == LEGAL_TERMS_VERSION
                    and fp_matches
                ):
                    return {
                        "accepted": True,
                        "terms_version": LEGAL_TERMS_VERSION,
                        "key_fingerprint": saved_fp,
                        "accepted_at": data.get("accepted_at", 0),
                        "accepted_by": data.get("accepted_by", ""),
                    }
            except Exception:
                pass
        return {
            "accepted": False,
            "terms_version": LEGAL_TERMS_VERSION,
            "key_fingerprint": active_fp,
            "accepted_at": 0,
            "accepted_by": "",
        }


def accept_legal_terms(accepted_by: str = "", scrolled_to_end: bool = True) -> Dict:
    """Lưu biên bản điện tử xác nhận đã cuộn đọc hết 100% Điều khoản Dịch vụ & Miễn trừ trách nhiệm."""
    if not scrolled_to_end:
        raise HTTPException(
            status_code=400,
            detail="Vui lòng kéo đọc hết toàn bộ nội dung Điều khoản Dịch vụ & Miễn trừ trách nhiệm xuống cuối trang trước khi xác nhận.",
        )
    with _LICENSE_LOCK:
        edition, lic_path, legal_path = _resolve_edition_storage_unlocked()
        now_ts = int(time.time())
        active_fp = _get_active_key_fingerprint_unlocked(lic_path)
        record = {
            "accepted": True,
            "scrolled_to_end": True,
            "terms_version": LEGAL_TERMS_VERSION,
            "edition": edition,
            "key_fingerprint": active_fp,
            "accepted_at": now_ts,
            "accepted_iso": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(now_ts)),
            "hwid": get_machine_hwid(),
            "accepted_by": (accepted_by or "Người sử dụng hợp pháp").strip()[:80],
            "disclaimers_acknowledged": [
                "Phần mềm chạy Offline 100% cục bộ — Nhà phát triển & Bên cung cấp Key không lưu trữ, không kiểm duyệt và không can thiệp dữ liệu người dùng",
                "Miễn trừ toàn diện trách nhiệm Dân sự / Hình sự / Hành chính cho Nhà phát triển & Bên cung cấp đối với mọi nội dung do người dùng tạo ra",
                "Tuân thủ Nghị định 13/2023/NĐ-CP (dữ liệu sinh trắc học giọng nói), Bộ luật Dân sự, Luật SHTT, Luật An ninh mạng; cấm giả mạo giọng lừa đảo/bôi nhọ",
                "Nghĩa vụ tự bồi thường: Người sử dụng chịu 100% trách nhiệm pháp lý độc lập và bồi thường toàn bộ thiệt hại nếu vi phạm quyền bên thứ ba",
            ],
        }
        tmp = f"{legal_path}.tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(record, f, ensure_ascii=False, indent=2)
        os.replace(tmp, legal_path)
        return {
            "accepted": True,
            "terms_version": LEGAL_TERMS_VERSION,
            "key_fingerprint": active_fp,
            "accepted_at": now_ts,
            "accepted_by": record["accepted_by"],
        }


def is_lan_sharing_allowed(lic_info: Optional[Dict] = None) -> bool:
    """
    Kiểm tra phiên chạy hiện tại có được phép chia sẻ cho máy khác qua Mạng LAN không:
    - Bản Ứng Dụng (`deployment_mode == 'desktop'`) hoặc Key gói `'single_pc'` -> CHỈ 1 MÁY (`False`).
    - Bản Web (`deployment_mode == 'web_lan'`) với Key `'lan_server'` -> CHO PHÉP LAN (`True`).
    """
    if get_deployment_mode() == "desktop":
        return False
    info = lic_info if lic_info is not None else get_license_status(is_local_request=False)
    if info.get("scope") == "single_pc":
        return False
    return True


def resolve_permitted_emotions_for_catalog_voice(
    cname: str,
    pdata: Dict,
    lic_info: Optional[Dict] = None,
) -> Optional[set[str]]:
    """
    Trả về tập khóa cảm xúc (`set[str]`) được License Key mở khóa cho nhân vật bản quyền `cname`:
    - Nếu Key cũ chưa bật `emotion_granular` (`None`): giữ tương thích ngược (mở toàn bộ sắc thái có sẵn).
    - Nếu Key mới có `emotion_granular=True`:
      + Mặc định khi chỉ tích tên nhân vật -> CHỈ mở giọng gốc `'normal'` (hoặc sắc thái đầu tiên nếu nhân vật không có `'normal'`).
      + Chỉ mở thêm các cảm xúc phụ (`'gentle'`, `'emotional'`, `'gentle_2'`...) khi Admin đã tích chọn rõ trong `allowed_voice_emotions`.
    """
    if not isinstance(lic_info, dict) or not lic_info.get("emotion_granular"):
        return None

    emos_dict = (pdata.get("emotions") or {}) if isinstance(pdata, dict) else {}
    target_norm = _norm_voice_lookup_key(cname)
    ve_map = lic_info.get("allowed_voice_emotions")
    if isinstance(ve_map, dict):
        for k_raw, e_list in ve_map.items():
            if _norm_voice_lookup_key(k_raw) == target_norm and isinstance(e_list, list) and e_list:
                return {str(x).strip().lower() for x in e_list if str(x).strip()}

    if "normal" in emos_dict or not emos_dict:
        return {"normal"}
    first_key = str(next(iter(emos_dict.keys()))).strip().lower()
    return {first_key} if first_key else {"normal"}


def _filter_catalog_profile_emotions(
    cname: str,
    pdata: Dict,
    lic_info: Dict,
    seller_env: bool,
    bundled_wav_names_low: Optional[set[str]] = None,
) -> Dict:
    """Lọc các sắc thái cảm xúc của một nhân vật bản quyền theo đúng quyền Key, vẫn bảo toàn cảm xúc riêng do khách tự tạo."""
    permitted_emos = resolve_permitted_emotions_for_catalog_voice(cname, pdata, lic_info)
    if permitted_emos is None:
        return pdata

    raw_emos = pdata.get("emotions") or {}
    if not isinstance(raw_emos, dict) or not raw_emos:
        return pdata

    raw_labels = pdata.get("emotion_labels") if isinstance(pdata.get("emotion_labels"), dict) else {}
    raw_tx = pdata.get("transcripts") if isinstance(pdata.get("transcripts"), dict) else {}

    kept_emos: Dict[str, str] = {}
    for ek, wf in raw_emos.items():
        ek_str = str(ek)
        ek_low = ek_str.strip().lower()
        meta_lb = raw_labels.get(ek_str) if isinstance(raw_labels.get(ek_str), dict) else {}
        is_cust_added = (not seller_env) and (
            bool(meta_lb.get("customer_added"))
            or (
                bundled_wav_names_low is not None
                and bool(bundled_wav_names_low)
                and os.path.basename(str(wf or "")).lower() not in bundled_wav_names_low
            )
        )
        if ek_low in permitted_emos or is_cust_added:
            kept_emos[ek_str] = wf

    if not kept_emos:
        # Đảm bảo nhân vật đã được tích trong Key luôn có ít nhất 1 mẫu gốc để không bị rỗng file
        if "normal" in raw_emos:
            kept_emos["normal"] = raw_emos["normal"]
        else:
            first_k, first_v = next(iter(raw_emos.items()))
            kept_emos[str(first_k)] = first_v

    if len(kept_emos) == len(raw_emos):
        return pdata

    out_entry = dict(pdata)
    out_entry["emotions"] = kept_emos
    if raw_tx:
        out_entry["transcripts"] = {k: v for k, v in raw_tx.items() if str(k) in kept_emos}
    if raw_labels:
        out_entry["emotion_labels"] = {k: v for k, v in raw_labels.items() if str(k) in kept_emos}
    return out_entry


def filter_profiles_by_license(all_profiles: Dict, lic_info: Optional[Dict] = None) -> Dict:
    """
    Lọc danh sách Giọng mẫu & Sắc thái cảm xúc được phép sử dụng theo đúng quyền đã ký trong License Key,
    ĐỒNG THỜI BẢO TOÀN 100% MỌI GIỌNG RIÊNG DO KHÁCH HÀNG ĐÃ TẠO TRÊN MÁY HỌ KHI HẾT HẠN ĐỔI KEY MỚI:
    - Mọi giọng do khách hàng tự thu âm / tải lên / chép vào máy (`user_created: True` hoặc không thuộc kho đóng gói Admin)
      LUÔN LUÔN được giữ nguyên 100% trên máy khách qua mọi lần hết hạn & nhập Key mới.
    - Với Key chế độ `'selected'`: mở đúng danh sách các giọng & đúng các sắc thái cảm xúc mà Admin đã tích cấp quyền.
    - Với Key chế độ `'all'` (`"v": ["*"]`): mở các giọng mặc định của bộ cài + toàn bộ giọng riêng của khách.
    """
    if not isinstance(all_profiles, dict) or not all_profiles:
        return {}

    info = lic_info if lic_info is not None else get_license_status(is_local_request=True)
    mode = info.get("allowed_voices_mode", "all")
    emo_granular = bool(info.get("emotion_granular"))

    catalog_mem = getattr(sys, "_chaos_voice_catalog", None)
    has_vault_catalog = isinstance(catalog_mem, dict) and bool(catalog_mem.get("catalog_profiles"))
    catalog_norm_names = {
        _norm_voice_lookup_key(k)
        for k in ((catalog_mem.get("catalog_profiles") or {}).keys() if has_vault_catalog else [])
    }
    default_norm_names = {
        _norm_voice_lookup_key(k)
        for k in ((catalog_mem.get("default_profiles") or {}).keys() if has_vault_catalog else [])
    }
    bundled_wav_names_low = (
        {os.path.basename(str(w)).lower() for w in (catalog_mem.get("bundled_wavs") or {}).keys()}
        if isinstance(catalog_mem, dict) and catalog_mem.get("bundled_wavs")
        else None
    )

    if mode != "selected" and not has_vault_catalog and not emo_granular:
        return all_profiles

    allowed_norm = {
        _norm_voice_lookup_key(v)
        for v in (info.get("allowed_voices") or [])
        if str(v).strip()
    }

    seller_env = is_seller_machine()
    filtered: Dict = {}
    for cname, pdata in all_profiles.items():
        if not isinstance(pdata, dict):
            continue
        cname_norm = _norm_voice_lookup_key(cname)

        if seller_env:
            # Trên máy Chủ sở hữu: chỉ những giọng tự tạo không nằm trong danh sách chọn của Key mới coi là giọng cá nhân ngoài Key
            is_user_own = bool(pdata.get("user_created")) and (mode != "selected" or cname_norm not in allowed_norm)
        else:
            is_catalog_voice = bool(pdata.get("bundled_demo")) or (
                has_vault_catalog and (cname_norm in catalog_norm_names) and not bool(pdata.get("user_created"))
            )
            is_user_own = bool(pdata.get("user_created")) or (not is_catalog_voice)

        if is_user_own:
            filtered[cname] = pdata
        elif mode == "selected" and cname_norm in allowed_norm:
            filtered[cname] = _filter_catalog_profile_emotions(
                cname, pdata, info, seller_env=seller_env, bundled_wav_names_low=bundled_wav_names_low
            )
        elif mode != "selected" and (not has_vault_catalog or cname_norm in default_norm_names):
            filtered[cname] = _filter_catalog_profile_emotions(
                cname, pdata, info, seller_env=seller_env, bundled_wav_names_low=bundled_wav_names_low
            )

    return filtered


def is_voice_permitted_by_license(sample_name: Optional[str], all_profiles: Dict, lic_info: Optional[Dict] = None) -> bool:
    """Kiểm tra một tên nhân vật cụ thể có nằm trong phạm vi giọng được cấp quyền (hoặc giọng riêng của khách) hay không."""
    if not sample_name:
        return True
    info = lic_info if lic_info is not None else get_license_status(is_local_request=True)
    permitted = filter_profiles_by_license(all_profiles, info)
    if sample_name in permitted:
        return True
    cand_norm = re.sub(r"\s+", " ", unicodedata.normalize("NFC", sample_name).strip()).lower()
    return any(
        re.sub(r"\s+", " ", unicodedata.normalize("NFC", k).strip()).lower() == cand_norm
        for k in permitted.keys()
    )


def require_commercial_access() -> None:
    """Chốt chặn bảo mật tầng Backend cho toàn bộ API tạo giọng & lưu kho giọng."""
    lic = get_license_status()
    if not lic.get("valid"):
        raise HTTPException(
            status_code=403,
            detail=lic.get("reason") or f"Vui lòng kích hoạt Mã Bản Quyền {BRAND_NAME} để sử dụng.",
        )
    legal = get_legal_consent_status()
    if not legal.get("accepted"):
        raise HTTPException(
            status_code=403,
            detail=f"Vui lòng xác nhận đồng ý Điều khoản Pháp lý & Quy định sử dụng giọng nói của {BRAND_NAME}.",
        )


def require_feature_access(feature_key: str, lic_info: Optional[Dict] = None) -> None:
    """Kiểm tra quyền mở khóa tính năng nâng cao theo phân tầng Gói VIP vs Gói Cơ Bản."""
    lic = lic_info if lic_info is not None else get_license_status()
    if not lic.get("valid"):
        require_commercial_access()
    feats = lic.get("features")
    if isinstance(feats, dict) and feats.get(feature_key) is False:
        feat_label = PREMIUM_FEATURE_KEYS.get(feature_key, feature_key)
        contact = get_vendor_contact()
        admin_hint = (
            f"{contact.get('admin_name') or 'Admin'} "
            f"({contact.get('phone_zalo') or contact.get('contact_link') or ''})"
        ).strip()
        raise HTTPException(
            status_code=403,
            detail=(
                f"Tính năng [{feat_label}] thuộc Gói VIP. Mã Bản Quyền hiện tại là Gói Cơ Bản — "
                f"vui lòng liên hệ {admin_hint} để nâng cấp mở khóa Gói VIP."
            ),
        )


def _measure_spoken_characters(raw_text: str) -> int:
    """Đếm số ký tự lời thoại thực tế (bỏ qua dòng mốc giờ .SRT và thẻ tên nhân vật `[Vai]:`)."""
    lines = []
    for ln in str(raw_text or "").splitlines():
        s = ln.strip()
        if not s or re.fullmatch(r"\d+", s):
            continue
        if "-->" in s and re.search(r"\d{1,2}:\d{2}:\d{2}", s):
            continue
        s = re.sub(r"^\s*\[[^\[\]\n]{1,70}\]\s*[:：]\s*", "", s)
        if s:
            lines.append(s)
    return len(" ".join(lines).strip())


def check_and_consume_license_quota(raw_text: str, consume_renders: int = 1) -> Dict:
    """
    Kiểm tra và trừ hạn mức của gói Key Demo (nếu Key có giới hạn `max_chars_per_job` hoặc `max_renders`).
    Các gói thương mại chính thức (`max_chars_per_job == 0` và `max_renders == 0`) đi qua tức thì không giới hạn.
    """
    with _LICENSE_LOCK:
        lic = get_license_status()
        max_chars = int(lic.get("max_chars_per_job") or 0)
        max_renders = int(lic.get("max_renders") or 0)
        if max_chars <= 0 and max_renders <= 0:
            return lic

        contact = get_vendor_contact()
        contact_hint = (
            f" Liên hệ {contact.get('admin_name') or 'Admin'} ({contact.get('phone_zalo') or contact.get('contact_link') or ''})"
            " để nâng cấp bản quyền chính thức không giới hạn!"
        )

        if max_chars > 0:
            spoken_len = _measure_spoken_characters(raw_text)
            if spoken_len > max_chars:
                raise HTTPException(
                    status_code=403,
                    detail=(
                        f"Key Demo dùng thử hiện tại giới hạn tối đa {max_chars} ký tự/lần tạo "
                        f"(nội dung bạn nhập đang dài {spoken_len} ký tự). Hãy rút gọn câu thử hoặc{contact_hint}"
                    ),
                )

        if max_renders > 0:
            _, lic_path, _ = _resolve_edition_storage_unlocked()
            raw_key = ""
            if os.path.isfile(lic_path):
                try:
                    with open(lic_path, "r", encoding="utf-8") as f:
                        raw_key = str((json.load(f) or {}).get("license_key") or "")
                except Exception:
                    raw_key = ""
            full_hash, _ = _compute_key_hashes(raw_key)
            if full_hash:
                ledger = _load_license_ledger_unlocked()
                usage_map = dict(ledger.get("usage_counts") or {})
                used = int(usage_map.get(full_hash) or 0)
                if used >= max_renders:
                    raise HTTPException(
                        status_code=403,
                        detail=(
                            f"Key Demo dùng thử đã hết lượt tạo miễn phí ({used}/{max_renders} lượt)."
                            f"{contact_hint}"
                        ),
                    )
                usage_map[full_hash] = used + max(1, int(consume_renders))
                ledger["usage_counts"] = usage_map
                _save_license_ledger_unlocked(ledger)
                lic["renders_used"] = usage_map[full_hash]
                lic["renders_remaining"] = max(0, max_renders - usage_map[full_hash])
        return lic


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=f"{BRAND_NAME} Commercial License Key Generator")
    sub = parser.add_subparsers(dest="cmd")

    p_hwid = sub.add_parser("hwid", help="Hiển thị Mã Thiết Bị (HWID) của máy hiện tại")

    p_issue = sub.add_parser("issue", help="Cấp Mã Bản Quyền mới cho khách hàng")
    p_issue.add_argument("--hwid", required=True, help="Mã thiết bị khách gửi (VD: CS-8A4F-29D1-E7C0 hoặc ANY)")
    p_issue.add_argument("--customer", default="Khách hàng ChaoStudio", help="Tên khách hàng / đơn vị mua")
    p_issue.add_argument(
        "--plan",
        default="lifetime",
        choices=["days_3", "trial", "monthly", "yearly", "custom", "lifetime"],
    )
    p_issue.add_argument("--scope", default="single_pc", choices=["single_pc", "lan_server"])
    p_issue.add_argument("--days", type=int, default=None, help="Số ngày tùy chỉnh (0 = Vĩnh viễn)")

    args = parser.parse_args()
    if args.cmd == "hwid":
        print(get_machine_hwid())
    elif args.cmd == "issue":
        res = issue_license_key(
            args.hwid,
            customer_name=args.customer,
            plan=args.plan,
            scope=args.scope,
            duration_days=args.days,
        )
        print(f"Khach hang : {res['customer_name']}")
        print(f"Ma may     : {res['hwid']}")
        print(f"Phien ban  : {res['scope_label']}")
        print(f"Goi        : {res['plan_label']}")
        print(f"License Key:\n{res['license_key']}")
    else:
        parser.print_help()

