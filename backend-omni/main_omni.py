import hashlib
import io
import json
import os
import re
import socket
import subprocess
import sys
import tempfile
import threading
import warnings
from typing import Dict, List, Optional, Tuple

# Đảm bảo console Windows không bị lỗi UnicodeEncodeError khi in Tiếng Việt
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

warnings.filterwarnings("ignore")

import numpy as np
import soundfile as sf
import torch
import torchaudio
from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from scipy import signal
from scipy.ndimage import uniform_filter

# Khắc phục lỗi Access Violation trong transformers >= 5.x khi bản PyTorch CUDA (vd cu130)
# cao hơn phiên bản NVIDIA Driver hiện tại (khi torch.cuda.is_available() == False)
if not torch.cuda.is_available():
    torch.cuda.is_current_stream_capturing = lambda: False
    if hasattr(torch.cuda, "graphs"):
        torch.cuda.graphs.is_current_stream_capturing = lambda: False

app = FastAPI(title="Chaos Studio - OmniVoice Backend")

# Cấu hình CORS chuẩn cho mạng LAN & đa thiết bị
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition"],
)


@app.middleware("http")
async def lan_private_network_middleware(request: Request, call_next):
    """Hỗ trợ Chrome/Edge Private Network Access (Local Network Access) khi gọi qua LAN."""
    if request.method == "OPTIONS" and request.headers.get("access-control-request-private-network") == "true":
        response = await call_next(request)
        response.headers["Access-Control-Allow-Private-Network"] = "true"
        return response
    response = await call_next(request)
    if request.headers.get("access-control-request-private-network") == "true":
        response.headers["Access-Control-Allow-Private-Network"] = "true"
    return response


# Đường dẫn thư mục mẫu giọng & bộ nhớ đệm VoiceClonePrompt
SAMPLES_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "samples"))
PROMPT_CACHE_DIR = os.path.join(SAMPLES_DIR, ".prompt_cache")
PROFILES_FILE = os.path.join(SAMPLES_DIR, "profiles.json")
PROMPT_CACHE_VERSION = "v2_clean_vi"

os.makedirs(SAMPLES_DIR, exist_ok=True)
os.makedirs(PROMPT_CACHE_DIR, exist_ok=True)

# Trạng thái mô hình toàn cục & khóa đồng bộ luồng
model = None
model_loading = True
model_load_error: Optional[str] = None
gpu_driver_warning: str = ""
inference_lock = threading.Lock()
prompt_memory_cache: Dict[str, object] = {}

# Các thẻ phi ngôn ngữ hợp lệ duy nhất mà OmniVoice hỗ trợ
VALID_NONVERBAL_TAGS = {
    "laughter",
    "sigh",
    "confirmation-en",
    "question-en",
    "question-ah",
    "question-oh",
    "question-ei",
    "question-yi",
    "surprise-ah",
    "surprise-oh",
    "surprise-wa",
    "surprise-yo",
    "dissatisfaction-hnn",
}

# Các cụm từ ảo giác (hallucination) phổ biến của Whisper trên khoảng lặng/nhạc nền
WHISPER_HALLUCINATION_PATTERNS = [
    r"hãy\s+subscribe.*",
    r"đăng\s+ký\s+kênh.*",
    r"cảm\s+ơn\s+các\s+bạn\s+đã\s+xem\s+video.*",
    r"subtitles?\s+by.*",
    r"amara\.org.*",
]


def detect_gpu_driver_warning() -> str:
    """Kiểm tra xem máy có card NVIDIA rời nhưng bị sai phiên bản CUDA/Driver hay không."""
    if torch.cuda.is_available():
        return ""
    try:
        out = subprocess.check_output(
            ["nvidia-smi", "--query-gpu=name,driver_version", "--format=csv,noheader"],
            stderr=subprocess.DEVNULL,
            timeout=3,
            text=True,
        ).strip()
        if out:
            gpu_info = out.splitlines()[0]
            cuda_ver = getattr(torch.version, "cuda", None) or "CPU"
            return (
                f"Phát hiện card {gpu_info} nhưng PyTorch hiện tại (CUDA {cuda_ver}) đang chạy trên CPU "
                f"do chưa khớp phiên bản Driver. Bạn có thể cập nhật NVIDIA Driver mới hơn hoặc chạy "
                f"install_gpu.bat để bật tăng tốc GPU."
            )
    except Exception:
        pass
    return ""


def get_lan_ipv4_list() -> List[str]:
    """Lấy danh sách địa chỉ IPv4 mạng LAN thực tế của máy chủ."""
    candidates: List[str] = []
    try:
        hostname = socket.gethostname()
        for info in socket.getaddrinfo(hostname, None, socket.AF_INET):
            ip = str(info[4][0])
            if ip.startswith("127.") or ip.startswith("169.254."):
                continue
            if ip not in candidates:
                candidates.append(ip)
    except Exception:
        pass

    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("10.255.255.255", 1))
            primary_ip = s.getsockname()[0]
            if primary_ip and not primary_ip.startswith("127."):
                if primary_ip in candidates:
                    candidates.remove(primary_ip)
                candidates.insert(0, primary_ip)
    except Exception:
        pass

    # Ưu tiên dải LAN vật lý (192.168.x.x, 10.x.x.x) lên trước dải ảo WSL/Hyper-V (172.16-31.x.x)
    def _ip_priority(ip: str) -> int:
        if ip.startswith("192.168."):
            return 0
        if ip.startswith("10."):
            return 1
        return 2

    candidates.sort(key=_ip_priority)
    return candidates


def resolve_hf_repo_offline_first(repo_id: str) -> str:
    """Ưu tiên nạp mô hình từ bộ nhớ đệm cục bộ để khởi động nhanh và chạy được khi mất Internet."""
    if os.path.isdir(repo_id):
        return repo_id
    try:
        from huggingface_hub import snapshot_download

        return snapshot_download(repo_id, local_files_only=True)
    except Exception:
        return repo_id


@app.on_event("startup")
def startup_event():
    global model, model_loading, model_load_error, gpu_driver_warning
    model_loading = True
    gpu_driver_warning = detect_gpu_driver_warning()
    try:
        from omnivoice import OmniVoice

        print("Initializing OmniVoice Model...")
        device = "cuda:0" if torch.cuda.is_available() else "cpu"
        dtype = torch.float16 if torch.cuda.is_available() else torch.float32

        omni_path = resolve_hf_repo_offline_first("k2-fsa/OmniVoice")
        asr_path = resolve_hf_repo_offline_first("openai/whisper-large-v3-turbo")

        model = OmniVoice.from_pretrained(
            omni_path,
            device_map=device,
            dtype=dtype,
            load_asr=True,
            asr_model_name=asr_path,
        )
        model.current_device = device
        model_load_error = None
        print(f"OmniVoice loaded successfully on {device}!")
    except Exception as e:
        model_load_error = str(e)
        print(f"Failed to load OmniVoice: {e}")
    finally:
        model_loading = False


def load_profiles() -> dict:
    if os.path.exists(PROFILES_FILE):
        with open(PROFILES_FILE, "r", encoding="utf-8") as f:
            return json.load(f)
    return {}


def save_profiles(profiles: dict) -> None:
    with open(PROFILES_FILE, "w", encoding="utf-8") as f:
        json.dump(profiles, f, ensure_ascii=False, indent=2)


# ---------------------------------------------------------------------------
# Tiền xử lý văn bản & Âm thanh khử tạp âm (DSP + AI Conditioning)
# ---------------------------------------------------------------------------


def sanitize_vietnamese_text(raw_text: str) -> str:
    """Làm sạch kịch bản đầu vào để tránh OmniVoice đọc nhầm thẻ rác hoặc sinh tạp âm cuối câu."""
    if not raw_text:
        return ""

    # Loại bỏ ký tự điều khiển vô hình (zero-width space, BOM...)
    text = re.sub(r"[\u200b\u200c\u200d\ufeff]", "", raw_text)

    # Xử lý thẻ [...] : chỉ giữ lại đúng 13 thẻ phi ngôn ngữ hợp lệ của OmniVoice,
    # loại bỏ các thẻ cảm xúc giả lập như [Tức giận], [Vui vẻ]... gây đọc loạn tiếng
    def _clean_bracket(match: re.Match) -> str:
        inner = match.group(1).strip().lower()
        if inner in VALID_NONVERBAL_TAGS:
            return f"[{inner}]"
        return " "

    text = re.sub(r"\[([^\[\]]*)\]", _clean_bracket, text)

    # Chuyển xuống dòng thành dấu chấm ngắt câu (sửa lỗi OmniVoice nối dính chữ giữa 2 dòng)
    lines = [ln.strip() for ln in re.split(r"[\r\n]+", text) if ln.strip()]
    if not lines:
        return ""

    joined_parts: List[str] = []
    end_puncts = (".", "!", "?", "…", ";", ":", ",", "。", "！", "？")
    for ln in lines:
        if not ln.endswith(end_puncts):
            ln = ln + "."
        joined_parts.append(ln)

    text = " ".join(joined_parts)
    # Chuẩn hóa dấu ba chấm & khoảng trắng thừa
    text = re.sub(r"\.{2,}", "…", text)
    text = re.sub(r"\s+", " ", text).strip()

    if text and not text.endswith((".", "!", "?", "…", "。", "！", "？")):
        text += "."
    return text


def load_mono_waveform(audio_path: str, target_sr: int = 24000) -> np.ndarray:
    """Đọc mọi định dạng âm thanh (.wav chuẩn, .mp3 đổi đuôi .wav, .m4a...) về mono float32."""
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
    sr: int,
    apply_denoise: bool = True,
    max_dur: float = 10.0,
    min_dur: float = 3.0,
) -> np.ndarray:
    """
    Làm sạch mẫu giọng tham chiếu trước khi trích xuất đặc trưng:
    1. Lọc thông cao 80 Hz khử ù điện 50/60 Hz, tiếng bụp mic và lệch DC.
    2. Lọc phổ Wiener thích ứng khử tạp âm nền tĩnh (cho các mẫu có nền ồn > -58 dB).
    3. Tự động chọn đoạn giọng nói sạch nhất 4–10s nếu file mẫu quá dài (vd 30s–360s).
    4. Cắt khoảng lặng thừa theo ngưỡng SNR thích ứng và chuẩn hóa biên độ an toàn.
    """
    if len(audio_1d) < int(0.2 * sr):
        return audio_1d.astype(np.float32)

    # 1. High-pass filter 80 Hz (zero-phase)
    sos = signal.butter(4, 80.0 / (0.5 * sr), btype="highpass", output="sos")
    wav = signal.sosfiltfilt(sos, audio_1d).astype(np.float32)

    # 2. Lọc nhiễu nền phổ STFT (chỉ kích hoạt khi apply_denoise=True và nền có nhiễu)
    if apply_denoise and len(wav) >= 2048:
        n_fft = 1024
        hop = 256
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

    # 3. Nhận diện vùng tiếng nói thích ứng (20ms/frame)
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

    # Nếu file tham chiếu dài > 12s, chọn cửa sổ giọng nói sạch 4–10s cắt đúng tại khoảng nghỉ
    total_dur = len(wav) / sr
    if total_dur > 12.0:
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

    # 4. Cắt khoảng lặng rìa & rút gọn khoảng nghỉ dài ở giữa (> 240ms)
    speech_indices = np.where(is_speech)[0]
    if len(speech_indices) > 0:
        n_f = len(is_speech)
        edge_pad = 4     # 80ms
        max_mid_sil = 12 # 240ms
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

    # 5. Chuẩn hóa biên độ an toàn (tránh RMS quá cao làm bộ giải mã neural codec bị vỡ tiếng)
    peak = float(np.max(np.abs(wav))) if len(wav) > 0 else 0.0
    if peak > 1e-5:
        wav = wav / peak * 0.80
    rms = float(np.sqrt(np.mean(wav**2))) if len(wav) > 0 else 0.0
    if rms > 0.13:
        wav = wav * (0.115 / rms)

    return wav.astype(np.float32)


def postprocess_generated_audio(audio_1d: np.ndarray, sr: int) -> np.ndarray:
    """
    Hậu xử lý âm thanh đầu ra:
    1. Khử rung trầm dưới 70 Hz và lệch DC từ bộ giải mã neural codec.
    2. Cắt đuôi nhiễu tĩnh năng lượng thấp nếu có ở đầu/cuối file.
    3. Fade-in / Fade-out mượt chống tiếng 'bụp' (click/pop) và giới hạn đỉnh chống rè (clipping).
    """
    wav = np.asarray(audio_1d, dtype=np.float32).squeeze()
    if wav.ndim != 1 or len(wav) == 0:
        return np.zeros(int(0.2 * sr), dtype=np.float32)

    # Loại bỏ NaN/Inf nếu có
    if not np.all(np.isfinite(wav)):
        wav = np.nan_to_num(wav, nan=0.0, posinf=0.0, neginf=0.0)

    # 1. Lọc thông cao 70 Hz khử tiếng ù trầm của codec
    if len(wav) > int(0.15 * sr):
        sos = signal.butter(3, 70.0 / (0.5 * sr), btype="highpass", output="sos")
        wav = signal.sosfiltfilt(sos, wav).astype(np.float32)

    # 2. Cắt nhẹ rìa tạp âm năng lượng rất thấp ở đầu và đuôi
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

    # 3. Chuẩn hóa âm lượng đồng đều & Soft-Limiter chống rè (clipping) khi ghi PCM_16
    rms = float(np.sqrt(np.mean(wav**2))) if len(wav) > 0 else 0.0
    if 1e-4 < rms < 0.09:
        wav = wav * min(2.2, 0.11 / rms)

    peak = float(np.max(np.abs(wav))) if len(wav) > 0 else 0.0
    if peak > 0.92:
        # Nén mềm bằng tanh cho các đỉnh vượt ngưỡng rồi giới hạn ở -0.7 dBFS (0.92)
        wav = np.tanh(wav / peak * 1.15)
        wav = wav / float(np.max(np.abs(wav)) + 1e-8) * 0.92

    # 4. Áp dụng Cosine Fade-in (25ms) & Fade-out (45ms) + khoảng lặng đệm sạch (80ms)
    fade_in_n = min(int(0.025 * sr), len(wav) // 4)
    fade_out_n = min(int(0.045 * sr), len(wav) // 4)
    if fade_in_n > 0:
        curve_in = 0.5 * (1.0 - np.cos(np.linspace(0, np.pi, fade_in_n, dtype=np.float32)))
        wav[:fade_in_n] *= curve_in
    if fade_out_n > 0:
        curve_out = 0.5 * (1.0 + np.cos(np.linspace(0, np.pi, fade_out_n, dtype=np.float32)))
        wav[-fade_out_n:] *= curve_out

    pad = np.zeros(int(0.08 * sr), dtype=np.float32)
    return np.concatenate([pad, wav, pad])


def transcribe_reference_vietnamese(ref_wav: np.ndarray, sr: int) -> Optional[str]:
    """Phiên âm mẫu giọng bằng Whisper với ngôn ngữ Tiếng Việt cố định để canh thời lượng chuẩn."""
    global model
    if model is None:
        return None

    try:
        if model._asr_pipe is None:
            model.load_asr_model()
        res = model._asr_pipe(
            {"array": ref_wav, "sampling_rate": sr},
            generate_kwargs={"language": "vi", "task": "transcribe"},
        )
        ref_text = (res.get("text") or "").strip()
    except Exception as e:
        print(f"Warning: Whisper Vietnamese ASR fallback triggered: {e}")
        try:
            ref_text = model.transcribe((ref_wav, sr)).strip()
        except Exception:
            return None

    # Loại bỏ câu ảo giác cuối đoạn của Whisper nếu có
    for pat in WHISPER_HALLUCINATION_PATTERNS:
        ref_text = re.sub(pat, "", ref_text, flags=re.IGNORECASE).strip()

    if not ref_text:
        return None

    # Kiểm tra tỷ lệ tốc độ nói (weight/giây): nếu Whisper nhận diện thiếu quá nhiều chữ trên đoạn dài
    # sẽ làm RuleDurationEstimator ước lượng dư thừa giây -> sinh tạp âm ở cuối câu
    dur_s = max(0.5, len(ref_wav) / float(sr))
    ref_weight = model.duration_estimator.calculate_total_weight(ref_text)
    weight_per_sec = ref_weight / dur_s
    if weight_per_sec < 5.5 or weight_per_sec > 35.0:
        print(
            f"Notice: Abnormal ASR weight/sec ({weight_per_sec:.1f}) for ref_text='{ref_text}'. "
            f"Adjusting reference pacing guard."
        )
        # Trả về chuỗi chuẩn tương đương tốc độ đọc tự nhiên Tiếng Việt (~15.5 weight/giây)
        target_chars = max(6, int(round(dur_s * 15.5)))
        unit = "Xin chào các bạn. "
        repeats = (target_chars // len(unit)) + 2
        ref_text = (unit * repeats)[:target_chars].strip()

    if not ref_text.endswith((".", "!", "?", "…")):
        ref_text += "."
    return ref_text


def get_or_create_voice_prompt(ref_path: str, apply_denoise: bool, cacheable: bool = True):
    """Lấy từ bộ nhớ đệm hoặc tạo mới VoiceClonePrompt đã khử nhiễu cho file mẫu."""
    from omnivoice.models.omnivoice import VoiceClonePrompt

    sr = model.sampling_rate
    cache_key = None
    disk_cache_path = None

    if cacheable and os.path.exists(ref_path):
        st = os.stat(ref_path)
        raw_key = f"{PROMPT_CACHE_VERSION}|{os.path.abspath(ref_path)}|{st.st_mtime_ns}|{st.st_size}|dn={int(apply_denoise)}"
        cache_key = hashlib.sha1(raw_key.encode("utf-8")).hexdigest()
        if cache_key in prompt_memory_cache:
            return prompt_memory_cache[cache_key]

        disk_cache_path = os.path.join(PROMPT_CACHE_DIR, f"{cache_key}.pt")
        if os.path.exists(disk_cache_path):
            try:
                loaded_prompt = VoiceClonePrompt.load(disk_cache_path, map_location="cpu")
                prompt_memory_cache[cache_key] = loaded_prompt
                return loaded_prompt
            except Exception:
                pass

    raw_mono = load_mono_waveform(ref_path, target_sr=sr)
    cleaned_wav = clean_and_trim_reference(raw_mono, sr=sr, apply_denoise=apply_denoise)
    ref_text = transcribe_reference_vietnamese(cleaned_wav, sr=sr)

    prompt = model.create_voice_clone_prompt(
        ref_audio=(torch.from_numpy(cleaned_wav), sr),
        ref_text=ref_text,
        preprocess_prompt=False,
    )

    if cache_key:
        prompt_memory_cache[cache_key] = prompt
        if disk_cache_path:
            try:
                prompt.save(disk_cache_path)
            except Exception as e:
                print(f"Warning: Could not save prompt cache: {e}")

    return prompt


# ---------------------------------------------------------------------------
# API Endpoints
# ---------------------------------------------------------------------------


@app.get("/api/status")
async def get_status():
    lan_ips = get_lan_ipv4_list()
    lan_urls = [f"http://{ip}:5173" for ip in lan_ips]
    cached_files = [f for f in os.listdir(PROMPT_CACHE_DIR) if f.endswith(".pt")] if os.path.isdir(PROMPT_CACHE_DIR) else []
    active_dev = getattr(model, "current_device", None) or ("cuda:0" if torch.cuda.is_available() else "cpu")
    return {
        "ready": model is not None and not model_loading,
        "loading": model_loading,
        "error": model_load_error,
        "active_device": active_dev,
        "cuda_available": torch.cuda.is_available(),
        "gpu_warning": gpu_driver_warning,
        "lan_ips": lan_ips,
        "lan_urls": lan_urls,
        "cached_prompts": max(len(prompt_memory_cache), len(cached_files)),
    }


@app.post("/api/cache/clear")
async def clear_prompt_cache():
    prompt_memory_cache.clear()
    removed = 0
    if os.path.isdir(PROMPT_CACHE_DIR):
        for fname in os.listdir(PROMPT_CACHE_DIR):
            if fname.endswith(".pt"):
                try:
                    os.remove(os.path.join(PROMPT_CACHE_DIR, fname))
                    removed += 1
                except OSError:
                    pass
    return {"success": True, "removed": removed}


@app.get("/api/profiles")
async def get_profiles():
    return {"profiles": load_profiles()}


@app.post("/api/profiles")
def create_profile(
    name: str = Form(...),
    emotion: str = Form("normal"),
    file: UploadFile = File(...),
):
    clean_name = name.strip()
    if not clean_name:
        raise HTTPException(status_code=400, detail="Tên nhân vật không được để trống.")

    # Đọc file tải lên (hỗ trợ .wav, .mp3, .m4a, .ogg...) và chuẩn hóa sang WAV PCM_16 chuẩn 24kHz mono
    suffix = os.path.splitext(file.filename or ".wav")[1] or ".wav"
    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp_upload:
        tmp_upload.write(file.file.read())
        tmp_upload_path = tmp_upload.name

    try:
        mono_24k = load_mono_waveform(tmp_upload_path, target_sr=24000)
        if len(mono_24k) < 2400:
            raise HTTPException(status_code=400, detail="File ghi âm quá ngắn hoặc không đọc được.")
        peak = float(np.max(np.abs(mono_24k)))
        if peak > 0.95:
            mono_24k = mono_24k / peak * 0.90

        safe_stem = re.sub(r'[<>:"/\\|?*]+', "_", clean_name.replace(" ", "_"))
        safe_name = f"{safe_stem}_{emotion}.wav"
        out_path = os.path.join(SAMPLES_DIR, safe_name)
        sf.write(out_path, mono_24k, 24000, subtype="PCM_16")
    finally:
        if os.path.exists(tmp_upload_path):
            os.remove(tmp_upload_path)

    profiles = load_profiles()
    if clean_name not in profiles:
        profiles[clean_name] = {"emotions": {}}
    profiles[clean_name]["emotions"][emotion] = safe_name
    save_profiles(profiles)

    return {"success": True, "profile": profiles[clean_name]}


@app.get("/api/samples")
async def list_samples():
    files = [f[:-4] for f in os.listdir(SAMPLES_DIR) if f.lower().endswith(".wav")]
    return {"samples": files}


def _switch_model_device_if_needed(render_device: str) -> str:
    global model
    if render_device == "cpu":
        target_device = "cpu"
    elif render_device == "gpu":
        if not torch.cuda.is_available():
            hint = gpu_driver_warning or "Máy không có CUDA khả dụng. Hãy kiểm tra NVIDIA Driver hoặc chạy install_gpu.bat."
            raise HTTPException(status_code=400, detail=f"Không thể chuyển sang GPU (CUDA): {hint}")
        target_device = "cuda:0"
    else:
        target_device = "cuda:0" if torch.cuda.is_available() else "cpu"

    current_device = getattr(model, "current_device", None) or str(model.device)
    if current_device != target_device:
        target_dtype = torch.float16 if target_device.startswith("cuda") else torch.float32
        print(f"Moving OmniVoice model to {target_device} ({target_dtype})...")
        model.to(device=target_device, dtype=target_dtype)
        if getattr(model, "audio_tokenizer", None) is not None:
            model.audio_tokenizer.to(device=target_device, dtype=torch.float32)
        model.current_device = target_device
    return target_device


def _resolve_reference_file(
    sample_name: Optional[str],
    emotion: str,
    file: Optional[UploadFile],
) -> Tuple[str, bool]:
    """Trả về (đường_dẫn_file_mẫu, có_phải_file_tạm_không)."""
    if sample_name:
        tmp_in_path = None
        profiles = load_profiles()
        if sample_name in profiles:
            emotions = profiles[sample_name].get("emotions", {})
            wav_name = emotions.get(emotion) or emotions.get("normal")
            if not wav_name and emotions:
                wav_name = next(iter(emotions.values()))
            if wav_name:
                tmp_in_path = os.path.join(SAMPLES_DIR, wav_name)
        else:
            fname = sample_name if sample_name.lower().endswith(".wav") else f"{sample_name}.wav"
            tmp_in_path = os.path.join(SAMPLES_DIR, fname)

        if not tmp_in_path or not os.path.exists(tmp_in_path):
            raise HTTPException(status_code=404, detail=f"Không tìm thấy mẫu giọng cho nhân vật '{sample_name}'.")
        return tmp_in_path, False

    if file is not None:
        suffix = os.path.splitext(file.filename or ".wav")[1] or ".wav"
        with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp_in:
            tmp_in.write(file.file.read())
            return tmp_in.name, True

    raise HTTPException(status_code=400, detail="Vui lòng chọn nhân vật hoặc tải lên file mẫu giọng.")


@app.post("/api/clone")
def clone_voice(
    text: str = Form(...),
    file: Optional[UploadFile] = File(None),
    sample_name: Optional[str] = Form(None),
    emotion: Optional[str] = Form("normal"),
    speed: Optional[float] = Form(1.0),
    temperature: Optional[float] = Form(0.45),
    denoise: Optional[bool] = Form(True),
    render_device: Optional[str] = Form("auto"),
):
    global model
    if model_loading:
        raise HTTPException(status_code=503, detail="Mô hình OmniVoice đang khởi tạo, vui lòng thử lại sau vài giây.")
    if model is None:
        raise HTTPException(status_code=500, detail=f"Mô hình OmniVoice chưa sẵn sàng: {model_load_error or 'Unknown error'}")

    clean_text = sanitize_vietnamese_text(text)
    if not clean_text:
        raise HTTPException(status_code=400, detail="Nội dung văn bản lồng tiếng không hợp lệ.")

    clamped_speed = float(np.clip(speed if speed is not None else 1.0, 0.5, 2.0))
    clamped_temp = float(np.clip(temperature if temperature is not None else 0.45, 0.05, 1.0))
    use_denoise = True if denoise is None else bool(denoise)

    # Quy đổi Temperature UI (0.05..1.0) sang position_temperature ổn định (0.20..2.40)
    # Giữ class_temperature = 0.0 (greedy codebook) để không bao giờ chọn nhầm token nhiễu ở tầng âm học cao
    pos_temp = round(float(np.clip(clamped_temp * 2.4, 0.20, 2.40)), 3)

    ref_path, is_temp_input = _resolve_reference_file(sample_name, emotion or "normal", file)

    try:
        from omnivoice import OmniVoiceGenerationConfig

        with inference_lock:
            active_dev = _switch_model_device_if_needed(render_device or "auto")
            num_steps = 32 if active_dev.startswith("cuda") else 24

            voice_prompt = get_or_create_voice_prompt(
                ref_path=ref_path,
                apply_denoise=use_denoise,
                cacheable=not is_temp_input,
            )

            gen_config = OmniVoiceGenerationConfig(
                num_step=num_steps,
                guidance_scale=2.0,
                t_shift=0.1,
                layer_penalty_factor=5.0,
                position_temperature=pos_temp,
                class_temperature=0.0,
                denoise=use_denoise,
                preprocess_prompt=False,
                postprocess_output=True,
                audio_chunk_duration=12.0,
                audio_chunk_threshold=18.0,
                pad_duration=0.02,
                fade_duration=0.02,
            )

            print(f"[OmniVoice] Generating ({active_dev}, steps={num_steps}, pos_temp={pos_temp}, speed={clamped_speed}): {clean_text}")
            audios = model.generate(
                text=clean_text,
                language="vi",
                voice_clone_prompt=voice_prompt,
                speed=clamped_speed,
                generation_config=gen_config,
            )

        final_wav = postprocess_generated_audio(audios[0], sr=model.sampling_rate)

        wav_buffer = io.BytesIO()
        sf.write(wav_buffer, final_wav, model.sampling_rate, format="WAV", subtype="PCM_16")
        return Response(content=wav_buffer.getvalue(), media_type="audio/wav")

    except HTTPException:
        raise
    except Exception as e:
        print(f"OmniVoice Generation Error: {e}")
        raise HTTPException(status_code=500, detail=f"Lỗi tổng hợp giọng nói: {e}")
    finally:
        if is_temp_input and os.path.exists(ref_path):
            try:
                os.remove(ref_path)
            except OSError:
                pass
