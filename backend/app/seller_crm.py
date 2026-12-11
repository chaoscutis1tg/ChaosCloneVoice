"""
================================================================================
MODULE: seller_crm.py (Sổ Quản Lý Khách Hàng CRM & Combo Giọng Bán Hàng Cho Admin)
ĐÂY LÀ MODULE GÌ:
    Công cụ quản lý kinh doanh dành RIÊNG cho máy Chủ sở hữu (Seller Machine):
    - Tuyệt đối KHÔNG đóng gói vào file `.EXE` giao khách (`packager.py` loại bỏ hoàn toàn).
    - Tự động ghi sổ lịch sử cấp License Key (`samples/.seller_customers.json`):
      lưu Tên khách, SĐT/Zalo, Ghi chú, Mã máy HWID, Phiên bản, Gói hạn dùng,
      Danh sách giọng đã tích và trạng thái Sắp hết hạn / Đã hết hạn theo thời gian thực.
    - Hỗ trợ nạp thông tin khách cũ để Gia hạn 1 chạm đúng bộ giọng cũ và xuất file
      Excel `.CSV` (chuẩn UTF-8 BOM mở trực tiếp bằng Microsoft Excel tiếng Việt).
    - Quản lý các Gói Combo Giọng Bán Hàng 1 Chạm (Combo dựng sẵn + Combo tự lưu).
================================================================================
"""

import csv
import hashlib
import io
import json
import math
import os
import re
import threading
import time
import uuid
from typing import Dict, List, Tuple

from fastapi import HTTPException

from .config import SAMPLES_DIR

SELLER_CUSTOMERS_FILE = os.path.join(SAMPLES_DIR, ".seller_customers.json")
SELLER_COMBOS_FILE = os.path.join(SAMPLES_DIR, ".seller_voice_combos.json")

_CRM_LOCK = threading.RLock()


def _load_json_list_unlocked(path: str) -> List[Dict]:
    if os.path.isfile(path):
        try:
            with open(path, "r", encoding="utf-8") as f:
                data = json.load(f)
            if isinstance(data, list):
                return [x for x in data if isinstance(x, dict)]
        except Exception:
            pass
    return []


def _save_json_list_unlocked(path: str, items: List[Dict]) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = f"{path}.tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(items, f, ensure_ascii=False, indent=2)
    os.replace(tmp, path)


def _enrich_customer_live_status(rec: Dict, now_ts: float) -> Dict:
    item = dict(rec)
    exp_ts = int(item.get("expires_at") or 0)
    issued_ts = int(item.get("issued_at") or 0)

    item["issued_date_vn"] = (
        time.strftime("%d/%m/%Y %H:%M", time.localtime(issued_ts)) if issued_ts > 0 else ""
    )
    if exp_ts <= 0:
        item["status"] = "lifetime"
        item["status_label"] = "Vĩnh viễn"
        item["days_remaining"] = -1
        item["expires_date_vn"] = "Vĩnh viễn"
    else:
        item["expires_date_vn"] = time.strftime("%d/%m/%Y %H:%M", time.localtime(exp_ts))
        rem_sec = float(exp_ts) - now_ts
        if rem_sec <= 0:
            item["status"] = "expired"
            item["status_label"] = "Đã hết hạn"
            item["days_remaining"] = 0
        else:
            days_rem = max(1, int(math.ceil(rem_sec / 86400.0)))
            item["days_remaining"] = days_rem
            if rem_sec <= 3 * 86400.0:
                item["status"] = "expiring_soon"
                item["status_label"] = f"Sắp hết hạn ({days_rem} ngày)"
            else:
                item["status"] = "active"
                item["status_label"] = f"Còn {days_rem} ngày"
    return item


def record_issued_customer_license(
    issued: Dict,
    customer_contact: str = "",
    customer_note: str = "",
) -> Dict:
    """Tự động lưu hoặc cập nhật hồ sơ khách hàng trong Sổ Quản Lý mỗi khi Admin tạo Key."""
    hwid = str(issued.get("hwid") or "").strip().upper()
    scope = str(issued.get("scope") or "single_pc").strip().lower()
    if not hwid:
        return {}

    rec_key = hashlib.sha256(f"{hwid}|{scope}".encode("utf-8")).hexdigest()[:14]
    clean_contact = (customer_contact or "").strip()[:120]
    clean_note = (customer_note or "").strip()[:200]

    with _CRM_LOCK:
        records = _load_json_list_unlocked(SELLER_CUSTOMERS_FILE)
        prev_match = next((r for r in records if r.get("id") == rec_key), None)
        remaining = [r for r in records if r.get("id") != rec_key]

        merged_contact = clean_contact or (str(prev_match.get("customer_contact") or "") if prev_match else "")
        merged_note = clean_note or (str(prev_match.get("customer_note") or "") if prev_match else "")
        issue_count = int(prev_match.get("issue_count", 0) if prev_match else 0) + 1
        prev_transfers = int(prev_match.get("hwid_transfer_count", 0) if prev_match else 0)
        prev_history = list(prev_match.get("transfer_history") or []) if prev_match else []

        new_entry = {
            "id": rec_key,
            "hwid": hwid,
            "customer_name": str(issued.get("customer_name") or "Khách hàng ChaoStudio"),
            "customer_contact": merged_contact,
            "customer_note": merged_note,
            "scope": scope,
            "scope_label": str(issued.get("scope_label") or ""),
            "key_prefix": str(issued.get("key_prefix") or ""),
            "plan": str(issued.get("plan") or "lifetime"),
            "plan_label": str(issued.get("plan_label") or ""),
            "duration_days": int(issued.get("duration_days") or 0),
            "allowed_voices": list(issued.get("allowed_voices") or []),
            "voice_count": len(issued.get("allowed_voices") or []),
            "max_chars_per_job": int(issued.get("max_chars_per_job") or 0),
            "max_renders": int(issued.get("max_renders") or 0),
            "force_anti_scam": bool(issued.get("force_anti_scam")),
            "issued_at": int(issued.get("issued_at") or int(time.time())),
            "expires_at": int(issued.get("expires_at") or 0),
            "license_key": str(issued.get("license_key") or ""),
            "issue_count": issue_count,
            "hwid_transfer_count": prev_transfers,
            "transfer_history": prev_history,
        }
        updated_list = [new_entry] + remaining[:499]
        _save_json_list_unlocked(SELLER_CUSTOMERS_FILE, updated_list)
        return _enrich_customer_live_status(new_entry, time.time())


def list_seller_customers() -> Dict:
    with _CRM_LOCK:
        raw_list = _load_json_list_unlocked(SELLER_CUSTOMERS_FILE)

    now_ts = time.time()
    enriched = [_enrich_customer_live_status(r, now_ts) for r in raw_list]
    summary = {
        "total": len(enriched),
        "active": sum(1 for x in enriched if x["status"] in ("active", "lifetime")),
        "expiring_soon": sum(1 for x in enriched if x["status"] == "expiring_soon"),
        "expired": sum(1 for x in enriched if x["status"] == "expired"),
    }
    return {"customers": enriched, "summary": summary}


def delete_seller_customer(record_id: str) -> Dict:
    clean_id = (record_id or "").strip()
    with _CRM_LOCK:
        raw_list = _load_json_list_unlocked(SELLER_CUSTOMERS_FILE)
        next_list = [r for r in raw_list if str(r.get("id")) != clean_id]
        _save_json_list_unlocked(SELLER_CUSTOMERS_FILE, next_list)
    return list_seller_customers()


def transfer_customer_hwid(record_id: str, new_hwid: str, reason: str = "") -> Tuple[Dict, Dict]:
    """
    Chuyển Mã Thiết Bị (Đổi HWID) cho khách hàng khi khách cài lại Windows / nâng cấp máy:
    - Giữ nguyên thời hạn còn lại thực tế của gói (hoặc Vĩnh viễn), đúng bộ giọng cũ, phiên bản & cấu hình chống lừa đảo.
    - Ghi lại lịch sử đổi máy (`hwid_transfer_count` & `transfer_history`) để Admin kiểm soát chống chia sẻ chùa.
    """
    from .licensing import issue_license_key, normalize_hwid

    clean_id = (record_id or "").strip()
    norm_new = normalize_hwid(new_hwid)
    if not norm_new:
        raise HTTPException(status_code=400, detail="Vui lòng nhập Mã Thiết Bị (HWID) mới của khách.")

    with _CRM_LOCK:
        records = _load_json_list_unlocked(SELLER_CUSTOMERS_FILE)
        idx_target = next((i for i, r in enumerate(records) if str(r.get("id")) == clean_id), -1)
        if idx_target < 0:
            raise HTTPException(status_code=404, detail="Không tìm thấy hồ sơ khách hàng cần đổi Mã máy.")

        rec = dict(records[idx_target])
        old_hwid = str(rec.get("hwid") or "").strip().upper()
        if norm_new == old_hwid:
            raise HTTPException(status_code=400, detail="Mã máy mới đang trùng với Mã máy hiện tại của khách.")

        now_ts = int(time.time())
        exp_ts = int(rec.get("expires_at") or 0)
        rem_seconds = None
        if exp_ts > 0:
            if exp_ts <= now_ts:
                raise HTTPException(
                    status_code=400,
                    detail="Gói bản quyền của khách này đã hết hạn. Vui lòng bấm 'Nạp gia hạn' để cấp kỳ hạn mới.",
                )
            rem_seconds = max(3600, exp_ts - now_ts)

        scope = str(rec.get("scope") or "single_pc")
        issued = issue_license_key(
            target_hwid=norm_new,
            customer_name=str(rec.get("customer_name") or "Khách hàng ChaoStudio"),
            plan=str(rec.get("plan") or "lifetime"),
            scope=scope,
            duration_days=int(rec.get("duration_days") or 0) if exp_ts > 0 else None,
            duration_seconds=rem_seconds,
            allowed_voices=list(rec.get("allowed_voices") or []),
            max_chars_per_job=int(rec.get("max_chars_per_job") or 0),
            max_renders=int(rec.get("max_renders") or 0),
            force_anti_scam=bool(rec.get("force_anti_scam")),
        )

        new_rec_key = hashlib.sha256(f"{issued['hwid']}|{scope}".encode("utf-8")).hexdigest()[:14]
        history = list(rec.get("transfer_history") or [])
        history.insert(
            0,
            {
                "old_hwid": old_hwid,
                "new_hwid": issued["hwid"],
                "transferred_at_vn": time.strftime("%d/%m/%Y %H:%M", time.localtime(now_ts)),
                "reason": (reason or "Đổi máy / Cài lại phần cứng").strip()[:120],
            },
        )
        updated_rec = {
            **rec,
            "id": new_rec_key,
            "hwid": issued["hwid"],
            "issued_at": issued["issued_at"],
            "expires_at": issued["expires_at"],
            "license_key": issued["license_key"],
            "hwid_transfer_count": int(rec.get("hwid_transfer_count") or 0) + 1,
            "transfer_history": history[:20],
        }
        remaining = [r for i, r in enumerate(records) if i != idx_target and str(r.get("id")) != new_rec_key]
        _save_json_list_unlocked(SELLER_CUSTOMERS_FILE, [updated_rec] + remaining)
        enriched = _enrich_customer_live_status(updated_rec, time.time())
    return issued, enriched


def export_seller_customers_csv_bytes() -> Tuple[bytes, str]:
    """Xuất danh sách khách hàng ra file `.CSV` chuẩn UTF-8 BOM mở thẳng bằng Microsoft Excel."""
    data = list_seller_customers()["customers"]
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(
        [
            "STT",
            "Tên Khách Hàng",
            "SĐT / Zalo / Liên Hệ",
            "Mã Thiết Bị (HWID)",
            "Phiên Bản",
            "Gói Bản Quyền",
            "Trạng Thái",
            "Ngày Cấp",
            "Ngày Hết Hạn",
            "Số Giọng Mở Khóa",
            "Danh Sách Giọng",
            "Số Lần Cấp/Gia Hạn",
            "Số Lần Đổi Máy (HWID)",
            "Ghi Chú",
        ]
    )
    for idx, c in enumerate(data, start=1):
        writer.writerow(
            [
                idx,
                c.get("customer_name", ""),
                c.get("customer_contact", ""),
                c.get("hwid", ""),
                c.get("scope_label", ""),
                c.get("plan_label", ""),
                c.get("status_label", ""),
                c.get("issued_date_vn", ""),
                c.get("expires_date_vn", ""),
                c.get("voice_count", 0),
                ", ".join(c.get("allowed_voices") or []),
                c.get("issue_count", 1),
                c.get("hwid_transfer_count", 0),
                c.get("customer_note", ""),
            ]
        )
    csv_bytes = b"\xef\xbb\xbf" + out.getvalue().encode("utf-8")
    fname = f"So_Khach_Hang_ChaoStudio_{time.strftime('%Y%m%d')}.csv"
    return csv_bytes, fname


def get_all_voice_combos(all_profiles: Dict) -> List[Dict]:
    """Kết hợp bộ Combo Giọng thương mại dựng sẵn + các Combo riêng do Admin tự lưu."""
    all_names = list(all_profiles.keys())
    rf_names = [k for k, v in all_profiles.items() if isinstance(v, dict) and v.get("royalty_free")]

    movie_kw = ("thuyết minh", "dẫn chuyện", "ông già", "giọng nữ", "trầm ấm", "thanh lương", "minh hùng")
    story_kw = (
        "vua",
        "mẫu hậu",
        "lạc long",
        "âu cơ",
        "mỵ châu",
        "trọng thủy",
        "thục phán",
        "triệu",
        "sứ giả",
        "kim quy",
        "hắc long",
        "thủy tinh",
        "nội hầu",
    )
    podcast_kw = ("podcast", "đời thường", "ngọc hoa", "minh khôi", "mai anh", "tuấn anh", "ngọc linh", "adam")

    def _pick_by_cat_or_kw(target_cats: tuple, keywords: tuple) -> List[str]:
        picked = list(rf_names)
        for k, v in all_profiles.items():
            if k in picked or not isinstance(v, dict):
                continue
            cat = str(v.get("category") or "").lower()
            low_k = k.lower()
            if cat in target_cats or any(kw in low_k for kw in keywords):
                picked.append(k)
        return picked

    builtin_combos = [
        {
            "id": "builtin_basic",
            "name": "Gói Cơ Bản",
            "voices": rf_names or all_names[:7],
            "builtin": True,
        },
        {
            "id": "builtin_movie",
            "name": "Combo Review Phim",
            "voices": _pick_by_cat_or_kw(("narration", "news"), movie_kw),
            "builtin": True,
        },
        {
            "id": "builtin_story",
            "name": "Combo Truyện & Cổ Trang",
            "voices": _pick_by_cat_or_kw(("story", "character", "game"), story_kw),
            "builtin": True,
        },
        {
            "id": "builtin_podcast",
            "name": "Combo Podcast & Đời Thường",
            "voices": _pick_by_cat_or_kw(("podcast", "conversational"), podcast_kw),
            "builtin": True,
        },
        {
            "id": "builtin_vip_all",
            "name": "Gói VIP Full Kho",
            "voices": all_names,
            "builtin": True,
        },
    ]

    valid_set = set(all_names)
    with _CRM_LOCK:
        saved = _load_json_list_unlocked(SELLER_COMBOS_FILE)

    custom_combos: List[Dict] = []
    for item in saved:
        cid = str(item.get("id") or "").strip()
        cname = str(item.get("name") or "").strip()
        cvoices = [v for v in (item.get("voices") or []) if v in valid_set]
        if cid and cname and cvoices:
            custom_combos.append(
                {
                    "id": cid,
                    "name": cname,
                    "voices": cvoices,
                    "builtin": False,
                }
            )

    return builtin_combos + custom_combos


def save_custom_voice_combo(name: str, voices: List[str], all_profiles: Dict) -> List[Dict]:
    clean_name = re.sub(r"\s+", " ", (name or "").strip())[:50]
    if not clean_name:
        raise HTTPException(status_code=400, detail="Vui lòng nhập tên Gói Combo Giọng cần lưu.")
    valid_set = set(all_profiles.keys())
    clean_voices = [v for v in (voices or []) if v in valid_set]
    if not clean_voices:
        raise HTTPException(status_code=400, detail="Hãy tích chọn ít nhất 1 giọng trước khi lưu Combo.")

    with _CRM_LOCK:
        saved = _load_json_list_unlocked(SELLER_COMBOS_FILE)
        existing_id = next(
            (str(x.get("id")) for x in saved if str(x.get("name", "")).lower() == clean_name.lower()),
            "",
        )
        combo_id = existing_id or f"custom_{uuid.uuid4().hex[:8]}"
        remaining = [x for x in saved if str(x.get("id")) != combo_id]
        remaining.append({"id": combo_id, "name": clean_name, "voices": clean_voices})
        _save_json_list_unlocked(SELLER_COMBOS_FILE, remaining)

    return get_all_voice_combos(all_profiles)


def delete_custom_voice_combo(combo_id: str, all_profiles: Dict) -> List[Dict]:
    clean_id = (combo_id or "").strip()
    with _CRM_LOCK:
        saved = _load_json_list_unlocked(SELLER_COMBOS_FILE)
        next_list = [x for x in saved if str(x.get("id")) != clean_id]
        _save_json_list_unlocked(SELLER_COMBOS_FILE, next_list)
    return get_all_voice_combos(all_profiles)

