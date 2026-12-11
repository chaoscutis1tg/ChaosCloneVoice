"""
================================================================================
MODULE: smart_dialogue.py (Nhận Diện & Chia Vai Nhân Vật Thông Minh Từ Kịch Bản Thô)
ĐÂY LÀ MODULE GÌ:
    Chuyển đổi truyện chữ / kịch bản hội thoại thô (chưa gắn thẻ `[Nhân vật]:`)
    sang định dạng Hội thoại Đa Vai chuẩn của ChaoStudio chỉ trong < 15ms:
    - Tự tách phần Dẫn chuyện (Narrator) và các câu thoại trực tiếp trong ngoặc kép
      (`"..."`, `“...”`, `「...」`) hoặc gạch đầu dòng hội thoại (`- ...`, `– ...`).
    - Tự nhận diện tên nhân vật nói dựa trên cụm dẫn trước/sau lời thoại
      (VD: `Nam mỉm cười nói: "..."`, `"..." - Mai nghẹn ngào đáp`, `Lão Hạc: ...`).
    - Tự suy luận Giới tính / Vai trò (Nam, Nữ, Lão niên/Cổ trang, Dẫn chuyện) để
      ghép tự động vào đúng các nhân vật phù hợp có sẵn trong Kho Giọng của người dùng.
    - Tự suy luận Sắc thái diễn xuất (`vui vẻ`, `tức giận`, `buồn trầm`, `khóc sụt sịt`,
      `thì thầm`, `ngạc nhiên`) từ động từ miêu tả hành động của câu dẫn.
================================================================================
"""

import re
import unicodedata
from typing import Dict, List, Optional, Tuple

_FEMALE_NAME_HINTS = {
    "cô", "chị", "nàng", "bà", "mẹ", "má", "dì", "thím", "mợ", "tiểu thư",
    "công chúa", "hoàng hậu", "mẫu hậu", "nương tử", "thiếp", "em gái", "bạn gái",
    "mai", "lan", "cúc", "trúc", "linh", "ngọc", "hương", "thảo", "trang", "huyền",
    "thu", "hà", "anh thư", "mỵ châu", "âu cơ", "ce thắm", "hòa", "dung", "nhung",
    "vy", "yến", "quỳnh", "nhi", "phương", "thúy", "diệu", "bích", "hạnh", "loan",
}

_MALE_NAME_HINTS = {
    "anh", "chàng", "ông", "lão", "bác", "chú", "cha", "bố", "ba", "thầy",
    "tướng quân", "đại ca", "huynh", "đế", "vua", "hoàng thượng", "công tử",
    "nam", "hùng", "minh", "khôi", "tuấn", "hoàng", "đức", "dũng", "hải", "sơn",
    "tùng", "cường", "thắng", "long", "trọng thủy", "lạc long quân", "triệu đà",
    "adam", "thanh lương", "độ mixi", "quân", "kiệt", "phong", "bách", "vũ", "đạt",
}

_ELDER_OR_HIST_HINTS = {
    "lão", "ông già", "cụ", "trưởng lão", "vua", "tướng", "sứ giả", "chưởng môn",
    "thái sư", "đại thần", "hoàng đế", "tổ sư",
}

_EMOTION_CUES: List[Tuple[str, Tuple[str, ...]]] = [
    ("crying", ("khóc", "nức nở", "nghẹn ngào", "sụt sịt", "rưng rưng", "òa lên", "lệ rơi")),
    ("angry", ("quát", "hét", "gằn giọng", "tức giận", "phẫn nộ", "gầm lên", "nạt", "mắng", "giận dữ")),
    ("whisper", ("thì thầm", "khẽ nói", "nói nhỏ", "rỉ tai", "thầm thì", "hạ giọng")),
    ("happy", ("cười", "reo lên", "vui vẻ", "hào hứng", "phấn khởi", "hớn hở", "mỉm cười")),
    ("sad", ("thở dài", "buồn bã", "trầm giọng", "ngậm ngùi", "chua xót", "u sầu", "lặng lẽ")),
    ("surprised", ("ngạc nhiên", "thảng thốt", "sững sờ", "bất ngờ", "kêu lên", "giật mình")),
]

_EMO_VN_DISPLAY = {
    "normal": "",
    "happy": "vui vẻ",
    "angry": "tức giận",
    "sad": "buồn trầm",
    "crying": "khóc sụt sịt",
    "whisper": "thì thầm",
    "surprised": "ngạc nhiên",
}

_SPEECH_VERBS_RE = (
    r"(?:nói|đáp|hỏi|kêu|gọi|quát|hét|thì thầm|thở dài|cười|khóc|nghẹn ngào|"
    r"lẩm bẩm|lên tiếng|trả lời|bảo|thốt lên|gằn giọng|reo lên|nhắc|thưa|bẩm)"
)

_LEAD_SPEAKER_COLON_RE = re.compile(
    r"^\s*([A-ZÀ-ỸĐ][0-9A-Za-zÀ-ỹĐđ\s]{0,28}?)\s*(?:\(([^()]{1,24})\))?\s*[:：]\s*(.+)$"
)

_LEAD_VERB_QUOTE_RE = re.compile(
    rf"^\s*([A-ZÀ-ỸĐ][^\n\"“”「」]{{0,42}}?)\s+{_SPEECH_VERBS_RE}[^\n\"“”「」:：]{{0,24}}[:：,]?\s*[\"“「](.+?)[\"”」]\s*(.*)$"
)

_QUOTE_TRAIL_SPEAKER_RE = re.compile(
    rf"^\s*[\"“「](.+?)[\"”」]\s*(?:[-–—,]?\s*)([A-ZÀ-ỸĐ][^\n.!?]{{0,36}}?)\s+{_SPEECH_VERBS_RE}\b.*$"
)

_INLINE_QUOTES_RE = re.compile(r"([\"“「])([^\"“”「」]{2,})([\"”」])")


def _norm_low(val: str) -> str:
    return re.sub(r"\s+", " ", unicodedata.normalize("NFC", str(val or "")).strip()).lower()


def _infer_emotion_from_context(context_txt: str, speech_txt: str = "") -> str:
    low_ctx = _norm_low(context_txt)
    for emo_id, keywords in _EMOTION_CUES:
        if any(kw in low_ctx for kw in keywords):
            return emo_id
    s_trim = (speech_txt or "").strip()
    if s_trim.endswith("?!") or s_trim.endswith("!?"):
        return "surprised"
    return "normal"


def _infer_gender_role_hint(speaker_raw: str) -> str:
    low = _norm_low(speaker_raw)
    if not low or low in ("dẫn chuyện", "nguoi dan chuyen", "narrator", "thuyết minh"):
        return "narrator"
    if any(k in low for k in _ELDER_OR_HIST_HINTS):
        return "historical"
    for fh in _FEMALE_NAME_HINTS:
        if re.search(rf"(?<!\w){re.escape(fh)}(?!\w)", low):
            return "female"
    for mh in _MALE_NAME_HINTS:
        if re.search(rf"(?<!\w){re.escape(mh)}(?!\w)", low):
            return "male"
    return "any"


def _clean_extracted_speaker_name(raw_phrase: str) -> str:
    s = re.sub(r"\s+", " ", (raw_phrase or "").strip(" ,.;:-–—\t"))
    # Cắt bỏ các trạng từ mở đầu câu để chỉ giữ chủ ngữ nhân vật
    s = re.sub(
        r"^(?:nghe vậy|thấy thế|lúc này|bỗng|chợt|rồi|sau đó|tức thì|đột nhiên|bất chợt)\s*,?\s*",
        "",
        s,
        flags=re.IGNORECASE,
    ).strip()
    words = s.split()
    if len(words) > 5:
        s = " ".join(words[:4])
    return s[:32].strip()


def _classify_available_voices(profiles: Dict) -> Dict[str, List[str]]:
    buckets: Dict[str, List[str]] = {
        "narrator": [],
        "male": [],
        "female": [],
        "historical": [],
        "all": [],
    }
    for vname, pdata in (profiles or {}).items():
        buckets["all"].append(vname)
        cat = str((pdata or {}).get("category") or "").strip().lower()
        low_v = _norm_low(vname)
        if cat == "narrator" or any(k in low_v for k in ("dẫn chuyện", "thuyết minh", "podcast")):
            buckets["narrator"].append(vname)
        if cat == "female" or any(k in low_v for k in ("nữ", "ngọc", "mai", "thu", "mỵ châu", "âu cơ", "mẫu hậu", "thắm")):
            buckets["female"].append(vname)
        elif cat == "historical" or any(k in low_v for k in ("ông già", "vua", "tướng", "sứ giả", "triệu", "lạc long")):
            buckets["historical"].append(vname)
            buckets["male"].append(vname)
        elif cat == "male" or any(k in low_v for k in ("nam", "adam", "thanh lương", "độ mixi", "minh", "hoàng", "tuấn")):
            buckets["male"].append(vname)

    if not buckets["narrator"] and buckets["all"]:
        buckets["narrator"] = [buckets["all"][0]]
    if not buckets["male"] and buckets["all"]:
        buckets["male"] = list(buckets["all"])
    if not buckets["female"] and buckets["all"]:
        buckets["female"] = list(reversed(buckets["all"]))
    return buckets


def auto_cast_raw_story_to_dialogue(
    raw_text: str,
    available_profiles: Dict,
    default_narrator: Optional[str] = None,
) -> Dict:
    """
    Phân tích văn bản truyện / hội thoại thô và trả về kịch bản Đa Vai `[Nhân vật | cảm xúc]: Lời thoại`
    gắn sẵn các giọng có thực trong Kho Giọng được cấp phép của người dùng.
    """
    cleaned_input = (raw_text or "").replace("\r\n", "\n").replace("\r", "\n").strip()
    if not cleaned_input:
        return {
            "dialogue_text": "",
            "formatted_script": "",
            "cast_map": {},
            "speaker_count": 0,
            "characters": [],
            "line_count": 0,
        }

    buckets = _classify_available_voices(available_profiles)
    all_voices = buckets["all"]
    if not all_voices:
        return {
            "dialogue_text": cleaned_input,
            "formatted_script": cleaned_input,
            "cast_map": {},
            "speaker_count": 0,
            "characters": [],
            "line_count": 0,
        }

    narrator_voice = (
        default_narrator
        if (default_narrator and default_narrator in available_profiles)
        else buckets["narrator"][0]
    )

    char_voice_map: Dict[str, Dict] = {}
    used_dialogue_voices: List[str] = []

    def _assign_voice_for_character(char_label: str) -> str:
        norm_key = _norm_low(char_label)
        if not norm_key or norm_key in ("dẫn chuyện", "narrator", "thuyết minh"):
            return narrator_voice

        # Nếu tên trong truyện trùng khớp trực tiếp với tên giọng trong Kho Giọng
        for vn in all_voices:
            if _norm_low(vn) == norm_key or norm_key in _norm_low(vn):
                char_voice_map.setdefault(
                    norm_key,
                    {"character": char_label, "voice": vn, "role_hint": "matched", "lines": 0},
                )
                return vn

        if norm_key in char_voice_map:
            return char_voice_map[norm_key]["voice"]

        hint = _infer_gender_role_hint(char_label)
        pool = (
            buckets["female"]
            if hint == "female"
            else buckets["historical"]
            if (hint == "historical" and buckets["historical"])
            else buckets["male"]
            if hint == "male"
            else [v for v in all_voices if v != narrator_voice] or all_voices
        )
        # Ưu tiên chọn giọng chưa cấp cho nhân vật khác và khác giọng Dẫn chuyện
        candidates = [v for v in pool if v not in used_dialogue_voices and v != narrator_voice]
        if not candidates:
            candidates = [v for v in pool if v not in used_dialogue_voices] or [v for v in pool if v != narrator_voice] or pool
        chosen = candidates[len(used_dialogue_voices) % len(candidates)]
        used_dialogue_voices.append(chosen)
        char_voice_map[norm_key] = {
            "character": char_label,
            "voice": chosen,
            "role_hint": hint,
            "lines": 0,
        }
        return chosen

    def _format_tagged_line(voice_name: str, emo: str, text_body: str, char_norm_key: str = "") -> str:
        body = re.sub(r"\s+", " ", (text_body or "").strip())
        if not body:
            return ""
        if char_norm_key and char_norm_key in char_voice_map:
            char_voice_map[char_norm_key]["lines"] += 1
        emo_vn = _EMO_VN_DISPLAY.get(emo, "")
        tag = f"[{voice_name} | {emo_vn}]" if emo_vn else f"[{voice_name}]"
        return f"{tag}: {body}"

    output_lines: List[str] = []
    dash_turn_idx = 0
    last_named_speaker_label = ""

    raw_paragraphs = [ln.strip() for ln in cleaned_input.split("\n") if ln.strip()]
    for raw_ln in raw_paragraphs:
        # Giữ nguyên dòng đã có sẵn thẻ [Nhân vật]: hợp lệ
        if re.match(r"^\[[^\[\]]{1,60}\]\s*[:：]", raw_ln):
            output_lines.append(raw_ln)
            continue

        # Trường hợp 1: Dòng gạch đầu dòng hội thoại (- Lời thoại... / – Lời thoại...)
        m_dash = re.match(r"^[-–—]\s*(.+)$", raw_ln)
        if m_dash:
            body_dash = m_dash.group(1).strip()
            # Kiểm tra nếu cuối câu gạch đầu dòng có "- Nam quát."
            m_tail = re.match(rf"^(.+?)\s*[-–—]\s*([A-ZÀ-ỸĐ][^\n.!?]{{0,30}}?)\s+{_SPEECH_VERBS_RE}\b(.*)$", body_dash)
            if m_tail:
                sp_raw = _clean_extracted_speaker_name(m_tail.group(2))
                emo = _infer_emotion_from_context(m_tail.group(2) + " " + m_tail.group(3), m_tail.group(1))
                v_assigned = _assign_voice_for_character(sp_raw)
                last_named_speaker_label = sp_raw
                output_lines.append(_format_tagged_line(v_assigned, emo, m_tail.group(1).strip(" \"“”"), _norm_low(sp_raw)))
            else:
                # Luân phiên đối thoại Nhân vật A <-> Nhân vật B
                slot_name = f"Nhân vật {(dash_turn_idx % 2) + 1}"
                dash_turn_idx += 1
                emo = _infer_emotion_from_context("", body_dash)
                v_assigned = _assign_voice_for_character(slot_name)
                output_lines.append(_format_tagged_line(v_assigned, emo, body_dash.strip(" \"“”"), _norm_low(slot_name)))
            continue

        # Trường hợp 2: "Lời thoại..." - Nhân vật nói
        m_qt = _QUOTE_TRAIL_SPEAKER_RE.match(raw_ln)
        if m_qt:
            sp_raw = _clean_extracted_speaker_name(m_qt.group(2))
            emo = _infer_emotion_from_context(raw_ln, m_qt.group(1))
            v_assigned = _assign_voice_for_character(sp_raw)
            last_named_speaker_label = sp_raw
            output_lines.append(_format_tagged_line(v_assigned, emo, m_qt.group(1), _norm_low(sp_raw)))
            continue

        # Trường hợp 3: Nhân vật mỉm cười nói: "Lời thoại..."
        m_lv = _LEAD_VERB_QUOTE_RE.match(raw_ln)
        if m_lv:
            lead_clause = m_lv.group(1).strip()
            sp_raw = _clean_extracted_speaker_name(lead_clause)
            emo = _infer_emotion_from_context(raw_ln, m_lv.group(2))
            v_assigned = _assign_voice_for_character(sp_raw)
            last_named_speaker_label = sp_raw
            output_lines.append(_format_tagged_line(v_assigned, emo, m_lv.group(2), _norm_low(sp_raw)))
            rem_tail = (m_lv.group(3) or "").strip(" .,;-–—")
            if len(rem_tail) >= 6:
                output_lines.append(_format_tagged_line(narrator_voice, "normal", m_lv.group(3).strip()))
            continue

        # Trường hợp 4: Tên Nhân Vật (cảm xúc): Lời thoại
        m_col = _LEAD_SPEAKER_COLON_RE.match(raw_ln)
        if m_col and len(m_col.group(1).split()) <= 4:
            sp_raw = _clean_extracted_speaker_name(m_col.group(1))
            emo = _infer_emotion_from_context(m_col.group(2) or "", m_col.group(3))
            v_assigned = _assign_voice_for_character(sp_raw)
            last_named_speaker_label = sp_raw
            output_lines.append(_format_tagged_line(v_assigned, emo, m_col.group(3).strip(" \"“”"), _norm_low(sp_raw)))
            continue

        # Trường hợp 5: Đoạn văn pha trộn cả Dẫn chuyện lẫn câu thoại trong ngoặc kép "..."
        if _INLINE_QUOTES_RE.search(raw_ln):
            pos = 0
            for qm in _INLINE_QUOTES_RE.finditer(raw_ln):
                before_txt = raw_ln[pos : qm.start()].strip(" ,:-–—")
                quote_body = qm.group(2).strip()
                inferred_sp = ""
                if before_txt:
                    # Thử tìm danh từ nhân vật ngay trước động từ nói ở cuối đoạn dẫn
                    m_ctx_sp = re.search(
                        rf"([A-ZÀ-ỸĐ][0-9A-Za-zÀ-ỹĐđ\s]{{0,24}}?)\s+[^\n.!?]{{0,18}}?{_SPEECH_VERBS_RE}[^.!?]*$",
                        raw_ln[pos : qm.start()],
                    )
                    if m_ctx_sp:
                        inferred_sp = _clean_extracted_speaker_name(m_ctx_sp.group(1))
                    output_lines.append(_format_tagged_line(narrator_voice, "normal", before_txt))

                target_char = inferred_sp or last_named_speaker_label or "Nhân vật 1"
                if inferred_sp:
                    last_named_speaker_label = inferred_sp
                emo = _infer_emotion_from_context(before_txt, quote_body)
                v_assigned = _assign_voice_for_character(target_char)
                output_lines.append(_format_tagged_line(v_assigned, emo, quote_body, _norm_low(target_char)))
                pos = qm.end()

            after_txt = raw_ln[pos:].strip(" ,:-–—")
            if len(after_txt) >= 4:
                output_lines.append(_format_tagged_line(narrator_voice, "normal", after_txt))
            continue

        # Trường hợp 6: Câu dẫn chuyện thuần túy
        char_voice_map.setdefault(
            "__narrator__",
            {"character": "Người dẫn chuyện", "voice": narrator_voice, "role_hint": "narrator", "lines": 0},
        )
        char_voice_map["__narrator__"]["lines"] += 1
        output_lines.append(_format_tagged_line(narrator_voice, "normal", raw_ln))

    final_lines = [ln for ln in output_lines if ln]
    characters_summary = list(char_voice_map.values())
    cast_map = {c["character"]: c["voice"] for c in characters_summary}
    distinct_voices = {c["voice"] for c in characters_summary}
    formatted_str = "\n".join(final_lines)
    return {
        "dialogue_text": formatted_str,
        "formatted_script": formatted_str,
        "cast_map": cast_map,
        "speaker_count": len(distinct_voices),
        "characters": characters_summary,
        "narrator_voice": narrator_voice,
        "line_count": len(final_lines),
    }
