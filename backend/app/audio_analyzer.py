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
    - Tỷ số Tín hiệu trên Nhiễu nền ước lượng (SNR dB), Độ lớn tích hợp chuẩn phát thanh (LUFS)
      & Phân bố năng lượng Trầm/Trung/Cao (%).

HƯỚNG PHÁT TRIỂN TIẾP:
    - Tính điểm tương đồng giọng nói (Speaker Similarity Cosine Score) giữa mẫu gốc và bản Clone.
    - Trích xuất Formants (F1, F2, F3) phục vụ phân tích ngữ âm học Tiếng Việt chuyên sâu.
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


def extract_golden_reference_segment(
    wav_1d: np.ndarray,
    sr: int,
    trim_start_sec: float = -1.0,
    trim_end_sec: float = -1.0,
    target_min_sec: float = 5.5,
    target_max_sec: float = 9.2,
) -> Dict:
    """
    Tự động quét tìm 'Đoạn Mẫu Vàng 6–10 giây' sạch nhiễu, rõ tiếng nói, không rè đỉnh
    từ tệp âm thanh gốc (hoặc cắt chính xác theo mốc `trim_start_sec` .. `trim_end_sec` do người dùng chọn).
    Trả về sóng đã tối ưu + điểm chất lượng Trước / Sau để khách nghe thử & áp dụng 1 chạm.
    """
    wav = np.asarray(wav_1d, dtype=np.float32).squeeze()
    if wav.ndim != 1 or len(wav) < int(0.5 * sr):
        rep = evaluate_voice_sample_quality(wav, sr=sr)
        return {
            "trimmed_wav": wav,
            "start_sec": 0.0,
            "end_sec": round(len(wav) / float(max(1, sr)), 2) if wav.ndim == 1 else 0.0,
            "original_duration_sec": round(len(wav) / float(max(1, sr)), 2) if wav.ndim == 1 else 0.0,
            "original_report": rep,
            "optimized_report": rep,
        }

    orig_dur = len(wav) / float(sr)
    orig_report = evaluate_voice_sample_quality(wav, sr=sr)

    if trim_start_sec >= 0.0 and trim_end_sec > trim_start_sec + 0.8:
        s_sec = max(0.0, min(orig_dur - 0.8, float(trim_start_sec)))
        e_sec = max(s_sec + 0.8, min(orig_dur, float(trim_end_sec)))
    elif orig_dur <= target_max_sec + 0.6:
        # Cắt bỏ khoảng lặng đầu/cuối nếu file đã ngắn gọn
        frame_n = max(1, int(0.02 * sr))
        n_f = len(wav) // frame_n
        if n_f >= 6:
            frms = np.sqrt(np.mean(wav[: n_f * frame_n].reshape(n_f, frame_n) ** 2, axis=1))
            thr = max(float(np.percentile(frms, 90)) * 0.07, 1e-4)
            act = np.where(frms >= thr)[0]
            if len(act) >= 2:
                s_sec = max(0.0, float(act[0]) * 0.02 - 0.12)
                e_sec = min(orig_dur, float(act[-1] + 1) * 0.02 + 0.14)
                if e_sec - s_sec < 1.2:
                    s_sec, e_sec = 0.0, orig_dur
            else:
                s_sec, e_sec = 0.0, orig_dur
        else:
            s_sec, e_sec = 0.0, orig_dur
    else:
        # Quét cửa sổ trượt trên khung năng lượng 20ms để chọn đoạn 6–9.2s có mật độ thoại sạch & SNR cao nhất
        frame_n = max(1, int(0.02 * sr))
        n_f = len(wav) // frame_n
        trimmed_view = wav[: n_f * frame_n].reshape(n_f, frame_n)
        frms = np.sqrt(np.mean(trimmed_view**2, axis=1))
        fpeak = np.max(np.abs(trimmed_view), axis=1)
        p90 = float(np.percentile(frms, 90)) + 1e-7
        p15 = float(np.percentile(frms, 15))
        speech_thr = max(p15 * 1.5, p90 * 0.09, 1e-4)

        cand_sec_lengths = [8.2, 7.0, 6.0]
        candidates_heap: List[tuple] = []
        hop_frames = max(1, int(round(0.30 / 0.02)))

        for w_sec in cand_sec_lengths:
            w_frames = int(round(w_sec / 0.02))
            if w_frames >= n_f:
                continue
            for f0 in range(0, n_f - w_frames + 1, hop_frames):
                f1 = f0 + w_frames
                sub_rms = frms[f0:f1]
                sub_pk = fpeak[f0:f1]
                voiced_ratio = float(np.mean(sub_rms > speech_thr))
                if voiced_ratio < 0.35:
                    continue
                clip_frames = float(np.mean(sub_pk >= 0.985))
                local_hi = float(np.percentile(sub_rms, 88)) + 1e-7
                local_lo = float(np.percentile(sub_rms, 15)) + 1e-7
                local_snr = 20.0 * np.log10(local_hi / local_lo)
                edge_penalty = (float(sub_rms[0]) + float(sub_rms[-1])) / (p90 * 2.0) * 6.0
                cand_score = (
                    min(0.84, voiced_ratio) * 55.0
                    + min(38.0, local_snr) * 1.15
                    - clip_frames * 220.0
                    - edge_penalty
                )
                candidates_heap.append((cand_score, round(f0 * 0.02, 2), round(min(orig_dur, f1 * 0.02), 2)))

        if candidates_heap:
            candidates_heap.sort(key=lambda x: x[0], reverse=True)
            # Chọn tối đa 5 ứng viên cách nhau >= 0.6s rồi chấm trực tiếp bằng evaluate_voice_sample_quality
            shortlist: List[tuple] = []
            for cs, st, en in candidates_heap:
                if all(abs(st - prev_st) >= 0.6 for _, prev_st, _ in shortlist):
                    shortlist.append((cs, st, en))
                if len(shortlist) >= 5:
                    break
            best_eval_pair = (-1.0, -1e9)
            s_sec, e_sec = shortlist[0][1], shortlist[0][2]
            for cs, st, en in shortlist:
                sub_seg = wav[max(0, int(round(st * sr))) : min(len(wav), int(round(en * sr)))]
                rep_c = evaluate_voice_sample_quality(sub_seg, sr=sr)
                pair = (float(rep_c["score"]) + float(rep_c["snr_db"]) * 0.15, cs)
                if pair > best_eval_pair:
                    best_eval_pair = pair
                    s_sec, e_sec = st, en
        else:
            s_sec, e_sec = 0.0, min(orig_dur, target_max_sec)

    i0 = max(0, int(round(s_sec * sr)))
    i1 = min(len(wav), int(round(e_sec * sr)))
    seg = np.array(wav[i0:i1], dtype=np.float32, copy=True)

    # Khử DC offset, lọc thông cao 55Hz nhẹ và fade mép 16ms êm ái
    if len(seg) > int(0.1 * sr):
        seg -= float(np.mean(seg))
        try:
            sos = signal.butter(2, 55.0 / (0.5 * sr), btype="highpass", output="sos")
            seg = signal.sosfiltfilt(sos, seg).astype(np.float32)
        except Exception:
            pass
        fade_n = min(int(0.016 * sr), len(seg) // 6)
        if fade_n > 2:
            ramp = (0.5 - 0.5 * np.cos(np.linspace(0.0, np.pi, fade_n, dtype=np.float32)))
            seg[:fade_n] *= ramp
            seg[-fade_n:] *= ramp[::-1]
        pk = float(np.max(np.abs(seg)))
        if pk > 1e-4:
            target_pk = 0.86 if pk > 0.92 or pk < 0.28 else pk
            seg = (seg / pk * target_pk).astype(np.float32)

    opt_report = evaluate_voice_sample_quality(seg, sr=sr)
    return {
        "trimmed_wav": seg,
        "start_sec": round(s_sec, 2),
        "end_sec": round(e_sec, 2),
        "original_duration_sec": round(orig_dur, 2),
        "original_report": orig_report,
        "optimized_report": opt_report,
    }


def encode_metrics_header(metrics: Dict) -> str:
    """Mã hóa Base64 chuỗi JSON thông số âm học để truyền an toàn qua HTTP Header."""
    raw = json.dumps(metrics, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    return base64.b64encode(raw).decode("ascii")
