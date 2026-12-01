"""
================================================================================
MODULE: job_manager.py (Quản lý Tiến trình Tạo Giọng Chạy Ngầm Bền Vững)
ĐÂY LÀ MODULE GÌ:
    Đảm bảo khi người dùng bấm "Tạo Giọng Thoại AI" (cả Câu đơn lẫn Hàng loạt),
    quá trình tổng hợp sẽ chạy độc lập trên luồng nền (Background Worker Thread) của Server
    và lưu kết quả bền vững xuống ổ cứng (`samples/.jobs/`):
    - Dù người dùng chuyển sang tab khác, tải lại trang (F5), mất Wi-Fi tạm thời hay
      đóng hẳn trình duyệt đi ra ngoài, tiến trình vẫn tiếp tục chạy cho tới khi xong 100%.
    - Khi người dùng mở lại giao diện, hệ thống tự động đồng bộ lại tiến độ đang chạy
      hoặc trả về đầy đủ file âm thanh + thông số sóng/phổ đã hoàn tất.

HƯỚNG PHÁT TRIỂN TIẾP:
    - Bổ sung danh sách "Lịch sử các phiên tạo thoại" (Job History Drawer) từ `self.jobs`
      để người dùng xem lại 15 lần tạo giọng gần nhất.
    - Nâng cấp lên hàng đợi phân tán (Redis/Celery) nếu mở rộng cụm nhiều máy chủ GPU.
================================================================================
"""

import io
import json
import os
import queue
import re
import shutil
import threading
import time
import uuid
import zipfile
from typing import Dict, List, Optional

import soundfile as sf
from fastapi import HTTPException

from .audio_analyzer import analyze_audio_signal
from .config import JOBS_DIR, MAX_STORED_JOBS
from .engine import voice_engine


class BackgroundJobManager:
    """Điều phối hàng đợi chạy ngầm và lưu trữ bền vững kết quả tạo giọng nói."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._queue: "queue.Queue[str]" = queue.Queue()
        self._index_file = os.path.join(JOBS_DIR, "jobs_index.json")
        self.jobs: Dict[str, Dict] = {}
        self.job_order: List[str] = []

        self._load_persisted_jobs()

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
                # Nếu máy chủ từng bị tắt đột ngột khi đang chạy dở, đánh dấu lại trạng thái rõ ràng
                if job.get("status") in ("queued", "running"):
                    if job.get("completed_items", 0) > 0:
                        job["status"] = "completed"
                        job["error"] = "Máy chủ từng khởi động lại giữa chừng (đã giữ lại các câu hoàn tất)."
                    else:
                        job["status"] = "failed"
                        job["error"] = "Tiến trình bị dừng do máy chủ tắt trước khi hoàn thành."
                self.jobs[jid] = job
                self.job_order.append(jid)
        except Exception as exc:
            print(f"[JobManager] Khong the doc jobs_index.json cu: {exc}")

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
        """Giữ tối đa MAX_STORED_JOBS phiên gần nhất để tiết kiệm dung lượng đĩa."""
        while len(self.job_order) > MAX_STORED_JOBS:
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
    # Khởi tạo Job mới & Xử lý Luồng ngầm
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
        guidance_scale: float = 2.15,
        num_steps: Optional[int] = None,
        class_temperature: float = 0.08,
        timbre_match: bool = True,
        normalize_numbers: bool = True,
        seed: int = 42,
        preset_id: str = "natural",
        custom_ref_text: Optional[str] = None,
        uploaded_bytes: Optional[bytes] = None,
        uploaded_ext: str = ".wav",
    ) -> Dict:
        def _has_speakable_content(s: str) -> bool:
            # Bỏ qua các dòng chỉ chứa gạch ngang phân cách ('---', '***') hoặc toàn dấu câu trống
            if re.search(r"\[[^\[\]]+\]", s):
                return True
            return bool(re.search(r"[0-9A-Za-zÀ-ỹ]", s))

        if is_batch:
            lines = [ln.strip() for ln in raw_text.splitlines() if ln.strip() and _has_speakable_content(ln)]
        else:
            cleaned = raw_text.strip()
            lines = [cleaned] if (cleaned and _has_speakable_content(cleaned)) else []

        if not lines:
            raise HTTPException(status_code=400, detail="Vui lòng nhập nội dung kịch bản lồng tiếng.")

        job_id = time.strftime("%Y%m%d_%H%M%S") + "_" + uuid.uuid4().hex[:6]
        job_dir = os.path.join(JOBS_DIR, job_id)
        os.makedirs(job_dir, exist_ok=True)

        is_temp_ref = False
        has_dedicated_emotion = False
        resolved_ref_text = (custom_ref_text or "").strip() or None
        if sample_name:
            ref_path, actual_emotion = voice_engine.resolve_profile_wav_path(sample_name, emotion or "normal")
            has_dedicated_emotion = voice_engine.has_dedicated_emotion_sample(sample_name, emotion or "normal")
            if not resolved_ref_text:
                resolved_ref_text = voice_engine.get_saved_profile_transcript(sample_name, actual_emotion)
            voice_label = sample_name
        elif uploaded_bytes:
            ext = uploaded_ext if uploaded_ext.startswith(".") else f".{uploaded_ext}"
            ref_path = os.path.join(job_dir, f"ref_upload{ext}")
            with open(ref_path, "wb") as f:
                f.write(uploaded_bytes)
            is_temp_ref = True
            has_dedicated_emotion = (emotion or "normal") == "normal"
            voice_label = "Giọng tải lên"
        else:
            shutil.rmtree(job_dir, ignore_errors=True)
            raise HTTPException(status_code=400, detail="Vui lòng chọn nhân vật hoặc tải file giọng mẫu.")

        now = time.time()
        items = [
            {
                "index": idx,
                "line": line_text,
                "status": "pending",
                "audio_url": None,
                "metrics": None,
                "error": None,
            }
            for idx, line_text in enumerate(lines)
        ]

        job_record = {
            "job_id": job_id,
            "mode": "batch" if is_batch else "single",
            "status": "queued",
            "created_at": now,
            "updated_at": now,
            "voice_label": voice_label,
            "ref_path": ref_path,
            "is_temp_ref": is_temp_ref,
            "has_dedicated_emotion": has_dedicated_emotion,
            "params": {
                "raw_text": raw_text,
                "is_batch": is_batch,
                "sample_name": sample_name or "",
                "emotion": emotion or "normal",
                "speed": float(speed),
                "temperature": float(temperature),
                "denoise": bool(denoise),
                "render_device": render_device or "auto",
                "guidance_scale": float(guidance_scale),
                "num_steps": int(num_steps) if num_steps else 0,
                "class_temperature": float(class_temperature),
                "timbre_match": bool(timbre_match),
                "normalize_numbers": bool(normalize_numbers),
                "seed": int(seed) if seed is not None else 42,
                "preset_id": preset_id or "natural",
                "custom_ref_text": resolved_ref_text or "",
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
            self._prune_old_jobs_unlocked()
            self._save_persisted_jobs_unlocked()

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

    def _execute_job(self, job_id: str) -> None:
        with self._lock:
            job = self.jobs.get(job_id)
            if not job:
                return
            job["status"] = "running"
            job["updated_at"] = time.time()
            self._save_persisted_jobs_unlocked()

        # Nếu mô hình AI đang trong quá trình khởi động lần đầu, tự động đợi đến khi sẵn sàng
        wait_loops = 0
        while voice_engine.loading and wait_loops < 120:
            time.sleep(1.0)
            wait_loops += 1

        job_dir = os.path.join(JOBS_DIR, job_id)
        os.makedirs(job_dir, exist_ok=True)

        params = job["params"]
        ref_path = job["ref_path"]
        is_temp_ref = bool(job.get("is_temp_ref", False))
        success_count = 0
        last_err: Optional[str] = None

        for idx, item in enumerate(job["items"]):
            if item.get("status") == "completed":
                success_count += 1
                continue

            with self._lock:
                job["current_index"] = idx + 1
                item["status"] = "running"
                job["updated_at"] = time.time()

            try:
                base_seed = int(params.get("seed", 42))
                retry_n = int(item.get("retry_count", 0))
                effective_seed = (base_seed + retry_n * 97) if base_seed > 0 else None

                wav_1d, sr = voice_engine.synthesize(
                    raw_text=item["line"],
                    ref_path=ref_path,
                    is_temp_ref=is_temp_ref,
                    emotion=params.get("emotion", "normal"),
                    has_dedicated_emotion=bool(job.get("has_dedicated_emotion", False)),
                    speed=params["speed"],
                    temperature=params["temperature"],
                    denoise=params["denoise"],
                    render_device=params["render_device"],
                    guidance_scale=params.get("guidance_scale", 2.15),
                    num_steps=params.get("num_steps") or None,
                    class_temperature=params.get("class_temperature", 0.08),
                    timbre_match=params.get("timbre_match", True),
                    normalize_numbers=params.get("normalize_numbers", True),
                    seed=effective_seed,
                    custom_ref_text=params.get("custom_ref_text") or None,
                )

                metrics = analyze_audio_signal(wav_1d, sr=sr)
                metrics["source_type"] = "cloned"
                metrics["label"] = job["voice_label"]

                out_wav_path = os.path.join(job_dir, f"item_{idx:03d}.wav")
                sf.write(out_wav_path, wav_1d, sr, format="WAV", subtype="PCM_16")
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

        with self._lock:
            if success_count > 0:
                job["status"] = "completed"
                job["error"] = None if success_count == len(job["items"]) else last_err
            else:
                job["status"] = "failed"
                job["error"] = last_err or "Không thể tạo giọng nói."
            job["current_index"] = 0
            job["updated_at"] = time.time()
            self._save_persisted_jobs_unlocked()

    # ------------------------------------------------------------------
    # Truy vấn Trạng thái & Xuất File Âm thanh / ZIP
    # ------------------------------------------------------------------

    @staticmethod
    def _public_view(job: Dict) -> Dict:
        """Ẩn đường dẫn nội bộ máy chủ (`ref_path`) khi trả JSON về trình duyệt."""
        return {k: v for k, v in job.items() if k not in ("ref_path", "is_temp_ref")}

    def get_job(self, job_id: str) -> Dict:
        with self._lock:
            job = self.jobs.get(job_id)
            if not job:
                raise HTTPException(status_code=404, detail="Không tìm thấy tiến trình yêu cầu.")
            return json.loads(json.dumps(self._public_view(job)))

    def get_latest_job(self) -> Optional[Dict]:
        """Ưu tiên trả về tiến trình đang chạy; nếu không có thì trả về tiến trình mới nhất."""
        with self._lock:
            if not self.job_order:
                return None
            for jid in reversed(self.job_order):
                jb = self.jobs.get(jid)
                if jb and jb.get("status") in ("queued", "running"):
                    return json.loads(json.dumps(self._public_view(jb)))
            latest = self.jobs.get(self.job_order[-1])
            return json.loads(json.dumps(self._public_view(latest))) if latest else None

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

    def get_item_audio_file(self, job_id: str, item_index: int) -> tuple[str, Dict]:
        with self._lock:
            job = self.jobs.get(job_id)
            if not job:
                raise HTTPException(status_code=404, detail="Không tìm thấy tiến trình.")
            if item_index < 0 or item_index >= len(job["items"]):
                raise HTTPException(status_code=404, detail="Chỉ mục câu thoại không hợp lệ.")
            metrics = job["items"][item_index].get("metrics") or {}

        wav_path = os.path.join(JOBS_DIR, job_id, f"item_{item_index:03d}.wav")
        if not os.path.isfile(wav_path):
            raise HTTPException(status_code=404, detail="File âm thanh chưa sẵn sàng hoặc đã bị xóa.")
        return wav_path, metrics

    def retry_single_item(self, job_id: str, item_index: int) -> Dict:
        """
        Tạo lại riêng 1 câu lẻ trong danh sách Hàng loạt (giữ nguyên toàn bộ các câu đã xong khác).
        """
        with self._lock:
            job = self.jobs.get(job_id)
            if not job:
                raise HTTPException(status_code=404, detail="Không tìm thấy tiến trình.")
            if job.get("status") in ("queued", "running"):
                raise HTTPException(status_code=400, detail="Tiến trình đang chạy, vui lòng đợi xong câu hiện tại.")
            if item_index < 0 or item_index >= len(job["items"]):
                raise HTTPException(status_code=404, detail="Chỉ mục câu thoại không hợp lệ.")
            if not os.path.exists(job.get("ref_path", "")):
                raise HTTPException(status_code=400, detail="File mẫu gốc của phiên tạm đã hết hạn, hãy bấm Tạo mới.")

            target = job["items"][item_index]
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

    def build_batch_zip_bytes(self, job_id: str) -> tuple[bytes, str]:
        job = self.get_job(job_id)
        job_dir = os.path.join(JOBS_DIR, job_id)
        buf = io.BytesIO()
        added = 0

        with zipfile.ZipFile(buf, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
            import unicodedata

            for item in job["items"]:
                idx = item["index"]
                wav_path = os.path.join(job_dir, f"item_{idx:03d}.wav")
                if item["status"] == "completed" and os.path.isfile(wav_path):
                    # Bỏ các thẻ diễn xuất [sụt sịt], [nghỉ 0.5s] và chuyển Tiếng Việt có dấu sang không dấu đẹp mắt
                    clean_line = re.sub(r"\[[^\[\]]*\]", " ", item["line"])
                    clean_line = clean_line.replace("đ", "d").replace("Đ", "D")
                    ascii_line = (
                        unicodedata.normalize("NFKD", clean_line)
                        .encode("ascii", "ignore")
                        .decode("ascii")
                    )
                    safe_slug = re.sub(r"[^a-zA-Z0-9]+", "_", ascii_line).strip("_").lower()[:36]
                    if not safe_slug:
                        safe_slug = f"cau_{idx + 1}"
                    arcname = f"{idx + 1:02d}_{safe_slug}.wav"
                    zf.write(wav_path, arcname=arcname)
                    added += 1

        if added == 0:
            raise HTTPException(status_code=400, detail="Chưa có file âm thanh hoàn tất để nén ZIP.")

        voice_slug = re.sub(r"[^a-zA-Z0-9]+", "_", job.get("voice_label") or "Voice").strip("_") or "Voice"
        return buf.getvalue(), f"ChaosStudio_{voice_slug}_{job_id[-6:]}.zip"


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


# Singleton quản lý tiến trình chạy ngầm toàn hệ thống
job_manager = BackgroundJobManager()

