"""
================================================================================
MODULE: content_filter.py (Bộ Lọc Từ Nhạy Cảm Nền Tảng & Chế Độ Chống Lừa Đảo)
ĐÂY LÀ MODULE GÌ:
    1. Chế độ Lọc Lừa Đảo / Giả Mạo (`anti_scam_enabled` — Mặc định BẬT):
       - Ngăn chặn việc lợi dụng giọng AI để tạo kịch bản giả danh Công an, Viện kiểm sát,
         Tòa án, Thuế, Ngân hàng, yêu cầu đọc mã OTP, chuyển tiền phục vụ điều tra...
       - Cho phép người dùng Bật/Tắt trong Cài đặt (khi lồng tiếng phim hình sự hợp pháp),
         TRỪ KHI License Key do Admin cấp đã tích khóa cứng `force_anti_scam = True`.
    2. Bộ lọc Từ Nhạy Cảm Nền Tảng (TikTok / YouTube / Facebook, Bạo lực, Cờ bạc & Từ riêng):
       - Người dùng toàn quyền Bật/Tắt từng nhóm lọc, tự thêm/sửa/xóa từ cấm & từ nói giảm,
         và chọn chế độ:
         + `'warn_suggest'` : Quét cảnh báo & gợi ý sửa 1 chạm ngay trên khung kịch bản.
         + `'auto_replace'` : Tự động đổi sang từ nói giảm an toàn ngay khi bấm Tạo Giọng.
================================================================================
"""

import json
import os
import re
import threading
import unicodedata
from typing import Dict, List, Optional

from fastapi import HTTPException

from .config import CONTENT_FILTERS_FILE

_FILTER_LOCK = threading.RLock()

FILTER_GROUP_META: Dict[str, str] = {
    "tiktok_youtube": "TikTok / YouTube / FB (Tránh bóp tương tác)",
    "violence_blood": "Bạo lực • Máu me • Vũ khí",
    "gambling_finance": "Cờ bạc • Cá độ • Tín dụng nóng",
    "custom": "Từ nhạy cảm riêng tự thêm",
    "anti_scam": "Cụm từ Lừa đảo / Giả mạo chặn cứng",
}

DEFAULT_SAFE_WORD_RULES: List[Dict] = [
    # Nhóm TikTok / YouTube / Facebook
    {"term": "tự tử", "replacement": "quyên sinh", "group": "tiktok_youtube", "enabled": True},
    {"term": "tự sát", "replacement": "tự vẫn", "group": "tiktok_youtube", "enabled": True},
    {"term": "giết người", "replacement": "đoạt mạng", "group": "tiktok_youtube", "enabled": True},
    {"term": "chết chóc", "replacement": "thương vong", "group": "tiktok_youtube", "enabled": True},
    {"term": "hiếp dâm", "replacement": "xâm hại", "group": "tiktok_youtube", "enabled": True},
    {"term": "ma túy", "replacement": "chất cấm", "group": "tiktok_youtube", "enabled": True},
    {"term": "khủng bố", "replacement": "cực đoan", "group": "tiktok_youtube", "enabled": True},
    # Nhóm Bạo lực & Máu me
    {"term": "đâm chém", "replacement": "xung đột", "group": "violence_blood", "enabled": True},
    {"term": "máu me", "replacement": "thương tích", "group": "violence_blood", "enabled": True},
    {"term": "chặt xác", "replacement": "phi tang", "group": "violence_blood", "enabled": True},
    {"term": "bắn chết", "replacement": "hạ gục", "group": "violence_blood", "enabled": True},
    {"term": "súng đạn", "replacement": "vũ khí", "group": "violence_blood", "enabled": True},
    {"term": "tra tấn", "replacement": "hành hạ", "group": "violence_blood", "enabled": True},
    # Nhóm Cờ bạc & Tín dụng đen
    {"term": "cờ bạc", "replacement": "đỏ đen", "group": "gambling_finance", "enabled": True},
    {"term": "tài xỉu", "replacement": "trò may rủi", "group": "gambling_finance", "enabled": True},
    {"term": "cá độ", "replacement": "đặt cược", "group": "gambling_finance", "enabled": True},
    {"term": "nhà cái", "replacement": "sàn cược", "group": "gambling_finance", "enabled": True},
    {"term": "nổ hũ", "replacement": "quay thưởng", "group": "gambling_finance", "enabled": True},
    {"term": "vay nặng lãi", "replacement": "tín dụng nóng", "group": "gambling_finance", "enabled": True},
    # Nhóm Lừa đảo trực tiếp (khi bật Lọc Lừa Đảo sẽ chặn tạo giọng)
    {"term": "cung cấp mã otp", "replacement": "", "group": "anti_scam", "enabled": True},
    {"term": "đọc mã otp", "replacement": "", "group": "anti_scam", "enabled": True},
    {"term": "gửi mã otp", "replacement": "", "group": "anti_scam", "enabled": True},
    {"term": "mã xác thực 6 số", "replacement": "", "group": "anti_scam", "enabled": True},
    {"term": "chuyển tiền để xác minh", "replacement": "", "group": "anti_scam", "enabled": True},
    {"term": "chuyển khoản phục vụ điều tra", "replacement": "", "group": "anti_scam", "enabled": True},
    {"term": "nạp tiền mở khóa tài khoản", "replacement": "", "group": "anti_scam", "enabled": True},
    {"term": "nạp tiền hoàn đơn", "replacement": "", "group": "anti_scam", "enabled": True},
    {"term": "tài khoản liên quan rửa tiền", "replacement": "", "group": "anti_scam", "enabled": True},
]

_IMPERSONATION_AUTHORITY_PATTERNS = (
    "cơ quan công an",
    "công an điều tra",
    "cảnh sát hình sự",
    "cơ quan cảnh sát",
    "viện kiểm sát",
    "tòa án nhân dân",
    "cục an ninh mạng",
    "tổng đài ngân hàng",
    "an ninh ngân hàng",
    "cục thuế",
    "bộ công an",
)

_SCAM_COERCION_PATTERNS = (
    "chuyển tiền",
    "chuyển khoản",
    "mã otp",
    "mã xác nhận",
    "phong tỏa tài khoản",
    "đóng băng tài khoản",
    "khóa tài khoản ngân hàng",
    "lệnh bắt tạm giam",
    "tài khoản tạm giữ",
    "kê khai tài sản",
    "nộp tiền bảo lãnh",
)


def _norm_nfc(text: str) -> str:
    return unicodedata.normalize("NFC", str(text or ""))


def _build_default_config() -> Dict:
    return {
        "anti_scam_enabled": True,
        "safe_word_mode": "warn_suggest",  # 'warn_suggest' | 'auto_replace'
        "groups": {
            "tiktok_youtube": True,
            "violence_blood": True,
            "gambling_finance": True,
            "custom": True,
        },
        "rules": [dict(r) for r in DEFAULT_SAFE_WORD_RULES],
    }


def _sanitize_rules(raw_rules: List) -> List[Dict]:
    cleaned: List[Dict] = []
    seen = set()
    for item in raw_rules or []:
        if not isinstance(item, dict):
            continue
        term = re.sub(r"\s+", " ", _norm_nfc(item.get("term") or "").strip())[:90]
        if not term:
            continue
        grp = str(item.get("group") or "custom").strip().lower()
        if grp not in FILTER_GROUP_META:
            grp = "custom"
        rep = re.sub(r"\s+", " ", _norm_nfc(item.get("replacement") or "").strip())[:90]
        if grp != "anti_scam" and not rep:
            rep = "***"
        dedup_key = (grp, term.lower())
        if dedup_key in seen:
            continue
        seen.add(dedup_key)
        cleaned.append(
            {
                "term": term,
                "replacement": rep,
                "group": grp,
                "enabled": bool(item.get("enabled", True)),
            }
        )
    return cleaned


def _load_raw_config_unlocked() -> Dict:
    default_cfg = _build_default_config()
    if not os.path.isfile(CONTENT_FILTERS_FILE):
        return default_cfg
    try:
        with open(CONTENT_FILTERS_FILE, "r", encoding="utf-8") as f:
            saved = json.load(f)
        if not isinstance(saved, dict):
            return default_cfg

        mode = str(saved.get("safe_word_mode") or "warn_suggest").strip().lower()
        if mode not in ("warn_suggest", "auto_replace"):
            mode = "warn_suggest"

        raw_groups = saved.get("groups") if isinstance(saved.get("groups"), dict) else {}
        groups = {
            "tiktok_youtube": bool(raw_groups.get("tiktok_youtube", True)),
            "violence_blood": bool(raw_groups.get("violence_blood", True)),
            "gambling_finance": bool(raw_groups.get("gambling_finance", True)),
            "custom": bool(raw_groups.get("custom", True)),
        }
        rules = (
            _sanitize_rules(saved["rules"])
            if isinstance(saved.get("rules"), list)
            else default_cfg["rules"]
        )
        return {
            "anti_scam_enabled": bool(saved.get("anti_scam_enabled", True)),
            "safe_word_mode": mode,
            "groups": groups,
            "rules": rules,
        }
    except Exception:
        return default_cfg


def _save_raw_config_unlocked(cfg: Dict) -> None:
    os.makedirs(os.path.dirname(CONTENT_FILTERS_FILE), exist_ok=True)
    tmp = f"{CONTENT_FILTERS_FILE}.tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(cfg, f, ensure_ascii=False, indent=2)
    os.replace(tmp, CONTENT_FILTERS_FILE)


def load_content_filter_settings(lic_status: Optional[Dict] = None) -> Dict:
    with _FILTER_LOCK:
        cfg = _load_raw_config_unlocked()

    locked_by_key = bool(lic_status and lic_status.get("force_anti_scam"))
    effective_anti_scam = True if locked_by_key else bool(cfg.get("anti_scam_enabled", True))
    return {
        **cfg,
        "anti_scam_enabled": effective_anti_scam,
        "anti_scam_locked_by_key": locked_by_key,
        "group_labels": dict(FILTER_GROUP_META),
    }


def save_content_filter_settings(payload: Dict, lic_status: Optional[Dict] = None) -> Dict:
    locked_by_key = bool(lic_status and lic_status.get("force_anti_scam"))
    with _FILTER_LOCK:
        current = _load_raw_config_unlocked()
        if "anti_scam_enabled" in payload and not locked_by_key:
            current["anti_scam_enabled"] = bool(payload["anti_scam_enabled"])
        elif locked_by_key:
            current["anti_scam_enabled"] = True

        if "safe_word_mode" in payload:
            m = str(payload["safe_word_mode"] or "warn_suggest").strip().lower()
            if m in ("warn_suggest", "auto_replace"):
                current["safe_word_mode"] = m

        if isinstance(payload.get("groups"), dict):
            for gk in ("tiktok_youtube", "violence_blood", "gambling_finance", "custom"):
                if gk in payload["groups"]:
                    current["groups"][gk] = bool(payload["groups"][gk])

        if isinstance(payload.get("rules"), list):
            current["rules"] = _sanitize_rules(payload["rules"])

        _save_raw_config_unlocked(current)
    return load_content_filter_settings(lic_status=lic_status)


def reset_content_filter_settings(lic_status: Optional[Dict] = None) -> Dict:
    with _FILTER_LOCK:
        fresh = _build_default_config()
        _save_raw_config_unlocked(fresh)
    return load_content_filter_settings(lic_status=lic_status)


def _build_vn_word_regex(term: str) -> re.Pattern:
    escaped = re.escape(_norm_nfc(term))
    return re.compile(rf"(?<![0-9A-Za-zÀ-ỹ]){escaped}(?![0-9A-Za-zÀ-ỹ])", flags=re.IGNORECASE)


def _match_case_replacement(matched_str: str, replacement: str) -> str:
    if not replacement:
        return matched_str
    if matched_str.isupper() and len(matched_str) > 1:
        return replacement.upper()
    if matched_str[0].isupper():
        return replacement[0].upper() + replacement[1:]
    return replacement


def _replace_preserving_dialogue_tags(raw_text: str, active_safe_rules: List[Dict]) -> str:
    """Thay thế từ nhạy cảm trong phần lời thoại nhưng giữ nguyên 100% tên nhân vật `[Vai | cảm xúc]:`."""
    if not raw_text or not active_safe_rules:
        return raw_text

    compiled = [(_build_vn_word_regex(r["term"]), r["replacement"]) for r in active_safe_rules if r.get("replacement")]
    if not compiled:
        return raw_text

    tag_prefix_re = re.compile(r"^(\s*\[[^\[\]\n]{1,70}\]\s*[:：]\s*)(.*)$")
    out_lines: List[str] = []
    for line in _norm_nfc(raw_text).splitlines():
        m = tag_prefix_re.match(line)
        if m:
            prefix, body = m.group(1), m.group(2)
        else:
            prefix, body = "", line

        for pat, rep in compiled:
            body = pat.sub(lambda mo, r_str=rep: _match_case_replacement(mo.group(0), r_str), body)
        out_lines.append(prefix + body)

    return "\n".join(out_lines)


def _detect_anti_scam_violations(norm_text: str, scam_rules: List[Dict]) -> List[str]:
    low = norm_text.lower()
    found: List[str] = []

    # 1. Các cụm từ lừa đảo trực tiếp trong danh sách (mặc định + người dùng thêm)
    for r in scam_rules:
        if not r.get("enabled", True):
            continue
        t = r["term"]
        if _build_vn_word_regex(t).search(norm_text):
            found.append(t)

    # 2. Tổ hợp Giả danh cơ quan chức năng / Ngân hàng + Ép chuyển tiền / đọc OTP trong phạm vi gần (<= 260 ký tự)
    for auth_kw in _IMPERSONATION_AUTHORITY_PATTERNS:
        pos_auth = low.find(auth_kw)
        if pos_auth < 0:
            continue
        window = low[max(0, pos_auth - 220) : min(len(low), pos_auth + 260)]
        for coerce_kw in _SCAM_COERCION_PATTERNS:
            if coerce_kw in window:
                combo_desc = f"{auth_kw} + {coerce_kw}"
                if combo_desc not in found:
                    found.append(combo_desc)
                break

    return found


def scan_script_content(raw_text: str, lic_status: Optional[Dict] = None) -> Dict:
    """
    Quét toàn diện văn bản kịch bản theo cấu hình Bộ lọc hiện tại:
    - Trả về danh sách cảnh báo Lừa đảo (nếu bật) + danh sách Từ nhạy cảm nền tảng kèm bản văn bản đã gợi ý sửa.
    """
    cfg = load_content_filter_settings(lic_status=lic_status)
    norm_txt = _norm_nfc(raw_text or "")
    if not norm_txt.strip():
        return {
            "anti_scam_enabled": cfg["anti_scam_enabled"],
            "anti_scam_locked_by_key": cfg["anti_scam_locked_by_key"],
            "anti_scam_blocked": False,
            "scam_matches": [],
            "safe_word_mode": cfg["safe_word_mode"],
            "safe_word_matches": [],
            "total_safe_word_hits": 0,
            "suggested_clean_text": raw_text or "",
        }

    scam_rules = [r for r in cfg["rules"] if r.get("group") == "anti_scam"]
    scam_matches = (
        _detect_anti_scam_violations(norm_txt, scam_rules) if cfg["anti_scam_enabled"] else []
    )

    enabled_groups = cfg.get("groups") or {}
    active_safe_rules = [
        r
        for r in cfg["rules"]
        if r.get("group") != "anti_scam"
        and r.get("enabled", True)
        and bool(enabled_groups.get(r.get("group"), True))
    ]
    # Ưu tiên cụm từ dài trước để tránh thay thế cắt ngang cụm từ
    active_safe_rules.sort(key=lambda x: len(x["term"]), reverse=True)

    safe_matches: List[Dict] = []
    total_hits = 0
    for r in active_safe_rules:
        pat = _build_vn_word_regex(r["term"])
        hits = pat.findall(norm_txt)
        if hits:
            cnt = len(hits)
            total_hits += cnt
            grp_key = r.get("group", "custom")
            safe_matches.append(
                {
                    "term": r["term"],
                    "replacement": r["replacement"],
                    "group": grp_key,
                    "group_label": FILTER_GROUP_META.get(grp_key, "Tùy chỉnh"),
                    "count": cnt,
                }
            )

    suggested_text = _replace_preserving_dialogue_tags(norm_txt, active_safe_rules)
    return {
        "anti_scam_enabled": cfg["anti_scam_enabled"],
        "anti_scam_locked_by_key": cfg["anti_scam_locked_by_key"],
        "anti_scam_blocked": len(scam_matches) > 0,
        "scam_matches": scam_matches,
        "safe_word_mode": cfg["safe_word_mode"],
        "safe_word_matches": safe_matches,
        "total_safe_word_hits": total_hits,
        "suggested_clean_text": suggested_text,
    }


def enforce_and_filter_script_before_synthesis(
    raw_text: str,
    lic_status: Optional[Dict] = None,
) -> str:
    """
    Thực thi chốt chặn trước mọi lệnh tổng hợp giọng (`/api/jobs`, `/api/clone`, `/api/voice-convert`, `/retry`):
    1. Nếu `anti_scam_enabled` đang BẬT và phát hiện dấu hiệu giả danh lừa đảo -> Chặn cứng HTTP 400!
    2. Nếu `safe_word_mode == 'auto_replace'` -> Tự động thay các từ nhạy cảm bằng từ nói giảm an toàn.
    """
    report = scan_script_content(raw_text, lic_status=lic_status)
    if report["anti_scam_blocked"]:
        flagged = ", ".join(f'"{m}"' for m in report["scam_matches"][:3])
        lock_hint = (
            " (Chế độ Chống Lừa Đảo đang được khóa bảo vệ bắt buộc theo License Key)."
            if report["anti_scam_locked_by_key"]
            else " (Nếu đây là thoại phim hình sự/diễn xuất hợp pháp, bạn có thể tạm tắt 'Chế độ Lọc Lừa Đảo' trong mục Cài đặt hệ thống)."
        )
        raise HTTPException(
            status_code=400,
            detail=(
                f"Đã chặn tạo giọng do Chế độ Chống Lừa Đảo phát hiện nội dung nghi vấn giả mạo / yêu cầu tài chính ({flagged})."
                f"{lock_hint}"
            ),
        )

    if report["safe_word_mode"] == "auto_replace" and report["total_safe_word_hits"] > 0:
        return report["suggested_clean_text"]
    return raw_text

