"""
================================================================================
MODULE: routes.py (Định nghĩa REST API cho Giao diện Studio, Chạy Ngầm & Mạng LAN)
ĐÂY LÀ MODULE GÌ:
    Tập hợp toàn bộ các API Endpoint giao tiếp với Frontend dưới tiền tố `/api`:
    - `GET  /api/status`                     : Trạng thái AI, GPU/CPU, IP LAN & tác vụ chạy ngầm.
    - `POST /api/cache/clear`                : Làm mới bộ nhớ đệm đặc trưng giọng mẫu.
    - `GET  /api/profiles`                   : Lấy danh sách hồ sơ nhân vật và biểu cảm.
    - `POST /api/profiles`                   : Tạo mới hoặc thêm biểu cảm cho nhân vật.
    - `GET  /api/reference-audio`            : Xem mẫu giọng gốc kèm thông số âm học.
    - `POST /api/jobs`                       : Khởi chạy tác vụ tạo giọng ngầm bền vững (Đơn / Hàng loạt).
    - `GET  /api/jobs/latest`                : Tự khôi phục tiến trình đang chạy / vừa xong khi mở lại trang.
    - `GET  /api/jobs/{job_id}`              : Theo dõi tiến độ thời gian thực của tác vụ.
    - `GET  /api/jobs/{job_id}/items/{idx}/audio` : Phát/tải file WAV kết quả kèm Header thông số âm học.
    - `GET  /api/jobs/{job_id}/zip`          : Tải trọn bộ file ZIP cho chế độ Hàng loạt.
    - `POST /api/clone`                      : API đồng bộ trực tiếp (giữ tương thích cho script ngoài).

HƯỚNG PHÁT TRIỂN TIẾP:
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
from fastapi.responses import FileResponse, Response

from .audio_analyzer import analyze_audio_signal, encode_metrics_header
from .audio_dsp import clean_and_trim_reference, load_mono_waveform
from .config import DEFAULT_APP_PORT, DEFAULT_SAMPLE_RATE, SAMPLES_DIR
from .engine import voice_engine
from .job_manager import job_manager
from .network import get_lan_ipv4_list

router = APIRouter(prefix="/api", tags=["Voice Studio API"])


@router.get("/status")
async def get_system_status(request: Request):
    """Trả về trạng thái mô hình, tiến trình chạy ngầm, cảnh báo GPU và địa chỉ mạng LAN."""
    host_header = request.headers.get("host", "")
    port = DEFAULT_APP_PORT
    if ":" in host_header:
        try:
            req_port = int(host_header.rsplit(":", 1)[1])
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
        "active_job": job_manager.get_active_job_summary(),
    }


@router.post("/cache/clear")
async def clear_voice_cache():
    removed_prompts = voice_engine.clear_cache()
    removed_jobs = job_manager.clear_finished_jobs()
    return {
        "success": True,
        "removed": removed_prompts,
        "removed_jobs": removed_jobs,
    }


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
    wav_path = voice_engine.resolve_profile_wav_path(sample_name, emotion)
    mono = load_mono_waveform(wav_path, target_sr=DEFAULT_SAMPLE_RATE)

    if cleaned:
        preview_wav = clean_and_trim_reference(mono, sr=DEFAULT_SAMPLE_RATE, apply_denoise=True)
    else:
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


# ---------------------------------------------------------------------------
# Nhóm API Tác vụ Chạy ngầm Bền vững (Không mất tiến trình khi thoát trang)
# ---------------------------------------------------------------------------


@router.post("/jobs")
def create_background_job(
    text: str = Form(...),
    is_batch: bool = Form(False),
    file: Optional[UploadFile] = File(None),
    sample_name: Optional[str] = Form(None),
    emotion: Optional[str] = Form("normal"),
    speed: Optional[float] = Form(1.0),
    temperature: Optional[float] = Form(0.45),
    denoise: Optional[bool] = Form(True),
    render_device: Optional[str] = Form("auto"),
):
    uploaded_bytes = None
    uploaded_ext = ".wav"
    if file is not None and not sample_name:
        uploaded_bytes = file.file.read()
        uploaded_ext = os.path.splitext(file.filename or ".wav")[1] or ".wav"

    job = job_manager.create_job(
        raw_text=text,
        is_batch=bool(is_batch),
        sample_name=sample_name,
        emotion=emotion or "normal",
        speed=speed if speed is not None else 1.0,
        temperature=temperature if temperature is not None else 0.45,
        denoise=True if denoise is None else bool(denoise),
        render_device=render_device or "auto",
        uploaded_bytes=uploaded_bytes,
        uploaded_ext=uploaded_ext,
    )
    return {"job": job}


@router.get("/jobs/latest")
async def get_latest_background_job():
    return {"job": job_manager.get_latest_job()}


@router.get("/jobs/{job_id}")
async def get_background_job_detail(job_id: str):
    return {"job": job_manager.get_job(job_id)}


@router.get("/jobs/{job_id}/items/{item_index}/audio")
async def get_job_item_audio(job_id: str, item_index: int):
    wav_path, metrics = job_manager.get_item_audio_file(job_id, item_index)
    headers = {}
    if metrics:
        headers["X-Audio-Analysis"] = encode_metrics_header(metrics)
    return FileResponse(wav_path, media_type="audio/wav", headers=headers)


@router.get("/jobs/{job_id}/zip")
def download_job_batch_zip(job_id: str):
    zip_bytes, filename = job_manager.build_batch_zip_bytes(job_id)
    return Response(
        content=zip_bytes,
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# ---------------------------------------------------------------------------
# API Đồng bộ Trực tiếp (Tương thích ngược cho tích hợp bên ngoài)
# ---------------------------------------------------------------------------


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
