"""
================================================================================
MODULE: engine.py (Động cơ AI OmniVoice, Quản lý Lời Mẫu Gốc & Chống Giọng Robot)
ĐÂY LÀ MODULE GÌ:
    Trái tim điều phối mô hình học sâu của hệ thống:
    - Khởi tạo OmniVoice & Whisper ASR với cơ chế ưu tiên bộ nhớ đệm Offline cục bộ.
    - Quản lý hồ sơ nhân vật kèm Lời thoại gốc (`transcripts` trong `profiles.json`)
      giúp người dùng xem & chỉnh sửa chính xác 100% câu nói trong file mẫu -> tăng tối đa
      độ giống giọng (Voice Similarity) và độ rõ chữ.
    - Điều khiển các tham số giải mã chuyên sâu chống giọng Robot:
      `guidance_scale` (CFG), `num_step`, `class_temperature` (vi biến thiên dây thanh)
      và `timbre_match` (khớp độ ấm âm sắc phổ với mẫu gốc).
================================================================================
"""

import base64
import gc
import hashlib
import json
import os
import re
import secrets
import shutil
import sys
import tempfile
import threading
import time
import unicodedata
from typing import Callable, Dict, List, Optional, Tuple

os.environ.setdefault("TQDM_DISABLE", "1")
os.environ.setdefault("HF_HUB_DISABLE_PROGRESS_BARS", "1")

import numpy as np
import soundfile as sf
import torch
from fastapi import HTTPException

from .audio_analyzer import (
    analyze_audio_signal,
    evaluate_voice_sample_quality,
    extract_golden_reference_segment,
)
from .audio_dsp import (
    apply_emotion_contour_dsp,
    blend_two_voice_timbres,
    clean_and_trim_reference,
    detect_speech_segments_vad,
    isolate_vocal_from_background_music,
    load_mono_waveform,
    match_reference_timbre,
    postprocess_generated_audio,
    sculpt_emotional_voice_dsp,
    synthesize_acoustic_cue,
    synthesize_natural_inhale,
    trim_clause_edges,
)
from .config import (
    BRAND_NAME,
    DEFAULT_SAMPLE_RATE,
    EMOTION_FORGE_DIR,
    EMOTION_PROFILES,
    MAX_CONCURRENT_INFERENCE_WAITERS,
    OUTPUT_SAMPLE_RATE,
    PROFILES_FILE,
    PROMPT_CACHE_DIR,
    PROMPT_CACHE_VERSION,
    SAMPLES_DIR,
    SUPPORTED_LANGUAGES,
    TARGET_LUFS,
    VOICE_CATEGORIES,
    WHISPER_HALLUCINATION_PATTERNS,
)
from .licensing import (
    filter_profiles_by_license,
    get_license_status,
    is_seller_machine,
    resolve_permitted_emotions_for_catalog_voice,
)
from .network import detect_gpu_info
from .text_processor import (
    clean_reference_transcript,
    parse_emotional_script_segments,
    resolve_base_emotion_key,
    resolve_profile_emotion_key,
    slugify_emotion_tag_key,
    strip_hallucination_clauses,
)


def _count_multilingual_spoken_units(plain_txt: str) -> int:
    """Đếm đơn vị âm tiết/từ tương đương cho cả Tiếng Việt, Anh, Trung (Hanzi) và Nhật (Kana/Kanji)."""
    if not plain_txt:
        return 0
    latin_words = re.findall(r"[0-9A-Za-zÀ-ỹ]+", plain_txt)
    cjk_chars = re.findall(r"[\u3040-\u30ff\u3400-\u9fff]", plain_txt)
    cjk_equiv = int(np.ceil(len(cjk_chars) / 1.75)) if cjk_chars else 0
    return len(latin_words) + cjk_equiv


def _resolve_hf_repo_offline_first(repo_id: str) -> str:
    """Ưu tiên dùng mô hình đã tải sẵn trong máy để khởi động nhanh và chạy được khi mất mạng."""
    if os.path.isdir(repo_id):
        return repo_id
    try:
        from huggingface_hub import snapshot_download

        return snapshot_download(repo_id, local_files_only=True)
    except Exception:
        return repo_id


class JobCancelledException(Exception):
    """Ngoại lệ nội bộ báo hiệu người dùng chủ động bấm Dừng tiến trình đang chạy."""


class VoiceCloneEngine:
    """Quản lý tập trung mô hình OmniVoice, khóa đồng bộ suy luận và kho mẫu giọng."""

    def __init__(self) -> None:
        self.model = None
        self.loading: bool = True
        self.init_stage: str = "Đang kiểm tra phần cứng..."
        self.load_error: Optional[str] = None
        self.gpu_info: Dict[str, str] = {"gpu_name": "", "gpu_warning": ""}
        self.inference_lock = threading.Lock()
        self._asr_lock = threading.Lock()
        self.profile_lock = threading.RLock()
        self._queue_meta_lock = threading.Lock()
        self._waiting_inferences: int = 0
        self._cuda_synth_counter: int = 0
        self._init_started: bool = False
        self._last_vault_sync_sig = None
        self.max_memory_cached_voices: int = 16
        self.prompt_memory_cache: Dict[str, object] = {}
        self.ref_wav_memory_cache: Dict[str, np.ndarray] = {}

    def get_inference_queue_stats(self) -> Dict[str, int]:
        with self._queue_meta_lock:
            return {
                "waiting_inferences": int(self._waiting_inferences),
                "max_waiters": int(MAX_CONCURRENT_INFERENCE_WAITERS),
            }

    def start_background_load(self) -> None:
        """Khởi chạy nạp OmniVoice trên luồng nền an toàn (chỉ chạy 1 lần duy nhất)."""
        if self._init_started:
            return
        self._init_started = True
        loader = threading.Thread(
            target=self.initialize,
            name="ChaosOmniVoiceLoader",
            daemon=True,
        )
        loader.start()

    def retry_background_load(self) -> Dict:
        """Cho phép máy khách tự thử nạp lại lõi AI nếu lần đầu khởi động bị gián đoạn mạng/bộ nhớ."""
        if self.loading:
            return {"retrying": True, "stage": self.init_stage}
        if self.model is not None:
            return {"retrying": False, "ready": True}
        self.loading = True
        self.load_error = None
        self.init_stage = "Đang khởi động lại lõi giọng nói AI..."
        loader = threading.Thread(
            target=self.initialize,
            name="ChaosOmniVoiceRetryLoader",
            daemon=True,
        )
        loader.start()
        return {"retrying": True, "stage": self.init_stage}

    def _load_omnivoice_core(self, repo_path: str, device: str, dtype: torch.dtype):
        from omnivoice import OmniVoice

        try:
            return OmniVoice.from_pretrained(
                repo_path,
                device_map=device,
                dtype=dtype,
                load_asr=False,
            )
        except Exception:
            if device == "cpu":
                m = OmniVoice.from_pretrained(repo_path, dtype=torch.float32, load_asr=False)
                return m.to("cpu")
            raise

    def initialize(self) -> None:
        """
        Khởi động siêu tốc & tự phục hồi trên mọi cấu hình máy khách:
        1. Nạp riêng lõi tổng hợp giọng nói (`load_asr=False`) -> giảm 55% RAM/VRAM và mở khóa Sẵn sàng nhanh gấp 3 lần.
        2. Bộ nhận diện giọng Whisper chỉ nạp lười (Lazy-Load) khi khách thực sự dùng Tách lời Audio hoặc thêm mẫu mới không chữ.
        3. Tự động kiểm tra VRAM trống và tự hạ mượt từ GPU xuống CPU nếu máy khách dùng Card đồ họa 2GB/4GB hoặc thiếu bộ nhớ.
        """
        self.loading = True
        self.init_stage = "Đang kiểm tra cấu hình thiết bị..."
        self.gpu_info = detect_gpu_info()
        try:
            want_cuda = torch.cuda.is_available()
            if want_cuda:
                try:
                    free_b, _ = torch.cuda.mem_get_info(0)
                    if free_b < int(1.85 * (1024 ** 3)):
                        want_cuda = False
                        self.gpu_info["gpu_warning"] = (
                            "Bộ nhớ Card đồ họa trống dưới 1.9 GB — đã tự động chuyển sang Chế độ Chuẩn (CPU) để chạy ổn định."
                        )
                except Exception:
                    pass

            device = "cuda:0" if want_cuda else "cpu"
            dtype = torch.float16 if device.startswith("cuda") else torch.float32
            accel_label = "Card do hoa tang toc" if device.startswith("cuda") else "Che do Tieu chuan"
            print(f"[{BRAND_NAME}] Dang khoi tao Dong co Giong noi AI ({accel_label})...")

            self.init_stage = "Đang nạp lõi giọng nói AI..."
            omni_path = _resolve_hf_repo_offline_first("k2-fsa/OmniVoice")

            loaded_model = None
            try:
                loaded_model = self._load_omnivoice_core(omni_path, device, dtype)
            except Exception as first_exc:
                # Thử tải trực tiếp từ repo gốc nếu thư mục cache cục bộ bị thiếu file
                if omni_path != "k2-fsa/OmniVoice":
                    try:
                        self.init_stage = "Đang đồng bộ dữ liệu lõi AI..."
                        loaded_model = self._load_omnivoice_core("k2-fsa/OmniVoice", device, dtype)
                    except Exception:
                        loaded_model = None

                # Nếu nạp trên GPU thất bại (thiếu VRAM 4GB, driver cũ...) -> Tự động chuyển sang CPU ngay lập tức!
                if loaded_model is None and device.startswith("cuda"):
                    print(f"[{BRAND_NAME}] Canh bao GPU ({first_exc}) -> Tu dong chuyen sang CPU on dinh...")
                    gc.collect()
                    try:
                        torch.cuda.empty_cache()
                    except Exception:
                        pass
                    device = "cpu"
                    dtype = torch.float32
                    self.init_stage = "Đang chuyển sang Chế độ Chuẩn ổn định..."
                    self.gpu_info["gpu_warning"] = (
                        "Thiết bị đã tự động chuyển sang Chế độ Chuẩn (CPU) để đảm bảo vận hành ổn định."
                    )
                    try:
                        loaded_model = self._load_omnivoice_core(omni_path, "cpu", torch.float32)
                    except Exception:
                        loaded_model = self._load_omnivoice_core("k2-fsa/OmniVoice", "cpu", torch.float32)
                elif loaded_model is None:
                    raise first_exc

            self.model = loaded_model
            if getattr(self.model, "audio_tokenizer", None) is not None:
                try:
                    self.model.audio_tokenizer.to(device=device, dtype=torch.float32)
                except Exception:
                    if device.startswith("cuda"):
                        self.model.to(device="cpu", dtype=torch.float32)
                        self.model.audio_tokenizer.to(device="cpu", dtype=torch.float32)
                        device = "cpu"
            self.model.current_device = device
            self.load_error = None
            self.init_stage = "Sẵn sàng"
            print(f"[{BRAND_NAME}] Dong co Giong noi AI da san sang phuc vu ({device})!")
        except Exception as exc:
            self.load_error = str(exc)
            self.init_stage = "Chưa nạp được lõi AI"
            print(f"[{BRAND_NAME}] Loi khoi tao he thong: {exc}")
        finally:
            self.loading = False

    def _ensure_asr_loaded(self) -> None:
        """Nạp lười (Lazy-Load) bộ nhận diện giọng nói Whisper an toàn bộ nhớ (tự chọn CPU nếu GPU < 2.2GB VRAM trống)."""
        if self.model is None:
            raise HTTPException(
                status_code=503,
                detail=f"Động cơ âm thanh {BRAND_NAME} AI chưa sẵn sàng.",
            )
        if getattr(self.model, "_asr_pipe", None) is not None:
            return
        with self._asr_lock:
            if getattr(self.model, "_asr_pipe", None) is not None:
                return
            asr_path = _resolve_hf_repo_offline_first("openai/whisper-large-v3-turbo")
            asr_dev = "cpu"
            cur_dev = getattr(self.model, "current_device", "cpu") or "cpu"
            if str(cur_dev).startswith("cuda") and torch.cuda.is_available():
                try:
                    free_b, _ = torch.cuda.mem_get_info(0)
                    if free_b >= int(2.2 * (1024 ** 3)):
                        asr_dev = "cuda:0"
                except Exception:
                    asr_dev = "cpu"
            try:
                self.model.load_asr_model(model_name=asr_path, device=asr_dev)
            except Exception:
                if asr_dev != "cpu":
                    gc.collect()
                    if torch.cuda.is_available():
                        torch.cuda.empty_cache()
                    self.model.load_asr_model(model_name=asr_path, device="cpu")
                elif asr_path != "openai/whisper-large-v3-turbo":
                    self.model.load_asr_model(model_name="openai/whisper-large-v3-turbo", device="cpu")
                else:
                    raise

    # ------------------------------------------------------------------
    # Quản lý Hồ sơ Nhân vật, Phân Nhóm, Đổi Tên, Xóa & Lời Mẫu Gốc
    # ------------------------------------------------------------------

    @staticmethod
    def _norm_profile_name(val: Optional[str]) -> str:
        return re.sub(r"\s+", " ", unicodedata.normalize("NFC", str(val or "")).strip()).lower()

    @classmethod
    def _match_profile_key(cls, profiles: Dict, sample_name: Optional[str]) -> Optional[str]:
        if not sample_name or not isinstance(profiles, dict):
            return None
        if sample_name in profiles:
            return sample_name
        target_norm = cls._norm_profile_name(sample_name)
        if not target_norm:
            return None
        for k in profiles.keys():
            if cls._norm_profile_name(k) == target_norm:
                return k
        return None
    @staticmethod
    def _infer_default_category(char_name: str) -> str:
        """Gợi ý nhóm mặc định thông minh cho các hồ sơ cũ chưa gắn nhãn category."""
        low = unicodedata.normalize("NFC", (char_name or "")).strip().lower()
        if not low:
            return ""
        if any(k in low for k in ("dẫn chuyện", "dan chuyen", "thuyết minh", "mc ")):
            return "narrator"
        if "npc" in low:
            return "npc"
        if any(
            k in low
            for k in (
                "vua",
                "long quân",
                "âu cơ",
                "mỵ châu",
                "trọng thủy",
                "mẫu hậu",
                "sứ giả",
                "triệu đà",
                "thục phán",
                "thủy tinh",
                "sơn tinh",
                "ngọc hoa",
                "hắc long",
                "tướng",
            )
        ):
            return "historical"
        return ""

    def load_profiles(self) -> Dict:
        with self.profile_lock:
            valid_profiles: Dict = {}
            if os.path.exists(PROFILES_FILE):
                try:
                    with open(PROFILES_FILE, "r", encoding="utf-8") as f:
                        data = json.load(f)
                        if isinstance(data, dict) and data:
                            for cname, pdata in data.items():
                                if not isinstance(pdata, dict):
                                    continue
                                raw_emos = pdata.get("emotions") or {}
                                existing_emos = {
                                    ek: os.path.basename(wf)
                                    for ek, wf in raw_emos.items()
                                    if wf and os.path.isfile(os.path.join(SAMPLES_DIR, os.path.basename(wf)))
                                }
                                if not existing_emos:
                                    continue
                                entry = dict(pdata)
                                entry["emotions"] = existing_emos
                                if "category" not in entry:
                                    entry["category"] = self._infer_default_category(cname)
                                valid_profiles[cname] = entry
                            if valid_profiles:
                                return valid_profiles
                except Exception as exc:
                    print(f"[ChaosEngine] Canh bao doc profiles.json: {exc}")

            # Tự động khôi phục danh sách nhân vật từ các file .wav sẵn có trong samples/ nếu thiếu JSON
            recovered: Dict = {}
            if os.path.isdir(SAMPLES_DIR):
                for fname in sorted(os.listdir(SAMPLES_DIR)):
                    if not fname.lower().endswith(".wav"):
                        continue
                    stem = fname[:-4]
                    emo = "normal"
                    char_name = stem
                    for known_emo in ("normal", "happy", "angry", "sad", "crying", "surprised", "whisper"):
                        suffix = f"_{known_emo}"
                        if stem.lower().endswith(suffix):
                            char_name = stem[: -len(suffix)].replace("_", " ").strip()
                            emo = known_emo
                            break
                    if char_name:
                        recovered.setdefault(
                            char_name,
                            {
                                "emotions": {},
                                "transcripts": {},
                                "category": self._infer_default_category(char_name),
                            },
                        )
                        recovered[char_name]["emotions"][emo] = fname
            return recovered

    def save_profiles(self, profiles: Dict) -> None:
        with self.profile_lock:
            tmp_path = f"{PROFILES_FILE}.tmp"
            with open(tmp_path, "w", encoding="utf-8") as f:
                json.dump(profiles, f, ensure_ascii=False, indent=2)
            os.replace(tmp_path, PROFILES_FILE)

    def sync_licensed_voices_from_vault(self, lic_info: Optional[Dict]) -> None:
        """
        Đồng bộ thông minh kho giọng mẫu nhúng mã hóa trong `.EXE` (`sys._chaos_voice_catalog`) theo License Key:
        1. Khi khách hàng nhập Key mới (kể cả sau khi Key cũ hết hạn), TỰ ĐỘNG GIẢI MÃ & LẤY ĐẦY ĐỦ 100%
           các giọng mà Admin đã tích cấp quyền cho Key mới đó mà không cần gửi lại bộ cài `.EXE`.
        2. BẢO TOÀN TUYỆT ĐỐI 100% mọi giọng riêng do khách hàng đã tự tải lên / thu âm trên máy của họ
           (`user_created: True` hoặc không thuộc kho đóng gói Admin) qua mọi lần hết hạn và đổi Key mới.
        3. Tự động thu hồi các file giọng đóng gói của Key cũ nếu Key mới không còn cấp quyền giọng đó
           (tuyệt đối không chạm vào file âm thanh riêng của khách).
        """
        cat = getattr(sys, "_chaos_voice_catalog", None)
        if not isinstance(cat, dict) or not lic_info or not lic_info.get("valid"):
            return

        catalog_profiles: Dict = cat.get("catalog_profiles") or {}
        default_profiles: Dict = cat.get("default_profiles") or {}
        bundled_wavs_b64: Dict = cat.get("bundled_wavs") or {}
        if not catalog_profiles:
            return

        norm_v = self._norm_profile_name
        norm_to_cat: Dict[str, str] = {norm_v(k): k for k in catalog_profiles.keys()}

        if lic_info.get("allowed_voices_mode") == "selected":
            desired_admin_keys: List[str] = []
            for req_v in lic_info.get("allowed_voices") or []:
                matched_k = norm_to_cat.get(norm_v(req_v))
                if matched_k and matched_k not in desired_admin_keys:
                    desired_admin_keys.append(matched_k)
        else:
            desired_admin_keys = [k for k in default_profiles.keys() if k in catalog_profiles]

        desired_wavs: set[str] = set()
        permitted_emos_by_ak: Dict[str, Optional[set[str]]] = {}
        sig_emo_pairs: List[Tuple[str, Tuple[str, ...]]] = []
        for ak in desired_admin_keys:
            cat_p = catalog_profiles.get(ak) or {}
            perm_set = resolve_permitted_emotions_for_catalog_voice(ak, cat_p, lic_info)
            permitted_emos_by_ak[ak] = perm_set
            raw_cat_emos = cat_p.get("emotions") or {}
            kept_keys_for_sig: List[str] = []
            for ek_k, wf in raw_cat_emos.items():
                ek_low = str(ek_k).strip().lower()
                if perm_set is None or ek_low in perm_set:
                    kept_keys_for_sig.append(ek_low)
                    if wf:
                        desired_wavs.add(os.path.basename(wf))
            if not kept_keys_for_sig and raw_cat_emos:
                fk, fwf = (
                    ("normal", raw_cat_emos["normal"])
                    if "normal" in raw_cat_emos
                    else next(iter(raw_cat_emos.items()))
                )
                kept_keys_for_sig.append(str(fk).strip().lower())
                if fwf:
                    desired_wavs.add(os.path.basename(fwf))
            sig_emo_pairs.append((ak, tuple(sorted(kept_keys_for_sig))))

        disk_wavs = (
            tuple(sorted(f for f in os.listdir(SAMPLES_DIR) if f.lower().endswith(".wav")))
            if os.path.isdir(SAMPLES_DIR)
            else ()
        )
        sig = (
            str(lic_info.get("key_fingerprint") or ""),
            tuple(sig_emo_pairs),
            disk_wavs,
        )
        if sig == self._last_vault_sync_sig and os.path.isfile(PROFILES_FILE):
            if all(os.path.isfile(os.path.join(SAMPLES_DIR, wf)) for wf in desired_wavs):
                return

        with self.profile_lock:
            os.makedirs(SAMPLES_DIR, exist_ok=True)
            raw_disk_profs: Dict = {}
            if os.path.isfile(PROFILES_FILE):
                try:
                    with open(PROFILES_FILE, "r", encoding="utf-8") as f:
                        loaded = json.load(f)
                    if isinstance(loaded, dict):
                        raw_disk_profs = loaded
                except Exception:
                    raw_disk_profs = {}

            # Tách biệt rõ 100% các hồ sơ giọng riêng của khách hàng để bảo toàn vĩnh viễn trên máy khách
            all_catalog_wav_names = {os.path.basename(k) for k in bundled_wavs_b64.keys()}
            customer_profiles: Dict[str, Dict] = {}
            protected_customer_wavs: set[str] = set()
            previous_custom_transcripts: Dict[str, Dict[str, str]] = {}
            previous_custom_emotions: Dict[str, Dict[str, str]] = {}
            previous_custom_labels: Dict[str, Dict[str, Dict]] = {}

            for pname, pdata in raw_disk_profs.items():
                if not isinstance(pdata, dict):
                    continue
                p_norm = norm_v(pname)
                is_cat_entry = bool(pdata.get("bundled_demo")) or (
                    (p_norm in norm_to_cat) and not bool(pdata.get("user_created"))
                )
                if not is_cat_entry:
                    clean_cust = dict(pdata)
                    clean_cust["user_created"] = True
                    clean_cust.pop("bundled_demo", None)
                    customer_profiles[pname] = clean_cust
                    for wf in (clean_cust.get("emotions") or {}).values():
                        if wf:
                            protected_customer_wavs.add(os.path.basename(wf))
                else:
                    if isinstance(pdata.get("transcripts"), dict) and pdata["transcripts"]:
                        sanitized_prev: Dict[str, str] = {}
                        for ek_prev, tv_prev in pdata["transcripts"].items():
                            clean_tv = strip_hallucination_clauses(tv_prev)
                            if clean_tv:
                                sanitized_prev[ek_prev] = clean_tv
                        if sanitized_prev:
                            previous_custom_transcripts[p_norm] = sanitized_prev
                    # Bảo toàn các sắc thái cảm xúc riêng do khách tự đúc thêm trên nhân vật bản quyền
                    cust_extra_emos: Dict[str, str] = {}
                    for ek_e, wf_e in (pdata.get("emotions") or {}).items():
                        bwf = os.path.basename(str(wf_e or ""))
                        if bwf and bwf not in all_catalog_wav_names and os.path.isfile(os.path.join(SAMPLES_DIR, bwf)):
                            cust_extra_emos[str(ek_e)] = bwf
                            protected_customer_wavs.add(bwf)
                    if cust_extra_emos:
                        previous_custom_emotions[p_norm] = cust_extra_emos
                    if isinstance(pdata.get("emotion_labels"), dict) and pdata["emotion_labels"]:
                        previous_custom_labels[p_norm] = dict(pdata["emotion_labels"])

            # Quét thêm các file .wav khách chép thủ công vào samples/ (không nằm trong danh sách bundled_wavs)
            referenced_cust_wavs = set(protected_customer_wavs)
            for fname in sorted(os.listdir(SAMPLES_DIR)):
                if not fname.lower().endswith(".wav"):
                    continue
                if fname in all_catalog_wav_names or fname in referenced_cust_wavs:
                    continue
                stem = fname[:-4]
                emo = "normal"
                cname = stem
                for known_emo in ("normal", "happy", "angry", "sad", "crying", "surprised", "whisper"):
                    suf = f"_{known_emo}"
                    if stem.lower().endswith(suf):
                        cname = stem[: -len(suf)].replace("_", " ").strip()
                        emo = known_emo
                        break
                if cname:
                    entry = customer_profiles.setdefault(
                        cname,
                        {
                            "emotions": {},
                            "transcripts": {},
                            "category": self._infer_default_category(cname),
                            "user_created": True,
                        },
                    )
                    entry["emotions"][emo] = fname
                    protected_customer_wavs.add(fname)

            # Bung đúng các file .wav của các giọng được License Key mới cấp phép từ Vault mã hóa trong RAM
            # (Tự cập nhật nếu bản .EXE mới có file mẫu chuẩn hóa sạch hơn, vẫn bảo vệ 100% file riêng của khách)
            for wf in sorted(desired_wavs):
                if wf in protected_customer_wavs:
                    continue
                b64_data = bundled_wavs_b64.get(wf)
                if not b64_data:
                    continue
                try:
                    raw_wav_bytes = base64.b64decode(b64_data)
                except Exception:
                    continue
                if len(raw_wav_bytes) < 256:
                    continue
                dst_wav = os.path.join(SAMPLES_DIR, wf)
                if not os.path.isfile(dst_wav) or os.path.getsize(dst_wav) != len(raw_wav_bytes):
                    try:
                        tmp_w = f"{dst_wav}.tmp"
                        with open(tmp_w, "wb") as out_wf:
                            out_wf.write(raw_wav_bytes)
                        os.replace(tmp_w, dst_wav)
                    except OSError:
                        pass

            # Gộp 100% giọng riêng của khách + đúng danh sách giọng được Key mới cấp quyền
            merged_profs: Dict[str, Dict] = {}
            for cust_name, cust_data in customer_profiles.items():
                merged_profs[cust_name] = cust_data

            cust_norm_set = {norm_v(k) for k in customer_profiles.keys()}
            for ak in desired_admin_keys:
                if norm_v(ak) in cust_norm_set:
                    continue
                cat_entry = dict(catalog_profiles[ak])
                perm_set = permitted_emos_by_ak.get(ak)
                raw_cat_emos = dict(cat_entry.get("emotions") or {})
                if perm_set is None:
                    cat_emos = dict(raw_cat_emos)
                else:
                    cat_emos = {
                        ek_i: wf_i
                        for ek_i, wf_i in raw_cat_emos.items()
                        if str(ek_i).strip().lower() in perm_set
                    }
                    if not cat_emos and raw_cat_emos:
                        if "normal" in raw_cat_emos:
                            cat_emos["normal"] = raw_cat_emos["normal"]
                        else:
                            fk, fwf = next(iter(raw_cat_emos.items()))
                            cat_emos[fk] = fwf

                for ek_ce, wf_ce in (previous_custom_emotions.get(norm_v(ak)) or {}).items():
                    if ek_ce not in cat_emos:
                        cat_emos[ek_ce] = wf_ce
                cat_entry["emotions"] = cat_emos

                raw_cat_labels = dict(cat_entry.get("emotion_labels") or {})
                cat_labels = {
                    ek_l: meta_l
                    for ek_l, meta_l in raw_cat_labels.items()
                    if ek_l in cat_emos
                }
                for ek_lb, meta_lb in (previous_custom_labels.get(norm_v(ak)) or {}).items():
                    if ek_lb in cat_emos and ek_lb not in cat_labels:
                        cat_labels[ek_lb] = meta_lb
                if cat_labels:
                    cat_entry["emotion_labels"] = cat_labels
                else:
                    cat_entry.pop("emotion_labels", None)

                cat_tx = {
                    ek_c: strip_hallucination_clauses(tv_c)
                    for ek_c, tv_c in (cat_entry.get("transcripts") or {}).items()
                    if ek_c in cat_emos and strip_hallucination_clauses(tv_c)
                }
                prev_tx = previous_custom_transcripts.get(norm_v(ak)) or {}
                for ek_p, tv_p in prev_tx.items():
                    if ek_p in cat_emos and ek_p not in cat_tx and tv_p:
                        cat_tx[ek_p] = tv_p
                cat_entry["transcripts"] = cat_tx
                cat_entry["bundled_demo"] = True
                merged_profs[ak] = cat_entry

            # Dọn sạch các file .wav thuộc kho đóng gói cũ không còn nằm trong quyền của Key mới (không chạm file của khách)
            for cat_wf in all_catalog_wav_names:
                if cat_wf in desired_wavs or cat_wf in protected_customer_wavs:
                    continue
                old_p = os.path.join(SAMPLES_DIR, cat_wf)
                if os.path.isfile(old_p):
                    try:
                        os.remove(old_p)
                    except OSError:
                        pass

            self.save_profiles(merged_profs)
            final_disk_wavs = (
                tuple(sorted(f for f in os.listdir(SAMPLES_DIR) if f.lower().endswith(".wav")))
                if os.path.isdir(SAMPLES_DIR)
                else ()
            )
            self._last_vault_sync_sig = (
                str(lic_info.get("key_fingerprint") or ""),
                tuple(sig_emo_pairs),
                final_disk_wavs,
            )

    def add_or_update_profile_audio(
        self,
        name: str,
        emotion: str,
        temp_upload_path: str,
        ref_transcript: Optional[str] = None,
        category: Optional[str] = None,
        consent_confirmed: bool = False,
    ) -> Dict:
        """Chuẩn hóa file ghi âm tải lên (hoặc thu từ Micro) về WAV 24kHz Mono PCM_16 và lưu vào kho."""
        clean_name = name.strip()
        if not clean_name:
            raise HTTPException(status_code=400, detail="Tên nhân vật không được để trống.")

        mono_24k = load_mono_waveform(temp_upload_path, target_sr=DEFAULT_SAMPLE_RATE)
        if len(mono_24k) < int(0.3 * DEFAULT_SAMPLE_RATE):
            raise HTTPException(status_code=400, detail="File ghi âm quá ngắn hoặc không hợp lệ.")

        peak = float(np.max(np.abs(mono_24k)))
        if peak > 0.95:
            mono_24k = mono_24k / peak * 0.90

        safe_stem = re.sub(r'[<>:"/\\|?*]+', "_", clean_name.replace(" ", "_"))
        safe_filename = f"{safe_stem}_{emotion}.wav"
        out_path = os.path.join(SAMPLES_DIR, safe_filename)
        sf.write(out_path, mono_24k, DEFAULT_SAMPLE_RATE, subtype="PCM_16")

        with self.profile_lock:
            profiles = self.load_profiles()
            is_new_char = clean_name not in profiles
            if is_new_char:
                profiles[clean_name] = {
                    "emotions": {},
                    "transcripts": {},
                    "category": self._infer_default_category(clean_name),
                }
            if "transcripts" not in profiles[clean_name]:
                profiles[clean_name]["transcripts"] = {}

            if category is not None:
                cat_clean = category.strip().lower()
                if cat_clean in ("", "all"):
                    profiles[clean_name]["category"] = ""
                elif cat_clean in VOICE_CATEGORIES:
                    profiles[clean_name]["category"] = cat_clean

            profiles[clean_name]["emotions"][emotion] = safe_filename
            if not is_seller_machine():
                profiles[clean_name]["user_created"] = True
                profiles[clean_name].pop("bundled_demo", None)
            if consent_confirmed:
                profiles[clean_name]["consent_verified_at"] = int(time.time())
            if ref_transcript and ref_transcript.strip():
                profiles[clean_name]["transcripts"][emotion] = ref_transcript.strip()
            else:
                # Xóa transcript cũ (nếu ghi đè file âm thanh mới) để Whisper tự nhận diện lại
                profiles[clean_name]["transcripts"].pop(emotion, None)

            self.save_profiles(profiles)
            return profiles[clean_name]

    def build_blended_voice_reference(
        self,
        voice_a: str,
        voice_b: str,
        ratio_b: float = 0.45,
        pitch_semitones: float = 0.0,
    ) -> Tuple[np.ndarray, str]:
        """Tạo sóng tham chiếu 24kHz đã pha trộn âm sắc giữa 2 nhân vật và trả kèm lời mẫu chuẩn của giọng sóng mang."""
        if not voice_a or not voice_b:
            raise HTTPException(status_code=400, detail="Vui lòng chọn đủ 2 nhân vật nguồn để pha giọng mới.")
        wav_path_a, emo_a = self.resolve_profile_wav_path(voice_a, "normal")
        wav_path_b, emo_b = self.resolve_profile_wav_path(voice_b, "normal")

        mono_a = load_mono_waveform(wav_path_a, target_sr=DEFAULT_SAMPLE_RATE, max_duration_sec=75.0)
        mono_b = load_mono_waveform(wav_path_b, target_sr=DEFAULT_SAMPLE_RATE, max_duration_sec=75.0)
        blended_24k, carrier_side = blend_two_voice_timbres(
            mono_a,
            mono_b,
            sr=DEFAULT_SAMPLE_RATE,
            ratio_b=float(ratio_b),
            pitch_semitones=float(pitch_semitones),
        )
        carrier_name = voice_a if carrier_side == "a" else voice_b
        carrier_emo = emo_a if carrier_side == "a" else emo_b
        carrier_tx = self.get_saved_profile_transcript(carrier_name, carrier_emo) or ""
        return blended_24k, carrier_tx

    def save_blended_voice_profile(
        self,
        new_name: str,
        voice_a: str,
        voice_b: str,
        ratio_b: float = 0.45,
        pitch_semitones: float = 0.0,
        category: Optional[str] = None,
    ) -> Dict:
        """Đúc và lưu thẳng giọng nhân vật pha trộn độc quyền vào Kho Giọng (`user_created: True`)."""
        clean_name = (new_name or "").strip()[:80]
        if not clean_name:
            raise HTTPException(status_code=400, detail="Vui lòng đặt tên cho Giọng nhân vật mới.")

        blended_24k, carrier_tx = self.build_blended_voice_reference(
            voice_a=voice_a,
            voice_b=voice_b,
            ratio_b=ratio_b,
            pitch_semitones=pitch_semitones,
        )
        safe_stem = re.sub(r'[<>:"/\\|?*]+', "_", clean_name.replace(" ", "_"))
        safe_filename = f"blend_{safe_stem}_normal.wav"
        out_path = os.path.join(SAMPLES_DIR, safe_filename)
        sf.write(out_path, blended_24k, DEFAULT_SAMPLE_RATE, subtype="PCM_16")

        with self.profile_lock:
            profiles = self.load_profiles()
            cat_clean = (category or "").strip().lower()
            resolved_cat = (
                ""
                if cat_clean in ("", "all")
                else (cat_clean if cat_clean in VOICE_CATEGORIES else self._infer_default_category(clean_name))
            )
            tx_map = {"normal": carrier_tx} if carrier_tx else {}
            profiles[clean_name] = {
                "emotions": {"normal": safe_filename},
                "transcripts": tx_map,
                "category": resolved_cat,
                "user_created": True,
                "consent_verified_at": int(time.time()),
                "blended_recipe": {
                    "voice_a": voice_a,
                    "voice_b": voice_b,
                    "ratio_b": round(float(ratio_b), 2),
                    "pitch_semitones": round(float(pitch_semitones), 2),
                },
            }
            self.save_profiles(profiles)
            return {"name": clean_name, "profile": profiles[clean_name]}

    def update_profile_metadata(
        self,
        old_name: str,
        new_name: Optional[str] = None,
        category: Optional[str] = None,
    ) -> Dict:
        """Đổi tên nhân vật (giữ nguyên vị trí trong danh sách) và/hoặc cập nhật phân nhóm thẻ."""
        with self.profile_lock:
            profiles = self.load_profiles()
            if old_name not in profiles:
                raise HTTPException(status_code=404, detail=f"Không tìm thấy nhân vật '{old_name}'.")

            target_name = (new_name if new_name is not None else old_name).strip()
            if not target_name:
                raise HTTPException(status_code=400, detail="Tên nhân vật mới không được để trống.")
            if target_name != old_name and target_name in profiles:
                raise HTTPException(status_code=400, detail=f"Nhân vật '{target_name}' đã tồn tại trong kho giọng.")

            entry = dict(profiles[old_name])
            if category is not None:
                cat_clean = category.strip().lower()
                entry["category"] = "" if cat_clean in ("", "all") else (cat_clean if cat_clean in VOICE_CATEGORIES else "")

            # Giữ nguyên thứ tự hiển thị của nhân vật trong kho giọng
            rebuilt: Dict = {}
            for k, v in profiles.items():
                if k == old_name:
                    rebuilt[target_name] = entry
                else:
                    rebuilt[k] = v

            self.save_profiles(rebuilt)
            return {
                "success": True,
                "old_name": old_name,
                "name": target_name,
                "profile": entry,
            }

    def delete_profile_or_emotion(
        self,
        sample_name: str,
        emotion: Optional[str] = None,
    ) -> Dict:
        """
        Xóa một sắc thái lẻ (nếu truyền `emotion` và nhân vật có >1 sắc thái)
        hoặc xóa toàn bộ nhân vật cùng file WAV không còn dùng chung trên đĩa.
        """
        with self.profile_lock:
            profiles = self.load_profiles()
            if sample_name not in profiles:
                raise HTTPException(status_code=404, detail=f"Không tìm thấy nhân vật '{sample_name}'.")

            emotions_map = dict(profiles[sample_name].get("emotions", {}))
            emo_clean = (
                resolve_profile_emotion_key(emotion, profiles[sample_name], default_emotion="")
                if emotion
                else ""
            )

            def _is_wav_referenced_elsewhere(wav_fname: str, ignore_char: str, ignore_emo: Optional[str] = None) -> bool:
                for cname, pdata in profiles.items():
                    for ek, wf in (pdata.get("emotions") or {}).items():
                        if cname == ignore_char and (ignore_emo is None or ek == ignore_emo):
                            continue
                        if wf == wav_fname:
                            return True
                return False

            if emo_clean and emo_clean in emotions_map and len(emotions_map) > 1:
                wav_to_remove = emotions_map.pop(emo_clean, None)
                profiles[sample_name]["emotions"] = emotions_map
                profiles[sample_name].get("transcripts", {}).pop(emo_clean, None)
                if isinstance(profiles[sample_name].get("emotion_labels"), dict):
                    profiles[sample_name]["emotion_labels"].pop(emo_clean, None)
                self.save_profiles(profiles)

                if wav_to_remove and not _is_wav_referenced_elsewhere(wav_to_remove, sample_name, emo_clean):
                    wpath = os.path.join(SAMPLES_DIR, wav_to_remove)
                    if os.path.exists(wpath):
                        try:
                            os.remove(wpath)
                        except OSError:
                            pass
                self.clear_cache()
                return {
                    "success": True,
                    "deleted_scope": "emotion",
                    "sample_name": sample_name,
                    "emotion": emo_clean,
                }

            if len(profiles) <= 1:
                raise HTTPException(
                    status_code=400,
                    detail="Cần giữ lại ít nhất 1 nhân vật trong Kho Giọng để phòng thu hoạt động.",
                )

            removed_entry = profiles.pop(sample_name)
            self.save_profiles(profiles)
            for wf in (removed_entry.get("emotions") or {}).values():
                if wf and not _is_wav_referenced_elsewhere(wf, sample_name, None):
                    wpath = os.path.join(SAMPLES_DIR, wf)
                    if os.path.exists(wpath):
                        try:
                            os.remove(wpath)
                        except OSError:
                            pass
            self.clear_cache()
            return {
                "success": True,
                "deleted_scope": "profile",
                "sample_name": sample_name,
            }

    def resolve_profile_wav_path(self, sample_name: str, emotion: str = "normal") -> Tuple[str, str]:
        """Trả về `(đường_dẫn_wav, sắc_thái_thực_tế_được_chọn)` của nhân vật (hỗ trợ chuẩn hóa Unicode NFC)."""
        profiles = self.load_profiles()
        target_path = None
        resolved_emotion = emotion or "normal"
        matched_key = self._match_profile_key(profiles, sample_name)

        if matched_key:
            prof_entry = profiles[matched_key]
            lic_now = get_license_status(is_local_request=True)
            if lic_now.get("valid") and lic_now.get("emotion_granular"):
                filtered_one = filter_profiles_by_license({matched_key: prof_entry}, lic_now)
                if matched_key in filtered_one:
                    prof_entry = filtered_one[matched_key]
            emotions = prof_entry.get("emotions", {})
            resolved_emotion = resolve_profile_emotion_key(emotion, prof_entry, default_emotion="normal")
            if resolved_emotion in emotions:
                wav_name = emotions[resolved_emotion]
            elif "normal" in emotions:
                resolved_emotion = "normal"
                wav_name = emotions["normal"]
            elif emotions:
                resolved_emotion, wav_name = next(iter(emotions.items()))
            else:
                wav_name = None

            if wav_name:
                target_path = os.path.join(SAMPLES_DIR, os.path.basename(wav_name))
        else:
            clean_base = os.path.basename((sample_name or "").strip())
            if clean_base and clean_base == (sample_name or "").strip():
                fname = clean_base if clean_base.lower().endswith(".wav") else f"{clean_base}.wav"
                target_path = os.path.join(SAMPLES_DIR, fname)

        abs_samples = os.path.abspath(SAMPLES_DIR)
        abs_target = os.path.abspath(target_path) if target_path else ""
        if (
            not abs_target
            or not abs_target.startswith(abs_samples + os.sep)
            or not os.path.isfile(abs_target)
        ):
            raise HTTPException(
                status_code=404,
                detail=f"Không tìm thấy file giọng mẫu của nhân vật '{sample_name}'.",
            )
        return abs_target, resolved_emotion

    def has_dedicated_emotion_sample(self, sample_name: Optional[str], emotion: str = "normal") -> bool:
        """Kiểm tra nhân vật đã có file ghi âm riêng cho sắc thái `emotion` (kể cả Tag mở rộng như `gentle_2`) hay chưa."""
        if not sample_name or emotion == "normal":
            return True
        profiles = self.load_profiles()
        matched_key = self._match_profile_key(profiles, sample_name)
        if not matched_key:
            return False
        prof_entry = profiles[matched_key]
        lic_now = get_license_status(is_local_request=True)
        if lic_now.get("valid") and lic_now.get("emotion_granular"):
            filtered_one = filter_profiles_by_license({matched_key: prof_entry}, lic_now)
            if matched_key in filtered_one:
                prof_entry = filtered_one[matched_key]
        emotions = prof_entry.get("emotions", {})
        resolved_emo = resolve_profile_emotion_key(emotion, prof_entry, default_emotion="")
        if not resolved_emo or resolved_emo == "normal":
            return resolved_emo == "normal"
        wav_name = emotions.get(resolved_emo)
        return bool(wav_name and os.path.exists(os.path.join(SAMPLES_DIR, wav_name)))

    def get_saved_profile_transcript(self, sample_name: str, emotion: str = "normal") -> Optional[str]:
        """Lấy lời thoại mẫu gốc đã được lưu & lọc sạch ảo giác quảng cáo trong `profiles.json` (nếu có)."""
        profiles = self.load_profiles()
        matched_key = self._match_profile_key(profiles, sample_name)
        if not matched_key:
            return None
        _, actual_emotion = self.resolve_profile_wav_path(matched_key, emotion)
        txt = profiles[matched_key].get("transcripts", {}).get(actual_emotion, "")
        cleaned = strip_hallucination_clauses(txt)
        return cleaned if cleaned else None

    def inspect_or_transcribe_profile(self, sample_name: str, emotion: str = "normal") -> Dict:
        """
        Trả về lời thoại gốc của file mẫu nhân vật. Nếu chưa có trong `profiles.json`,
        dùng Whisper Tiếng Việt nhận diện tự động từ đoạn mẫu sạch và lưu lại để người dùng sửa.
        """
        wav_path, actual_emotion = self.resolve_profile_wav_path(sample_name, emotion)
        saved = self.get_saved_profile_transcript(sample_name, actual_emotion)
        if saved:
            return {
                "sample_name": sample_name,
                "emotion": actual_emotion,
                "transcript": saved,
                "is_custom": True,
            }

        if self.loading or self.model is None:
            raise HTTPException(
                status_code=503,
                detail=f"Động cơ nhận diện giọng mẫu {BRAND_NAME} AI đang khởi động, vui lòng thử lại sau giây lát.",
            )

        sr = int(self.model.sampling_rate)
        raw_mono = load_mono_waveform(wav_path, target_sr=sr, max_duration_sec=75.0)
        real_dur = len(raw_mono) / float(max(1, sr))
        keep_full_ref = 0.3 <= real_dur <= 18.0
        cleaned_wav = clean_and_trim_reference(
            raw_mono,
            sr=sr,
            apply_denoise=True,
            skip_window_crop=keep_full_ref,
        )

        with self.inference_lock:
            auto_text = self._transcribe_vi(cleaned_wav, sr=sr) or ""

        # Chỉ lưu tự động lời mẫu vào profiles.json khi file mẫu <= 18s (không bị cắt cửa sổ),
        # đảm bảo lời mẫu lưu lại khớp 1:1 toàn bộ thời lượng file gốc.
        if auto_text and keep_full_ref:
            profiles = self.load_profiles()
            matched_key = self._match_profile_key(profiles, sample_name)
            if matched_key:
                profiles[matched_key].setdefault("transcripts", {})[actual_emotion] = auto_text
                self.save_profiles(profiles)

        return {
            "sample_name": sample_name,
            "emotion": actual_emotion,
            "transcript": auto_text,
            "is_custom": False,
        }

    def save_custom_profile_transcript(self, sample_name: str, emotion: str, transcript: str) -> Dict:
        """Lưu lời thoại gốc do người dùng chỉnh sửa (tự bóc sạch câu quảng cáo ảo giác nếu có) và xóa cache cũ."""
        profiles = self.load_profiles()
        matched_key = self._match_profile_key(profiles, sample_name)
        if not matched_key:
            raise HTTPException(status_code=404, detail=f"Không tìm thấy nhân vật '{sample_name}'.")

        _, actual_emotion = self.resolve_profile_wav_path(matched_key, emotion)
        clean_t = strip_hallucination_clauses(transcript)
        profiles[matched_key].setdefault("transcripts", {})
        if clean_t:
            if not clean_t.endswith((".", "!", "?", "…")):
                clean_t += "."
            profiles[matched_key]["transcripts"][actual_emotion] = clean_t
        else:
            profiles[matched_key]["transcripts"].pop(actual_emotion, None)

        self.save_profiles(profiles)
        self.clear_cache()
        return {
            "success": True,
            "sample_name": matched_key,
            "emotion": actual_emotion,
            "transcript": clean_t,
        }

    # ------------------------------------------------------------------
    # Quản lý Cache Đặc trưng Giọng & Tổng hợp Tiếng nói Chống Robot
    # ------------------------------------------------------------------

    def clear_cache(self) -> int:
        """Dọn sạch bộ nhớ đệm đặc trưng giọng (RAM + Đĩa) và giải phóng bộ nhớ đệm PyTorch/CUDA an toàn luồng."""
        with self.inference_lock:
            mem_count = len(self.prompt_memory_cache)
            self.prompt_memory_cache.clear()
            self.ref_wav_memory_cache.clear()
            removed = 0
            if os.path.isdir(PROMPT_CACHE_DIR):
                for fname in os.listdir(PROMPT_CACHE_DIR):
                    if fname.endswith(".pt"):
                        try:
                            os.remove(os.path.join(PROMPT_CACHE_DIR, fname))
                            removed += 1
                        except OSError:
                            pass

            gc.collect()
            if torch.cuda.is_available():
                try:
                    torch.cuda.empty_cache()
                    torch.cuda.ipc_collect()
                except Exception:
                    pass
            return max(mem_count, removed)

    def count_cached_prompts(self) -> int:
        disk_count = (
            len([f for f in os.listdir(PROMPT_CACHE_DIR) if f.endswith(".pt")])
            if os.path.isdir(PROMPT_CACHE_DIR)
            else 0
        )
        return max(len(self.prompt_memory_cache), disk_count)

    def _switch_device_if_needed(self, render_device: str) -> str:
        if render_device == "cpu":
            target_device = "cpu"
        elif render_device == "gpu":
            if not torch.cuda.is_available():
                hint = self.gpu_info.get("gpu_warning") or "Thiết bị chưa hỗ trợ tăng tốc Card đồ họa rời."
                raise HTTPException(status_code=400, detail=f"Không thể bật tăng tốc Card đồ họa: {hint}")
            target_device = "cuda:0"
        else:
            target_device = "cuda:0" if torch.cuda.is_available() else "cpu"

        current_device = getattr(self.model, "current_device", None) or str(self.model.device)
        if current_device != target_device:
            target_dtype = torch.float16 if target_device.startswith("cuda") else torch.float32
            self.model.to(device=target_device, dtype=target_dtype)
            if getattr(self.model, "audio_tokenizer", None) is not None:
                self.model.audio_tokenizer.to(device=target_device, dtype=torch.float32)
            self.model.current_device = target_device
        return target_device

    def _transcribe_vi(self, wav_1d: np.ndarray, sr: int) -> Optional[str]:
        """Nhận diện chính xác 100% lời thoại mẫu ở 16 kHz (kèm đệm 150ms hai đầu chống mất âm tiết đầu/cuối)."""
        raw_text = None
        asr_sr = 16000
        if sr != asr_sr and len(wav_1d) > 0:
            from scipy import signal as sp_sig
            g = int(np.gcd(asr_sr, int(sr)))
            wav_asr = sp_sig.resample_poly(wav_1d, up=asr_sr // g, down=int(sr) // g).astype(np.float32)
        else:
            wav_asr = wav_1d.astype(np.float32)

        pad_150 = np.zeros(int(0.15 * asr_sr), dtype=np.float32)
        padded_asr = np.concatenate([pad_150, wav_asr, pad_150])

        dur_sec = len(wav_1d) / float(sr) if sr > 0 else 0.0
        try:
            self._ensure_asr_loaded()
            res = self.model._asr_pipe(
                {"array": padded_asr, "sampling_rate": asr_sr},
                generate_kwargs={
                    "language": "vi",
                    "task": "transcribe",
                    "condition_on_prev_tokens": False,
                },
            )
            raw_text = res.get("text", "") if isinstance(res, dict) else str(res or "")
        except Exception:
            raw_text = ""

        cleaned_vi = clean_reference_transcript(
            raw_transcript=raw_text,
            audio_duration_sec=dur_sec,
            weight_calculator=self.model.duration_estimator.calculate_total_weight,
        )
        if cleaned_vi:
            return cleaned_vi

        # Dự phòng nếu khách tải lên mẫu giọng tiếng Anh/đa ngữ hoặc nhiễu đầu câu:
        # nhận diện tự động nhưng BẮT BUỘC đi qua bộ lọc chặn ảo giác quảng cáo YouTube!
        try:
            self._ensure_asr_loaded()
            res_auto = self.model._asr_pipe(
                {"array": padded_asr, "sampling_rate": asr_sr},
                generate_kwargs={"task": "transcribe", "condition_on_prev_tokens": False},
            )
            raw_auto = res_auto.get("text", "") if isinstance(res_auto, dict) else str(res_auto or "")
            return clean_reference_transcript(
                raw_transcript=raw_auto,
                audio_duration_sec=dur_sec,
                weight_calculator=self.model.duration_estimator.calculate_total_weight,
            )
        except Exception:
            return None

    @staticmethod
    def _evaluate_clause_qc(
        raw_wav: np.ndarray,
        trimmed_wav: np.ndarray,
        sr: int,
        clause_text: str,
        effective_speed: float,
    ) -> Tuple[float, str]:
        """
        Cổng Kiểm định Chất lượng Tự động (Auto-QC Anti-Garbage Gate, xử lý < 1.5ms):
        Chấm thang điểm 0..100 dựa trên 4 tiêu chí vật lý âm học:
        1. Không rỗng, không vỡ/NaN, biên độ thoại rõ ràng.
        2. Tỷ lệ thời lượng thực tế khớp số âm tiết Tiếng Việt (chống nuốt chữ hoặc lặp âm kéo dài vô nghĩa).
        3. Vào câu tức thì (không bị trễ/lầm bầm đầu câu) và mật độ tiếng nói liền mạch (không đứt gãy giữa từ).
        4. Độ phẳng phổ Wiener (Spectral Flatness 200–4500 Hz) thấp -> hài âm giọng người rõ nét, không bị nhiễu xì/rác.
        """
        if trimmed_wav is None or len(trimmed_wav) < int(0.12 * sr) or not np.all(np.isfinite(trimmed_wav)):
            return 0.0, "empty_or_nan"

        peak = float(np.max(np.abs(trimmed_wav)))
        rms = float(np.sqrt(np.mean(trimmed_wav**2)))
        if peak < 0.020 or rms < 0.004:
            return 10.0, "too_quiet"

        score = 100.0
        reasons: List[str] = []
        dur_s = len(trimmed_wav) / float(sr)
        raw_dur_s = len(raw_wav) / float(sr) if raw_wav is not None else dur_s
        wasted_s = max(0.0, raw_dur_s - dur_s)

        clean_no_tags = re.sub(r"\[[^\[\]]*\]", " ", clause_text or "")
        n_words = _count_multilingual_spoken_units(clean_no_tags)
        n_commas = sum((clause_text or "").count(c) for c in (",", "，", "、", ";", "；", ":"))

        # 1. Kiểm tra tỷ lệ thời lượng / số âm tiết Tiếng Việt (cho phép nhịp đọc chậm rãi tự nhiên + dấu phẩy giữa câu)
        if n_words >= 1:
            spd = max(0.5, float(effective_speed))
            min_expected = max(0.20, (n_words * 0.095) / spd)
            max_expected = max(1.65, (n_words * 0.66 + n_commas * 0.25 + 1.10) / spd)
            if dur_s < min_expected:
                score -= min(45.0, (min_expected - dur_s) / max(min_expected, 0.1) * 65.0 + 16.0)
                reasons.append("swallowed_syllables")
            elif dur_s > max_expected:
                score -= min(52.0, (dur_s - max_expected) / max(max_expected, 0.5) * 65.0 + 20.0)
                reasons.append("runaway_duration")
        else:
            if dur_s < 0.15 or dur_s > 3.8:
                score -= 30.0
                reasons.append("nonverbal_dur_outlier")

        # 2. Phạt nếu bản thô sinh ra quá nhiều rác thừa phải cắt bỏ (> 0.65s trên câu ngắn)
        if wasted_s > max(0.65, dur_s * 0.55):
            score -= min(24.0, (wasted_s - 0.50) * 22.0)
            reasons.append("excess_edge_bleed")

        # 3. Kiểm tra độ trễ vào chữ đầu tiên & mật độ tiếng nói hữu ích
        win = max(1, int(0.012 * sr))
        n_win = len(trimmed_wav) // win
        if n_win >= 5:
            frms = np.sqrt(np.mean(trimmed_wav[: n_win * win].reshape(n_win, win) ** 2, axis=1))
            p90 = float(np.percentile(frms, 90)) + 1e-8
            strong_idx = np.where(frms >= p90 * 0.26)[0]
            if len(strong_idx) == 0:
                score -= 35.0
                reasons.append("weak_vocal_core")
            else:
                onset_delay_s = float(strong_idx[0]) * 0.012
                if onset_delay_s > 0.20:
                    score -= min(30.0, (onset_delay_s - 0.15) * 75.0)
                    reasons.append("delayed_mumble_onset")

            active_ratio = float(np.mean(frms >= p90 * 0.10))
            min_active_ratio = 0.27 if n_commas >= 1 else 0.35
            if n_words >= 2 and active_ratio < min_active_ratio:
                score -= min(32.0, ((min_active_ratio + 0.04) - active_ratio) * 95.0)
                reasons.append("fragmented_dropouts")

            # Phát hiện đứt chữ đột ngột ở cuối câu (biên độ khung cuối còn đang cao nhưng câu bị cắt ngắn)
            if n_win >= 8 and n_words >= 3:
                tail_rms = float(np.mean(frms[-2:]))
                spd_chk = max(0.5, float(effective_speed))
                if tail_rms > p90 * 0.74 and dur_s < (n_words * 0.16) / spd_chk:
                    score -= 26.0
                    reasons.append("abrupt_clipped_tail")

            # Phát hiện vòng lặp vấp/lặp âm tiết tuần hoàn trên câu bị kéo dài bất thường
            if n_win >= 42 and n_words >= 3:
                spd_chk = max(0.5, float(effective_speed))
                expected_mid = (n_words * 0.34 + 0.35) / spd_chk
                if dur_s > expected_mid * 1.32:
                    env_centered = frms - float(np.mean(frms))
                    denom = float(np.dot(env_centered, env_centered)) + 1e-9
                    max_lag_chk = min(34, n_win // 2)
                    if max_lag_chk > 12 and denom > 1e-7:
                        periodic_peaks = [
                            float(np.dot(env_centered[:-lg], env_centered[lg:])) / denom
                            for lg in range(12, max_lag_chk)
                        ]
                        if periodic_peaks and max(periodic_peaks) > 0.82:
                            score -= 34.0
                            reasons.append("repetitive_stutter_loop")

        # 4. Kiểm tra Độ phẳng phổ Wiener (Spectral Flatness 200–4500 Hz) chống tạp âm xì/rè điện tử
        if len(trimmed_wav) >= 1024:
            from scipy import signal as sp_sig
            n_fft = 512
            freqs, _, zxx = sp_sig.stft(trimmed_wav, fs=sr, nperseg=n_fft, noverlap=n_fft // 2)
            mag = np.abs(zxx)
            col_e = np.sqrt(np.mean(mag**2, axis=0))
            p75_c = float(np.percentile(col_e, 75))
            if p75_c > 1e-6:
                voiced_mag = mag[:, col_e >= p75_c * 0.35]
                band_mask = (freqs >= 200.0) & (freqs <= 4500.0)
                if voiced_mag.shape[1] >= 2 and np.any(band_mask):
                    p_band = (voiced_mag[band_mask, :] ** 2) + 1e-12
                    geo_mean = np.exp(np.mean(np.log(p_band), axis=0))
                    ari_mean = np.mean(p_band, axis=0) + 1e-12
                    flatness = float(np.median(geo_mean / ari_mean))
                    if flatness > 0.32:
                        score -= min(38.0, (flatness - 0.28) * 140.0)
                        reasons.append("noisy_flat_spectrum")

        return round(max(0.0, score), 1), (",".join(reasons) if reasons else "clean")

    @staticmethod
    def _count_multilingual_spoken_units(plain_txt: str) -> int:
        return _count_multilingual_spoken_units(plain_txt)

    @staticmethod
    def _clean_asr_dialogue_line(raw_text: str) -> str:
        """Làm sạch câu thoại bóc băng từ file âm thanh và bóc bỏ mọi vế ảo giác quảng cáo YouTube trên khoảng lặng."""
        txt = strip_hallucination_clauses(raw_text)
        if not txt:
            return ""
        # Bỏ các chuỗi chỉ toàn ký tự đặc biệt hoặc lặp 1 âm vô nghĩa do tiếng ồn nền
        if not re.search(r"[0-9A-Za-zÀ-ỹ]", txt):
            return ""
        words = txt.split()
        if len(words) >= 5 and len({w.lower().strip(".,!?…") for w in words}) == 1:
            return ""
        return txt

    @staticmethod
    def _format_srt_time(seconds: float) -> str:
        total_ms = max(0, int(round(float(seconds) * 1000.0)))
        hh = total_ms // 3_600_000
        rem = total_ms % 3_600_000
        mm = rem // 60_000
        rem %= 60_000
        ss = rem // 1000
        ms = rem % 1000
        return f"{hh:02d}:{mm:02d}:{ss:02d},{ms:03d}"

    def transcribe_audio_to_script(
        self,
        audio_path: str,
        pause_split_sec: float = 0.32,
        max_segment_sec: float = 10.5,
        isolate_vocals: bool = False,
    ) -> Dict:
        """
        Tách lời thoại Tiếng Việt từng câu từ file âm thanh/video có sẵn (VD: bản dựng CapCut):
        - Tùy chọn `isolate_vocals=True`: lọc giảm nhạc nền stereo & hợp âm nền trước khi nhận diện.
        - Chia phân đoạn chính xác theo khoảng ngắt hơi âm học (VAD) ở 16 kHz.
        - Nhận diện Tiếng Việt từng câu trên GPU và tự chia nhỏ nếu 1 hơi đọc ghép nhiều câu dài.
        - Trả về đồng thời cả 3 định dạng: Từng dòng (`lines_text`), Phụ đề khớp mốc giây (`srt_text`)
          và Đoạn gộp (`merged_text`) để người dùng đổi sang giọng khác ngay lập tức.
        """
        if self.loading:
            raise HTTPException(
                status_code=503,
                detail=f"Động cơ âm thanh {BRAND_NAME} AI đang khởi động, vui lòng đợi vài giây rồi thử lại.",
            )
        if self.model is None:
            raise HTTPException(
                status_code=500,
                detail=f"Động cơ âm thanh {BRAND_NAME} AI chưa sẵn sàng. Vui lòng kiểm tra cửa sổ máy chủ.",
            )

        asr_sr = 16000
        try:
            if isolate_vocals:
                wav_16k = isolate_vocal_from_background_music(audio_path, target_sr=asr_sr)
            else:
                wav_16k = load_mono_waveform(audio_path, target_sr=asr_sr)
        except Exception as exc:
            raise HTTPException(
                status_code=400,
                detail="Không thể giải mã tệp âm thanh này. Vui lòng chọn tệp .WAV, .MP3, .M4A, .OGG hoặc .MP4 hợp lệ.",
            ) from exc

        total_dur = len(wav_16k) / float(asr_sr) if len(wav_16k) > 0 else 0.0
        if total_dur < 0.30:
            raise HTTPException(
                status_code=400,
                detail="Tệp âm thanh quá ngắn hoặc không chứa dữ liệu tiếng nói.",
            )
        if total_dur > 2400.0:
            raise HTTPException(
                status_code=400,
                detail="Tệp âm thanh dài quá 40 phút. Vui lòng cắt thành các phần ngắn hơn để đạt độ chính xác cao nhất.",
            )

        clamped_pause = float(np.clip(float(pause_split_sec), 0.16, 1.50))
        clamped_max_seg = float(np.clip(float(max_segment_sec), 5.0, 18.0))
        vad_spans = detect_speech_segments_vad(
            wav_16k,
            sr=asr_sr,
            min_silence_sec=clamped_pause,
            max_segment_sec=clamped_max_seg,
        )
        if not vad_spans:
            raise HTTPException(
                status_code=400,
                detail="Không phát hiện thấy tiếng nói trong tệp âm thanh vừa chọn.",
            )

        pad_zeros = np.zeros(int(0.12 * asr_sr), dtype=np.float32)
        raw_segments: List[Dict] = []

        with self.inference_lock:
            try:
                self._ensure_asr_loaded()

                for s_sec, e_sec in vad_spans:
                    i0 = max(0, int(round(s_sec * asr_sr)))
                    i1 = min(len(wav_16k), int(round(e_sec * asr_sr)))
                    if (i1 - i0) < int(0.15 * asr_sr):
                        continue
                    clip = wav_16k[i0:i1]
                    peak = float(np.max(np.abs(clip)))
                    if peak < 1e-4:
                        continue
                    # Chuẩn hóa biên độ nhẹ cho câu nói nhỏ để nhận diện rõ chữ hơn
                    if peak < 0.15:
                        clip = np.clip(clip * min(4.0, 0.35 / peak), -0.95, 0.95).astype(np.float32)
                    padded_clip = np.concatenate([pad_zeros, clip, pad_zeros])

                    res = self.model._asr_pipe(
                        {"array": padded_clip, "sampling_rate": asr_sr},
                        generate_kwargs={
                            "language": "vi",
                            "task": "transcribe",
                            "condition_on_prev_tokens": False,
                        },
                    )
                    cleaned_txt = self._clean_asr_dialogue_line(
                        res.get("text", "") if isinstance(res, dict) else str(res or "")
                    )
                    if cleaned_txt:
                        raw_segments.append(
                            {
                                "start_sec": float(s_sec),
                                "end_sec": float(e_sec),
                                "text": cleaned_txt,
                            }
                        )
            except RuntimeError as exc:
                if "out of memory" in str(exc).lower():
                    gc.collect()
                    if torch.cuda.is_available():
                        torch.cuda.empty_cache()
                    raise HTTPException(
                        status_code=507,
                        detail="Bộ nhớ Card đồ họa (VRAM) tạm đầy khi nhận diện âm thanh. Hệ thống đã tự giải phóng bộ đệm — vui lòng thử lại.",
                    ) from exc
                raise

            if len(vad_spans) >= 6 and torch.cuda.is_available():
                torch.cuda.empty_cache()

        if not raw_segments:
            raise HTTPException(
                status_code=400,
                detail="Không nhận diện được lời thoại rõ ràng từ tệp âm thanh này.",
            )

        # Nếu 1 hơi đọc dài (> 72 ký tự) chứa từ 2 câu hoàn chỉnh trở lên (. / ! / ?),
        # tự chia thành các dòng thoại riêng và phân bổ mốc thời gian tỷ lệ theo độ dài câu
        refined_segments: List[Dict] = []
        for seg in raw_segments:
            txt = seg["text"]
            s_t = seg["start_sec"]
            e_t = seg["end_sec"]
            span_dur = max(0.20, e_t - s_t)
            sub_sents = (
                [p.strip() for p in re.split(r"(?<=[.!?…])\s+", txt) if len(p.strip()) >= 12]
                if len(txt) > 72
                else []
            )
            if len(sub_sents) > 1:
                weights = [max(4, len(s)) for s in sub_sents]
                total_w = float(sum(weights))
                cursor = s_t
                for sub_i, sub_txt in enumerate(sub_sents):
                    sub_dur = span_dur * (weights[sub_i] / total_w)
                    sub_end = e_t if sub_i == len(sub_sents) - 1 else min(e_t, cursor + sub_dur)
                    refined_segments.append(
                        {
                            "start_sec": round(cursor, 2),
                            "end_sec": round(max(cursor + 0.18, sub_end), 2),
                            "text": sub_txt,
                        }
                    )
                    cursor = sub_end
            else:
                refined_segments.append(
                    {
                        "start_sec": round(s_t, 2),
                        "end_sec": round(e_t, 2),
                        "text": txt,
                    }
                )

        final_items: List[Dict] = []
        srt_blocks: List[str] = []
        lines_list: List[str] = []

        for idx, item in enumerate(refined_segments):
            st_val = item["start_sec"]
            en_val = max(st_val + 0.18, item["end_sec"])
            line_txt = item["text"]
            final_items.append(
                {
                    "index": idx,
                    "start_sec": round(st_val, 2),
                    "end_sec": round(en_val, 2),
                    "duration_sec": round(en_val - st_val, 2),
                    "text": line_txt,
                }
            )
            lines_list.append(line_txt)
            srt_blocks.append(
                f"{idx + 1}\n{self._format_srt_time(st_val)} --> {self._format_srt_time(en_val)}\n{line_txt}\n"
            )

        return {
            "duration_sec": round(total_dur, 2),
            "segment_count": len(final_items),
            "segments": final_items,
            "lines_text": "\n".join(lines_list),
            "merged_text": " ".join(lines_list),
            "srt_text": "\n".join(srt_blocks).strip(),
        }

    def _store_prompt_in_lru_cache(self, cache_key: str, prompt: object, cleaned_wav: np.ndarray) -> None:
        """Lưu đặc trưng giọng vào bộ đệm RAM theo cơ chế LRU để giữ mức RAM cố định khi chạy dài ngày."""
        if cache_key in self.prompt_memory_cache:
            self.prompt_memory_cache.pop(cache_key, None)
            self.ref_wav_memory_cache.pop(cache_key, None)
        elif len(self.prompt_memory_cache) >= self.max_memory_cached_voices:
            oldest_k = next(iter(self.prompt_memory_cache.keys()))
            self.prompt_memory_cache.pop(oldest_k, None)
            self.ref_wav_memory_cache.pop(oldest_k, None)
        self.prompt_memory_cache[cache_key] = prompt
        self.ref_wav_memory_cache[cache_key] = cleaned_wav

    def _is_ref_transcript_aligned_with_duration(
        self,
        norm_transcript: str,
        duration_sec: float,
    ) -> bool:
        """
        Kiểm tra lời mẫu (`custom_ref_text` / `transcripts`) có khớp 1:1 với thời lượng thực của file âm thanh mẫu không:
        - File mẫu nằm trong ngưỡng chuẩn `0.45s .. 18.0s` (không bị quá dài như file thu thô vài phút).
        - Mật độ từ nằm trong vùng giọng người thật `0.75 .. 6.5 âm tiết/giây`.
        Nếu khớp -> giữ trọn toàn bộ file mẫu (`skip_window_crop=True`), không cắt bớt chữ để căn chỉnh token 100% chính xác!
        Nếu lệch hoặc trống -> trích cửa sổ vàng 4–10.5s và tự động nhận diện lại đúng đoạn đã trích!
        """
        if not norm_transcript or duration_sec < 0.45 or duration_sec > 18.0:
            return False
        n_units = self._count_multilingual_spoken_units(norm_transcript)
        if n_units < 1:
            return False
        wps = float(n_units) / max(0.45, float(duration_sec))
        return 0.75 <= wps <= 6.50

    def _get_or_build_prompt(
        self,
        ref_path: str,
        apply_denoise: bool,
        custom_ref_text: Optional[str] = None,
        cacheable: bool = True,
    ) -> Tuple[object, np.ndarray]:
        """Trả về `(VoiceClonePrompt, cleaned_reference_wav)` với căn chỉnh lời mẫu khớp 1:1 âm thanh."""
        from omnivoice.models.omnivoice import VoiceClonePrompt

        sr = int(self.model.sampling_rate)
        cache_key = None
        disk_path = None
        norm_custom = strip_hallucination_clauses(custom_ref_text)

        approx_dur = 0.0
        if os.path.exists(ref_path):
            try:
                approx_dur = float(sf.info(ref_path).duration)
            except Exception:
                approx_dur = 0.0

        use_aligned_full_ref = self._is_ref_transcript_aligned_with_duration(norm_custom, approx_dur)

        if cacheable and os.path.exists(ref_path):
            st = os.stat(ref_path)
            eff_txt_id = norm_custom if use_aligned_full_ref else "__AUTO_ALIGNED__"
            raw_id = (
                f"{PROMPT_CACHE_VERSION}|{os.path.abspath(ref_path)}|"
                f"{st.st_mtime_ns}|{st.st_size}|dn={int(apply_denoise)}|al={int(use_aligned_full_ref)}|txt={eff_txt_id}"
            )
            cache_key = hashlib.sha1(raw_id.encode("utf-8")).hexdigest()

            if cache_key in self.prompt_memory_cache and cache_key in self.ref_wav_memory_cache:
                cached_prompt = self.prompt_memory_cache.pop(cache_key)
                cached_wav = self.ref_wav_memory_cache.pop(cache_key)
                self.prompt_memory_cache[cache_key] = cached_prompt
                self.ref_wav_memory_cache[cache_key] = cached_wav
                return cached_prompt, cached_wav

            disk_path = os.path.join(PROMPT_CACHE_DIR, f"{cache_key}.pt")
            if os.path.exists(disk_path):
                try:
                    loaded = VoiceClonePrompt.load(disk_path, map_location="cpu")
                    loaded_tx = getattr(loaded, "ref_text", "") or ""
                    if strip_hallucination_clauses(loaded_tx) == loaded_tx.strip():
                        raw_mono = load_mono_waveform(ref_path, target_sr=sr, max_duration_sec=75.0)
                        cleaned_wav = clean_and_trim_reference(
                            raw_mono,
                            sr=sr,
                            apply_denoise=apply_denoise,
                            skip_window_crop=use_aligned_full_ref,
                        )
                        self._store_prompt_in_lru_cache(cache_key, loaded, cleaned_wav)
                        return loaded, cleaned_wav
                except Exception:
                    pass

        raw_mono = load_mono_waveform(ref_path, target_sr=sr, max_duration_sec=75.0)
        real_dur = len(raw_mono) / float(max(1, sr))
        use_aligned_full_ref = self._is_ref_transcript_aligned_with_duration(norm_custom, real_dur)
        cleaned_wav = clean_and_trim_reference(
            raw_mono,
            sr=sr,
            apply_denoise=apply_denoise,
            skip_window_crop=use_aligned_full_ref,
        )

        if use_aligned_full_ref and norm_custom:
            ref_text = (
                norm_custom
                if norm_custom.endswith((".", "!", "?", "…", "。", "！", "？"))
                else f"{norm_custom}."
            )
        else:
            # Khi lời mẫu bị trống hoặc lệch với độ dài thực (VD: file mẫu dài bị cắt cửa sổ vàng 4–10.5s),
            # tự nhận diện lại đúng trên đoạn `cleaned_wav` để `ref_text` khớp 100% từng từ với `ref_audio_tokens`!
            ref_text = self._transcribe_vi(cleaned_wav, sr=sr)

        # TUYỆT ĐỐI KHÔNG truyền `ref_text=None` xuống `create_voice_clone_prompt` vì bên trong thư viện lõi
        # sẽ tự gọi lại Whisper thô không qua bộ lọc và gắn ảo giác 'Hãy subscribe cho kênh...' vào Prompt!
        safe_ref_text = ref_text if (ref_text and ref_text.strip()) else ""

        prompt = self.model.create_voice_clone_prompt(
            ref_audio=(torch.from_numpy(cleaned_wav), sr),
            ref_text=safe_ref_text,
            preprocess_prompt=False,
        )

        if cache_key:
            self._store_prompt_in_lru_cache(cache_key, prompt, cleaned_wav)
            if disk_path:
                try:
                    prompt.save(disk_path)
                except Exception:
                    pass

        return prompt, cleaned_wav

    def _compute_safe_clause_duration_cap(
        self,
        clause_txt: str,
        voice_prompt: object,
        effective_speed: float,
        attempt: int = 0,
    ) -> Tuple[Optional[float], float]:
        """
        Tính trần thời lượng an toàn cho từng câu thoại:
        - Bảo toàn 100% nhịp đọc chậm/nhanh tự nhiên của người nói gốc (`_estimate_target_tokens`).
        - Chỉ kích hoạt trần an toàn khi bộ ước lượng cấp dư bất thường (> 0.65s/từ + đệm dấu phẩy) để chặn ảo giác cuối câu.
        """
        acting_tags = re.findall(r"\[[^\[\]]+\]", clause_txt or "")
        plain_txt = re.sub(r"\[[^\[\]]*\]", " ", clause_txt or "")
        n_words = self._count_multilingual_spoken_units(plain_txt)
        n_commas = sum((clause_txt or "").count(c) for c in (",", "，", "、", ";", "；", ":"))
        n_tags = len(acting_tags)
        spd = max(0.5, float(effective_speed))

        if n_words <= 4 and n_tags == 0:
            max_expected_sec = max(1.25, (max(1, n_words) * 0.55 + 0.72) / spd)
        else:
            max_expected_sec = max(
                1.65,
                (n_words * 0.65 + n_commas * 0.24 + n_tags * 1.05 + 1.05) / spd,
            )

        try:
            frame_rate = float(self.model.audio_tokenizer.config.frame_rate)
            ref_tok_tensor = getattr(voice_prompt, "ref_audio_tokens", None)
            ref_tok_len = int(ref_tok_tensor.size(-1)) if ref_tok_tensor is not None else None
            ref_tx = getattr(voice_prompt, "ref_text", None)
            est_tokens = self.model._estimate_target_tokens(
                clause_txt, ref_tx, ref_tok_len, speed=spd
            )
            raw_est_sec = float(est_tokens) / max(1.0, frame_rate)
        except Exception:
            raw_est_sec = 0.0

        cap_sec = max_expected_sec * (0.90 if attempt >= 1 else 1.0)
        if raw_est_sec > cap_sec:
            return round(cap_sec, 3), max_expected_sec
        if attempt >= 2 and raw_est_sec > 0.0:
            return round(min(raw_est_sec, cap_sec), 3), max_expected_sec
        return None, max_expected_sec

    def synthesize(
        self,
        raw_text: str,
        ref_path: str,
        is_temp_ref: bool,
        emotion: str = "normal",
        has_dedicated_emotion: bool = False,
        speed: float = 1.0,
        temperature: float = 0.30,
        denoise: bool = True,
        render_device: str = "auto",
        guidance_scale: float = 2.45,
        num_steps: Optional[int] = None,
        class_temperature: float = 0.0,
        timbre_match: bool = False,
        normalize_numbers: bool = True,
        seed: Optional[int] = 42,
        custom_ref_text: Optional[str] = None,
        normalize_lufs: bool = True,
        target_lufs: float = TARGET_LUFS,
        pause_scale: float = 1.0,
        voice_fx: str = "clean",
        language: str = "vi",
        preset_id: str = "similarity",
        cancel_check: Optional[Callable[[], bool]] = None,
        emotion_sculpt: Optional[Dict] = None,
        cinematic_acting: bool = False,
        voice_category: str = "",
        client_gemini_key: str = "",
    ) -> Tuple[np.ndarray, int]:
        """
        Thực thi chu trình tổng hợp tiếng nói AI theo từng vế cảm xúc & ngắt nghỉ chính xác:
        - Giữ nguyên 100% đặc trưng giọng mẫu gốc (`VoiceClonePrompt`) xuyên suốt mọi vế câu.
        - Khóa `Seed` ổn định (nếu `seed > 0`) để không trôi màu giọng ở kịch bản dài.
        - Hỗ trợ sắc thái Vui / Giận / Buồn / Khóc sụt sịt / Thì thầm và các thẻ diễn xuất
          `[thở dài]`, `[sụt sịt]`, `[nghẹn giọng]`, `[cười]`, `[hừ giọng]`, `[nghỉ Xs]`.
        """
        if self.loading:
            raise HTTPException(
                status_code=503,
                detail=f"Động cơ âm thanh {BRAND_NAME} AI đang khởi động, vui lòng đợi vài giây rồi thử lại.",
            )
        if self.model is None:
            raise HTTPException(
                status_code=500,
                detail=f"Động cơ âm thanh {BRAND_NAME} AI chưa sẵn sàng. Vui lòng kiểm tra cửa sổ máy chủ.",
            )

        resolved_lang = (language or "vi").strip().lower()
        if resolved_lang not in SUPPORTED_LANGUAGES:
            resolved_lang = "vi"
        emo_key = (emotion or "normal").strip().lower()
        base_emo_key = resolve_base_emotion_key(emo_key)
        emo_cfg = EMOTION_PROFILES.get(base_emo_key, EMOTION_PROFILES["normal"])
        norm_preset = (preset_id or "similarity").strip().lower()
        has_acting_cues = bool(
            re.search(
                r"\[(?:thở dài|tho dai|sụt sịt|nghẹn giọng|cười|bật cười|hừ giọng|hừ|gằn giọng|ngạc nhiên|thảng thốt|ồ|hỏi nhẹ|sigh|laughter|surprise|dissatisfaction|question)",
                raw_text or "",
                flags=re.IGNORECASE,
            )
        )
        is_expressive_request = (base_emo_key != "normal") or has_acting_cues or bool(cinematic_acting)
        is_pure_clone = (norm_preset in ("similarity", "pure", "studio")) and (emotion_sculpt is None)

        clamped_pause_scale = float(np.clip(float(pause_scale if pause_scale is not None else 1.0), 0.45, 2.2))
        clamped_target_lufs = float(np.clip(float(target_lufs if target_lufs is not None else TARGET_LUFS), -24.0, -11.0))
        events = parse_emotional_script_segments(
            raw_text,
            emotion=base_emo_key,
            normalize_numbers=(normalize_numbers and resolved_lang == "vi"),
            language=resolved_lang,
            pause_scale=clamped_pause_scale,
            preserve_full_sentences=(
                is_pure_clone
                and not has_acting_cues
                and base_emo_key not in ("crying", "emotional", "sad", "whisper")
            ),
        )
        if not events or not any(ev["type"] in ("speech", "sniffle", "shaky_breath") for ev in events):
            raise HTTPException(status_code=400, detail="Kịch bản lồng tiếng không hợp lệ.")

        apply_macro_style = not has_dedicated_emotion
        clamped_speed = float(np.clip(speed, 0.5, 2.0))
        effective_speed = float(
            np.clip(clamped_speed * (emo_cfg["speed_mul"] if apply_macro_style else 1.0), 0.5, 2.0)
        )
        # Khi Clone từ mẫu giọng thật (`voice_clone_prompt`), tắt `instruct` (Voice-Design) để không tranh chấp danh tính giọng mẫu
        emo_instruct = None

        clamped_temp = float(np.clip(temperature, 0.05, 1.0))
        breath_liveliness = float(np.clip(class_temperature, 0.0, 0.25))
        # Mở khóa tự do biểu cảm ngữ điệu khi người dùng chọn sắc thái cảm xúc hoặc thẻ diễn xuất:
        # hạ nhẹ `guidance_scale` khỏi ngưỡng cứng 2.38 để AI thoát khỏi nhịp đọc đều của mẫu `normal.wav`
        if is_expressive_request and (not has_dedicated_emotion):
            base_pos_temp = round(float(np.clip(4.62 + clamped_temp * 0.72, 4.35, 5.15)), 3)
            clamped_cfg = round(float(np.clip(min(float(guidance_scale), 2.04), 1.68, 2.16)), 2)
        elif is_pure_clone:
            base_pos_temp = round(float(np.clip(4.35 + clamped_temp * 0.90, 4.10, 5.00)), 3)
            clamped_cfg = round(float(np.clip(max(float(guidance_scale), 2.38), 1.80, 3.50)), 2)
        else:
            base_pos_temp = round(float(np.clip(3.75 + clamped_temp * 1.45 + breath_liveliness * 0.80, 3.10, 5.20)), 3)
            clamped_cfg = round(float(np.clip(guidance_scale, 1.30, 3.40)), 2)

        base_seed = int(seed) if (seed is not None and int(seed) > 0) else None
        dsp_seed = base_seed if base_seed is not None else int(np.random.randint(1, 100000))

        from omnivoice import OmniVoiceGenerationConfig

        sr = int(self.model.sampling_rate)
        rendered_speech_map: Dict[int, np.ndarray] = {}
        speech_word_counts: Dict[int, int] = {}

        if cancel_check is not None and cancel_check():
            raise JobCancelledException("Tiến trình đã dừng theo yêu cầu.")

        from .ai_director import chao_director
        from .emotion_transfer import timbre_converter

        # Tự động nhường VRAM của Bộ não Cục bộ Offline (nếu đang nạp trên GPU) trước khi tạo giọng
        chao_director.release_vram_for_voice_synthesis()

        # Tiền tạo luồng Diễn xuất Điện ảnh (Google Native Audio) ngoài khóa GPU để không giữ khóa khi chờ mạng
        cinematic_acting_wavs: Dict[int, np.ndarray] = {}
        if cinematic_acting and emotion_sculpt is None:
            eff_api_key = chao_director.resolve_effective_api_key(client_gemini_key)
            if eff_api_key:
                for idx, ev in enumerate(events):
                    if ev["type"] != "speech":
                        continue
                    if cancel_check is not None and cancel_check():
                        raise JobCancelledException("Tiến trình đã dừng theo yêu cầu.")
                    try:
                        act_wav, _ = chao_director.synthesize_gemini_acting_audio(
                            spoken_text=ev["text"],
                            emotion=base_emo_key,
                            voice_category=voice_category or "female",
                            language=resolved_lang,
                            client_temp_key=client_gemini_key,
                        )
                        if len(act_wav) >= int(0.16 * sr):
                            cinematic_acting_wavs[idx] = act_wav
                    except HTTPException as api_exc:
                        if api_exc.status_code == 401:
                            raise
                        print(f"[{BRAND_NAME}] Du phong sang Loi Offline cho vế #{idx + 1}: {api_exc.detail}")
                    except Exception as net_exc:
                        print(f"[{BRAND_NAME}] Du phong sang Loi Offline cho vế #{idx + 1}: {net_exc}")

        with self._queue_meta_lock:
            if self._waiting_inferences >= MAX_CONCURRENT_INFERENCE_WAITERS:
                raise HTTPException(
                    status_code=429,
                    detail="Hàng đợi xử lý giọng nói đang đầy tải. Vui lòng thử lại sau vài giây.",
                )
            self._waiting_inferences += 1

        acquired_lock = False
        try:
            acquired_lock = self.inference_lock.acquire(timeout=180.0)
            if not acquired_lock:
                raise HTTPException(
                    status_code=503,
                    detail="Máy chủ đang bận xử lý tác vụ dài trước đó. Vui lòng thử lại sau giây lát.",
                )

            if cancel_check is not None and cancel_check():
                raise JobCancelledException("Tiến trình đã dừng theo yêu cầu.")
            active_dev = self._switch_device_if_needed(render_device)
            if num_steps is not None and int(num_steps) > 0:
                actual_steps = int(np.clip(int(num_steps), 16, 64))
            else:
                actual_steps = (40 if is_pure_clone else 38) if active_dev.startswith("cuda") else (32 if is_pure_clone else 28)

            voice_prompt, cleaned_ref_wav = self._get_or_build_prompt(
                ref_path=ref_path,
                apply_denoise=denoise,
                custom_ref_text=custom_ref_text,
                cacheable=not is_temp_ref,
            )

            max_qc_attempts = 3 if active_dev.startswith("cuda") else 2
            speech_count = 0
            for idx, ev in enumerate(events):
                if ev["type"] != "speech":
                    continue
                if cancel_check is not None and cancel_check():
                    raise JobCancelledException("Tiến trình đã dừng theo yêu cầu.")

                clause_txt = ev["text"]
                clean_unit_count = self._count_multilingual_spoken_units(re.sub(r"\[[^\[\]]*\]", " ", clause_txt))
                speech_word_counts[idx] = clean_unit_count
                is_short_clause = clean_unit_count <= 5 or len(clause_txt.strip()) <= (10 if resolved_lang in ("zh", "ja") else 24)

                # Nếu đã có bản Diễn xuất Điện ảnh gốc, phủ màu giọng nhân vật trực tiếp qua RVQ Prosody-Timbre Transfer
                if idx in cinematic_acting_wavs:
                    c_seed = (base_seed if base_seed is not None else dsp_seed) + speech_count * 31
                    transferred_wav = timbre_converter.transfer_acting_to_character(
                        omnivoice_model=self.model,
                        acting_wav_24k=cinematic_acting_wavs[idx],
                        spoken_text=clause_txt,
                        voice_prompt=voice_prompt,
                        cleaned_ref_wav=cleaned_ref_wav,
                        language=resolved_lang,
                        emotion=emo_key,
                        num_steps=min(42, max(26, actual_steps)),
                        guidance_scale=2.26,
                        seed=c_seed,
                    )
                    if effective_speed != 1.0 and abs(effective_speed - 1.0) >= 0.04 and len(transferred_wav) > int(0.25 * sr):
                        from .audio_dsp import time_stretch_speech_wsola

                        transferred_wav = time_stretch_speech_wsola(transferred_wav, sr=sr, rate=clamped_speed)
                    rendered_speech_map[idx] = apply_emotion_contour_dsp(
                        transferred_wav,
                        sr=sr,
                        emotion=emo_key,
                        apply_tremor=bool(ev.get("tremor", False)),
                        apply_macro_style=False,
                        seed=dsp_seed + speech_count * 7,
                    )
                    speech_count += 1
                    continue

                best_trimmed: Optional[np.ndarray] = None
                best_qc_score = -1.0

                for attempt in range(max_qc_attempts):
                    if cancel_check is not None and cancel_check():
                        raise JobCancelledException("Tiến trình đã dừng theo yêu cầu.")

                    if base_seed is not None:
                        clause_seed = base_seed + speech_count * 31 + attempt * 997
                    else:
                        clause_seed = dsp_seed + speech_count * 31 + attempt * 997
                    torch.manual_seed(clause_seed)
                    if torch.cuda.is_available():
                        torch.cuda.manual_seed_all(clause_seed)

                    if attempt == 0:
                        cur_pos_temp = min(base_pos_temp, 3.65) if is_short_clause else base_pos_temp
                        cur_cfg = max(clamped_cfg, 2.35) if is_short_clause else clamped_cfg
                        cur_steps = actual_steps
                        cur_t_shift = 0.10
                    elif attempt == 1:
                        cur_pos_temp = round(max(3.10, min(3.85, base_pos_temp * 0.80)), 3)
                        cur_cfg = round(float(np.clip(clamped_cfg + 0.15, 2.25, 2.85)), 2)
                        cur_steps = min(52, max(actual_steps, 42))
                        cur_t_shift = 0.10
                    else:
                        cur_pos_temp = 2.85
                        cur_cfg = 2.50
                        cur_steps = min(56, max(actual_steps, 44))
                        cur_t_shift = 0.11

                    gen_config = OmniVoiceGenerationConfig(
                        num_step=cur_steps,
                        guidance_scale=cur_cfg,
                        t_shift=cur_t_shift,
                        layer_penalty_factor=5.0,
                        position_temperature=cur_pos_temp,
                        class_temperature=0.0,
                        denoise=denoise,
                        preprocess_prompt=False,
                        postprocess_output=False,
                        audio_chunk_duration=11.0,
                        audio_chunk_threshold=15.0,
                        pad_duration=0.015,
                        fade_duration=0.015,
                    )

                    if attempt == 0:
                        print(
                            f"[{BRAND_NAME}] Dang tong hop phan doan #{speech_count + 1} (che do={emo_key}, toc do={effective_speed:.2f}x)"
                        )
                    else:
                        print(
                            f"[{BRAND_NAME} Auto-QC] Tu dong tinh chinh lai phan doan #{speech_count + 1} (lan thu {attempt + 1}/{max_qc_attempts})..."
                        )

                    dur_cap_override, max_expected_clause_sec = self._compute_safe_clause_duration_cap(
                        clause_txt=clause_txt,
                        voice_prompt=voice_prompt,
                        effective_speed=effective_speed,
                        attempt=attempt,
                    )

                    try:
                        audios = self.model.generate(
                            text=clause_txt,
                            language=resolved_lang,
                            voice_clone_prompt=voice_prompt,
                            instruct=emo_instruct,
                            duration=dur_cap_override,
                            speed=effective_speed,
                            generation_config=gen_config,
                            normalize_text=False,
                        )
                    except RuntimeError as exc:
                        if "out of memory" in str(exc).lower():
                            gc.collect()
                            if torch.cuda.is_available():
                                torch.cuda.empty_cache()
                            # Tự phục hồi lần 1 ngay lập tức với phân đoạn ngắn hơn trước khi báo lỗi
                            try:
                                gen_config.audio_chunk_duration = 7.0
                                gen_config.audio_chunk_threshold = 9.5
                                audios = self.model.generate(
                                    text=clause_txt,
                                    language=resolved_lang,
                                    voice_clone_prompt=voice_prompt,
                                    instruct=emo_instruct,
                                    duration=dur_cap_override,
                                    speed=effective_speed,
                                    generation_config=gen_config,
                                    normalize_text=False,
                                )
                            except RuntimeError as retry_exc:
                                gc.collect()
                                if torch.cuda.is_available():
                                    torch.cuda.empty_cache()
                                raise HTTPException(
                                    status_code=507,
                                    detail=(
                                        "Bộ nhớ Card đồ họa (VRAM) tạm đầy. Hệ thống đã tự động giải phóng bộ đệm — "
                                        "vui lòng bấm thử lại hoặc tách ngắn câu thoại."
                                    ),
                                ) from retry_exc
                        else:
                            raise

                    raw_clause = audios[0]
                    del audios
                    cand_trimmed = trim_clause_edges(
                        raw_clause,
                        sr=sr,
                        expected_max_sec=max_expected_clause_sec,
                    )
                    qc_score, qc_reason = self._evaluate_clause_qc(
                        raw_wav=raw_clause,
                        trimmed_wav=cand_trimmed,
                        sr=sr,
                        clause_text=clause_txt,
                        effective_speed=effective_speed,
                    )
                    if qc_score > best_qc_score or best_trimmed is None:
                        best_qc_score = qc_score
                        best_trimmed = cand_trimmed

                    if qc_score >= 82.0:
                        break
                    print(
                        f"[{BRAND_NAME} Auto-QC] Phan doan #{speech_count + 1} dat {qc_score}/100 ({qc_reason}) -> kich hoat tai tao ban sach hon."
                    )

                clause_wav = apply_emotion_contour_dsp(
                    best_trimmed if best_trimmed is not None else np.zeros(int(0.1 * sr), dtype=np.float32),
                    sr=sr,
                    emotion=emo_key,
                    apply_tremor=bool(ev.get("tremor", False)),
                    apply_macro_style=apply_macro_style,
                    seed=dsp_seed + speech_count * 7,
                )
                rendered_speech_map[idx] = clause_wav
                speech_count += 1

            if active_dev.startswith("cuda") and torch.cuda.is_available():
                self._cuda_synth_counter += max(1, speech_count)
                if speech_count >= 4 or self._cuda_synth_counter >= 12:
                    self._cuda_synth_counter = 0
                    gc.collect()
                    torch.cuda.empty_cache()
        finally:
            if acquired_lock:
                self.inference_lock.release()
            with self._queue_meta_lock:
                self._waiting_inferences = max(0, self._waiting_inferences - 1)

        if rendered_speech_map:
            rms_vals = [
                float(np.sqrt(np.mean(w**2)))
                for w in rendered_speech_map.values()
                if len(w) > 0
            ]
            avg_speech_rms = float(np.mean(rms_vals)) if rms_vals else 0.09
        else:
            avg_speech_rms = 0.09

        timeline_pieces: List[np.ndarray] = []
        prev_speech_words = 0
        inhale_cooldown = 0
        for idx, ev in enumerate(events):
            ev_type = ev["type"]
            if ev_type == "speech" and idx in rendered_speech_map:
                timeline_pieces.append(rendered_speech_map[idx])
                prev_speech_words = speech_word_counts.get(idx, 0)
                if inhale_cooldown > 0:
                    inhale_cooldown -= 1
            elif ev_type == "pause":
                pause_dur = float(ev["duration"])
                next_is_speech = (idx + 1 < len(events)) and (events[idx + 1]["type"] == "speech")
                # Chỉ chèn tiếng lấy hơi tổng hợp ở chế độ 'Diễn cảm linh hoạt' (`not is_pure_clone`);
                # ở chế độ 'Giống mẫu gốc nhất', giữ khoảng nghỉ sạch 100% không pha tiếng xì lấy hơi nhân tạo.
                if (
                    (not is_pure_clone)
                    and next_is_speech
                    and pause_dur >= 0.30
                    and prev_speech_words >= 9
                    and inhale_cooldown == 0
                    and emo_key not in ("crying", "whisper")
                    and not ev.get("explicit")
                ):
                    inhale_dur = min(0.145, pause_dur * 0.44)
                    pre_sil = max(1, int((pause_dur - inhale_dur - 0.035) * sr))
                    post_sil = max(1, int(0.035 * sr))
                    inhale_wav = synthesize_natural_inhale(
                        duration_sec=inhale_dur,
                        sr=sr,
                        target_rms=avg_speech_rms,
                        seed=dsp_seed + idx * 19,
                    )
                    timeline_pieces.append(np.zeros(pre_sil, dtype=np.float32))
                    timeline_pieces.append(inhale_wav)
                    timeline_pieces.append(np.zeros(post_sil, dtype=np.float32))
                    inhale_cooldown = 1
                else:
                    n_sil = max(1, int(pause_dur * sr))
                    timeline_pieces.append(np.zeros(n_sil, dtype=np.float32))
            elif ev_type in ("sniffle", "shaky_breath"):
                cue_wav = synthesize_acoustic_cue(
                    cue_type=ev_type,
                    duration_sec=float(ev["duration"]),
                    sr=sr,
                    target_rms=avg_speech_rms,
                    seed=dsp_seed + idx * 13,
                )
                timeline_pieces.append(cue_wav)

        assembled_wav = (
            np.concatenate(timeline_pieces)
            if timeline_pieces
            else np.zeros(int(0.2 * sr), dtype=np.float32)
        )
        lead_pause = bool(events and events[0]["type"] == "pause" and events[0].get("explicit"))
        trail_pause = bool(events and events[-1]["type"] == "pause" and events[-1].get("explicit"))

        effective_timbre_match = timbre_match and base_emo_key != "whisper"
        if isinstance(emotion_sculpt, dict):
            # Khớp trước màu âm tự nhiên của mẫu gốc để khử hoàn toàn ánh kim vocoder trước khi điêu khắc cảm xúc
            if cleaned_ref_wav is not None and base_emo_key != "whisper":
                assembled_wav = match_reference_timbre(
                    assembled_wav, reference_wav=cleaned_ref_wav, sr=sr, max_boost_cut_db=2.2
                )
            assembled_wav = sculpt_emotional_voice_dsp(
                assembled_wav,
                sr=sr,
                base_emotion=str(emotion_sculpt.get("base_emotion") or base_emo_key),
                pitch_semitones=float(emotion_sculpt.get("pitch_semitones") or 0.0),
                warmth_breath=float(emotion_sculpt.get("warmth_breath") or 0.0),
                tremor_intensity=float(emotion_sculpt.get("tremor_intensity") or 0.0),
                seed=dsp_seed,
            )
            effective_timbre_match = False
            emotion_sculpt["_ref24k"] = postprocess_generated_audio(
                assembled_wav,
                sr=sr,
                reference_wav=cleaned_ref_wav,
                timbre_match=False,
                preserve_lead_pause=lead_pause,
                preserve_trail_pause=trail_pause,
                normalize_lufs=True,
                target_lufs=-16.0,
                voice_fx="clean",
                output_sr=DEFAULT_SAMPLE_RATE,
                humanize=False,
                seed=dsp_seed,
            )

        out_sr = int(OUTPUT_SAMPLE_RATE)
        final_wav = postprocess_generated_audio(
            assembled_wav,
            sr=sr,
            reference_wav=cleaned_ref_wav,
            timbre_match=(effective_timbre_match and not is_pure_clone),
            preserve_lead_pause=lead_pause,
            preserve_trail_pause=trail_pause,
            normalize_lufs=normalize_lufs,
            target_lufs=clamped_target_lufs,
            voice_fx=voice_fx,
            output_sr=out_sr,
            humanize=not is_pure_clone,
            pure_clone=is_pure_clone,
            seed=dsp_seed,
        )
        return final_wav, out_sr

    def _cleanup_old_emotion_forge_files(self, max_age_sec: float = 43200.0) -> None:
        if not os.path.isdir(EMOTION_FORGE_DIR):
            return
        cutoff = time.time() - max_age_sec
        try:
            for fn in os.listdir(EMOTION_FORGE_DIR):
                fp = os.path.join(EMOTION_FORGE_DIR, fn)
                try:
                    if os.path.isfile(fp) and os.path.getmtime(fp) < cutoff:
                        os.remove(fp)
                except OSError:
                    pass
        except OSError:
            pass

    def forge_emotion_options(
        self,
        base_emotion: str = "gentle",
        sample_name: Optional[str] = None,
        source_emotion: str = "normal",
        temp_ref_path: Optional[str] = None,
        preview_text: Optional[str] = None,
        option_count: int = 3,
        round_index: int = 0,
        auto_tune: bool = True,
        pitch_semitones: Optional[float] = None,
        warmth_breath: Optional[float] = None,
        tremor_intensity: Optional[float] = None,
        speed: Optional[float] = None,
        language: str = "vi",
        render_device: str = "auto",
    ) -> Dict:
        """
        Đúc N phương án biến thể cảm xúc khác nhau từ 1 giọng gốc (mỗi lượt bấm sinh bộ Seed & Sắc thái mới 100%):
        - Cho phép người dùng nghe thử từng Option, so sánh trực tiếp rồi gắn Tag cảm xúc (VD: 'Nhẹ nhàng 1', 'Nhẹ nhàng 2', 'Hào hứng').
        """
        os.makedirs(EMOTION_FORGE_DIR, exist_ok=True)
        self._cleanup_old_emotion_forge_files()

        emo_k = resolve_base_emotion_key(base_emotion)
        emo_cfg = EMOTION_PROFILES.get(emo_k, EMOTION_PROFILES["gentle"])
        emo_label = str(emo_cfg.get("label") or emo_k)

        prompts = list(emo_cfg.get("sample_prompts") or [])
        chosen_text = (preview_text or "").strip()
        if not chosen_text:
            chosen_text = (
                prompts[int(round_index) % len(prompts)]
                if prompts
                else "Xin chào các bạn, đây là bản thử sắc thái cảm xúc mới được biến đổi từ giọng gốc."
            )

        is_temp_ref = False
        custom_ref_tx: Optional[str] = None
        if temp_ref_path and os.path.isfile(temp_ref_path):
            ref_path = temp_ref_path
            is_temp_ref = True
            source_label = "File giọng gốc tải lên"
        elif sample_name:
            ref_path, actual_src_emo = self.resolve_profile_wav_path(sample_name, source_emotion or "normal")
            custom_ref_tx = self.get_saved_profile_transcript(sample_name, actual_src_emo)
            source_label = sample_name
        else:
            raise HTTPException(status_code=400, detail="Vui lòng chọn Giọng gốc hoặc tải lên file mẫu giọng gốc.")

        cnt = max(1, min(4, int(option_count or 3)))
        center_pitch = (
            float( emo_cfg.get("forge_pitch_st", 0.0) )
            if (auto_tune or pitch_semitones is None)
            else float(np.clip(float(pitch_semitones), -3.0, 3.0))
        )
        center_warmth = (
            float( emo_cfg.get("forge_warmth", 0.0) )
            if (auto_tune or warmth_breath is None)
            else float(np.clip(float(warmth_breath), -1.0, 1.0))
        )
        center_tremor = (
            float( emo_cfg.get("forge_tremor", 0.0) )
            if (auto_tune or tremor_intensity is None)
            else float(np.clip(float(tremor_intensity), 0.0, 1.0))
        )
        center_speed = (
            float( emo_cfg.get("speed_mul", 1.0) )
            if (auto_tune or speed is None)
            else float(np.clip(float(speed), 0.70, 1.35))
        )

        # Phân cực hướng biến tấu tự nhiên giữa nhóm cảm xúc Sáng/Năng lượng (+) và nhóm Ấm/Lắng đọng (-)
        if emo_k in ("happy", "excited", "angry", "surprised"):
            pol = 1.0
        elif emo_k in ("gentle", "emotional", "sad", "crying", "whisper"):
            pol = -1.0
        else:
            pol = 0.0

        round_entropy = secrets.randbelow(800_000) + 10_000 + int(round_index) * 13_337
        rng = np.random.default_rng(round_entropy)

        nuance_templates = [
            {
                "title": f"{emo_label} • Hài hòa tự nhiên",
                "d_pitch": 0.0,
                "d_warmth": 0.0,
                "d_tremor": 0.0,
                "spd_mul": 1.00,
                "pause_sc": 1.00,
                "temp": 0.36,
                "c_temp": 0.01,
                "cfg": 2.24,
            },
            {
                "title": f"{emo_label} • Đậm biểu cảm & Nhấn sâu",
                "d_pitch": 0.28 * pol if pol != 0 else 0.24,
                "d_warmth": -0.14 * pol if pol != 0 else 0.18,
                "d_tremor": 0.14 if emo_k in ("emotional", "crying") else 0.0,
                "spd_mul": 1.03 if pol > 0 else 0.96,
                "pause_sc": 0.88 if pol > 0 else 1.12,
                "temp": 0.44,
                "c_temp": 0.03,
                "cfg": 2.15,
            },
            {
                "title": f"{emo_label} • Biến tấu nhịp & Màu giọng",
                "d_pitch": 0.50 * pol if pol != 0 else -0.26,
                "d_warmth": -0.24 * pol if pol != 0 else -0.18,
                "d_tremor": 0.22 if emo_k in ("emotional", "crying") else 0.0,
                "spd_mul": 1.06 if pol > 0 else 0.93,
                "pause_sc": 0.80 if pol > 0 else 1.24,
                "temp": 0.50,
                "c_temp": 0.04,
                "cfg": 2.08,
            },
            {
                "title": f"{emo_label} • Tiết tấu sáng tạo",
                "d_pitch": -0.22 * pol if pol != 0 else 0.38,
                "d_warmth": 0.16 * pol if pol != 0 else 0.24,
                "d_tremor": 0.10 if emo_k in ("emotional", "crying") else 0.0,
                "spd_mul": 0.98 if pol > 0 else 1.02,
                "pause_sc": 1.06,
                "temp": 0.52,
                "c_temp": 0.04,
                "cfg": 2.12,
            },
        ]

        options_out: List[Dict] = []
        batch_id = secrets.token_hex(6)

        for opt_i in range(cnt):
            tpl = nuance_templates[opt_i % len(nuance_templates)]
            take_seed = int(round_entropy + opt_i * 7919 + int(rng.integers(17, 4999)))
            p_st = round(float(np.clip(center_pitch + tpl["d_pitch"] + float(rng.uniform(-0.08, 0.08)), -2.6, 2.6)), 2)
            w_br = round(float(np.clip(center_warmth + tpl["d_warmth"] + float(rng.uniform(-0.06, 0.06)), -1.0, 1.0)), 2)
            tr_v = round(
                float(
                    np.clip(
                        center_tremor + tpl["d_tremor"] + (float(rng.uniform(-0.03, 0.04)) if center_tremor > 0 else 0.0),
                        0.0,
                        1.0,
                    )
                ),
                2,
            )
            spd_v = round(float(np.clip(center_speed * tpl["spd_mul"] * float(rng.uniform(0.988, 1.012)), 0.68, 1.42)), 2)
            psc_v = round(float(np.clip(float(tpl.get("pause_sc", 1.0)), 0.65, 1.50)), 2)

            sculpt_box: Dict = {
                "base_emotion": emo_k,
                "pitch_semitones": p_st,
                "warmth_breath": w_br,
                "tremor_intensity": tr_v,
            }

            play_wav, play_sr = self.synthesize(
                raw_text=chosen_text,
                ref_path=ref_path,
                is_temp_ref=is_temp_ref,
                emotion=emo_k,
                has_dedicated_emotion=True,
                speed=spd_v,
                temperature=float(tpl["temp"]),
                denoise=True,
                render_device=render_device,
                guidance_scale=float(tpl["cfg"]),
                class_temperature=float(tpl["c_temp"]),
                timbre_match=False,
                normalize_numbers=True,
                seed=take_seed,
                custom_ref_text=custom_ref_tx,
                normalize_lufs=True,
                target_lufs=-16.0,
                pause_scale=psc_v,
                voice_fx="clean",
                language=language,
                emotion_sculpt=sculpt_box,
            )

            if "_ref24k" in sculpt_box and isinstance(sculpt_box["_ref24k"], np.ndarray):
                ref_24k = sculpt_box["_ref24k"]
            else:
                # Dự phòng khi `synthesize` được gọi qua lớp giả lập kiểm thử
                if int(play_sr) == DEFAULT_SAMPLE_RATE:
                    raw_24k = np.asarray(play_wav, dtype=np.float32)
                else:
                    from scipy import signal as _sp_sig
                    g = int(np.gcd(DEFAULT_SAMPLE_RATE, int(play_sr)))
                    raw_24k = _sp_sig.resample_poly(
                        np.asarray(play_wav, dtype=np.float32),
                        up=DEFAULT_SAMPLE_RATE // g,
                        down=int(play_sr) // g,
                    ).astype(np.float32)
                ref_24k = sculpt_emotional_voice_dsp(
                    raw_24k,
                    sr=DEFAULT_SAMPLE_RATE,
                    base_emotion=emo_k,
                    pitch_semitones=p_st,
                    warmth_breath=w_br,
                    tremor_intensity=tr_v,
                    seed=take_seed,
                )
                play_wav = ref_24k
                play_sr = DEFAULT_SAMPLE_RATE

            take_id = f"{batch_id}{opt_i + 1:02d}{secrets.token_hex(3)}"
            play_path = os.path.join(EMOTION_FORGE_DIR, f"take_{take_id}_play.wav")
            ref_path_out = os.path.join(EMOTION_FORGE_DIR, f"take_{take_id}_ref24k.wav")
            meta_path = os.path.join(EMOTION_FORGE_DIR, f"take_{take_id}.json")

            sf.write(play_path, play_wav, int(play_sr), subtype="PCM_16")
            sf.write(ref_path_out, ref_24k, DEFAULT_SAMPLE_RATE, subtype="PCM_16")

            metrics = analyze_audio_signal(ref_24k, sr=DEFAULT_SAMPLE_RATE)
            clean_tx = re.sub(r"\[[^\[\]]*\]", " ", chosen_text)
            clean_tx = re.sub(r"\s+", " ", clean_tx).strip()

            recipe_meta = {
                "pitch_semitones": p_st,
                "warmth_breath": w_br,
                "tremor_intensity": tr_v,
                "speed": spd_v,
                "seed": take_seed,
            }
            take_meta = {
                "take_id": take_id,
                "option_index": opt_i + 1,
                "nuance_title": tpl["title"],
                "source_sample_name": sample_name or "",
                "source_label": source_label,
                "base_emotion": emo_k,
                "base_emotion_label": emo_label,
                "preview_text": chosen_text,
                "reference_transcript": clean_tx or chosen_text,
                "duration_sec": round(float(metrics.get("duration_sec") or (len(ref_24k) / float(DEFAULT_SAMPLE_RATE))), 2),
                "f0_hz": round(float(metrics.get("f0_mean_hz") or 0.0), 1),
                "lufs_integrated": round(float(metrics.get("lufs_integrated") or -16.0), 1),
                "recipe": recipe_meta,
                "created_at": int(time.time()),
            }
            with open(meta_path, "w", encoding="utf-8") as mf:
                json.dump(take_meta, mf, ensure_ascii=False, indent=2)

            options_out.append(
                {
                    **take_meta,
                    "audio_url": f"/api/emotions/forge/{take_id}/audio",
                }
            )

        return {
            "batch_id": batch_id,
            "round_index": int(round_index),
            "base_emotion": emo_k,
            "base_emotion_label": emo_label,
            "source_label": source_label,
            "preview_text": chosen_text,
            "options": options_out,
        }

    def get_forged_take_audio_path(self, take_id: str, kind: str = "play") -> str:
        clean_id = re.sub(r"[^a-f0-9]", "", (take_id or "").strip().lower())
        if not clean_id or clean_id != (take_id or "").strip().lower():
            raise HTTPException(status_code=400, detail="Mã phương án giọng cảm xúc không hợp lệ.")
        suffix = "ref24k" if kind == "ref24k" else "play"
        p = os.path.abspath(os.path.join(EMOTION_FORGE_DIR, f"take_{clean_id}_{suffix}.wav"))
        if not p.startswith(os.path.abspath(EMOTION_FORGE_DIR) + os.sep) or not os.path.isfile(p):
            raise HTTPException(
                status_code=404,
                detail="Phương án nghe thử này đã hết hạn hoặc không tồn tại. Vui lòng bấm Tạo lượt mới.",
            )
        return p

    def save_forged_emotion_variant(
        self,
        take_id: str,
        save_mode: str = "attach_emotion",
        target_profile_name: str = "",
        tag_label: str = "",
        slot_mode: str = "auto_new",
        new_profile_name: str = "",
        category: Optional[str] = None,
    ) -> Dict:
        """
        Gắn Tag cảm xúc và lưu phương án giọng ưng ý nhất vào:
        - `attach_emotion`: Lưu làm sắc thái con ngay trong nhân vật gốc (tự hỗ trợ đa biến thể 'Nhẹ nhàng 1', 'Nhẹ nhàng 2'...).
        - `new_profile`: Tách thành một Nhân vật mới độc lập trong Kho Giọng.
        """
        ref24k_path = self.get_forged_take_audio_path(take_id, kind="ref24k")
        clean_id = re.sub(r"[^a-f0-9]", "", take_id.strip().lower())
        meta_path = os.path.join(EMOTION_FORGE_DIR, f"take_{clean_id}.json")
        meta: Dict = {}
        if os.path.isfile(meta_path):
            try:
                with open(meta_path, "r", encoding="utf-8") as mf:
                    meta = json.load(mf)
            except Exception:
                meta = {}

        base_emo = resolve_base_emotion_key(str(meta.get("base_emotion") or "gentle"))
        default_lbl = str(meta.get("base_emotion_label") or EMOTION_PROFILES.get(base_emo, {}).get("label") or "Nhẹ nhàng")
        ref_tx = strip_hallucination_clauses(str(meta.get("reference_transcript") or meta.get("preview_text") or ""))

        mode_clean = "new_profile" if (save_mode or "").strip().lower() == "new_profile" else "attach_emotion"

        with self.profile_lock:
            profiles = self.load_profiles()

            if mode_clean == "new_profile":
                clean_new_char = (new_profile_name or "").strip()[:80]
                if not clean_new_char:
                    src_n = (target_profile_name or meta.get("source_sample_name") or "Giọng Mới").strip()
                    clean_new_char = f"{src_n} - {(tag_label or default_lbl).strip()}"[:80]
                safe_stem = re.sub(r'[<>:"/\\|?*]+', "_", clean_new_char.replace(" ", "_"))
                dst_wav_name = f"{safe_stem}_normal.wav"
                shutil.copyfile(ref24k_path, os.path.join(SAMPLES_DIR, dst_wav_name))

                cat_clean = (category or "").strip().lower()
                if not cat_clean and target_profile_name in profiles:
                    cat_clean = str(profiles[target_profile_name].get("category") or "")
                resolved_cat = (
                    ""
                    if cat_clean in ("", "all")
                    else (cat_clean if cat_clean in VOICE_CATEGORIES else self._infer_default_category(clean_new_char))
                )
                entry_new: Dict = {
                    "emotions": {"normal": dst_wav_name},
                    "transcripts": {"normal": ref_tx} if ref_tx else {},
                    "category": resolved_cat,
                    "consent_verified_at": int(time.time()),
                    "forged_from": {
                        "source_voice": target_profile_name or meta.get("source_sample_name") or "",
                        "base_emotion": base_emo,
                        "tag_label": (tag_label or default_lbl).strip(),
                        "recipe": meta.get("recipe") or {},
                    },
                }
                if not is_seller_machine():
                    entry_new["user_created"] = True
                profiles[clean_new_char] = entry_new
                self.save_profiles(profiles)
                self.clear_cache()
                return {
                    "save_mode": "new_profile",
                    "profile_name": clean_new_char,
                    "emotion_key": "normal",
                    "tag_label": "Bình thường",
                    "wav_filename": dst_wav_name,
                }

            # Chế độ mặc định: Gắn làm Sắc thái con (Tag cảm xúc) bên trong nhân vật gốc
            raw_target = (target_profile_name or meta.get("source_sample_name") or "").strip()[:80]
            if not raw_target:
                raise HTTPException(status_code=400, detail="Vui lòng chọn hoặc nhập tên Nhân vật gốc để gắn Tag cảm xúc.")

            matched_target = self._match_profile_key(profiles, raw_target) or raw_target
            is_brand_new_char = matched_target not in profiles
            if is_brand_new_char:
                cat_in = (category or "").strip().lower()
                profiles[matched_target] = {
                    "emotions": {},
                    "transcripts": {},
                    "emotion_labels": {},
                    "category": cat_in if cat_in in VOICE_CATEGORIES else self._infer_default_category(matched_target),
                }
                if not is_seller_machine():
                    profiles[matched_target]["user_created"] = True

            prof_entry = profiles[matched_target]
            prof_entry.setdefault("emotions", {})
            prof_entry.setdefault("transcripts", {})
            prof_entry.setdefault("emotion_labels", {})

            user_label_raw = re.sub(r"\s+", " ", (tag_label or "").strip())[:48]
            final_label = user_label_raw or default_lbl
            desired_key = slugify_emotion_tag_key(final_label, base_emotion=base_emo)
            if desired_key == "normal" and len(prof_entry["emotions"]) > 0 and slot_mode != "overwrite":
                desired_key = f"{base_emo}_1"

            existing_emos = prof_entry["emotions"]
            is_overwrite = (slot_mode or "auto_new").strip().lower() == "overwrite"

            if not is_overwrite and desired_key in existing_emos:
                # Tự động cấp slot đa biến thể: VD 'gentle' đã có -> tạo 'gentle_2' ('Nhẹ nhàng 2'), 'gentle_3' ('Nhẹ nhàng 3')...
                stem_key = re.sub(r"_\d+$", "", desired_key)
                next_idx = 2
                while f"{stem_key}_{next_idx}" in existing_emos:
                    next_idx += 1
                emo_slot_key = f"{stem_key}_{next_idx}"
                # Nếu người dùng chưa tự gõ số thứ tự cuối tên Tag, tự động đính số thứ tự rõ ràng
                if not re.search(r"\d+$", final_label):
                    final_label = f"{final_label} {next_idx}"
            else:
                emo_slot_key = desired_key

            safe_char_stem = re.sub(r'[<>:"/\\|?*]+', "_", matched_target.replace(" ", "_"))
            dst_wav_name = f"{safe_char_stem}_{emo_slot_key}.wav"
            shutil.copyfile(ref24k_path, os.path.join(SAMPLES_DIR, dst_wav_name))

            prof_entry["emotions"][emo_slot_key] = dst_wav_name
            if ref_tx:
                prof_entry["transcripts"][emo_slot_key] = ref_tx
            prof_entry["emotion_labels"][emo_slot_key] = {
                "label": final_label,
                "base_emotion": base_emo,
                "recipe": meta.get("recipe") or {},
                "updated_at": int(time.time()),
                **({"customer_added": True} if not is_seller_machine() else {}),
            }

            self.save_profiles(profiles)
            self.clear_cache()
            return {
                "save_mode": "attach_emotion",
                "profile_name": matched_target,
                "emotion_key": emo_slot_key,
                "tag_label": final_label,
                "base_emotion": base_emo,
                "wav_filename": dst_wav_name,
            }

    def attach_direct_emotion_audio_file(
        self,
        target_profile_name: str,
        temp_upload_path: str,
        base_emotion: str = "gentle",
        tag_label: str = "",
        slot_mode: str = "auto_new",
        auto_trim_golden: bool = True,
        clean_bgm: bool = False,
        ref_transcript: Optional[str] = None,
        category: Optional[str] = None,
        consent_confirmed: bool = True,
    ) -> Dict:
        """
        Gắn trực tiếp file âm thanh có sẵn (.WAV / .MP3 / .M4A...) làm một Sắc thái cảm xúc của nhân vật
        MÀ KHÔNG CẦN tạo lại bằng AI:
        - Tự chuẩn hóa về 24kHz Mono PCM_16, hỗ trợ tự trích đoạn Mẫu Vàng 6–10.5s nếu file gốc dài (> 12s).
        - Hỗ trợ gắn nhiều Tag cảm xúc trên cùng nhân vật (VD: 'Nhẹ nhàng', 'Nhẹ nhàng 2', 'Xúc động', 'Hào hứng'...).
        """
        raw_target = (target_profile_name or "").strip()[:80]
        if not raw_target:
            raise HTTPException(status_code=400, detail="Vui lòng chọn hoặc nhập tên Nhân vật để gắn file cảm xúc.")

        if clean_bgm:
            mono_24k = isolate_vocal_from_background_music(temp_upload_path, target_sr=DEFAULT_SAMPLE_RATE)
        else:
            mono_24k = load_mono_waveform(temp_upload_path, target_sr=DEFAULT_SAMPLE_RATE)

        if len(mono_24k) < int(0.35 * DEFAULT_SAMPLE_RATE):
            raise HTTPException(status_code=400, detail="File âm thanh quá ngắn (dưới 0.35 giây) hoặc không hợp lệ.")

        orig_dur_sec = round(len(mono_24k) / float(DEFAULT_SAMPLE_RATE), 2)
        if auto_trim_golden and orig_dur_sec > 12.0:
            opt = extract_golden_reference_segment(mono_24k, sr=DEFAULT_SAMPLE_RATE)
            final_24k = np.asarray(opt["trimmed_wav"], dtype=np.float32)
            trimmed_info = {
                "auto_trimmed": True,
                "start_sec": opt["start_sec"],
                "end_sec": opt["end_sec"],
                "original_duration_sec": orig_dur_sec,
            }
        else:
            final_24k = clean_and_trim_reference(
                mono_24k,
                sr=DEFAULT_SAMPLE_RATE,
                apply_denoise=True,
                max_dur=max(15.0, min(orig_dur_sec + 0.5, 22.0)) if not auto_trim_golden else 10.5,
            )
            trimmed_info = {
                "auto_trimmed": False,
                "start_sec": 0.0,
                "end_sec": round(len(final_24k) / float(DEFAULT_SAMPLE_RATE), 2),
                "original_duration_sec": orig_dur_sec,
            }

        peak = float(np.max(np.abs(final_24k)))
        if peak > 1e-5:
            final_24k = (final_24k / peak * 0.88).astype(np.float32)

        quality_rep = evaluate_voice_sample_quality(final_24k, sr=DEFAULT_SAMPLE_RATE)
        base_emo = resolve_base_emotion_key(base_emotion)
        default_lbl = str(EMOTION_PROFILES.get(base_emo, {}).get("label") or "Nhẹ nhàng")

        with self.profile_lock:
            profiles = self.load_profiles()
            matched_target = self._match_profile_key(profiles, raw_target) or raw_target
            is_brand_new_char = matched_target not in profiles

            if is_brand_new_char:
                cat_in = (category or "").strip().lower()
                profiles[matched_target] = {
                    "emotions": {},
                    "transcripts": {},
                    "emotion_labels": {},
                    "category": cat_in if cat_in in VOICE_CATEGORIES else self._infer_default_category(matched_target),
                }
                if not is_seller_machine():
                    profiles[matched_target]["user_created"] = True
            elif category is not None and category.strip():
                cat_in = category.strip().lower()
                if cat_in in VOICE_CATEGORIES:
                    profiles[matched_target]["category"] = "" if cat_in == "all" else cat_in

            prof_entry = profiles[matched_target]
            prof_entry.setdefault("emotions", {})
            prof_entry.setdefault("transcripts", {})
            prof_entry.setdefault("emotion_labels", {})
            if consent_confirmed:
                prof_entry["consent_verified_at"] = int(time.time())

            user_label_raw = re.sub(r"\s+", " ", (tag_label or "").strip())[:48]
            final_label = user_label_raw or default_lbl
            desired_key = slugify_emotion_tag_key(final_label, base_emotion=base_emo)

            existing_emos = prof_entry["emotions"]
            is_overwrite = (slot_mode or "auto_new").strip().lower() == "overwrite"

            if not is_overwrite and desired_key in existing_emos:
                stem_key = re.sub(r"_\d+$", "", desired_key)
                next_idx = 2
                while f"{stem_key}_{next_idx}" in existing_emos:
                    next_idx += 1
                emo_slot_key = f"{stem_key}_{next_idx}"
                if not re.search(r"\d+$", final_label):
                    final_label = f"{final_label} {next_idx}"
            else:
                emo_slot_key = desired_key

            safe_char_stem = re.sub(r'[<>:"/\\|?*]+', "_", matched_target.replace(" ", "_"))
            dst_wav_name = f"{safe_char_stem}_{emo_slot_key}.wav"
            sf.write(os.path.join(SAMPLES_DIR, dst_wav_name), final_24k, DEFAULT_SAMPLE_RATE, subtype="PCM_16")

            prof_entry["emotions"][emo_slot_key] = dst_wav_name
            clean_tx = strip_hallucination_clauses(ref_transcript) if ref_transcript else ""
            if clean_tx:
                prof_entry["transcripts"][emo_slot_key] = clean_tx
            else:
                # Xóa lời mẫu cũ của slot này (nếu ghi đè) để hệ thống nhận diện lại khớp 100% file mới
                prof_entry["transcripts"].pop(emo_slot_key, None)

            if emo_slot_key != "normal" or final_label.lower() != "bình thường" or not is_seller_machine():
                prof_entry["emotion_labels"][emo_slot_key] = {
                    "label": final_label,
                    "base_emotion": base_emo,
                    "source": "direct_file",
                    "updated_at": int(time.time()),
                    **({"customer_added": True} if not is_seller_machine() else {}),
                }

            self.save_profiles(profiles)
            self.clear_cache()
            return {
                "save_mode": "direct_file",
                "profile_name": matched_target,
                "emotion_key": emo_slot_key,
                "tag_label": final_label,
                "base_emotion": base_emo,
                "wav_filename": dst_wav_name,
                "saved_duration_sec": round(len(final_24k) / float(DEFAULT_SAMPLE_RATE), 2),
                "trimmed_info": trimmed_info,
                "quality_report": quality_rep,
            }


# Khởi tạo Singleton Engine dùng chung cho toàn bộ API Router
voice_engine = VoiceCloneEngine()
