"""
================================================================================
MODULE: routes.py (Định nghĩa REST API cho Giao diện Studio, Lời Mẫu & Chạy Ngầm)
ĐÂY LÀ MODULE GÌ:
    Tập hợp toàn bộ các API Endpoint giao tiếp với Frontend dưới tiền tố `/api`:
    - `GET  /api/status`                     : Trạng thái AI, GPU/CPU, IP LAN & tác vụ chạy ngầm.
    - `POST /api/cache/clear`                : Làm mới toàn diện bộ nhớ đệm giọng nói & RAM/GPU.
    - `GET  /api/profiles`                   : Lấy danh sách hồ sơ nhân vật và biểu cảm.
    - `POST /api/profiles`                   : Tạo mới hoặc thêm biểu cảm (+ lời mẫu gốc) cho nhân vật.
    - `GET  /api/profiles/transcript`        : Xem hoặc tự nhận diện lời thoại gốc (`ref_text`) của mẫu.
    - `PUT  /api/profiles/transcript`        : Lưu lời thoại gốc chuẩn xác do người dùng chỉnh sửa.
    - `GET  /api/reference-audio`            : Xem mẫu giọng gốc kèm thông số âm học.
    - `POST /api/jobs`                       : Khởi chạy tác vụ tạo giọng ngầm bền vững (Đơn / Hàng loạt).
    - `GET  /api/jobs/latest`                : Tự khôi phục tiến trình đang chạy / vừa xong khi mở lại trang.
    - `GET  /api/jobs/{job_id}`              : Theo dõi tiến độ thời gian thực của tác vụ.
    - `GET  /api/jobs/{job_id}/items/{idx}/audio` : Phát/tải file WAV kết quả kèm Header thông số âm học.
    - `GET  /api/jobs/{job_id}/zip`          : Tải trọn bộ file ZIP cho chế độ Hàng loạt.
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
from pydantic import BaseModel

from .audio_analyzer import analyze_audio_signal, encode_metrics_header
from .audio_dsp import clean_and_trim_reference, load_mono_waveform
from .config import DEFAULT_APP_PORT, DEFAULT_SAMPLE_RATE, SAMPLES_DIR
from .engine import voice_engine
from .job_manager import job_manager
from .network import get_cached_network_and_firewall, get_lan_ipv4_list

router = APIRouter(prefix="/api", tags=["Voice Studio API"])


class TranscriptUpdatePayload(BaseModel):
    sample_name: str
    emotion: str = "normal"
    transcript: str = ""


@router.get("/status")
async def get_system_status(request: Request):
    host_header = request.headers.get("host", "")
    port = DEFAULT_APP_PORT
    if ":" in host_header:
        try:
            req_port = int(host_header.rsplit(":", 1)[1])
            if req_port != 8000:
                port = req_port
        except ValueError:
            pass

    net_bundle = get_cached_network_and_firewall(port)
    lan_interfaces = net_bundle["interfaces"]
    lan_ips = [item["ip"] for item in lan_interfaces] or get_lan_ipv4_list()
    lan_urls = [f"http://{ip}:{port}" for ip in lan_ips]
    fw_status = net_bundle["firewall"]

    active_dev = getattr(voice_engine.model, "current_device", None) or (
        "cuda:0" if torch.cuda.is_available() else "cpu"
    )
    total_profiles = len(voice_engine.load_profiles())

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
        "lan_interfaces": [
            {"adapter": item["adapter"], "ip": item["ip"], "url": f"http://{item['ip']}:{port}"}
            for item in lan_interfaces
        ],
        "firewall": fw_status,
        "total_profiles": total_profiles,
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
    ref_transcript: Optional[str] = Form(None),
    file: UploadFile = File(...),
):
    suffix = os.path.splitext(file.filename or ".wav")[1] or ".wav"
    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
        tmp.write(file.file.read())
        tmp_path = tmp.name

    try:
        profile = voice_engine.add_or_update_profile_audio(
            name=name,
            emotion=emotion,
            temp_upload_path=tmp_path,
            ref_transcript=ref_transcript,
        )
        return {"success": True, "profile": profile}
    finally:
        if os.path.exists(tmp_path):
            try:
                os.remove(tmp_path)
            except OSError:
                pass


@router.get("/profiles/transcript")
def get_or_detect_profile_transcript(
    sample_name: str = Query(...),
    emotion: str = Query("normal"),
):
    return voice_engine.inspect_or_transcribe_profile(sample_name, emotion)


@router.put("/profiles/transcript")
def save_profile_transcript(payload: TranscriptUpdatePayload):
    return voice_engine.save_custom_profile_transcript(
        sample_name=payload.sample_name,
        emotion=payload.emotion,
        transcript=payload.transcript,
    )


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
    wav_path, actual_emotion = voice_engine.resolve_profile_wav_path(sample_name, emotion)
    mono = load_mono_waveform(wav_path, target_sr=DEFAULT_SAMPLE_RATE)

    if cleaned:
        preview_wav = clean_and_trim_reference(mono, sr=DEFAULT_SAMPLE_RATE, apply_denoise=True)
    else:
        preview_wav = mono[: int(15.0 * DEFAULT_SAMPLE_RATE)]

    metrics = analyze_audio_signal(preview_wav, sr=DEFAULT_SAMPLE_RATE)
    metrics["source_type"] = "reference"
    metrics["label"] = f"{sample_name} ({actual_emotion})"

    buf = io.BytesIO()
    sf.write(buf, preview_wav, DEFAULT_SAMPLE_RATE, format="WAV", subtype="PCM_16")

    return Response(
        content=buf.getvalue(),
        media_type="audio/wav",
        headers={"X-Audio-Analysis": encode_metrics_header(metrics)},
    )


@router.post("/jobs")
def create_background_job(
    text: str = Form(...),
    is_batch: bool = Form(False),
    file: Optional[UploadFile] = File(None),
    sample_name: Optional[str] = Form(None),
    emotion: Optional[str] = Form("normal"),
    speed: Optional[float] = Form(1.0),
    temperature: Optional[float] = Form(0.42),
    denoise: Optional[bool] = Form(True),
    render_device: Optional[str] = Form("auto"),
    guidance_scale: Optional[float] = Form(2.15),
    num_steps: Optional[int] = Form(0),
    class_temperature: Optional[float] = Form(0.08),
    timbre_match: Optional[bool] = Form(True),
    normalize_numbers: Optional[bool] = Form(True),
    seed: Optional[int] = Form(42),
    preset_id: Optional[str] = Form("natural"),
    custom_ref_text: Optional[str] = Form(None),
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
        temperature=temperature if temperature is not None else 0.42,
        denoise=True if denoise is None else bool(denoise),
        render_device=render_device or "auto",
        guidance_scale=guidance_scale if guidance_scale is not None else 2.15,
        num_steps=num_steps if (num_steps and num_steps > 0) else None,
        class_temperature=class_temperature if class_temperature is not None else 0.08,
        timbre_match=True if timbre_match is None else bool(timbre_match),
        normalize_numbers=True if normalize_numbers is None else bool(normalize_numbers),
        seed=seed if seed is not None else 42,
        preset_id=preset_id or "natural",
        custom_ref_text=custom_ref_text,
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
    headers = {"Cache-Control": "no-cache"}
    if metrics:
        headers["X-Audio-Analysis"] = encode_metrics_header(metrics)
    return FileResponse(wav_path, media_type="audio/wav", headers=headers)


@router.post("/jobs/{job_id}/items/{item_index}/retry")
def retry_job_single_item(job_id: str, item_index: int):
    return {"job": job_manager.retry_single_item(job_id, item_index)}


@router.get("/jobs/{job_id}/zip")
def download_job_batch_zip(job_id: str):
    zip_bytes, filename = job_manager.build_batch_zip_bytes(job_id)
    return Response(
        content=zip_bytes,
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post("/clone")
def clone_voice_endpoint(
    text: str = Form(...),
    file: Optional[UploadFile] = File(None),
    sample_name: Optional[str] = Form(None),
    emotion: Optional[str] = Form("normal"),
    speed: Optional[float] = Form(1.0),
    temperature: Optional[float] = Form(0.42),
    denoise: Optional[bool] = Form(True),
    render_device: Optional[str] = Form("auto"),
    guidance_scale: Optional[float] = Form(2.15),
    num_steps: Optional[int] = Form(0),
    class_temperature: Optional[float] = Form(0.08),
    timbre_match: Optional[bool] = Form(True),
    normalize_numbers: Optional[bool] = Form(True),
    seed: Optional[int] = Form(42),
    custom_ref_text: Optional[str] = Form(None),
):
    is_temp_input = False
    has_dedicated = False
    saved_ref_text = (custom_ref_text or "").strip() or None
    if sample_name:
        ref_path, actual_emotion = voice_engine.resolve_profile_wav_path(sample_name, emotion or "normal")
        has_dedicated = voice_engine.has_dedicated_emotion_sample(sample_name, emotion or "normal")
        if not saved_ref_text:
            saved_ref_text = voice_engine.get_saved_profile_transcript(sample_name, actual_emotion)
    elif file is not None:
        suffix = os.path.splitext(file.filename or ".wav")[1] or ".wav"
        with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp_in:
            tmp_in.write(file.file.read())
            ref_path = tmp_in.name
            is_temp_input = True
        has_dedicated = (emotion or "normal") == "normal"
    else:
        raise HTTPException(status_code=400, detail="Vui lòng chọn nhân vật hoặc tải lên file giọng mẫu.")

    try:
        final_wav, sr = voice_engine.synthesize(
            raw_text=text,
            ref_path=ref_path,
            is_temp_ref=is_temp_input,
            emotion=emotion or "normal",
            has_dedicated_emotion=has_dedicated,
            speed=speed if speed is not None else 1.0,
            temperature=temperature if temperature is not None else 0.42,
            denoise=True if denoise is None else bool(denoise),
            render_device=render_device or "auto",
            guidance_scale=guidance_scale if guidance_scale is not None else 2.15,
            num_steps=num_steps if (num_steps and num_steps > 0) else None,
            class_temperature=class_temperature if class_temperature is not None else 0.08,
            timbre_match=True if timbre_match is None else bool(timbre_match),
            normalize_numbers=True if normalize_numbers is None else bool(normalize_numbers),
            seed=seed if (seed is not None and seed > 0) else None,
            custom_ref_text=saved_ref_text,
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
