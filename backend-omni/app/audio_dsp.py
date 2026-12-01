"""
================================================================================
MODULE: audio_dsp.py (Xử lý Tín hiệu DSP Bảo Toàn Âm Sắc & Chống Giọng Robot)
ĐÂY LÀ MODULE GÌ:
    Chứa toàn bộ thuật toán DSP chuyên sâu giúp giữ trọn độ ấm tự nhiên của giọng mẫu
    và loại bỏ ánh kim cơ khí (Robotic / Metallic Codec Sheen) ở giọng AI sinh ra:
    1. Giữ nguyên dải âm ngực trầm (High-pass bậc 2 nhẹ ở 55 Hz thay vì cắt sâu 80 Hz).
    2. Lọc nhiễu có điều kiện thông minh: Chỉ bật lọc phổ Wiener nhẹ khi mẫu thực sự ồn
       (nền ồn > -42 dB); với mẫu đã sạch thì giữ nguyên 100% hơi thở và hài âm tự nhiên.
    3. Nối mượt Raised-Cosine Cross-fade (15ms) tại các điểm cắt khoảng lặng, giữ nhịp thở
       tự nhiên (400ms) không làm biến dạng pha.
    4. Khớp màu âm mẫu gốc (`match_reference_timbre` ±3.0 dB): Đo đường bao phổ trung bình
       dài hạn (LTAS) của giọng mẫu và cân bằng lại dải ấm/dải gắt 3–5 kHz của giọng Clone
       để khử triệt để cảm giác giọng điện tử / robot.
================================================================================
"""

from typing import List, Optional

import numpy as np
import soundfile as sf
import torch
import torchaudio
from scipy import signal
from scipy.ndimage import gaussian_filter1d, uniform_filter

from .config import (
    DEFAULT_SAMPLE_RATE,
    OUT_HIGHPASS_HZ,
    OUTPUT_PEAK_LIMIT,
    REF_HIGHPASS_HZ,
    REF_MAX_DURATION_SEC,
    REF_MIN_DURATION_SEC,
)


def load_mono_waveform(audio_path: str, target_sr: int = DEFAULT_SAMPLE_RATE) -> np.ndarray:
    """Đọc mọi định dạng âm thanh (.wav, .mp3, .m4a, .ogg, stereo) về chuẩn Mono Float32."""
    try:
        data, sr = sf.read(audio_path, dtype="float32", always_2d=True)
        mono = np.mean(data, axis=1)
    except Exception:
        import librosa

        mono, sr = librosa.load(audio_path, sr=None, mono=True)
        mono = mono.astype(np.float32)

    if sr != target_sr and len(mono) > 0:
        mono = torchaudio.functional.resample(
            torch.from_numpy(mono), orig_freq=sr, new_freq=target_sr
        ).numpy()
    return mono.astype(np.float32)


def _crossfade_concat(segments: List[np.ndarray], crossfade_samples: int = 360) -> np.ndarray:
    """Ghép danh sách các đoạn sóng âm bằng đường cong Cosine mượt (15ms @ 24kHz) chống nhảy pha."""
    valid = [s for s in segments if len(s) > 0]
    if not valid:
        return np.zeros(0, dtype=np.float32)
    if len(valid) == 1:
        return valid[0]

    out = valid[0].copy()
    for seg in valid[1:]:
        cf = min(crossfade_samples, len(out) // 3, len(seg) // 3)
        if cf <= 4:
            out = np.concatenate([out, seg])
            continue
        t = np.linspace(0.0, np.pi, cf, dtype=np.float32)
        fade_out = 0.5 * (1.0 + np.cos(t))
        fade_in = 0.5 * (1.0 - np.cos(t))
        overlap = out[-cf:] * fade_out + seg[:cf] * fade_in
        out = np.concatenate([out[:-cf], overlap, seg[cf:]])
    return out


def clean_and_trim_reference(
    audio_1d: np.ndarray,
    sr: int = DEFAULT_SAMPLE_RATE,
    apply_denoise: bool = True,
    max_dur: float = REF_MAX_DURATION_SEC,
    min_dur: float = REF_MIN_DURATION_SEC,
) -> np.ndarray:
    """
    Chuẩn hóa mẫu giọng tham chiếu bảo toàn tối đa màu giọng gốc (55Hz chest resonance):
    - Chỉ lọc Wiener rất nhẹ khi nền thực sự ồn (> -42 dBFS) để tránh méo pha vocoder.
    - Chọn đoạn giọng rõ nhất 4–10.5s và rút gọn khoảng nghỉ dài (> 420ms) bằng nối mượt cross-fade.
    """
    if len(audio_1d) < int(0.25 * sr):
        return audio_1d.astype(np.float32)

    # 1. Lọc thông cao bậc 2 nhẹ ở 55 Hz: khử lệch DC & ù điện 50Hz nhưng giữ trọn âm trầm giọng nam
    sos = signal.butter(2, REF_HIGHPASS_HZ / (0.5 * sr), btype="highpass", output="sos")
    wav = signal.sosfiltfilt(sos, audio_1d - np.mean(audio_1d)).astype(np.float32)

    # 2. Chỉ khử nhiễu phổ nhẹ khi phát hiện nhiễu nền tĩnh thực sự lớn (> -42 dB)
    if apply_denoise and len(wav) >= 2048:
        n_fft, hop = 1024, 256
        _, _, zxx = signal.stft(wav, fs=sr, nperseg=n_fft, noverlap=n_fft - hop)
        mag = np.abs(zxx)
        frame_energy = np.sqrt(np.mean(mag**2, axis=0))
        nonzero = frame_energy > 1e-6
        if np.sum(nonzero) > 12:
            thresh_e = np.percentile(frame_energy[nonzero], 12)
            noise_frames = mag[:, nonzero & (frame_energy <= thresh_e)]
            noise_db = 20.0 * np.log10(float(np.mean(thresh_e)) + 1e-9)
            if noise_frames.shape[1] >= 3 and noise_db > -42.0:
                # Lọc mềm (gain sàn 0.25 thay vì 0.08) để không tạo tiếng chuông nước / robot
                noise_profile = np.median(noise_frames, axis=1, keepdims=True) * 1.12
                snr_post = (mag**2) / (noise_profile**2 + 1e-12)
                gain = np.clip((snr_post - 0.85) / np.maximum(snr_post, 1e-6), 0.25, 1.0)
                gain = uniform_filter(gain, size=(3, 5))
                _, wav_clean = signal.istft(zxx * gain, fs=sr, nperseg=n_fft, noverlap=n_fft - hop)
                wav = wav_clean[: len(wav)].astype(np.float32)

    # 3. Nhận diện vùng tiếng nói theo khung 20ms
    win = max(1, int(0.02 * sr))
    n_win = len(wav) // win
    if n_win < 5:
        return wav

    rms_env = np.sqrt(np.mean(wav[: n_win * win].reshape(n_win, win) ** 2, axis=1))
    active_rms = rms_env[rms_env > 1e-5]
    if len(active_rms) == 0:
        return wav

    p90 = float(np.percentile(active_rms, 90))
    p10 = float(np.percentile(active_rms, 10))
    sil_thresh = max(p10 * 1.65, p90 * 0.07, 10 ** (-50.0 / 20.0))
    is_speech = rms_env > sil_thresh

    # 4. Với file mẫu dài > 12s, chọn cửa sổ 4–10.5s giàu ngữ điệu nhất cắt tại khoảng lặng
    if (len(wav) / sr) > 12.0:
        min_win_frames = int(min_dur / 0.02)
        max_win_frames = int(max_dur / 0.02)
        sil_points = [0]
        run_start = None
        for idx, sp in enumerate(is_speech):
            if not sp:
                if run_start is None:
                    run_start = idx
            else:
                if run_start is not None and (idx - run_start) >= 6:
                    sil_points.append((run_start + idx) // 2)
                run_start = None
        sil_points.append(n_win)

        best_score = -1.0
        best_range = (0, min(n_win, int(8.5 / 0.02)))
        for i in range(len(sil_points)):
            for j in range(i + 1, len(sil_points)):
                s_f, e_f = sil_points[i], sil_points[j]
                length = e_f - s_f
                if length < min_win_frames:
                    continue
                if length > max_win_frames:
                    break
                seg_speech_ratio = float(np.mean(is_speech[s_f:e_f]))
                seg_rms = float(np.mean(rms_env[s_f:e_f]))
                dur_s = length * 0.02
                dur_bonus = 1.0 - abs(dur_s - 8.0) / 11.0
                score = seg_speech_ratio * seg_rms * max(0.35, dur_bonus)
                if score > best_score and 0.35 < seg_speech_ratio < 0.96:
                    best_score = score
                    best_range = (s_f, e_f)

        wav = wav[best_range[0] * win : best_range[1] * win]
        is_speech = is_speech[best_range[0] : best_range[1]]

    # 5. Giữ khoảng nghỉ thở tự nhiên tới 400ms (20 khung), ghép nối mượt bằng Cosine Cross-fade
    speech_indices = np.where(is_speech)[0]
    if len(speech_indices) > 0:
        n_f = len(is_speech)
        edge_pad, max_mid_sil = 5, 20  # 100ms rìa, 400ms nghỉ giữa câu tự nhiên
        first_sp = max(0, int(speech_indices[0]) - edge_pad)
        last_sp = min(n_f, int(speech_indices[-1]) + 1 + edge_pad)

        segments: List[np.ndarray] = []
        seg_start = first_sp
        i = first_sp
        while i < last_sp:
            if is_speech[i]:
                i += 1
            else:
                j = i
                while j < last_sp and not is_speech[j]:
                    j += 1
                sil_len = j - i
                if sil_len > max_mid_sil:
                    # Giữ nửa khoảng nghỉ ở cuối đoạn trước + nửa ở đầu đoạn sau rồi cross-fade
                    half_keep = max_mid_sil // 2
                    segments.append(wav[seg_start * win : (i + half_keep) * win])
                    seg_start = max(first_sp, j - half_keep)
                i = j
        if seg_start < last_sp:
            segments.append(wav[seg_start * win : last_sp * win])
        if segments:
            wav = _crossfade_concat(segments, crossfade_samples=int(0.015 * sr))

    # 6. Chuẩn hóa biên độ chuẩn phòng thu
    peak = float(np.max(np.abs(wav))) if len(wav) > 0 else 0.0
    if peak > 1e-5:
        wav = wav / peak * 0.82
    rms = float(np.sqrt(np.mean(wav**2))) if len(wav) > 0 else 0.0
    if rms > 0.135:
        wav = wav * (0.12 / rms)

    return wav.astype(np.float32)


def _voiced_ltas_spectrum(wav: np.ndarray, sr: int, n_fft: int = 2048) -> Optional[np.ndarray]:
    """Tính đường bao phổ trung bình dài hạn (LTAS) chỉ trên các khung tiếng nói hữu thanh."""
    if len(wav) < n_fft:
        return None
    _, _, zxx = signal.stft(wav, fs=sr, nperseg=n_fft, noverlap=n_fft * 3 // 4)
    mag = np.abs(zxx)
    frame_rms = np.sqrt(np.mean(mag**2, axis=0))
    p75 = float(np.percentile(frame_rms, 75))
    if p75 <= 1e-6:
        return None
    voiced_cols = mag[:, frame_rms >= p75 * 0.35]
    if voiced_cols.shape[1] < 3:
        return None
    mean_spec = np.mean(voiced_cols, axis=1) + 1e-8
    # Làm trơn rộng theo trục tần số (sigma=14 bin ~ 160Hz) để chỉ lấy độ nghiêng âm sắc tổng thể
    smoothed = gaussian_filter1d(mean_spec, sigma=14.0)
    return smoothed / (np.sqrt(np.mean(smoothed**2)) + 1e-8)


def match_reference_timbre(
    generated_wav: np.ndarray,
    reference_wav: Optional[np.ndarray],
    sr: int = DEFAULT_SAMPLE_RATE,
    max_boost_cut_db: float = 3.0,
) -> np.ndarray:
    """
    Khớp độ ấm âm sắc (Spectral Tilt Match ±3dB) giữa giọng Clone và giọng Mẫu gốc:
    - Đo tỷ lệ độ nghiêng phổ (70 Hz – 7,500 Hz) giữa mẫu gốc và bản tổng hợp.
    - Áp bộ lọc pha tuyến tính (Zero-phase STFT EQ mượt) biên độ giới hạn ±3.0 dB
      giúp khử hoàn toàn độ chói kim loại 3–5 kHz của neural codec và trả lại âm ngực ấm áp.
    """
    if reference_wav is None or len(generated_wav) < 4096 or len(reference_wav) < 4096:
        return generated_wav

    n_fft = 2048
    hop = 512
    gen_ltas = _voiced_ltas_spectrum(generated_wav, sr=sr, n_fft=n_fft)
    ref_ltas = _voiced_ltas_spectrum(reference_wav, sr=sr, n_fft=n_fft)
    if gen_ltas is None or ref_ltas is None:
        return generated_wav

    freqs = np.fft.rfftfreq(n_fft, d=1.0 / sr)
    ratio_db = 20.0 * np.log10((ref_ltas + 1e-7) / (gen_ltas + 1e-7))
    ratio_db = np.clip(ratio_db, -max_boost_cut_db, max_boost_cut_db)

    # Giảm dần tác động về 0 dB dưới 65 Hz và trên 7,800 Hz để không nâng nhiễu xì tần số cao
    weight_curve = np.ones_like(freqs, dtype=np.float32)
    weight_curve[freqs < 65.0] = 0.0
    high_taper = (freqs > 5500.0) & (freqs <= 9000.0)
    weight_curve[high_taper] = np.linspace(1.0, 0.15, int(np.sum(high_taper)), dtype=np.float32)
    weight_curve[freqs > 9000.0] = 0.0

    # Khử nhẹ 0.8 dB vùng chói điện tử đặc trưng (3.2 - 4.8 kHz) của bộ mã hóa RVQ
    presence_zone = (freqs >= 3200.0) & (freqs <= 4800.0)
    de_metallic_db = np.zeros_like(freqs, dtype=np.float32)
    de_metallic_db[presence_zone] = -0.8

    final_eq_db = gaussian_filter1d(ratio_db * weight_curve + de_metallic_db, sigma=8.0)
    eq_gain = (10.0 ** (final_eq_db / 20.0)).astype(np.float32)[:, np.newaxis]

    _, _, zxx = signal.stft(generated_wav, fs=sr, nperseg=n_fft, noverlap=n_fft - hop)
    _, matched = signal.istft(zxx * eq_gain, fs=sr, nperseg=n_fft, noverlap=n_fft - hop)
    return matched[: len(generated_wav)].astype(np.float32)


def postprocess_generated_audio(
    audio_1d: np.ndarray,
    sr: int = DEFAULT_SAMPLE_RATE,
    reference_wav: Optional[np.ndarray] = None,
    timbre_match: bool = True,
    preserve_lead_pause: bool = False,
    preserve_trail_pause: bool = False,
) -> np.ndarray:
    """
    Hậu xử lý sóng âm AI: lọc hạ âm 55Hz, khớp màu âm mẫu gốc chống robot,
    cắt rìa nhiễu tĩnh (trừ khi người dùng chủ động đặt thẻ nghỉ ở đầu/cuối)
    và giới hạn đỉnh chống rè tuyệt đối trước khi xuất WAV 16-bit.
    """
    wav = np.asarray(audio_1d, dtype=np.float32).squeeze()
    if wav.ndim != 1 or len(wav) == 0:
        return np.zeros(int(0.2 * sr), dtype=np.float32)

    if not np.all(np.isfinite(wav)):
        wav = np.nan_to_num(wav, nan=0.0, posinf=0.0, neginf=0.0)

    if len(wav) > int(0.15 * sr):
        sos = signal.butter(2, OUT_HIGHPASS_HZ / (0.5 * sr), btype="highpass", output="sos")
        wav = signal.sosfiltfilt(sos, wav - np.mean(wav)).astype(np.float32)

    if timbre_match and reference_wav is not None:
        wav = match_reference_timbre(wav, reference_wav=reference_wav, sr=sr, max_boost_cut_db=3.0)

    win = max(1, int(0.015 * sr))
    n_win = len(wav) // win
    if n_win > 6 and not (preserve_lead_pause and preserve_trail_pause):
        frms = np.sqrt(np.mean(wav[: n_win * win].reshape(n_win, win) ** 2, axis=1))
        p90 = float(np.percentile(frms, 90))
        gate_thresh = max(p90 * 0.03, 10 ** (-54.0 / 20.0))
        voiced = np.where(frms > gate_thresh)[0]
        if len(voiced) > 0:
            s_idx = 0 if preserve_lead_pause else max(0, int(voiced[0]) - 2) * win
            e_idx = len(wav) if preserve_trail_pause else min(len(wav), (int(voiced[-1]) + 3) * win)
            wav = wav[s_idx:e_idx]

    rms = float(np.sqrt(np.mean(wav**2))) if len(wav) > 0 else 0.0
    if 1e-4 < rms < 0.095:
        wav = wav * min(2.2, 0.115 / rms)

    peak = float(np.max(np.abs(wav))) if len(wav) > 0 else 0.0
    if peak > OUTPUT_PEAK_LIMIT:
        wav = np.tanh(wav / peak * 1.15)
        wav = wav / float(np.max(np.abs(wav)) + 1e-8) * OUTPUT_PEAK_LIMIT

    fade_in_n = min(int(0.020 * sr), len(wav) // 6)
    fade_out_n = min(int(0.035 * sr), len(wav) // 6)
    if fade_in_n > 0 and not preserve_lead_pause:
        wav[:fade_in_n] *= 0.5 * (1.0 - np.cos(np.linspace(0, np.pi, fade_in_n, dtype=np.float32)))
    if fade_out_n > 0 and not preserve_trail_pause:
        wav[-fade_out_n:] *= 0.5 * (1.0 + np.cos(np.linspace(0, np.pi, fade_out_n, dtype=np.float32)))

    pad = np.zeros(int(0.07 * sr), dtype=np.float32)
    return np.concatenate([pad, wav, pad])


# ==============================================================================
# TẦNG DIỄN XUẤT CẢM XÚC BẢO TOÀN FORMANT & HIỆU ỨNG SỤT SỊT / NGHẸN GIỌNG
# ==============================================================================


def trim_clause_edges(wav_1d: np.ndarray, sr: int = DEFAULT_SAMPLE_RATE) -> np.ndarray:
    """
    Cắt gọn khoảng lặng thừa ở hai đầu của từng vế câu đơn lẻ và làm mượt rìa 12ms
    để ghép khoảng nghỉ cảm xúc chính xác đến từng mili-giây không có tiếng 'bụp' (click).
    """
    wav = np.asarray(wav_1d, dtype=np.float32).squeeze()
    if wav.ndim != 1 or len(wav) == 0:
        return np.zeros(int(0.05 * sr), dtype=np.float32)

    win = max(1, int(0.012 * sr))
    n_win = len(wav) // win
    if n_win > 4:
        frms = np.sqrt(np.mean(wav[: n_win * win].reshape(n_win, win) ** 2, axis=1))
        p90 = float(np.percentile(frms, 90))
        thresh = max(p90 * 0.035, 10 ** (-52.0 / 20.0))
        voiced = np.where(frms > thresh)[0]
        if len(voiced) > 0:
            s_idx = max(0, int(voiced[0]) - 1) * win
            e_idx = min(len(wav), (int(voiced[-1]) + 2) * win)
            wav = wav[s_idx:e_idx]

    fade_n = min(int(0.012 * sr), len(wav) // 4)
    if fade_n > 1:
        wav = wav.copy()
        wav[:fade_n] *= 0.5 * (1.0 - np.cos(np.linspace(0, np.pi, fade_n, dtype=np.float32)))
        wav[-fade_n:] *= 0.5 * (1.0 + np.cos(np.linspace(0, np.pi, fade_n, dtype=np.float32)))
    return wav


def apply_choked_vocal_tremor(
    wav_1d: np.ndarray,
    sr: int = DEFAULT_SAMPLE_RATE,
    seed: int = 42,
) -> np.ndarray:
    """
    Tạo hiệu ứng rung thanh quản nghẹn ngào tự nhiên (Laryngeal Micro-Tremor 5.8 Hz, ±12 cents)
    khi nhân vật nén khóc hoặc xúc động mạnh, giữ nguyên 100% Formant và màu giọng mẫu gốc.
    """
    n = len(wav_1d)
    if n < int(0.18 * sr):
        return wav_1d

    rng = np.random.default_rng(seed)
    t = np.arange(n, dtype=np.float64) / float(sr)

    # Dao động dây thanh không tuần hoàn cứng (kết hợp 5.7 Hz và 6.4 Hz cực nhẹ)
    phase1 = float(rng.uniform(0, 2 * np.pi))
    phase2 = float(rng.uniform(0, 2 * np.pi))
    lfo = 0.68 * np.sin(2.0 * np.pi * 5.7 * t + phase1) + 0.32 * np.sin(2.0 * np.pi * 6.4 * t + phase2)

    # Chỉ rung trên vùng nguyên âm hữu thanh, không làm nhòe phụ âm đầu
    env = gaussian_filter1d(np.abs(wav_1d).astype(np.float64), sigma=int(0.018 * sr))
    p80 = float(np.percentile(env, 80)) + 1e-8
    voiced_gate = np.clip((env - p80 * 0.22) / (p80 * 0.55), 0.0, 1.0)

    # Độ dịch trễ tối đa ~0.28ms (~6.7 mẫu ở 24kHz -> ±12 cents, bảo toàn tuyệt đối Formant)
    max_delay_samples = 0.00028 * sr
    warped_idx = np.arange(n, dtype=np.float64) + lfo * max_delay_samples * voiced_gate
    warped_idx = np.clip(warped_idx, 0.0, float(n - 1))
    tremored = np.interp(warped_idx, np.arange(n, dtype=np.float64), wav_1d.astype(np.float64))

    # Kèm rung biên độ nhẹ ±8.5% đặc trưng của hơi thở nghẹn
    amp_mod = 1.0 + 0.085 * lfo * voiced_gate
    out = (tremored * amp_mod).astype(np.float32)
    return out


def apply_emotion_contour_dsp(
    clause_wav: np.ndarray,
    sr: int = DEFAULT_SAMPLE_RATE,
    emotion: str = "normal",
    apply_tremor: bool = False,
    apply_macro_style: bool = True,
    seed: int = 42,
) -> np.ndarray:
    """
    Tinh chỉnh đường bao động lực học (Micro-Dynamics) theo sắc thái cảm xúc mà KHÔNG làm
    dịch chuyển Formant hay biến đổi danh tính giọng mẫu gốc.
    """
    wav = clause_wav.astype(np.float32, copy=True)
    n = len(wav)
    if n < int(0.12 * sr):
        return wav

    if apply_tremor:
        wav = apply_choked_vocal_tremor(wav, sr=sr, seed=seed)

    if not apply_macro_style or emotion == "normal":
        return wav

    if emotion == "angry":
        # Nhấn nhẹ độ đanh rõ của phụ âm đầu âm tiết (Transient Attack +1.3dB)
        fast_env = gaussian_filter1d(np.abs(wav), sigma=max(1, int(0.006 * sr)))
        slow_env = gaussian_filter1d(np.abs(wav), sigma=max(2, int(0.045 * sr))) + 1e-6
        attack_boost = np.clip((fast_env - slow_env) / slow_env, 0.0, 0.35)
        wav = wav * (1.0 + 0.42 * attack_boost)
    elif emotion == "happy":
        # Nâng nhẹ độ tươi sáng ở nửa đầu và giữa câu (+6% năng lượng linh hoạt)
        arc = 1.0 + 0.06 * np.sin(np.linspace(0.0, np.pi, n, dtype=np.float32))
        wav = wav * arc
    elif emotion in ("sad", "crying"):
        # Hạ nhẹ năng lượng đuôi câu như tiếng thở buông lơi tự nhiên (-2.2 dB ở 220ms cuối)
        tail_n = min(int(0.22 * sr), n // 2)
        if tail_n > 10:
            droop = np.linspace(1.0, 0.77, tail_n, dtype=np.float32)
            wav[-tail_n:] *= droop
    elif emotion == "surprised":
        # Nhấn bật hơi nhẹ ở 160ms đầu câu cảm thán
        head_n = min(int(0.16 * sr), n // 2)
        if head_n > 10:
            pop_arc = np.linspace(1.12, 1.0, head_n, dtype=np.float32)
            wav[:head_n] *= pop_arc

    return wav.astype(np.float32)


def synthesize_acoustic_cue(
    cue_type: str,
    duration_sec: float,
    sr: int = DEFAULT_SAMPLE_RATE,
    target_rms: float = 0.08,
    seed: int = 42,
) -> np.ndarray:
    """
    Tổng hợp hiệu ứng hơi diễn xuất phòng thu sạch nhiễu (`sniffle` sụt sịt mũi / `shaky_breath` lấy hơi nghẹn)
    dùng bộ lọc cộng hưởng khoang mũi - vòm họng tự nhiên, đồng bộ mức âm lượng với giọng nhân vật.
    """
    dur = float(np.clip(duration_sec, 0.12, 0.65))
    n = max(64, int(dur * sr))
    rng = np.random.default_rng(seed)
    base_air = rng.standard_normal(n).astype(np.float32)

    t_norm = np.linspace(0.0, 1.0, n, dtype=np.float32)

    if cue_type == "sniffle":
        # Phổ cộng hưởng luồng khí hít qua khoang mũi thật (460 Hz + 1950 Hz + 3300 Hz, cắt sạch > 5200 Hz)
        sos_low = signal.butter(2, [340.0 / (0.5 * sr), 640.0 / (0.5 * sr)], btype="bandpass", output="sos")
        sos_mid = signal.butter(2, [1500.0 / (0.5 * sr), 2550.0 / (0.5 * sr)], btype="bandpass", output="sos")
        sos_air = signal.butter(2, [2800.0 / (0.5 * sr), 4600.0 / (0.5 * sr)], btype="bandpass", output="sos")

        nasal_body = signal.sosfiltfilt(sos_low, base_air) * 0.55
        nasal_turbulence = signal.sosfiltfilt(sos_mid, base_air) * 0.75
        nasal_fric = signal.sosfiltfilt(sos_air, base_air) * 0.32
        shaped = (nasal_body + nasal_turbulence + nasal_fric).astype(np.float32)

        # Đường bao hít mũi 2 nhịp cực tự nhiên (nhịp khấc nhẹ đầu + nhịp hít chính)
        pulse1 = np.exp(-((t_norm - 0.20) / 0.11) ** 2) * 0.55
        pulse2 = np.exp(-((t_norm - 0.58) / 0.24) ** 2) * 1.00
        win_sin = np.maximum(0.0, np.sin(np.pi * t_norm))
        env = (pulse1 + pulse2) * (win_sin**0.7)
        gain_scale = 0.21
    else:
        # Tiếng lấy hơi nghẹn qua thanh quản (`shaky_breath`: Formant F1 ~ 520Hz, F2 ~ 1480Hz + rung 7Hz)
        sos_f1 = signal.butter(2, [380.0 / (0.5 * sr), 720.0 / (0.5 * sr)], btype="bandpass", output="sos")
        sos_f2 = signal.butter(2, [1150.0 / (0.5 * sr), 1950.0 / (0.5 * sr)], btype="bandpass", output="sos")
        shaped = (signal.sosfiltfilt(sos_f1, base_air) * 0.65 + signal.sosfiltfilt(sos_f2, base_air) * 0.55).astype(
            np.float32
        )
        shiver = 1.0 + 0.22 * np.sin(2.0 * np.pi * 7.0 * t_norm * dur)
        win_sin = np.maximum(0.0, np.sin(np.pi * t_norm))
        env = (win_sin**1.15) * shiver
        gain_scale = 0.16

    cue = (shaped * env).astype(np.float32)
    cur_rms = float(np.sqrt(np.mean(cue**2))) + 1e-8
    desired_rms = max(0.008, min(0.045, float(target_rms) * gain_scale))
    cue = cue * (desired_rms / cur_rms)

    fade_n = min(int(0.015 * sr), n // 4)
    if fade_n > 1:
        cue[:fade_n] *= 0.5 * (1.0 - np.cos(np.linspace(0, np.pi, fade_n, dtype=np.float32)))
        cue[-fade_n:] *= 0.5 * (1.0 + np.cos(np.linspace(0, np.pi, fade_n, dtype=np.float32)))
    return cue.astype(np.float32)
