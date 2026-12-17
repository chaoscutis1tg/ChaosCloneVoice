"""
================================================================================
MODULE: job_manager.py (Điều phối Chạy Ngầm, Hội Thoại Đa Vai, Master Audio & SRT)
ĐÂY LÀ MODULE GÌ:
    Đảm bảo mọi tác vụ tổng hợp giọng nói (Gộp 1 file, Tách dòng hàng loạt và
    Kịch bản Hội thoại Đa Nhân Vật) chạy độc lập trên luồng nền bền vững (`samples/.jobs/`):
    - Tự động chuyển đổi giọng nhân vật & sắc thái riêng trên từng dòng thoại.
    - Tự động ghép nối toàn bộ các câu hoàn tất thành 1 file `master_full.wav` với
      nhịp nghỉ đối thoại tự nhiên và sinh file phụ đề chuẩn phim `subtitles.srt`
      khớp chính xác từng mili-giây.
    - Hỗ trợ xuất cả `.WAV` (16-bit PCM) lẫn `.MP3`, đóng gói `.ZIP` kèm Master + `.SRT`,
      và lưu trữ Ngăn Lịch sử 20 phiên tạo giọng gần nhất để mở lại bất cứ lúc nào.
================================================================================
"""

import hashlib
import hmac
import io
import json
import os
import queue
import re
import shutil
import threading
import time
import unicodedata
import urllib.request
import uuid
import zipfile
from typing import Dict, List, Optional, Tuple

import numpy as np
import soundfile as sf
from fastapi import HTTPException

from .audio_analyzer import analyze_audio_signal
from .audio_dsp import (
    encode_audio_bytes,
    load_mono_waveform,
    synthesize_natural_inhale,
    synthesize_studio_room_tone,
    time_stretch_speech_wsola,
    trim_clause_edges,
    write_tagged_wav_file,
)
from .config import (
    BRAND_NAME,
    DEFAULT_APP_PORT,
    DEFAULT_SAMPLE_RATE,
    EMOTION_PROFILES,
    EXPORTS_DIR,
    JOBS_DIR,
    MAX_SCRIPT_CHARS,
    MAX_SCRIPT_LINES,
    MAX_STORED_JOBS,
    OUTPUT_PEAK_LIMIT,
    OUTPUT_SAMPLE_RATE,
    SAMPLES_DIR,
    STUDIO_ROOM_TONE_DBFS,
    SUPPORTED_LANGUAGES,
    TARGET_LUFS,
)
from .engine import JobCancelledException, voice_engine
from .licensing import filter_profiles_by_license, get_license_status, is_voice_permitted_by_license
from .text_processor import (
    is_srt_formatted_text,
    parse_dialogue_line,
    parse_srt_subtitles,
    split_long_story_into_chunks,
    strip_acting_tags_for_subtitle,
)


def _ascii_slug(text: str, max_len: int = 36, fallback: str = "voice") -> str:
    cleaned = re.sub(r"\[[^\[\]]*\]", " ", text or "")
    cleaned = cleaned.replace("đ", "d").replace("Đ", "D")
    ascii_str = unicodedata.normalize("NFKD", cleaned).encode("ascii", "ignore").decode("ascii")
    slug = re.sub(r"[^a-zA-Z0-9]+", "_", ascii_str).strip("_").lower()[:max_len]
    return slug or fallback


def _format_srt_timestamp(seconds: float) -> str:
    total_ms = max(0, int(round(float(seconds) * 1000.0)))
    hh = total_ms // 3_600_000
    rem = total_ms % 3_600_000
    mm = rem // 60_000
    rem %= 60_000
    ss = rem // 1000
    ms = rem % 1000
    return f"{hh:02d}:{mm:02d}:{ss:02d},{ms:03d}"


def _split_sentence_into_short_caption_phrases(text: str, max_words: int = 4) -> List[str]:
    """Chia câu thoại thành các nhịp chữ ngắn 3–5 từ tự nhiên cho phụ đề dọc TikTok / Reels / Shorts."""
    cleaned = re.sub(r"\[[^\[\]]{1,40}\]", " ", str(text or ""))
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    if not cleaned:
        return []

    max_w = max(2, min(8, int(max_words or 4)))
    # Hỗ trợ câu tiếng Trung / tiếng Nhật không có khoảng trắng giữa các chữ (chia nhịp 8–10 ký tự)
    cjk_count = len(re.findall(r"[\u3040-\u30ff\u3400-\u9fff]", cleaned))
    if cjk_count >= 6 and " " not in cleaned:
        cjk_clauses = [c.strip() for c in re.split(r"(?<=[，、。！？；,;.\?!…])", cleaned) if c.strip()]
        cjk_phrases: List[str] = []
        chunk_sz = max_w * 2 + 1
        for cl in cjk_clauses:
            if len(cl) <= chunk_sz + 2:
                cjk_phrases.append(cl)
            else:
                for p_i in range(0, len(cl), chunk_sz):
                    cjk_phrases.append(cl[p_i : p_i + chunk_sz])
        return cjk_phrases

    # Ưu tiên tách tại dấu phẩy, chấm phẩy, gạch ngang, dấu câu trước
    clauses = [c.strip() for c in re.split(r"(?<=[,;:.\?!…—–])\s+", cleaned) if c.strip()]
    phrases: List[str] = []
    for cl in clauses:
        words = cl.split()
        if len(words) <= max_w:
            phrases.append(" ".join(words))
            continue
        idx = 0
        while idx < len(words):
            rem = len(words) - idx
            if rem <= max_w + 1 and rem <= 5:
                phrases.append(" ".join(words[idx:]))
                break
            phrases.append(" ".join(words[idx : idx + max_w]))
            idx += max_w
    return phrases


def _build_short_tiktok_srt_bytes(job: Dict, max_words: int = 4) -> bytes:
    """Tạo phụ đề `.SRT` nhịp ngắn (3–5 chữ/nhịp) bám sát mốc thời gian thật của từng câu thoại."""
    cues: List[str] = []
    cue_num = 1
    cur_cursor = 0.0
    gap_sec = float((job.get("params") or {}).get("dialogue_gap_sec", 0.38) or 0.38)

    for item in job.get("items") or []:
        if item.get("status") != "completed":
            continue
        dur = float((item.get("metrics") or {}).get("duration_sec") or item.get("duration_sec") or 1.2)
        s_sec = float(item["start_sec"]) if isinstance(item.get("start_sec"), (int, float)) else cur_cursor
        e_sec = float(item["end_sec"]) if isinstance(item.get("end_sec"), (int, float)) else (s_sec + dur)
        if e_sec <= s_sec:
            e_sec = s_sec + max(0.35, dur)
        cur_cursor = e_sec + gap_sec

        phrases = _split_sentence_into_short_caption_phrases(item.get("line") or "", max_words=max_words)
        if not phrases:
            continue

        weights = [
            max(2.0, float(len(p)) + (3.0 if re.search(r"[,;.\?!…]$", p) else 0.0))
            for p in phrases
        ]
        total_w = sum(weights) or 1.0
        span = max(0.25, e_sec - s_sec)
        t_ptr = s_sec
        for p_idx, phrase in enumerate(phrases):
            p_dur = span * (weights[p_idx] / total_w)
            p_end = e_sec if p_idx == len(phrases) - 1 else min(e_sec, t_ptr + p_dur)
            cues.append(
                f"{cue_num}\n{_format_srt_timestamp(t_ptr)} --> {_format_srt_timestamp(p_end)}\n{phrase}\n"
            )
            cue_num += 1
            t_ptr = p_end

    return "\n".join(cues).encode("utf-8")


class BackgroundJobManager:
    """Điều phối hàng đợi chạy ngầm, ghép Master/SRT và lưu trữ lịch sử 20 phiên gần nhất."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._queue: "queue.Queue[str]" = queue.Queue()
        self._index_file = os.path.join(JOBS_DIR, "jobs_index.json")
        self.jobs: Dict[str, Dict] = {}
        self.job_order: List[str] = []
        self._cancel_requested: set[str] = set()
        self._transient_client_keys: Dict[str, str] = {}
        self._hygiene_counter: int = 0

        self._load_persisted_jobs()
        self.cleanup_stale_temp_files()

        self._worker = threading.Thread(
            target=self._worker_loop,
            name="ChaosVoiceJobWorker",
            daemon=True,
        )
        self._worker.start()

    # ------------------------------------------------------------------
    # Lưu trữ & Khôi phục trạng thái trên đĩa
    # ------------------------------------------------------------------

    def _load_persisted_jobs(self) -> None:
        if not os.path.isfile(self._index_file):
            return
        try:
            with open(self._index_file, "r", encoding="utf-8") as f:
                data = json.load(f)
            raw_jobs = data.get("jobs", {})
            raw_order = data.get("order", [])
            for jid in raw_order:
                job = raw_jobs.get(jid)
                if not job:
                    continue
                if job.get("status") in ("queued", "running"):
                    done_cnt = 0
                    for it in job.get("items") or []:
                        if it.get("status") == "completed":
                            done_cnt += 1
                        elif it.get("status") in ("pending", "running"):
                            it["status"] = "cancelled"
                            it["error"] = "Tạm dừng do máy chủ tắt — bấm Tiếp tục để tạo nốt"
                    job["completed_items"] = done_cnt
                    job["current_index"] = 0
                    if done_cnt > 0:
                        job["status"] = "cancelled"
                        job["error"] = f"Phiên thu bị tạm dừng khi tắt máy (đã giữ {done_cnt}/{len(job.get('items') or [])} câu — có thể bấm Tiếp tục)."
                    else:
                        job["status"] = "failed"
                        job["error"] = "Tiến trình bị ngắt trước khi hoàn thành — bấm Tiếp tục để tạo lại."
                self.jobs[jid] = job
                self.job_order.append(jid)
        except Exception as exc:
            print(f"[JobManager] Khong the doc jobs_index.json cu: {exc}")

    def cleanup_stale_temp_files(self, max_age_sec: float = 86400.0) -> int:
        """Tự động dọn các file xuất tạm cũ (> 24 giờ) để giữ ổ cứng sạch khi chạy Server 24/7."""
        removed = 0
        now_ts = time.time()
        try:
            for folder in (EXPORTS_DIR, os.path.join(JOBS_DIR, "_takes")):
                if not os.path.isdir(folder):
                    continue
                for name in os.listdir(folder):
                    fpath = os.path.join(folder, name)
                    try:
                        st = os.stat(fpath)
                        if (now_ts - st.st_mtime) > max_age_sec:
                            if os.path.isdir(fpath):
                                shutil.rmtree(fpath, ignore_errors=True)
                            else:
                                os.remove(fpath)
                            removed += 1
                    except OSError:
                        pass
            if os.path.isdir(SAMPLES_DIR):
                for name in os.listdir(SAMPLES_DIR):
                    if name.endswith(".tmp"):
                        fpath = os.path.join(SAMPLES_DIR, name)
                        try:
                            if (now_ts - os.stat(fpath).st_mtime) > 21600.0:
                                os.remove(fpath)
                                removed += 1
                        except OSError:
                            pass
        except Exception:
            pass
        return removed

    def get_queue_depth(self) -> int:
        return int(self._queue.qsize())

    def _save_persisted_jobs_unlocked(self) -> None:
        tmp_path = f"{self._index_file}.tmp"
        payload = {
            "order": self.job_order,
            "jobs": self.jobs,
        }
        try:
            with open(tmp_path, "w", encoding="utf-8") as f:
                json.dump(payload, f, ensure_ascii=False, indent=2)
            os.replace(tmp_path, self._index_file)
        except Exception as exc:
            print(f"[JobManager] Loi luu trang thai job: {exc}")

    def _prune_old_jobs_unlocked(self) -> None:
        """Giữ tối đa 32 phiên gần nhất (đảm bảo Hàng đợi Đa Tập 10-15 tập luôn giữ trọn vẹn đủ các tập)."""
        keep_cap = max(int(MAX_STORED_JOBS), 32)
        while len(self.job_order) > keep_cap:
            oldest_id = self.job_order[0]
            oldest_job = self.jobs.get(oldest_id, {})
            if oldest_job.get("status") in ("queued", "running"):
                break
            self.job_order.pop(0)
            self.jobs.pop(oldest_id, None)
            job_dir = os.path.join(JOBS_DIR, oldest_id)
            if os.path.isdir(job_dir):
                shutil.rmtree(job_dir, ignore_errors=True)

    # ------------------------------------------------------------------
    # Khởi tạo Job mới & Xử lý Luồng ngầm (Single / Batch / Dialogue)
    # ------------------------------------------------------------------

    def create_job(
        self,
        raw_text: str,
        is_batch: bool,
        sample_name: Optional[str],
        emotion: str,
        speed: float,
        temperature: float,
        denoise: bool,
        render_device: str,
        guidance_scale: float = 2.45,
        num_steps: Optional[int] = None,
        class_temperature: float = 0.0,
        timbre_match: bool = False,
        normalize_numbers: bool = True,
        seed: int = 42,
        preset_id: str = "similarity",
        custom_ref_text: Optional[str] = None,
        uploaded_bytes: Optional[bytes] = None,
        uploaded_ext: str = ".wav",
        script_mode: Optional[str] = None,
        normalize_lufs: bool = True,
        target_lufs: float = TARGET_LUFS,
        pause_scale: float = 1.0,
        voice_fx: str = "clean",
        dialogue_gap_sec: float = 0.38,
        language: str = "vi",
        batch_group_id: Optional[str] = None,
        episode_title: Optional[str] = None,
        episode_index: Optional[int] = None,
        webhook_url: Optional[str] = None,
        webhook_secret: Optional[str] = None,
        webhook_base_url: Optional[str] = None,
        cinematic_acting: bool = False,
        client_gemini_key: str = "",
    ) -> Dict:
        if not raw_text or not raw_text.strip():
            raise HTTPException(status_code=400, detail="Vui lòng nhập nội dung kịch bản lồng tiếng.")
        if len(raw_text) > MAX_SCRIPT_CHARS:
            raise HTTPException(
                status_code=400,
                detail=f"Kịch bản vượt quá giới hạn an toàn ({MAX_SCRIPT_CHARS:,} ký tự/phiên). Vui lòng chia nhỏ để đảm bảo độ ổn định tối đa.",
            )

        resolved_lang = (language or "vi").strip().lower()
        if resolved_lang not in SUPPORTED_LANGUAGES:
            resolved_lang = "vi"

        def _has_speakable_content(s: str) -> bool:
            if re.search(r"\[[^\[\]]+\]", s):
                return True
            return bool(re.search(r"[^\W_]", s, flags=re.UNICODE))

        req_mode = (script_mode or "").strip().lower()
        if req_mode not in ("single", "batch", "dialogue", "srt"):
            req_mode = "batch" if is_batch else "single"
        if is_batch and req_mode == "single":
            req_mode = "batch"

        # Tự động nhận diện nếu người dùng dán hoặc tải lên nội dung có mốc phụ đề `.SRT`
        if is_srt_formatted_text(raw_text):
            req_mode = "srt"

        lic_now = get_license_status()
        voice_engine.sync_licensed_voices_from_vault(lic_now)
        all_profiles = voice_engine.load_profiles()
        if sample_name and not is_voice_permitted_by_license(sample_name, all_profiles, lic_now):
            raise HTTPException(
                status_code=403,
                detail=f"Mã Bản Quyền hiện tại không bao gồm quyền sử dụng giọng mẫu '{sample_name}'.",
            )
        profiles = filter_profiles_by_license(all_profiles, lic_now)
        fallback_profile_name = sample_name or (next(iter(profiles.keys())) if profiles else None)
        base_emotion = (emotion or "normal").strip().lower()

        parsed_items_meta: List[Dict] = []
        if req_mode == "srt":
            srt_cues = parse_srt_subtitles(raw_text)
            if not srt_cues:
                raise HTTPException(
                    status_code=400,
                    detail="Không tìm thấy mốc thời gian phụ đề .SRT hợp lệ (Ví dụ chuẩn: 00:00:01,000 --> 00:00:04,000).",
                )
            for cue in srt_cues:
                p = parse_dialogue_line(
                    cue["text"],
                    available_profiles=profiles,
                    default_speaker=sample_name or fallback_profile_name,
                    default_emotion=base_emotion,
                )
                if p["text"] and _has_speakable_content(p["text"]):
                    parsed_items_meta.append(
                        {
                            **p,
                            "raw_line": cue["text"],
                            "target_start_sec": cue["target_start_sec"],
                            "target_end_sec": cue["target_end_sec"],
                            "slot_duration_sec": cue["slot_duration_sec"],
                        }
                    )
        elif req_mode in ("batch", "dialogue"):
            raw_lines = [ln.strip() for ln in raw_text.splitlines() if ln.strip() and _has_speakable_content(ln)]
            for ln in raw_lines:
                p = parse_dialogue_line(
                    ln,
                    available_profiles=profiles,
                    default_speaker=sample_name or fallback_profile_name,
                    default_emotion=base_emotion,
                )
                if p["text"] and _has_speakable_content(p["text"]):
                    # Nếu 1 dòng thoại quá dài (> 360 ký tự), tự chia thành các đoạn vừa hơi an toàn
                    if len(p["text"]) > 360:
                        sub_chunks = split_long_story_into_chunks(p["text"], max_chars=240)
                        for sc in sub_chunks:
                            parsed_items_meta.append({**p, "text": sc, "raw_line": sc})
                    else:
                        parsed_items_meta.append({**p, "raw_line": ln})
            if any(p.get("has_speaker_tag") for p in parsed_items_meta) and req_mode == "batch":
                req_mode = "dialogue"
        else:
            cleaned = raw_text.strip()
            if cleaned and _has_speakable_content(cleaned):
                # Tự tách đoạn thông minh khi khách dán cả chương truyện dài (> 360 ký tự) ở chế độ Gộp 1 file
                if len(cleaned) > 360:
                    story_chunks = split_long_story_into_chunks(cleaned, max_chars=240)
                    if len(story_chunks) > 1:
                        req_mode = "batch"
                        for sc in story_chunks:
                            p = parse_dialogue_line(
                                sc,
                                available_profiles=profiles,
                                default_speaker=sample_name or fallback_profile_name,
                                default_emotion=base_emotion,
                            )
                            parsed_items_meta.append({**p, "raw_line": sc})
                        if any(p.get("has_speaker_tag") for p in parsed_items_meta):
                            req_mode = "dialogue"
                if not parsed_items_meta:
                    if "\n" not in cleaned:
                        p = parse_dialogue_line(
                            cleaned,
                            available_profiles=profiles,
                            default_speaker=sample_name,
                            default_emotion=base_emotion,
                        )
                        if p.get("has_speaker_tag") and p.get("speaker") and p["text"]:
                            parsed_items_meta.append({**p, "raw_line": cleaned})
                        else:
                            parsed_items_meta.append(
                                {
                                    "speaker": sample_name,
                                    "speaker_label": sample_name or "",
                                    "emotion": base_emotion,
                                    "text": cleaned,
                                    "raw_line": cleaned,
                                    "has_speaker_tag": False,
                                }
                            )
                    else:
                        parsed_items_meta.append(
                            {
                                "speaker": sample_name,
                                "speaker_label": sample_name or "",
                                "emotion": base_emotion,
                                "text": cleaned,
                                "raw_line": cleaned,
                                "has_speaker_tag": False,
                            }
                        )

        if not parsed_items_meta:
            raise HTTPException(status_code=400, detail="Vui lòng nhập nội dung kịch bản lồng tiếng.")
        if len(parsed_items_meta) > MAX_SCRIPT_LINES:
            raise HTTPException(
                status_code=400,
                detail=f"Số lượng câu thoại vượt mức tối đa mỗi phiên ({MAX_SCRIPT_LINES} dòng). Vui lòng tách thành 2 phiên để đạt chất lượng tốt nhất.",
            )

        job_id = time.strftime("%Y%m%d_%H%M%S") + "_" + uuid.uuid4().hex[:6]
        job_dir = os.path.join(JOBS_DIR, job_id)
        os.makedirs(job_dir, exist_ok=True)

        is_temp_ref = False
        has_dedicated_emotion = False
        resolved_ref_text = (custom_ref_text or "").strip() or None
        effective_default_speaker = sample_name

        if not effective_default_speaker and not uploaded_bytes and req_mode in ("dialogue", "srt") and fallback_profile_name:
            effective_default_speaker = fallback_profile_name

        if effective_default_speaker:
            ref_path, actual_emotion = voice_engine.resolve_profile_wav_path(
                effective_default_speaker, base_emotion
            )
            has_dedicated_emotion = voice_engine.has_dedicated_emotion_sample(
                effective_default_speaker, base_emotion
            )
            if not resolved_ref_text:
                resolved_ref_text = voice_engine.get_saved_profile_transcript(
                    effective_default_speaker, actual_emotion
                )
            base_voice_label = effective_default_speaker
        elif uploaded_bytes:
            ext = uploaded_ext if uploaded_ext.startswith(".") else f".{uploaded_ext}"
            ref_path = os.path.join(job_dir, f"ref_upload{ext}")
            with open(ref_path, "wb") as f:
                f.write(uploaded_bytes)
            is_temp_ref = True
            has_dedicated_emotion = base_emotion == "normal"
            base_voice_label = "Giọng tải lên"
        else:
            shutil.rmtree(job_dir, ignore_errors=True)
            raise HTTPException(status_code=400, detail="Vui lòng chọn nhân vật hoặc tải file giọng mẫu.")

        now = time.time()
        items: List[Dict] = []
        distinct_speakers: List[str] = []
        for idx, meta in enumerate(parsed_items_meta):
            sp_label = meta.get("speaker_label") or base_voice_label
            if sp_label and sp_label not in distinct_speakers:
                distinct_speakers.append(sp_label)
            items.append(
                {
                    "index": idx,
                    "line": meta["text"],
                    "raw_line": meta["raw_line"],
                    "speaker": meta.get("speaker") or (effective_default_speaker or ""),
                    "speaker_label": sp_label,
                    "emotion": meta.get("emotion") or base_emotion,
                    "item_speed": meta.get("item_speed"),
                    "item_gain_db": round(float(meta.get("item_gain_db") or 0.0), 1),
                    "has_speaker_tag": bool(meta.get("has_speaker_tag")),
                    "status": "pending",
                    "audio_url": None,
                    "metrics": None,
                    "start_sec": meta.get("target_start_sec"),
                    "end_sec": meta.get("target_end_sec"),
                    "target_start_sec": meta.get("target_start_sec"),
                    "target_end_sec": meta.get("target_end_sec"),
                    "slot_duration_sec": meta.get("slot_duration_sec"),
                    "error": None,
                }
            )

        if len(distinct_speakers) > 1:
            preview_names = ", ".join(distinct_speakers[:2])
            extra = f" +{len(distinct_speakers) - 2}" if len(distinct_speakers) > 2 else ""
            voice_label = f"Hội thoại ({preview_names}{extra})"
        else:
            voice_label = distinct_speakers[0] if distinct_speakers else base_voice_label

        clamped_gap = float(np.clip(float(dialogue_gap_sec if dialogue_gap_sec is not None else 0.38), 0.08, 2.5))
        clamped_target_lufs = float(np.clip(float(target_lufs if target_lufs is not None else TARGET_LUFS), -24.0, -11.0))
        clamped_pause_scale = float(np.clip(float(pause_scale if pause_scale is not None else 1.0), 0.45, 2.2))
        clean_webhook_url = (webhook_url or "").strip()[:600]
        if clean_webhook_url and not clean_webhook_url.lower().startswith(("http://", "https://")):
            raise HTTPException(status_code=400, detail="Địa chỉ webhook_url phải bắt đầu bằng http:// hoặc https://.")

        job_record = {
            "job_id": job_id,
            "mode": req_mode,
            "status": "queued",
            "created_at": now,
            "updated_at": now,
            "voice_label": voice_label,
            "episode_title": (episode_title or "").strip()[:100],
            "episode_index": episode_index,
            "batch_group_id": (batch_group_id or "").strip(),
            "speakers": distinct_speakers,
            "ref_path": ref_path,
            "is_temp_ref": is_temp_ref,
            "has_dedicated_emotion": has_dedicated_emotion,
            "master_audio_url": None,
            "srt_url": None,
            "master_metrics": None,
            "master_version": 0,
            "webhook_url": clean_webhook_url or None,
            "webhook_secret": (webhook_secret or "").strip()[:200] or None,
            "webhook_base_url": (webhook_base_url or "").strip()[:260] or None,
            "webhook_delivery": None,
            "params": {
                "raw_text": raw_text,
                "is_batch": req_mode in ("batch", "dialogue", "srt"),
                "script_mode": req_mode,
                "sample_name": effective_default_speaker or "",
                "emotion": base_emotion,
                "speed": float(speed),
                "temperature": float(temperature),
                "denoise": bool(denoise),
                "render_device": render_device or "auto",
                "guidance_scale": float(guidance_scale),
                "num_steps": int(num_steps) if num_steps else 0,
                "class_temperature": float(class_temperature),
                "timbre_match": bool(timbre_match),
                "normalize_numbers": bool(normalize_numbers),
                "normalize_lufs": bool(normalize_lufs),
                "target_lufs": clamped_target_lufs,
                "pause_scale": clamped_pause_scale,
                "voice_fx": (voice_fx or "clean").strip().lower(),
                "language": resolved_lang,
                "dialogue_gap_sec": clamped_gap,
                "seed": int(seed) if seed is not None else 42,
                "preset_id": preset_id or "similarity",
                "custom_ref_text": resolved_ref_text or "",
                "cinematic_acting": bool(cinematic_acting),
            },
            "total_items": len(items),
            "completed_items": 0,
            "current_index": 0,
            "error": None,
            "items": items,
        }

        with self._lock:
            self.jobs[job_id] = job_record
            self.job_order.append(job_id)
            if (client_gemini_key or "").strip():
                self._transient_client_keys[job_id] = (client_gemini_key or "").strip()
            self._prune_old_jobs_unlocked()
            self._save_persisted_jobs_unlocked()

        self._hygiene_counter += 1
        if self._hygiene_counter >= 25:
            self._hygiene_counter = 0
            threading.Thread(target=self.cleanup_stale_temp_files, daemon=True).start()

        self._queue.put(job_id)
        return self._public_view(job_record)

    def _worker_loop(self) -> None:
        """Luồng chạy ngầm liên tục xử lý các tác vụ tạo giọng độc lập hoàn toàn với trình duyệt."""
        while True:
            job_id = self._queue.get()
            try:
                self._execute_job(job_id)
            except Exception as exc:
                print(f"[JobManager] Loi nghiem trong khi xu ly job {job_id}: {exc}")
            finally:
                self._queue.task_done()

    def cancel_job(self, job_id: str) -> Dict:
        """Dừng/hủy tức thì tiến trình đang chạy và giữ nguyên các câu thoại đã tạo xong."""
        with self._lock:
            job = self.jobs.get(job_id)
            if not job:
                raise HTTPException(status_code=404, detail="Không tìm thấy tiến trình cần dừng.")
            if job.get("status") not in ("queued", "running"):
                return json.loads(json.dumps(self._public_view(job)))

            self._cancel_requested.add(job_id)
            job["cancel_requested"] = True
            for it in job.get("items", []):
                if it.get("status") == "pending":
                    it["status"] = "cancelled"
                    it["error"] = "Đã dừng theo yêu cầu"

            if job.get("status") == "queued":
                job["status"] = "cancelled"
                job["current_index"] = 0
                job["error"] = "Đã dừng tiến trình theo yêu cầu."
                job["updated_at"] = time.time()
                self._save_persisted_jobs_unlocked()
            return json.loads(json.dumps(self._public_view(job)))

    def _execute_job(self, job_id: str) -> None:
        with self._lock:
            job = self.jobs.get(job_id)
            if not job:
                return
            if job_id in self._cancel_requested or job.get("status") == "cancelled":
                self._cancel_requested.discard(job_id)
                job["status"] = "cancelled"
                job["current_index"] = 0
                self._save_persisted_jobs_unlocked()
                return
            job["status"] = "running"
            job["cancel_requested"] = False
            job["updated_at"] = time.time()
            self._save_persisted_jobs_unlocked()

        def _is_cancelled() -> bool:
            return job_id in self._cancel_requested

        wait_loops = 0
        while voice_engine.loading and wait_loops < 120:
            if _is_cancelled():
                break
            time.sleep(1.0)
            wait_loops += 1

        job_dir = os.path.join(JOBS_DIR, job_id)
        os.makedirs(job_dir, exist_ok=True)

        params = job["params"]
        default_ref_path = job["ref_path"]
        default_is_temp = bool(job.get("is_temp_ref", False))
        default_sample_name = params.get("sample_name") or ""
        default_emotion = params.get("emotion", "normal")
        success_count = 0
        was_cancelled = False
        last_err: Optional[str] = None

        for idx, item in enumerate(job["items"]):
            if item.get("status") == "completed":
                success_count += 1
                continue

            if _is_cancelled() or item.get("status") == "cancelled":
                was_cancelled = True
                with self._lock:
                    for rem in job["items"][idx:]:
                        if rem.get("status") in ("pending", "running"):
                            rem["status"] = "cancelled"
                            rem["error"] = "Đã dừng theo yêu cầu"
                break

            with self._lock:
                job["current_index"] = idx + 1
                item["status"] = "running"
                job["updated_at"] = time.time()

            try:
                base_seed = int(params.get("seed", 42))
                retry_n = int(item.get("retry_count", 0))
                effective_seed = (base_seed + retry_n * 97) if base_seed > 0 else None

                item_speaker = (item.get("speaker") or "").strip()
                item_emotion = (item.get("emotion") or default_emotion).strip().lower()

                if item_speaker and (not default_is_temp or item.get("has_speaker_tag")):
                    item_ref_path, actual_emo = voice_engine.resolve_profile_wav_path(item_speaker, item_emotion)
                    item_has_dedicated = voice_engine.has_dedicated_emotion_sample(item_speaker, item_emotion)
                    item_is_temp = False
                    if (
                        item_speaker == default_sample_name
                        and actual_emo == default_emotion
                        and params.get("custom_ref_text")
                    ):
                        item_ref_text = params.get("custom_ref_text") or None
                    else:
                        item_ref_text = voice_engine.get_saved_profile_transcript(item_speaker, actual_emo)
                else:
                    item_ref_path = default_ref_path
                    item_is_temp = default_is_temp
                    item_has_dedicated = bool(job.get("has_dedicated_emotion", False))
                    item_ref_text = params.get("custom_ref_text") or None

                # Hỗ trợ Tốc độ riêng trên từng câu (`item_speed`) & tự căn khớp mốc thời gian `.SRT`
                raw_item_spd = item.get("item_speed")
                base_speed = float(raw_item_spd) if (isinstance(raw_item_spd, (int, float)) and raw_item_spd > 0) else float(params["speed"])
                effective_item_speed = float(np.clip(base_speed, 0.60, 1.65))
                is_srt_item = item.get("target_start_sec") is not None and item.get("slot_duration_sec")
                if is_srt_item:
                    plain_words = strip_acting_tags_for_subtitle(item["line"]).split()
                    est_dur = max(0.35, len(plain_words) / (3.35 * max(0.5, base_speed)))
                    slot_s = float(item["slot_duration_sec"])
                    if est_dur > slot_s * 0.96:
                        effective_item_speed = float(
                            np.clip(base_speed * (est_dur / max(0.25, slot_s * 0.92)), base_speed, 1.55)
                        )

                item_voice_cat = ""
                if item_speaker:
                    all_p_snap = voice_engine.load_profiles()
                    mk_sp = voice_engine._match_profile_key(all_p_snap, item_speaker)
                    if mk_sp and isinstance(all_p_snap.get(mk_sp), dict):
                        item_voice_cat = str(all_p_snap[mk_sp].get("category") or "")

                wav_1d, sr = voice_engine.synthesize(
                    raw_text=item["line"],
                    ref_path=item_ref_path,
                    is_temp_ref=item_is_temp,
                    emotion=item_emotion,
                    has_dedicated_emotion=item_has_dedicated,
                    speed=effective_item_speed,
                    temperature=params["temperature"],
                    denoise=params["denoise"],
                    render_device=params["render_device"],
                    guidance_scale=params.get("guidance_scale", 2.45),
                    num_steps=params.get("num_steps") or None,
                    class_temperature=params.get("class_temperature", 0.0),
                    timbre_match=params.get("timbre_match", False),
                    normalize_numbers=params.get("normalize_numbers", True),
                    seed=effective_seed,
                    custom_ref_text=item_ref_text,
                    normalize_lufs=bool(params.get("normalize_lufs", True)),
                    target_lufs=float(params.get("target_lufs", TARGET_LUFS)),
                    pause_scale=float(params.get("pause_scale", 1.0)),
                    voice_fx=params.get("voice_fx", "clean"),
                    language=params.get("language", "vi"),
                    preset_id=str(params.get("preset_id") or "similarity"),
                    cancel_check=_is_cancelled,
                    cinematic_acting=bool(params.get("cinematic_acting", False)),
                    voice_category=item_voice_cat,
                    client_gemini_key=self._transient_client_keys.get(job_id, ""),
                )

                # Áp dụng Âm lượng riêng từng câu (`item_gain_db`: -6.0 .. +6.0 dB) với bộ giới hạn mềm chống vỡ đỉnh
                item_gain_db = float(item.get("item_gain_db") or 0.0)
                if abs(item_gain_db) >= 0.05 and len(wav_1d) > 0:
                    gain_lin = float(10.0 ** (np.clip(item_gain_db, -10.0, 10.0) / 20.0))
                    scaled = wav_1d * gain_lin
                    pk_sc = float(np.max(np.abs(scaled)))
                    if pk_sc > OUTPUT_PEAK_LIMIT:
                        scaled = np.tanh(scaled / OUTPUT_PEAK_LIMIT) * OUTPUT_PEAK_LIMIT
                    wav_1d = scaled.astype(np.float32)

                # Căn khớp chính xác khung thời gian video cho chế độ `.SRT` bằng WSOLA bảo toàn cao độ
                if is_srt_item:
                    wav_tight = trim_clause_edges(wav_1d, sr=sr)
                    slot_s = float(item["slot_duration_sec"])
                    next_start = None
                    if idx + 1 < len(job["items"]):
                        next_start = job["items"][idx + 1].get("target_start_sec")
                    max_window = (
                        max(0.25, float(next_start) - float(item["target_start_sec"]) - 0.03)
                        if next_start is not None
                        else slot_s * 1.12
                    )
                    allowed_dur = min(max_window, max(0.30, slot_s * 1.04))
                    cur_dur = len(wav_tight) / float(sr)
                    if cur_dur > allowed_dur * 1.02:
                        stretch_ratio = min(1.42, cur_dur / allowed_dur)
                        wav_tight = time_stretch_speech_wsola(wav_tight, sr=sr, rate=stretch_ratio)
                    wav_1d = wav_tight

                emo_label = EMOTION_PROFILES.get(item_emotion, {}).get("label", item_emotion)
                sp_disp = item.get("speaker_label") or job["voice_label"]
                metrics = analyze_audio_signal(wav_1d, sr=sr)
                metrics["source_type"] = "cloned"
                metrics["label"] = f"{sp_disp} ({emo_label})"

                out_wav_path = os.path.join(job_dir, f"item_{idx:03d}.wav")
                write_tagged_wav_file(out_wav_path, wav_1d, sr=sr, trace_id=f"{job_id}-item{idx + 1:02d}")
                ver_tag = f"?v={retry_n}" if retry_n > 0 else ""

                with self._lock:
                    item["status"] = "completed"
                    item["audio_url"] = f"/api/jobs/{job_id}/items/{idx}/audio{ver_tag}"
                    item["metrics"] = metrics
                    item["error"] = None
                    success_count += 1
                    job["completed_items"] = sum(1 for x in job["items"] if x.get("status") == "completed")
                    job["updated_at"] = time.time()
                    self._save_persisted_jobs_unlocked()

            except JobCancelledException:
                was_cancelled = True
                with self._lock:
                    for rem in job["items"][idx:]:
                        if rem.get("status") in ("pending", "running"):
                            rem["status"] = "cancelled"
                            rem["error"] = "Đã dừng theo yêu cầu"
                    job["updated_at"] = time.time()
                    self._save_persisted_jobs_unlocked()
                break
            except HTTPException as http_exc:
                err_msg = str(http_exc.detail)
                last_err = err_msg
                with self._lock:
                    item["status"] = "failed"
                    item["error"] = err_msg
                    job["updated_at"] = time.time()
                    self._save_persisted_jobs_unlocked()
            except Exception as exc:
                err_msg = str(exc)
                last_err = err_msg
                with self._lock:
                    item["status"] = "failed"
                    item["error"] = err_msg
                    job["updated_at"] = time.time()
                    self._save_persisted_jobs_unlocked()

        if success_count > 0:
            try:
                self._build_master_and_srt(job_id)
            except Exception as exc:
                print(f"[JobManager] Canh bao ghep Master/SRT cho {job_id}: {exc}")

        with self._lock:
            self._cancel_requested.discard(job_id)
            self._transient_client_keys.pop(job_id, None)
            job["cancel_requested"] = False
            if was_cancelled:
                job["status"] = "cancelled"
                job["error"] = (
                    f"Đã dừng theo yêu cầu (Đã giữ lại {success_count}/{len(job['items'])} câu hoàn tất)."
                    if success_count > 0
                    else "Đã dừng tiến trình theo yêu cầu."
                )
            elif success_count > 0:
                job["status"] = "completed"
                job["error"] = None if success_count == len(job["items"]) else last_err
            else:
                job["status"] = "failed"
                job["error"] = last_err or "Không thể tạo giọng nói."
            job["current_index"] = 0
            job["updated_at"] = time.time()
            has_webhook = bool(job.get("webhook_url"))
            self._save_persisted_jobs_unlocked()

        if has_webhook:
            threading.Thread(
                target=self._dispatch_job_webhook_worker,
                args=(job_id,),
                name=f"ChaosWebhook-{job_id[-6:]}",
                daemon=True,
            ).start()

    def _dispatch_job_webhook_worker(self, job_id: str) -> None:
        """Gửi kết quả tự động qua HTTP POST Webhook cho n8n / Make / Bot Server khi tiến trình kết thúc."""
        with self._lock:
            job = self.jobs.get(job_id)
            if not job or not job.get("webhook_url"):
                return
            wh_url = str(job["webhook_url"])
            wh_secret = str(job.get("webhook_secret") or "")
            base_url = str(job.get("webhook_base_url") or f"http://127.0.0.1:{DEFAULT_APP_PORT}").rstrip("/")
            done_cnt = int(job.get("completed_items") or 0)
            payload_obj = {
                "event": "chaostudio.job.finished",
                "job_id": job_id,
                "status": job.get("status"),
                "mode": job.get("mode"),
                "voice_label": job.get("voice_label"),
                "total_items": job.get("total_items", 0),
                "completed_items": done_cnt,
                "duration_sec": (job.get("master_metrics") or {}).get("duration_sec", 0.0),
                "error": job.get("error"),
                "downloads": (
                    {
                        "master_mp3_url": f"{base_url}/api/v1/jobs/{job_id}/master?format=mp3",
                        "master_wav_url": f"{base_url}/api/v1/jobs/{job_id}/master?format=wav",
                        "srt_standard_url": f"{base_url}/api/v1/jobs/{job_id}/srt?style=standard",
                        "srt_tiktok_url": f"{base_url}/api/v1/jobs/{job_id}/srt?style=short",
                        "zip_mp3_url": f"{base_url}/api/v1/jobs/{job_id}/zip?format=mp3",
                        "zip_wav_url": f"{base_url}/api/v1/jobs/{job_id}/zip?format=wav",
                    }
                    if done_cnt > 0
                    else {}
                ),
                "timestamp": int(time.time()),
            }

        body_bytes = json.dumps(payload_obj, ensure_ascii=False).encode("utf-8")
        headers = {
            "Content-Type": "application/json; charset=utf-8",
            "User-Agent": f"{BRAND_NAME}-Webhook/3.5",
        }
        if wh_secret:
            sig = hmac.new(wh_secret.encode("utf-8"), body_bytes, hashlib.sha256).hexdigest()
            headers["X-ChaoStudio-Signature"] = f"sha256={sig}"

        delivery_info = {"sent": False, "status_code": 0, "attempts": 0, "error": ""}
        is_local = any(h in wh_url for h in ("127.0.0.1", "localhost", "192.168.", "10.", "172."))
        opener = (
            urllib.request.build_opener(urllib.request.ProxyHandler({}))
            if is_local
            else urllib.request.build_opener()
        )

        for attempt in range(1, 3):
            delivery_info["attempts"] = attempt
            try:
                req = urllib.request.Request(wh_url, data=body_bytes, headers=headers, method="POST")
                with opener.open(req, timeout=12) as resp:
                    delivery_info["status_code"] = int(getattr(resp, "status", 200) or 200)
                    delivery_info["sent"] = 200 <= delivery_info["status_code"] < 300
                    delivery_info["error"] = ""
                    if delivery_info["sent"]:
                        break
            except Exception as exc:
                delivery_info["error"] = str(exc)[:160]
                if attempt < 2:
                    time.sleep(1.5)

        with self._lock:
            live = self.jobs.get(job_id)
            if live:
                live["webhook_delivery"] = delivery_info
                self._save_persisted_jobs_unlocked()

    def resume_job(self, job_id: str, only_failed: bool = False) -> Dict:
        """
        Phục hồi tiến trình dài bị gián đoạn (tắt máy, mất điện, bấm dừng tạm) hoặc chỉ tạo lại riêng các câu bị lỗi:
        - Giữ nguyên 100% các câu đã `completed` trên ổ cứng, không tốn thời gian tạo lại từ đầu.
        - Sau khi hoàn tất các câu còn lại sẽ tự động ghép lại `master_full.wav` và `subtitles.srt`.
        """
        with self._lock:
            job = self.jobs.get(job_id)
            if not job:
                raise HTTPException(status_code=404, detail="Không tìm thấy tiến trình cần phục hồi.")
            if job.get("status") in ("queued", "running"):
                return json.loads(json.dumps(self._public_view(job)))

            items = job.get("items") or []
            if not items:
                raise HTTPException(status_code=400, detail="Tiến trình không có câu thoại nào để tiếp tục.")

            target_indices: List[int] = []
            for idx, it in enumerate(items):
                st = it.get("status")
                if only_failed:
                    if st == "failed":
                        target_indices.append(idx)
                else:
                    if st != "completed":
                        target_indices.append(idx)

            if not target_indices:
                raise HTTPException(
                    status_code=400,
                    detail="Tất cả các câu trong phiên này đã hoàn tất, không còn câu dở dang hoặc câu lỗi.",
                )

            if any(not items[i].get("speaker") for i in target_indices) and not os.path.exists(job.get("ref_path", "")):
                raise HTTPException(
                    status_code=400,
                    detail="Mẫu giọng tạm của phiên này không còn trên đĩa, vui lòng bấm Tạo mới.",
                )

            for i in target_indices:
                it = items[i]
                if it.get("status") == "failed":
                    it["retry_count"] = int(it.get("retry_count", 0)) + 1
                it["status"] = "pending"
                it["error"] = None

            self._cancel_requested.discard(job_id)
            job["cancel_requested"] = False
            job["status"] = "queued"
            job["error"] = None
            job["current_index"] = target_indices[0] + 1
            job["completed_items"] = sum(1 for x in items if x.get("status") == "completed")
            job["updated_at"] = time.time()
            self._save_persisted_jobs_unlocked()
            pub = json.loads(json.dumps(self._public_view(job)))

        self._queue.put(job_id)
        return pub

    def _build_master_and_srt(self, job_id: str) -> None:
        """
        Ghép toàn bộ các câu thoại đã hoàn tất thành 1 file `master_full.wav` chuẩn phòng thu
        và xuất phụ đề `subtitles.srt` khớp chính xác từng mili-giây theo dòng thời gian thực.
        """
        with self._lock:
            job = self.jobs.get(job_id)
            if not job:
                return
            items_snapshot = list(job["items"])
            gap_cfg = float(job.get("params", {}).get("dialogue_gap_sec", 0.38))
            job_preset = str(job.get("params", {}).get("preset_id") or "similarity").strip().lower()
            allow_synth_inhale = job_preset in ("natural", "expressive")
            job_mode = job.get("mode", "single")
            voice_label = job.get("voice_label", "Master")

        job_dir = os.path.join(JOBS_DIR, job_id)
        sr = int(OUTPUT_SAMPLE_RATE)
        completed_entries: List[Tuple[int, Dict, np.ndarray]] = []

        for item in items_snapshot:
            idx = item["index"]
            wpath = os.path.join(job_dir, f"item_{idx:03d}.wav")
            if item.get("status") == "completed" and os.path.isfile(wpath):
                wav = load_mono_waveform(wpath, target_sr=sr)
                if len(wav) > 0:
                    completed_entries.append((idx, item, wav))

        if not completed_entries:
            return

        distinct_speakers = {
            (it.get("speaker_label") or "").strip()
            for _, it, _ in completed_entries
            if (it.get("speaker_label") or "").strip()
        }
        show_speaker_in_srt = len(distinct_speakers) > 1 or job_mode == "dialogue"

        stitched_pieces: List[np.ndarray] = []
        srt_blocks: List[str] = []
        timing_updates: Dict[int, Tuple[float, float]] = {}
        cursor_samples = 0
        is_srt_timeline = job_mode == "srt" or any(
            it.get("target_start_sec") is not None for _, it, _ in completed_entries
        )

        for pos, (idx, item, wav) in enumerate(completed_entries):
            if is_srt_timeline and item.get("target_start_sec") is not None:
                # Đặt câu thoại vào đúng mốc thời gian khung hình gốc của video (.SRT Time-Sync)
                desired_start = max(0, int(round(float(item["target_start_sec"]) * sr)))
                if desired_start > cursor_samples:
                    lead_gap = desired_start - cursor_samples
                    stitched_pieces.append(
                        synthesize_studio_room_tone(
                            lead_gap, sr=sr, level_dbfs=STUDIO_ROOM_TONE_DBFS, seed=1700 + pos
                        )
                    )
                    cursor_samples += lead_gap

            start_sec = cursor_samples / float(sr)
            end_sec = (cursor_samples + len(wav)) / float(sr)
            timing_updates[idx] = (round(start_sec, 2), round(end_sec, 2))

            stitched_pieces.append(wav)
            cursor_samples += len(wav)

            sub_body = strip_acting_tags_for_subtitle(item.get("line", "")) or item.get("line", "").strip()
            sp_name = (item.get("speaker_label") or "").strip()
            if show_speaker_in_srt and sp_name:
                sub_line = f"{sp_name}: {sub_body}"
            else:
                sub_line = sub_body

            srt_end_display = (
                max(end_sec, float(item["target_end_sec"]))
                if (is_srt_timeline and item.get("target_end_sec") is not None)
                else end_sec
            )
            if pos + 1 < len(completed_entries) and completed_entries[pos + 1][1].get("target_start_sec") is not None:
                srt_end_display = min(srt_end_display, max(end_sec, float(completed_entries[pos + 1][1]["target_start_sec"]) - 0.02))

            srt_blocks.append(
                f"{pos + 1}\n{_format_srt_timestamp(start_sec)} --> {_format_srt_timestamp(srt_end_display)}\n{sub_line}\n"
            )

            if not is_srt_timeline and pos < len(completed_entries) - 1:
                next_item = completed_entries[pos + 1][1]
                same_speaker = (item.get("speaker_label") or "") == (next_item.get("speaker_label") or "")
                raw_gap = gap_cfg * 0.72 if same_speaker else gap_cfg
                extra_gap_sec = max(0.04, raw_gap - 0.10)
                gap_samples = int(round(extra_gap_sec * sr))
                gap_track = synthesize_studio_room_tone(
                    gap_samples, sr=sr, level_dbfs=STUDIO_ROOM_TONE_DBFS, seed=2900 + pos
                )
                # Nếu cùng 1 người thuyết minh chuyển sang câu tiếp theo sau câu dài (>= 9 từ, nghỉ >= 0.24s),
                # hòa trộn tiếng lấy hơi phòng thu cực nhẹ ở cuối nhịp nghỉ để liền mạch như thu Mic 1 hơi
                cur_words = len(re.findall(r"[0-9A-Za-zÀ-ỹ]+", sub_body))
                if allow_synth_inhale and same_speaker and cur_words >= 9 and extra_gap_sec >= 0.24 and (pos % 2 == 0):
                    inh_dur = min(0.14, extra_gap_sec * 0.52)
                    inh_wav = synthesize_natural_inhale(
                        duration_sec=inh_dur,
                        sr=sr,
                        target_rms=float(np.sqrt(np.mean(wav**2)) + 1e-6),
                        seed=4100 + pos,
                    )
                    tail_margin = min(int(0.025 * sr), max(0, gap_samples - len(inh_wav)))
                    ins_start = max(0, gap_samples - len(inh_wav) - tail_margin)
                    ins_end = min(gap_samples, ins_start + len(inh_wav))
                    if ins_end > ins_start:
                        gap_track[ins_start:ins_end] += inh_wav[: ins_end - ins_start]
                stitched_pieces.append(gap_track)
                cursor_samples += gap_samples

        master_wav = np.concatenate(stitched_pieces) if len(stitched_pieces) > 1 else stitched_pieces[0]
        master_path = os.path.join(job_dir, "master_full.wav")
        write_tagged_wav_file(master_path, master_wav, sr=sr, trace_id=f"{job_id}-master")

        srt_path = os.path.join(job_dir, "subtitles.srt")
        with open(srt_path, "w", encoding="utf-8") as f:
            f.write("\n".join(srt_blocks))

        master_metrics = analyze_audio_signal(master_wav, sr=sr)
        master_metrics["source_type"] = "cloned"
        master_metrics["label"] = f"Master • {voice_label}"

        with self._lock:
            live_job = self.jobs.get(job_id)
            if not live_job:
                return
            for it in live_job["items"]:
                if it["index"] in timing_updates:
                    s_t, e_t = timing_updates[it["index"]]
                    it["start_sec"] = s_t
                    it["end_sec"] = e_t
            ver = int(live_job.get("master_version", 0)) + 1
            live_job["master_version"] = ver
            live_job["master_audio_url"] = f"/api/jobs/{job_id}/master-audio?v={ver}"
            live_job["srt_url"] = f"/api/jobs/{job_id}/srt?v={ver}"
            live_job["master_metrics"] = master_metrics
            self._save_persisted_jobs_unlocked()

    # ------------------------------------------------------------------
    # Truy vấn Trạng thái, Ngăn Lịch sử 20 Phiên & Xuất WAV / MP3 / SRT / ZIP
    # ------------------------------------------------------------------

    @staticmethod
    def _public_view(job: Dict) -> Dict:
        """Ẩn đường dẫn nội bộ máy chủ (`ref_path`, `webhook_secret`) và đính kèm số câu có thể tiếp tục/thử lại."""
        out = {
            k: v
            for k, v in job.items()
            if k not in ("ref_path", "is_temp_ref", "webhook_secret", "webhook_base_url")
        }
        items = job.get("items") or []
        is_busy = job.get("status") in ("queued", "running")
        out["failed_items_count"] = 0 if is_busy else sum(1 for it in items if it.get("status") == "failed")
        out["resumable_items_count"] = 0 if is_busy else sum(1 for it in items if it.get("status") != "completed")
        return out

    def get_job(self, job_id: str) -> Dict:
        with self._lock:
            job = self.jobs.get(job_id)
            if not job:
                raise HTTPException(status_code=404, detail="Không tìm thấy tiến trình yêu cầu.")
            need_backfill = (
                job.get("status") == "completed"
                and job.get("completed_items", 0) > 0
                and not job.get("master_audio_url")
            )
        if need_backfill:
            try:
                self._build_master_and_srt(job_id)
            except Exception:
                pass
        with self._lock:
            job = self.jobs.get(job_id)
            if not job:
                raise HTTPException(status_code=404, detail="Không tìm thấy tiến trình yêu cầu.")
            return json.loads(json.dumps(self._public_view(job)))

    def get_latest_job(self) -> Optional[Dict]:
        """Ưu tiên trả về tiến trình đang chạy; nếu không có thì trả về tiến trình mới nhất."""
        target_id = None
        with self._lock:
            if not self.job_order:
                return None
            for jid in reversed(self.job_order):
                jb = self.jobs.get(jid)
                if jb and jb.get("status") in ("queued", "running"):
                    target_id = jid
                    break
            if not target_id:
                target_id = self.job_order[-1]
        return self.get_job(target_id) if target_id else None

    def list_jobs_history(self) -> List[Dict]:
        """Trả về danh sách tóm tắt tối đa 20 phiên tạo giọng gần nhất (mới nhất lên đầu)."""
        with self._lock:
            summaries: List[Dict] = []
            for jid in reversed(self.job_order):
                jb = self.jobs.get(jid)
                if not jb:
                    continue
                params = jb.get("params", {})
                raw_preview = re.sub(r"\s+", " ", (params.get("raw_text") or "").strip())
                if len(raw_preview) > 115:
                    raw_preview = raw_preview[:115] + "…"

                dur_sec = 0.0
                if jb.get("master_metrics") and jb["master_metrics"].get("duration_sec"):
                    dur_sec = float(jb["master_metrics"]["duration_sec"])
                else:
                    for it in jb.get("items", []):
                        m = it.get("metrics") or {}
                        dur_sec += float(m.get("duration_sec") or 0.0)

                summaries.append(
                    {
                        "job_id": jb["job_id"],
                        "mode": jb.get("mode", "single"),
                        "status": jb.get("status", "completed"),
                        "created_at": jb.get("created_at", 0),
                        "updated_at": jb.get("updated_at", 0),
                        "voice_label": jb.get("voice_label", ""),
                        "speakers": jb.get("speakers") or [],
                        "total_items": jb.get("total_items", 1),
                        "completed_items": jb.get("completed_items", 0),
                        "failed_items_count": (
                            0
                            if jb.get("status") in ("queued", "running")
                            else sum(1 for it in (jb.get("items") or []) if it.get("status") == "failed")
                        ),
                        "resumable_items_count": (
                            0
                            if jb.get("status") in ("queued", "running")
                            else sum(1 for it in (jb.get("items") or []) if it.get("status") != "completed")
                        ),
                        "duration_sec": round(dur_sec, 1),
                        "emotion": params.get("emotion", "normal"),
                        "voice_fx": params.get("voice_fx", "clean"),
                        "preview_text": raw_preview,
                        "master_audio_url": jb.get("master_audio_url"),
                        "srt_url": jb.get("srt_url"),
                    }
                )
            return summaries

    def delete_job(self, job_id: str) -> Dict:
        """Xóa một phiên bản thu cụ thể khỏi Ngăn Lịch sử."""
        with self._lock:
            jb = self.jobs.get(job_id)
            if not jb:
                raise HTTPException(status_code=404, detail="Không tìm thấy phiên bản thu cần xóa.")
            if jb.get("status") in ("queued", "running"):
                raise HTTPException(status_code=400, detail="Không thể xóa phiên đang chạy tạo giọng.")

            self.jobs.pop(job_id, None)
            self.job_order = [x for x in self.job_order if x != job_id]
            job_dir = os.path.join(JOBS_DIR, job_id)
            if os.path.isdir(job_dir):
                shutil.rmtree(job_dir, ignore_errors=True)
            self._save_persisted_jobs_unlocked()
        return {"success": True, "deleted_job_id": job_id}

    def get_active_job_summary(self) -> Optional[Dict]:
        """Tóm tắt gọn cho `/api/status` để thanh Header hiển thị trạng thái chạy ngầm mọi lúc."""
        with self._lock:
            for jid in reversed(self.job_order):
                jb = self.jobs.get(jid)
                if jb and jb.get("status") in ("queued", "running"):
                    return {
                        "job_id": jb["job_id"],
                        "mode": jb["mode"],
                        "status": jb["status"],
                        "voice_label": jb.get("voice_label", ""),
                        "completed_items": jb.get("completed_items", 0),
                        "total_items": jb.get("total_items", 1),
                        "current_index": jb.get("current_index", 1),
                    }
            return None

    def get_item_audio_file(self, job_id: str, item_index: int) -> Tuple[str, Dict, str]:
        with self._lock:
            job = self.jobs.get(job_id)
            if not job:
                raise HTTPException(status_code=404, detail="Không tìm thấy tiến trình.")
            if item_index < 0 or item_index >= len(job["items"]):
                raise HTTPException(status_code=404, detail="Chỉ mục câu thoại không hợp lệ.")
            item = job["items"][item_index]
            metrics = item.get("metrics") or {}
            sp_slug = _ascii_slug(item.get("speaker_label") or job.get("voice_label") or "voice", max_len=20)
            ln_slug = _ascii_slug(item.get("line") or "", max_len=28, fallback=f"cau_{item_index + 1}")
            stem_name = f"{BRAND_NAME}_{item_index + 1:02d}_{sp_slug}_{ln_slug}"

        wav_path = os.path.join(JOBS_DIR, job_id, f"item_{item_index:03d}.wav")
        if not os.path.isfile(wav_path):
            raise HTTPException(status_code=404, detail="File âm thanh chưa sẵn sàng hoặc đã bị xóa.")
        return wav_path, metrics, stem_name

    def get_master_audio_file(self, job_id: str) -> Tuple[str, Dict, str]:
        job = self.get_job(job_id)
        master_path = os.path.join(JOBS_DIR, job_id, "master_full.wav")
        if not os.path.isfile(master_path):
            self._build_master_and_srt(job_id)
            job = self.get_job(job_id)
        if not os.path.isfile(master_path):
            raise HTTPException(status_code=404, detail="Chưa có file Master hoàn chỉnh cho phiên này.")
        v_slug = _ascii_slug(job.get("voice_label") or "Master", max_len=28, fallback="master")
        stem_name = f"{BRAND_NAME}_Master_{v_slug}_{job_id[-6:]}"
        return master_path, (job.get("master_metrics") or {}), stem_name

    def get_srt_content(self, job_id: str, style: str = "standard", max_words: int = 4) -> Tuple[bytes, str]:
        job = self.get_job(job_id)
        srt_path = os.path.join(JOBS_DIR, job_id, "subtitles.srt")
        if not os.path.isfile(srt_path):
            self._build_master_and_srt(job_id)
            job = self.get_job(job_id)
        v_slug = _ascii_slug(job.get("voice_label") or "Subtitles", max_len=28, fallback="subtitles")

        if (style or "standard").strip().lower() in ("short", "tiktok", "shorts"):
            short_bytes = _build_short_tiktok_srt_bytes(job, max_words=max_words)
            if not short_bytes:
                raise HTTPException(status_code=404, detail="Chưa có câu thoại hoàn tất để xuất phụ đề ngắn.")
            return short_bytes, f"{BRAND_NAME}_PhuDeTikTok_{v_slug}_{job_id[-6:]}.srt"

        if not os.path.isfile(srt_path):
            raise HTTPException(status_code=404, detail="Chưa có phụ đề .SRT cho phiên này.")
        with open(srt_path, "rb") as f:
            raw_bytes = f.read()
        return raw_bytes, f"{BRAND_NAME}_PhuDe_{v_slug}_{job_id[-6:]}.srt"

    def retry_single_item(
        self,
        job_id: str,
        item_index: int,
        new_text: Optional[str] = None,
        new_speaker: Optional[str] = None,
        new_emotion: Optional[str] = None,
        new_speed: Optional[float] = None,
        new_gain_db: Optional[float] = None,
    ) -> Dict:
        """
        Sửa nhanh lời thoại / vai nhân vật / cảm xúc / tốc độ / âm lượng riêng và tạo lại 1 câu lẻ,
        sau đó tự động khâu lại file Master tổng + tính lại toàn bộ mốc thời gian phụ đề `.SRT`.
        """
        resolved_speaker_key: Optional[str] = None
        if new_speaker is not None and new_speaker.strip():
            req_sp = new_speaker.strip()
            lic_now = get_license_status()
            voice_engine.sync_licensed_voices_from_vault(lic_now)
            all_profs = voice_engine.load_profiles()
            if not is_voice_permitted_by_license(req_sp, all_profs, lic_now):
                raise HTTPException(
                    status_code=403,
                    detail=f"Mã Bản Quyền hiện tại không bao gồm quyền sử dụng giọng mẫu '{req_sp}'.",
                )
            matched_sp = voice_engine._match_profile_key(all_profs, req_sp)
            if not matched_sp:
                raise HTTPException(
                    status_code=404,
                    detail=f"Không tìm thấy nhân vật '{req_sp}' trong Kho Giọng.",
                )
            resolved_speaker_key = matched_sp

        cleaned_new_text: Optional[str] = None
        if new_text is not None:
            cand_txt = new_text.strip()
            if not cand_txt or not re.search(r"[^\W_]", cand_txt, flags=re.UNICODE):
                raise HTTPException(
                    status_code=400,
                    detail="Nội dung câu thoại chỉnh sửa không được để trống.",
                )
            cleaned_new_text = cand_txt

        cleaned_new_emo: Optional[str] = None
        if new_emotion is not None and new_emotion.strip():
            cleaned_new_emo = new_emotion.strip().lower()

        with self._lock:
            job = self.jobs.get(job_id)
            if not job:
                raise HTTPException(status_code=404, detail="Không tìm thấy tiến trình.")
            if job.get("status") in ("queued", "running"):
                raise HTTPException(status_code=400, detail="Tiến trình đang chạy, vui lòng đợi xong câu hiện tại.")
            if item_index < 0 or item_index >= len(job["items"]):
                raise HTTPException(status_code=404, detail="Chỉ mục câu thoại không hợp lệ.")

            target = job["items"][item_index]
            if cleaned_new_text is not None:
                target["line"] = cleaned_new_text
                target["raw_line"] = cleaned_new_text

            if resolved_speaker_key is not None:
                target["speaker"] = resolved_speaker_key
                target["speaker_label"] = resolved_speaker_key
                target["has_speaker_tag"] = True

            if cleaned_new_emo is not None:
                target["emotion"] = cleaned_new_emo

            if new_speed is not None:
                spd_f = float(new_speed)
                target["item_speed"] = None if spd_f <= 0 else round(float(np.clip(spd_f, 0.65, 1.50)), 2)

            if new_gain_db is not None:
                target["item_gain_db"] = round(float(np.clip(float(new_gain_db), -6.0, 6.0)), 1)

            if not target.get("speaker") and not os.path.exists(job.get("ref_path", "")):
                raise HTTPException(status_code=400, detail="File mẫu gốc của phiên tạm đã hết hạn, hãy bấm Tạo mới.")

            # Cập nhật lại danh sách các nhân vật tham gia phiên thu nếu có đổi vai ở câu lẻ
            distinct_sp: List[str] = []
            for it_chk in job["items"]:
                sp_lb = (it_chk.get("speaker_label") or it_chk.get("speaker") or "").strip()
                if sp_lb and sp_lb not in distinct_sp:
                    distinct_sp.append(sp_lb)
            if distinct_sp:
                job["speakers"] = distinct_sp
                if len(distinct_sp) > 1:
                    job["voice_label"] = f"{len(distinct_sp)} nhân vật ({', '.join(distinct_sp[:2])}{'...' if len(distinct_sp) > 2 else ''})"

            target["status"] = "pending"
            target["error"] = None
            target["retry_count"] = int(target.get("retry_count", 0)) + 1

            job["status"] = "queued"
            job["error"] = None
            job["current_index"] = item_index + 1
            job["completed_items"] = sum(1 for x in job["items"] if x.get("status") == "completed")
            job["updated_at"] = time.time()
            self._save_persisted_jobs_unlocked()
            pub = json.loads(json.dumps(self._public_view(job)))

        self._queue.put(job_id)
        return pub

    def build_batch_zip_bytes(
        self,
        job_id: str,
        audio_format: str = "wav",
        group_by_speaker: bool = False,
    ) -> Tuple[bytes, str]:
        """
        Đóng gói ZIP chứa từng câu lẻ (.WAV hoặc .MP3) KÈM file Master tổng,
        phụ đề chuẩn `.SRT` + phụ đề nhịp ngắn TikTok `.SRT` (hỗ trợ gom thư mục tách Track theo từng Nhân vật).
        """
        job = self.get_job(job_id)
        job_dir = os.path.join(JOBS_DIR, job_id)
        req_fmt = "mp3" if (audio_format or "wav").strip().lower() == "mp3" else "wav"

        master_path = os.path.join(job_dir, "master_full.wav")
        srt_path = os.path.join(job_dir, "subtitles.srt")
        if not os.path.isfile(master_path) or not os.path.isfile(srt_path):
            try:
                self._build_master_and_srt(job_id)
                job = self.get_job(job_id)
            except Exception:
                pass

        buf = io.BytesIO()
        added = 0

        with zipfile.ZipFile(buf, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
            if os.path.isfile(master_path):
                if req_fmt == "mp3":
                    m_wav = load_mono_waveform(master_path, target_sr=OUTPUT_SAMPLE_RATE)
                    m_bytes, _, ext = encode_audio_bytes(
                        m_wav, sr=OUTPUT_SAMPLE_RATE, fmt="mp3", trace_id=f"{job_id}-master"
                    )
                    zf.writestr(f"00_Master_Ghep_Toan_Bo.{ext}", m_bytes)
                else:
                    zf.write(master_path, arcname="00_Master_Ghep_Toan_Bo.wav")

            if os.path.isfile(srt_path):
                zf.write(srt_path, arcname="00_Phu_De_Chuan.srt")

            short_srt = _build_short_tiktok_srt_bytes(job, max_words=4)
            if short_srt:
                zf.writestr("00_Phu_De_Ngan_TikTok_Shorts.srt", short_srt)

            for item in job["items"]:
                idx = item["index"]
                wav_path = os.path.join(job_dir, f"item_{idx:03d}.wav")
                if item["status"] == "completed" and os.path.isfile(wav_path):
                    sp_raw = (item.get("speaker_label") or item.get("speaker") or job.get("voice_label") or "Nhan_Vat").strip()
                    sp_slug = _ascii_slug(item.get("speaker_label") or "", max_len=18, fallback="")
                    sp_folder = _ascii_slug(sp_raw, max_len=24, fallback="Nhan_Vat")
                    ln_slug = _ascii_slug(item.get("line") or "", max_len=32, fallback=f"cau_{idx + 1}")
                    prefix = f"{idx + 1:02d}_{sp_slug}_{ln_slug}" if sp_slug else f"{idx + 1:02d}_{ln_slug}"
                    arc_dir = f"Theo_Nhan_Vat/{sp_folder}/" if group_by_speaker else ""

                    if req_fmt == "mp3":
                        i_wav = load_mono_waveform(wav_path, target_sr=OUTPUT_SAMPLE_RATE)
                        i_bytes, _, ext = encode_audio_bytes(
                            i_wav, sr=OUTPUT_SAMPLE_RATE, fmt="mp3", trace_id=f"{job_id}-item{idx + 1:02d}"
                        )
                        zf.writestr(f"{arc_dir}{prefix}.{ext}", i_bytes)
                    else:
                        zf.write(wav_path, arcname=f"{arc_dir}{prefix}.wav")
                    added += 1

        if added == 0:
            raise HTTPException(status_code=400, detail="Chưa có file âm thanh hoàn tất để nén ZIP.")

        voice_slug = _ascii_slug(job.get("voice_label") or "Voice", max_len=24, fallback="Voice")
        fmt_tag = "MP3" if req_fmt == "mp3" else "WAV"
        track_tag = "_TachVai" if group_by_speaker else ""
        return buf.getvalue(), f"{BRAND_NAME}_{voice_slug}_{fmt_tag}{track_tag}_{job_id[-6:]}.zip"

    # ------------------------------------------------------------------
    # ĐẠO DIỄN CHỌN TAKE (TẠO 3 BIẾN THỂ NHẤN NHÁ & ÁP DỤNG TỨC THÌ)
    # ------------------------------------------------------------------

    def _prune_old_take_sessions(self) -> None:
        takes_root = os.path.join(JOBS_DIR, "_takes")
        if not os.path.isdir(takes_root):
            return
        cutoff = time.time() - 6 * 3600
        for name in os.listdir(takes_root):
            dpath = os.path.join(takes_root, name)
            try:
                if os.path.isdir(dpath) and os.path.getmtime(dpath) < cutoff:
                    shutil.rmtree(dpath, ignore_errors=True)
            except OSError:
                pass

    def generate_three_acting_takes(
        self,
        text: str,
        sample_name: str,
        emotion: str = "normal",
        speed: float = 1.0,
        voice_fx: str = "clean",
        language: str = "vi",
    ) -> Dict:
        """Tổng hợp 3 phương án diễn xuất tự nhiên (3 Takes) cho cùng 1 câu thoại để người dùng nghe chọn."""
        clean_txt = (text or "").strip()
        if not clean_txt:
            raise HTTPException(status_code=400, detail="Vui lòng nhập nội dung câu thoại cần tạo 3 biến thể.")
        if len(clean_txt) > 650:
            raise HTTPException(
                status_code=400,
                detail="Tính năng Tạo 3 Biến thể tối ưu cho từng câu lẻ hoặc câu mở đầu (tối đa 650 ký tự).",
            )

        lic_now = get_license_status()
        voice_engine.sync_licensed_voices_from_vault(lic_now)
        all_profs = voice_engine.load_profiles()
        if not is_voice_permitted_by_license(sample_name, all_profs, lic_now):
            raise HTTPException(
                status_code=403,
                detail=f"Mã Bản Quyền hiện tại không bao gồm quyền sử dụng giọng '{sample_name}'.",
            )

        self._prune_old_take_sessions()
        ref_path, actual_emo = voice_engine.resolve_profile_wav_path(sample_name, emotion or "normal")
        has_dedicated = voice_engine.has_dedicated_emotion_sample(sample_name, emotion or "normal")
        saved_ref_text = voice_engine.get_saved_profile_transcript(sample_name, actual_emo)

        session_id = f"tk_{uuid.uuid4().hex[:10]}"
        sess_dir = os.path.join(JOBS_DIR, "_takes", session_id)
        os.makedirs(sess_dir, exist_ok=True)

        base_spd = max(0.6, min(1.7, float(speed or 1.0)))
        take_recipes = [
            {
                "label": "Phương án 1 • Mạch lạc & Chuẩn nhịp",
                "seed": 42,
                "temp": 0.38,
                "guidance": 2.24,
                "cls_temp": 0.03,
                "spd": base_spd,
            },
            {
                "label": "Phương án 2 • Nhấn nhá Giàu cảm xúc",
                "seed": 137,
                "temp": 0.52,
                "guidance": 2.06,
                "cls_temp": 0.06,
                "spd": round(max(0.58, base_spd * 0.97), 3),
            },
            {
                "label": "Phương án 3 • Trầm sâu & Cuốn hút",
                "seed": 289,
                "temp": 0.45,
                "guidance": 2.16,
                "cls_temp": 0.045,
                "spd": round(max(0.56, base_spd * 0.94), 3),
            },
        ]

        takes_out: List[Dict] = []
        for idx, rec in enumerate(take_recipes):
            wav_arr, sr = voice_engine.synthesize(
                raw_text=clean_txt,
                ref_path=ref_path,
                is_temp_ref=False,
                emotion=emotion or "normal",
                has_dedicated_emotion=has_dedicated,
                speed=rec["spd"],
                temperature=rec["temp"],
                denoise=True,
                render_device="auto",
                guidance_scale=rec["guidance"],
                num_steps=None,
                class_temperature=rec["cls_temp"],
                timbre_match=True,
                normalize_numbers=True,
                normalize_lufs=True,
                voice_fx=voice_fx or "clean",
                language=language or "vi",
                seed=rec["seed"],
                custom_ref_text=saved_ref_text,
            )
            out_wav = os.path.join(sess_dir, f"take_{idx}.wav")
            sf.write(out_wav, wav_arr, sr, subtype="PCM_16")
            metrics = analyze_audio_signal(wav_arr, sr=sr)
            metrics["source_type"] = "cloned"
            metrics["label"] = f"{sample_name} ({rec['label']})"
            takes_out.append(
                {
                    "take_index": idx,
                    "label": rec["label"],
                    "duration_sec": metrics.get("duration_sec", round(len(wav_arr) / float(sr), 2)),
                    "audio_url": f"/api/takes/{session_id}/{idx}/audio",
                    "metrics": metrics,
                }
            )

        meta_obj = {
            "session_id": session_id,
            "text": clean_txt,
            "sample_name": sample_name,
            "emotion": emotion or "normal",
            "created_at": int(time.time()),
            "takes": takes_out,
        }
        with open(os.path.join(sess_dir, "meta.json"), "w", encoding="utf-8") as mf:
            json.dump(meta_obj, mf, ensure_ascii=False, indent=2)
        return meta_obj

    def get_take_audio_file(self, session_id: str, take_index: int) -> Tuple[str, Dict, str]:
        safe_sid = re.sub(r"[^a-zA-Z0-9_-]+", "", session_id or "")
        sess_dir = os.path.join(JOBS_DIR, "_takes", safe_sid)
        wav_path = os.path.join(sess_dir, f"take_{int(take_index)}.wav")
        if not safe_sid or not os.path.isfile(wav_path):
            raise HTTPException(status_code=404, detail="Không tìm thấy phương án âm thanh yêu cầu.")
        metrics: Dict = {}
        meta_p = os.path.join(sess_dir, "meta.json")
        if os.path.isfile(meta_p):
            try:
                with open(meta_p, "r", encoding="utf-8") as mf:
                    mdata = json.load(mf)
                t_list = mdata.get("takes") or []
                if 0 <= int(take_index) < len(t_list):
                    metrics = t_list[int(take_index)].get("metrics") or {}
            except Exception:
                pass
        return wav_path, metrics, f"{BRAND_NAME}_Take{int(take_index) + 1}_{safe_sid[-6:]}"

    def apply_take_to_job_item(
        self,
        job_id: str,
        item_index: int,
        session_id: str,
        take_index: int,
    ) -> Dict:
        """Áp dụng tức thì phương án Take đã chọn vào câu thoại trong bàn dựng & tự ghép lại Master + .SRT."""
        take_wav, take_metrics, _ = self.get_take_audio_file(session_id, take_index)
        safe_sid = re.sub(r"[^a-zA-Z0-9_-]+", "", session_id or "")
        meta_p = os.path.join(JOBS_DIR, "_takes", safe_sid, "meta.json")
        take_meta = {}
        if os.path.isfile(meta_p):
            try:
                with open(meta_p, "r", encoding="utf-8") as mf:
                    take_meta = json.load(mf)
            except Exception:
                take_meta = {}

        with self._lock:
            job = self.jobs.get(job_id)
            if not job:
                raise HTTPException(status_code=404, detail="Không tìm thấy phiên thu cần cập nhật.")
            if job.get("status") in ("queued", "running"):
                raise HTTPException(status_code=400, detail="Phiên thu đang chạy, vui lòng đợi hoàn tất.")
            if item_index < 0 or item_index >= len(job["items"]):
                raise HTTPException(status_code=404, detail="Chỉ mục câu thoại không hợp lệ.")

            dst_wav = os.path.join(JOBS_DIR, job_id, f"item_{item_index:03d}.wav")
            os.makedirs(os.path.dirname(dst_wav), exist_ok=True)
            shutil.copy2(take_wav, dst_wav)

            target = job["items"][item_index]
            if take_meta.get("text"):
                target["line"] = take_meta["text"]
            if take_meta.get("sample_name"):
                target["speaker"] = take_meta["sample_name"]
                target["speaker_label"] = take_meta["sample_name"]
            if take_meta.get("emotion"):
                target["emotion"] = take_meta["emotion"]

            if not take_metrics:
                arr = load_mono_waveform(dst_wav, target_sr=OUTPUT_SAMPLE_RATE)
                take_metrics = analyze_audio_signal(arr, sr=OUTPUT_SAMPLE_RATE)
            target["metrics"] = take_metrics
            target["duration_sec"] = take_metrics.get("duration_sec")
            target["status"] = "completed"
            target["error"] = None
            job["completed_items"] = sum(1 for x in job["items"] if x.get("status") == "completed")
            job["updated_at"] = time.time()

        self._build_master_and_srt(job_id)
        with self._lock:
            self._save_persisted_jobs_unlocked()
            return json.loads(json.dumps(self._public_view(self.jobs[job_id])))

    def clear_finished_jobs(self) -> int:
        """Xóa toàn bộ các phiên kết quả âm thanh cũ đã hoàn tất/lỗi (giữ nguyên phiên đang chạy nếu có)."""
        removed = 0
        with self._lock:
            keep_ids = []
            for jid in self.job_order:
                jb = self.jobs.get(jid)
                if jb and jb.get("status") in ("queued", "running"):
                    keep_ids.append(jid)
                else:
                    self.jobs.pop(jid, None)
                    job_dir = os.path.join(JOBS_DIR, jid)
                    if os.path.isdir(job_dir):
                        shutil.rmtree(job_dir, ignore_errors=True)
                    removed += 1
            self.job_order = keep_ids
            self._save_persisted_jobs_unlocked()
        return removed

    # ------------------------------------------------------------------
    # XUẤT TIMELINE PREMIERE PRO / DAVINCI (.XML) & DỰ ÁN CAPCUT PC (.ZIP)
    # ------------------------------------------------------------------

    def export_timeline_package(self, job_id: str, editor_target: str = "premiere") -> Tuple[bytes, str]:
        from .timeline_exporter import build_capcut_pc_draft_zip, build_premiere_davinci_xml_zip

        job = self.get_job(job_id)
        std_srt, _ = self.get_srt_content(job_id, style="standard")
        short_srt = _build_short_tiktok_srt_bytes(job, max_words=4)
        tgt = (editor_target or "premiere").strip().lower()
        if tgt in ("capcut", "capcut_pc"):
            return build_capcut_pc_draft_zip(job, standard_srt=std_srt, short_srt=short_srt)
        return build_premiere_davinci_xml_zip(job, standard_srt=std_srt, short_srt=short_srt)

    # ------------------------------------------------------------------
    # HÀNG ĐỢI ĐA TẬP (MULTI-EPISODE RENDER QUEUE)
    # ------------------------------------------------------------------

    def create_multi_episode_batch(
        self,
        episodes: List[Dict],
        shared_params: Dict,
    ) -> Dict:
        """Xếp hàng từ 2 đến 15 tập kịch bản chạy nối tiếp tự động trên hàng đợi nền."""
        valid_eps = [
            ep for ep in (episodes or [])
            if isinstance(ep, dict) and str(ep.get("raw_text") or "").strip()
        ]
        if not valid_eps:
            raise HTTPException(status_code=400, detail="Vui lòng nhập ít nhất 1 tập kịch bản có nội dung.")
        if len(valid_eps) > 15:
            raise HTTPException(status_code=400, detail="Mỗi đợt xếp hàng tối đa 15 tập để đảm bảo bộ nhớ ổn định.")

        batch_group_id = time.strftime("ep_%Y%m%d_%H%M%S_") + uuid.uuid4().hex[:5]
        created_jobs: List[Dict] = []

        for idx, ep in enumerate(valid_eps):
            ep_title = str(ep.get("title") or f"Tập {idx + 1}").strip()[:100]
            ep_mode = str(ep.get("script_mode") or shared_params.get("script_mode") or "batch").strip().lower()
            jb = self.create_job(
                raw_text=str(ep["raw_text"]),
                is_batch=ep_mode in ("batch", "dialogue", "srt"),
                sample_name=shared_params.get("sample_name"),
                emotion=shared_params.get("emotion", "normal"),
                speed=float(shared_params.get("speed", 1.0)),
                temperature=float(shared_params.get("temperature", 0.30)),
                denoise=bool(shared_params.get("denoise", True)),
                render_device=str(shared_params.get("render_device", "auto")),
                guidance_scale=float(shared_params.get("guidance_scale", 2.45)),
                num_steps=shared_params.get("num_steps"),
                class_temperature=float(shared_params.get("class_temperature", 0.0)),
                timbre_match=bool(shared_params.get("timbre_match", False)),
                normalize_numbers=bool(shared_params.get("normalize_numbers", True)),
                seed=int(shared_params.get("seed", 42)),
                preset_id=str(shared_params.get("preset_id", "similarity")),
                script_mode=ep_mode,
                normalize_lufs=bool(shared_params.get("normalize_lufs", True)),
                voice_fx=str(shared_params.get("voice_fx", "clean")),
                dialogue_gap_sec=float(shared_params.get("dialogue_gap_sec", 0.38)),
                language=str(shared_params.get("language", "vi")),
                batch_group_id=batch_group_id,
                episode_title=ep_title,
                episode_index=idx + 1,
            )
            created_jobs.append(jb)

        return self.get_episode_batch_status(batch_group_id)

    def get_episode_batch_status(self, batch_group_id: str) -> Dict:
        clean_gid = (batch_group_id or "").strip()
        if not clean_gid:
            raise HTTPException(status_code=400, detail="Mã hàng đợi đa tập không hợp lệ.")
        with self._lock:
            matched = [
                json.loads(json.dumps(self._public_view(self.jobs[jid])))
                for jid in self.job_order
                if jid in self.jobs and self.jobs[jid].get("batch_group_id") == clean_gid
            ]
        if not matched:
            raise HTTPException(status_code=404, detail="Không tìm thấy hàng đợi đa tập yêu cầu.")

        matched.sort(key=lambda x: int(x.get("episode_index") or 0))
        done_eps = sum(1 for x in matched if x.get("status") == "completed")
        running_eps = sum(1 for x in matched if x.get("status") in ("queued", "running"))
        overall_status = "running" if running_eps > 0 else ("completed" if done_eps > 0 else "failed")

        ep_summaries = [
            {
                "job_id": jb["job_id"],
                "episode_index": jb.get("episode_index") or (i + 1),
                "episode_title": jb.get("episode_title") or f"Tập {i + 1}",
                "status": jb.get("status"),
                "mode": jb.get("mode"),
                "voice_label": jb.get("voice_label"),
                "completed_items": jb.get("completed_items", 0),
                "total_items": jb.get("total_items", 1),
                "master_audio_url": jb.get("master_audio_url"),
                "srt_url": jb.get("srt_url"),
                "duration_sec": (jb.get("master_metrics") or {}).get("duration_sec") or 0.0,
                "error": jb.get("error"),
            }
            for i, jb in enumerate(matched)
        ]
        return {
            "batch_group_id": clean_gid,
            "status": overall_status,
            "total_episodes": len(matched),
            "completed_episodes": done_eps,
            "episodes": ep_summaries,
        }

    def build_episode_batch_zip_bytes(self, batch_group_id: str, audio_format: str = "wav") -> Tuple[bytes, str]:
        batch_info = self.get_episode_batch_status(batch_group_id)
        req_fmt = "mp3" if (audio_format or "wav").strip().lower() == "mp3" else "wav"
        buf = io.BytesIO()
        added_eps = 0

        with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            for ep in batch_info["episodes"]:
                if ep["status"] != "completed":
                    continue
                jid = ep["job_id"]
                ep_num = int(ep["episode_index"])
                ep_slug = _ascii_slug(ep["episode_title"], max_len=28, fallback=f"Tap_{ep_num:02d}")
                folder = f"{ep_num:02d}_{ep_slug}"

                job = self.get_job(jid)
                job_dir = os.path.join(JOBS_DIR, jid)
                master_path = os.path.join(job_dir, "master_full.wav")
                srt_path = os.path.join(job_dir, "subtitles.srt")
                if not os.path.isfile(master_path):
                    try:
                        self._build_master_and_srt(jid)
                        job = self.get_job(jid)
                    except Exception:
                        pass

                if os.path.isfile(master_path):
                    if req_fmt == "mp3":
                        m_wav = load_mono_waveform(master_path, target_sr=OUTPUT_SAMPLE_RATE)
                        m_bytes, _, ext = encode_audio_bytes(m_wav, sr=OUTPUT_SAMPLE_RATE, fmt="mp3")
                        zf.writestr(f"{folder}/00_Master.{ext}", m_bytes)
                    else:
                        zf.write(master_path, arcname=f"{folder}/00_Master.wav")
                    added_eps += 1

                if os.path.isfile(srt_path):
                    zf.write(srt_path, arcname=f"{folder}/00_PhuDe_Chuan.srt")
                short_srt = _build_short_tiktok_srt_bytes(job, max_words=4)
                if short_srt:
                    zf.writestr(f"{folder}/00_PhuDe_TikTok.srt", short_srt)

        if added_eps == 0:
            raise HTTPException(status_code=400, detail="Chưa có tập nào hoàn tất để tải gói ZIP.")

        return buf.getvalue(), f"{BRAND_NAME}_TronBo_{added_eps}Tap_{req_fmt.upper()}_{batch_group_id[-5:]}.zip"


# Singleton quản lý tiến trình chạy ngầm toàn hệ thống
job_manager = BackgroundJobManager()
