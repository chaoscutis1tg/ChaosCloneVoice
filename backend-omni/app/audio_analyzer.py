"""
================================================================================
MODULE: audio_analyzer.py (Phân tích Thông số Âm học, Biên độ & Tần số Giọng nói)
ĐÂY LÀ MODULE GÌ:
    Đo lường chính xác toàn bộ đặc trưng vật lý và âm học của tín hiệu tiếng nói
    (cả giọng mẫu tham chiếu lẫn giọng AI vừa tạo) để gửi về giao diện hiển thị:
    - Thời lượng (s), Tần số lấy mẫu (Hz), Độ sâu lượng tử (16-bit PCM), Số kênh.
    - Biên độ đỉnh (Peak Linear & dBFS), Biên độ hiệu dụng trung bình (RMS Linear & dBFS).
    - Độ động tín hiệu / Hệ số đỉnh (Crest Factor dB).
    - Tần số cơ bản giọng nói / Cao độ F0 trung bình, thấp nhất, cao nhất (Hz).
    - Trọng tâm phổ (Spectral Centroid Hz), Băng thông phổ & Ngưỡng dải thông 85% (Rolloff Hz).
    - Tỷ số Tín hiệu trên Nhiễu nền ước lượng (SNR dB) & Phân bố năng lượng Trầm/Trung/Cao (%).

HƯỚNG PHÁT TRIỂN TIẾP:
    - Bổ sung đo độ chuẩn âm lượng phát thanh LUFS (ITU-R BS.1770) cho sản xuất Podcast/TV.
    - Tính điểm tương đồng giọng nói (Speaker Similarity Cosine Score) giữa mẫu gốc và bản Clone.
    - Trích xuất Formants (F1, F2, F3) phục vụ nghiên cứu ngữ âm học Tiếng Việt.
================================================================================
"""

import base64
import json
from typing import Dict, List

import numpy as np
from scipy import signal

from .audio_dsp import measure_integrated_lufs


def _estimate_f0_pitch(wav: np.ndarray, sr: int) -> Dict[str, float]:
    """
    Ước lượng tần số cơ bản (Fundamental Frequency - F0) trên các khung tiếng nói hữu thanh
    (dải giọng người từ 70 Hz đến 420 Hz) bằng phương pháp Tự tương quan chuẩn hóa.
    """
    frame_len = int(0.04 * sr)  # Khung 40ms đủ chứa >= 3 chu kỳ ở 75 Hz
    hop_len = int(0.015 * sr)
    if len(wav) < frame_len:
        return {"f0_mean_hz": 0.0, "f0_min_hz": 0.0, "f0_max_hz": 0.0}

    min_lag = max(1, int(sr / 420.0))
    max_lag = min(frame_len - 1, int(sr / 70.0))
    if max_lag <= min_lag:
        return {"f0_mean_hz": 0.0, "f0_min_hz": 0.0, "f0_max_hz": 0.0}

    window = np.hanning(frame_len).astype(np.float32)
    global_rms = float(np.sqrt(np.mean(wav**2))) + 1e-9
    f0_values = []

    for start in range(0, len(wav) - frame_len, hop_len):
        frame = wav[start : start + frame_len]
        frame_rms = float(np.sqrt(np.mean(frame**2)))
        if frame_rms < global_rms * 0.30 or frame_rms < 1e-4:
            continue

        frame_win = (frame - np.mean(frame)) * window
        # Tự tương quan nhanh qua FFT (Wiener-Khinchin)
        n_fft = 1 << (2 * frame_len - 1).bit_length()
        spec = np.fft.rfft(frame_win, n=n_fft)
        acf = np.fft.irfft(spec * np.conj(spec), n=n_fft)[:frame_len]
        if acf[0] <= 1e-8:
            continue
        acf_norm = acf / acf[0]

        search_region = acf_norm[min_lag : max_lag + 1]
        if len(search_region) == 0:
            continue
        peak_offset = int(np.argmax(search_region))
        peak_clarity = float(search_region[peak_offset])

        # Chỉ nhận các khung có tính tuần hoàn dây thanh rõ rệt
        if peak_clarity >= 0.42:
            best_lag = min_lag + peak_offset
            f0_hz = float(sr) / float(best_lag)
            if 70.0 <= f0_hz <= 420.0:
                f0_values.append(f0_hz)

    if not f0_values:
        return {"f0_mean_hz": 0.0, "f0_min_hz": 0.0, "f0_max_hz": 0.0}

    arr = np.array(f0_values, dtype=np.float32)
    # Lọc ngoại lai bằng bách phân vị 10% - 90% để số liệu hiển thị ổn định
    return {
        "f0_mean_hz": round(float(np.median(arr)), 1),
        "f0_min_hz": round(float(np.percentile(arr, 10)), 1),
        "f0_max_hz": round(float(np.percentile(arr, 90)), 1),
    }


def analyze_audio_signal(wav_1d: np.ndarray, sr: int) -> Dict:
    """
    Tính toán trọn bộ thông số kỹ thuật âm thanh (Thời gian, Biên độ, Tần số, Độ sạch SNR).
    """
    wav = np.asarray(wav_1d, dtype=np.float32).squeeze()
    if wav.ndim != 1 or len(wav) == 0:
        return {
            "duration_sec": 0.0,
            "sample_rate": sr,
            "channels": 1,
            "bit_depth": 16,
            "peak_amplitude": 0.0,
            "peak_dbfs": -96.0,
            "rms_amplitude": 0.0,
            "rms_dbfs": -96.0,
            "lufs_integrated": -70.0,
            "crest_factor_db": 0.0,
            "snr_db": 0.0,
            "f0_mean_hz": 0.0,
            "f0_min_hz": 0.0,
            "f0_max_hz": 0.0,
            "spectral_centroid_hz": 0.0,
            "spectral_bandwidth_hz": 0.0,
            "spectral_rolloff_hz": 0.0,
            "band_low_pct": 0.0,
            "band_mid_pct": 0.0,
            "band_high_pct": 0.0,
        }

    duration_sec = len(wav) / float(sr)
    peak_amp = float(np.max(np.abs(wav)))
    rms_amp = float(np.sqrt(np.mean(wav**2)))

    peak_dbfs = 20.0 * np.log10(max(peak_amp, 1e-6))
    rms_dbfs = 20.0 * np.log10(max(rms_amp, 1e-6))
    crest_factor_db = max(0.0, peak_dbfs - rms_dbfs)

    # Ước lượng SNR (so sánh mức năng lượng tiếng nói P90 và nền tĩnh P10 trên khung 20ms)
    win = max(1, int(0.02 * sr))
    n_win = len(wav) // win
    if n_win >= 6:
        frms = np.sqrt(np.mean(wav[: n_win * win].reshape(n_win, win) ** 2, axis=1))
        sig_level = float(np.percentile(frms, 90))
        # Bỏ các khung đệm số 0 tuyệt đối ở hai đầu khi ước lượng nhiễu nền thực
        non_pad = frms[frms > 1e-6]
        noise_level = float(np.percentile(non_pad, 10)) if len(non_pad) > 3 else 1e-5
        snr_db = float(np.clip(20.0 * np.log10((sig_level + 1e-7) / (noise_level + 1e-7)), 6.0, 65.0))
    else:
        snr_db = 35.0

    # Phân tích phổ STFT (Trọng tâm phổ, Băng thông, Rolloff 85% và tỷ lệ 3 dải tần)
    n_fft = min(2048, max(256, len(wav)))
    freqs, _, zxx = signal.stft(wav, fs=sr, nperseg=n_fft, noverlap=n_fft // 2)
    power = np.mean(np.abs(zxx) ** 2, axis=1) + 1e-12
    mag_mean = np.sqrt(power)
    mag_sum = float(np.sum(mag_mean)) + 1e-12

    centroid_hz = float(np.sum(freqs * mag_mean) / mag_sum)
    bandwidth_hz = float(np.sqrt(np.sum(((freqs - centroid_hz) ** 2) * mag_mean) / mag_sum))

    cum_mag = np.cumsum(mag_mean)
    rolloff_idx = int(np.searchsorted(cum_mag, 0.85 * cum_mag[-1]))
    rolloff_hz = float(freqs[min(rolloff_idx, len(freqs) - 1)])

    # Phân bổ năng lượng 3 dải tần âm học: Trầm (60-300Hz), Trung thoại (300-3400Hz), Cao/Sáng (>3400Hz)
    low_mask = (freqs >= 60.0) & (freqs < 300.0)
    mid_mask = (freqs >= 300.0) & (freqs < 3400.0)
    high_mask = freqs >= 3400.0
    e_low = float(np.sum(power[low_mask]))
    e_mid = float(np.sum(power[mid_mask]))
    e_high = float(np.sum(power[high_mask]))
    e_tot = e_low + e_mid + e_high + 1e-12

    pitch_info = _estimate_f0_pitch(wav, sr)
    lufs_val = measure_integrated_lufs(wav, sr)

    return {
        "duration_sec": round(duration_sec, 2),
        "sample_rate": int(sr),
        "channels": 1,
        "bit_depth": 16,
        "peak_amplitude": round(peak_amp, 4),
        "peak_dbfs": round(peak_dbfs, 2),
        "rms_amplitude": round(rms_amp, 4),
        "rms_dbfs": round(rms_dbfs, 2),
        "lufs_integrated": round(lufs_val, 1),
        "crest_factor_db": round(crest_factor_db, 2),
        "snr_db": round(snr_db, 1),
        **pitch_info,
        "spectral_centroid_hz": round(centroid_hz, 0),
        "spectral_bandwidth_hz": round(bandwidth_hz, 0),
        "spectral_rolloff_hz": round(rolloff_hz, 0),
        "band_low_pct": round(e_low / e_tot * 100.0, 1),
        "band_mid_pct": round(e_mid / e_tot * 100.0, 1),
        "band_high_pct": round(e_high / e_tot * 100.0, 1),
    }


def evaluate_voice_sample_quality(wav_1d: np.ndarray, sr: int) -> Dict:
    """
    Chấm điểm Chất lượng Mẫu Giọng tự động (0–100 điểm) trước khi lưu vào Kho Giọng:
    - Kiểm tra thời lượng tiếng nói hữu ích (lý tưởng 4.5s – 12s).
    - Phát hiện vỡ tiếng / rè đỉnh (Clipping), âm lượng quá nhỏ, tạp âm nền / nhạc nền liên tục
      và độ rõ của tần số dây thanh quản con người (F0).
    """
    wav = np.asarray(wav_1d, dtype=np.float32).squeeze()
    if wav.ndim != 1 or len(wav) < int(0.4 * sr):
        return {
            "score": 10,
            "tier": "poor",
            "tier_label": "Quá ngắn / Lỗi",
            "duration_sec": round(len(wav) / float(max(1, sr)), 1) if wav.ndim == 1 else 0.0,
            "speech_sec": 0.0,
            "snr_db": 0.0,
            "f0_hz": 0.0,
            "warnings": ["Đoạn âm thanh quá ngắn (< 0.5 giây), chưa đủ dữ liệu nhận diện màu giọng."],
            "recommendation": "Hãy thu hoặc chọn đoạn giọng nói rõ ràng dài từ 5 đến 10 giây.",
        }

    base = analyze_audio_signal(wav, sr=sr)
    total_dur = float(base["duration_sec"])
    snr_db = float(base["snr_db"])
    f0_hz = float(base["f0_mean_hz"])
    peak_dbfs = float(base["peak_dbfs"])

    # Đo thời lượng tiếng nói thực tế và phát hiện nền nhạc liên tục trên khung 20ms
    win = max(1, int(0.02 * sr))
    n_win = len(wav) // win
    frms = np.sqrt(np.mean(wav[: n_win * win].reshape(n_win, win) ** 2, axis=1)) if n_win > 2 else np.array([0.05])
    non_zero = frms[frms > 1e-6]
    p90 = float(np.percentile(non_zero, 90)) if len(non_zero) > 3 else 0.01
    p15 = float(np.percentile(non_zero, 15)) if len(non_zero) > 3 else 0.0
    speech_thresh = max(p15 * 1.55, p90 * 0.08, 10 ** (-48.0 / 20.0))
    speech_sec = float(np.sum(frms > speech_thresh)) * 0.02

    # Tỷ lệ mẫu chạm trần biên độ gây rè đỉnh
    clip_ratio = float(np.mean(np.abs(wav) >= 0.985))
    # Nếu nền P20 vẫn rất cao so với P85 trên mẫu > 3s -> thường là dính nhạc nền BGM
    p85 = float(np.percentile(non_zero, 85)) if len(non_zero) > 5 else 0.01
    p20 = float(np.percentile(non_zero, 20)) if len(non_zero) > 5 else 0.0
    bgm_ratio = p20 / (p85 + 1e-7) if total_dur >= 3.0 else 0.0

    penalties = 0.0
    warnings: List[str] = []

    if speech_sec < 2.2:
        penalties += 38.0
        warnings.append(f"Thời lượng tiếng nói quá ngắn ({speech_sec:.1f}s). Cần tối thiểu 4–10 giây để bắt chuẩn màu giọng.")
    elif speech_sec < 3.8:
        penalties += 13.0
        warnings.append(f"Mẫu hơi ngắn ({speech_sec:.1f}s thoại). Mẫu dài 5–10 giây sẽ cho ngữ điệu tự nhiên hơn.")
    elif total_dur > 25.0:
        warnings.append(f"File gốc dài ({total_dur:.0f}s) — hệ thống sẽ tự động trích đoạn 8–10s rõ tiếng nhất.")

    if f0_hz <= 0.0:
        penalties += 42.0
        warnings.append("Không nhận diện được âm sắc giọng nói rõ ràng (có thể file bị rỗng hoặc chỉ có tiếng ồn).")

    if clip_ratio > 0.005:
        penalties += 24.0
        warnings.append("Phát hiện âm thanh bị vỡ / rè đỉnh (quá sát Micro). Nên hạ nhẹ âm lượng thu.")
    elif clip_ratio > 0.0012:
        penalties += 9.0
        warnings.append("Một vài âm nhấn hơi chạm ngưỡng rè nhẹ.")

    if peak_dbfs < -27.0:
        penalties += 14.0
        warnings.append("Âm lượng thu hơi nhỏ. Hãy đặt Micro gần hơn (cách miệng 10–15 cm).")

    if snr_db < 14.5 or bgm_ratio > 0.34:
        penalties += 26.0
        warnings.append("Phát hiện nền nhạc hoặc tạp âm môi trường lớn — nên dùng mẫu thu ở nơi yên tĩnh, không có nhạc nền.")
    elif snr_db < 21.5:
        penalties += 10.0
        warnings.append("Có tạp âm nền nhẹ (bộ lọc phòng thu của ChaoStudio sẽ tự động làm sạch).")

    score = int(np.clip(round(100.0 - penalties), 8, 100))
    if score >= 85:
        tier, tier_label = "excellent", "Chuẩn Phòng Thu"
        rec = "Mẫu giọng rất sạch và rõ nét — sẵn sàng nhân bản đạt độ giống cao nhất!"
    elif score >= 68:
        tier, tier_label = "good", "Đạt Yêu Cầu"
        rec = "Mẫu giọng sử dụng tốt. Bấm lưu hoặc nhập kèm lời thoại mẫu để tối ưu độ giống."
    elif score >= 45:
        tier, tier_label = "fair", "Cần Lưu Ý"
        rec = "Vẫn có thể lưu, nhưng nếu thu lại ở nơi yên tĩnh hơn (không nhạc nền) giọng sẽ giống hơn nhiều."
    else:
        tier, tier_label = "poor", "Chất Lượng Thấp"
        rec = "Khuyên bạn nên thu lại hoặc chọn file mẫu khác sạch tiếng nói hơn trước khi lưu."

    return {
        "score": score,
        "tier": tier,
        "tier_label": tier_label,
        "duration_sec": round(total_dur, 1),
        "speech_sec": round(speech_sec, 1),
        "snr_db": round(snr_db, 1),
        "f0_hz": round(f0_hz, 1),
        "warnings": warnings,
        "recommendation": rec,
    }


def encode_metrics_header(metrics: Dict) -> str:
    """Mã hóa Base64 chuỗi JSON thông số âm học để truyền an toàn qua HTTP Header."""
    raw = json.dumps(metrics, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    return base64.b64encode(raw).decode("ascii")
