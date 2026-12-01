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

import re
from typing import Dict, List, Optional

from .config import (
    EMOTION_PROFILES,
    VALID_NONVERBAL_TAGS,
    VIETNAMESE_NONVERBAL_ALIASES,
    WHISPER_HALLUCINATION_PATTERNS,
)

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
    (re.compile(r"\bUBND\b"), "Ủy ban nhân dân"),
    (re.compile(r"\bHĐND\b"), "Hội đồng nhân dân"),
    (re.compile(r"\bBHYT\b"), "Bảo hiểm y tế"),
    (re.compile(r"\bBHXH\b"), "Bảo hiểm xã hội"),
    (re.compile(r"\bTHPT\b"), "Trung học phổ thông"),
    (re.compile(r"\bTHCS\b"), "Trung học cơ sở"),
    (re.compile(r"\bVNĐ\b", re.IGNORECASE), "đồng"),
    (re.compile(r"\bVND\b"), "đồng"),
    (re.compile(r"\bko\b", re.IGNORECASE), "không"),
    (re.compile(r"\bk0\b", re.IGNORECASE), "không"),
    (re.compile(r"\bđc\b", re.IGNORECASE), "được"),
]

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
    """Mở rộng ngày tháng, giờ phút, tiền tệ, phần trăm và con số sang lời đọc tự nhiên."""
    # 1. Từ viết tắt phổ biến
    for regex, replacement in _ABBREVIATION_MAP:
        text = regex.sub(replacement, text)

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
) -> str:
    """
    Làm sạch và chuẩn hóa toàn diện văn bản kịch bản Tiếng Việt:
    - Chuyển các thẻ diễn xuất Tiếng Việt (`[thở dài]`, `[cười]`, `[hừ giọng]`...) sang thẻ chuẩn.
    - Bảo vệ các thẻ điều khiển nhịp (`[nghỉ 0.5s]`, `[sụt sịt]`, `[nghẹn giọng]`) khỏi bộ đọc số.
    """
    if not raw_text:
        return ""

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
            # Ở chế độ chuỗi đơn thuần, đổi [sụt sịt] / [thở dài] sang [sigh] nhẹ nhàng
            if raw_inner in _SNIFFLE_WORDS:
                return _hold_tag("[sigh]")

        return " "

    text = re.sub(r"\[([^\[\]]*)\]", _hold_bracket_tag, text)
    text = _normalize_allcaps_vietnamese_words(text)

    if normalize_numbers:
        text = expand_vietnamese_numbers_and_symbols(text)

    lines = [ln.strip() for ln in re.split(r"[\r\n]+", text) if ln.strip()]
    if not lines:
        return ""

    end_puncts = (".", "!", "?", "…", ";", ":", ",", "。", "！", "？")
    normalized_lines: List[str] = []
    for ln in lines:
        ln = _insert_natural_breath_pauses(ln)
        if not ln.endswith(end_puncts):
            ln = f"{ln}."
        normalized_lines.append(ln)

    merged = " ".join(normalized_lines)
    for idx, tag_val in enumerate(preserved_tags):
        merged = merged.replace(f"@@omnitag_{_idx_to_alpha(idx)}@@", tag_val)

    merged = re.sub(r"\.{2,}", "…", merged)
    merged = re.sub(r"\s+([.,!?;:])", r"\1", merged)
    merged = re.sub(r"\s+", " ", merged).strip()

    if merged and not merged.endswith((".", "!", "?", "…", "]", "。", "！", "？")):
        merged += "."
    return merged


def _split_text_clauses_by_emotion(text_piece: str, emo_cfg: Dict, tremor_flag: bool) -> List[Dict]:
    """
    Tách một đoạn văn bản thành các vế câu cảm xúc kèm khoảng nghỉ chính xác theo dấu câu (`…`, `.`, `!`, `?`, `,`).
    """
    piece = text_piece.strip()
    if not piece:
        return []

    comma_split_min_len = 40 if emo_cfg.get("tremor") or emo_cfg.get("speed_mul", 1.0) < 0.95 else 68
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
                    events.append({"type": "pause", "duration": 0.16})
                    events.append({"type": "sniffle", "duration": 0.25})
                    events.append({"type": "pause", "duration": round(emo_cfg["ellipsis_pause"] * 0.55, 3)})
                else:
                    events.append({"type": "pause", "duration": emo_cfg["ellipsis_pause"]})
            buf = []
        elif ch in ("!", "?") and vis_len >= 8:
            clause = "".join(buf).strip()
            events.append({"type": "speech", "text": clause, "tremor": tremor_flag})
            events.append({"type": "pause", "duration": emo_cfg["exclaim_pause"]})
            buf = []
        elif ch in (".", ";") and vis_len >= 10:
            clause = "".join(buf).strip()
            events.append({"type": "speech", "text": clause, "tremor": tremor_flag})
            events.append({"type": "pause", "duration": emo_cfg["period_pause"]})
            buf = []
        elif ch == "," and vis_len >= comma_split_min_len:
            clause = "".join(buf).strip()
            events.append({"type": "speech", "text": clause, "tremor": tremor_flag})
            events.append({"type": "pause", "duration": emo_cfg["comma_pause"]})
            buf = []

        i += 1

    tail = "".join(buf).strip()
    if tail:
        if not tail.endswith((".", "!", "?", "…", ";", ",")):
            tail += "."
        events.append({"type": "speech", "text": tail, "tremor": tremor_flag})

    return events


def parse_emotional_script_segments(
    raw_text: str,
    emotion: str = "normal",
    normalize_numbers: bool = True,
) -> List[Dict]:
    """
    Phân tách kịch bản Tiếng Việt thành chuỗi sự kiện âm thanh có kiểm soát nhịp chính xác:
    - `speech`       : Câu thoại ngắn gọn gửi vào OmniVoice (giữ 100% độ bám mẫu VoiceClonePrompt).
    - `pause`        : Khoảng nghỉ chính xác từng mili-giây (không bị AI tự ý cắt mất).
    - `sniffle`      : Tiếng sụt sịt mũi nhẹ khớp màu âm mẫu gốc.
    - `shaky_breath` : Tiếng lấy hơi nghẹn nhẹ trước khi nói.
    """
    sanitized = sanitize_vietnamese_text(
        raw_text,
        normalize_numbers=normalize_numbers,
        preserve_control_tags=True,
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
                sub_ev = _split_text_clauses_by_emotion(chunk, emo_cfg, next_clause_tremor)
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
            raw_events.extend(_split_text_clauses_by_emotion(rem_chunk, emo_cfg, next_clause_tremor))

    # Gộp các câu chỉ chứa duy nhất thẻ `[sigh]` / `[laughter]` (không có chữ) vào câu liền kề
    merged_speech: List[Dict] = []
    for ev in raw_events:
        if ev["type"] == "speech":
            txt = ev["text"].strip()
            # Bỏ qua đoạn rỗng chỉ có dấu câu
            plain_words = re.sub(r"\[[^\[\]]*\]", "", txt)
            plain_words = re.sub(r"[\s.,!?;:…\"'()\-]+", "", plain_words)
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


def clean_reference_transcript(
    raw_transcript: Optional[str],
    audio_duration_sec: float,
    weight_calculator,
) -> Optional[str]:
    """Kiểm tra văn bản phiên âm tự động từ Whisper ASR để canh thời lượng đọc chuẩn."""
    if not raw_transcript:
        return None

    ref_text = raw_transcript.strip()
    for pattern in WHISPER_HALLUCINATION_PATTERNS:
        ref_text = re.sub(pattern, "", ref_text, flags=re.IGNORECASE).strip()

    if not ref_text:
        return None

    dur_s = max(0.5, float(audio_duration_sec))
    ref_weight = float(weight_calculator(ref_text))
    weight_per_sec = ref_weight / dur_s

    if weight_per_sec < 5.5 or weight_per_sec > 35.0:
        target_chars = max(6, int(round(dur_s * 15.5)))
        unit = "Xin chào các bạn. "
        repeats = (target_chars // len(unit)) + 2
        ref_text = (unit * repeats)[:target_chars].strip()

    if not ref_text.endswith((".", "!", "?", "…")):
        ref_text += "."
    return ref_text
