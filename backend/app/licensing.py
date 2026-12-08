"""
================================================================================
MODULE: licensing.py (Quản lý Bản quyền Mã máy HWID RSA-2048 & Pháp lý Thương mại)
ĐÂY LÀ MODULE GÌ:
    Bảo vệ bản quyền phần mềm thương mại ChaoStudio và tuân thủ pháp luật Việt Nam:
    1. Mã Thiết Bị (HWID `CS-XXXX-XXXX-XXXX`): Trích xuất định danh phần cứng/hệ điều hành
       cố định của máy khách (không thay đổi khi đổi mạng Wi-Fi / LAN).
    2. Chữ ký số Bất đối xứng RSA-2048 (`CHAO1.<payload>.<signature>`):
       - Trong mã nguồn giao khách CHỈ chứa Khóa Công Khai (`PUBLIC_MODULUS_N`),
         khách hàng không thể tự sinh hay làm giả License Key dù đọc mã nguồn.
       - Chỉ máy Chủ sở hữu có file `.seller_private_key.json` (đã chặn trong `.gitignore`)
         mới có quyền cấp Mã Bản Quyền (Dùng thử / Tháng / Năm / Vĩnh viễn).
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
import threading
import time
from typing import Dict, Optional

from fastapi import HTTPException

from .config import (
    BRAND_NAME,
    LEGAL_CONSENT_FILE,
    LICENSE_FILE,
    SELLER_PRIVATE_KEY_FILE,
    VENDOR_CONTACT_FILE,
    get_deployment_mode,
)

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

LEGAL_TERMS_VERSION = "2026.1"

PLAN_LABELS = {
    "trial": "Gói Dùng thử",
    "monthly": "Gói Tháng",
    "yearly": "Gói Năm",
    "custom": "Gói Tùy chỉnh",
    "lifetime": "Bản quyền Vĩnh viễn",
}

PLAN_DEFAULT_DAYS = {
    "trial": 7,
    "monthly": 30,
    "yearly": 365,
    "custom": 30,
    "lifetime": 0,
}

SCOPE_LABELS = {
    "single_pc": "Bản Ứng Dụng (Chỉ 1 Máy)",
    "lan_server": "Bản Web (Mạng LAN Đa Máy)",
}

DEFAULT_VENDOR_CONTACT = {
    "admin_name": "Admin ChaoStudio",
    "phone_zalo": "",
    "contact_link": "",
    "support_note": "Liên hệ Admin kèm Mã Thiết Bị bên trên để nhận hoặc gia hạn License Key mới.",
}

_LICENSE_LOCK = threading.RLock()
_CACHED_HWID: Optional[str] = None


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def _b64url_decode(txt: str) -> bytes:
    pad = "=" * ((4 - (len(txt) % 4)) % 4)
    return base64.urlsafe_b64decode((txt + pad).encode("ascii"))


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


def issue_license_key(
    target_hwid: str,
    customer_name: str = "Khách hàng ChaoStudio",
    plan: str = "lifetime",
    scope: str = "single_pc",
    duration_days: Optional[int] = None,
    duration_seconds: Optional[int] = None,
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
    plan_key = (plan or "lifetime").strip().lower()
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

    payload_obj = {
        "h": norm_hwid,
        "c": clean_customer,
        "p": plan_key,
        "s": scope_key,
        "i": now_ts,
        "e": exp_ts,
    }
    payload_bytes = json.dumps(payload_obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    block_int = int.from_bytes(_build_pkcs1_digest_block(payload_bytes), "big")
    sig_int = pow(block_int, priv_d, mod_n)
    sig_bytes = sig_int.to_bytes(RSA_BLOCK_LEN, "big")

    license_key = f"CHAO1.{_b64url_encode(payload_bytes)}.{_b64url_encode(sig_bytes)}"
    return {
        "license_key": license_key,
        "hwid": norm_hwid,
        "customer_name": clean_customer,
        "plan": plan_key,
        "plan_label": PLAN_LABELS.get(plan_key, "Thương mại"),
        "scope": scope_key,
        "scope_label": SCOPE_LABELS[scope_key],
        "issued_at": now_ts,
        "expires_at": exp_ts,
        "duration_days": days,
    }


def verify_license_key(
    license_key: str,
    current_hwid: Optional[str] = None,
    last_seen_ts: float = 0.0,
) -> Dict:
    """Xác thực chữ ký RSA-2048, đối chiếu Mã Thiết Bị (HWID) và thời hạn bản quyền Offline."""
    hwid = current_hwid or get_machine_hwid()
    raw = re.sub(r"\s+", "", (license_key or "").strip())
    default_scope = "single_pc" if get_deployment_mode() == "desktop" else "lan_server"
    base_fail = {
        "valid": False,
        "state": "invalid",
        "hwid": hwid,
        "customer_name": "",
        "plan": "",
        "plan_label": "Chưa kích hoạt",
        "scope": default_scope,
        "scope_label": SCOPE_LABELS[default_scope],
        "expires_at": 0,
        "expires_date_vn": "",
        "days_remaining": 0,
        "hours_remaining": 0,
        "expiring_soon": False,
    }

    if not raw:
        return {**base_fail, "reason": "Chưa nhập Mã Bản Quyền."}

    parts = raw.split(".")
    if len(parts) != 3 or parts[0] != "CHAO1":
        return {**base_fail, "reason": "Định dạng Mã Bản Quyền không hợp lệ."}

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

        payload = json.loads(payload_bytes.decode("utf-8"))
    except Exception:
        return {**base_fail, "reason": "Không thể giải mã Mã Bản Quyền."}

    lic_hwid = normalize_hwid(str(payload.get("h", "")))
    if lic_hwid != "ANY" and lic_hwid != hwid:
        return {
            **base_fail,
            "reason": f"Mã Bản Quyền này được cấp cho thiết bị khác ({lic_hwid}), không khớp với máy hiện tại ({hwid}).",
        }

    now_ts = time.time()
    issued_ts = float(payload.get("i", 0))
    exp_ts = int(payload.get("e", 0))
    plan_key = str(payload.get("p", "lifetime"))
    raw_scope = str(payload.get("s", "")).strip().lower()
    scope_key = raw_scope if raw_scope in SCOPE_LABELS else default_scope

    # Kiểm tra tương thích loại Bản cài đặt vs loại Key:
    # Không cho phép dùng Key "Chỉ 1 Máy" để kích hoạt trên Bản Web Mạng LAN phát cho nhiều máy
    if get_deployment_mode() == "web_lan" and not is_seller_machine() and scope_key == "single_pc":
        return {
            **base_fail,
            "scope": scope_key,
            "scope_label": SCOPE_LABELS[scope_key],
            "reason": (
                "Mã Bản Quyền này thuộc gói Bản Ứng Dụng (Chỉ 1 Máy), không dùng được cho Bản Web Mạng LAN. "
                "Vui lòng liên hệ Admin để nâng cấp Key Bản Web Mạng LAN."
            ),
        }

    # Bảo vệ chống lùi đồng hồ hệ thống đối với gói có thời hạn
    exp_date_vn = (
        time.strftime("%d/%m/%Y %H:%M", time.localtime(exp_ts))
        if exp_ts > 0
        else "Vĩnh viễn"
    )
    resolved_plan_label = PLAN_LABELS.get(plan_key, "Bản quyền Thương mại")

    if exp_ts > 0:
        ref_floor = max(issued_ts, float(last_seen_ts or 0.0))
        if now_ts + 172800 < ref_floor:
            return {
                **base_fail,
                "state": "clock_tamper",
                "reason": "Đồng hồ hệ thống trên máy đang bị lùi ngày giờ bất thường. Vui lòng đồng bộ lại đúng giờ Windows.",
            }
        if now_ts > exp_ts:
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
                    f"{resolved_plan_label} đã hết hạn vào {exp_date_vn}. "
                    "Vui lòng liên hệ Admin để nhận Key mới — chỉ cần dán Key mới vào bên dưới là tiếp tục sử dụng ngay."
                ),
            }
        rem_sec = max(1.0, float(exp_ts) - now_ts)
        days_rem = max(1, int(math.ceil(rem_sec / 86400.0)))
        hours_rem = max(1, int(math.ceil(rem_sec / 3600.0)))
        expiring_soon = rem_sec <= (3 * 86400)
    else:
        days_rem = -1  # Vĩnh viễn
        hours_rem = -1
        expiring_soon = False

    return {
        "valid": True,
        "state": "active",
        "hwid": hwid,
        "licensed_hwid": lic_hwid,
        "customer_name": str(payload.get("c", "Khách hàng ChaoStudio")),
        "plan": plan_key,
        "plan_label": resolved_plan_label,
        "scope": scope_key,
        "scope_label": SCOPE_LABELS[scope_key],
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
    Đọc và kiểm tra trạng thái bản quyền hiện tại của máy chủ:
    - KHÔNG tự động mở khóa ngầm: Mọi thiết bị khi chưa nhập Mã Bản Quyền hợp lệ đều ở trạng thái Khóa (`valid=False`).
    - Cờ `is_seller_machine` chỉ bật khi truy cập trực tiếp tại máy Chủ sở hữu (`localhost`) có chứa khóa bí mật.
    """
    with _LICENSE_LOCK:
        hwid = get_machine_hwid()
        seller_mode = bool(is_seller_machine() and is_local_request)

        if not os.path.isfile(LICENSE_FILE):
            def_sc = "single_pc" if get_deployment_mode() == "desktop" else "lan_server"
            return {
                "valid": False,
                "state": "unactivated",
                "hwid": hwid,
                "customer_name": "",
                "plan": "",
                "plan_label": "Chưa kích hoạt",
                "scope": def_sc,
                "scope_label": SCOPE_LABELS[def_sc],
                "expires_at": 0,
                "days_remaining": 0,
                "reason": "Phần mềm chưa kích hoạt bản quyền. Vui lòng nhập License Key hợp lệ để mở khóa sử dụng.",
                "is_seller_machine": seller_mode,
            }

        try:
            with open(LICENSE_FILE, "r", encoding="utf-8") as f:
                saved = json.load(f)
            raw_key = str(saved.get("license_key", ""))
            last_seen = float(saved.get("last_seen_ts", 0.0))
        except Exception:
            raw_key = ""
            last_seen = 0.0

        info = verify_license_key(raw_key, current_hwid=hwid, last_seen_ts=last_seen)
        info["is_seller_machine"] = seller_mode

        # Cập nhật mốc thời gian hoạt động hợp lệ gần nhất
        if info["valid"] and time.time() > last_seen + 3600:
            try:
                tmp = f"{LICENSE_FILE}.tmp"
                with open(tmp, "w", encoding="utf-8") as f:
                    json.dump(
                        {
                            "license_key": raw_key,
                            "activated_at": saved.get("activated_at", int(time.time())),
                            "last_seen_ts": int(time.time()),
                        },
                        f,
                        ensure_ascii=False,
                        indent=2,
                    )
                os.replace(tmp, LICENSE_FILE)
            except Exception:
                pass
        return info


def activate_license_key(
    license_key: str,
    accept_terms: bool = True,
    is_local_request: bool = True,
) -> Dict:
    """Kích hoạt Mã Bản Quyền xuống đĩa nếu khớp Mã Thiết Bị hiện tại (kèm lưu đồng ý điều khoản)."""
    with _LICENSE_LOCK:
        clean_key = re.sub(r"\s+", "", (license_key or "").strip())
        info = verify_license_key(clean_key)
        if not info["valid"]:
            raise HTTPException(status_code=400, detail=info["reason"] or "Mã Bản Quyền không hợp lệ.")

        now_ts = int(time.time())
        tmp = f"{LICENSE_FILE}.tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(
                {
                    "license_key": clean_key,
                    "hwid": info["hwid"],
                    "customer_name": info["customer_name"],
                    "activated_at": now_ts,
                    "last_seen_ts": now_ts,
                },
                f,
                ensure_ascii=False,
                indent=2,
            )
        os.replace(tmp, LICENSE_FILE)
        if accept_terms:
            accept_legal_terms(accepted_by=info["customer_name"] or "Người sử dụng hợp pháp")
        info["is_seller_machine"] = bool(is_seller_machine() and is_local_request)
        return info


def deactivate_license_key(is_local_request: bool = True) -> Dict:
    """Gỡ Mã Bản Quyền hiện tại và đưa phần mềm về trạng thái Khóa bắt buộc nhập lại Key."""
    with _LICENSE_LOCK:
        if os.path.isfile(LICENSE_FILE):
            try:
                os.remove(LICENSE_FILE)
            except OSError:
                pass
        return get_license_status(is_local_request=is_local_request)


def get_legal_consent_status() -> Dict:
    """Kiểm tra người dùng trên máy này đã đọc và đồng ý Điều khoản Pháp lý Việt Nam chưa."""
    with _LICENSE_LOCK:
        if os.path.isfile(LEGAL_CONSENT_FILE):
            try:
                with open(LEGAL_CONSENT_FILE, "r", encoding="utf-8") as f:
                    data = json.load(f)
                if data.get("accepted") and data.get("terms_version") == LEGAL_TERMS_VERSION:
                    return {
                        "accepted": True,
                        "terms_version": LEGAL_TERMS_VERSION,
                        "accepted_at": data.get("accepted_at", 0),
                        "accepted_by": data.get("accepted_by", ""),
                    }
            except Exception:
                pass
        return {
            "accepted": False,
            "terms_version": LEGAL_TERMS_VERSION,
            "accepted_at": 0,
            "accepted_by": "",
        }


def accept_legal_terms(accepted_by: str = "") -> Dict:
    """Lưu biên bản đồng ý Điều khoản Pháp lý & Miễn trừ trách nhiệm xuống máy chủ."""
    with _LICENSE_LOCK:
        now_ts = int(time.time())
        record = {
            "accepted": True,
            "terms_version": LEGAL_TERMS_VERSION,
            "accepted_at": now_ts,
            "accepted_iso": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(now_ts)),
            "hwid": get_machine_hwid(),
            "accepted_by": (accepted_by or "Người sử dụng hợp pháp").strip()[:80],
            "regulations_acknowledged": [
                "Nghị định 13/2023/NĐ-CP & Luật Bảo vệ dữ liệu cá nhân (Dữ liệu sinh trắc học giọng nói)",
                "Điều 32 Bộ luật Dân sự & Luật Sở hữu trí tuệ",
                "Luật An ninh mạng & Quy định minh bạch nội dung AI tạo sinh",
            ],
        }
        tmp = f"{LEGAL_CONSENT_FILE}.tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(record, f, ensure_ascii=False, indent=2)
        os.replace(tmp, LEGAL_CONSENT_FILE)
        return {
            "accepted": True,
            "terms_version": LEGAL_TERMS_VERSION,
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


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=f"{BRAND_NAME} Commercial License Key Generator")
    sub = parser.add_subparsers(dest="cmd")

    p_hwid = sub.add_parser("hwid", help="Hiển thị Mã Thiết Bị (HWID) của máy hiện tại")

    p_issue = sub.add_parser("issue", help="Cấp Mã Bản Quyền mới cho khách hàng")
    p_issue.add_argument("--hwid", required=True, help="Mã thiết bị khách gửi (VD: CS-8A4F-29D1-E7C0 hoặc ANY)")
    p_issue.add_argument("--customer", default="Khách hàng ChaoStudio", help="Tên khách hàng / đơn vị mua")
    p_issue.add_argument("--plan", default="lifetime", choices=["trial", "monthly", "yearly", "custom", "lifetime"])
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

