"""
================================================================================
MODULE: timeline_exporter.py (Xuất Thẳng Timeline Premiere Pro / DaVinci & CapCut PC)
ĐÂY LÀ MODULE GÌ:
    Đóng gói toàn bộ câu thoại, phân vai nhân vật và phụ đề của 1 phiên thu thành
    gói Timeline dựng sẵn 1 chạm (0% nhạc nền bản quyền, chỉ chứa giọng nói & phụ đề):
    1. Gói Premiere Pro / DaVinci Resolve / Final Cut Pro 7 (`.XML` chuẩn FCP7 XMEML v5 + `audio/`):
       - Mỗi nhân vật (Speaker) tự động nằm trên 1 Audio Track độc lập (`Track 1: Thanh Lương`,
         `Track 2: Độ Mixi`...) để Editor chỉnh EQ / Compressor riêng từng nhân vật ngay lập tức.
       - Mọi câu thoại đặt sẵn đúng khung thời gian (30 fps, 48kHz PCM_16) khớp 100% với `.SRT`.
    2. Gói Dự Án CapCut PC (`draft_content.json` + `draft_meta_info.json` + `audio/`):
       - Tạo sẵn cấu trúc thư mục Draft chuẩn CapCut Desktop với đơn vị micro-giây (`1e6`),
         tách riêng từng Track âm thanh theo từng nhân vật kèm Track chữ phụ đề khớp sẵn.
================================================================================
"""

import io
import json
import os
import re
import time
import unicodedata
import uuid
import zipfile
from typing import Dict, List, Tuple
from xml.sax.saxutils import escape as xml_escape

from fastapi import HTTPException

from .config import BRAND_NAME, JOBS_DIR, OUTPUT_SAMPLE_RATE
from .text_processor import strip_acting_tags_for_subtitle


def _slug_clean(text: str, max_len: int = 28, fallback: str = "track") -> str:
    cleaned = (text or "").replace("đ", "d").replace("Đ", "D")
    asc = unicodedata.normalize("NFKD", cleaned).encode("ascii", "ignore").decode("ascii")
    slug = re.sub(r"[^a-zA-Z0-9]+", "_", asc).strip("_")[:max_len]
    return slug or fallback


def _collect_timeline_clips(job: Dict) -> Tuple[List[Dict], List[str], float]:
    """Thu thập danh sách clip đã hoàn tất kèm đường dẫn WAV thật, mốc giây và danh sách nhân vật."""
    job_id = str(job.get("job_id") or "")
    job_dir = os.path.join(JOBS_DIR, job_id)
    gap_sec = float((job.get("params") or {}).get("dialogue_gap_sec", 0.38) or 0.38)

    clips: List[Dict] = []
    speakers_order: List[str] = []
    cursor_sec = 0.0

    for item in job.get("items") or []:
        if item.get("status") != "completed":
            continue
        idx = int(item["index"])
        wav_path = os.path.join(job_dir, f"item_{idx:03d}.wav")
        if not os.path.isfile(wav_path):
            continue

        dur_sec = float((item.get("metrics") or {}).get("duration_sec") or 1.0)
        start_sec = float(item["start_sec"]) if isinstance(item.get("start_sec"), (int, float)) else cursor_sec
        end_sec = start_sec + max(0.08, dur_sec)
        cursor_sec = end_sec + gap_sec

        sp_name = (item.get("speaker_label") or item.get("speaker") or job.get("voice_label") or "NhanVat").strip()
        if sp_name not in speakers_order:
            speakers_order.append(sp_name)

        sp_slug = _slug_clean(sp_name, max_len=20, fallback="voice")
        sub_txt = strip_acting_tags_for_subtitle(item.get("line") or "") or (item.get("line") or "").strip()
        rel_filename = f"{idx + 1:03d}_{sp_slug}.wav"

        clips.append(
            {
                "index": idx,
                "speaker": sp_name,
                "speaker_track_idx": speakers_order.index(sp_name),
                "text": sub_txt,
                "wav_path": wav_path,
                "rel_filename": rel_filename,
                "start_sec": round(start_sec, 4),
                "end_sec": round(end_sec, 4),
                "duration_sec": round(max(0.08, dur_sec), 4),
            }
        )

    if not clips:
        raise HTTPException(status_code=400, detail="Chưa có câu thoại hoàn tất để xuất gói Timeline dựng phim.")

    total_dur = max(c["end_sec"] for c in clips)
    return clips, speakers_order, round(total_dur, 4)


def build_premiere_davinci_xml_zip(job: Dict, standard_srt: bytes, short_srt: bytes) -> Tuple[bytes, str]:
    """
    Xuất gói `.ZIP` chứa file Timeline `.XML` chuẩn Final Cut Pro 7 (XMEML v5) tương thích 100% với
    Adobe Premiere Pro, DaVinci Resolve, Vegas Pro kèm thư mục `audio/` tách sẵn Track từng nhân vật.
    """
    clips, speakers, total_dur = _collect_timeline_clips(job)
    fps = 30
    sr = int(OUTPUT_SAMPLE_RATE)
    total_frames = max(fps, int(round(total_dur * fps)) + fps)
    seq_name = f"{BRAND_NAME}_{_slug_clean(job.get('voice_label') or 'Dialogue', 24)}_{str(job['job_id'])[-6:]}"

    tracks_xml_parts: List[str] = []
    for tr_idx, sp_name in enumerate(speakers):
        tr_clips = [c for c in clips if c["speaker"] == sp_name]
        clip_items_xml: List[str] = []
        for c_pos, c in enumerate(tr_clips):
            start_frame = max(0, int(round(c["start_sec"] * fps)))
            dur_frames = max(1, int(round(c["duration_sec"] * fps)))
            end_frame = start_frame + dur_frames
            file_id = f"file_{c['index'] + 1:03d}"
            clip_id = f"clipitem_{tr_idx + 1}_{c_pos + 1}"
            clip_title = xml_escape(f"#{c['index'] + 1} [{sp_name}] {c['text'][:48]}")
            rel_url = xml_escape(f"./audio/{c['rel_filename']}")

            clip_items_xml.append(
                f"""          <clipitem id="{clip_id}">
            <name>{clip_title}</name>
            <duration>{dur_frames}</duration>
            <rate><timebase>{fps}</timebase><ntsc>FALSE</ntsc></rate>
            <start>{start_frame}</start>
            <end>{end_frame}</end>
            <in>0</in>
            <out>{dur_frames}</out>
            <file id="{file_id}">
              <name>{xml_escape(c['rel_filename'])}</name>
              <pathurl>{rel_url}</pathurl>
              <rate><timebase>{fps}</timebase><ntsc>FALSE</ntsc></rate>
              <duration>{dur_frames}</duration>
              <media>
                <audio>
                  <samplecharacteristics>
                    <depth>16</depth>
                    <samplerate>{sr}</samplerate>
                  </samplecharacteristics>
                  <channelcount>1</channelcount>
                </audio>
              </media>
            </file>
            <sourcetrack>
              <mediatype>audio</mediatype>
              <trackindex>1</trackindex>
            </sourcetrack>
          </clipitem>"""
            )

        tracks_xml_parts.append(
            f"""        <track>
          <enabled>TRUE</enabled>
          <locked>FALSE</locked>
          <outputchannelindex>{(tr_idx % 2) + 1}</outputchannelindex>
{chr(10).join(clip_items_xml)}
        </track>"""
        )

    xml_doc = f"""<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE xmeml>
<xmeml version="5">
  <sequence id="{xml_escape(seq_name)}">
    <name>{xml_escape(seq_name)}</name>
    <duration>{total_frames}</duration>
    <rate><timebase>{fps}</timebase><ntsc>FALSE</ntsc></rate>
    <timecode>
      <rate><timebase>{fps}</timebase><ntsc>FALSE</ntsc></rate>
      <string>00:00:00:00</string>
      <frame>0</frame>
      <displayformat>NDF</displayformat>
    </timecode>
    <media>
      <video>
        <format>
          <samplecharacteristics>
            <width>1920</width>
            <height>1080</height>
            <pixelaspectratio>square</pixelaspectratio>
            <rate><timebase>{fps}</timebase><ntsc>FALSE</ntsc></rate>
          </samplecharacteristics>
        </format>
      </video>
      <audio>
        <numOutputChannels>2</numOutputChannels>
        <format>
          <samplecharacteristics>
            <depth>16</depth>
            <samplerate>{sr}</samplerate>
          </samplecharacteristics>
        </format>
{chr(10).join(tracks_xml_parts)}
      </audio>
    </media>
  </sequence>
</xmeml>
"""

    guide_txt = (
        f"HƯỚNG DẪN MỞ TIMELINE TRONG PREMIERE PRO / DAVINCI RESOLVE ({BRAND_NAME})\n"
        "=====================================================================\n"
        "1. Giải nén toàn bộ thư mục ZIP này ra một thư mục trên ổ cứng.\n"
        "2. Trong Premiere Pro: chọn File -> Import -> chọn file 'Timeline_Premiere_DaVinci.xml'.\n"
        "   Trong DaVinci Resolve: chọn File -> Import -> Timeline -> chọn 'Timeline_Premiere_DaVinci.xml'.\n"
        f"3. Mở Sequence '{seq_name}': toàn bộ {len(clips)} câu thoại của {len(speakers)} nhân vật đã nằm sẵn\n"
        "   trên từng Audio Track riêng biệt đúng từng mili-giây!\n"
        "4. Kéo thêm 'PhuDe_Chuan.srt' hoặc 'PhuDe_TikTok_Ngan.srt' vào Track Phụ đề là hoàn tất.\n"
    )

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("Timeline_Premiere_DaVinci.xml", xml_doc.encode("utf-8"))
        zf.writestr("PhuDe_Chuan.srt", standard_srt)
        if short_srt:
            zf.writestr("PhuDe_TikTok_Ngan.srt", short_srt)
        zf.writestr("HUONG_DAN_IMPORT_TIMELINE.txt", guide_txt.encode("utf-8"))
        for c in clips:
            zf.write(c["wav_path"], arcname=f"audio/{c['rel_filename']}")

    return buf.getvalue(), f"{BRAND_NAME}_Timeline_Premiere_DaVinci_{str(job['job_id'])[-6:]}.zip"


def build_capcut_pc_draft_zip(job: Dict, standard_srt: bytes, short_srt: bytes) -> Tuple[bytes, str]:
    """
    Xuất gói Dự Án CapCut PC (`.ZIP` chứa thư mục Draft gồm `draft_content.json`, `draft_meta_info.json`,
    `audio/*.wav` chia riêng từng Track theo nhân vật và Track phụ đề khớp sẵn đơn vị micro-giây).
    """
    clips, speakers, total_dur = _collect_timeline_clips(job)
    draft_folder = f"{BRAND_NAME}_CapCut_{str(job['job_id'])[-6:]}"
    now_us = int(time.time() * 1_000_000)
    total_us = int(round(total_dur * 1_000_000))

    audios_materials: List[Dict] = []
    texts_materials: List[Dict] = []
    speeds_materials: List[Dict] = []

    speaker_segments_map: Dict[str, List[Dict]] = {sp: [] for sp in speakers}
    text_segments: List[Dict] = []

    for c in clips:
        mat_audio_id = str(uuid.uuid4()).upper()
        mat_speed_id = str(uuid.uuid4()).upper()
        mat_text_id = str(uuid.uuid4()).upper()
        seg_audio_id = str(uuid.uuid4()).upper()
        seg_text_id = str(uuid.uuid4()).upper()

        start_us = max(0, int(round(c["start_sec"] * 1_000_000)))
        dur_us = max(80_000, int(round(c["duration_sec"] * 1_000_000)))

        speeds_materials.append(
            {
                "curve_speed": None,
                "id": mat_speed_id,
                "mode": 0,
                "speed": 1.0,
                "type": "speed",
            }
        )
        audios_materials.append(
            {
                "app_id": 0,
                "category_id": "",
                "category_name": "local",
                "check_flag": 1,
                "duration": dur_us,
                "id": mat_audio_id,
                "music_id": "",
                "name": f"{c['index'] + 1:03d} [{c['speaker']}]",
                "path": f"##_draftpath_placeholder_0E685133-18CE-45ED-8CB8-2904A212EC80_##/audio/{c['rel_filename']}",
                "type": "extract_music",
                "wave_points": [],
            }
        )

        content_json_str = json.dumps(
            {
                "styles": [
                    {
                        "fill": {"content": {"render_type": "solid", "solid": {"color": [1.0, 1.0, 1.0]}}},
                        "range": [0, len(c["text"])],
                        "size": 7.0,
                    }
                ],
                "text": c["text"],
            },
            ensure_ascii=False,
        )
        texts_materials.append(
            {
                "id": mat_text_id,
                "content": content_json_str,
                "typesetting": 0,
                "alignment": 1,
                "font_size": 7.0,
                "text_color": "#FFFFFF",
                "type": "subtitle",
            }
        )

        speaker_segments_map[c["speaker"]].append(
            {
                "enable_adjust": True,
                "extra_material_refs": [mat_speed_id],
                "id": seg_audio_id,
                "material_id": mat_audio_id,
                "source_timerange": {"duration": dur_us, "start": 0},
                "target_timerange": {"duration": dur_us, "start": start_us},
                "volume": 1.0,
                "visible": True,
            }
        )
        text_segments.append(
            {
                "id": seg_text_id,
                "material_id": mat_text_id,
                "source_timerange": {"duration": dur_us, "start": 0},
                "target_timerange": {"duration": dur_us, "start": start_us},
                "visible": True,
            }
        )

    tracks: List[Dict] = [
        {
            "attribute": 0,
            "flag": 0,
            "id": str(uuid.uuid4()).upper(),
            "segments": [],
            "type": "video",
        },
        {
            "attribute": 0,
            "flag": 0,
            "id": str(uuid.uuid4()).upper(),
            "segments": text_segments,
            "type": "text",
        },
    ]
    for sp in speakers:
        tracks.append(
            {
                "attribute": 0,
                "flag": 0,
                "id": str(uuid.uuid4()).upper(),
                "name": sp,
                "segments": speaker_segments_map[sp],
                "type": "audio",
            }
        )

    draft_content = {
        "canvas_config": {"height": 1920, "ratio": "9:16", "width": 1080},
        "color_space": 0,
        "duration": total_us,
        "fps": 30.0,
        "id": str(uuid.uuid4()).upper(),
        "materials": {
            "audios": audios_materials,
            "speeds": speeds_materials,
            "texts": texts_materials,
            "videos": [],
        },
        "name": draft_folder,
        "platform": "windows",
        "tracks": tracks,
        "version": 360000,
    }

    draft_meta = {
        "draft_fold_path": "",
        "draft_id": draft_content["id"],
        "draft_name": draft_folder,
        "tm_draft_create": now_us,
        "tm_draft_modified": now_us,
        "tm_duration": total_us,
    }

    guide_txt = (
        f"HƯỚNG DẪN MỞ GÓI DỰ ÁN CAPCUT PC 1 CHẠM ({BRAND_NAME})\n"
        "=============================================================\n"
        f"1. Giải nén thư mục '{draft_folder}' vào thư mục lưu Project của CapCut PC:\n"
        "   (Thường nằm tại: C:\\Users\\<Tên_Máy>\\AppData\\Local\\CapCut\\User Data\\Projects\\com.lveditor.draft)\n"
        f"2. Mở lại CapCut PC -> bấm mở dự án '{draft_folder}':\n"
        f"   - Toàn bộ {len(clips)} câu thoại đã tự động tách thành {len(speakers)} Track âm thanh riêng theo từng Nhân vật!\n"
        "   - Phụ đề tiếng Việt đã xếp sẵn khớp đúng từng câu trên Track Text!\n"
        "3. Ngoài ra trong thư mục cũng đính kèm sẵn 'PhuDe_TikTok_Ngan.srt' (3-5 chữ/dòng) và thư mục 'audio/'\n"
        "   nếu bạn muốn kéo trực tiếp vào một dự án video đang dựng dở.\n"
    )

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr(
            f"{draft_folder}/draft_content.json",
            json.dumps(draft_content, ensure_ascii=False, indent=2).encode("utf-8"),
        )
        zf.writestr(
            f"{draft_folder}/draft_meta_info.json",
            json.dumps(draft_meta, ensure_ascii=False, indent=2).encode("utf-8"),
        )
        zf.writestr(f"{draft_folder}/PhuDe_Chuan.srt", standard_srt)
        if short_srt:
            zf.writestr(f"{draft_folder}/PhuDe_TikTok_Ngan.srt", short_srt)
        zf.writestr(f"{draft_folder}/HUONG_DAN_MO_CAPCUT_PC.txt", guide_txt.encode("utf-8"))
        for c in clips:
            zf.write(c["wav_path"], arcname=f"{draft_folder}/audio/{c['rel_filename']}")

    return buf.getvalue(), f"{draft_folder}_Project.zip"

