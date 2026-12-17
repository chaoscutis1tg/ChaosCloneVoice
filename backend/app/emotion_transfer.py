"""
================================================================================
MODULE: emotion_transfer.py (Chuyển Giao Cảm Xúc Điện Ảnh & Đúc Bộ Mẫu Cảm Xúc Thật)
ĐÂY LÀ MODULE GÌ:
    Giải quyết bài toán cốt lõi để tạo giọng giàu cảm xúc cấp độ Google Flow
    nhưng vẫn mang đúng 100% màu giọng nhân vật riêng trong Kho Giọng ChaoStudio:
    1. Chuyển giao Ngữ điệu - Âm sắc trên không gian Lượng tử RVQ 8 Lớp
       (`transfer_acting_prosody_to_character_timbre`):
       - Nhận luồng âm thanh diễn xuất thật (từ Google Native Audio hoặc file diễn viên)
         chứa trọn vẹn nhịp thở, nhấn nhá, tiếng cười, tiếng nghẹn, đường cong F0.
       - Căn chỉnh dải cao độ trung tâm (Median F0 Register Alignment) về đúng quãng
         dây thanh tự nhiên của nhân vật đích mà giữ nguyên 100% biên độ biểu cảm
         lên/xuống ($\Delta F_0(t)$).
       - Mã hóa qua bộ lượng tử thần kinh `audio_tokenizer` 8 lớp: Khóa cố định Lớp 0
         (Khung xương Ngữ điệu, Nhịp điệu & Biểu cảm) và giải mã khuếch tán có điều kiện
         Lớp 1..7 theo `VoiceClonePrompt` của nhân vật đích -> tái tạo âm sắc nhân vật
         trên chính linh hồn diễn xuất đó mà KHÔNG tốn thêm 1 MB tải mô hình ngoài!
    2. Chế độ Tổng hợp Trực tiếp "Diễn Xuất Điện Ảnh" (`synthesize_cinematic_acting_line`).
    3. Công cụ "Đúc Bộ Mẫu Cảm Xúc Thật 1-Chạm" (`bake_character_emotion_bank`):
       - Tự động tạo và lưu trọn bộ slot `.wav` cảm xúc thật (`gentle`, `emotional`,
         `sad`, `excited`, `angry`, `whisper`) vào hồ sơ nhân vật để dùng lâu dài cả khi
         ngắt mạng chạy 100% Offline!
================================================================================
"""

import math
import os
import re
import time
from typing import Callable, Dict, List, Optional, Tuple

import librosa
import numpy as np
import soundfile as sf
import torch
import torch.nn.functional as F
from fastapi import HTTPException

from .audio_analyzer import analyze_audio_signal
from .audio_dsp import (
    clean_vocoder_fizz_and_floor,
    match_reference_timbre,
    postprocess_generated_audio,
    trim_clause_edges,
)
from .config import (
    DEFAULT_SAMPLE_RATE,
    EMOTION_BANK_BAKE_DIR,
    EMOTION_PROFILES,
    OUTPUT_SAMPLE_RATE,
    SAMPLES_DIR,
    TARGET_LUFS,
)
from .licensing import is_seller_machine
from .text_processor import resolve_base_emotion_key, strip_hallucination_clauses


def _estimate_median_f0_hz(wav_1d: np.ndarray, sr: int = DEFAULT_SAMPLE_RATE) -> float:
    """Đo cao độ trung vị F0 (Hz) vùng hữu thanh để căn khớp quãng giọng Nam/Nữ/Trầm/Cao."""
    wav = np.asarray(wav_1d, dtype=np.float32).squeeze()
    if wav.ndim != 1 or len(wav) < int(0.22 * sr):
        return 0.0
    try:
        f0 = librosa.yin(
            wav,
            fmin=62.0,
            fmax=460.0,
            sr=sr,
            frame_length=1024,
            hop_length=256,
        )
        rms = librosa.feature.rms(y=wav, frame_length=1024, hop_length=256)[0]
        n = min(len(f0), len(rms))
        if n < 4:
            return 0.0
        f0 = f0[:n]
        rms = rms[:n]
        rms_thresh = max(float(np.percentile(rms, 45)), 1e-4)
        valid = f0[(rms >= rms_thresh) & np.isfinite(f0) & (f0 >= 65.0) & (f0 <= 440.0)]
        if len(valid) < 4:
            return 0.0
        return float(np.median(valid))
    except Exception:
        return 0.0


def _align_acting_pitch_register(
    acting_wav: np.ndarray,
    ref_wav: np.ndarray,
    sr: int = DEFAULT_SAMPLE_RATE,
    emotion: str = "normal",
) -> np.ndarray:
    """
    Dịch chuyển êm quãng cao độ trung tâm (DC Pitch Offset) của bản diễn xuất về đúng vùng dây thanh
    của nhân vật đích, nhưng GIỮ NGUYÊN 100% đường cong cảm xúc lên bổng xuống trầm ($\Delta F_0(t)$).
    """
    src_f0 = _estimate_median_f0_hz(acting_wav, sr=sr)
    tgt_f0 = _estimate_median_f0_hz(ref_wav, sr=sr)
    if src_f0 <= 0.0 or tgt_f0 <= 0.0:
        return acting_wav

    # Giữ độ dâng/hạ tự nhiên của từng cảm xúc so với giọng bình thường của nhân vật
    emo_base = resolve_base_emotion_key(emotion)
    natural_emo_offset_st = {
        "normal": 0.0,
        "gentle": -0.25,
        "emotional": -0.20,
        "sad": -0.75,
        "crying": 0.15,
        "happy": 0.85,
        "excited": 1.45,
        "angry": 0.55,
        "surprised": 1.25,
        "whisper": -0.15,
    }.get(emo_base, 0.0)

    desired_center_hz = tgt_f0 * (2.0 ** (natural_emo_offset_st / 12.0))
    shift_st = 12.0 * math.log2(max(55.0, desired_center_hz) / max(55.0, src_f0))
    # Kẹp biên độ dịch chuyển an toàn để không phát sinh hiện tượng méo pha cực đoan
    shift_st = float(np.clip(shift_st, -8.5, 8.5))
    if abs(shift_st) < 0.32:
        return acting_wav

    try:
        shifted = librosa.effects.pitch_shift(
            acting_wav.astype(np.float32),
            sr=sr,
            n_steps=shift_st,
            bins_per_octave=12,
        )
        return np.asarray(shifted, dtype=np.float32)
    except Exception:
        return acting_wav


class NeuralTimbreConverter:
    """
    Bộ Chuyển Đổi Âm Sắc Bảo Toàn Ngữ Điệu Cảm Xúc dựa trên kiến trúc Lượng tử RVQ 8 Lớp sẵn có:
    - Sẵn sàng 100% ngay lập tức (0 MB cần tải thêm, 0% xung đột bộ nhớ).
    """

    def get_public_status(self) -> Dict:
        return {
            "ready": True,
            "mode": "native_rvq_prosody_transfer",
            "label": "Lõi Phủ Màu Giọng Bảo Toàn Cảm Xúc (Tích hợp sẵn • 0 MB tải thêm)",
        }

    def transfer_acting_to_character(
        self,
        omnivoice_model,
        acting_wav_24k: np.ndarray,
        spoken_text: str,
        voice_prompt,
        cleaned_ref_wav: np.ndarray,
        language: str = "vi",
        emotion: str = "normal",
        num_steps: int = 34,
        guidance_scale: float = 2.28,
        seed: int = 42,
    ) -> np.ndarray:
        """
        Thực thi Phủ Màu Giọng Nhân Vật lên bản thu Diễn Xuất Điện Ảnh:
        - Khóa Lớp 0 (Semantic + Nhịp thở + Trường độ âm tiết + Đường cong ngữ điệu diễn xuất).
        - Khuếch tán có điều kiện Lớp 1..7 theo `voice_prompt` của nhân vật đích để tái tạo
          chính xác âm sắc dây thanh của nhân vật.
        """
        sr = int(omnivoice_model.sampling_rate or DEFAULT_SAMPLE_RATE)
        act_clean = trim_clause_edges(acting_wav_24k, sr=sr)
        if len(act_clean) < int(0.16 * sr):
            return act_clean

        # Bước 1: Đưa quãng giọng trung tâm về đúng tầm dây thanh nhân vật đích, giữ nguyên 100% biến thiên cảm xúc
        act_aligned = _align_acting_pitch_register(
            acting_wav=act_clean,
            ref_wav=cleaned_ref_wav,
            sr=sr,
            emotion=emotion,
        )

        act_rms = float(np.sqrt(np.mean(act_aligned**2)))
        if 0.0 < act_rms < 0.095:
            act_aligned = (act_aligned * (0.095 / act_rms)).astype(np.float32)

        tokenizer = omnivoice_model.audio_tokenizer
        hop = int(tokenizer.config.hop_length)
        rem_samples = len(act_aligned) % hop
        if rem_samples > 0:
            act_aligned = np.pad(act_aligned, (0, hop - rem_samples), mode="constant")

        tok_dev = tokenizer.device
        model_dev = omnivoice_model.device

        with torch.inference_mode():
            torch.manual_seed(int(seed))
            if torch.cuda.is_available():
                torch.cuda.manual_seed_all(int(seed))

            wav_tensor = torch.from_numpy(act_aligned[np.newaxis, np.newaxis, :]).to(
                device=tok_dev, dtype=torch.float32
            )
            acting_codes = tokenizer.encode(wav_tensor).audio_codes.squeeze(0)  # (8, T_act)
            num_codebooks, t_len = int(acting_codes.shape[0]), int(acting_codes.shape[1])

            # Nếu đoạn diễn xuất dài (> 12 giây), tự động chia khúc chồng lấp để không bao giờ tràn VRAM
            max_frames_per_pass = int(12.0 * float(tokenizer.config.frame_rate))
            if t_len > max_frames_per_pass:
                return self._transfer_chunked_long_acting(
                    omnivoice_model=omnivoice_model,
                    act_aligned=act_aligned,
                    spoken_text=spoken_text,
                    voice_prompt=voice_prompt,
                    cleaned_ref_wav=cleaned_ref_wav,
                    language=language,
                    emotion=emotion,
                    num_steps=num_steps,
                    guidance_scale=guidance_scale,
                    seed=seed,
                )

            from omnivoice.models.omnivoice import (
                OmniVoiceGenerationConfig,
                _get_time_steps,
                _gumbel_sample,
                _resolve_language,
            )

            plain_tx = re.sub(r"\[[^\[\]]*\]", " ", spoken_text or "")
            plain_tx = re.sub(r"\s+", " ", plain_tx).strip() or "."
            resolved_lang = _resolve_language(language)

            inp = omnivoice_model._prepare_inference_inputs(
                text=plain_tx,
                num_target_tokens=t_len,
                ref_text=getattr(voice_prompt, "ref_text", ""),
                ref_audio_tokens=getattr(voice_prompt, "ref_audio_tokens", None),
                lang=resolved_lang,
                instruct=None,
                denoise=True,
            )

            c_len = int(inp["input_ids"].size(2))
            mask_id = int(omnivoice_model.config.audio_mask_id)

            batch_input_ids = torch.full(
                (2, num_codebooks, c_len),
                mask_id,
                dtype=torch.long,
                device=model_dev,
            )
            batch_audio_mask = torch.zeros((2, c_len), dtype=torch.bool, device=model_dev)
            batch_attention_mask = torch.zeros((2, 1, c_len, c_len), dtype=torch.bool, device=model_dev)

            # Nhánh có điều kiện giọng nhân vật (index 0)
            batch_input_ids[0, :, :c_len] = inp["input_ids"]
            batch_audio_mask[0, :c_len] = inp["audio_mask"]
            batch_attention_mask[0, :, :c_len, :c_len] = True

            # Nhánh phi điều kiện CFG (index 1)
            batch_input_ids[1, :, :t_len] = inp["input_ids"][..., -t_len:]
            batch_audio_mask[1, :t_len] = inp["audio_mask"][..., -t_len:]
            batch_attention_mask[1, :, :t_len, :t_len] = True
            if c_len > t_len:
                pad_diag = torch.arange(t_len, c_len, device=model_dev)
                batch_attention_mask[1, :, pad_diag, pad_diag] = True

            # Khởi tạo mặt nạ: Khóa cứng Lớp 0 (Semantic + Ngữ điệu cảm xúc từ bản diễn xuất),
            # giải mã tái tạo Lớp 1..7 bằng âm sắc thuần khiết của nhân vật đích
            tokens = torch.full(
                (1, num_codebooks, t_len),
                mask_id,
                dtype=torch.long,
                device=model_dev,
            )
            semantic_prosody_layer = acting_codes[0, :].to(device=model_dev, dtype=torch.long)
            tokens[0, 0, :] = semantic_prosody_layer
            batch_input_ids[0, 0, c_len - t_len : c_len] = semantic_prosody_layer
            batch_input_ids[1, 0, :t_len] = semantic_prosody_layer

            steps = max(16, min(48, int(num_steps)))
            gen_cfg = OmniVoiceGenerationConfig(
                num_step=steps,
                guidance_scale=float(np.clip(guidance_scale, 1.65, 3.10)),
                t_shift=0.12,
                layer_penalty_factor=5.0,
                position_temperature=3.85,
                class_temperature=0.0,
                denoise=True,
                preprocess_prompt=False,
                postprocess_output=False,
            )

            total_masked = int((tokens == mask_id).sum().item())
            timesteps = _get_time_steps(t_start=0.0, t_end=1.0, num_step=steps, t_shift=gen_cfg.t_shift).tolist()
            rem = total_masked
            schedule: List[int] = []
            for s_idx in range(steps):
                if s_idx == steps - 1:
                    k_num = rem
                else:
                    k_num = min(rem, math.ceil(total_masked * (timesteps[s_idx + 1] - timesteps[s_idx])))
                schedule.append(int(k_num))
                rem -= int(k_num)

            layer_ids = torch.arange(num_codebooks, device=model_dev).view(1, -1, 1)

            for s_idx in range(steps):
                k = schedule[s_idx]
                if k <= 0:
                    continue

                batch_logits = omnivoice_model(
                    input_ids=batch_input_ids,
                    audio_mask=batch_audio_mask,
                    attention_mask=batch_attention_mask,
                ).logits.to(torch.float32)

                c_logits = batch_logits[0:1, :, c_len - t_len : c_len, :]
                u_logits = batch_logits[1:2, :, :t_len, :]

                pred_tokens, scores = omnivoice_model._predict_tokens_with_scoring(c_logits, u_logits, gen_cfg)
                scores = scores - (layer_ids * gen_cfg.layer_penalty_factor)
                if gen_cfg.position_temperature > 0.0:
                    scores = _gumbel_sample(scores, gen_cfg.position_temperature)

                sample_tokens = tokens[0:1, :, :t_len]
                scores.masked_fill_(sample_tokens != mask_id, -float("inf"))

                avail_masked = int((sample_tokens == mask_id).sum().item())
                k_eff = min(k, avail_masked)
                if k_eff <= 0:
                    break

                _, topk_idx = torch.topk(scores.flatten(), k_eff)
                flat_tokens = sample_tokens.flatten()
                flat_tokens[topk_idx] = pred_tokens.flatten()[topk_idx]
                sample_tokens.copy_(flat_tokens.view_as(sample_tokens))

                tokens[0:1, :, :t_len] = sample_tokens
                batch_input_ids[0:1, :, c_len - t_len : c_len] = sample_tokens
                batch_input_ids[1:2, :, :t_len] = sample_tokens

            decoded_wav = (
                tokenizer.decode(tokens[0].to(tok_dev).unsqueeze(0))
                .audio_values[0]
                .cpu()
                .numpy()
                .squeeze()
                .astype(np.float32)
            )

        # Khớp nhẹ ấm áp phổ LTAS với mẫu giọng thật của nhân vật (±2.0 dB) và lọc sạch tai nghe
        if cleaned_ref_wav is not None and len(cleaned_ref_wav) > int(0.3 * sr) and resolve_base_emotion_key(emotion) != "whisper":
            decoded_wav = match_reference_timbre(
                decoded_wav,
                reference_wav=cleaned_ref_wav,
                sr=sr,
                max_boost_cut_db=2.0,
            )
        decoded_wav = clean_vocoder_fizz_and_floor(decoded_wav, sr=sr, preserve_bright_timbre=True)
        return trim_clause_edges(decoded_wav, sr=sr)

    def _transfer_chunked_long_acting(
        self,
        omnivoice_model,
        act_aligned: np.ndarray,
        spoken_text: str,
        voice_prompt,
        cleaned_ref_wav: np.ndarray,
        language: str,
        emotion: str,
        num_steps: int,
        guidance_scale: float,
        seed: int,
    ) -> np.ndarray:
        sr = int(omnivoice_model.sampling_rate or DEFAULT_SAMPLE_RATE)
        chunk_samples = int(10.0 * sr)
        overlap = int(0.08 * sr)
        pieces: List[np.ndarray] = []
        cursor = 0
        idx = 0
        while cursor < len(act_aligned):
            end = min(len(act_aligned), cursor + chunk_samples)
            sub_wav = act_aligned[cursor:end]
            if len(sub_wav) >= int(0.18 * sr):
                conv = self.transfer_acting_to_character(
                    omnivoice_model=omnivoice_model,
                    acting_wav_24k=sub_wav,
                    spoken_text=".",
                    voice_prompt=voice_prompt,
                    cleaned_ref_wav=cleaned_ref_wav,
                    language=language,
                    emotion=emotion,
                    num_steps=num_steps,
                    guidance_scale=guidance_scale,
                    seed=seed + idx * 17,
                )
                pieces.append(conv)
            if end >= len(act_aligned):
                break
            cursor = end - overlap
            idx += 1

        if not pieces:
            return act_aligned
        if len(pieces) == 1:
            return pieces[0]
        return np.concatenate(pieces)


timbre_converter = NeuralTimbreConverter()


def bake_character_emotion_bank(
    voice_engine,
    profile_name: str,
    emotions_to_bake: Optional[List[str]] = None,
    custom_prompts: Optional[Dict[str, str]] = None,
    custom_persona_note: str = "",
    overwrite_existing: bool = False,
    client_temp_key: str = "",
    progress_cb: Optional[Callable[[int, int, str], None]] = None,
) -> Dict:
    """
    Đúc tự động Bộ Mẫu Cảm Xúc Thật (.wav 24kHz) cho một nhân vật chỉ từ 1 mẫu gốc `normal.wav`:
    1. Đạo diễn Cáo Chao tự soạn câu mồi chuẩn tính cách nhân vật cho từng sắc thái.
    2. Sinh bản thu Diễn xuất Điện ảnh giàu cảm xúc như Google Flow.
    3. Phủ chính xác màu giọng nhân vật lên từng bản diễn xuất qua RVQ Prosody-Timbre Transfer.
    4. Lưu thẳng thành các slot cảm xúc thật (`gentle`, `emotional`, `sad`, `excited`, `angry`, `whisper`)
       trong `profiles.json` -> từ đó nhân vật chạy 100% Offline cũng sở hữu ngữ điệu cảm xúc thật!
    """
    from .ai_director import chao_director

    profiles = voice_engine.load_profiles()
    matched_name = voice_engine._match_profile_key(profiles, profile_name)
    if not matched_name or matched_name not in profiles:
        raise HTTPException(status_code=404, detail=f"Không tìm thấy nhân vật '{profile_name}' trong Kho Giọng.")

    if voice_engine.loading or voice_engine.model is None:
        raise HTTPException(status_code=503, detail="Động cơ Giọng nói AI đang khởi động, vui lòng đợi vài giây rồi thử lại.")

    api_key = chao_director.resolve_effective_api_key(client_temp_key)
    if not api_key:
        raise HTTPException(
            status_code=400,
            detail="Tính năng Đúc Bộ Mẫu Cảm Xúc Điện Ảnh cần Khóa kết nối Google API trong mục Cài đặt để lấy nguồn diễn xuất gốc.",
        )

    prof_entry = profiles[matched_name]
    voice_cat = str(prof_entry.get("category") or "female")
    ref_path, actual_src_emo = voice_engine.resolve_profile_wav_path(matched_name, "normal")
    ref_tx = voice_engine.get_saved_profile_transcript(matched_name, actual_src_emo)

    default_targets = ["gentle", "emotional", "sad", "excited", "angry", "whisper"]
    req_list = [resolve_base_emotion_key(e) for e in (emotions_to_bake or default_targets)]
    target_emos: List[str] = []
    for ek in req_list:
        if ek != "normal" and ek in EMOTION_PROFILES and ek not in target_emos:
            target_emos.append(ek)
    if not target_emos:
        target_emos = default_targets

    # Bước 1: Lấy bộ câu mồi chuẩn tính cách nhân vật từ Đạo diễn Cáo Chao (nếu người dùng chưa truyền sẵn)
    prompts_map: Dict[str, str] = {}
    if isinstance(custom_prompts, dict):
        prompts_map.update({k: str(v).strip() for k, v in custom_prompts.items() if str(v).strip()})

    missing_emos = [ek for ek in target_emos if ek not in prompts_map]
    persona_summary = ""
    if missing_emos:
        prompt_res = chao_director.run_director_task(
            task_type="character_emotion_prompts",
            script_text="",
            selected_profile=matched_name,
            available_profiles=profiles,
            custom_instruction=custom_persona_note,
            client_temp_key=client_temp_key,
        )
        persona_summary = str(prompt_res.get("persona_summary") or "")
        gen_prompts = prompt_res.get("prompts") or {}
        for ek in missing_emos:
            prompts_map[ek] = str(gen_prompts.get(ek) or (EMOTION_PROFILES[ek]["sample_prompts"][0]))

    os.makedirs(EMOTION_BANK_BAKE_DIR, exist_ok=True)
    chao_director.release_vram_for_voice_synthesis()

    baked_items: List[Dict] = []
    total_cnt = len(target_emos)

    for idx, emo_k in enumerate(target_emos):
        emo_lbl = str(EMOTION_PROFILES[emo_k]["label"])
        line_text = prompts_map[emo_k]
        if progress_cb:
            progress_cb(idx, total_cnt, f"Đang diễn xuất & đúc sắc thái {emo_lbl} ({idx + 1}/{total_cnt})...")

        # Bước 2: Gọi Gemini Native Audio diễn xuất câu mồi với cảm xúc thật
        acting_24k, _ = chao_director.synthesize_gemini_acting_audio(
            spoken_text=line_text,
            emotion=emo_k,
            voice_category=voice_cat,
            acting_note=custom_persona_note,
            language="vi",
            client_temp_key=client_temp_key,
        )

        # Bước 3: Phủ màu giọng nhân vật lên bản diễn xuất dưới khóa đồng bộ suy luận an toàn
        with voice_engine.inference_lock:
            voice_prompt, cleaned_ref_wav = voice_engine._get_or_build_prompt(
                ref_path=ref_path,
                apply_denoise=True,
                custom_ref_text=ref_tx,
                cacheable=True,
            )
            converted_24k = timbre_converter.transfer_acting_to_character(
                omnivoice_model=voice_engine.model,
                acting_wav_24k=acting_24k,
                spoken_text=line_text,
                voice_prompt=voice_prompt,
                cleaned_ref_wav=cleaned_ref_wav,
                language="vi",
                emotion=emo_k,
                num_steps=36 if str(getattr(voice_engine.model, "current_device", "cpu")).startswith("cuda") else 28,
                guidance_scale=2.26,
                seed=int(time.time() * 1000) % 900000 + idx * 131,
            )

        ref_ready_24k = postprocess_generated_audio(
            converted_24k,
            sr=DEFAULT_SAMPLE_RATE,
            reference_wav=cleaned_ref_wav,
            timbre_match=False,
            normalize_lufs=True,
            target_lufs=TARGET_LUFS,
            voice_fx="clean",
            output_sr=DEFAULT_SAMPLE_RATE,
            humanize=False,
            pure_clone=True,
            seed=42 + idx,
        )

        metrics = analyze_audio_signal(ref_ready_24k, sr=DEFAULT_SAMPLE_RATE)
        clean_ref_tx = strip_hallucination_clauses(re.sub(r"\[[^\[\]]*\]", " ", line_text)).strip()

        # Bước 4: Ghi xuống Kho Giọng nhân vật
        with voice_engine.profile_lock:
            fresh_profiles = voice_engine.load_profiles()
            target_entry = fresh_profiles.setdefault(
                matched_name,
                {"emotions": {}, "transcripts": {}, "emotion_labels": {}, "category": voice_cat},
            )
            target_entry.setdefault("emotions", {})
            target_entry.setdefault("transcripts", {})
            target_entry.setdefault("emotion_labels", {})

            existing_emos = target_entry["emotions"]
            if (not overwrite_existing) and (emo_k in existing_emos):
                next_n = 2
                while f"{emo_k}_{next_n}" in existing_emos:
                    next_n += 1
                slot_key = f"{emo_k}_{next_n}"
                final_label = f"{emo_lbl} {next_n}"
            else:
                slot_key = emo_k
                final_label = emo_lbl

            safe_char_stem = re.sub(r'[<>:"/\\|?*]+', "_", matched_name.replace(" ", "_"))
            dst_wav_name = f"{safe_char_stem}_{slot_key}.wav"
            dst_full_path = os.path.join(SAMPLES_DIR, dst_wav_name)
            sf.write(dst_full_path, ref_ready_24k, DEFAULT_SAMPLE_RATE, subtype="PCM_16")

            target_entry["emotions"][slot_key] = dst_wav_name
            if clean_ref_tx:
                target_entry["transcripts"][slot_key] = clean_ref_tx
            target_entry["emotion_labels"][slot_key] = {
                "label": final_label,
                "base_emotion": emo_k,
                "source": "cinematic_emotion_bank",
                "updated_at": int(time.time()),
                **({"customer_added": True} if not is_seller_machine() else {}),
            }
            voice_engine.save_profiles(fresh_profiles)

        baked_items.append(
            {
                "emotion_key": slot_key,
                "base_emotion": emo_k,
                "label": final_label,
                "wav_filename": dst_wav_name,
                "transcript": clean_ref_tx,
                "duration_sec": round(float(metrics.get("duration_sec") or (len(ref_ready_24k) / float(DEFAULT_SAMPLE_RATE))), 2),
                "f0_hz": round(float(metrics.get("f0_mean_hz") or 0.0), 1),
            }
        )

    voice_engine.clear_cache()
    return {
        "profile_name": matched_name,
        "persona_summary": persona_summary,
        "baked_count": len(baked_items),
        "items": baked_items,
    }
