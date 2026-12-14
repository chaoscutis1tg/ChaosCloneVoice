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
from typing import Dict, List, Optional, Tuple

from fastapi import HTTPException

from .config import SAMPLES_DIR

SELLER_CUSTOMERS_FILE = os.path.join(SAMPLES_DIR, ".seller_customers.json")
SELLER_COMBOS_FILE = os.path.join(SAMPLES_DIR, ".seller_voice_combos.json")
SELLER_PRICING_FILE = os.path.join(SAMPLES_DIR, ".seller_pricing.json")

DEFAULT_PLAN_PRICES_VND: Dict[str, Dict[str, int]] = {
    "single_pc": {
        "demo": 0,
        "days_3": 79000,
        "trial": 149000,
        "monthly": 299000,
        "yearly": 1990000,
        "lifetime": 3990000,
        "custom": 299000,
    },
    "lan_server": {
        "demo": 0,
        "days_3": 159000,
        "trial": 299000,
        "monthly": 599000,
        "yearly": 3990000,
        "lifetime": 7990000,
        "custom": 599000,
    },
}

_CRM_LOCK = threading.RLock()


def get_seller_pricing() -> Dict[str, Dict[str, int]]:
    """Đọc bảng giá niêm yết gợi ý theo từng gói (App 1 Máy vs Web LAN) để tự điền nhanh khi chốt đơn."""
    merged = {
        sc: dict(plan_map) for sc, plan_map in DEFAULT_PLAN_PRICES_VND.items()
    }
    with _CRM_LOCK:
        if os.path.isfile(SELLER_PRICING_FILE):
            try:
                with open(SELLER_PRICING_FILE, "r", encoding="utf-8") as f:
                    saved = json.load(f)
                if isinstance(saved, dict):
                    for sc in ("single_pc", "lan_server"):
                        src = saved.get(sc)
                        if isinstance(src, dict):
                            for pk in merged[sc].keys():
                                if pk in src and src[pk] is not None:
                                    merged[sc][pk] = max(0, min(500_000_000, int(src[pk])))
            except Exception:
                pass
    merged["single_pc"]["demo"] = 0
    merged["lan_server"]["demo"] = 0
    return merged


def save_seller_pricing(pricing_map: Dict) -> Dict[str, Dict[str, int]]:
    """Lưu bảng giá niêm yết gợi ý riêng của Admin."""
    current = get_seller_pricing()
    if isinstance(pricing_map, dict):
        for sc in ("single_pc", "lan_server"):
            src = pricing_map.get(sc)
            if isinstance(src, dict):
                for pk in current[sc].keys():
                    if pk in src and src[pk] is not None:
                        current[sc][pk] = max(0, min(500_000_000, int(src[pk])))
    current["single_pc"]["demo"] = 0
    current["lan_server"]["demo"] = 0
    with _CRM_LOCK:
        os.makedirs(os.path.dirname(SELLER_PRICING_FILE), exist_ok=True)
        tmp = f"{SELLER_PRICING_FILE}.tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(current, f, ensure_ascii=False, indent=2)
        os.replace(tmp, SELLER_PRICING_FILE)
    return current


def resolve_default_order_price(scope: str, plan: str, tier: str = "vip") -> int:
    sc = "lan_server" if (scope or "").strip().lower() == "lan_server" else "single_pc"
    pk = (plan or "lifetime").strip().lower()
    if pk == "demo":
        return 0
    table = get_seller_pricing()
    base = int(table.get(sc, {}).get(pk, table[sc].get("monthly", 0)))
    if (tier or "vip").strip().lower() == "basic" and base > 0:
        return int(round((base * 0.7) / 1000.0) * 1000)
    return base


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
    price_vnd: Optional[int] = None,
) -> Dict:
    """Tự động lưu hoặc cập nhật hồ sơ khách hàng & doanh thu trong Sổ Quản Lý mỗi khi Admin tạo Key."""
    hwid = str(issued.get("hwid") or "").strip().upper()
    scope = str(issued.get("scope") or "single_pc").strip().lower()
    if not hwid:
        return {}

    rec_key = hashlib.sha256(f"{hwid}|{scope}".encode("utf-8")).hexdigest()[:14]
    clean_contact = (customer_contact or "").strip()[:120]
    clean_note = (customer_note or "").strip()[:200]
    plan_code = str(issued.get("plan") or "lifetime").strip().lower()
    tier_code = str(issued.get("tier") or "vip").strip().lower()
    issued_ts = int(issued.get("issued_at") or int(time.time()))

    if price_vnd is not None:
        order_price = max(0, min(500_000_000, int(price_vnd)))
    else:
        order_price = resolve_default_order_price(scope, plan_code, tier_code)

    with _CRM_LOCK:
        records = _load_json_list_unlocked(SELLER_CUSTOMERS_FILE)
        prev_match = next((r for r in records if r.get("id") == rec_key), None)
        remaining = [r for r in records if r.get("id") != rec_key]

        merged_contact = clean_contact or (str(prev_match.get("customer_contact") or "") if prev_match else "")
        merged_note = clean_note or (str(prev_match.get("customer_note") or "") if prev_match else "")
        issue_count = int(prev_match.get("issue_count", 0) if prev_match else 0) + 1
        prev_transfers = int(prev_match.get("hwid_transfer_count", 0) if prev_match else 0)
        prev_history = list(prev_match.get("transfer_history") or []) if prev_match else []

        prev_orders = list(prev_match.get("order_history") or []) if prev_match else []
        if prev_match and not prev_orders and int(prev_match.get("price_vnd") or 0) > 0:
            prev_orders.append(
                {
                    "order_id": "legacy",
                    "issued_at": int(prev_match.get("issued_at") or issued_ts),
                    "plan": str(prev_match.get("plan") or ""),
                    "plan_label": str(prev_match.get("plan_label") or ""),
                    "tier": str(prev_match.get("tier") or "vip"),
                    "price_vnd": int(prev_match.get("price_vnd") or 0),
                }
            )
        prev_orders.append(
            {
                "order_id": uuid.uuid4().hex[:8],
                "issued_at": issued_ts,
                "plan": plan_code,
                "plan_label": str(issued.get("plan_label") or ""),
                "tier": tier_code,
                "price_vnd": order_price,
            }
        )
        order_history = prev_orders[-50:]
        cumulative_rev = sum(max(0, int(o.get("price_vnd") or 0)) for o in order_history)

        new_entry = {
            "id": rec_key,
            "hwid": hwid,
            "customer_name": str(issued.get("customer_name") or "Khách hàng ChaoStudio"),
            "customer_contact": merged_contact,
            "customer_note": merged_note,
            "scope": scope,
            "scope_label": str(issued.get("scope_label") or ""),
            "key_prefix": str(issued.get("key_prefix") or ""),
            "plan": plan_code,
            "plan_label": str(issued.get("plan_label") or ""),
            "tier": tier_code,
            "tier_label": str(issued.get("tier_label") or ("Gói Cơ Bản" if tier_code == "basic" else "Gói VIP (Full tính năng)")),
            "allowed_features": list(issued.get("allowed_features") or []),
            "price_vnd": order_price,
            "cumulative_revenue_vnd": cumulative_rev,
            "order_history": order_history,
            "duration_days": int(issued.get("duration_days") or 0),
            "allowed_voices": list(issued.get("allowed_voices") or []),
            "voice_count": len(issued.get("allowed_voices") or []),
            "emotion_granular": bool(issued.get("emotion_granular")),
            "allowed_voice_emotions": dict(issued.get("allowed_voice_emotions") or {}),
            "extra_emotion_count": int(issued.get("extra_emotion_count") or 0),
            "max_chars_per_job": int(issued.get("max_chars_per_job") or 0),
            "max_renders": int(issued.get("max_renders") or 0),
            "force_anti_scam": bool(issued.get("force_anti_scam")),
            "issued_at": issued_ts,
            "expires_at": int(issued.get("expires_at") or 0),
            "license_key": str(issued.get("license_key") or ""),
            "issue_count": issue_count,
            "hwid_transfer_count": prev_transfers,
            "transfer_history": prev_history,
        }
        updated_list = [new_entry] + remaining[:499]
        _save_json_list_unlocked(SELLER_CUSTOMERS_FILE, updated_list)
        return _enrich_customer_live_status(new_entry, time.time())


def update_customer_order_price(record_id: str, new_price_vnd: int) -> Dict:
    """Cho phép Admin sửa nhanh giá thực thu của đơn hàng gần nhất trực tiếp trên Sổ Khách Hàng."""
    clean_id = (record_id or "").strip()
    clamped_price = max(0, min(500_000_000, int(new_price_vnd or 0)))
    with _CRM_LOCK:
        records = _load_json_list_unlocked(SELLER_CUSTOMERS_FILE)
        found = False
        for rec in records:
            if str(rec.get("id")) == clean_id:
                found = True
                rec["price_vnd"] = clamped_price
                orders = list(rec.get("order_history") or [])
                if orders:
                    orders[-1]["price_vnd"] = clamped_price
                else:
                    orders = [
                        {
                            "order_id": uuid.uuid4().hex[:8],
                            "issued_at": int(rec.get("issued_at") or int(time.time())),
                            "plan": str(rec.get("plan") or ""),
                            "plan_label": str(rec.get("plan_label") or ""),
                            "tier": str(rec.get("tier") or "vip"),
                            "price_vnd": clamped_price,
                        }
                    ]
                rec["order_history"] = orders
                rec["cumulative_revenue_vnd"] = sum(max(0, int(o.get("price_vnd") or 0)) for o in orders)
                break
        if not found:
            raise HTTPException(status_code=404, detail="Không tìm thấy hồ sơ khách hàng cần cập nhật giá.")
        _save_json_list_unlocked(SELLER_CUSTOMERS_FILE, records)
    return list_seller_customers()


def list_seller_customers() -> Dict:
    with _CRM_LOCK:
        raw_list = _load_json_list_unlocked(SELLER_CUSTOMERS_FILE)

    now_ts = time.time()
    cur_ym = time.strftime("%Y-%m", time.localtime(now_ts))
    cur_ymd = time.strftime("%Y-%m-%d", time.localtime(now_ts))

    total_rev = 0
    month_rev = 0
    today_rev = 0
    paid_orders = 0
    month_orders = 0
    today_orders = 0
    app_rev = 0
    web_rev = 0
    app_customers = 0
    web_customers = 0

    enriched = []
    for r in raw_list:
        item = _enrich_customer_live_status(r, now_ts)
        item.setdefault("tier", "vip")
        item.setdefault(
            "tier_label",
            "Gói Cơ bản" if item["tier"] == "basic" else "Đầy đủ tính năng",
        )
        item.setdefault("price_vnd", 0)
        is_web_scope = str(item.get("scope") or "").lower() == "lan_server"
        if is_web_scope:
            web_customers += 1
        else:
            app_customers += 1

        orders = list(item.get("order_history") or [])
        if not orders and int(item.get("price_vnd") or 0) > 0:
            orders = [
                {
                    "issued_at": int(item.get("issued_at") or 0),
                    "price_vnd": int(item.get("price_vnd") or 0),
                }
            ]
        cust_cum = sum(max(0, int(o.get("price_vnd") or 0)) for o in orders)
        item["cumulative_revenue_vnd"] = cust_cum
        if is_web_scope:
            web_rev += cust_cum
        else:
            app_rev += cust_cum

        for o in orders:
            p_val = max(0, int(o.get("price_vnd") or 0))
            if p_val <= 0:
                continue
            paid_orders += 1
            total_rev += p_val
            o_ts = int(o.get("issued_at") or 0)
            if o_ts > 0:
                lt = time.localtime(o_ts)
                if time.strftime("%Y-%m", lt) == cur_ym:
                    month_rev += p_val
                    month_orders += 1
                if time.strftime("%Y-%m-%d", lt) == cur_ymd:
                    today_rev += p_val
                    today_orders += 1
        enriched.append(item)

    summary = {
        "total": len(enriched),
        "active": sum(1 for x in enriched if x["status"] in ("active", "lifetime")),
        "expiring_soon": sum(1 for x in enriched if x["status"] == "expiring_soon"),
        "expired": sum(1 for x in enriched if x["status"] == "expired"),
        "total_revenue_vnd": total_rev,
        "month_revenue_vnd": month_rev,
        "today_revenue_vnd": today_rev,
        "paid_orders_count": paid_orders,
        "month_orders_count": month_orders,
        "today_orders_count": today_orders,
        "app_revenue_vnd": app_rev,
        "web_revenue_vnd": web_rev,
        "app_customers_count": app_customers,
        "web_customers_count": web_customers,
        "current_month_label": time.strftime("%m/%Y", time.localtime(now_ts)),
        "current_day_label": time.strftime("%d/%m/%Y", time.localtime(now_ts)),
    }
    return {
        "customers": enriched,
        "summary": summary,
        "pricing_defaults": get_seller_pricing(),
    }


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
        rec_tier = str(rec.get("tier") or "vip")
        rec_feats = rec.get("allowed_features") if rec_tier == "basic" or rec.get("allowed_features") else None
        rec_ve = (
            dict(rec.get("allowed_voice_emotions") or {})
            if rec.get("emotion_granular") or isinstance(rec.get("allowed_voice_emotions"), dict)
            else None
        )
        issued = issue_license_key(
            target_hwid=norm_new,
            customer_name=str(rec.get("customer_name") or "Khách hàng ChaoStudio"),
            plan=str(rec.get("plan") or "lifetime"),
            scope=scope,
            duration_days=int(rec.get("duration_days") or 0) if exp_ts > 0 else None,
            duration_seconds=rem_seconds,
            allowed_voices=list(rec.get("allowed_voices") or []),
            allowed_voice_emotions=rec_ve,
            max_chars_per_job=int(rec.get("max_chars_per_job") or 0),
            max_renders=int(rec.get("max_renders") or 0),
            force_anti_scam=bool(rec.get("force_anti_scam")),
            tier=rec_tier,
            allowed_features=rec_feats,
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
            "Hạng Tính Năng",
            "Giá Đơn Gần Nhất (VNĐ)",
            "Tổng Doanh Thu (VNĐ)",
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
                c.get("tier_label", "Gói VIP (Full tính năng)"),
                int(c.get("price_vnd") or 0),
                int(c.get("cumulative_revenue_vnd") or 0),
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
            "id": "builtin_all_base",
            "name": "Toàn bộ nhân vật (Chỉ gốc)",
            "voices": all_names,
            "include_all_emotions": False,
            "builtin": True,
        },
        {
            "id": "builtin_vip_all",
            "name": "Full Giọng + Cảm xúc",
            "voices": all_names,
            "include_all_emotions": True,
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
        raw_ve = item.get("voice_emotions") if isinstance(item.get("voice_emotions"), dict) else {}
        clean_ve = {
            k: [str(ek).strip().lower() for ek in elist if str(ek).strip()]
            for k, elist in raw_ve.items()
            if k in valid_set and isinstance(elist, list)
        }
        if cid and cname and cvoices:
            custom_combos.append(
                {
                    "id": cid,
                    "name": cname,
                    "voices": cvoices,
                    "voice_emotions": clean_ve,
                    "builtin": False,
                }
            )

    return builtin_combos + custom_combos


def save_custom_voice_combo(
    name: str,
    voices: List[str],
    all_profiles: Dict,
    voice_emotions: Optional[Dict[str, List[str]]] = None,
) -> List[Dict]:
    clean_name = re.sub(r"\s+", " ", (name or "").strip())[:50]
    if not clean_name:
        raise HTTPException(status_code=400, detail="Vui lòng nhập tên Gói Combo Giọng cần lưu.")
    valid_set = set(all_profiles.keys())
    clean_voices = [v for v in (voices or []) if v in valid_set]
    if not clean_voices:
        raise HTTPException(status_code=400, detail="Hãy tích chọn ít nhất 1 giọng trước khi lưu Combo.")

    clean_ve: Dict[str, List[str]] = {}
    if isinstance(voice_emotions, dict):
        for k, elist in voice_emotions.items():
            if k in clean_voices and isinstance(elist, list):
                ek_clean = [str(ek).strip().lower() for ek in elist if str(ek).strip()]
                if ek_clean:
                    clean_ve[k] = ek_clean

    with _CRM_LOCK:
        saved = _load_json_list_unlocked(SELLER_COMBOS_FILE)
        existing_id = next(
            (str(x.get("id")) for x in saved if str(x.get("name", "")).lower() == clean_name.lower()),
            "",
        )
        combo_id = existing_id or f"custom_{uuid.uuid4().hex[:8]}"
        remaining = [x for x in saved if str(x.get("id")) != combo_id]
        remaining.append(
            {
                "id": combo_id,
                "name": clean_name,
                "voices": clean_voices,
                "voice_emotions": clean_ve,
            }
        )
        _save_json_list_unlocked(SELLER_COMBOS_FILE, remaining)

    return get_all_voice_combos(all_profiles)


def delete_custom_voice_combo(combo_id: str, all_profiles: Dict) -> List[Dict]:
    clean_id = (combo_id or "").strip()
    with _CRM_LOCK:
        saved = _load_json_list_unlocked(SELLER_COMBOS_FILE)
        next_list = [x for x in saved if str(x.get("id")) != clean_id]
        _save_json_list_unlocked(SELLER_COMBOS_FILE, next_list)
    return get_all_voice_combos(all_profiles)


def update_customer_profile_info(
    record_id: str,
    customer_name: Optional[str] = None,
    customer_contact: Optional[str] = None,
    customer_note: Optional[str] = None,
) -> Dict:
    """Sửa trực tiếp Tên khách, SĐT/Zalo và Ghi chú trên Sổ Khách Hàng mà không cần cấp lại Key mới."""
    clean_id = (record_id or "").strip()
    with _CRM_LOCK:
        records = _load_json_list_unlocked(SELLER_CUSTOMERS_FILE)
        found = False
        for rec in records:
            if str(rec.get("id")) == clean_id:
                found = True
                if customer_name is not None:
                    nm = re.sub(r"\s+", " ", customer_name.strip())[:80]
                    if nm:
                        rec["customer_name"] = nm
                if customer_contact is not None:
                    rec["customer_contact"] = customer_contact.strip()[:120]
                if customer_note is not None:
                    rec["customer_note"] = customer_note.strip()[:200]
                break
        if not found:
            raise HTTPException(status_code=404, detail="Không tìm thấy hồ sơ khách hàng cần chỉnh sửa.")
        _save_json_list_unlocked(SELLER_CUSTOMERS_FILE, records)
    return list_seller_customers()


def export_seller_master_backup() -> Tuple[bytes, str]:
    """Đóng gói toàn bộ Sổ Khách Hàng, Nhóm Giọng tự lưu, Bảng Giá & Liên hệ Admin ra 1 file JSON dự phòng."""
    from .licensing import get_vendor_contact

    with _CRM_LOCK:
        customers = _load_json_list_unlocked(SELLER_CUSTOMERS_FILE)
        custom_combos = _load_json_list_unlocked(SELLER_COMBOS_FILE)
        pricing = get_seller_pricing()
        contact = get_vendor_contact()

    bundle = {
        "schema": "chaostudio_seller_backup_v1",
        "exported_at": int(time.time()),
        "exported_date_vn": time.strftime("%d/%m/%Y %H:%M:%S"),
        "customers_count": len(customers),
        "customers": customers,
        "custom_combos": custom_combos,
        "pricing_defaults": pricing,
        "vendor_contact": contact,
    }
    raw_bytes = json.dumps(bundle, ensure_ascii=False, indent=2).encode("utf-8")
    fname = f"ChaoStudio_SaoLuuQuanTri_{time.strftime('%Y%m%d_%H%M')}.json"
    return raw_bytes, fname


def restore_seller_master_backup(bundle: Dict, merge: bool = True, all_profiles: Optional[Dict] = None) -> Dict:
    """Khôi phục an toàn Sổ Khách Hàng, Nhóm Giọng, Bảng Giá & Liên hệ Admin từ file JSON dự phòng."""
    from .licensing import get_vendor_contact, save_vendor_contact

    if not isinstance(bundle, dict) or bundle.get("schema") != "chaostudio_seller_backup_v1":
        raise HTTPException(
            status_code=400,
            detail="Tệp sao lưu không đúng định dạng quản trị ChaoStudio (chaostudio_seller_backup_v1).",
        )

    in_customers = [c for c in (bundle.get("customers") or []) if isinstance(c, dict) and c.get("id") and c.get("hwid")]
    in_combos = [cb for cb in (bundle.get("custom_combos") or []) if isinstance(cb, dict) and cb.get("name")]
    in_pricing = bundle.get("pricing_defaults")
    in_contact = bundle.get("vendor_contact")

    with _CRM_LOCK:
        if merge:
            cur_customers = _load_json_list_unlocked(SELLER_CUSTOMERS_FILE)
            by_id = {str(c["id"]): c for c in cur_customers if c.get("id")}
            for inc in in_customers:
                cid = str(inc["id"])
                if cid not in by_id or int(inc.get("issued_at") or 0) >= int(by_id[cid].get("issued_at") or 0):
                    by_id[cid] = inc
            merged_customers = sorted(by_id.values(), key=lambda x: int(x.get("issued_at") or 0), reverse=True)[:500]
            _save_json_list_unlocked(SELLER_CUSTOMERS_FILE, merged_customers)

            cur_combos = _load_json_list_unlocked(SELLER_COMBOS_FILE)
            cb_by_name = {str(x.get("name", "")).lower(): x for x in cur_combos if x.get("name")}
            for inc_cb in in_combos:
                k_low = str(inc_cb.get("name", "")).lower()
                if k_low:
                    cb_by_name[k_low] = {
                        "id": str(inc_cb.get("id") or f"custom_{uuid.uuid4().hex[:8]}"),
                        "name": str(inc_cb["name"])[:50],
                        "voices": list(inc_cb.get("voices") or []),
                    }
            _save_json_list_unlocked(SELLER_COMBOS_FILE, list(cb_by_name.values()))
        else:
            _save_json_list_unlocked(SELLER_CUSTOMERS_FILE, in_customers[:500])
            _save_json_list_unlocked(SELLER_COMBOS_FILE, in_combos[:100])

    if isinstance(in_pricing, dict):
        save_seller_pricing(in_pricing)

    if isinstance(in_contact, dict) and (in_contact.get("admin_name") or in_contact.get("phone_zalo")):
        save_vendor_contact(
            admin_name=str(in_contact.get("admin_name") or "Admin ChaoStudio"),
            phone_zalo=str(in_contact.get("phone_zalo") or ""),
            contact_link=str(in_contact.get("contact_link") or ""),
            support_note=str(in_contact.get("support_note") or ""),
        )

    profs = all_profiles if isinstance(all_profiles, dict) else {}
    return {
        "customers_data": list_seller_customers(),
        "pricing_defaults": get_seller_pricing(),
        "vendor_contact": get_vendor_contact(),
        "voice_combos": get_all_voice_combos(profs) if profs else [],
        "restored_customers_count": len(in_customers),
    }

