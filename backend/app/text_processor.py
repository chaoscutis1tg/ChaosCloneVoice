"""
================================================================================
MODULE: text_processor.py (Chuẩn hóa Ngôn ngữ, Đọc Số & Nhịp Thở Tiếng Việt)
ĐÂY LÀ MODULE GÌ:
    Làm sạch và chuyển đổi văn bản đầu vào sang dạng ngữ âm Tiếng Việt tự nhiên nhất
    để ngăn chặn hiện tượng AI đọc vấp, đánh vần sai hoặc đọc đều đều như Robot:
    - Chuyển đổi số nguyên, số thập phân, phần trăm (%), tiền tệ (đ, k, triệu, tỷ),
      ngày tháng (dd/mm/yyyy) và giờ giấc (14h30) sang chữ Tiếng Việt chuẩn.
    - Mở rộng các từ viết tắt phổ biến (TP.HCM, UBND, ĐH, ko, đc...).
    - Hạ chữ IN HOA cả cụm Tiếng Việt ('ĐỖ VĂN KHOA' -> 'Đỗ Văn Khoa') giữ nguyên từ viết tắt.
    - Tự chèn nhịp nghỉ hơi nhẹ tại liên từ cho các câu quá dài (> 28 từ không dấu phẩy).

HƯỚNG PHÁT TRIỂN TIẾP:
    - Cho phép người dùng thêm từ điển phát âm riêng (Custom Dictionary JSON) cho tên
      nhân vật nước ngoài hoặc thuật ngữ chuyên ngành.
================================================================================
"""

import json
import os
import re
import threading
import unicodedata
from typing import Dict, List, Optional

from .config import (
    EMOTION_PROFILES,
    PRONUNCIATION_DICT_FILE,
    VALID_NONVERBAL_TAGS,
    VIETNAMESE_NONVERBAL_ALIASES,
    WHISPER_HALLUCINATION_PATTERNS,
)

_DICT_LOCK = threading.RLock()
_DICT_CACHE_MTIME: int = -1
_DICT_CACHE_ENTRIES: List[Dict] = []

DEFAULT_PRONUNCIATION_ENTRIES: List[Dict] = [
    {"term": "NPC", "pronunciation": "en pi xi", "enabled": True, "note": "Nhân vật phụ trong game"},
    {"term": "VIP", "pronunciation": "víp", "enabled": True, "note": "Khách hàng / cấp độ ưu tiên"},
    {"term": "AI", "pronunciation": "ây ai", "enabled": False, "note": "Bật nếu muốn đọc AI theo âm tiếng Anh"},
    {"term": "PK", "pronunciation": "pê ca", "enabled": False, "note": "Thuật ngữ giao đấu game"},
]

_DIALOGUE_EMOTION_ALIASES: Dict[str, str] = {
    "normal": "normal",
    "bình thường": "normal",
    "binh thuong": "normal",
    "chuẩn": "normal",
    "mặc định": "normal",
    "gentle": "gentle",
    "nhẹ nhàng": "gentle",
    "nhe nhang": "gentle",
    "êm dịu": "gentle",
    "em diu": "gentle",
    "dịu dàng": "gentle",
    "ấm áp": "gentle",
    "tâm tình": "gentle",
    "emotional": "emotional",
    "xúc động": "emotional",
    "xuc dong": "emotional",
    "cảm động": "emotional",
    "cam dong": "emotional",
    "tâm sự": "emotional",
    "lắng đọng": "emotional",
    "happy": "happy",
    "vui": "happy",
    "vui vẻ": "happy",
    "vui ve": "happy",
    "tươi vui": "happy",
    "excited": "excited",
    "hào hứng": "excited",
    "hao hung": "excited",
    "phấn khích": "excited",
    "phan khich": "excited",
    "sôi nổi": "excited",
    "soi noi": "excited",
    "nhiệt huyết": "excited",
    "angry": "angry",
    "giận": "angry",
    "tức giận": "angry",
    "tuc gian": "angry",
    "phẫn nộ": "angry",
    "quát": "angry",
    "sad": "sad",
    "buồn": "sad",
    "buồn trầm": "sad",
    "buon": "sad",
    "buon tram": "sad",
    "trầm": "sad",
    "crying": "crying",
    "khóc": "crying",
    "khóc sụt sịt": "crying",
    "khoc": "crying",
    "nghẹn ngào": "crying",
    "sụt sịt": "crying",
    "surprised": "surprised",
    "ngạc nhiên": "surprised",
    "ngac nhien": "surprised",
    "bất ngờ": "surprised",
    "whisper": "whisper",
    "thì thầm": "whisper",
    "thi tham": "whisper",
    "nói nhỏ": "whisper",
}


def _strip_vn_accents_lower(txt: str) -> str:
    if not txt:
        return ""
    norm = unicodedata.normalize("NFD", str(txt).replace("đ", "d").replace("Đ", "D"))
    ascii_only = "".join(ch for ch in norm if unicodedata.category(ch) != "Mn")
    return re.sub(r"[\s_]+", " ", ascii_only).strip().lower()


def slugify_emotion_tag_key(raw_label: str, base_emotion: str = "gentle") -> str:
    """Chuyển tên Tag cảm xúc Tiếng Việt (VD: 'Nhẹ nhàng 2', 'Kể chuyện đêm') sang mã khóa file an toàn."""
    clean_raw = re.sub(r"\s+", " ", unicodedata.normalize("NFC", str(raw_label or "")).strip())
    low_raw = clean_raw.lower()
    if low_raw in _DIALOGUE_EMOTION_ALIASES:
        return _DIALOGUE_EMOTION_ALIASES[low_raw]

    # Hỗ trợ dạng '<Tên cảm xúc chuẩn> <Số>' -> '<base_key>_<Số>' (VD: 'Nhẹ nhàng 2' -> 'gentle_2', 'Nhẹ nhàng 1' -> 'gentle_1')
    m_num = re.fullmatch(r"(.+?)\s*#?(\d{1,2})", low_raw)
    if m_num:
        prefix_part = m_num.group(1).strip(" -_.")
        idx_num = int(m_num.group(2))
        if prefix_part in _DIALOGUE_EMOTION_ALIASES:
            mapped_base = _DIALOGUE_EMOTION_ALIASES[prefix_part]
            return mapped_base if idx_num <= 0 else f"{mapped_base}_{idx_num}"
        plain_pref = _strip_vn_accents_lower(prefix_part)
        if plain_pref in _DIALOGUE_EMOTION_ALIASES:
            mapped_base = _DIALOGUE_EMOTION_ALIASES[plain_pref]
            return mapped_base if idx_num <= 0 else f"{mapped_base}_{idx_num}"

    plain = _strip_vn_accents_lower(clean_raw)
    if plain in _DIALOGUE_EMOTION_ALIASES:
        return _DIALOGUE_EMOTION_ALIASES[plain]

    slug = re.sub(r"[^a-z0-9]+", "_", plain).strip("_")[:40]
    if slug:
        return slug
    fallback_base = (base_emotion or "gentle").strip().lower()
    return fallback_base if fallback_base in EMOTION_PROFILES else "gentle"


def resolve_base_emotion_key(emo_key: Optional[str], profile_entry: Optional[Dict] = None) -> str:
    """Truy xuất sắc thái gốc chuẩn trong `EMOTION_PROFILES` cho cả Tag mở rộng / đa biến thể (VD: `gentle_2` -> `gentle`)."""
    clean = (emo_key or "normal").strip().lower()
    if clean in EMOTION_PROFILES:
        return clean
    if isinstance(profile_entry, dict):
        meta = (profile_entry.get("emotion_labels") or {}).get(clean)
        if isinstance(meta, dict):
            b_emo = str(meta.get("base_emotion") or "").strip().lower()
            if b_emo in EMOTION_PROFILES:
                return b_emo
    for known_k in EMOTION_PROFILES.keys():
        if clean.startswith(f"{known_k}_"):
            return known_k
    if clean in _DIALOGUE_EMOTION_ALIASES:
        return _DIALOGUE_EMOTION_ALIASES[clean]
    return "normal"


def resolve_profile_emotion_key(
    requested_emo: Optional[str],
    profile_entry: Optional[Dict] = None,
    default_emotion: str = "normal",
) -> str:
    """
    Đối chiếu tên hoặc mã cảm xúc người dùng nhập (trong ô chọn, Đa Vai `[Vai | Nhẹ nhàng 2]` hoặc Bot API)
    với đúng slot cảm xúc đã lưu của nhân vật (hỗ trợ cả có dấu, không dấu và đánh số).
    """
    if not requested_emo or not str(requested_emo).strip():
        return (default_emotion or "normal").strip().lower()

    raw_clean = re.sub(r"\s+", " ", unicodedata.normalize("NFC", str(requested_emo)).strip())
    low = raw_clean.lower()
    plain = _strip_vn_accents_lower(raw_clean)

    emotions_map = (profile_entry.get("emotions") or {}) if isinstance(profile_entry, dict) else {}
    labels_map = (profile_entry.get("emotion_labels") or {}) if isinstance(profile_entry, dict) else {}

    # 1. Khớp trực tiếp khóa slot trong nhân vật
    if low in emotions_map:
        return low
    for ek in emotions_map.keys():
        if str(ek).lower() == low:
            return str(ek)

    # 2. Khớp theo tên hiển thị Tag riêng đã gắn trên nhân vật (VD: 'Nhẹ nhàng 2', 'Kể chuyện đêm')
    if isinstance(labels_map, dict):
        for ek, meta in labels_map.items():
            if ek not in emotions_map:
                continue
            lbl = meta.get("label") if isinstance(meta, dict) else str(meta or "")
            if not lbl:
                continue
            if re.sub(r"\s+", " ", unicodedata.normalize("NFC", str(lbl)).strip()).lower() == low:
                return str(ek)
            if _strip_vn_accents_lower(str(lbl)) == plain and plain:
                return str(ek)

    # 3. Khớp dạng đánh số '<Cảm xúc> <N>' (VD: 'nhẹ nhàng 2' -> 'gentle_2', 'nhẹ nhàng 1' -> 'gentle_1' hoặc 'gentle')
    cand_slug = slugify_emotion_tag_key(raw_clean)
    if cand_slug in emotions_map:
        return cand_slug
    if cand_slug.endswith("_1") and cand_slug[:-2] in emotions_map:
        return cand_slug[:-2]

    # 4. Khớp từ điển bí danh cảm xúc chuẩn
    if low in _DIALOGUE_EMOTION_ALIASES:
        return _DIALOGUE_EMOTION_ALIASES[low]
    if plain in _DIALOGUE_EMOTION_ALIASES:
        return _DIALOGUE_EMOTION_ALIASES[plain]
    if cand_slug in EMOTION_PROFILES:
        return cand_slug

    return (default_emotion or "normal").strip().lower()


def load_pronunciation_dict() -> List[Dict]:
    """Đọc Từ điển Phát âm riêng dùng chung toàn mạng LAN (có bộ đệm mtime chống đọc đĩa thừa)."""
    global _DICT_CACHE_MTIME, _DICT_CACHE_ENTRIES
    with _DICT_LOCK:
        if not os.path.exists(PRONUNCIATION_DICT_FILE):
            save_pronunciation_dict(DEFAULT_PRONUNCIATION_ENTRIES)
            return list(_DICT_CACHE_ENTRIES)

        try:
            st_mtime = os.stat(PRONUNCIATION_DICT_FILE).st_mtime_ns
            if st_mtime == _DICT_CACHE_MTIME and _DICT_CACHE_ENTRIES:
                return list(_DICT_CACHE_ENTRIES)

            with open(PRONUNCIATION_DICT_FILE, "r", encoding="utf-8") as f:
                raw = json.load(f)
            entries_in = raw.get("entries", raw) if isinstance(raw, dict) else raw
            cleaned: List[Dict] = []
            if isinstance(entries_in, list):
                for item in entries_in:
                    if not isinstance(item, dict):
                        continue
                    term = str(item.get("term", "")).strip()
                    pron = str(item.get("pronunciation", "")).strip()
                    if not term or not pron or term.lower().startswith("@@omnitag"):
                        continue
                    cleaned.append(
                        {
                            "term": term,
                            "pronunciation": pron,
                            "enabled": bool(item.get("enabled", True)),
                            "note": str(item.get("note", "")).strip(),
                        }
                    )
            _DICT_CACHE_ENTRIES = cleaned
            _DICT_CACHE_MTIME = st_mtime
            return list(cleaned)
        except Exception as exc:
            print(f"[TextProcessor] Canh bao doc pronunciation_dict.json: {exc}")
            return list(_DICT_CACHE_ENTRIES)


def save_pronunciation_dict(entries: List[Dict]) -> List[Dict]:
    """Lưu an toàn Từ điển Phát âm riêng xuống đĩa để mọi máy trạm trong mạng LAN dùng chung ngay."""
    global _DICT_CACHE_MTIME, _DICT_CACHE_ENTRIES
    with _DICT_LOCK:
        dedup_map: Dict[str, Dict] = {}
        for item in entries or []:
            if not isinstance(item, dict):
                continue
            term = str(item.get("term", "")).strip()
            pron = str(item.get("pronunciation", "")).strip()
            if not term or not pron or term.lower().startswith("@@omnitag"):
                continue
            dedup_map[term.lower()] = {
                "term": term,
                "pronunciation": pron,
                "enabled": bool(item.get("enabled", True)),
                "note": str(item.get("note", "")).strip(),
            }

        cleaned_list = list(dedup_map.values())
        tmp_path = f"{PRONUNCIATION_DICT_FILE}.tmp"
        with open(tmp_path, "w", encoding="utf-8") as f:
            json.dump({"entries": cleaned_list}, f, ensure_ascii=False, indent=2)
        os.replace(tmp_path, PRONUNCIATION_DICT_FILE)

        _DICT_CACHE_ENTRIES = cleaned_list
        _DICT_CACHE_MTIME = os.stat(PRONUNCIATION_DICT_FILE).st_mtime_ns
        return list(cleaned_list)


def apply_custom_pronunciation_dict(text: str) -> str:
    """
    Áp dụng Từ điển Phát âm riêng một lượt duy nhất (Single-Pass Longest-First Alternation)
    tránh hiện tượng thay thế chồng chéo nhiều vòng và tôn trọng ranh giới từ Unicode.
    """
    if not text:
        return text
    entries = [e for e in load_pronunciation_dict() if e.get("enabled") and e.get("term") and e.get("pronunciation")]
    if not entries:
        return text

    # Sắp xếp cụm từ dài trước để khớp 'Lạc Long Quân' trước 'Long'
    entries.sort(key=lambda x: len(x["term"]), reverse=True)
    lookup = {e["term"].lower(): e["pronunciation"] for e in entries}
    escaped_terms = [re.escape(e["term"]) for e in entries]
    pattern = re.compile(r"(?<!\w)(?:" + "|".join(escaped_terms) + r")(?!\w)", flags=re.IGNORECASE | re.UNICODE)
    return pattern.sub(lambda m: lookup.get(m.group(0).lower(), m.group(0)), text)

_COMMON_ACRONYMS = {
    "AI", "IT", "MC", "DJ", "OK", "TV", "PC", "PR", "HR", "CEO",
    "VIP", "NPC", "GPU", "CPU", "RAM", "LAN", "USB", "PDF", "API",
}

_VIET_DIACRITIC_UPPER_RE = re.compile(
    r"[ÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬĐÈÉẺẼẸÊỀẾỂỄỆÌÍỈĨỊÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢÙÚỦŨỤƯỪỨỬỮỰỲÝỶỸỴ]"
)

# Từ điển mở rộng từ viết tắt Tiếng Việt thông dụng
_ABBREVIATION_MAP = [
    (re.compile(r"\bTP\s*\.\s*HCM\b", re.IGNORECASE), "Thành phố Hồ Chí Minh"),
    (re.compile(r"\bTPHCM\b", re.IGNORECASE), "Thành phố Hồ Chí Minh"),
    (re.compile(r"\bPGS\s*\.\s*TS\b", re.IGNORECASE), "Phó giáo sư Tiến sĩ"),
    (re.compile(r"\bGS\s*\.\s*TS\b", re.IGNORECASE), "Giáo sư Tiến sĩ"),
    (re.compile(r"\bThS\.", re.UNICODE), "Thạc sĩ "),
    (re.compile(r"\bTS\.", re.UNICODE), "Tiến sĩ "),
    (re.compile(r"\bBS\.", re.UNICODE), "Bác sĩ "),
    (re.compile(r"\bGS\.", re.UNICODE), "Giáo sư "),
    (re.compile(r"\bQ\s*\.\s*(\d{1,2})\b"), r"Quận \1"),
    (re.compile(r"\bP\s*\.\s*(\d{1,2})\b"), r"Phường \1"),
    (re.compile(r"\bTP\s*\.\s*(?=[A-ZÀ-Ỹ])"), "Thành phố "),
    (re.compile(r"\bTT\s*\.\s*(?=[A-ZÀ-Ỹ])"), "Thị trấn "),
    (re.compile(r"\bUBND\b"), "Ủy ban nhân dân"),
    (re.compile(r"\bHĐND\b"), "Hội đồng nhân dân"),
    (re.compile(r"\bBHYT\b"), "Bảo hiểm y tế"),
    (re.compile(r"\bBHXH\b"), "Bảo hiểm xã hội"),
    (re.compile(r"\bTHPT\b"), "Trung học phổ thông"),
    (re.compile(r"\bTHCS\b"), "Trung học cơ sở"),
    (re.compile(r"\bBĐS\b"), "Bất động sản"),
    (re.compile(r"\bMXH\b"), "Mạng xã hội"),
    (re.compile(r"\bNXB\b"), "Nhà xuất bản"),
    (re.compile(r"\bTW\b"), "Trung ương"),
    (re.compile(r"\bv\.v\.{0,3}", re.IGNORECASE), "vân vân"),
    (re.compile(r"\bVNĐ\b", re.IGNORECASE), "đồng"),
    (re.compile(r"\bVND\b"), "đồng"),
    (re.compile(r"\bUSD\b"), "đô la"),
    (re.compile(r"\bko\b", re.IGNORECASE), "không"),
    (re.compile(r"\bk0\b", re.IGNORECASE), "không"),
    (re.compile(r"\bđc\b", re.IGNORECASE), "được"),
]

_ROMAN_VALUES = {"I": 1, "V": 5, "X": 10, "L": 50}
_ROMAN_CONTEXT_RE = re.compile(
    r"\b(chương|phần|tập|mục|điều|khoản|thế\s+kỷ|quý|cấp|loại|hạng|lần\s+thứ|thứ|vành\s+đai)\s+"
    r"(XXXIX|XXXVIII|XXXVII|XXXVI|XXXV|XXXIV|XXXIII|XXXII|XXXI|XXX|"
    r"XXIX|XXVIII|XXVII|XXVI|XXV|XXIV|XXIII|XXII|XXI|XX|"
    r"XIX|XVIII|XVII|XVI|XV|XIV|XIII|XII|XI|X|"
    r"IX|VIII|VII|VI|V|IV|III|II|I)\b",
    flags=re.IGNORECASE | re.UNICODE,
)


def _roman_to_int(roman: str) -> int:
    s = (roman or "").strip().upper()
    total = 0
    prev = 0
    for ch in reversed(s):
        val = _ROMAN_VALUES.get(ch, 0)
        if val < prev:
            total -= val
        else:
            total += val
            prev = val
    return total


def _expand_vietnamese_roman_numerals(text: str) -> str:
    """Đọc chuẩn chữ số La Mã đi sau danh từ phân mục Tiếng Việt (VD: 'Chương IV' -> 'Chương bốn', 'Thế kỷ XXI' -> 'Thế kỷ hai mươi mốt')."""
    def _repl(m: re.Match) -> str:
        prefix = m.group(1)
        val = _roman_to_int(m.group(2))
        if 1 <= val <= 39:
            return f"{prefix} {int_to_vietnamese(val)}"
        return m.group(0)

    return _ROMAN_CONTEXT_RE.sub(_repl, text)


def _read_digits_individually_vi(digits_str: str) -> str:
    return " ".join(_DIGITS_VI[int(ch)] for ch in digits_str if ch.isdigit())


def _expand_vietnamese_phone_numbers(text: str) -> str:
    """Đọc số điện thoại Việt Nam theo từng chữ số tự nhiên thay vì đọc nhầm thành hàng trăm triệu."""
    # Dạng có dấu chấm/gạch/cách như 0988.123.456 hoặc 0912 345 678
    def _repl_grouped_phone(m: re.Match) -> str:
        g1, g2, g3 = m.group(1), m.group(2), m.group(3)
        return f"{_read_digits_individually_vi(g1)}, {_read_digits_individually_vi(g2)}, {_read_digits_individually_vi(g3)}"

    text = re.sub(
        r"\b(0[235789]\d{1,2})[.\-\s](\d{3,4})[.\-\s](\d{3,4})\b",
        _repl_grouped_phone,
        text,
    )
    # Dạng viết liền 10 chữ số di động VN (03x, 05x, 07x, 08x, 09x)
    text = re.sub(
        r"\b(0[35789]\d{2})(\d{3})(\d{3})\b",
        _repl_grouped_phone,
        text,
    )
    return text

_DIGITS_VI = ["không", "một", "hai", "ba", "bốn", "năm", "sáu", "bảy", "tám", "chín"]


def _read_three_digits(n: int, full_hundred: bool) -> str:
    """Đọc nhóm 3 chữ số (000..999) theo đúng quy tắc biến âm Tiếng Việt (mốt, tư, lăm, lẻ)."""
    hundreds = n // 100
    tens = (n % 100) // 10
    units = n % 10
    parts: List[str] = []

    if hundreds > 0 or full_hundred:
        parts.append(f"{_DIGITS_VI[hundreds]} trăm")

    if tens == 0:
        if units > 0:
            if hundreds > 0 or full_hundred:
                parts.append("lẻ")
            parts.append(_DIGITS_VI[units])
    elif tens == 1:
        parts.append("mười")
        if units == 5:
            parts.append("lăm")
        elif units > 0:
            parts.append(_DIGITS_VI[units])
    else:
        parts.append(f"{_DIGITS_VI[tens]} mươi")
        if units == 1:
            parts.append("mốt")
        elif units == 4:
            parts.append("tư")
        elif units == 5:
            parts.append("lăm")
        elif units > 0:
            parts.append(_DIGITS_VI[units])

    return " ".join(parts)


def int_to_vietnamese(n: int) -> str:
    """Chuyển số nguyên dương bất kỳ (tới hàng nghìn tỷ) sang chữ Tiếng Việt tự nhiên."""
    if n < 0:
        return "âm " + int_to_vietnamese(-n)
    if n == 0:
        return "không"
    if n > 999_999_999_999_999:
        return " ".join(_DIGITS_VI[int(d)] for d in str(n))

    units_scale = ["", "nghìn", "triệu", "tỷ", "nghìn tỷ"]
    groups: List[int] = []
    temp = n
    while temp > 0:
        groups.append(temp % 1000)
        temp //= 1000

    result: List[str] = []
    for i in range(len(groups) - 1, -1, -1):
        grp = groups[i]
        if grp == 0:
            continue
        is_first_group = i == len(groups) - 1
        grp_words = _read_three_digits(grp, full_hundred=not is_first_group)
        scale_name = units_scale[i] if i < len(units_scale) else ""
        result.append(f"{grp_words} {scale_name}".strip())

    return " ".join(result)


def expand_vietnamese_numbers_and_symbols(text: str) -> str:
    """Mở rộng ngày tháng, giờ phút, số điện thoại, số La Mã, đơn vị đo, tiền tệ, phần trăm và con số sang lời đọc tự nhiên."""
    # 0. Chữ số La Mã theo ngữ cảnh Tiếng Việt & Số điện thoại di động (xử lý trước khi đọc số hàng triệu)
    text = _expand_vietnamese_roman_numerals(text)
    text = _expand_vietnamese_phone_numbers(text)

    # 1. Từ viết tắt phổ biến
    for regex, replacement in _ABBREVIATION_MAP:
        text = regex.sub(replacement, text)

    # 1b. Ký hiệu tiền tệ đô la viết trước số ($50 -> 50 đô la)
    text = re.sub(r"\$\s*(\d+(?:[.,]\d+)?)\b", r"\1 đô la", text)

    # 1c. Đơn vị đo lường thông dụng đi kèm con số
    _unit_rules = [
        (r"(\d)\s*km/h\b", r"\1 ki lô mét trên giờ"),
        (r"(\d)\s*m/s\b", r"\1 mét trên giây"),
        (r"(\d)\s*(?:km2|km²)\b", r"\1 ki lô mét vuông"),
        (r"(\d)\s*(?:m2|m²)\b", r"\1 mét vuông"),
        (r"(\d)\s*(?:m3|m³)\b", r"\1 mét khối"),
        (r"(\d)\s*°\s*C\b", r"\1 độ xê"),
        (r"(\d)\s*kHz\b", r"\1 ki lô héc"),
        (r"(\d)\s*Hz\b", r"\1 héc"),
        (r"(\d)\s*GB\b", r"\1 ghi ga bai"),
        (r"(\d)\s*MB\b", r"\1 mê ga bai"),
        (r"(\d)\s*kg\b", r"\1 ki lô gam"),
        (r"(\d)\s*mg\b", r"\1 mi li gam"),
        (r"(\d)\s*km\b", r"\1 ki lô mét"),
        (r"(\d)\s*cm\b", r"\1 xen ti mét"),
        (r"(\d)\s*mm\b", r"\1 mi li mét"),
        (r"(\d)\s*tr\b", r"\1 triệu"),
    ]
    for u_pat, u_rep in _unit_rules:
        text = re.sub(u_pat, u_rep, text, flags=re.IGNORECASE)

    # 2. Ngày đầy đủ dd/mm/yyyy hoặc dd-mm-yyyy (tránh lặp chữ "ngày ngày" nếu trước đó đã có chữ "ngày")
    def _repl_full_date(m: re.Match) -> str:
        prefix_ngay = m.group(1) or "ngày"
        d, mo, y = int(m.group(2)), int(m.group(3)), int(m.group(4))
        if 1 <= d <= 31 and 1 <= mo <= 12 and 1000 <= y <= 2999:
            return f"{prefix_ngay} {int_to_vietnamese(d)} tháng {int_to_vietnamese(mo)} năm {int_to_vietnamese(y)}"
        return m.group(0)

    text = re.sub(r"(?:(ngày)\s+)?\b(\d{1,2})[/-](\d{1,2})[/-](\d{4})\b", _repl_full_date, text, flags=re.IGNORECASE)

    # 3. Ngày/tháng ngắn khi có từ 'ngày' hoặc 'tháng' đứng trước (VD: ngày 15/8, tháng 12/2026)
    text = re.sub(
        r"(ngày\s+)(\d{1,2})/(\d{1,2})\b",
        lambda m: f"{m.group(1)}{int_to_vietnamese(int(m.group(2)))} tháng {int_to_vietnamese(int(m.group(3)))}",
        text,
        flags=re.IGNORECASE,
    )
    text = re.sub(
        r"(tháng\s+)(\d{1,2})/(\d{4})\b",
        lambda m: f"{m.group(1)}{int_to_vietnamese(int(m.group(2)))} năm {int_to_vietnamese(int(m.group(3)))}",
        text,
        flags=re.IGNORECASE,
    )

    # 4. Giờ phút (VD: 14h30, 8h, 7g15)
    def _repl_time(m: re.Match) -> str:
        hr = int(m.group(1))
        mn = m.group(2)
        if hr > 24:
            return m.group(0)
        if mn:
            mn_int = int(mn)
            if mn_int < 60:
                return f"{int_to_vietnamese(hr)} giờ {int_to_vietnamese(mn_int)} phút"
        return f"{int_to_vietnamese(hr)} giờ"

    text = re.sub(r"\b(\d{1,2})[hg](\d{1,2})?\b", _repl_time, text, flags=re.IGNORECASE)

    # 4b. Khoảng giá trị số (VD: 10-15 ngày, 2020 - 2026 -> 10 đến 15 ngày) sau khi đã xử lý xong ngày dd-mm-yyyy
    text = re.sub(r"\b(\d{1,4})\s*[–-]\s*(\d{1,4})\b", r"\1 đến \2", text)

    # 5. Tiền tệ viết gọn (VD: 150k -> một trăm năm mươi nghìn, 500.000đ -> năm trăm nghìn đồng)
    text = re.sub(
        r"\b(\d+(?:\.\d{3})+)\s*(?:đ|₫)\b",
        lambda m: f"{int_to_vietnamese(int(m.group(1).replace('.', '')))} đồng",
        text,
        flags=re.IGNORECASE,
    )
    text = re.sub(
        r"\b(\d+)\s*(?:đ|₫)\b",
        lambda m: f"{int_to_vietnamese(int(m.group(1)))} đồng",
        text,
        flags=re.IGNORECASE,
    )
    text = re.sub(
        r"\b(\d+)\s*k\b",
        lambda m: f"{int_to_vietnamese(int(m.group(1)))} nghìn",
        text,
        flags=re.IGNORECASE,
    )

    # 6. Số phần trăm (VD: 12,5% hoặc 15%)
    text = re.sub(
        r"\b(\d+)[,.](\d+)\s*%",
        lambda m: f"{int_to_vietnamese(int(m.group(1)))} phẩy {int_to_vietnamese(int(m.group(2)))} phần trăm",
        text,
    )
    text = re.sub(
        r"\b(\d+)\s*%",
        lambda m: f"{int_to_vietnamese(int(m.group(1)))} phần trăm",
        text,
    )

    # 7. Số có dấu chấm phân cách hàng nghìn (VD: 1.500.000)
    text = re.sub(
        r"\b\d{1,3}(?:\.\d{3})+\b",
        lambda m: int_to_vietnamese(int(m.group(0).replace(".", ""))),
        text,
    )

    # 8. Số thập phân có dấu phẩy (VD: 3,14 -> ba phẩy mười bốn)
    text = re.sub(
        r"\b(\d+),(\d+)\b",
        lambda m: f"{int_to_vietnamese(int(m.group(1)))} phẩy {int_to_vietnamese(int(m.group(2)))}",
        text,
    )

    # 9. Số nguyên độc lập còn lại
    text = re.sub(r"\b\d+\b", lambda m: int_to_vietnamese(int(m.group(0))), text)
    return text


def _normalize_allcaps_vietnamese_words(text: str) -> str:
    """Hạ các từ Tiếng Việt viết IN HOA TOÀN BỘ ('ĐỖ VĂN KHOA' -> 'Đỗ Văn Khoa')."""
    def _fix_word(match: re.Match) -> str:
        word = match.group(0)
        if len(word) < 2 or not word.isupper():
            return word
        if word in _COMMON_ACRONYMS:
            return word
        if _VIET_DIACRITIC_UPPER_RE.search(word) or len(word) >= 4:
            return word[0].upper() + word[1:].lower()
        return word

    return re.sub(r"[^\W\d_]+", _fix_word, text, flags=re.UNICODE)


def _insert_natural_breath_pauses(sentence: str) -> str:
    """
    Với câu quá dài (> 26 từ) mà không có dấu phẩy ngắt nhịp, chèn dấu phẩy nhẹ trước
    các liên từ chuyển ý Tiếng Việt để tránh AI đọc vội một hơi như Robot.
    """
    words = sentence.split()
    if len(words) <= 26 or "," in sentence or ";" in sentence:
        return sentence

    conjunctions = ("nhưng", "tuy nhiên", "vì vậy", "do đó", "đồng thời", "ngoài ra", "bởi vì", "mặc dù")
    pattern = r"\s+(" + "|".join(conjunctions) + r")\s+"
    return re.sub(pattern, r", \1 ", sentence, count=2, flags=re.IGNORECASE)


_PAUSE_TAG_RE = re.compile(
    r"^(?:nghỉ|nghi|pause|wait)(?:\s*([0-9]+(?:[.,][0-9]+)?)\s*s?)?$",
    re.IGNORECASE,
)
_SNIFFLE_WORDS = {"sụt sịt", "sut sit", "sụt sùi", "khóc", "khoc", "sniffle"}
_CHOKED_WORDS = {"nghẹn giọng", "nghen giong", "nghẹn", "nghen", "nghẹn ngào", "sob"}
_BREATH_WORDS = {"lấy hơi", "lay hoi", "hít hơi", "hit hoi", "breath"}
_ONLY_NONVERBAL_RE = re.compile(
    r"^[\s.,!?;:…\"'()\-]*(?:\[[a-z\-]+\][\s.,!?;:…\"'()\-]*)+$",
    re.IGNORECASE,
)


def sanitize_vietnamese_text(
    raw_text: str,
    normalize_numbers: bool = True,
    preserve_control_tags: bool = False,
    language: str = "vi",
) -> str:
    """
    Làm sạch và chuẩn hóa toàn diện văn bản kịch bản (hỗ trợ Tiếng Việt, Anh, Trung, Nhật):
    - Chuyển các thẻ diễn xuất Tiếng Việt (`[thở dài]`, `[cười]`, `[hừ giọng]`...) sang thẻ chuẩn.
    - Bảo vệ các thẻ điều khiển nhịp (`[nghỉ 0.5s]`, `[sụt sịt]`, `[nghẹn giọng]`) khỏi bộ đọc số.
    - Chỉ áp dụng bộ đọc số sang chữ Tiếng Việt khi `language == 'vi'`.
    """
    if not raw_text:
        return ""

    lang_code = (language or "vi").strip().lower()
    is_vi = lang_code == "vi"
    is_cjk = lang_code in ("zh", "ja")

    text = re.sub(r"[\u200b\u200c\u200d\ufeff]", "", raw_text)
    # Loại bỏ Emoji, ký hiệu trang trí & dấu Markdown (*, #, •, ➤) dễ làm bộ ước lượng thời lượng AI sinh tạp âm cuối câu
    text = re.sub(r"[\U00010000-\U0010ffff]", " ", text)
    text = re.sub(r"[#*`_~•▪▸►➤➢✦✧★☆♥♡⚡🔥✨✔✓✕✖]+", " ", text)
    preserved_tags: List[str] = []

    def _idx_to_alpha(n: int) -> str:
        # Mã hóa chỉ số sang chữ thường thuần túy (aa, ab...) để không bị bộ đọc số hay hạ IN HOA chạm tới
        return chr(97 + (n // 26) % 26) + chr(97 + (n % 26)) + chr(97 + (n // 676) % 26)

    def _hold_tag(val: str) -> str:
        idx = len(preserved_tags)
        preserved_tags.append(val)
        return f" @@omnitag_{_idx_to_alpha(idx)}@@ "

    def _hold_bracket_tag(match: re.Match) -> str:
        raw_inner = re.sub(r"\s+", " ", match.group(1).strip()).lower()
        if not raw_inner:
            return " "

        if raw_inner in VALID_NONVERBAL_TAGS:
            return _hold_tag(f"[{raw_inner}]")

        if raw_inner in VIETNAMESE_NONVERBAL_ALIASES:
            mapped = VIETNAMESE_NONVERBAL_ALIASES[raw_inner]
            return _hold_tag(f"[{mapped}]")

        if preserve_control_tags:
            if raw_inner in _SNIFFLE_WORDS:
                return _hold_tag("[__SNIFFLE__]")
            if raw_inner in _CHOKED_WORDS:
                return _hold_tag("[__CHOKED__]")
            if raw_inner in _BREATH_WORDS:
                return _hold_tag("[__BREATH__]")
            pm = _PAUSE_TAG_RE.match(raw_inner)
            if pm:
                dur_str = (pm.group(1) or "0.5").replace(",", ".")
                try:
                    dur_val = float(dur_str)
                except ValueError:
                    dur_val = 0.5
                dur_clamped = max(0.08, min(4.0, dur_val))
                return _hold_tag(f"[__PAUSE:{dur_clamped:.2f}__]")
        else:
            if raw_inner in _SNIFFLE_WORDS:
                return _hold_tag("[sigh]")

        return " "

    text = re.sub(r"\[([^\[\]]*)\]", _hold_bracket_tag, text)
    text = apply_custom_pronunciation_dict(text)
    if is_vi:
        text = _normalize_allcaps_vietnamese_words(text)
        if normalize_numbers:
            text = expand_vietnamese_numbers_and_symbols(text)

    lines = [ln.strip() for ln in re.split(r"[\r\n]+", text) if ln.strip()]
    if not lines:
        return ""

    end_puncts = (".", "!", "?", "…", ";", ":", ",", "。", "！", "？", "；", "，")
    default_dot = "。" if is_cjk else "."
    normalized_lines: List[str] = []
    for ln in lines:
        if is_vi:
            ln = _insert_natural_breath_pauses(ln)
        if not ln.endswith(end_puncts):
            ln = f"{ln}{default_dot}"
        normalized_lines.append(ln)

    joiner = "" if is_cjk else " "
    merged = joiner.join(normalized_lines)
    for idx, tag_val in enumerate(preserved_tags):
        merged = merged.replace(f"@@omnitag_{_idx_to_alpha(idx)}@@", tag_val)

    merged = re.sub(r"\.{2,}", "…", merged)
    merged = re.sub(r"\s+([.,!?;:])", r"\1", merged)
    merged = re.sub(r"\s+", " ", merged).strip()

    if merged and not merged.endswith((".", "!", "?", "…", "]", "。", "！", "？")):
        merged += default_dot
    return merged


def _split_text_clauses_by_emotion(
    text_piece: str,
    emo_cfg: Dict,
    tremor_flag: bool,
    pause_scale: float = 1.0,
    preserve_full_sentences: bool = True,
) -> List[Dict]:
    """
    Tách một đoạn văn bản thành các câu/vế cảm xúc kèm khoảng nghỉ chính xác theo dấu câu (`…`, `.`, `!`, `?`, `,`).
    - Khi `preserve_full_sentences=True` (chế độ Giống mẫu gốc nhất): giữ liền mạch trọn câu qua dấu phẩy
      (chỉ ngắt dấu phẩy nếu một vế không dấu chấm kéo quá dài >= 165 ký tự) để mô hình giữ nguyên 100% nhịp thở
      và ngữ điệu tự nhiên của người nói gốc.
    """
    piece = text_piece.strip()
    if not piece:
        return []

    p_mul = max(0.45, min(2.2, float(pause_scale or 1.0)))
    if preserve_full_sentences:
        comma_split_min_len = 165
        cjk_comma_min_len = 52
    else:
        comma_split_min_len = 40 if emo_cfg.get("tremor") or emo_cfg.get("speed_mul", 1.0) < 0.95 else 68
        cjk_comma_min_len = 22
    events: List[Dict] = []
    buf: List[str] = []
    n = len(piece)
    i = 0

    def _visible_len(chars: List[str]) -> int:
        s = re.sub(r"\[[^\[\]]*\]", "", "".join(chars))
        return len(s.strip())

    while i < n:
        ch = piece[i]
        # Giữ nguyên vẹn thẻ `[sigh]`, `[laughter]`... không bao giờ tách bên trong ngoặc vuông
        if ch == "[":
            close_idx = piece.find("]", i)
            if close_idx != -1:
                buf.append(piece[i : close_idx + 1])
                i = close_idx + 1
                continue

        buf.append(ch)
        vis_len = _visible_len(buf)

        if ch == "…":
            clause = "".join(buf).strip()
            if clause:
                events.append({"type": "speech", "text": clause, "tremor": tremor_flag})
                if emo_cfg.get("auto_sniffle"):
                    events.append({"type": "pause", "duration": round(0.16 * p_mul, 3)})
                    events.append({"type": "sniffle", "duration": 0.25})
                    events.append({"type": "pause", "duration": round(emo_cfg["ellipsis_pause"] * 0.55 * p_mul, 3)})
                else:
                    events.append({"type": "pause", "duration": round(emo_cfg["ellipsis_pause"] * p_mul, 3)})
            buf = []
        elif ch in ("!", "?", "！", "？") and vis_len >= 4:
            clause = "".join(buf).strip()
            events.append({"type": "speech", "text": clause, "tremor": tremor_flag})
            events.append({"type": "pause", "duration": round(emo_cfg["exclaim_pause"] * p_mul, 3)})
            buf = []
        elif ch in (".", ";", "。", "；") and vis_len >= 5:
            clause = "".join(buf).strip()
            events.append({"type": "speech", "text": clause, "tremor": tremor_flag})
            events.append({"type": "pause", "duration": round(emo_cfg["period_pause"] * p_mul, 3)})
            buf = []
        elif ch in (",", "，", "、") and vis_len >= (cjk_comma_min_len if ch in ("，", "、") else comma_split_min_len):
            clause = "".join(buf).strip()
            events.append({"type": "speech", "text": clause, "tremor": tremor_flag})
            events.append({"type": "pause", "duration": round(emo_cfg["comma_pause"] * p_mul, 3)})
            buf = []

        i += 1

    tail = "".join(buf).strip()
    if tail:
        has_cjk = bool(re.search(r"[\u3040-\u30ff\u3400-\u9fff]", tail))
        if not tail.endswith((".", "!", "?", "…", ";", ",", "。", "！", "？", "；", "，")):
            tail += "。" if has_cjk else "."
        events.append({"type": "speech", "text": tail, "tremor": tremor_flag})

    return events


def parse_emotional_script_segments(
    raw_text: str,
    emotion: str = "normal",
    normalize_numbers: bool = True,
    language: str = "vi",
    pause_scale: float = 1.0,
    preserve_full_sentences: bool = True,
) -> List[Dict]:
    """
    Phân tách kịch bản (Tiếng Việt / Anh / Trung / Nhật) thành chuỗi sự kiện âm thanh có kiểm soát nhịp chính xác:
    - `speech`       : Câu thoại ngắn gọn gửi vào OmniVoice (giữ 100% độ bám mẫu VoiceClonePrompt).
    - `pause`        : Khoảng nghỉ chính xác từng mili-giây (không bị AI tự ý cắt mất).
    - `sniffle`      : Tiếng sụt sịt mũi nhẹ khớp màu âm mẫu gốc.
    - `shaky_breath` : Tiếng lấy hơi nghẹn nhẹ trước khi nói.
    """
    sanitized = sanitize_vietnamese_text(
        raw_text,
        normalize_numbers=normalize_numbers,
        preserve_control_tags=True,
        language=language,
    )
    if not sanitized:
        return []

    emo_cfg = EMOTION_PROFILES.get(emotion or "normal", EMOTION_PROFILES["normal"])
    default_tremor = bool(emo_cfg.get("tremor", False))

    control_re = re.compile(r"\[__(PAUSE:[0-9.]+|SNIFFLE|CHOKED|BREATH)__\]")
    raw_events: List[Dict] = []
    next_clause_tremor = default_tremor
    last_pos = 0

    for m in control_re.finditer(sanitized):
        if m.start() > last_pos:
            chunk = sanitized[last_pos : m.start()].strip()
            if chunk:
                sub_ev = _split_text_clauses_by_emotion(
                    chunk,
                    emo_cfg,
                    next_clause_tremor,
                    pause_scale=pause_scale,
                    preserve_full_sentences=preserve_full_sentences,
                )
                raw_events.extend(sub_ev)
                next_clause_tremor = default_tremor

        token = m.group(1)
        if token.startswith("PAUSE:"):
            dur = float(token.split(":", 1)[1])
            raw_events.append({"type": "pause", "duration": dur, "explicit": True})
        elif token == "SNIFFLE":
            raw_events.append({"type": "pause", "duration": 0.12})
            raw_events.append({"type": "sniffle", "duration": 0.28})
            raw_events.append({"type": "pause", "duration": 0.16})
        elif token == "CHOKED":
            raw_events.append({"type": "shaky_breath", "duration": 0.19})
            next_clause_tremor = True
        elif token == "BREATH":
            raw_events.append({"type": "shaky_breath", "duration": 0.17})

        last_pos = m.end()

    if last_pos < len(sanitized):
        rem_chunk = sanitized[last_pos:].strip()
        if rem_chunk:
            raw_events.extend(
                _split_text_clauses_by_emotion(
                    rem_chunk,
                    emo_cfg,
                    next_clause_tremor,
                    pause_scale=pause_scale,
                    preserve_full_sentences=preserve_full_sentences,
                )
            )

    # Gộp các câu chỉ chứa duy nhất thẻ `[sigh]` / `[laughter]` (không có chữ) vào câu liền kề
    merged_speech: List[Dict] = []
    for ev in raw_events:
        if ev["type"] == "speech":
            txt = ev["text"].strip()
            # Bỏ qua đoạn rỗng chỉ có dấu câu
            plain_words = re.sub(r"\[[^\[\]]*\]", "", txt)
            plain_words = re.sub(r"[\s.,!?;:…\"'()\-。！？；，、]+", "", plain_words)
            if not plain_words:
                if _ONLY_NONVERBAL_RE.match(txt):
                    tag_only = " ".join(re.findall(r"\[[a-z\-]+\]", txt))
                    # Tìm câu speech gần nhất phía trước để gắn thẻ thở dài/cười vào cuối hơi nói
                    attached = False
                    for prev_idx in range(len(merged_speech) - 1, -1, -1):
                        if merged_speech[prev_idx]["type"] == "speech":
                            prev_txt = merged_speech[prev_idx]["text"].rstrip(".!?…;, ")
                            merged_speech[prev_idx]["text"] = f"{prev_txt} {tag_only}."
                            attached = True
                            break
                    if not attached:
                        merged_speech.append({"type": "speech", "text": f"{tag_only} ừm.", "tremor": ev["tremor"]})
                continue
        merged_speech.append(ev)

    # Làm gọn các khoảng nghỉ liền kề (ưu tiên khoảng nghỉ chủ động `[nghỉ Xs]` của người dùng)
    compact: List[Dict] = []
    for ev in merged_speech:
        if ev["type"] == "pause" and compact and compact[-1]["type"] == "pause":
            prev = compact[-1]
            if ev.get("explicit") and not prev.get("explicit"):
                prev["duration"] = ev["duration"]
                prev["explicit"] = True
            elif prev.get("explicit") and not ev.get("explicit"):
                pass
            else:
                prev["duration"] = min(4.0, round(prev["duration"] + ev["duration"], 3))
        else:
            compact.append(ev)

    # Bỏ khoảng pause thừa ở sát cuối cùng (vì hậu xử lý đã có pad chuẩn 80ms)
    while compact and compact[-1]["type"] == "pause" and not compact[-1].get("explicit"):
        compact.pop()

    return compact


def strip_hallucination_clauses(raw_text: Optional[str]) -> str:
    """
    Loại bỏ triệt để mọi mệnh đề ảo giác quảng cáo / kêu gọi đăng ký kênh YouTube của Whisper
    (VD: 'Hãy subscribe cho kênh Ghiền Mì Gõ...', 'Hãy đăng ký kênh...', 'Subtitles by...')
    mà vẫn bảo toàn nguyên vẹn câu thoại thật nằm trước hoặc sau đó.
    """
    if not raw_text:
        return ""
    cleaned = unicodedata.normalize("NFC", str(raw_text)).strip()
    if not cleaned:
        return ""
    for pattern in WHISPER_HALLUCINATION_PATTERNS:
        cleaned = re.sub(pattern, " ", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\s+([.,!?;:…])", r"\1", cleaned)
    cleaned = re.sub(r"[.,;:]{2,}", ".", cleaned)
    cleaned = re.sub(r"^[.,;!?…\-\s]+", "", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned


def clean_reference_transcript(
    raw_transcript: Optional[str],
    audio_duration_sec: float,
    weight_calculator,
) -> Optional[str]:
    """Kiểm tra & làm sạch văn bản phiên âm tự động từ Whisper ASR để canh thời lượng đọc chuẩn."""
    if not raw_transcript:
        return None

    ref_text = strip_hallucination_clauses(raw_transcript)
    if not ref_text:
        return None

    if len(re.findall(r"[0-9A-Za-zÀ-ỹ]", ref_text)) < 2:
        return None

    # Loại bỏ chuỗi lặp từ vô nghĩa do nhiễu tĩnh (VD: 'ờ ờ ờ ờ ờ')
    words = ref_text.split()
    if len(words) >= 5 and len({w.lower().strip(".,!?…") for w in words}) == 1:
        return None

    ref_text = re.sub(r"[.,;!?…]+$", "", ref_text).strip()
    if not ref_text:
        return None
    return ref_text + "."


def _is_reserved_acting_or_pause_tag(inner_text: str) -> bool:
    """Kiểm tra nội dung trong ngoặc vuông có phải thẻ diễn xuất / ngắt nhịp thay vì tên nhân vật."""
    norm = re.sub(r"\s+", " ", (inner_text or "").strip()).lower()
    if not norm:
        return True
    if (
        norm in VALID_NONVERBAL_TAGS
        or norm in VIETNAMESE_NONVERBAL_ALIASES
        or norm in _SNIFFLE_WORDS
        or norm in _CHOKED_WORDS
        or norm in _BREATH_WORDS
    ):
        return True
    return bool(_PAUSE_TAG_RE.match(norm))


def _resolve_profile_key(candidate: str, available_profiles: Optional[Dict]) -> Optional[str]:
    """Đối chiếu tên nhân vật chuẩn hóa Unicode NFC (không phân biệt hoa/thường hoặc dấu gạch dưới) với Kho Giọng."""
    if not candidate or not available_profiles:
        return None
    cand_norm = re.sub(r"[\s_]+", " ", unicodedata.normalize("NFC", candidate).strip()).lower()
    for prof_name in available_profiles.keys():
        prof_norm = re.sub(r"[\s_]+", " ", unicodedata.normalize("NFC", prof_name).strip()).lower()
        if cand_norm == prof_norm:
            return prof_name
    return None


def _resolve_dialogue_emotion(
    raw_emo: Optional[str],
    default_emotion: str = "normal",
    speaker_profile: Optional[Dict] = None,
) -> str:
    return resolve_profile_emotion_key(raw_emo, profile_entry=speaker_profile, default_emotion=default_emotion)


def _parse_dialogue_modifiers(
    raw_mods: Optional[str],
    default_emotion: str = "normal",
    speaker_profile: Optional[Dict] = None,
) -> tuple[str, Optional[float], float]:
    """
    Trích xuất Cảm xúc (bao gồm cả Tag cảm xúc riêng như `Nhẹ nhàng 2`, `Hào hứng`, `Kể chuyện đêm`)
    + Tốc độ riêng (`1.15x`) + Âm lượng riêng (`+2dB`, `-1.5dB`) từ `[Nhân vật | nhẹ nhàng 2 | 1.05x | +1dB]`.
    """
    resolved_emo = (default_emotion or "normal").strip().lower()
    speed_override: Optional[float] = None
    gain_db: float = 0.0
    if not raw_mods:
        return resolved_emo, speed_override, gain_db

    for part in raw_mods.split("|"):
        raw_part = part.strip()
        tok = re.sub(r"\s+", " ", raw_part).lower()
        if not tok:
            continue
        m_spd = re.fullmatch(r"(?:tốc độ\s*|speed\s*)?([0-9]+(?:[.,][0-9]+)?)\s*x", tok)
        if m_spd:
            try:
                val_s = float(m_spd.group(1).replace(",", "."))
                speed_override = round(max(0.65, min(1.50, val_s)), 2)
                continue
            except ValueError:
                pass
        m_db = re.fullmatch(r"([+-]?[0-9]+(?:[.,][0-9]+)?)\s*db", tok)
        if m_db:
            try:
                val_g = float(m_db.group(1).replace(",", "."))
                gain_db = round(max(-6.0, min(6.0, val_g)), 1)
                continue
            except ValueError:
                pass
        cand_emo = resolve_profile_emotion_key(raw_part, profile_entry=speaker_profile, default_emotion="")
        if cand_emo:
            resolved_emo = cand_emo

    return resolved_emo, speed_override, gain_db


def parse_dialogue_line(
    raw_line: str,
    available_profiles: Optional[Dict],
    default_speaker: Optional[str] = None,
    default_emotion: str = "normal",
) -> Dict:
    """
    Phân tích một dòng kịch bản Hội thoại Đa Nhân Vật:
    - Cú pháp 1: `[Lạc Long Quân | tức giận | 1.15x | +1.5dB]: Quân giặc đâu, mau lui bước!`
    - Cú pháp 2: `[Âu Cơ]: Thiếp xin nghe theo chàng.`
    - Cú pháp 3: `Lạc Long Quân (giận): Quân giặc đâu!` hoặc `Lạc Long Quân: Quân giặc đâu!`
      (tự nhận diện khi tên trước dấu `:` khớp với nhân vật có trong Kho Giọng).
    - Tự bảo vệ các thẻ diễn xuất đầu câu như `[thở dài] Ta mệt rồi...` không bị nhầm thành tên vai.
    """
    line = (raw_line or "").strip()
    fallback_emo = (default_emotion or "normal").strip().lower()
    if not line:
        return {
            "speaker": default_speaker,
            "speaker_label": default_speaker or "",
            "emotion": fallback_emo,
            "item_speed": None,
            "item_gain_db": 0.0,
            "text": "",
            "has_speaker_tag": False,
        }

    # 1. Dạng ngoặc vuông đầu dòng: `[Tên Vai | Cảm xúc | 1.15x | +2dB]: Lời thoại`
    m_bracket = re.match(
        r"^\[([^\[\]|]+?)(?:\s*[|]\s*([^\[\]]+?))?\]\s*([:：\-–—])?\s*(.+)$",
        line,
    )
    if m_bracket:
        cand_speaker = m_bracket.group(1).strip()
        cand_mods = m_bracket.group(2)
        sep_char = m_bracket.group(3)
        body_text = m_bracket.group(4).strip()

        if not (cand_mods is None and _is_reserved_acting_or_pause_tag(cand_speaker)):
            matched_prof = _resolve_profile_key(cand_speaker, available_profiles)
            if matched_prof or sep_char or cand_mods is not None:
                eff_speaker = matched_prof or default_speaker
                spk_entry = (available_profiles or {}).get(eff_speaker) if eff_speaker else None
                resolved_emo, spd_ov, gain_ov = _parse_dialogue_modifiers(
                    cand_mods, fallback_emo, speaker_profile=spk_entry
                )
                return {
                    "speaker": eff_speaker,
                    "speaker_label": matched_prof or cand_speaker,
                    "emotion": resolved_emo,
                    "item_speed": spd_ov,
                    "item_gain_db": gain_ov,
                    "text": body_text,
                    "has_speaker_tag": True,
                }

    # 2. Dạng tên trực tiếp trước dấu hai chấm: `Lạc Long Quân (tức giận): ...` hoặc `Âu Cơ: ...`
    m_colon = re.match(
        r"^([^:\[\]()]{1,42}?)(?:\s*\(([^()]{1,36})\))?\s*[:：]\s*(.+)$",
        line,
    )
    if m_colon:
        cand_speaker = m_colon.group(1).strip()
        cand_mods = m_colon.group(2)
        body_text = m_colon.group(3).strip()
        matched_prof = _resolve_profile_key(cand_speaker, available_profiles)
        if matched_prof:
            spk_entry = (available_profiles or {}).get(matched_prof)
            resolved_emo, spd_ov, gain_ov = _parse_dialogue_modifiers(
                cand_mods, fallback_emo, speaker_profile=spk_entry
            )
            return {
                "speaker": matched_prof,
                "speaker_label": matched_prof,
                "emotion": resolved_emo,
                "item_speed": spd_ov,
                "item_gain_db": gain_ov,
                "text": body_text,
                "has_speaker_tag": True,
            }

    return {
        "speaker": default_speaker,
        "speaker_label": default_speaker or "",
        "emotion": fallback_emo,
        "item_speed": None,
        "item_gain_db": 0.0,
        "text": line,
        "has_speaker_tag": False,
    }


def strip_acting_tags_for_subtitle(raw_text: str) -> str:
    """Làm sạch các thẻ diễn xuất (`[sụt sịt]`, `[nghỉ 0.5s]`, `[sigh]`) để xuất phụ đề `.SRT` đẹp chuẩn phim."""
    if not raw_text:
        return ""
    cleaned = re.sub(r"\[[^\[\]]*\]", " ", raw_text)
    cleaned = re.sub(r"\s+([.,!?;:…])", r"\1", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned


_SRT_TIMECODE_LINE_RE = re.compile(
    r"^\s*(?:(\d{1,2}):)?(\d{1,2}):(\d{2})[,.](\d{1,3})\s*-->\s*(?:(\d{1,2}):)?(\d{1,2}):(\d{2})[,.](\d{1,3})"
)


def _hms_to_seconds(hh_opt: Optional[str], mm: str, ss: str, ms: str) -> float:
    h_val = int(hh_opt) if hh_opt else 0
    m_val = int(mm)
    s_val = int(ss)
    ms_str = ms.ljust(3, "0")[:3]
    return h_val * 3600.0 + m_val * 60.0 + s_val + int(ms_str) / 1000.0


def is_srt_formatted_text(raw_text: str) -> bool:
    """Nhận diện nhanh chuỗi văn bản có chứa định dạng mốc thời gian phụ đề `.SRT` hay không."""
    if not raw_text or "-->" not in raw_text:
        return False
    for ln in raw_text.splitlines()[:30]:
        if _SRT_TIMECODE_LINE_RE.match(ln):
            return True
    return False


def parse_srt_subtitles(raw_text: str) -> List[Dict]:
    """
    Phân tích nội dung file phụ đề `.SRT` thành danh sách các câu thoại gắn mốc thời gian video gốc:
    `[{"cue_index": 0, "target_start_sec": 1.2, "target_end_sec": 4.5, "slot_duration_sec": 3.3, "text": "..."}]`
    """
    if not raw_text:
        return []
    cleaned = raw_text.lstrip("\ufeff").replace("\r\n", "\n").replace("\r", "\n")
    lines = cleaned.split("\n")

    cues: List[Dict] = []
    i = 0
    n = len(lines)
    while i < n:
        line = lines[i].strip()
        if not line:
            i += 1
            continue

        m = _SRT_TIMECODE_LINE_RE.match(line)
        if not m and line.isdigit() and (i + 1) < n:
            m = _SRT_TIMECODE_LINE_RE.match(lines[i + 1].strip())
            if m:
                i += 1

        if m:
            start_s = _hms_to_seconds(m.group(1), m.group(2), m.group(3), m.group(4))
            end_s = _hms_to_seconds(m.group(5), m.group(6), m.group(7), m.group(8))
            if end_s <= start_s:
                end_s = start_s + 1.5
            i += 1
            text_lines: List[str] = []
            while i < n and lines[i].strip():
                # Dừng nếu dòng kế tiếp vô tình là mốc thời gian mới không có dòng trống ngăn cách
                if _SRT_TIMECODE_LINE_RE.match(lines[i].strip()):
                    break
                if lines[i].strip().isdigit() and (i + 1) < n and _SRT_TIMECODE_LINE_RE.match(lines[i + 1].strip()):
                    break
                # Loại bỏ thẻ HTML định dạng phụ đề như <i>...</i>, <font...>
                clean_ln = re.sub(r"<[^>]+>", " ", lines[i]).strip()
                if clean_ln:
                    text_lines.append(clean_ln)
                i += 1

            joined = re.sub(r"\s+", " ", " ".join(text_lines)).strip()
            if joined and re.search(r"[^\W_]", joined, flags=re.UNICODE):
                cues.append(
                    {
                        "cue_index": len(cues),
                        "target_start_sec": round(start_s, 3),
                        "target_end_sec": round(end_s, 3),
                        "slot_duration_sec": round(max(0.25, end_s - start_s), 3),
                        "text": joined,
                    }
                )
        else:
            i += 1

    cues.sort(key=lambda c: c["target_start_sec"])
    for idx, c in enumerate(cues):
        c["cue_index"] = idx
    return cues


def split_long_story_into_chunks(raw_text: str, max_chars: int = 240) -> List[str]:
    """
    Tự động chia kịch bản / chương truyện dài hàng nghìn chữ thành các đoạn ngắn an toàn (<= ~240 ký tự)
    theo đúng dấu ngắt câu Tiếng Việt mà không bao giờ cắt đứt bên trong thẻ ngoặc vuông `[...]`.
    """
    if not raw_text or not raw_text.strip():
        return []

    paragraphs = [p.strip() for p in re.split(r"[\r\n]+", raw_text) if p.strip()]
    chunks: List[str] = []

    for para in paragraphs:
        if len(para) <= max_chars:
            chunks.append(para)
            continue

        # Tách câu theo dấu chấm / chấm hỏi / chấm than / ba chấm (bảo vệ bên trong [...])
        sentences: List[str] = []
        buf: List[str] = []
        in_bracket = 0
        for idx, ch in enumerate(para):
            if ch == "[":
                in_bracket += 1
            elif ch == "]" and in_bracket > 0:
                in_bracket -= 1
            buf.append(ch)
            if in_bracket == 0 and ch in (".", "!", "?", "…", ";", "。", "！", "？", "；"):
                # Tránh tách nhầm số thập phân / viết tắt kiểu TP.HCM
                next_ch = para[idx + 1] if idx + 1 < len(para) else " "
                if next_ch.isspace() or idx + 1 == len(para):
                    s_clean = "".join(buf).strip()
                    if s_clean:
                        sentences.append(s_clean)
                    buf = []
        rem = "".join(buf).strip()
        if rem:
            sentences.append(rem)

        cur = ""
        for sent in sentences:
            if len(sent) > max_chars:
                if cur:
                    chunks.append(cur)
                    cur = ""
                # Câu quá dài không dấu chấm -> tách mềm tại dấu phẩy gần điểm giữa
                parts = [p.strip() for p in sent.split(",") if p.strip()]
                sub_cur = ""
                for p_idx, part in enumerate(parts):
                    piece = part + ("," if p_idx < len(parts) - 1 else "")
                    if sub_cur and len(sub_cur) + 1 + len(piece) > max_chars:
                        chunks.append(sub_cur)
                        sub_cur = piece
                    else:
                        sub_cur = f"{sub_cur} {piece}".strip() if sub_cur else piece
                if sub_cur:
                    chunks.append(sub_cur)
            elif cur and len(cur) + 1 + len(sent) > max_chars:
                chunks.append(cur)
                cur = sent
            else:
                cur = f"{cur} {sent}".strip() if cur else sent
        if cur:
            chunks.append(cur)

    return [c for c in chunks if re.search(r"[^\W_]", c, flags=re.UNICODE) or "[" in c]


def preview_spoken_script_lines(
    raw_text: str,
    language: str = "vi",
    normalize_numbers: bool = True,
) -> Dict:
    """
    Xem trước văn bản thực tế AI sẽ phát âm theo từng dòng (sau khi áp dụng Từ điển phát âm riêng,
    đọc số nguyên/thập phân, ngày giờ, tiền tệ, số điện thoại, số La Mã, đơn vị đo và từ viết tắt).
    """
    if not raw_text or not raw_text.strip():
        return {"lines": [], "total_lines": 0, "changed_count": 0}

    lang_code = (language or "vi").strip().lower()
    items_out: List[Dict] = []
    changed_count = 0

    if is_srt_formatted_text(raw_text):
        source_rows = [c["text"] for c in parse_srt_subtitles(raw_text)]
    else:
        source_rows = [ln.strip() for ln in raw_text.splitlines() if ln.strip()]

    speaker_tag_re = re.compile(r"^\s*\[([^\[\]\n]{1,70})\]\s*[:：]\s*(.+)$")
    for idx, row in enumerate(source_rows[:120]):
        speaker = ""
        body = row
        m_sp = speaker_tag_re.match(row)
        if m_sp:
            speaker = m_sp.group(1).strip()
            body = m_sp.group(2).strip()

        spoken = sanitize_vietnamese_text(
            body,
            normalize_numbers=(normalize_numbers and lang_code == "vi"),
            preserve_control_tags=False,
            language=lang_code,
        )
        # Hiển thị thân thiện các thẻ diễn xuất phổ biến trong bản xem trước
        spoken_friendly = (
            spoken.replace("[sigh]", "[thở dài]")
            .replace("[laughter]", "[cười]")
            .replace("[gasp]", "[ngạc nhiên]")
            .replace("[groan]", "[hừ giọng]")
        )
        norm_orig = re.sub(r"\s+", " ", body).strip().rstrip(".!?…")
        norm_spok = re.sub(r"\s+", " ", spoken_friendly).strip().rstrip(".!?…")
        is_changed = norm_orig.lower() != norm_spok.lower()
        if is_changed:
            changed_count += 1
        items_out.append(
            {
                "index": idx + 1,
                "speaker": speaker,
                "original": body,
                "spoken": spoken_friendly,
                "changed": is_changed,
            }
        )

    return {
        "lines": items_out,
        "total_lines": len(items_out),
        "changed_count": changed_count,
    }
