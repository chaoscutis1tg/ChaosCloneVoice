"""
================================================================================
MODULE: routes.py (Định nghĩa REST API cho Giao diện Studio & Mạng LAN)
ĐÂY LÀ MODULE GÌ:
    Tập hợp toàn bộ các API Endpoint giao tiếp với Frontend dưới tiền tố `/api`:
    - `GET  /api/status`          : Trạng thái AI, thiết bị tính toán (CPU/GPU) & danh sách IP LAN.
    - `POST /api/cache/clear`     : Làm mới bộ nhớ đệm đặc trưng giọng mẫu.
    - `GET  /api/profiles`        : Lấy danh sách hồ sơ nhân vật và biểu cảm.
    - `POST /api/profiles`        : Tạo mới hoặc thêm biểu cảm cho nhân vật.
    - `GET  /api/reference-audio` : Lấy đoạn âm thanh mẫu (đã cắt gọn) kèm thông số âm học để xem trên biểu đồ.
    - `POST /api/clone`           : Tổng hợp giọng nói AI và đính kèm thông số phân tích âm học trong Header.

HƯỚNG PHÁT TRIỂN TIẾP:
    - Thêm `DELETE /api/profiles/{name}` nếu muốn cho phép xóa nhân vật trực tiếp trên giao diện.
    - Thêm nhóm route `/api/image/*` và `/api/video/*` trong các file router riêng biệt
      rồi gắn vào `main.py` khi phát triển tính năng Tạo Ảnh / Tạo Video AI.
================================================================================
"""

import io
import os
import tempfile
from typing import Optional

import soundfile as sf
import torch
from fastapi import APIRouter, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import Response

from .audio_analyzer import analyze_audio_signal, encode_metrics_header
from .audio_dsp import clean_and_trim_reference, load_mono_waveform
from .config import DEFAULT_APP_PORT, DEFAULT_SAMPLE_RATE, SAMPLES_DIR
from .engine import voice_engine
from .network import get_lan_ipv4_list

router = APIRouter(prefix="/api", tags=["Voice Studio API"])


@router.get("/status")
async def get_system_status(request: Request):
    """Trả về trạng thái mô hình, cảnh báo GPU và địa chỉ truy cập mạng LAN thực tế."""
    # Tự động nhận cổng từ URL người dùng đang truy cập (mặc định 5173)
    host_header = request.headers.get("host", "")
    port = DEFAULT_APP_PORT
    if ":" in host_header:
        try:
            req_port = int(host_header.rsplit(":", 1)[1])
            # Nếu chạy qua Vite proxy (host=127.0.0.1:8000), ưu tiên cổng giao diện 5173
            if req_port != 8000:
                port = req_port
        except ValueError:
            pass

    lan_ips = get_lan_ipv4_list()
    lan_urls = [f"http://{ip}:{port}" for ip in lan_ips]
    active_dev = getattr(voice_engine.model, "current_device", None) or (
        "cuda:0" if torch.cuda.is_available() else "cpu"
    )

    return {
        "ready": voice_engine.model is not None and not voice_engine.loading,
        "loading": voice_engine.loading,
        "error": voice_engine.load_error,
        "active_device": active_dev,
        "cuda_available": torch.cuda.is_available(),
        "gpu_name": voice_engine.gpu_info.get("gpu_name", ""),
        "gpu_warning": voice_engine.gpu_info.get("gpu_warning", ""),
        "lan_ips": lan_ips,
        "lan_urls": lan_urls,
        "cached_prompts": voice_engine.count_cached_prompts(),
    }


@router.post("/cache/clear")
async def clear_voice_cache():
    removed = voice_engine.clear_cache()
    return {"success": True, "removed": removed}


@router.get("/profiles")
async def get_profiles():
    return {"profiles": voice_engine.load_profiles()}


@router.post("/profiles")
def create_or_update_profile(
    name: str = Form(...),
    emotion: str = Form("normal"),
    file: UploadFile = File(...),
):
    suffix = os.path.splitext(file.filename or ".wav")[1] or ".wav"
    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
        tmp.write(file.file.read())
        tmp_path = tmp.name

    try:
        profile = voice_engine.add_or_update_profile_audio(name, emotion, tmp_path)
        return {"success": True, "profile": profile}
    finally:
        if os.path.exists(tmp_path):
            try:
                os.remove(tmp_path)
            except OSError:
                pass


@router.get("/samples")
async def list_raw_samples():
    files = [f[:-4] for f in os.listdir(SAMPLES_DIR) if f.lower().endswith(".wav")]
    return {"samples": files}


@router.get("/reference-audio")
def get_reference_audio_preview(
    sample_name: str = Query(..., description="Tên nhân vật trong kho mẫu"),
    emotion: str = Query("normal", description="Cảm xúc của nhân vật"),
    cleaned: bool = Query(True, description="Xem mẫu đã qua bộ lọc chuẩn hóa AI hay mẫu thô"),
):
    """
    Trả về đoạn âm thanh mẫu tham chiếu của nhân vật (tối đa ~12s để tải nhanh qua LAN)
    kèm Header `X-Audio-Analysis` để giao diện vẽ biểu đồ Sóng âm, Phổ tần số & Thông số gốc.
    """
    wav_path = voice_engine.resolve_profile_wav_path(sample_name, emotion)
    mono = load_mono_waveform(wav_path, target_sr=DEFAULT_SAMPLE_RATE)

    if cleaned:
        preview_wav = clean_and_trim_reference(mono, sr=DEFAULT_SAMPLE_RATE, apply_denoise=True)
    else:
        # Giới hạn xem trước 15 giây đầu nếu file gốc dài hàng trăm MB
        preview_wav = mono[: int(15.0 * DEFAULT_SAMPLE_RATE)]

    metrics = analyze_audio_signal(preview_wav, sr=DEFAULT_SAMPLE_RATE)
    metrics["source_type"] = "reference"
    metrics["label"] = f"{sample_name} ({emotion})"

    buf = io.BytesIO()
    sf.write(buf, preview_wav, DEFAULT_SAMPLE_RATE, format="WAV", subtype="PCM_16")

    return Response(
        content=buf.getvalue(),
        media_type="audio/wav",
        headers={"X-Audio-Analysis": encode_metrics_header(metrics)},
    )


@router.post("/clone")
def clone_voice_endpoint(
    text: str = Form(...),
    file: Optional[UploadFile] = File(None),
    sample_name: Optional[str] = Form(None),
    emotion: Optional[str] = Form("normal"),
    speed: Optional[float] = Form(1.0),
    temperature: Optional[float] = Form(0.45),
    denoise: Optional[bool] = Form(True),
    render_device: Optional[str] = Form("auto"),
):
    """
    Tổng hợp giọng nói AI từ văn bản + giọng mẫu và trả về dữ liệu WAV 16-bit
    đồng thời đính kèm trọn bộ thông số âm học trong Header `X-Audio-Analysis`.
    """
    is_temp_input = False
    if sample_name:
        ref_path = voice_engine.resolve_profile_wav_path(sample_name, emotion or "normal")
    elif file is not None:
        suffix = os.path.splitext(file.filename or ".wav")[1] or ".wav"
        with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp_in:
            tmp_in.write(file.file.read())
            ref_path = tmp_in.name
            is_temp_input = True
    else:
        raise HTTPException(status_code=400, detail="Vui lòng chọn nhân vật hoặc tải lên file giọng mẫu.")

    try:
        final_wav, sr = voice_engine.synthesize(
            raw_text=text,
            ref_path=ref_path,
            is_temp_ref=is_temp_input,
            speed=speed if speed is not None else 1.0,
            temperature=temperature if temperature is not None else 0.45,
            denoise=True if denoise is None else bool(denoise),
            render_device=render_device or "auto",
        )

        metrics = analyze_audio_signal(final_wav, sr=sr)
        metrics["source_type"] = "cloned"
        metrics["label"] = sample_name or "Giọng tải lên"

        wav_buffer = io.BytesIO()
        sf.write(wav_buffer, final_wav, sr, format="WAV", subtype="PCM_16")
        return Response(
            content=wav_buffer.getvalue(),
            media_type="audio/wav",
            headers={"X-Audio-Analysis": encode_metrics_header(metrics)},
        )
    except HTTPException:
        raise
    except Exception as exc:
        print(f"[ChaosAPI] Loi tao giong noi: {exc}")
        raise HTTPException(status_code=500, detail=f"Lỗi tổng hợp giọng nói: {exc}")
    finally:
        if is_temp_input and os.path.exists(ref_path):
            try:
                os.remove(ref_path)
            except OSError:
                pass

