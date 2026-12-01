"""
================================================================================
MODULE: audio_dsp.py (Xử lý Tín hiệu Số Âm thanh - Khử Tạp Âm & Chuẩn hóa)
ĐÂY LÀ MODULE GÌ:
    Chứa toàn bộ thuật toán DSP (Digital Signal Processing) tiền xử lý mẫu giọng gốc
    và hậu xử lý giọng AI sinh ra:
    - Chuyển đổi đa định dạng (.wav, .mp3, .m4a, .ogg, stereo) về chuẩn Mono Float32.
    - Lọc thông cao Butterworth (Zero-phase) triệt tiêu tiếng ù điện 50/60 Hz & lệch DC.
    - Lọc phổ Wiener thích ứng (STFT Spectral Gate) giảm nhiễu nền phòng thu/mic sôi.
    - Thuật toán chọn cửa sổ giọng nói sạch nhất (4–10s) cho các file mẫu dài hàng phút.
    - Nén mềm Soft-Limiter & Cosine Fade-in/out chống vỡ tiếng (clipping) và tiếng bụp.

HƯỚNG PHÁT TRIỂN TIẾP:
    - Tích hợp thêm bộ cân bằng âm sắc (Parametric EQ 3 băng tần) hoặc hiệu ứng phòng vang (Reverb).
    - Tích hợp mô hình DeepFilterNet /RNNoise chuyên sâu cho mẫu thu ngoài trời quá ồn.
    - Thêm tính năng ghép nhạc nền (BGM Ducking) tự động nhỏ nhạc khi nhân vật nói.
================================================================================
"""

import numpy as np
import soundfile as sf
import torch
import torchaudio
from scipy import signal
from scipy.ndimage import uniform_filter

from .config import (
    DEFAULT_SAMPLE_RATE,
    OUT_HIGHPASS_HZ,
    OUTPUT_PEAK_LIMIT,
    REF_HIGHPASS_HZ,
    REF_MAX_DURATION_SEC,
    REF_MIN_DURATION_SEC,
)


def load_mono_waveform(audio_path: str, target_sr: int = DEFAULT_SAMPLE_RATE) -> np.ndarray:
    """
    Đọc file âm thanh bất kỳ (kể cả file .mp3 bị đổi đuôi thành .wav) và đưa về
    mảng 1 chiều Mono Float32 ở tần số lấy mẫu mục tiêu `target_sr`.
    """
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


def clean_and_trim_reference(
    audio_1d: np.ndarray,
    sr: int = DEFAULT_SAMPLE_RATE,
    apply_denoise: bool = True,
    max_dur: float = REF_MAX_DURATION_SEC,
    min_dur: float = REF_MIN_DURATION_SEC,
) -> np.ndarray:
    """
    Làm sạch và trích xuất đoạn giọng mẫu chuẩn nhất trước khi mã hóa đặc trưng giọng nói.
    """
    if len(audio_1d) < int(0.2 * sr):
        return audio_1d.astype(np.float32)

    # 1. Lọc thông cao 80 Hz loại bỏ tiếng ù trầm & lệch DC
    sos = signal.butter(4, REF_HIGHPASS_HZ / (0.5 * sr), btype="highpass", output="sos")
    wav = signal.sosfiltfilt(sos, audio_1d).astype(np.float32)

    # 2. Khử nhiễu nền tĩnh bằng mặt nạ phổ Wiener thích ứng (khi nền ồn > -58 dB)
    if apply_denoise and len(wav) >= 2048:
        n_fft, hop = 1024, 256
        _, _, zxx = signal.stft(wav, fs=sr, nperseg=n_fft, noverlap=n_fft - hop)
        mag = np.abs(zxx)
        frame_energy = np.sqrt(np.mean(mag**2, axis=0))
        nonzero = frame_energy > 1e-6
        if np.sum(nonzero) > 10:
            thresh_e = np.percentile(frame_energy[nonzero], 15)
            noise_frames = mag[:, nonzero & (frame_energy <= thresh_e)]
            noise_db = 20.0 * np.log10(float(np.mean(thresh_e)) + 1e-9)
            if noise_frames.shape[1] >= 3 and noise_db > -58.0:
                noise_profile = np.median(noise_frames, axis=1, keepdims=True) * 1.35
                snr_post = (mag**2) / (noise_profile**2 + 1e-12)
                gain = np.clip((snr_post - 1.0) / np.maximum(snr_post, 1e-6), 0.08, 1.0)
                gain = uniform_filter(gain, size=(3, 3))
                _, wav_clean = signal.istft(zxx * gain, fs=sr, nperseg=n_fft, noverlap=n_fft - hop)
                wav = wav_clean[: len(wav)].astype(np.float32)

    # 3. Phân đoạn hoạt động tiếng nói (VAD năng lượng thích ứng theo từng khung 20ms)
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
    sil_thresh = max(p10 * 1.8, p90 * 0.08, 10 ** (-48.0 / 20.0))
    is_speech = rms_env > sil_thresh

    # 4. Nếu file dài > 12s, tự tìm cửa sổ 4–10s có mật độ tiếng nói sạch nhất, cắt tại khoảng lặng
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
        best_range = (0, min(n_win, int(8.0 / 0.02)))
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
                dur_bonus = 1.0 - abs(dur_s - 7.5) / 10.0
                score = seg_speech_ratio * seg_rms * max(0.3, dur_bonus)
                if score > best_score and seg_speech_ratio > 0.35:
                    best_score = score
                    best_range = (s_f, e_f)

        wav = wav[best_range[0] * win : best_range[1] * win]
        is_speech = is_speech[best_range[0] : best_range[1]]

    # 5. Rút gọn các khoảng nghỉ dài ở giữa (> 240ms) và khoảng lặng hai đầu
    speech_indices = np.where(is_speech)[0]
    if len(speech_indices) > 0:
        n_f = len(is_speech)
        edge_pad, max_mid_sil = 4, 12
        first_sp = max(0, int(speech_indices[0]) - edge_pad)
        last_sp = min(n_f, int(speech_indices[-1]) + 1 + edge_pad)
        chunks = []
        i = first_sp
        while i < last_sp:
            if is_speech[i]:
                chunks.append(wav[i * win : (i + 1) * win])
                i += 1
            else:
                j = i
                while j < last_sp and not is_speech[j]:
                    j += 1
                kept = min(j - i, max_mid_sil)
                chunks.append(wav[i * win : (i + kept) * win])
                i = j
        if chunks:
            wav = np.concatenate(chunks)

    # 6. Chuẩn hóa mức năng lượng an toàn để neural codec không bị bão hòa
    peak = float(np.max(np.abs(wav))) if len(wav) > 0 else 0.0
    if peak > 1e-5:
        wav = wav / peak * 0.80
    rms = float(np.sqrt(np.mean(wav**2))) if len(wav) > 0 else 0.0
    if rms > 0.13:
        wav = wav * (0.115 / rms)

    return wav.astype(np.float32)


def postprocess_generated_audio(audio_1d: np.ndarray, sr: int = DEFAULT_SAMPLE_RATE) -> np.ndarray:
    """
    Hậu xử lý sóng âm sinh ra từ AI: khử rung hạ âm, cắt rìa nhiễu tĩnh,
    cân bằng âm lượng đồng đều và giới hạn đỉnh chống rè tuyệt đối trước khi xuất WAV 16-bit.
    """
    wav = np.asarray(audio_1d, dtype=np.float32).squeeze()
    if wav.ndim != 1 or len(wav) == 0:
        return np.zeros(int(0.2 * sr), dtype=np.float32)

    if not np.all(np.isfinite(wav)):
        wav = np.nan_to_num(wav, nan=0.0, posinf=0.0, neginf=0.0)

    if len(wav) > int(0.15 * sr):
        sos = signal.butter(3, OUT_HIGHPASS_HZ / (0.5 * sr), btype="highpass", output="sos")
        wav = signal.sosfiltfilt(sos, wav).astype(np.float32)

    win = max(1, int(0.015 * sr))
    n_win = len(wav) // win
    if n_win > 6:
        frms = np.sqrt(np.mean(wav[: n_win * win].reshape(n_win, win) ** 2, axis=1))
        p90 = float(np.percentile(frms, 90))
        gate_thresh = max(p90 * 0.035, 10 ** (-52.0 / 20.0))
        voiced = np.where(frms > gate_thresh)[0]
        if len(voiced) > 0:
            s_idx = max(0, int(voiced[0]) - 2) * win
            e_idx = min(len(wav), (int(voiced[-1]) + 3) * win)
            wav = wav[s_idx:e_idx]

    rms = float(np.sqrt(np.mean(wav**2))) if len(wav) > 0 else 0.0
    if 1e-4 < rms < 0.09:
        wav = wav * min(2.2, 0.11 / rms)

    peak = float(np.max(np.abs(wav))) if len(wav) > 0 else 0.0
    if peak > OUTPUT_PEAK_LIMIT:
        wav = np.tanh(wav / peak * 1.15)
        wav = wav / float(np.max(np.abs(wav)) + 1e-8) * OUTPUT_PEAK_LIMIT

    fade_in_n = min(int(0.025 * sr), len(wav) // 4)
    fade_out_n = min(int(0.045 * sr), len(wav) // 4)
    if fade_in_n > 0:
        wav[:fade_in_n] *= 0.5 * (1.0 - np.cos(np.linspace(0, np.pi, fade_in_n, dtype=np.float32)))
    if fade_out_n > 0:
        wav[-fade_out_n:] *= 0.5 * (1.0 + np.cos(np.linspace(0, np.pi, fade_out_n, dtype=np.float32)))

    pad = np.zeros(int(0.08 * sr), dtype=np.float32)
    return np.concatenate([pad, wav, pad])

