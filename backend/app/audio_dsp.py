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

import io
import math
import struct
import time
import uuid
from typing import List, Optional, Tuple

import numpy as np
import soundfile as sf
import torch
import torchaudio
from scipy import signal
from scipy.ndimage import gaussian_filter1d, maximum_filter1d, uniform_filter

from .config import (
    BRAND_NAME,
    DEFAULT_SAMPLE_RATE,
    OUT_HIGHPASS_HZ,
    OUTPUT_PEAK_LIMIT,
    OUTPUT_SAMPLE_RATE,
    REF_HIGHPASS_HZ,
    REF_MAX_DURATION_SEC,
    REF_MIN_DURATION_SEC,
    STUDIO_ROOM_TONE_DBFS,
    TARGET_LUFS,
    VOICE_FX_PRESETS,
)


def load_mono_waveform(
    audio_path: str,
    target_sr: int = DEFAULT_SAMPLE_RATE,
    max_duration_sec: Optional[float] = None,
) -> np.ndarray:
    """Đọc mọi định dạng âm thanh/video (.wav, .mp3, .m4a, .ogg, .mp4, .mov...) về chuẩn Mono Float32."""
    mono: Optional[np.ndarray] = None
    sr: int = target_sr
    cap_sec = float(max_duration_sec) if (max_duration_sec is not None and float(max_duration_sec) > 0) else None

    try:
        read_frames = -1
        if cap_sec is not None:
            info = sf.info(audio_path)
            if info.samplerate > 0:
                read_frames = max(1, int(math.ceil(cap_sec * float(info.samplerate))))
        data, sr = sf.read(audio_path, frames=read_frames, dtype="float32", always_2d=True)
        mono = np.mean(data, axis=1).astype(np.float32)
    except Exception:
        # Ưu tiên giải mã nhanh bằng ffmpeg (hỗ trợ cả .m4a, .aac, .mp4, .mov xuất trực tiếp từ CapCut)
        import shutil
        import subprocess

        ffmpeg_bin = shutil.which("ffmpeg")
        if ffmpeg_bin:
            try:
                ff_cmd = [
                    ffmpeg_bin,
                    "-nostdin",
                    "-v",
                    "error",
                    "-i",
                    audio_path,
                ]
                if cap_sec is not None:
                    ff_cmd.extend(["-t", f"{cap_sec:.3f}"])
                ff_cmd.extend(
                    [
                        "-vn",
                        "-ac",
                        "1",
                        "-ar",
                        str(int(target_sr)),
                        "-f",
                        "f32le",
                        "pipe:1",
                    ]
                )
                proc = subprocess.run(
                    ff_cmd,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE,
                    timeout=90,
                    check=False,
                )
                if proc.returncode == 0 and len(proc.stdout) >= 4:
                    return np.frombuffer(proc.stdout, dtype=np.float32).copy()
            except Exception:
                pass

        try:
            import librosa

            raw_mono, sr = librosa.load(audio_path, sr=None, mono=True, duration=cap_sec)
            mono = raw_mono.astype(np.float32)
        except Exception:
            return np.zeros(0, dtype=np.float32)

    if mono is None or len(mono) == 0:
        return np.zeros(0, dtype=np.float32)

    mono = np.nan_to_num(mono, nan=0.0, posinf=0.0, neginf=0.0).astype(np.float32)
    if sr != target_sr and len(mono) > 0:
        mono = torchaudio.functional.resample(
            torch.from_numpy(mono), orig_freq=sr, new_freq=target_sr
        ).numpy()
    return np.nan_to_num(mono, nan=0.0, posinf=0.0, neginf=0.0).astype(np.float32)


def isolate_vocal_from_background_music(
    audio_path: str,
    target_sr: int = 16000,
) -> np.ndarray:
    """
    Tách giảm nhạc nền stereo khỏi tệp âm thanh/video gốc (Mid/Side Center-Channel Vocal Extraction
    + Speech Formant Band-Pass 95–7200 Hz + Stationary Chord Floor Subtraction):
    - Tuyệt đối không chèn bất kỳ âm nhạc nào; chỉ lọc bớt nhạc nền có sẵn trong video TikTok/CapCut
      của người dùng để nâng cao độ chính xác khi bóc băng lời thoại và biến đổi giọng.
    """
    stereo: Optional[np.ndarray] = None
    sr: int = target_sr

    try:
        raw_2d, sr = sf.read(audio_path, dtype="float32", always_2d=True)
        stereo = raw_2d.astype(np.float32)
    except Exception:
        import shutil
        import subprocess

        ffmpeg_bin = shutil.which("ffmpeg")
        if ffmpeg_bin:
            try:
                proc = subprocess.run(
                    [
                        ffmpeg_bin,
                        "-nostdin",
                        "-v",
                        "error",
                        "-i",
                        audio_path,
                        "-vn",
                        "-ac",
                        "2",
                        "-ar",
                        str(int(target_sr)),
                        "-f",
                        "f32le",
                        "pipe:1",
                    ],
                    stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE,
                    timeout=90,
                    check=False,
                )
                if proc.returncode == 0 and len(proc.stdout) >= 8:
                    raw_flat = np.frombuffer(proc.stdout, dtype=np.float32).copy()
                    n_frames = len(raw_flat) // 2
                    stereo = raw_flat[: n_frames * 2].reshape(n_frames, 2)
                    sr = target_sr
            except Exception:
                stereo = None

    if stereo is None or len(stereo) == 0:
        mono = load_mono_waveform(audio_path, target_sr=target_sr)
    else:
        stereo = np.nan_to_num(stereo, nan=0.0, posinf=0.0, neginf=0.0).astype(np.float32)
        if stereo.shape[1] >= 2:
            left = stereo[:, 0]
            right = stereo[:, 1]
            if sr != target_sr and len(left) > 0:
                t_lr = torch.from_numpy(np.stack([left, right], axis=0))
                res_lr = torchaudio.functional.resample(t_lr, orig_freq=sr, new_freq=target_sr).numpy()
                left, right = res_lr[0], res_lr[1]

            mid = 0.5 * (left + right)
            side = 0.5 * (left - right)
            if len(mid) >= 1024 and float(np.std(side)) > 1e-5:
                n_fft = 512
                _, _, z_mid = signal.stft(mid, fs=target_sr, nperseg=n_fft, noverlap=(n_fft * 3) // 4)
                _, _, z_side = signal.stft(side, fs=target_sr, nperseg=n_fft, noverlap=(n_fft * 3) // 4)
                mag_m = np.abs(z_mid)
                mag_s = np.abs(z_side)
                # Khử thành phần nhạc đệm trải rộng 2 kênh trái/phải, giữ trục giọng nói trung tâm
                clean_mag = np.maximum(mag_m - 0.65 * mag_s, 0.15 * mag_m)
                phase_m = z_mid / (mag_m + 1e-10)
                _, rec = signal.istft(clean_mag * phase_m, fs=target_sr, nperseg=n_fft, noverlap=(n_fft * 3) // 4)
                mono = rec[: len(mid)].astype(np.float32)
                if len(mono) < len(mid):
                    mono = np.pad(mono, (0, len(mid) - len(mono)))
            else:
                mono = mid.astype(np.float32)
        else:
            mono = stereo[:, 0].astype(np.float32)
            if sr != target_sr and len(mono) > 0:
                mono = torchaudio.functional.resample(
                    torch.from_numpy(mono), orig_freq=sr, new_freq=target_sr
                ).numpy()

    if len(mono) < 512:
        return np.nan_to_num(mono, nan=0.0, posinf=0.0, neginf=0.0).astype(np.float32)

    # Lọc thông dải đặc trưng tiếng nói (95 Hz – 7200 Hz) loại bỏ trống trầm sub-bass & chũm chọe nhạc nền
    nyq = 0.5 * float(target_sr)
    lo = min(95.0 / nyq, 0.25)
    hi = min(7200.0 / nyq, 0.94)
    if 0.005 < lo < hi:
        sos_bp = signal.butter(4, [lo, hi], btype="bandpass", output="sos")
        mono = signal.sosfiltfilt(sos_bp, mono).astype(np.float32)

    # Khử nền hợp âm nhạc kéo dài (Stationary Musical Pad Floor Subtraction) trong miền STFT
    if len(mono) >= 1024:
        n_fft = 512
        _, _, zxx = signal.stft(mono, fs=target_sr, nperseg=n_fft, noverlap=(n_fft * 3) // 4)
        mag = np.abs(zxx)
        floor_est = np.percentile(mag, 22, axis=1, keepdims=True)
        gain = np.clip((mag - 0.85 * floor_est) / (mag + 1e-9), 0.16, 1.0)
        _, denoised = signal.istft(zxx * gain, fs=target_sr, nperseg=n_fft, noverlap=(n_fft * 3) // 4)
        mono = denoised[: len(mono)].astype(np.float32)

    peak = float(np.max(np.abs(mono)))
    if peak > 1e-4:
        mono = (mono / peak * 0.88).astype(np.float32)
    return np.nan_to_num(mono, nan=0.0, posinf=0.0, neginf=0.0).astype(np.float32)


def detect_speech_segments_vad(
    wav_1d: np.ndarray,
    sr: int = 16000,
    min_silence_sec: float = 0.32,
    max_segment_sec: float = 10.5,
    min_segment_sec: float = 0.28,
) -> List[Tuple[float, float]]:
    """
    Phát hiện các phân đoạn lời thoại theo năng lượng dải tần giọng người (110 Hz – 3800 Hz):
    - Tự động thích nghi với nền ồn/nhạc nền nhẹ và cắt câu tại đúng khoảng ngắt hơi tự nhiên.
    - Với các đoạn đọc liền mạch quá dài (> `max_segment_sec`), tự tìm điểm lấy hơi (cực tiểu năng lượng)
      để tách gọn từng câu vừa vặn với phụ đề CapCut và khung tổng hợp AI.
    """
    total_samples = len(wav_1d)
    if total_samples == 0 or sr <= 0:
        return []
    total_dur = total_samples / float(sr)
    if total_dur <= 0.45:
        return [(0.0, round(total_dur, 3))] if float(np.max(np.abs(wav_1d))) > 1e-4 else []

    nyq = 0.5 * sr
    low_hz = min(110.0, nyq * 0.25)
    high_hz = min(3800.0, nyq * 0.92)
    if high_hz > low_hz + 50.0 and total_samples > 512:
        sos = signal.butter(2, [low_hz / nyq, high_hz / nyq], btype="bandpass", output="sos")
        speech_band = signal.sosfiltfilt(sos, wav_1d - float(np.mean(wav_1d))).astype(np.float32)
    else:
        speech_band = wav_1d.astype(np.float32)

    frame_len = max(64, int(round(0.020 * sr)))
    hop_len = max(32, int(round(0.010 * sr)))
    hop_sec = hop_len / float(sr)

    if total_samples <= frame_len:
        return [(0.0, round(total_dur, 3))]

    sq = speech_band * speech_band
    csum = np.concatenate(([0.0], np.cumsum(sq, dtype=np.float64)))
    starts = np.arange(0, total_samples - frame_len + 1, hop_len)
    frame_rms = np.sqrt(np.maximum(0.0, (csum[starts + frame_len] - csum[starts]) / float(frame_len)))
    if len(frame_rms) >= 5:
        frame_rms = gaussian_filter1d(frame_rms, sigma=1.8)

    rms_db = 20.0 * np.log10(frame_rms + 1e-8)
    p15 = float(np.percentile(rms_db, 15))
    p92 = float(np.percentile(rms_db, 92))

    if p92 < -54.0:
        return []

    if (p92 - p15) < 5.0:
        raw_runs = [(0, len(rms_db))]
    else:
        thresh_db = max(p15 + 7.2, p92 - 26.5, -51.0)
        active = rms_db >= thresh_db
        padded = np.concatenate(([False], active, [False]))
        diffs = np.diff(padded.astype(np.int8))
        run_starts = np.where(diffs == 1)[0]
        run_ends = np.where(diffs == -1)[0]
        raw_runs = list(zip(run_starts.tolist(), run_ends.tolist()))

    if not raw_runs:
        return [(0.0, round(total_dur, 3))] if p92 > -46.0 else []

    # Gộp các khoảng ngắt âm tiết siêu ngắn (< min_silence_sec) trong cùng 1 câu nói
    min_gap_frames = max(2, int(round(float(min_silence_sec) / hop_sec)))
    merged_runs: List[List[int]] = [[raw_runs[0][0], raw_runs[0][1]]]
    for s_idx, e_idx in raw_runs[1:]:
        if (s_idx - merged_runs[-1][1]) < min_gap_frames:
            merged_runs[-1][1] = e_idx
        else:
            merged_runs.append([s_idx, e_idx])

    # Lọc bỏ tiếng gõ / nhiễu cực ngắn và tách mềm các đoạn đọc dài không nghỉ tại điểm lấy hơi
    max_frames = max(120, int(round(float(max_segment_sec) / hop_sec)))
    min_split_frames = max(60, int(round(min(3.8, float(max_segment_sec) * 0.42) / hop_sec)))
    min_seg_frames = max(8, int(round(float(min_segment_sec) / hop_sec)))

    split_runs: List[Tuple[int, int]] = []
    for s_idx, e_idx in merged_runs:
        if (e_idx - s_idx) < min_seg_frames and len(merged_runs) > 1:
            continue
        cur_s = s_idx
        while (e_idx - cur_s) > max_frames:
            search_lo = cur_s + min_split_frames
            search_hi = min(e_idx - min_seg_frames, cur_s + max_frames)
            if search_hi <= search_lo:
                cut_idx = cur_s + max_frames
            else:
                valley_offset = int(np.argmin(rms_db[search_lo:search_hi]))
                cut_idx = search_lo + valley_offset
            split_runs.append((cur_s, cut_idx))
            cur_s = cut_idx
        if (e_idx - cur_s) >= max(5, min_seg_frames // 2):
            split_runs.append((cur_s, e_idx))

    if not split_runs:
        return [(0.0, round(total_dur, 3))]

    # Mở biên nhẹ trước/sau mỗi câu (100ms đầu, 140ms cuối) để giữ trọn phụ âm bật & thanh điệu cuối câu
    pad_head = 0.10
    pad_tail = 0.14
    final_segments: List[Tuple[float, float]] = []
    for idx, (s_f, e_f) in enumerate(split_runs):
        raw_s = s_f * hop_sec - pad_head
        raw_e = e_f * hop_sec + pad_tail
        lower_bound = 0.0 if idx == 0 else (final_segments[-1][1] + 0.01)
        upper_bound = total_dur if idx == len(split_runs) - 1 else max(raw_s + 0.15, split_runs[idx + 1][0] * hop_sec - 0.01)
        seg_s = max(lower_bound, min(raw_s, upper_bound))
        seg_e = min(total_dur, max(seg_s + 0.12, min(raw_e, upper_bound)))
        if (seg_e - seg_s) >= 0.18:
            final_segments.append((round(seg_s, 3), round(seg_e, 3)))

    return final_segments or [(0.0, round(total_dur, 3))]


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
    skip_window_crop: bool = False,
) -> np.ndarray:
    """
    Chuẩn hóa mẫu giọng tham chiếu bảo toàn nguyên bản 100% màu giọng & hài âm gốc (45Hz chest resonance):
    - Chỉ lọc Wiener rất nhẹ khi nền thực sự ồn (> -39 dBFS), tuyệt đối không bào mòn hài âm mẫu phòng thu sạch.
    - Khi `skip_window_crop=True` (file mẫu <= 18s đã có lời mẫu khớp 1:1), giữ trọn toàn bộ câu nói để không lệch chữ.
    - Với file mẫu thô dài chưa có lời mẫu khớp, trích cửa sổ vàng 4–10.5s và rút gọn khoảng nghỉ quá dài (> 440ms).
    """
    if len(audio_1d) < int(0.25 * sr):
        return audio_1d.astype(np.float32)

    # Giới hạn vùng quét đầu vào tối đa 75s cho các file dài hàng chục phút để triệt tiêu đỉnh RAM STFT
    if (not skip_window_crop) and len(audio_1d) > int(75.0 * sr):
        audio_1d = audio_1d[: int(75.0 * sr)]

    # 1. Lọc thông cao bậc 2 nhẹ ở 45 Hz: khử lệch DC & hạ âm nhưng bảo toàn trọn vẹn âm ngực trầm ấm
    sos = signal.butter(2, REF_HIGHPASS_HZ / (0.5 * sr), btype="highpass", output="sos")
    wav = signal.sosfiltfilt(sos, audio_1d - np.mean(audio_1d)).astype(np.float32)

    # 2. Nhận diện vùng tiếng nói theo khung 20ms (O(N) cực nhẹ trước khi STFT)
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
    sil_thresh = max(p10 * 1.55, p90 * 0.06, 10 ** (-51.0 / 20.0))
    is_speech = rms_env > sil_thresh

    # 3. Với file mẫu dài > 12s (và chưa khóa lời mẫu khớp toàn bài), chọn cửa sổ 4–10.5s giàu ngữ điệu nhất TRƯỚC KHI chạy STFT
    if (not skip_window_crop) and (len(wav) / sr) > 12.0:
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

    # 4. Chỉ khử nhiễu phổ nhẹ trên đúng đoạn mẫu đã chọn khi phát hiện nhiễu nền tĩnh thực sự lớn (> -39 dB)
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
            if noise_frames.shape[1] >= 3 and noise_db > -39.0:
                # Chỉ can thiệp khi bản thu mic thực sự ồn (> -39 dB), giữ sàn 0.25 bảo toàn tuyệt đối formant gốc
                noise_profile = np.median(noise_frames, axis=1, keepdims=True) * 1.08
                snr_post = (mag**2) / (noise_profile**2 + 1e-12)
                gain = np.clip((snr_post - 0.85) / np.maximum(snr_post, 1e-6), 0.25, 1.0)
                gain = uniform_filter(gain, size=(3, 5))
                _, wav_clean = signal.istft(zxx * gain, fs=sr, nperseg=n_fft, noverlap=n_fft - hop)
                wav = wav_clean[: len(wav)].astype(np.float32)

    # 5. Rút gọn khoảng nghỉ quá dài (> 440ms) bằng Cosine Cross-fade nhưng giữ nguyên nhịp thở tự nhiên của mẫu gốc
    #    (Thêm 220ms khoảng lặng số 0 tinh khiết ở cuối mẫu để CHẶN TUYỆT ĐỐI rò âm mẫu sang đầu câu mới!)
    speech_indices = np.where(is_speech)[0]
    if len(speech_indices) > 0:
        n_f = len(is_speech)
        head_pad, tail_pad, max_mid_sil = 4, 5, 22  # 80ms đầu, 100ms cuối, tối đa 440ms nghỉ tự nhiên giữa mẫu
        first_sp = max(0, int(speech_indices[0]) - head_pad)
        last_sp = min(n_f, int(speech_indices[-1]) + 1 + tail_pad)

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
                    half_keep = max(4, max_mid_sil // 2)
                    segments.append(wav[seg_start * win : (i + half_keep) * win])
                    seg_start = max(first_sp, j - half_keep)
                i = j
        if seg_start < last_sp:
            segments.append(wav[seg_start * win : last_sp * win])
        if segments:
            wav = _crossfade_concat(segments, crossfade_samples=int(0.015 * sr))

    # 6. Chuẩn hóa biên độ chuẩn phòng thu + vuốt mượt hai đầu + khóa biên lặng sạch (80ms đầu / 220ms cuối)
    if len(wav) > 32:
        fi = min(int(0.018 * sr), len(wav) // 6)
        fo = min(int(0.026 * sr), len(wav) // 6)
        wav = wav.copy()
        if fi > 1:
            wav[:fi] *= 0.5 * (1.0 - np.cos(np.linspace(0.0, np.pi, fi, dtype=np.float32)))
        if fo > 1:
            wav[-fo:] *= 0.5 * (1.0 + np.cos(np.linspace(0.0, np.pi, fo, dtype=np.float32)))

    peak = float(np.max(np.abs(wav))) if len(wav) > 0 else 0.0
    if peak > 1e-5:
        wav = wav / peak * 0.80
    rms = float(np.sqrt(np.mean(wav**2))) if len(wav) > 0 else 0.0
    if rms > 0.130:
        wav = wav * (0.115 / rms)

    lead_boundary = np.zeros(int(0.080 * sr), dtype=np.float32)
    trail_boundary = np.zeros(int(0.220 * sr), dtype=np.float32)
    return np.concatenate([lead_boundary, wav.astype(np.float32), trail_boundary])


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
    max_boost_cut_db: float = 2.5,
) -> np.ndarray:
    """
    Khớp độ ấm âm sắc giữa giọng Clone và giọng Mẫu gốc an toàn tuyệt đối cho tai nghe:
    - Vùng âm ngực & thân giọng (75 Hz – 2,800 Hz): cho phép bù ấm tối đa +2.2 dB / cắt -2.5 dB.
    - Từ 3,000 Hz trở lên: KHÓA trần tăng biên độ ở 0.0 dB (chỉ cho phép cắt giảm chói gắt tối đa -2.5 dB,
      tuyệt đối không khuếch đại nhiễu xì nền của mic mẫu gốc lên tai nghe).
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

    # Trần boost giảm mượt từ +2.2 dB (dưới 2.6 kHz) về 0.0 dB (trên 3.2 kHz) để không nâng tiếng xì/rè
    max_pos_curve = np.full_like(freqs, min(2.2, float(max_boost_cut_db)), dtype=np.float32)
    trans_band = (freqs >= 2600.0) & (freqs <= 3200.0)
    if np.any(trans_band):
        max_pos_curve[trans_band] = np.linspace(
            min(2.2, float(max_boost_cut_db)), 0.0, int(np.sum(trans_band)), dtype=np.float32
        )
    max_pos_curve[freqs > 3200.0] = 0.0
    ratio_db = np.minimum(np.maximum(ratio_db, -float(max_boost_cut_db)), max_pos_curve)

    # Giảm dần tác động về 0 dB dưới 65 Hz và trên 8,200 Hz
    weight_curve = np.ones_like(freqs, dtype=np.float32)
    weight_curve[freqs < 65.0] = 0.0
    high_taper = (freqs > 5200.0) & (freqs <= 8500.0)
    if np.any(high_taper):
        weight_curve[high_taper] = np.linspace(1.0, 0.0, int(np.sum(high_taper)), dtype=np.float32)
    weight_curve[freqs > 8500.0] = 0.0

    # Khử nhẹ 1.0 dB vùng chói điện tử đặc trưng (3.2 - 4.8 kHz) giúp âm thanh êm tai nghe
    presence_zone = (freqs >= 3200.0) & (freqs <= 4800.0)
    de_metallic_db = np.zeros_like(freqs, dtype=np.float32)
    de_metallic_db[presence_zone] = -1.0

    final_eq_db = gaussian_filter1d(ratio_db * weight_curve + de_metallic_db, sigma=8.0)
    eq_gain = (10.0 ** (final_eq_db / 20.0)).astype(np.float32)[:, np.newaxis]

    _, _, zxx = signal.stft(generated_wav, fs=sr, nperseg=n_fft, noverlap=n_fft - hop)
    _, matched = signal.istft(zxx * eq_gain, fs=sr, nperseg=n_fft, noverlap=n_fft - hop)
    return matched[: len(generated_wav)].astype(np.float32)


def _biquad_shelf_sos(fc: float, gain_db: float, q: float, sr: int, kind: str = "high") -> np.ndarray:
    """Thiết kế bộ lọc Biquad Low-Shelf / High-Shelf chuẩn Audio EQ Cookbook độc lập tần số lấy mẫu."""
    nyq = 0.5 * float(sr)
    fc_clamped = float(np.clip(fc, 20.0, nyq * 0.92))
    a_lin = 10.0 ** (float(gain_db) / 40.0)
    w0 = 2.0 * np.pi * fc_clamped / float(sr)
    cos_w0 = float(np.cos(w0))
    sin_w0 = float(np.sin(w0))
    alpha = sin_w0 / (2.0 * max(0.15, float(q)))
    two_sqrt_a_alpha = 2.0 * np.sqrt(a_lin) * alpha

    if kind == "low":
        b0 = a_lin * ((a_lin + 1.0) - (a_lin - 1.0) * cos_w0 + two_sqrt_a_alpha)
        b1 = 2.0 * a_lin * ((a_lin - 1.0) - (a_lin + 1.0) * cos_w0)
        b2 = a_lin * ((a_lin + 1.0) - (a_lin - 1.0) * cos_w0 - two_sqrt_a_alpha)
        a0 = (a_lin + 1.0) + (a_lin - 1.0) * cos_w0 + two_sqrt_a_alpha
        a1 = -2.0 * ((a_lin - 1.0) + (a_lin + 1.0) * cos_w0)
        a2 = (a_lin + 1.0) + (a_lin - 1.0) * cos_w0 - two_sqrt_a_alpha
    else:
        b0 = a_lin * ((a_lin + 1.0) + (a_lin - 1.0) * cos_w0 + two_sqrt_a_alpha)
        b1 = -2.0 * a_lin * ((a_lin - 1.0) + (a_lin + 1.0) * cos_w0)
        b2 = a_lin * ((a_lin + 1.0) + (a_lin - 1.0) * cos_w0 - two_sqrt_a_alpha)
        a0 = (a_lin + 1.0) - (a_lin - 1.0) * cos_w0 + two_sqrt_a_alpha
        a1 = 2.0 * ((a_lin - 1.0) - (a_lin + 1.0) * cos_w0)
        a2 = (a_lin + 1.0) - (a_lin - 1.0) * cos_w0 - two_sqrt_a_alpha

    return np.array([[b0 / a0, b1 / a0, b2 / a0, 1.0, a1 / a0, a2 / a0]], dtype=np.float64)


def smooth_peak_limiter(
    wav_1d: np.ndarray,
    sr: int = DEFAULT_SAMPLE_RATE,
    ceiling: float = OUTPUT_PEAK_LIMIT,
) -> np.ndarray:
    """
    Bộ giới hạn đỉnh đường bao mượt không méo hài (Zero-Distortion Lookahead Envelope Limiter):
    - Thay thế hoàn toàn phép cắt phi tuyến từng mẫu (`np.tanh` gây méo hài bậc lẻ rè tiếng trên tai nghe).
    - Dùng cửa sổ nhìn trước 12ms (`maximum_filter1d`) kết hợp làm trơn Gaussian 4ms để hạ gain êm ái
      khi gặp nguyên âm lớn, giữ nguyên 100% hình dạng chu kỳ sóng dây thanh (0% méo hài THD).
    """
    wav = np.asarray(wav_1d, dtype=np.float32).squeeze()
    if wav.ndim != 1 or len(wav) == 0:
        return wav

    peak = float(np.max(np.abs(wav)))
    if peak <= ceiling or peak <= 1e-8:
        return wav

    lookahead_n = max(3, int(0.012 * sr))
    smooth_sigma = max(1.5, 0.004 * sr)
    peak_env = maximum_filter1d(np.abs(wav), size=lookahead_n, mode="nearest")
    gain_raw = np.minimum(1.0, float(ceiling) / np.maximum(peak_env, 1e-6)).astype(np.float32)
    gain_smooth = np.minimum(gain_raw, gaussian_filter1d(gain_raw, sigma=smooth_sigma))
    limited = (wav * gain_smooth).astype(np.float32)

    rem_peak = float(np.max(np.abs(limited)))
    if rem_peak > ceiling:
        limited = (limited * (float(ceiling) / (rem_peak + 1e-8))).astype(np.float32)
    return limited


def clean_vocoder_fizz_and_floor(
    wav_1d: np.ndarray,
    sr: int = DEFAULT_SAMPLE_RATE,
    preserve_bright_timbre: bool = False,
) -> np.ndarray:
    """
    Khử triệt để tiếng xì/rè nền trên tai nghe (Headphone Anti-Static & Ultrasonic De-Fizz):
    1. Lọc thông thấp pha không đổi bậc 4 (10,800 Hz ở chế độ Giống mẫu gốc nhất; 9,800 Hz ở chế độ thường):
       loại bỏ nhiễu lượng tử siêu cao tần của bộ giải mã neural mà giữ trọn 100% âm gió/phụ âm tự nhiên.
    2. Lọc phổ êm có điều kiện khi phát hiện nền xì tĩnh thực sự (> -50 dB ở chế độ nguyên bản).
    3. Bộ mở rộng dải động hướng xuống mượt (Smooth Downward Expander): hạ êm các khoảng nghỉ
       giữa từ để nền tai nghe tĩnh lặng mà không bao giờ cụt đuôi phụ âm.
    """
    wav = np.asarray(wav_1d, dtype=np.float32).squeeze()
    if wav.ndim != 1 or len(wav) < int(0.10 * sr):
        return wav

    nyq = 0.5 * float(sr)
    cutoff_cap = 10850.0 if preserve_bright_timbre else 9800.0
    lp_hz = min(cutoff_cap, nyq * (0.91 if preserve_bright_timbre else 0.86))
    if lp_hz > 4000.0 and lp_hz < nyq * 0.96:
        sos_lp = signal.butter(4, lp_hz / nyq, btype="lowpass", output="sos")
        wav = signal.sosfiltfilt(sos_lp, wav).astype(np.float32)

    # Khử xì phổ nhẹ nếu các khung lặng nhất vẫn tồn tại nhiễu tĩnh từ mic mẫu hoặc vocoder
    if len(wav) >= 2048:
        n_fft, hop = 1024, 256
        _, _, zxx = signal.stft(wav, fs=sr, nperseg=n_fft, noverlap=n_fft - hop)
        mag = np.abs(zxx)
        frame_e = np.sqrt(np.mean(mag**2, axis=0))
        active_mask = frame_e > 1e-6
        if int(np.sum(active_mask)) > 10:
            p15_e = float(np.percentile(frame_e[active_mask], 15))
            p85_e = float(np.percentile(frame_e[active_mask], 85))
            noise_floor_db = 20.0 * np.log10(p15_e + 1e-9)
            floor_trigger_db = -49.5 if preserve_bright_timbre else -60.0
            if noise_floor_db > floor_trigger_db and p85_e > p15_e * 2.4:
                quiet_cols = mag[:, active_mask & (frame_e <= p15_e * 1.15)]
                if quiet_cols.shape[1] >= 3:
                    noise_prof = np.median(quiet_cols, axis=1, keepdims=True) * 1.18
                    snr_post = (mag**2) / (noise_prof**2 + 1e-12)
                    # Sàn gain mềm (0.28 ở dải thoại, 0.16 ở dải xì > 4.5 kHz) tránh hoàn toàn tiếng nước
                    freqs = np.fft.rfftfreq(n_fft, d=1.0 / sr)[:, np.newaxis]
                    floor_curve = np.where(freqs > 4500.0, 0.16, 0.28).astype(np.float32)
                    spec_gain = np.clip((snr_post - 0.95) / np.maximum(snr_post, 1e-6), 0.0, 1.0)
                    spec_gain = np.maximum(spec_gain, floor_curve)
                    spec_gain = uniform_filter(spec_gain, size=(3, 5))
                    _, wav_denoised = signal.istft(zxx * spec_gain, fs=sr, nperseg=n_fft, noverlap=n_fft - hop)
                    wav = wav_denoised[: len(wav)].astype(np.float32)

    # Downward Expander mềm trên miền thời gian: triệt tiêu tiếng xì/rè nền ở khoảng nghỉ giữa các chữ
    env_win = max(4, int(0.014 * sr))
    rms_inst = np.sqrt(uniform_filter(wav.astype(np.float64) ** 2, size=env_win, mode="nearest") + 1e-12)
    rms_smooth = gaussian_filter1d(rms_inst, sigma=max(2.0, 0.010 * sr))
    voiced_samples = rms_smooth[rms_smooth > 1e-5]
    if len(voiced_samples) > int(0.05 * sr):
        p90 = float(np.percentile(voiced_samples, 90))
        p12 = float(np.percentile(voiced_samples, 12))
        if p90 > 1e-4:
            gate_thresh = min(p90 * 0.075, max(p12 * 1.85, p90 * 0.030, 10.0 ** (-54.0 / 20.0)))
            ratio_curve = np.clip(rms_smooth / max(gate_thresh, 1e-7), 0.0, 1.0)
            exp_gain = np.where(rms_smooth < gate_thresh, np.maximum(0.08, ratio_curve**1.45), 1.0)
            exp_gain = gaussian_filter1d(exp_gain.astype(np.float32), sigma=max(2.0, 0.012 * sr))
            wav = (wav * exp_gain).astype(np.float32)

    return wav


def measure_integrated_lufs(wav_1d: np.ndarray, sr: int = DEFAULT_SAMPLE_RATE) -> float:
    """
    Đo độ lớn âm lượng tích hợp chuẩn ITU-R BS.1770-4 quy chiếu Dual-Mono (L+R Stereo Tai nghe / YouTube):
    - File thoại Mono khi phát ra tai nghe trái + phải (Dual-Mono) cộng hưởng năng lượng gấp đôi (+3.01 dB).
    - Nhân hệ số 2.0 năng lượng hai kênh giúp chuẩn -16.0 LUFS vừa vặn êm tai nghe, không bị kích quá tải +3 dB.
    """
    wav = np.asarray(wav_1d, dtype=np.float64).squeeze()
    if wav.ndim != 1 or len(wav) < max(32, int(0.04 * sr)):
        return -70.0

    sos_shelf = _biquad_shelf_sos(1681.97, 4.0, 0.7071, sr, kind="high")
    sos_hp = signal.butter(2, min(0.45, 38.135 / (0.5 * sr)), btype="highpass", output="sos")
    sos_k = np.vstack([sos_shelf, sos_hp])
    y = signal.sosfilt(sos_k, wav)

    # Khối chuẩn 400ms chồng lấp 75% (bước 100ms); tự co xuống khung 80ms nếu câu thoại cực ngắn
    block_len = int(0.40 * sr) if len(y) >= int(0.45 * sr) else max(16, int(0.08 * sr))
    step_len = max(8, block_len // 4)
    if len(y) < block_len:
        dual_mono_sq = 2.0 * float(np.mean(y**2))
        return round(float(max(-70.0, -0.691 + 10.0 * np.log10(dual_mono_sq + 1e-12))), 2)

    starts = range(0, len(y) - block_len + 1, step_len)
    block_powers = np.array([2.0 * float(np.mean(y[s : s + block_len] ** 2)) for s in starts], dtype=np.float64)
    if len(block_powers) == 0:
        return -70.0

    block_lufs = -0.691 + 10.0 * np.log10(block_powers + 1e-12)
    abs_mask = block_lufs > -70.0
    if not np.any(abs_mask):
        return -70.0

    rel_thresh_lufs = -0.691 + 10.0 * np.log10(float(np.mean(block_powers[abs_mask])) + 1e-12) - 10.0
    rel_mask = abs_mask & (block_lufs > rel_thresh_lufs)
    gated_powers = block_powers[rel_mask] if np.any(rel_mask) else block_powers[abs_mask]
    integrated = -0.691 + 10.0 * np.log10(float(np.mean(gated_powers)) + 1e-12)
    return float(np.clip(integrated, -70.0, 0.0))


def normalize_loudness_lufs(
    wav_1d: np.ndarray,
    sr: int = DEFAULT_SAMPLE_RATE,
    target_lufs: float = TARGET_LUFS,
) -> np.ndarray:
    """
    Cân bằng độ lớn giọng thoại về chuẩn phát sóng đồng nhất (-16.0 LUFS Dual-Mono cho Tai nghe/YouTube/TikTok)
    kèm bộ giới hạn đường bao mượt không méo hài (`smooth_peak_limiter`) chống rè tiếng tuyệt đối.
    """
    wav = np.asarray(wav_1d, dtype=np.float32).squeeze()
    if wav.ndim != 1 or len(wav) == 0:
        return wav

    cur_lufs = measure_integrated_lufs(wav, sr=sr)
    if cur_lufs <= -65.0:
        return wav

    gain_db = float(np.clip(float(target_lufs) - cur_lufs, -12.0, 12.0))
    out = (wav * (10.0 ** (gain_db / 20.0))).astype(np.float32)
    return smooth_peak_limiter(out, sr=sr, ceiling=OUTPUT_PEAK_LIMIT)


def apply_voice_space_fx(
    wav_1d: np.ndarray,
    sr: int = DEFAULT_SAMPLE_RATE,
    voice_fx: str = "clean",
) -> np.ndarray:
    """
    Áp hiệu ứng Không gian Giọng phòng thu (Studio Voice Space FX):
    - `clean`: Phòng thu gốc trung thực 100%.
    - `broadcast`: Phát thanh ấm (nâng âm ngực 125 Hz, độ nét 5.4 kHz & nén động lực nhẹ 2:1).
    - `mythic`: Vang thần thoại / Cổ trang (mạng phản xạ sảnh đá cắt âm xì >3.9 kHz chống chói kim loại).
    - `telephone`: Bộ đàm / Điện thoại (thông dải 340–3350 Hz + bão hòa hài bậc lẻ nhẹ).
    """
    fx_key = (voice_fx or "clean").strip().lower()
    wav = np.asarray(wav_1d, dtype=np.float32).squeeze()
    if wav.ndim != 1 or len(wav) < int(0.08 * sr) or fx_key not in VOICE_FX_PRESETS or fx_key == "clean":
        return wav

    if fx_key == "broadcast":
        sos_low = _biquad_shelf_sos(125.0, 1.8, 0.71, sr, kind="low")
        sos_air = _biquad_shelf_sos(5400.0, 1.1, 0.71, sr, kind="high")
        y = signal.sosfilt(np.vstack([sos_low, sos_air]), wav.astype(np.float64)).astype(np.float32)
        env = gaussian_filter1d(np.abs(y), sigma=max(2, int(0.030 * sr))) + 1e-6
        active = env[env > 1e-4]
        if len(active) > 10:
            thresh = float(np.percentile(active, 60))
            ratio_gain = np.where(env > thresh, (thresh + 0.52 * (env - thresh)) / env, 1.0)
            y = (y * ratio_gain * 1.06).astype(np.float32)
        return y

    if fx_key == "mythic":
        # Đệm thêm 200ms đuôi lặng để tiếng vang thần thoại tắt dần mượt mà không bị cắt cụt
        tail_pad = np.zeros(int(0.20 * sr), dtype=np.float32)
        dry = np.concatenate([wav, tail_pad])
        wet = np.zeros_like(dry)
        taps_ms = [(29.0, 0.36), (47.0, -0.29), (73.0, 0.24), (109.0, -0.19), (151.0, 0.14), (211.0, -0.10), (277.0, 0.07)]
        for delay_ms, gain in taps_ms:
            d = int(round(delay_ms * 0.001 * sr))
            if 0 < d < len(dry):
                wet[d:] += dry[:-d] * gain
        # Làm ấm buồng vang: lọc bỏ âm trầm ù <140 Hz và âm xì gắt >3900 Hz trên đường Wet
        nyq = 0.5 * sr
        sos_damp = signal.butter(2, [140.0 / nyq, min(0.92, 3900.0 / nyq)], btype="bandpass", output="sos")
        wet_damped = signal.sosfiltfilt(sos_damp, wet).astype(np.float32)
        return (0.93 * dry + 0.20 * wet_damped).astype(np.float32)

    if fx_key == "telephone":
        nyq = 0.5 * sr
        sos_bp = signal.butter(4, [340.0 / nyq, min(0.92, 3250.0 / nyq)], btype="bandpass", output="sos")
        y = signal.sosfiltfilt(sos_bp, wav).astype(np.float32)
        peak = float(np.max(np.abs(y))) + 1e-6
        y_norm = y / peak
        # Màu âm bộ đàm ấm áp, lọc lại cao tần sau nén nhẹ để không gây gai rè trên tai nghe
        y_sat = np.tanh(0.95 * y_norm) / float(np.tanh(0.95))
        sos_post = signal.butter(2, min(0.92, 3400.0 / nyq), btype="lowpass", output="sos")
        y_clean = signal.sosfiltfilt(sos_post, y_sat).astype(np.float32)
        return (y_clean * min(0.82, peak * 1.05)).astype(np.float32)

    return wav


def embed_wav_ai_metadata(wav_bytes: bytes, trace_id: Optional[str] = None) -> bytes:
    """
    Nhúng nhãn Metadata chuẩn `RIFF LIST INFO` vào file `.WAV` theo quy định minh bạch nội dung AI:
    - `ISFT`: `Generated by ChaoStudio AI`
    - `IART`: `ChaoStudio AI Voice Engine`
    - `ICMT`: `AI-Generated Synthetic Voice | Trace: <trace_id>`
    - `ICRD`: Thời điểm xuất bản chuẩn ISO UTC
    """
    if len(wav_bytes) < 44 or wav_bytes[:4] != b"RIFF" or wav_bytes[8:12] != b"WAVE":
        return wav_bytes

    tid = (trace_id or uuid.uuid4().hex[:12]).strip()
    iso_utc = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    fields = [
        (b"ISFT", f"Generated by {BRAND_NAME} AI"),
        (b"IART", f"{BRAND_NAME} AI"),
        (b"ICRD", iso_utc),
        (b"ICMT", f"AI-Generated Synthetic Voice | Generated by {BRAND_NAME} AI | Trace:{tid}"),
    ]

    subchunks = bytearray(b"INFO")
    for tag, val in fields:
        raw_val = val.encode("utf-8") + b"\x00"
        subchunks.extend(tag)
        subchunks.extend(struct.pack("<I", len(raw_val)))
        subchunks.extend(raw_val)
        if len(raw_val) % 2 == 1:
            subchunks.append(0)

    list_chunk = b"LIST" + struct.pack("<I", len(subchunks)) + bytes(subchunks)

    # Chèn chunk `LIST INFO` nằm TRƯỚC chunk `data` để `data` luôn kết thúc ở cuối file:
    # tránh tuyệt đối việc một số trình phát thô đọc lố byte ASCII metadata thành tiếng rè ở đuôi file
    offset = 12
    data_chunk_pos = None
    total_len = len(wav_bytes)
    while offset + 8 <= total_len:
        cid = wav_bytes[offset : offset + 4]
        csz = struct.unpack("<I", wav_bytes[offset + 4 : offset + 8])[0]
        if cid == b"data":
            data_chunk_pos = offset
            break
        offset += 8 + csz + (csz % 2)

    new_riff_size = (total_len - 8) + len(list_chunk)
    if data_chunk_pos is not None:
        return (
            b"RIFF"
            + struct.pack("<I", new_riff_size)
            + wav_bytes[8:data_chunk_pos]
            + list_chunk
            + wav_bytes[data_chunk_pos:]
        )
    return b"RIFF" + struct.pack("<I", new_riff_size) + wav_bytes[8:] + list_chunk


def embed_mp3_ai_metadata(mp3_bytes: bytes, trace_id: Optional[str] = None) -> bytes:
    """
    Nhúng thẻ Metadata chuẩn `ID3v2.3` (`TSSE`, `TENC`, `COMM`) vào đầu file `.MP3`
    ghi nhận rõ nguồn gốc `Generated by ChaoStudio AI` kèm mã phiên truy xuất.
    """
    if not mp3_bytes:
        return mp3_bytes

    audio_stream = mp3_bytes
    if len(audio_stream) >= 10 and audio_stream[:3] == b"ID3":
        old_sz = (
            ((audio_stream[6] & 0x7F) << 21)
            | ((audio_stream[7] & 0x7F) << 14)
            | ((audio_stream[8] & 0x7F) << 7)
            | (audio_stream[9] & 0x7F)
        )
        if 10 + old_sz < len(audio_stream):
            audio_stream = audio_stream[10 + old_sz :]

    tid = (trace_id or uuid.uuid4().hex[:12]).strip()
    iso_utc = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())

    def _text_frame(fid: bytes, text: str) -> bytes:
        payload = b"\x00" + text.encode("ascii", "ignore")
        return fid + struct.pack(">I", len(payload)) + b"\x00\x00" + payload

    comm_text = f"AI-Generated Synthetic Voice | Generated by {BRAND_NAME} AI | Trace:{tid} | {iso_utc}"
    comm_payload = b"\x00eng\x00" + comm_text.encode("ascii", "ignore")
    comm_frame = b"COMM" + struct.pack(">I", len(comm_payload)) + b"\x00\x00" + comm_payload

    frames = (
        _text_frame(b"TSSE", f"Generated by {BRAND_NAME} AI")
        + _text_frame(b"TENC", f"{BRAND_NAME} AI")
        + comm_frame
    )
    sz = len(frames)
    synchsafe_sz = bytes([(sz >> 21) & 0x7F, (sz >> 14) & 0x7F, (sz >> 7) & 0x7F, sz & 0x7F])
    id3_header = b"ID3\x03\x00\x00" + synchsafe_sz
    return id3_header + frames + audio_stream


def encode_audio_bytes(
    wav_1d: np.ndarray,
    sr: int = DEFAULT_SAMPLE_RATE,
    fmt: str = "wav",
    trace_id: Optional[str] = None,
) -> Tuple[bytes, str, str]:
    """
    Mã hóa mảng sóng âm Float32 ra chuỗi byte `.WAV` (16-bit PCM) hoặc `.MP3`
    tự động nhúng kèm nhãn Metadata AI (`Generated by ChaoStudio AI` + Mã phiên).
    Trả về tuple `(audio_bytes, media_type, file_ext)`.
    """
    clean_wav = np.asarray(wav_1d, dtype=np.float32).squeeze()
    if clean_wav.ndim != 1 or len(clean_wav) == 0:
        clean_wav = np.zeros(int(0.1 * sr), dtype=np.float32)

    req_fmt = (fmt or "wav").strip().lower()
    buf = io.BytesIO()
    if req_fmt == "mp3":
        try:
            sf.write(buf, clean_wav, sr, format="MP3")
            raw_mp3 = buf.getvalue()
        except Exception:
            from pydub import AudioSegment

            pcm16 = np.clip(clean_wav * 32767.0, -32768, 32767).astype(np.int16)
            seg = AudioSegment(
                pcm16.tobytes(),
                frame_rate=sr,
                sample_width=2,
                channels=1,
            )
            seg.export(buf, format="mp3", bitrate="192k")
            raw_mp3 = buf.getvalue()
        return embed_mp3_ai_metadata(raw_mp3, trace_id=trace_id), "audio/mpeg", "mp3"

    sf.write(buf, clean_wav, sr, format="WAV", subtype="PCM_16")
    tagged_wav = embed_wav_ai_metadata(buf.getvalue(), trace_id=trace_id)
    return tagged_wav, "audio/wav", "wav"


def write_tagged_wav_file(
    out_path: str,
    wav_1d: np.ndarray,
    sr: int = DEFAULT_SAMPLE_RATE,
    trace_id: Optional[str] = None,
) -> None:
    """Ghi file `.WAV` 16-bit PCM xuống ổ đĩa đã được nhúng sẵn nhãn Metadata AI minh bạch."""
    wav_bytes, _, _ = encode_audio_bytes(wav_1d, sr=sr, fmt="wav", trace_id=trace_id)
    with open(out_path, "wb") as f:
        f.write(wav_bytes)


def synthesize_studio_room_tone(
    num_samples: int,
    sr: int = OUTPUT_SAMPLE_RATE,
    level_dbfs: float = STUDIO_ROOM_TONE_DBFS,
    seed: int = 42,
) -> np.ndarray:
    """
    Tạo nền âm học buồng thu cách âm tự nhiên (Warm Treated Vocal Booth Room-Tone -64 dBFS):
    - Xóa bỏ hoàn toàn các đoạn 'chết số học 0.000000' đặc trưng của file cắt ghép TTS.
    - Tập trung ở dải ấm tự nhiên 55 Hz – 1,450 Hz (cắt sạch > 1.6 kHz) nên êm tuyệt đối trên tai nghe,
      không bao giờ nghe thành tiếng xì/rè mà mang đúng đặc trưng phổ nền của micro phòng thu thật.
    """
    if num_samples <= 0:
        return np.zeros(0, dtype=np.float32)
    rng = np.random.default_rng(int(seed) & 0x7FFFFFFF)
    white = rng.standard_normal(num_samples + 512).astype(np.float32)
    nyq = 0.5 * float(sr)
    lo = min(55.0 / nyq, 0.20)
    hi = min(1450.0 / nyq, 0.45)
    if hi > lo + 0.01:
        sos_warm = signal.butter(2, [lo, hi], btype="bandpass", output="sos")
        ambient = signal.sosfilt(sos_warm, white)[512:].astype(np.float32)
    else:
        ambient = white[512:]

    cur_rms = float(np.sqrt(np.mean(ambient**2))) + 1e-12
    target_rms = float(10.0 ** (float(level_dbfs) / 20.0))
    ambient = (ambient * (target_rms / cur_rms)).astype(np.float32)

    fade_n = min(int(0.012 * sr), num_samples // 4)
    if fade_n > 2:
        ramp = 0.5 * (1.0 - np.cos(np.linspace(0.0, np.pi, fade_n, dtype=np.float32)))
        ambient[:fade_n] *= ramp
        ambient[-fade_n:] *= ramp[::-1]
    return ambient


def synthesize_natural_inhale(
    duration_sec: float = 0.145,
    sr: int = DEFAULT_SAMPLE_RATE,
    target_rms: float = 0.08,
    seed: int = 42,
) -> np.ndarray:
    """
    Tổng hợp tiếng lấy hơi nhẹ tự nhiên của phát thanh viên phòng thu trước câu dài (-25.5 dB dưới mức thoại):
    - Đi qua cộng hưởng vòm miệng mềm (F1 ~ 490 Hz, F2 ~ 1480 Hz, F3 ~ 2580 Hz, cắt sạch > 3800 Hz).
    - Tạo nhịp thở sống động như người thật đọc thuyết minh / podcast mà không gây tiếng rít.
    """
    dur = float(np.clip(duration_sec, 0.10, 0.22))
    n = max(64, int(round(dur * sr)))
    rng = np.random.default_rng(int(seed) & 0x7FFFFFFF)
    air = rng.standard_normal(n + 256).astype(np.float32)
    nyq = 0.5 * float(sr)

    sos1 = signal.butter(2, [360.0 / nyq, min(0.88, 660.0 / nyq)], btype="bandpass", output="sos")
    sos2 = signal.butter(2, [1180.0 / nyq, min(0.90, 1850.0 / nyq)], btype="bandpass", output="sos")
    sos3 = signal.butter(2, [2200.0 / nyq, min(0.92, 3150.0 / nyq)], btype="bandpass", output="sos")
    shaped = (
        signal.sosfilt(sos1, air)[256:] * 0.52
        + signal.sosfilt(sos2, air)[256:] * 0.68
        + signal.sosfilt(sos3, air)[256:] * 0.24
    ).astype(np.float32)

    t = np.linspace(0.0, 1.0, n, dtype=np.float32)
    env = np.exp(-((t - 0.54) / 0.26) ** 2) * (np.maximum(0.0, np.sin(np.pi * t)) ** 0.85)
    breath = (shaped * env).astype(np.float32)
    cur_rms = float(np.sqrt(np.mean(breath**2))) + 1e-9
    desired_rms = max(0.0022, min(0.012, float(target_rms) * 0.054))
    breath = (breath * (desired_rms / cur_rms)).astype(np.float32)

    fn = min(int(0.018 * sr), n // 3)
    if fn > 2:
        breath[:fn] *= 0.5 * (1.0 - np.cos(np.linspace(0.0, np.pi, fn, dtype=np.float32)))
        breath[-fn:] *= 0.5 * (1.0 + np.cos(np.linspace(0.0, np.pi, fn, dtype=np.float32)))
    return breath


def _first_order_allpass_sos(fc_hz: float, sr: int) -> np.ndarray:
    """Bộ lọc All-Pass bậc 1 giữ nguyên 100% biên độ (0 dB mọi tần số), tạo độ tán sắc pha tự nhiên của màng Mic."""
    w0 = np.tan(np.pi * float(np.clip(fc_hz, 40.0, 0.42 * sr)) / float(sr))
    c = (w0 - 1.0) / (w0 + 1.0)
    return np.array([[c, 1.0, 0.0, 1.0, c, 0.0]], dtype=np.float64)


def humanize_studio_broadcast_48k(
    wav_1d: np.ndarray,
    sr_in: int = DEFAULT_SAMPLE_RATE,
    sr_out: int = OUTPUT_SAMPLE_RATE,
    seed: int = 42,
) -> Tuple[np.ndarray, int]:
    """
    Thuật toán Tự nhiên hóa Âm học Phòng thu 48,000 Hz (Studio Condenser Organic Humanization):
    1. Phá vỡ lưới chu kỳ cứng của bộ giải mã neural bằng dao động sinh lý vi mô dây thanh quản
       (Aperiodic Vocal Micro-Jitter ±0.095ms ~ ±3.1 cents & Subglottal Micro-Shimmer ±2.3%) chỉ trên nguyên âm.
    2. Nâng tần số lấy mẫu tuyến tính pha từ 24,000 Hz lên chuẩn Video/YouTube/CapCut 48,000 Hz.
    3. Tái tạo hài âm không khí tự nhiên (9.4 – 15.6 kHz, -26 dB đóng cổng theo nguyên âm) xóa vách cắt cụt 12 kHz.
    4. Tán sắc pha màng Micro tụ điện (Dual All-Pass Dispersion 285 Hz & 1680 Hz) + Preamp ấm ngực 130 Hz.
    """
    wav = np.asarray(wav_1d, dtype=np.float32).squeeze()
    if wav.ndim != 1 or len(wav) == 0:
        return np.zeros(int(0.1 * sr_out), dtype=np.float32), sr_out

    rng = np.random.default_rng(int(seed) & 0x7FFFFFFF)
    n_in = len(wav)

    # Bước 1: Vi dao động dây thanh sinh lý (Micro-Jitter + Micro-Shimmer bảo toàn tuyệt đối Formant & phụ âm)
    if n_in >= int(0.14 * sr_in):
        t_in = np.arange(n_in, dtype=np.float64) / float(sr_in)
        p1, p2, p3 = rng.uniform(0.0, 2.0 * np.pi, size=3)
        f1 = float(rng.uniform(0.85, 1.12))
        f2 = float(rng.uniform(2.05, 2.45))
        f3 = float(rng.uniform(3.65, 4.25))
        organic_lfo = (
            0.52 * np.sin(2.0 * np.pi * f1 * t_in + p1)
            + 0.31 * np.sin(2.0 * np.pi * f2 * t_in + p2)
            + 0.17 * np.sin(2.0 * np.pi * f3 * t_in + p3)
        )
        shimmer_lfo = (
            0.64 * np.sin(2.0 * np.pi * (f1 * 1.37) * t_in + p2)
            + 0.36 * np.sin(2.0 * np.pi * (f2 * 1.19) * t_in + p3)
        )

        env_in = gaussian_filter1d(np.abs(wav).astype(np.float64), sigma=max(2, int(0.016 * sr_in)))
        active_env = env_in[env_in > 1e-5]
        if len(active_env) > 16:
            p80 = float(np.percentile(active_env, 80)) + 1e-8
            voiced_gate = np.clip((env_in - p80 * 0.20) / (p80 * 0.55), 0.0, 1.0)
            max_jitter_samples = 0.000095 * float(sr_in)
            base_idx = np.arange(n_in, dtype=np.float64)
            warped_idx = np.clip(base_idx + organic_lfo * max_jitter_samples * voiced_gate, 0.0, float(n_in - 1))
            warped = np.interp(warped_idx, base_idx, wav.astype(np.float64))
            wav = (warped * (1.0 + 0.023 * shimmer_lfo * voiced_gate)).astype(np.float32)

    # Bước 2: Nâng tần số lấy mẫu Polyphase sạch pha lên 48,000 Hz
    if sr_out != sr_in:
        g = math.gcd(int(sr_out), int(sr_in))
        up = int(sr_out) // g
        down = int(sr_in) // g
        wav_out = signal.resample_poly(wav, up=up, down=down).astype(np.float32)
    else:
        wav_out = wav.copy()

    # Bước 3: Tái tạo hài âm không khí tự nhiên (9.4 kHz – 15.6 kHz) xóa vách cắt cụt 12 kHz của TTS 24kHz
    if sr_out >= 44100 and len(wav_out) >= int(0.12 * sr_out):
        nyq_out = 0.5 * float(sr_out)
        sos_drv = signal.butter(2, [4500.0 / nyq_out, min(0.85, 7700.0 / nyq_out)], btype="bandpass", output="sos")
        drv = signal.sosfiltfilt(sos_drv, wav_out).astype(np.float32)
        drv_peak = float(np.max(np.abs(drv))) + 1e-7
        if drv_peak > 1e-4:
            drv_n = drv / drv_peak
            excited = (0.38 * (drv_n * drv_n) + 0.14 * np.abs(drv_n) * drv_n) * drv_peak
            hi_air = min(15600.0, nyq_out * 0.72)
            if hi_air > 9800.0:
                sos_air_bp = signal.butter(3, [9400.0 / nyq_out, hi_air / nyq_out], btype="bandpass", output="sos")
                air_band = signal.sosfiltfilt(sos_air_bp, excited).astype(np.float32)
                air_rms = float(np.sqrt(np.mean(air_band**2))) + 1e-9
                drv_rms = float(np.sqrt(np.mean(drv**2))) + 1e-9
                air_scaled = air_band * min(4.5, (drv_rms * 0.22) / air_rms)
                env_48 = gaussian_filter1d(np.abs(wav_out), sigma=max(4, int(0.012 * sr_out)))
                p85_48 = float(np.percentile(env_48[env_48 > 1e-5], 85)) if np.any(env_48 > 1e-5) else 0.0
                if p85_48 > 1e-4:
                    air_gate = np.clip((env_48 - p85_48 * 0.16) / (p85_48 * 0.48), 0.0, 1.0)
                    wav_out = (wav_out + air_scaled * air_gate).astype(np.float32)

    # Bước 4: Tán sắc pha màng Micro tụ điện (All-Pass Dispersion) + độ ấm Preamp 130 Hz
    if len(wav_out) >= int(0.10 * sr_out):
        ap1 = _first_order_allpass_sos(285.0, sr_out)
        ap2 = _first_order_allpass_sos(1680.0, sr_out)
        warm_low = _biquad_shelf_sos(130.0, 0.65, 0.707, sr_out, kind="low")
        chain = np.vstack([ap1, ap2, warm_low])
        wav_out = signal.sosfilt(chain, wav_out.astype(np.float64)).astype(np.float32)

    return wav_out, sr_out


def postprocess_generated_audio(
    audio_1d: np.ndarray,
    sr: int = DEFAULT_SAMPLE_RATE,
    reference_wav: Optional[np.ndarray] = None,
    timbre_match: bool = True,
    preserve_lead_pause: bool = False,
    preserve_trail_pause: bool = False,
    normalize_lufs: bool = True,
    target_lufs: float = TARGET_LUFS,
    voice_fx: str = "clean",
    output_sr: int = OUTPUT_SAMPLE_RATE,
    humanize: bool = True,
    pure_clone: bool = False,
    seed: int = 42,
) -> np.ndarray:
    """
    Hậu xử lý âm thanh đầu ra 48,000 Hz hỗ trợ 2 chế độ:
    - `pure_clone=True` (Giống mẫu gốc nhất — Mặc định): Nâng tần số lấy mẫu Polyphase tuyến tính pha 100%
      nguyên bản (0% bẻ cao độ Jitter/Shimmer, 0% méo hài kích âm cao, 0% nhuộm màu EQ/All-Pass), giữ trọn vẹn
      danh tính và màu giọng thật của người nói gốc.
    - `pure_clone=False` (Diễn cảm linh hoạt): Bổ sung vi dao động sinh lý, tái tạo dải Air & tán sắc pha Mic.
    """
    wav = np.asarray(audio_1d, dtype=np.float32).squeeze()
    final_sr = int(output_sr) if (humanize or pure_clone) else int(sr)
    if wav.ndim != 1 or len(wav) == 0:
        return np.zeros(int(0.2 * final_sr), dtype=np.float32)

    if not np.all(np.isfinite(wav)):
        wav = np.nan_to_num(wav, nan=0.0, posinf=0.0, neginf=0.0)

    if len(wav) > int(0.15 * sr):
        sos = signal.butter(2, OUT_HIGHPASS_HZ / (0.5 * sr), btype="highpass", output="sos")
        wav = signal.sosfiltfilt(sos, wav - np.mean(wav)).astype(np.float32)

    # Khử nhiễu lượng tử siêu cao tần của vocoder nhưng bảo toàn 100% độ sáng giọng gốc khi `pure_clone=True`
    wav = clean_vocoder_fizz_and_floor(wav, sr=sr, preserve_bright_timbre=pure_clone)

    if timbre_match and (not pure_clone) and reference_wav is not None:
        wav = match_reference_timbre(wav, reference_wav=reference_wav, sr=sr, max_boost_cut_db=2.5)

    win = max(1, int(0.012 * sr))
    n_win = len(wav) // win
    if n_win > 6 and not (preserve_lead_pause and preserve_trail_pause):
        frms = np.sqrt(np.mean(wav[: n_win * win].reshape(n_win, win) ** 2, axis=1))
        p90 = float(np.percentile(frms, 90))
        gate_thresh = max(p90 * 0.040, 10 ** (-52.0 / 20.0))
        voiced = np.where(frms > gate_thresh)[0]
        if len(voiced) > 0:
            s_idx = 0 if preserve_lead_pause else max(0, int(voiced[0]) - 2) * win
            e_idx = len(wav) if preserve_trail_pause else min(len(wav), (int(voiced[-1]) + 3) * win)
            wav = wav[s_idx:e_idx]

    if voice_fx and voice_fx != "clean":
        wav = apply_voice_space_fx(wav, sr=sr, voice_fx=voice_fx)

    if pure_clone:
        if final_sr != sr:
            g = math.gcd(int(final_sr), int(sr))
            wav = signal.resample_poly(wav, up=int(final_sr) // g, down=int(sr) // g).astype(np.float32)
        cur_sr = final_sr
    elif humanize:
        wav, cur_sr = humanize_studio_broadcast_48k(wav, sr_in=sr, sr_out=final_sr, seed=seed)
    else:
        cur_sr = sr

    if normalize_lufs:
        wav = normalize_loudness_lufs(wav, sr=cur_sr, target_lufs=target_lufs)
    else:
        rms = float(np.sqrt(np.mean(wav**2))) if len(wav) > 0 else 0.0
        if 1e-4 < rms < 0.085:
            wav = wav * min(2.0, 0.095 / rms)
        wav = smooth_peak_limiter(wav, sr=cur_sr, ceiling=OUTPUT_PEAK_LIMIT)

    fade_in_n = min(int(0.014 * cur_sr), len(wav) // 6)
    fade_out_n = min(int(0.028 * cur_sr), len(wav) // 6)
    if fade_in_n > 0 and not preserve_lead_pause:
        wav[:fade_in_n] *= 0.5 * (1.0 - np.cos(np.linspace(0, np.pi, fade_in_n, dtype=np.float32)))
    if fade_out_n > 0 and not preserve_trail_pause:
        wav[-fade_out_n:] *= 0.5 * (1.0 + np.cos(np.linspace(0, np.pi, fade_out_n, dtype=np.float32)))

    pad_head = np.zeros(int(0.055 * cur_sr), dtype=np.float32)
    pad_tail = np.zeros(int(0.065 * cur_sr), dtype=np.float32)
    out_wav = np.concatenate([pad_head, wav, pad_tail])

    # Phủ nền tĩnh êm (-68 dBFS khi pure_clone, -64 dBFS khi humanize) để tránh cổng câm số học 0.0000
    if (humanize or pure_clone) and len(out_wav) > 64:
        room_db = -68.5 if pure_clone else STUDIO_ROOM_TONE_DBFS
        room = synthesize_studio_room_tone(
            len(out_wav), sr=cur_sr, level_dbfs=room_db, seed=seed + 101
        )
        out_wav = smooth_peak_limiter((out_wav + room).astype(np.float32), sr=cur_sr, ceiling=OUTPUT_PEAK_LIMIT)

    return out_wav


# ==============================================================================
# TẦNG DIỄN XUẤT CẢM XÚC BẢO TOÀN FORMANT & HIỆU ỨNG SỤT SỊT / NGHẸN GIỌNG
# ==============================================================================


def trim_clause_edges(
    wav_1d: np.ndarray,
    sr: int = DEFAULT_SAMPLE_RATE,
    expected_max_sec: Optional[float] = None,
) -> np.ndarray:
    """
    Bộ lọc Đảo Tiếng Nói Chính & Diệt Tạp Âm / Ảo Giác Đuôi Câu (Connected Speech Island & Tail Hallucination Guard):
    1. Phân tích năng lượng trên dải tần thoại thực (135 Hz – 4,800 Hz) theo khung 10ms.
    2. Nhóm các âm tiết thành các 'đảo âm thanh' (nối qua khoảng ngắt phụ âm < 80ms để bảo vệ trọn vẹn
       phụ âm đầu Tiếng Việt như 'Ch', 'Kh', 'Th', 'Ph', 'S', 'Tr').
    3. Tự động phát hiện và CẮT BỎ HOÀN TOÀN các đảo tạp âm mồi ở đầu câu hoặc đảo ảo giác dư thừa
       tách rời sau khoảng nghỉ dài ở cuối câu.
    4. Thu gọn mượt các khoảng nghỉ chết giữa câu (> 330ms) bằng Raised-Cosine Cross-fade 16ms.
    """
    wav = np.asarray(wav_1d, dtype=np.float32).squeeze()
    if wav.ndim != 1 or len(wav) == 0:
        return np.zeros(int(0.05 * sr), dtype=np.float32)
    if not np.all(np.isfinite(wav)):
        wav = np.nan_to_num(wav, nan=0.0, posinf=0.0, neginf=0.0)

    win = max(1, int(0.010 * sr))  # Khung 10ms độ phân giải cao
    n_win = len(wav) // win
    if n_win > 6:
        nyq = 0.5 * float(sr)
        if len(wav) > 512 and nyq > 5200.0:
            sos_sp = signal.butter(2, [135.0 / nyq, 4800.0 / nyq], btype="bandpass", output="sos")
            band_wav = signal.sosfiltfilt(sos_sp, wav - float(np.mean(wav))).astype(np.float32)
        else:
            band_wav = wav

        frms = np.sqrt(np.mean(band_wav[: n_win * win].reshape(n_win, win) ** 2, axis=1))
        active_vals = frms[frms > 1e-5]
        p90 = float(np.percentile(active_vals, 90)) if len(active_vals) > 0 else float(np.percentile(frms, 90))
        if p90 > 1e-5:
            thresh = max(p90 * 0.055, 10.0 ** (-49.0 / 20.0))
            raw_active = frms > thresh
            idx_active = np.where(raw_active)[0]

            if len(idx_active) > 0:
                # Gom thành các đảo tiếng nói (nối các khe phụ âm tắt <= 8 khung = 80ms)
                islands: List[List[int]] = [[int(idx_active[0]), int(idx_active[0]) + 1]]
                for f_i in idx_active[1:]:
                    fi = int(f_i)
                    if fi - islands[-1][1] <= 8:
                        islands[-1][1] = fi + 1
                    else:
                        islands.append([fi, fi + 1])

                # Lọc bỏ các gai xung nhiễu cực ngắn (< 30ms) nếu có nhiều hơn 1 đảo
                if len(islands) > 1:
                    filtered_isl = [isl for isl in islands if (isl[1] - isl[0]) >= 3]
                    if filtered_isl:
                        islands = filtered_isl

                # Cắt bỏ đảo tạp âm mồi ở ĐẦU câu (tách rời >= 110ms trước thân thoại chính và biên độ yếu hơn rõ rệt)
                while len(islands) >= 2:
                    head_s, head_e = islands[0]
                    next_s, _ = islands[1]
                    gap_ms = (next_s - head_e) * 10.0
                    head_dur_s = (head_e - head_s) * 0.010
                    head_peak = float(np.max(frms[head_s:head_e]))
                    head_mean = float(np.mean(frms[head_s:head_e]))
                    rest_peak = float(np.max(frms[next_s : islands[-1][1]]))
                    is_detached_pre_noise = (
                        gap_ms >= 110.0
                        and head_dur_s <= 0.55
                        and (head_peak < rest_peak * 0.48 or head_mean < p90 * 0.30)
                    )
                    if is_detached_pre_noise:
                        islands.pop(0)
                    else:
                        break

                # Cắt bỏ đảo tạp âm thừa hoặc câu ảo giác tự bịa ở CUỐI câu:
                # - Đảo tạp âm nhỏ: tách rời >= 130ms sau từ cuối và năng lượng nhỏ.
                # - Đảo ảo giác sau khi đã đọc xong câu (VD: câu phụ tự bịa sau khoảng lặng >= 300ms khi thời lượng trước đó đã đủ).
                while len(islands) >= 2:
                    tail_s, tail_e = islands[-1]
                    _, prev_e = islands[-2]
                    gap_ms = (tail_s - prev_e) * 10.0
                    tail_dur_s = (tail_e - tail_s) * 0.010
                    body_dur_s = (prev_e - islands[0][0]) * 0.010
                    tail_peak = float(np.max(frms[tail_s:tail_e]))
                    core_peak = float(np.max(frms[islands[0][0] : prev_e]))
                    is_weak_tail_artifact = (
                        gap_ms >= 130.0 and tail_dur_s <= 0.48 and tail_peak < core_peak * 0.40
                    )
                    is_detached_post_sentence_hallucination = (
                        expected_max_sec is not None
                        and gap_ms >= 300.0
                        and body_dur_s >= max(0.45, expected_max_sec * 0.62)
                        and ((tail_e - islands[0][0]) * 0.010) > expected_max_sec * 0.92
                    )
                    if is_weak_tail_artifact or is_detached_post_sentence_hallucination:
                        islands.pop()
                    else:
                        break

                first_f = max(0, islands[0][0] - 2)  # Giữ 20ms mở phụ âm đầu sạch
                last_f = min(n_win, islands[-1][1] + 4)  # Giữ 40ms ngân âm cuối tự nhiên

                # Tái tạo mặt nạ speech trong vùng [first_f, last_f] và thu gọn khoảng lặng chết > 330ms
                clean_mask = np.zeros(n_win, dtype=bool)
                for s_i, e_i in islands:
                    clean_mask[s_i:e_i] = True

                max_mid_frames = 33
                segments: List[np.ndarray] = []
                seg_start = first_f
                i = first_f
                while i < last_f:
                    if clean_mask[i]:
                        i += 1
                    else:
                        j = i
                        while j < last_f and not clean_mask[j]:
                            j += 1
                        if (j - i) > max_mid_frames:
                            half_keep = 9  # Giữ tổng cộng ~180ms nghỉ tự nhiên
                            segments.append(wav[seg_start * win : (i + half_keep) * win])
                            seg_start = max(first_f, j - half_keep)
                        i = j
                if seg_start < last_f:
                    seq_end = len(wav) if last_f >= n_win else last_f * win
                    segments.append(wav[seg_start * win : seq_end])
                if len(segments) > 1:
                    wav = _crossfade_concat(segments, crossfade_samples=int(0.016 * sr))
                elif len(segments) == 1:
                    wav = segments[0]

    fade_n = min(int(0.014 * sr), len(wav) // 4)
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
    elif emotion == "excited":
        # Hào hứng / Phấn khích: Bật nhanh năng lượng đầu câu và nâng đường bao linh hoạt (+10%)
        arc = 1.0 + 0.09 * np.sin(np.linspace(0.12, np.pi * 0.92, n, dtype=np.float32))
        fast_env = gaussian_filter1d(np.abs(wav), sigma=max(1, int(0.007 * sr)))
        slow_env = gaussian_filter1d(np.abs(wav), sigma=max(2, int(0.050 * sr))) + 1e-6
        punch = np.clip((fast_env - slow_env) / slow_env, 0.0, 0.28)
        wav = wav * arc * (1.0 + 0.26 * punch)
    elif emotion == "gentle":
        # Nhẹ nhàng: Vào âm êm mượt (soft attack 90ms) và hạ mềm mại cuối câu (-1.4 dB)
        head_n = min(int(0.09 * sr), n // 4)
        tail_n = min(int(0.20 * sr), n // 3)
        if head_n > 10:
            wav[:head_n] *= np.linspace(0.90, 1.0, head_n, dtype=np.float32)
        if tail_n > 10:
            wav[-tail_n:] *= np.linspace(1.0, 0.85, tail_n, dtype=np.float32)
    elif emotion == "emotional":
        # Xúc động: Đường bao nhấn sâu giữa hơi thở và buông lắng đọng cuối câu
        swell = 0.97 + 0.07 * np.sin(np.linspace(0.0, np.pi, n, dtype=np.float32))
        wav = wav * swell
        tail_n = min(int(0.24 * sr), n // 2)
        if tail_n > 10:
            wav[-tail_n:] *= np.linspace(1.0, 0.80, tail_n, dtype=np.float32)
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


def time_stretch_speech_wsola(
    wav_1d: np.ndarray,
    sr: int = DEFAULT_SAMPLE_RATE,
    rate: float = 1.0,
) -> np.ndarray:
    """
    Co giãn thời lượng câu thoại bảo toàn 100% cao độ & âm sắc (WSOLA - Waveform Similarity Overlap-Add)
    phục vụ căn khớp chính xác khung giờ phụ đề `.SRT` mà không gây méo pha kim loại.
    - `rate > 1.0`: Thu ngắn thời gian (đọc nhanh hơn nhưng không bị cao giọng).
    - `rate < 1.0`: Kéo giãn nhẹ thời gian (đọc chậm hơn nhưng không bị trầm giọng).
    """
    wav = np.asarray(wav_1d, dtype=np.float32).squeeze()
    clamped_rate = float(np.clip(rate, 0.75, 1.45))
    if wav.ndim != 1 or len(wav) < int(0.12 * sr) or abs(clamped_rate - 1.0) < 0.025:
        return wav

    win_len = max(64, (int(0.028 * sr) // 2) * 2)  # Khung 28ms chẵn
    hop_s = win_len // 2
    hop_a = hop_s * clamped_rate
    tol = max(8, int(0.008 * sr))  # Tìm điểm đồng pha dây thanh trong ±8ms

    n_in = len(wav)
    est_out_len = max(win_len + hop_s, int(round(n_in / clamped_rate)))
    window = np.hanning(win_len).astype(np.float32)

    out = np.zeros(est_out_len + win_len * 2, dtype=np.float32)
    norm = np.zeros_like(out)

    # Khung đầu tiên
    out[:win_len] += wav[:win_len] * window
    norm[:win_len] += window
    prev_a = 0
    p_s = hop_s
    step_idx = 1

    while p_s + win_len < len(out):
        target_a = int(round(step_idx * hop_a))
        if target_a + win_len >= n_in:
            break

        natural_next = prev_a + hop_s
        if natural_next + hop_s < n_in:
            ref_tail = wav[natural_next : natural_next + hop_s]
            ref_energy = float(np.dot(ref_tail, ref_tail))
            s_min = max(0, target_a - tol)
            s_max = min(n_in - win_len, target_a + tol)

            if ref_energy > 1e-6 and s_max > s_min:
                best_a = target_a
                best_corr = -1e18
                # Quét bước 2 mẫu để đạt tốc độ xử lý < 1.5ms cho toàn bộ câu thoại
                for cand in range(s_min, s_max + 1, 2):
                    cand_head = wav[cand : cand + hop_s]
                    corr = float(np.dot(ref_tail, cand_head))
                    if corr > best_corr:
                        best_corr = corr
                        best_a = cand
            else:
                best_a = target_a
        else:
            best_a = target_a

        out[p_s : p_s + win_len] += wav[best_a : best_a + win_len] * window
        norm[p_s : p_s + win_len] += window
        prev_a = best_a
        p_s += hop_s
        step_idx += 1

    valid_len = min(len(out), p_s + hop_s)
    out = out[:valid_len]
    norm = norm[:valid_len]
    # Chuẩn hóa an toàn tránh chia cho rìa cửa sổ Hanning quá nhỏ gây gai biên độ ở 2 đầu câu .SRT
    out = (out / np.maximum(norm, 0.12)).astype(np.float32)
    fade_n = min(int(0.012 * sr), len(out) // 4)
    if fade_n > 1:
        out[:fade_n] *= 0.5 * (1.0 - np.cos(np.linspace(0, np.pi, fade_n, dtype=np.float32)))
        out[-fade_n:] *= 0.5 * (1.0 + np.cos(np.linspace(0, np.pi, fade_n, dtype=np.float32)))
    return smooth_peak_limiter(out, sr=sr, ceiling=OUTPUT_PEAK_LIMIT)


def _estimate_median_f0_autocorr(wav_1d: np.ndarray, sr: int) -> float:
    """Ước lượng cao độ trung vị F0 (75 Hz – 360 Hz) trên các khung hữu thanh phục vụ pha trộn giọng."""
    frame_len = int(0.036 * sr)
    hop_len = int(0.018 * sr)
    if len(wav_1d) < frame_len * 2:
        return 155.0
    min_lag = max(4, int(sr / 360.0))
    max_lag = min(frame_len - 4, int(sr / 75.0))
    if max_lag <= min_lag:
        return 155.0

    f0_list: List[float] = []
    win = np.hanning(frame_len).astype(np.float32)
    rms_all = float(np.sqrt(np.mean(wav_1d**2))) + 1e-8
    for start in range(0, len(wav_1d) - frame_len, hop_len):
        frm = wav_1d[start : start + frame_len]
        if float(np.sqrt(np.mean(frm**2))) < rms_all * 0.45:
            continue
        x = (frm - float(np.mean(frm))) * win
        corr = np.correlate(x, x, mode="full")[frame_len - 1 :]
        if corr[0] <= 1e-7:
            continue
        seg = corr[min_lag:max_lag]
        peak_idx = int(np.argmax(seg)) + min_lag
        if corr[peak_idx] > 0.28 * corr[0]:
            f0_list.append(float(sr) / float(peak_idx))
    return float(np.median(f0_list)) if f0_list else 155.0


def blend_two_voice_timbres(
    wav_a: np.ndarray,
    wav_b: np.ndarray,
    sr: int = DEFAULT_SAMPLE_RATE,
    ratio_b: float = 0.45,
    pitch_semitones: float = 0.0,
) -> Tuple[np.ndarray, str]:
    """
    Đúc giọng nhân vật độc quyền mới từ 2 mẫu giọng (`Voice Blender` — Timbre Envelope & Formant Morphing):
    1. Chọn mẫu giọng có tỷ trọng lớn hơn làm sóng mang phát âm đơn (tránh tuyệt đối hiện tượng 2 người nói đè nhau),
       đồng thời trả về nhãn `'a'` hoặc `'b'` để giữ khớp 100% lời mẫu tham chiếu (`ref_transcript`).
    2. Trích xuất đường bao âm sắc Formant vòm họng (STFT Log-Spectral Envelope làm mượt Gaussian) của cả 2 giọng
       trên các khung hữu thanh và nội suy theo tỷ lệ pha `ratio_b`.
    3. Nội suy cao độ tự nhiên giữa 2 giọng kết hợp thanh trượt `pitch_semitones` (-3.5 .. +3.5 bán âm),
       bù tốc độ bằng thuật toán đồng pha `WSOLA` để giữ nhịp nói tự nhiên 100%.
    """
    clean_a = clean_and_trim_reference(np.asarray(wav_a, dtype=np.float32).squeeze(), sr=sr, apply_denoise=True)
    clean_b = clean_and_trim_reference(np.asarray(wav_b, dtype=np.float32).squeeze(), sr=sr, apply_denoise=True)

    r_b = float(np.clip(ratio_b, 0.0, 1.0))
    if r_b <= 0.5:
        carrier, donor = clean_a, clean_b
        morph_w = r_b
        carrier_key = "a"
    else:
        carrier, donor = clean_b, clean_a
        morph_w = 1.0 - r_b
        carrier_key = "b"

    out = carrier.copy()
    n_fft = 1024
    hop = n_fft // 4

    # 1. Nội suy đường bao cộng hưởng âm sắc (Spectral Formant Envelope Transfer)
    if len(carrier) >= n_fft * 2 and len(donor) >= n_fft * 2 and morph_w > 0.02:
        freqs, _, z_car = signal.stft(carrier, fs=sr, nperseg=n_fft, noverlap=n_fft - hop)
        _, _, z_don = signal.stft(donor, fs=sr, nperseg=n_fft, noverlap=n_fft - hop)

        mag_car = np.abs(z_car) + 1e-7
        mag_don = np.abs(z_don) + 1e-7

        e_car = np.mean(mag_car, axis=0)
        e_don = np.mean(mag_don, axis=0)
        v_car = mag_car[:, e_car >= np.percentile(e_car, 35)]
        v_don = mag_don[:, e_don >= np.percentile(e_don, 35)]
        if v_car.shape[1] == 0:
            v_car = mag_car
        if v_don.shape[1] == 0:
            v_don = mag_don

        env_car_db = gaussian_filter1d(20.0 * np.log10(np.mean(v_car, axis=1) + 1e-7), sigma=3.5)
        env_don_db = gaussian_filter1d(20.0 * np.log10(np.mean(v_don, axis=1) + 1e-7), sigma=3.5)
        env_car_db -= float(np.mean(env_car_db))
        env_don_db -= float(np.mean(env_don_db))

        delta_db = np.clip((env_don_db - env_car_db) * (morph_w * 1.22), -10.5, 10.5)
        # Giảm dần về 0 dB ở rìa hạ âm (< 75 Hz) và siêu cao (> 8800 Hz) để tiếng hơi thở tự nhiên
        band_weight = np.ones_like(freqs, dtype=np.float32)
        band_weight[freqs < 75.0] = np.clip(freqs[freqs < 75.0] / 75.0, 0.0, 1.0)
        high_mask = freqs > 7500.0
        if np.any(high_mask):
            band_weight[high_mask] = np.clip(1.0 - (freqs[high_mask] - 7500.0) / 3500.0, 0.15, 1.0)

        gain_lin = (10.0 ** ((delta_db * band_weight) / 20.0)).astype(np.float32)[:, None]
        _, morphed = signal.istft(z_car * gain_lin, fs=sr, nperseg=n_fft, noverlap=n_fft - hop)
        out = morphed[: len(carrier)].astype(np.float32)

    # 2. Nội suy cao độ F0 tự nhiên + Thanh chỉnh Độ Trầm / Sáng (`pitch_semitones`) bảo toàn tốc độ nói bằng WSOLA
    f0_car = _estimate_median_f0_autocorr(carrier, sr)
    f0_don = _estimate_median_f0_autocorr(donor, sr)
    auto_semi = float(np.clip(12.0 * np.log2(max(75.0, f0_don) / max(75.0, f0_car)) * (morph_w * 0.42), -2.2, 2.2))
    total_semi = float(np.clip(auto_semi + float(pitch_semitones or 0.0), -4.2, 4.2))

    if abs(total_semi) >= 0.14 and len(out) > int(0.35 * sr):
        pitch_factor = float(2.0 ** (total_semi / 12.0))
        # Resample bằng phân số nguyên tối ưu rồi bù lại đúng thời lượng gốc qua WSOLA
        up = 1000
        down = max(500, min(2000, int(round(1000.0 * pitch_factor))))
        resampled = signal.resample_poly(out, up=up, down=down).astype(np.float32)
        stretch_rate = float(len(resampled)) / float(len(out))
        out = time_stretch_speech_wsola(resampled, sr=sr, rate=stretch_rate)

    cur_rms = float(np.sqrt(np.mean(out**2))) + 1e-8
    target_rms = 0.115
    out = (out * (target_rms / cur_rms)).astype(np.float32)
    out = smooth_peak_limiter(out, sr=sr, ceiling=0.90)
    return np.nan_to_num(out, nan=0.0, posinf=0.0, neginf=0.0).astype(np.float32), carrier_key


def shift_pitch_preserve_formants(
    wav_1d: np.ndarray,
    sr: int = DEFAULT_SAMPLE_RATE,
    semitones: float = 0.0,
) -> np.ndarray:
    """
    Dịch cao độ dây thanh F0 (`-3.5 .. +3.5` bán âm) BẢO TOÀN 100% ÂM SẮC VÒM HỌNG (Formant-Locked Pitch Shift):
    1. Đo đường bao cộng hưởng Formant gốc (STFT Log-Spectral Envelope làm mượt Gaussian trên khung hữu thanh).
    2. Dịch cao độ bằng `resample_poly` kết hợp co giãn đồng pha `WSOLA` giữ nguyên thời lượng nói.
    3. Khóa ngược đường bao Formant về đúng cấu trúc thanh quản gốc -> giọng cao/trầm theo cảm xúc nhưng
       vẫn giữ nguyên 100% danh tính người nói (0% hiệu ứng biến giọng hoạt hình).
    """
    wav = np.asarray(wav_1d, dtype=np.float32).squeeze()
    semi = float(np.clip(semitones or 0.0, -3.5, 3.5))
    if wav.ndim != 1 or len(wav) < int(0.24 * sr) or abs(semi) < 0.14:
        return wav

    n_orig = len(wav)
    pitch_factor = float(2.0 ** (semi / 12.0))
    up = 1000
    down = max(500, min(2000, int(round(1000.0 * pitch_factor))))
    resampled = signal.resample_poly(wav, up=up, down=down).astype(np.float32)
    stretch_rate = float(len(resampled)) / float(max(1, n_orig))
    shifted = time_stretch_speech_wsola(resampled, sr=sr, rate=stretch_rate)

    if len(shifted) > n_orig:
        shifted = shifted[:n_orig]
    elif len(shifted) < n_orig:
        shifted = np.pad(shifted, (0, n_orig - len(shifted)), mode="constant")

    n_fft = 1024
    hop = n_fft // 4
    if n_orig >= n_fft * 2:
        freqs, _, z_orig = signal.stft(wav, fs=sr, nperseg=n_fft, noverlap=n_fft - hop)
        _, _, z_shf = signal.stft(shifted, fs=sr, nperseg=n_fft, noverlap=n_fft - hop)

        mag_o = np.abs(z_orig) + 1e-7
        mag_s = np.abs(z_shf) + 1e-7
        eo = np.mean(mag_o, axis=0)
        es = np.mean(mag_s, axis=0)
        vo = mag_o[:, eo >= np.percentile(eo, 35)]
        vs = mag_s[:, es >= np.percentile(es, 35)]
        if vo.shape[1] == 0:
            vo = mag_o
        if vs.shape[1] == 0:
            vs = mag_s

        # Sigma lớn (~7.0 bin) chỉ giữ cấu trúc Formant vòm họng F1/F2/F3 (120–4200 Hz)
        env_o_db = gaussian_filter1d(20.0 * np.log10(np.mean(vo, axis=1) + 1e-7), sigma=7.0)
        env_s_db = gaussian_filter1d(20.0 * np.log10(np.mean(vs, axis=1) + 1e-7), sigma=7.0)
        env_o_db -= float(np.mean(env_o_db))
        env_s_db -= float(np.mean(env_s_db))

        # Giới hạn bù Formant êm (±4.0 dB) và hạ hẳn về 0 dB trên 4800 Hz để TUYỆT ĐỐI KHÔNG khuếch đại nhiễu xì cao tần
        delta_db = np.clip((env_o_db - env_s_db) * 0.76, -4.0, 4.0)
        weight = np.ones_like(freqs, dtype=np.float32)
        weight[freqs < 110.0] = np.clip(freqs[freqs < 110.0] / 110.0, 0.0, 1.0)
        hi_m = freqs > 3400.0
        if np.any(hi_m):
            weight[hi_m] = np.clip(1.0 - (freqs[hi_m] - 3400.0) / 1500.0, 0.0, 1.0)

        gain_lin = (10.0 ** ((delta_db * weight) / 20.0)).astype(np.float32)[:, None]
        _, restored = signal.istft(z_shf * gain_lin, fs=sr, nperseg=n_fft, noverlap=n_fft - hop)
        shifted = restored[:n_orig].astype(np.float32)

    return np.nan_to_num(shifted, nan=0.0, posinf=0.0, neginf=0.0).astype(np.float32)


def sculpt_emotional_voice_dsp(
    wav_1d: np.ndarray,
    sr: int = DEFAULT_SAMPLE_RATE,
    base_emotion: str = "gentle",
    pitch_semitones: float = 0.0,
    warmth_breath: float = 0.0,
    tremor_intensity: float = 0.0,
    seed: int = 42,
) -> np.ndarray:
    """
    Điêu khắc Sắc thái Cảm xúc Phòng thu Sạch Nhiễu 100% (`Zero-Noise Emotion Variant Sculptor`):
    - Tuyệt đối KHÔNG cộng thêm bất kỳ tạp âm trắng/hơi thở giả lập nào (0% nhiễu xì trên tai nghe).
    - `pitch_semitones`: Dịch cao độ khóa Formant êm mượt, cắt bù phổ > 4.8 kHz chống nổi hạt vocoder.
    - `warmth_breath`: Cân bằng EQ pha tuyến tính (Ấm dịu êm tai cho Nhẹ nhàng/Buồn ↔ Rõ nét 1.8–4.5 kHz cho Vui/Hào hứng).
    - Tự động chạy `clean_vocoder_fizz_and_floor` cuối chu trình để nền âm tĩnh sạch tuyệt đối.
    """
    wav = np.asarray(wav_1d, dtype=np.float32).squeeze()
    if wav.ndim != 1 or len(wav) < int(0.16 * sr):
        return wav

    orig_rms = float(np.sqrt(np.mean(wav**2))) + 1e-8

    # 1. Dịch cao độ F0 khóa Formant giọng gốc (chỉ kích hoạt khi độ lệch đủ rõ >= 0.14 bán âm)
    if abs(float(pitch_semitones or 0.0)) >= 0.14:
        wav = shift_pitch_preserve_formants(wav, sr=sr, semitones=float(pitch_semitones))

    # 2. Điều hướng Độ ấm êm dịu (+) vs Độ sáng rõ dải trung (-) hoàn toàn bằng bộ lọc Biquad sạch 0% nhiễu
    wb = float(np.clip(warmth_breath or 0.0, -1.0, 1.0))
    if wb > 0.05:
        sos_warm = _biquad_shelf_sos(220.0, 1.85 * wb, 0.71, sr, kind="low")
        sos_soft_hi = _biquad_shelf_sos(2950.0, -1.95 * wb, 0.71, sr, kind="high")
        wav = signal.sosfiltfilt(np.vstack([sos_warm, sos_soft_hi]), wav).astype(np.float32)
    elif wb < -0.05:
        bright = abs(wb)
        sos_tight = _biquad_shelf_sos(180.0, -1.05 * bright, 0.71, sr, kind="low")
        sos_pres = _biquad_shelf_sos(1950.0, 1.55 * bright, 0.71, sr, kind="high")
        # Kìm dải siêu cao > 5800 Hz để giọng sáng rõ chữ nhưng tuyệt đối không kích tiếng xì sibilance/vocoder
        sos_de_hiss = _biquad_shelf_sos(5800.0, -1.75 * bright, 0.71, sr, kind="high")
        wav = signal.sosfiltfilt(np.vstack([sos_tight, sos_pres, sos_de_hiss]), wav).astype(np.float32)

        fast_e = gaussian_filter1d(np.abs(wav), sigma=max(1, int(0.007 * sr)))
        slow_e = gaussian_filter1d(np.abs(wav), sigma=max(2, int(0.048 * sr))) + 1e-6
        attack = np.clip((fast_e - slow_e) / slow_e, 0.0, 0.26)
        wav = (wav * (1.0 + 0.22 * bright * attack)).astype(np.float32)

    # 3. Độ rung / nghẹn dây thanh (chỉ kích hoạt rõ trên Xúc động / Khóc sụt sịt hoặc khi kéo tay >= 12%)
    emo_clean = (base_emotion or "normal").strip().lower()
    trem = float(np.clip(tremor_intensity or 0.0, 0.0, 1.0))
    if emo_clean == "gentle" and trem < 0.15:
        trem = 0.0
    if trem >= 0.10:
        tremored = apply_choked_vocal_tremor(wav, sr=sr, seed=int(seed) + 71)
        m_len = min(len(wav), len(tremored))
        wav = ((1.0 - trem) * wav[:m_len] + trem * tremored[:m_len]).astype(np.float32)

    # 4. Đường bao sắc thái tổng thể của câu (Macro Phrase Dynamics)
    wav = apply_emotion_contour_dsp(
        wav,
        sr=sr,
        emotion=emo_clean,
        apply_tremor=False,
        apply_macro_style=True,
        seed=int(seed),
    )

    # 5. Lọc sạch hoàn toàn rìa cao tần > 9.6 kHz & hạ êm khoảng nghỉ giữa các chữ chống xì nền
    wav = clean_vocoder_fizz_and_floor(wav, sr=sr)

    new_rms = float(np.sqrt(np.mean(wav**2))) + 1e-8
    wav = (wav * (orig_rms / new_rms)).astype(np.float32)
    wav = smooth_peak_limiter(wav, sr=sr, ceiling=0.92)
    return np.nan_to_num(wav, nan=0.0, posinf=0.0, neginf=0.0).astype(np.float32)
