"""
================================================================================
MODULE: text_processor.py (Tiền xử lý & Chuẩn hóa Ngôn ngữ Tiếng Việt)
ĐÂY LÀ MODULE GÌ:
    Đảm nhận việc làm sạch kịch bản đầu vào trước khi đưa vào mô hình tổng hợp tiếng nói:
    - Loại bỏ ký tự ẩn (BOM, zero-width) và các thẻ ngoặc vuông không hợp lệ.
    - Ngắt câu thông minh giữa nhiều dòng (tránh lỗi nối dính chữ cuối dòng trên với đầu dòng dưới).
    - Kiểm soát văn bản phiên âm từ Whisper ASR để canh thời lượng đọc chính xác.

HƯỚNG PHÁT TRIỂN TIẾP:
    - Tích hợp từ điển đọc từ viết tắt Tiếng Việt (VD: "TP.HCM" -> "Thành phố Hồ Chí Minh",
      "UBND" -> "Ủy ban nhân dân") hoặc chuẩn hóa ngày tháng, tiền tệ, số đếm.
    - Hỗ trợ tách kịch bản hội thoại đa nhân vật theo cú pháp `Tên_Nhân_Vật: Lời thoại`.
================================================================================
"""

import re
from typing import List, Optional

from .config import VALID_NONVERBAL_TAGS, WHISPER_HALLUCINATION_PATTERNS


# Các từ viết tắt tiếng Anh ngắn phổ biến cần giữ nguyên chữ in hoa
_COMMON_ACRONYMS = {
    "AI", "IT", "MC", "DJ", "OK", "TV", "PC", "PR", "HR", "CEO",
    "VIP", "NPC", "GPU", "CPU", "RAM", "LAN", "USB", "PDF", "API",
}

_VIET_DIACRITIC_UPPER_RE = re.compile(
    r"[ÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬĐÈÉẺẼẸÊỀẾỂỄỆÌÍỈĨỊÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢÙÚỦŨỤƯỪỨỬỮỰỲÝỶỸỴ]"
)


def _normalize_allcaps_vietnamese_words(text: str) -> str:
    """
    Chuyển các từ Tiếng Việt viết IN HOA TOÀN BỘ (VD: 'ĐỖ VĂN KHOA' -> 'Đỗ Văn Khoa')
    để tránh bộ Tokenizer tách thành từng chữ cái rời làm AI đọc đánh vần hoặc lẫn âm lạ.
    """
    def _fix_word(match: re.Match) -> str:
        word = match.group(0)
        if len(word) < 2 or not word.isupper():
            return word
        if word in _COMMON_ACRONYMS:
            return word
        # Nếu có dấu Tiếng Việt hoa (VD: ĐỖ, VĂN) hoặc dài >= 4 ký tự thuần chữ -> viết hoa chữ đầu
        if _VIET_DIACRITIC_UPPER_RE.search(word) or len(word) >= 4:
            return word[0].upper() + word[1:].lower()
        return word

    return re.sub(r"[^\W\d_]+", _fix_word, text, flags=re.UNICODE)


def sanitize_vietnamese_text(raw_text: str) -> str:
    """
    Làm sạch kịch bản người dùng nhập để ngăn chặn mô hình đọc nhầm thẻ rác
    hoặc sinh tạp âm ở cuối câu do thiếu dấu ngắt nghỉ.
    """
    if not raw_text:
        return ""

    # 1. Xóa các ký tự điều khiển vô hình khi copy-paste từ Word/Web
    text = re.sub(r"[\u200b\u200c\u200d\ufeff]", "", raw_text)

    # 2. Chỉ giữ lại đúng 13 thẻ phi ngôn ngữ hợp lệ của OmniVoice, xóa các thẻ cảm xúc giả lập
    def _filter_bracket_tag(match: re.Match) -> str:
        tag = match.group(1).strip().lower()
        if tag in VALID_NONVERBAL_TAGS:
            return f"[{tag}]"
        return " "

    text = re.sub(r"\[([^\[\]]*)\]", _filter_bracket_tag, text)
    text = _normalize_allcaps_vietnamese_words(text)

    # 3. Tách theo từng dòng và chèn dấu chấm kết câu an toàn giữa các dòng
    lines = [ln.strip() for ln in re.split(r"[\r\n]+", text) if ln.strip()]
    if not lines:
        return ""

    end_puncts = (".", "!", "?", "…", ";", ":", ",", "。", "！", "？")
    normalized_lines: List[str] = []
    for ln in lines:
        if not ln.endswith(end_puncts):
            ln = f"{ln}."
        normalized_lines.append(ln)

    merged = " ".join(normalized_lines)
    merged = re.sub(r"\.{2,}", "…", merged)
    merged = re.sub(r"\s+", " ", merged).strip()

    if merged and not merged.endswith((".", "!", "?", "…", "。", "！", "？")):
        merged += "."
    return merged


def clean_reference_transcript(
    raw_transcript: Optional[str],
    audio_duration_sec: float,
    weight_calculator,
) -> Optional[str]:
    """
    Kiểm tra và hiệu chỉnh văn bản phiên âm mẫu giọng từ Whisper ASR:
    - Xóa các câu ảo giác (hallucination) phổ biến cuối video.
    - Ràng buộc tỷ lệ tốc độ đọc (weight/giây) trong ngưỡng tự nhiên Tiếng Việt (5.5 - 35.0)
      để bộ ước lượng thời lượng không sinh thừa giây gây tạp âm cuối file.
    """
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

