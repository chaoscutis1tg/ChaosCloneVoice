"""
================================================================================
MODULE: engine.py (Động cơ AI OmniVoice, Whisper ASR & Quản lý Bộ nhớ đệm Giọng)
ĐÂY LÀ MODULE GÌ:
    Trái tim điều phối mô hình học sâu của hệ thống:
    - Khởi tạo OmniVoice & Whisper ASR với cơ chế ưu tiên bộ nhớ đệm Offline cục bộ.
    - Quản lý chuyển đổi linh hoạt CPU / GPU (CUDA) an toàn luồng (Thread-safe Lock).
    - Quản lý danh sách nhân vật (`profiles.json`) và lưu/đọc bộ nhớ đệm đặc trưng giọng
      (`VoiceClonePrompt` trong `samples/.prompt_cache/`) giúp tăng tốc gấp nhiều lần.

HƯỚNG PHÁT TRIỂN TIẾP:
    - Bổ sung chế độ "Voice Design" (tạo giọng nhân vật hoàn toàn mới bằng mô tả giới tính,
      độ tuổi, cao độ thông qua tham số `instruct` có sẵn của OmniVoice).
    - Hỗ trợ đa ngôn ngữ (Anh, Nhật, Hàn, Trung...) bằng cách mở tham số `language` ra API.
    - Cho phép người dùng tự sửa tay văn bản mẫu (`custom_ref_text`) trong `profiles.json`.
================================================================================
"""

import gc
import hashlib
import json
import os
import re
import threading
from typing import Dict, Optional, Tuple

import numpy as np
import soundfile as sf
import torch
from fastapi import HTTPException

from .audio_dsp import clean_and_trim_reference, load_mono_waveform, postprocess_generated_audio
from .config import (
    DEFAULT_SAMPLE_RATE,
    PROFILES_FILE,
    PROMPT_CACHE_DIR,
    PROMPT_CACHE_VERSION,
    SAMPLES_DIR,
)
from .network import detect_gpu_info
from .text_processor import clean_reference_transcript, sanitize_vietnamese_text


def _resolve_hf_repo_offline_first(repo_id: str) -> str:
    """Ưu tiên dùng mô hình đã tải sẵn trong máy để khởi động nhanh và chạy được khi mất mạng."""
    if os.path.isdir(repo_id):
        return repo_id
    try:
        from huggingface_hub import snapshot_download

        return snapshot_download(repo_id, local_files_only=True)
    except Exception:
        return repo_id


class VoiceCloneEngine:
    """Quản lý tập trung mô hình OmniVoice, khóa đồng bộ suy luận và kho mẫu giọng."""

    def __init__(self) -> None:
        self.model = None
        self.loading: bool = True
        self.load_error: Optional[str] = None
        self.gpu_info: Dict[str, str] = {"gpu_name": "", "gpu_warning": ""}
        self.inference_lock = threading.Lock()
        self.prompt_memory_cache: Dict[str, object] = {}

    def initialize(self) -> None:
        """Nạp mô hình OmniVoice & Whisper ASR khi khởi động máy chủ."""
        self.loading = True
        self.gpu_info = detect_gpu_info()
        try:
            from omnivoice import OmniVoice

            device = "cuda:0" if torch.cuda.is_available() else "cpu"
            dtype = torch.float16 if torch.cuda.is_available() else torch.float32
            print(f"[ChaosEngine] Dang khoi tao mo hinh OmniVoice tren thiet bi: {device}...")

            omni_path = _resolve_hf_repo_offline_first("k2-fsa/OmniVoice")
            asr_path = _resolve_hf_repo_offline_first("openai/whisper-large-v3-turbo")

            self.model = OmniVoice.from_pretrained(
                omni_path,
                device_map=device,
                dtype=dtype,
                load_asr=True,
                asr_model_name=asr_path,
            )
            self.model.current_device = device
            self.load_error = None
            print(f"[ChaosEngine] San sang phuc vu tren {device}!")
        except Exception as exc:
            self.load_error = str(exc)
            print(f"[ChaosEngine] Loi khoi tao OmniVoice: {exc}")
        finally:
            self.loading = False

    # ------------------------------------------------------------------
    # Quản lý Hồ sơ Nhân vật (Profiles CRUD)
    # ------------------------------------------------------------------

    def load_profiles(self) -> Dict:
        if os.path.exists(PROFILES_FILE):
            with open(PROFILES_FILE, "r", encoding="utf-8") as f:
                return json.load(f)
        return {}

    def save_profiles(self, profiles: Dict) -> None:
        with open(PROFILES_FILE, "w", encoding="utf-8") as f:
            json.dump(profiles, f, ensure_ascii=False, indent=2)

    def add_or_update_profile_audio(self, name: str, emotion: str, temp_upload_path: str) -> Dict:
        """Chuẩn hóa file ghi âm tải lên về chuẩn WAV 24kHz Mono PCM_16 và lưu vào kho nhân vật."""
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

        profiles = self.load_profiles()
        if clean_name not in profiles:
            profiles[clean_name] = {"emotions": {}}
        profiles[clean_name]["emotions"][emotion] = safe_filename
        self.save_profiles(profiles)
        return profiles[clean_name]

    def resolve_profile_wav_path(self, sample_name: str, emotion: str = "normal") -> str:
        """Tìm đường dẫn file .wav vật lý tương ứng với tên nhân vật và cảm xúc."""
        profiles = self.load_profiles()
        target_path = None

        if sample_name in profiles:
            emotions = profiles[sample_name].get("emotions", {})
            wav_name = emotions.get(emotion) or emotions.get("normal")
            if not wav_name and emotions:
                wav_name = next(iter(emotions.values()))
            if wav_name:
                target_path = os.path.join(SAMPLES_DIR, wav_name)
        else:
            fname = sample_name if sample_name.lower().endswith(".wav") else f"{sample_name}.wav"
            target_path = os.path.join(SAMPLES_DIR, fname)

        if not target_path or not os.path.exists(target_path):
            raise HTTPException(
                status_code=404,
                detail=f"Không tìm thấy file giọng mẫu của nhân vật '{sample_name}'.",
            )
        return target_path

    # ------------------------------------------------------------------
    # Quản lý Cache Đặc trưng Giọng & Tổng hợp Tiếng nói
    # ------------------------------------------------------------------

    def clear_cache(self) -> int:
        """Dọn sạch bộ nhớ đệm đặc trưng giọng (RAM + Đĩa) và giải phóng bộ nhớ đệm PyTorch/CUDA."""
        mem_count = len(self.prompt_memory_cache)
        self.prompt_memory_cache.clear()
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
                hint = self.gpu_info.get("gpu_warning") or "Máy không có CUDA khả dụng."
                raise HTTPException(status_code=400, detail=f"Không thể dùng GPU: {hint}")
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
        raw_text = None
        try:
            if self.model._asr_pipe is None:
                self.model.load_asr_model()
            res = self.model._asr_pipe(
                {"array": wav_1d, "sampling_rate": sr},
                generate_kwargs={"language": "vi", "task": "transcribe"},
            )
            raw_text = res.get("text", "")
        except Exception:
            try:
                raw_text = self.model.transcribe((wav_1d, sr))
            except Exception:
                return None

        return clean_reference_transcript(
            raw_transcript=raw_text,
            audio_duration_sec=len(wav_1d) / float(sr),
            weight_calculator=self.model.duration_estimator.calculate_total_weight,
        )

    def _get_or_build_prompt(self, ref_path: str, apply_denoise: bool, cacheable: bool = True):
        from omnivoice.models.omnivoice import VoiceClonePrompt

        sr = self.model.sampling_rate
        cache_key = None
        disk_path = None

        if cacheable and os.path.exists(ref_path):
            st = os.stat(ref_path)
            raw_id = f"{PROMPT_CACHE_VERSION}|{os.path.abspath(ref_path)}|{st.st_mtime_ns}|{st.st_size}|dn={int(apply_denoise)}"
            cache_key = hashlib.sha1(raw_id.encode("utf-8")).hexdigest()
            if cache_key in self.prompt_memory_cache:
                return self.prompt_memory_cache[cache_key]

            disk_path = os.path.join(PROMPT_CACHE_DIR, f"{cache_key}.pt")
            if os.path.exists(disk_path):
                try:
                    loaded = VoiceClonePrompt.load(disk_path, map_location="cpu")
                    self.prompt_memory_cache[cache_key] = loaded
                    return loaded
                except Exception:
                    pass

        raw_mono = load_mono_waveform(ref_path, target_sr=sr)
        cleaned_wav = clean_and_trim_reference(raw_mono, sr=sr, apply_denoise=apply_denoise)
        ref_text = self._transcribe_vi(cleaned_wav, sr=sr)

        prompt = self.model.create_voice_clone_prompt(
            ref_audio=(torch.from_numpy(cleaned_wav), sr),
            ref_text=ref_text,
            preprocess_prompt=False,
        )

        if cache_key:
            self.prompt_memory_cache[cache_key] = prompt
            if disk_path:
                try:
                    prompt.save(disk_path)
                except Exception:
                    pass

        return prompt

    def synthesize(
        self,
        raw_text: str,
        ref_path: str,
        is_temp_ref: bool,
        speed: float = 1.0,
        temperature: float = 0.45,
        denoise: bool = True,
        render_device: str = "auto",
    ) -> Tuple[np.ndarray, int]:
        """
        Thực thi trọn vẹn chu trình tổng hợp tiếng nói AI và trả về `(waveform_1d, sample_rate)`.
        """
        if self.loading:
            raise HTTPException(
                status_code=503,
                detail="Mô hình AI đang khởi tạo, vui lòng đợi vài giây rồi thử lại.",
            )
        if self.model is None:
            raise HTTPException(
                status_code=500,
                detail=f"Mô hình OmniVoice chưa sẵn sàng: {self.load_error or 'Lỗi không xác định'}",
            )

        clean_text = sanitize_vietnamese_text(raw_text)
        if not clean_text:
            raise HTTPException(status_code=400, detail="Kịch bản lồng tiếng không hợp lệ.")

        clamped_speed = float(np.clip(speed, 0.5, 2.0))
        clamped_temp = float(np.clip(temperature, 0.05, 1.0))
        pos_temp = round(float(np.clip(clamped_temp * 2.4, 0.20, 2.40)), 3)

        from omnivoice import OmniVoiceGenerationConfig

        with self.inference_lock:
            active_dev = self._switch_device_if_needed(render_device)
            num_steps = 32 if active_dev.startswith("cuda") else 24

            voice_prompt = self._get_or_build_prompt(
                ref_path=ref_path,
                apply_denoise=denoise,
                cacheable=not is_temp_ref,
            )

            gen_config = OmniVoiceGenerationConfig(
                num_step=num_steps,
                guidance_scale=2.0,
                t_shift=0.1,
                layer_penalty_factor=5.0,
                position_temperature=pos_temp,
                class_temperature=0.0,
                denoise=denoise,
                preprocess_prompt=False,
                postprocess_output=True,
                audio_chunk_duration=12.0,
                audio_chunk_threshold=18.0,
                pad_duration=0.02,
                fade_duration=0.02,
            )

            print(
                f"[ChaosEngine] Render ({active_dev}, steps={num_steps}, temp={pos_temp}, speed={clamped_speed}): {clean_text}"
            )
            audios = self.model.generate(
                text=clean_text,
                language="vi",
                voice_clone_prompt=voice_prompt,
                speed=clamped_speed,
                generation_config=gen_config,
            )

        sr = int(self.model.sampling_rate)
        final_wav = postprocess_generated_audio(audios[0], sr=sr)
        return final_wav, sr


# Khởi tạo Singleton Engine dùng chung cho toàn bộ API Router
voice_engine = VoiceCloneEngine()

