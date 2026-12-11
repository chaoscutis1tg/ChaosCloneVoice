"""
================================================================================
MODULE: script_importer.py (Nhập Kịch Bản Word .DOCX / Excel .XLSX & Lưu Nháp Dự Án)
ĐÂY LÀ MODULE GÌ:
    1. Đọc trực tiếp file kịch bản `.DOCX` (Microsoft Word), `.XLSX` (Microsoft Excel),
       `.CSV` / `.TSV` / `.TXT` hoàn toàn bằng thư viện chuẩn Python (`zipfile` + `xml`),
       KHÔNG cần cài thêm bất kỳ thư viện phụ nào (tương thích 100% với Tự động cập nhật).
    2. Tự động nhận diện bảng phân vai (`Nhân vật | Cảm xúc | Lời thoại` hoặc `Vai: Thoại`)
       để chuyển thẳng thành kịch bản Hội Thoại Đa Vai hoặc Hàng Loạt sạch sẽ.
    3. Quản lý Kho Bản Nháp Kịch Bản (`samples/.studio_drafts.json`) giúp người dùng lưu
       nhiều dự án đang dựng dở và mở lại đúng kịch bản + nhân vật + thông số bất kỳ lúc nào.
================================================================================
"""

import csv
import io
import json
import os
import re
import threading
import time
import unicodedata
import uuid
import xml.etree.ElementTree as ET
import zipfile
from typing import Dict, List, Optional, Tuple

from fastapi import HTTPException

from .config import STUDIO_DRAFTS_FILE

_DRAFT_LOCK = threading.RLock()

_SPEAKER_HEADER_ALIASES = {
    "nhân vật",
    "nhan vat",
    "vai",
    "vai diễn",
    "giọng",
    "giong",
    "người nói",
    "speaker",
    "character",
    "voice",
    "role",
}

_EMOTION_HEADER_ALIASES = {
    "cảm xúc",
    "cam xuc",
    "sắc thái",
    "sac thai",
    "biểu cảm",
    "emotion",
    "mood",
    "tone",
}

_TEXT_HEADER_ALIASES = {
    "lời thoại",
    "loi thoai",
    "thoại",
    "thoai",
    "nội dung",
    "noi dung",
    "kịch bản",
    "kich ban",
    "câu thoại",
    "dialogue",
    "script",
    "text",
    "content",
    "line",
}

_EMOTION_VN_NORMALIZE = {
    "normal": "",
    "bình thường": "",
    "binh thuong": "",
    "happy": "vui vẻ",
    "vui": "vui vẻ",
    "vui vẻ": "vui vẻ",
    "hào hứng": "vui vẻ",
    "angry": "tức giận",
    "giận": "tức giận",
    "tức giận": "tức giận",
    "sad": "buồn trầm",
    "buồn": "buồn trầm",
    "buồn trầm": "buồn trầm",
    "crying": "khóc sụt sịt",
    "khóc": "khóc sụt sịt",
    "nghẹn ngào": "khóc sụt sịt",
    "surprised": "ngạc nhiên",
    "ngạc nhiên": "ngạc nhiên",
    "whisper": "thì thầm",
    "thì thầm": "thì thầm",
}


def _norm(s: str) -> str:
    return re.sub(r"\s+", " ", unicodedata.normalize("NFC", str(s or "")).strip())


def _excel_col_to_index(cell_ref: str) -> int:
    letters = "".join(ch for ch in (cell_ref or "") if ch.isalpha()).upper()
    idx = 0
    for ch in letters:
        idx = idx * 26 + (ord(ch) - ord("A") + 1)
    return max(0, idx - 1)


def _extract_rows_from_xlsx_bytes(raw_bytes: bytes) -> List[List[str]]:
    try:
        zf = zipfile.ZipFile(io.BytesIO(raw_bytes), "r")
    except zipfile.BadZipFile:
        raise HTTPException(status_code=400, detail="Tệp Excel .XLSX không hợp lệ hoặc bị hỏng.")

    with zf:
        namelist = set(zf.namelist())
        shared_strings: List[str] = []
        if "xl/sharedStrings.xml" in namelist:
            root_ss = ET.fromstring(zf.read("xl/sharedStrings.xml"))
            for si in root_ss.iter():
                if si.tag.endswith("}si") or si.tag == "si":
                    parts = [
                        (node.text or "")
                        for node in si.iter()
                        if (node.tag.endswith("}t") or node.tag == "t")
                    ]
                    shared_strings.append("".join(parts))

        sheet_candidates = sorted(
            n for n in namelist if n.startswith("xl/worksheets/sheet") and n.endswith(".xml")
        )
        if not sheet_candidates:
            raise HTTPException(status_code=400, detail="Không tìm thấy trang tính nào trong tệp .XLSX.")

        root_ws = ET.fromstring(zf.read(sheet_candidates[0]))
        rows_out: List[List[str]] = []
        for row_el in root_ws.iter():
            if not (row_el.tag.endswith("}row") or row_el.tag == "row"):
                continue
            row_cells: Dict[int, str] = {}
            max_col = -1
            next_seq_col = 0
            for c_el in list(row_el):
                if not (c_el.tag.endswith("}c") or c_el.tag == "c"):
                    continue
                ref = c_el.attrib.get("r", "")
                col_idx = _excel_col_to_index(ref) if ref else next_seq_col
                next_seq_col = col_idx + 1
                c_type = c_el.attrib.get("t", "")

                val_str = ""
                if c_type == "inlineStr":
                    val_str = "".join(
                        (t_el.text or "")
                        for t_el in c_el.iter()
                        if (t_el.tag.endswith("}t") or t_el.tag == "t")
                    )
                else:
                    v_node = next(
                        (ch for ch in list(c_el) if ch.tag.endswith("}v") or ch.tag == "v"),
                        None,
                    )
                    raw_v = (v_node.text or "").strip() if v_node is not None else ""
                    if c_type == "s" and raw_v.isdigit():
                        s_idx = int(raw_v)
                        if 0 <= s_idx < len(shared_strings):
                            val_str = shared_strings[s_idx]
                    else:
                        val_str = raw_v

                clean_v = _norm(val_str)
                if clean_v:
                    row_cells[col_idx] = clean_v
                    max_col = max(max_col, col_idx)

            if max_col >= 0:
                rows_out.append([row_cells.get(i, "") for i in range(max_col + 1)])
        return rows_out


def _extract_blocks_from_docx_bytes(raw_bytes: bytes) -> Tuple[List[List[str]], List[str]]:
    """Trích xuất cả bảng phân vai (nếu có) và các đoạn văn bản từ file Microsoft Word `.DOCX`."""
    try:
        zf = zipfile.ZipFile(io.BytesIO(raw_bytes), "r")
    except zipfile.BadZipFile:
        raise HTTPException(status_code=400, detail="Tệp Word .DOCX không hợp lệ hoặc bị hỏng.")

    with zf:
        if "word/document.xml" not in zf.namelist():
            raise HTTPException(status_code=400, detail="Tệp .DOCX không chứa nội dung văn bản hợp lệ.")
        root = ET.fromstring(zf.read("word/document.xml"))

    body = next((ch for ch in list(root) if ch.tag.endswith("}body") or ch.tag == "body"), root)
    table_rows: List[List[str]] = []
    paragraphs: List[str] = []

    def _text_of_p(p_node) -> str:
        chunks: List[str] = []
        for sub in p_node.iter():
            tag = sub.tag.split("}")[-1]
            if tag == "t" and sub.text:
                chunks.append(sub.text)
            elif tag == "tab":
                chunks.append("\t")
            elif tag in ("br", "cr"):
                chunks.append("\n")
        return "".join(chunks)

    for child in list(body):
        tag = child.tag.split("}")[-1]
        if tag == "p":
            txt = _text_of_p(child)
            for sub_ln in txt.splitlines():
                clean_ln = _norm(sub_ln)
                if clean_ln:
                    paragraphs.append(clean_ln)
        elif tag == "tbl":
            for tr in list(child):
                if tr.tag.split("}")[-1] != "tr":
                    continue
                cells: List[str] = []
                for tc in list(tr):
                    if tc.tag.split("}")[-1] != "tc":
                        continue
                    cell_lines = [
                        _norm(_text_of_p(p))
                        for p in list(tc)
                        if p.tag.split("}")[-1] == "p"
                    ]
                    cells.append(" ".join(x for x in cell_lines if x))
                if any(cells):
                    table_rows.append(cells)

    return table_rows, paragraphs


def _extract_rows_from_csv_bytes(raw_bytes: bytes) -> List[List[str]]:
    decoded = ""
    for enc in ("utf-8-sig", "utf-8", "utf-16", "cp1258", "latin-1"):
        try:
            decoded = raw_bytes.decode(enc)
            break
        except Exception:
            continue
    if not decoded.strip():
        return []
    sample = decoded[:4096]
    delim = ","
    if sample.count("\t") > sample.count(","):
        delim = "\t"
    elif sample.count(";") > sample.count(","):
        delim = ";"
    reader = csv.reader(io.StringIO(decoded), delimiter=delim)
    rows: List[List[str]] = []
    for r in reader:
        cleaned = [_norm(c) for c in r]
        if any(cleaned):
            rows.append(cleaned)
    return rows


def _convert_tabular_rows_to_script(
    rows: List[List[str]],
    known_profiles: Optional[List[str]] = None,
) -> Tuple[List[str], List[str]]:
    """Chuyển bảng dữ liệu (Excel / CSV / Bảng Word) thành danh sách dòng thoại chuẩn ChaoStudio."""
    if not rows:
        return [], []

    sp_col = -1
    emo_col = -1
    txt_col = -1
    start_row = 0

    first_low = [c.lower().strip(" :#*") for c in rows[0]]
    for idx, cell in enumerate(first_low):
        if sp_col < 0 and cell in _SPEAKER_HEADER_ALIASES:
            sp_col = idx
        elif emo_col < 0 and cell in _EMOTION_HEADER_ALIASES:
            emo_col = idx
        elif txt_col < 0 and cell in _TEXT_HEADER_ALIASES:
            txt_col = idx

    if txt_col >= 0 or sp_col >= 0:
        start_row = 1
        if txt_col < 0:
            # Chọn cột có độ dài trung bình lớn nhất làm cột lời thoại
            col_count = max(len(r) for r in rows)
            candidates = [i for i in range(col_count) if i not in (sp_col, emo_col)]
            if candidates:
                txt_col = max(
                    candidates,
                    key=lambda ci: sum(len(r[ci]) if ci < len(r) else 0 for r in rows[1:20]),
                )
            else:
                txt_col = 0
    else:
        # Tự đoán cột nếu bảng không có dòng tiêu đề
        col_count = max(len(r) for r in rows[:20])
        if col_count == 1:
            txt_col = 0
        else:
            avg_lens = [
                sum(len(r[ci]) if ci < len(r) else 0 for r in rows[:20]) / max(1, len(rows[:20]))
                for ci in range(col_count)
            ]
            txt_col = max(range(col_count), key=lambda ci: avg_lens[ci])
            # Bỏ qua cột STT toàn số ở cột 0
            non_num_short = [
                ci
                for ci in range(col_count)
                if ci != txt_col
                and 1.5 <= avg_lens[ci] <= 32
                and not all((r[ci].isdigit() if ci < len(r) and r[ci] else True) for r in rows[:10])
            ]
            if non_num_short:
                sp_col = non_num_short[0]

    known_map = {
        _norm(k).lower(): k for k in (known_profiles or []) if _norm(k)
    }

    lines_out: List[str] = []
    detected_speakers: List[str] = []

    for r in rows[start_row:]:
        raw_txt = r[txt_col].strip() if 0 <= txt_col < len(r) else ""
        if not raw_txt:
            continue
        speaker = r[sp_col].strip() if 0 <= sp_col < len(r) else ""
        emo_raw = r[emo_col].strip().lower() if 0 <= emo_col < len(r) else ""

        if speaker:
            speaker = known_map.get(speaker.lower(), speaker)
            if speaker not in detected_speakers:
                detected_speakers.append(speaker)
            emo_vn = _EMOTION_VN_NORMALIZE.get(emo_raw, emo_raw if emo_raw in _EMOTION_VN_NORMALIZE.values() else "")
            tag = f"[{speaker} | {emo_vn}]" if emo_vn else f"[{speaker}]"
            lines_out.append(f"{tag}: {raw_txt}")
        else:
            lines_out.append(raw_txt)

    return lines_out, detected_speakers


def parse_document_to_studio_script(
    filename: str,
    raw_bytes: bytes,
    known_profiles: Optional[List[str]] = None,
) -> Dict:
    """Nhập file `.DOCX`, `.XLSX`, `.CSV`, `.SRT`, `.TXT` và trả về kịch bản sạch + chế độ gợi ý."""
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Tệp kịch bản tải lên đang trống.")

    ext = os.path.splitext(filename or "")[1].lower()
    known_map = {_norm(k).lower(): k for k in (known_profiles or []) if _norm(k)}
    lines_out: List[str] = []
    detected_speakers: List[str] = []

    if ext == ".xlsx":
        rows = _extract_rows_from_xlsx_bytes(raw_bytes)
        lines_out, detected_speakers = _convert_tabular_rows_to_script(rows, known_profiles)
    elif ext == ".docx":
        tbl_rows, paras = _extract_blocks_from_docx_bytes(raw_bytes)
        if tbl_rows:
            tbl_lines, tbl_sp = _convert_tabular_rows_to_script(tbl_rows, known_profiles)
            lines_out.extend(tbl_lines)
            for s in tbl_sp:
                if s not in detected_speakers:
                    detected_speakers.append(s)
        colon_role_re = re.compile(r"^([A-Za-zÀ-ỹ0-9 _\-]{2,36})\s*[:：]\s*(.+)$")
        bracket_role_re = re.compile(r"^\s*\[([^[\]|]+)(?:\|[^[\]]+)?\]\s*[:：]\s*(.+)$")
        for p in paras:
            mb = bracket_role_re.match(p)
            if mb:
                sp_name = _norm(mb.group(1))
                if sp_name and sp_name not in detected_speakers:
                    detected_speakers.append(sp_name)
                lines_out.append(p)
                continue
            mc = colon_role_re.match(p)
            if mc and mc.group(1).strip().lower() in known_map:
                sp_exact = known_map[mc.group(1).strip().lower()]
                if sp_exact not in detected_speakers:
                    detected_speakers.append(sp_exact)
                lines_out.append(f"[{sp_exact}]: {mc.group(2).strip()}")
            else:
                lines_out.append(p)
    elif ext in (".csv", ".tsv"):
        rows = _extract_rows_from_csv_bytes(raw_bytes)
        lines_out, detected_speakers = _convert_tabular_rows_to_script(rows, known_profiles)
    else:
        text_plain = ""
        for enc in ("utf-8-sig", "utf-8", "utf-16", "cp1258"):
            try:
                text_plain = raw_bytes.decode(enc)
                break
            except Exception:
                continue
        if not text_plain.strip():
            raise HTTPException(
                status_code=400,
                detail="Không đọc được nội dung tệp. Hỗ trợ các định dạng .DOCX, .XLSX, .CSV, .SRT và .TXT.",
            )
        if "-->" in text_plain and re.search(r"\d{1,2}:\d{2}:\d{2}", text_plain):
            return {
                "script_text": text_plain.strip(),
                "suggested_mode": "srt",
                "line_count": len(re.findall(r"-->", text_plain)),
                "detected_speakers": [],
                "source_filename": filename,
            }
        lines_out = [_norm(ln) for ln in text_plain.splitlines() if _norm(ln)]

    if not lines_out:
        raise HTTPException(status_code=400, detail="Không tìm thấy dòng lời thoại nào trong tệp vừa chọn.")

    joined_script = "\n".join(lines_out)
    has_roles = bool(detected_speakers) or bool(re.search(r"^\s*\[[^[\]]+\]\s*[:：]", joined_script, flags=re.M))
    suggested_mode = "dialogue" if has_roles else ("batch" if len(lines_out) > 1 else "single")

    return {
        "script_text": joined_script,
        "suggested_mode": suggested_mode,
        "line_count": len(lines_out),
        "detected_speakers": detected_speakers,
        "source_filename": filename,
    }


# ------------------------------------------------------------------------------
# QUẢN LÝ KHO BẢN NHÁP DỰ ÁN KỊCH BẢN (STUDIO DRAFT PROJECTS)
# ------------------------------------------------------------------------------

def _load_drafts_unlocked() -> List[Dict]:
    if os.path.isfile(STUDIO_DRAFTS_FILE):
        try:
            with open(STUDIO_DRAFTS_FILE, "r", encoding="utf-8") as f:
                data = json.load(f)
            if isinstance(data, list):
                return [x for x in data if isinstance(x, dict)]
        except Exception:
            pass
    return []


def _save_drafts_unlocked(items: List[Dict]) -> None:
    os.makedirs(os.path.dirname(STUDIO_DRAFTS_FILE), exist_ok=True)
    tmp = f"{STUDIO_DRAFTS_FILE}.tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(items, f, ensure_ascii=False, indent=2)
    os.replace(tmp, STUDIO_DRAFTS_FILE)


def list_studio_drafts() -> List[Dict]:
    with _DRAFT_LOCK:
        return _load_drafts_unlocked()


def save_studio_draft(
    title: str,
    script_text: str,
    script_mode: str = "single",
    selected_profile: str = "",
    selected_emotion: str = "normal",
    speed: float = 1.0,
    voice_fx: str = "clean",
    draft_id: Optional[str] = None,
) -> Dict:
    clean_text = str(script_text or "").strip()
    if not clean_text:
        raise HTTPException(status_code=400, detail="Kịch bản đang trống, chưa có nội dung để lưu nháp.")

    first_line_preview = _norm(clean_text.splitlines()[0])[:48]
    clean_title = _norm(title)[:70] or f"Nháp: {first_line_preview}"
    now_ts = int(time.time())
    did = (draft_id or "").strip() or f"draft_{uuid.uuid4().hex[:10]}"

    line_cnt = len([ln for ln in clean_text.splitlines() if ln.strip()])
    entry = {
        "id": did,
        "title": clean_title,
        "script_text": clean_text,
        "script_mode": script_mode if script_mode in ("single", "batch", "dialogue", "srt") else "single",
        "selected_profile": str(selected_profile or ""),
        "selected_emotion": str(selected_emotion or "normal"),
        "speed": round(float(speed or 1.0), 2),
        "voice_fx": str(voice_fx or "clean"),
        "line_count": line_cnt,
        "char_count": len(clean_text),
        "updated_at": now_ts,
        "updated_date_vn": time.strftime("%d/%m/%Y %H:%M", time.localtime(now_ts)),
    }

    with _DRAFT_LOCK:
        existing = _load_drafts_unlocked()
        others = [x for x in existing if str(x.get("id")) != did]
        updated = [entry] + others[:49]
        _save_drafts_unlocked(updated)
    return entry


def delete_studio_draft(draft_id: str) -> List[Dict]:
    clean_id = (draft_id or "").strip()
    with _DRAFT_LOCK:
        existing = _load_drafts_unlocked()
        next_list = [x for x in existing if str(x.get("id")) != clean_id]
        _save_drafts_unlocked(next_list)
    return next_list

