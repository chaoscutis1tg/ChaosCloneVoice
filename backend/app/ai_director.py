"""
================================================================================
MODULE: ai_director.py (Bộ Điều Phối Đạo Diễn Cáo Chao AI — Cloud API & Cục Bộ)
ĐÂY LÀ MODULE GÌ:
    Trái tim điều phối trí tuệ ngôn ngữ & diễn xuất âm thanh cho ChaoStudio:
    1. Hỗ trợ song song 2 nguồn trí tuệ do người dùng chủ động lựa chọn:
       - Trí tuệ Đám mây Google (API Key tập trung trên máy chủ LAN hoặc Key cá nhân
         tạm thời trên máy trạm, ẩn hoàn toàn chuỗi khóa trên giao diện LAN).
       - Bộ não Đạo diễn Cục bộ Offline (Tải theo yêu cầu 1 chạm vào `samples/.ai_models/`
         với 2 gói: Gói Nhẹ ~1.1 GB chạy mượt cả CPU/GPU yếu & Gói Chuẩn ~2.2 GB).
    2. Thực thi 4 công việc Trợ lý Đạo diễn Cáo Chao:
       - `act_direct`: Tự tách nhịp thở, thêm dấu câu cảm xúc, chèn thẻ diễn xuất
         (`[thở dài]`, `[sụt sịt]`, `[nghẹn giọng]`, `[cười]`, `[nghỉ 0.5s]`) và tự
         gán `[Nhân vật | Cảm xúc]` thông minh cho hội thoại đa vai.
       - `polish_spoken`: Chuyển văn viết khô khan thành lời thoại văn nói tự nhiên,
         viết tiếp kịch bản hoặc dịch khớp thời lượng phụ đề `.SRT`.
       - `scan_dict_and_safety`: Tự phát hiện từ nước ngoài/viết tắt gợi ý phiên âm
         vào Từ điển phát âm & viết lại mượt nghĩa các câu chứa từ nhạy cảm nền tảng.
       - `character_emotion_prompts`: Sáng tác bộ câu mồi chuẩn tính cách nhân vật
         cho từng sắc thái (Nhẹ nhàng, Xúc động, Buồn, Hào hứng, Giận, Thì thầm).
    3. Kết nối trực tiếp giọng diễn xuất tự nhiên (Native Audio 24kHz) phục vụ chế độ
       Diễn xuất Điện ảnh & Đúc Bộ Mẫu Cảm Xúc Thật cho nhân vật.
================================================================================
"""

import base64
import gc
import io
import json
import os
import re
import shutil
import socket
import struct
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import wave
from typing import Dict, List, Optional, Tuple

import numpy as np
import torch
from fastapi import HTTPException

from .config import (
    AI_DIRECTOR_CONFIG_FILE,
    AI_MODELS_DIR,
    DEFAULT_SAMPLE_RATE,
    EMOTION_ACTING_DIRECTIVES,
    EMOTION_PROFILES,
)
from .content_filter import scan_script_content
from .smart_dialogue import auto_cast_raw_story_to_dialogue
from .text_processor import load_pronunciation_dict, resolve_base_emotion_key

# Cấu hình 3 gói Bộ não Đạo diễn Cục bộ (dung lượng khớp thực tế tệp trọng số 16-bit trên đĩa)
LOCAL_BRAIN_TIERS: Dict[str, Dict] = {
    "ultra_lite_05b": {
        "id": "ultra_lite_05b",
        "label": "Bộ não Cục bộ • Gói Siêu Gọn (~990 MB)",
        "short_label": "Gói Siêu Gọn (~990 MB)",
        "description": "Dung lượng dưới 1 GB, tải cực nhanh, chạy nhẹ nhàng ngay cả trên máy văn phòng không có Card rời.",
        "approx_mb": 990,
        "min_cuda_free_gb": 1.6,
        "_repo_id": "Qwen/Qwen2.5-0.5B-Instruct",
        "_folder": "director_ultra_05b",
    },
    "lite_1b": {
        "id": "lite_1b",
        "label": "Bộ não Cục bộ • Gói Tiêu Chuẩn (~2.9 GB)",
        "short_label": "Gói Tiêu Chuẩn (~2.9 GB)",
        "description": "Cân bằng tối ưu giữa tốc độ và khả năng cảm thụ lời thoại Tiếng Việt, chạy mượt trên cả CPU & Card đồ họa 4GB+.",
        "approx_mb": 2955,
        "min_cuda_free_gb": 3.4,
        "_repo_id": "Qwen/Qwen2.5-1.5B-Instruct",
        "_folder": "director_lite_1b",
    },
    "studio_3b": {
        "id": "studio_3b",
        "label": "Bộ não Cục bộ • Gói Chuyên Sâu (~6.1 GB)",
        "short_label": "Gói Chuyên Sâu (~6.1 GB)",
        "description": "Hiểu sâu sắc thái văn học, ẩn ý hội thoại phức tạp và biên tập kịch bản dài mượt nhất (khuyên dùng RAM >= 16GB hoặc GPU >= 8GB).",
        "approx_mb": 6150,
        "min_cuda_free_gb": 6.8,
        "_repo_id": "Qwen/Qwen2.5-3B-Instruct",
        "_folder": "director_studio_3b",
    },
}

DEFAULT_GEMINI_TEXT_MODELS = [
    {"id": "auto", "label": "✨ Tự động chọn Model tối ưu trên tài khoản (Khuyên dùng)"},
    {"id": "gemini-flash-latest", "label": "Gemini Flash Latest (Luôn trỏ bản Flash mới nhất)"},
    {"id": "gemini-3.8-flash", "label": "Gemini 3.8 Flash (Nhanh & Thông minh)"},
    {"id": "gemini-3.8-flash-lite", "label": "Gemini 3.8 Flash Lite (Siêu tốc • Tiết kiệm quota)"},
    {"id": "gemini-3.6-flash", "label": "Gemini 3.6 Flash"},
    {"id": "gemini-2.5-flash", "label": "Gemini 2.5 Flash"},
    {"id": "gemini-2.0-flash", "label": "Gemini 2.0 Flash"},
]

DEFAULT_GEMINI_TTS_MODELS = [
    {"id": "auto", "label": "🎬 Tự động chọn Model Giọng Điện Ảnh mới nhất (Khuyên dùng)"},
    {"id": "gemini-3.8-flash-tts", "label": "Gemini 3.8 Flash TTS (Giọng Điện Ảnh Chuẩn Flow)"},
    {"id": "gemini-3.8-flash-lite-tts", "label": "Gemini 3.8 Flash Lite TTS (Giọng Điện Ảnh Tốc Độ Cao)"},
    {"id": "gemini-3.1-flash-tts-preview", "label": "Gemini 3.1 Flash TTS Preview"},
    {"id": "gemini-2.5-flash-preview-tts", "label": "Gemini 2.5 Flash Preview TTS"},
]

# Giọng diễn viên nền theo nhóm giới tính/vai trò để bước Phủ màu giọng nhân vật khớp dải F0 tự nhiên nhất
ACTOR_BASE_VOICES = {
    "female": "Aoede",
    "male": "Puck",
    "historical": "Charon",
    "narrator": "Kore",
    "npc": "Fenrir",
}

ALLOWED_ACTING_TAGS_DOC = (
    "[thở dài], [sụt sịt], [nghẹn giọng], [cười], [hừ giọng], [ngạc nhiên], [nghỉ 0.5s], [nghỉ 1s]"
)


def _mask_secret_key(raw_key: str) -> str:
    clean = (raw_key or "").strip()
    if not clean:
        return ""
    if len(clean) <= 8:
        return "••••••••"
    return f"{clean[:4]}••••••••{clean[-4:]}"


def _extract_json_block(raw_text: str) -> Optional[Dict]:
    """Bóc tách an toàn khối JSON từ phản hồi của mô hình ngôn ngữ (chịu được markdown fence)."""
    txt = (raw_text or "").strip()
    if not txt:
        return None
    txt = re.sub(r"^```(?:json)?\s*", "", txt, flags=re.IGNORECASE)
    txt = re.sub(r"\s*```$", "", txt)
    try:
        parsed = json.loads(txt)
        if isinstance(parsed, dict):
            return parsed
    except Exception:
        pass

    first_brace = txt.find("{")
    last_brace = txt.rfind("}")
    if first_brace >= 0 and last_brace > first_brace:
        sub = txt[first_brace : last_brace + 1]
        try:
            parsed = json.loads(sub)
            if isinstance(parsed, dict):
                return parsed
        except Exception:
            pass
    return None


def _parse_note_and_script(raw_out: str, script_json_key: str, default_note: str) -> Tuple[str, str]:
    """Bóc tách siêu tốc định dạng văn bản thuần `GHI_CHU: ...` (hoặc tương thích ngược JSON nếu model trả JSON)."""
    cleaned = (raw_out or "").strip()
    if not cleaned:
        return "", default_note

    if cleaned.startswith("{") or cleaned.startswith("```json"):
        parsed = _extract_json_block(cleaned)
        if parsed and str(parsed.get(script_json_key) or "").strip():
            return (
                str(parsed[script_json_key]).strip(),
                str(parsed.get("director_note") or default_note).strip(),
            )

    cleaned = re.sub(r"^```[a-zA-Z]*\s*", "", cleaned)
    cleaned = re.sub(r"\s*```$", "", cleaned).strip()
    lines = cleaned.splitlines()
    note = default_note
    start_idx = 0
    for i, ln in enumerate(lines[:3]):
        m = re.match(r"^\s*(?:GHI_CHU|GHI CHÚ|NHẬN XÉT|NOTE)\s*[:：]\s*(.+)$", ln, flags=re.IGNORECASE)
        if m:
            note = m.group(1).strip()
            start_idx = i + 1
            break
    while start_idx < len(lines) and (not lines[start_idx].strip() or lines[start_idx].strip() in ("---", "===")):
        start_idx += 1
    body = "\n".join(lines[start_idx:]).strip()
    return (body or cleaned), note


class ChaoAiDirectorManager:
    """Quản lý tập trung cấu hình Đạo diễn Cáo Chao, kết nối Google API và Bộ não Cục bộ Offline."""

    def __init__(self) -> None:
        self._cfg_lock = threading.RLock()
        self._model_lock = threading.RLock()
        self._download_lock = threading.Lock()

        self._loaded_tier: Optional[str] = None
        self._local_tokenizer = None
        self._local_model = None
        self._local_device: str = "cpu"

        self._download_state: Dict = {
            "active": False,
            "tier": "",
            "stage": "Sẵn sàng",
            "downloaded_mb": 0.0,
            "total_mb": 0.0,
            "progress_pct": 0,
            "error": "",
            "completed_at": 0,
        }
        self._cancel_download_flag = False

    # ------------------------------------------------------------------
    # 1. Quản lý Cấu hình & Bảo mật Mạng LAN
    # ------------------------------------------------------------------

    def _default_config(self) -> Dict:
        return {
            "preferred_provider": "auto",  # 'auto' | 'google_api' | 'local_llm'
            "gemini_api_key": "",
            "gemini_text_model": "auto",
            "gemini_tts_model": "auto",
            "discovered_text_models": [],
            "discovered_tts_models": [],
            "resolved_text_model": "",
            "resolved_tts_model": "",
            "local_tier": "lite_1b",
            "allow_lan_client_key": True,
            "cinematic_acting_enabled": False,
            "updated_at": 0,
        }

    def _load_raw_config(self) -> Dict:
        with self._cfg_lock:
            base = self._default_config()
            if os.path.isfile(AI_DIRECTOR_CONFIG_FILE):
                try:
                    with open(AI_DIRECTOR_CONFIG_FILE, "r", encoding="utf-8") as f:
                        saved = json.load(f)
                    if isinstance(saved, dict):
                        base.update({k: v for k, v in saved.items() if k in base})
                except Exception:
                    pass
            if base["local_tier"] not in LOCAL_BRAIN_TIERS:
                base["local_tier"] = "lite_1b"
            if base["preferred_provider"] not in ("auto", "google_api", "local_llm"):
                base["preferred_provider"] = "auto"
            if isinstance(base.get("discovered_text_models"), list) and base["discovered_text_models"]:
                base["discovered_text_models"] = sorted(
                    [m for m in base["discovered_text_models"] if isinstance(m, dict) and m.get("id")],
                    key=lambda m: self._score_gemini_model_id(str(m["id"]), is_tts=False),
                    reverse=True,
                )
                if "thinking" in str(base.get("resolved_text_model") or "").lower():
                    base["resolved_text_model"] = base["discovered_text_models"][0]["id"]
            return base

    def _save_raw_config(self, cfg: Dict) -> Dict:
        with self._cfg_lock:
            os.makedirs(os.path.dirname(AI_DIRECTOR_CONFIG_FILE), exist_ok=True)
            cfg["updated_at"] = int(time.time())
            tmp = f"{AI_DIRECTOR_CONFIG_FILE}.tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(cfg, f, ensure_ascii=False, indent=2)
            os.replace(tmp, AI_DIRECTOR_CONFIG_FILE)
            return cfg

    def get_local_tier_dir(self, tier: str) -> str:
        info = LOCAL_BRAIN_TIERS.get(tier, LOCAL_BRAIN_TIERS["lite_1b"])
        return os.path.join(AI_MODELS_DIR, info["_folder"])

    def is_local_tier_installed(self, tier: str) -> Tuple[bool, float]:
        folder = self.get_local_tier_dir(tier)
        if not os.path.isdir(folder):
            return False, 0.0
        has_config = os.path.isfile(os.path.join(folder, "config.json"))
        total_bytes = 0
        has_weights = False
        try:
            for root, _, files in os.walk(folder):
                for fn in files:
                    fp = os.path.join(root, fn)
                    if fn.endswith((".safetensors", ".bin")):
                        try:
                            sz = os.path.getsize(fp)
                            total_bytes += sz
                            if sz > 50 * 1024 * 1024:
                                has_weights = True
                        except OSError:
                            pass
                    else:
                        try:
                            total_bytes += os.path.getsize(fp)
                        except OSError:
                            pass
        except OSError:
            return False, 0.0
        return bool(has_config and has_weights), round(total_bytes / (1024.0 * 1024.0), 1)

    def get_public_status(self, is_local_admin: bool = False, client_temp_key: str = "") -> Dict:
        """Trả trạng thái an toàn ra giao diện (TUYỆT ĐỐI KHÔNG phơi bày chuỗi API Key gốc qua LAN)."""
        cfg = self._load_raw_config()
        server_key = (cfg.get("gemini_api_key") or "").strip()
        temp_key = (client_temp_key or "").strip() if cfg.get("allow_lan_client_key", True) else ""
        has_effective_api_key = bool(server_key or temp_key)

        tiers_status = []
        any_local_installed = False
        for t_id, t_meta in LOCAL_BRAIN_TIERS.items():
            installed, size_mb = self.is_local_tier_installed(t_id)
            if installed:
                any_local_installed = True
            tiers_status.append(
                {
                    "id": t_id,
                    "label": t_meta["label"],
                    "short_label": t_meta["short_label"],
                    "description": t_meta["description"],
                    "approx_mb": t_meta["approx_mb"],
                    "installed": installed,
                    "installed_mb": size_mb,
                    "loaded_in_memory": self._loaded_tier == t_id and self._local_model is not None,
                }
            )

        pref = cfg["preferred_provider"]
        sel_tier = cfg["local_tier"]
        sel_installed, _ = self.is_local_tier_installed(sel_tier)

        active_brain = "none"
        if pref == "google_api":
            active_brain = "google_api" if has_effective_api_key else ("local_llm" if sel_installed else "none")
        elif pref == "local_llm":
            active_brain = "local_llm" if sel_installed else ("google_api" if has_effective_api_key else "none")
        else:
            if has_effective_api_key:
                active_brain = "google_api"
            elif sel_installed or any_local_installed:
                active_brain = "local_llm"

        from .emotion_transfer import timbre_converter

        disc_text = cfg.get("discovered_text_models")
        text_opts = (
            [{"id": "auto", "label": "✨ Tự động chọn Model tối ưu trên tài khoản (Khuyên dùng)"}] + disc_text
            if (isinstance(disc_text, list) and len(disc_text) > 0)
            else list(DEFAULT_GEMINI_TEXT_MODELS)
        )
        disc_tts = cfg.get("discovered_tts_models")
        tts_opts = (
            [{"id": "auto", "label": "🎬 Tự động chọn Model Giọng Điện Ảnh mới nhất (Khuyên dùng)"}] + disc_tts
            if (isinstance(disc_tts, list) and len(disc_tts) > 0)
            else list(DEFAULT_GEMINI_TTS_MODELS)
        )

        # Đảm bảo giá trị đang chọn luôn xuất hiện trong danh sách hiển thị dropdown
        cur_tm = str(cfg.get("gemini_text_model") or "auto").strip()
        if cur_tm and not any(o.get("id") == cur_tm for o in text_opts):
            text_opts.append({"id": cur_tm, "label": f"{cur_tm} (Đã chọn)"})

        cur_ttsm = str(cfg.get("gemini_tts_model") or "auto").strip()
        if cur_ttsm and not any(o.get("id") == cur_ttsm for o in tts_opts):
            tts_opts.append({"id": cur_ttsm, "label": f"{cur_ttsm} (Đã chọn)"})

        return {
            "preferred_provider": pref,
            "active_brain": active_brain,
            "ready": active_brain != "none",
            "cinematic_voice_ready": has_effective_api_key,
            "cinematic_acting_enabled": bool(cfg.get("cinematic_acting_enabled", False) and has_effective_api_key),
            "has_server_api_key": bool(server_key),
            "using_client_temp_key": bool((not server_key) and temp_key),
            "masked_server_api_key": _mask_secret_key(server_key) if server_key else "",
            "allow_lan_client_key": bool(cfg.get("allow_lan_client_key", True)),
            "can_edit_server_config": bool(is_local_admin),
            "gemini_text_model": cur_tm,
            "gemini_tts_model": cur_ttsm,
            "resolved_text_model": str(cfg.get("resolved_text_model") or ""),
            "resolved_tts_model": str(cfg.get("resolved_tts_model") or ""),
            "has_discovered_models": bool(isinstance(disc_text, list) and len(disc_text) > 0),
            "text_model_options": text_opts,
            "tts_model_options": tts_opts,
            "local_tier": sel_tier,
            "local_tiers": tiers_status,
            "local_loaded_device": self._local_device if self._local_model is not None else "",
            "download": dict(self._download_state),
            "timbre_converter": timbre_converter.get_public_status(),
        }

    def update_config(
        self,
        payload: Dict,
        is_local_admin: bool = False,
    ) -> Dict:
        """Cập nhật cấu hình trên Máy chủ (chỉ máy chủ gốc mới được đổi Key hệ thống hoặc bật/tắt quyền LAN)."""
        cfg = self._load_raw_config()

        if "preferred_provider" in payload and payload["preferred_provider"] in ("auto", "google_api", "local_llm"):
            cfg["preferred_provider"] = payload["preferred_provider"]

        if "local_tier" in payload and payload["local_tier"] in LOCAL_BRAIN_TIERS:
            cfg["local_tier"] = payload["local_tier"]

        if "cinematic_acting_enabled" in payload:
            cfg["cinematic_acting_enabled"] = bool(payload["cinematic_acting_enabled"])

        if "gemini_text_model" in payload and str(payload["gemini_text_model"]).strip():
            cfg["gemini_text_model"] = str(payload["gemini_text_model"]).strip()[:64]

        if "gemini_tts_model" in payload and str(payload["gemini_tts_model"]).strip():
            cfg["gemini_tts_model"] = str(payload["gemini_tts_model"]).strip()[:64]

        if "allow_lan_client_key" in payload:
            if not is_local_admin:
                raise HTTPException(
                    status_code=403,
                    detail="Chỉ Quản trị viên ngồi trực tiếp tại Máy chủ gốc mới được thay đổi quyền chia sẻ mạng LAN.",
                )
            cfg["allow_lan_client_key"] = bool(payload["allow_lan_client_key"])

        if "gemini_api_key" in payload:
            if not is_local_admin:
                raise HTTPException(
                    status_code=403,
                    detail=(
                        "Để bảo mật cho phòng thu, chỉ Máy chủ gốc mới được lưu/xóa Khóa API dùng chung. "
                        "Trên máy trạm LAN, bạn có thể nhập Khóa cá nhân tạm thời cho trình duyệt này."
                    ),
                )
            new_k = str(payload.get("gemini_api_key") or "").strip()
            cfg["gemini_api_key"] = new_k
            if not new_k:
                cfg["discovered_text_models"] = []
                cfg["discovered_tts_models"] = []
                cfg["resolved_text_model"] = ""
                cfg["resolved_tts_model"] = ""

        self._save_raw_config(cfg)

        # Tự động quét danh sách model thực tế trên tài khoản Google ngay khi lưu Key mới
        if "gemini_api_key" in payload and cfg.get("gemini_api_key"):
            try:
                self.discover_google_models(candidate_key=cfg["gemini_api_key"], persist_to_server=True)
            except Exception:
                pass

        return self.get_public_status(is_local_admin=is_local_admin)

    def resolve_effective_api_key(self, client_temp_key: str = "") -> str:
        cfg = self._load_raw_config()
        server_k = (cfg.get("gemini_api_key") or "").strip()
        if server_k:
            return server_k
        if cfg.get("allow_lan_client_key", True) and (client_temp_key or "").strip():
            return (client_temp_key or "").strip()
        return ""

    # ------------------------------------------------------------------
    # 2. Quản lý Tải, Nạp & Giải phóng Bộ nhớ cho Bộ Não Cục Bộ Offline
    # ------------------------------------------------------------------

    def start_local_model_download(self, tier: str) -> Dict:
        if tier not in LOCAL_BRAIN_TIERS:
            raise HTTPException(status_code=400, detail="Gói Bộ não Cục bộ không hợp lệ.")

        with self._download_lock:
            if self._download_state.get("active"):
                return dict(self._download_state)

            meta = LOCAL_BRAIN_TIERS[tier]
            self._cancel_download_flag = False
            self._download_state = {
                "active": True,
                "tier": tier,
                "stage": f"Đang kết nối tải {meta['short_label']}...",
                "downloaded_mb": 0.0,
                "total_mb": float(meta["approx_mb"]),
                "progress_pct": 1,
                "error": "",
                "completed_at": 0,
            }

            worker = threading.Thread(
                target=self._download_worker,
                args=(tier,),
                name=f"ChaoBrainDownloader-{tier}",
                daemon=True,
            )
            worker.start()
            return dict(self._download_state)

    def cancel_local_model_download(self) -> Dict:
        self._cancel_download_flag = True
        if self._download_state.get("active"):
            self._download_state["stage"] = "Đang dừng tải theo yêu cầu..."
        return dict(self._download_state)

    def _measure_dir_mb(self, folder: str) -> float:
        if not os.path.isdir(folder):
            return 0.0
        total_b = 0
        try:
            for root, _, files in os.walk(folder):
                for fn in files:
                    try:
                        total_b += os.path.getsize(os.path.join(root, fn))
                    except OSError:
                        pass
        except OSError:
            pass
        return round(total_b / (1024.0 * 1024.0), 1)

    def _download_worker(self, tier: str) -> None:
        meta = LOCAL_BRAIN_TIERS[tier]
        target_dir = self.get_local_tier_dir(tier)
        os.makedirs(target_dir, exist_ok=True)
        done_evt = threading.Event()
        err_holder: List[str] = []

        def _monitor_progress() -> None:
            approx = max(100.0, float(meta["approx_mb"]))
            while not done_evt.wait(0.8):
                if self._cancel_download_flag:
                    break
                cur_mb = self._measure_dir_mb(target_dir)
                pct = int(min(97, max(2, round((cur_mb / approx) * 100.0))))
                self._download_state.update(
                    {
                        "downloaded_mb": cur_mb,
                        "progress_pct": pct,
                        "stage": f"Đang tải dữ liệu trí tuệ cục bộ ({cur_mb:.0f} / ~{approx:.0f} MB)...",
                    }
                )

        mon_thread = threading.Thread(target=_monitor_progress, daemon=True)
        mon_thread.start()

        try:
            from huggingface_hub import snapshot_download

            snapshot_download(
                repo_id=meta["_repo_id"],
                local_dir=target_dir,
                ignore_patterns=["*.msgpack", "*.h5", "flax_model*", "tf_model*"],
            )
            if self._cancel_download_flag:
                err_holder.append("Đã hủy tải xuống theo yêu cầu người dùng.")
        except Exception as exc:
            err_holder.append(
                f"Không thể hoàn tất tải Bộ não Cục bộ (vui lòng kiểm tra kết nối mạng hoặc dung lượng ổ đĩa trống): {exc}"
            )
        finally:
            done_evt.set()
            mon_thread.join(timeout=1.5)

        if err_holder:
            self._download_state.update(
                {
                    "active": False,
                    "stage": "Tải chưa hoàn tất",
                    "error": err_holder[0],
                }
            )
            return

        installed, final_mb = self.is_local_tier_installed(tier)
        if not installed:
            self._download_state.update(
                {
                    "active": False,
                    "stage": "Tệp tải về chưa đầy đủ",
                    "error": "Dữ liệu tải về chưa đầy đủ, vui lòng bấm Tải lại để tiếp tục nối file.",
                }
            )
            return

        cfg = self._load_raw_config()
        cfg["local_tier"] = tier
        self._save_raw_config(cfg)

        self._download_state.update(
            {
                "active": False,
                "stage": "Đã cài đặt sẵn sàng Offline!",
                "downloaded_mb": final_mb,
                "total_mb": final_mb,
                "progress_pct": 100,
                "error": "",
                "completed_at": int(time.time()),
            }
        )

    def delete_local_model(self, tier: str) -> Dict:
        if tier not in LOCAL_BRAIN_TIERS:
            raise HTTPException(status_code=400, detail="Gói Bộ não Cục bộ không hợp lệ.")
        if self._download_state.get("active") and self._download_state.get("tier") == tier:
            raise HTTPException(status_code=409, detail="Gói này đang được tải xuống, vui lòng bấm Dừng tải trước khi xóa.")

        with self._model_lock:
            if self._loaded_tier == tier:
                self.release_vram_for_voice_synthesis(force_unload_cpu_too=True)

        folder = self.get_local_tier_dir(tier)
        if os.path.isdir(folder):
            shutil.rmtree(folder, ignore_errors=True)
        return {"deleted": True, "tier": tier}

    def release_vram_for_voice_synthesis(self, force_unload_cpu_too: bool = False) -> None:
        """
        Tự động nhường VRAM trước khi Động cơ Giọng nói chạy tác vụ nặng:
        đảm bảo các máy Card đồ họa 4GB–6GB không bao giờ bị tràn bộ nhớ.
        """
        with self._model_lock:
            if self._local_model is None:
                return
            if self._local_device.startswith("cuda") or force_unload_cpu_too:
                self._local_model = None
                self._local_tokenizer = None
                self._loaded_tier = None
                self._local_device = "cpu"
                gc.collect()
                if torch.cuda.is_available():
                    try:
                        torch.cuda.empty_cache()
                    except Exception:
                        pass

    def _ensure_local_llm_loaded(self, preferred_tier: Optional[str] = None) -> None:
        cfg = self._load_raw_config()
        tier = preferred_tier if (preferred_tier in LOCAL_BRAIN_TIERS) else cfg["local_tier"]
        installed, _ = self.is_local_tier_installed(tier)
        if not installed:
            # Tự động tìm gói còn lại nếu người dùng đã tải gói kia
            for alt_t in LOCAL_BRAIN_TIERS.keys():
                ok_alt, _ = self.is_local_tier_installed(alt_t)
                if ok_alt:
                    tier = alt_t
                    installed = True
                    break
        if not installed:
            raise HTTPException(
                status_code=400,
                detail=(
                    "Chưa có Bộ não AI nào sẵn sàng. Vui lòng nhập Google API Key hoặc bấm Tải Bộ não Cục bộ Offline trong trang Cài đặt."
                ),
            )

        with self._model_lock:
            if self._local_model is not None and self._loaded_tier == tier:
                return

            self.release_vram_for_voice_synthesis(force_unload_cpu_too=True)
            model_dir = self.get_local_tier_dir(tier)
            min_vram_gb = float(LOCAL_BRAIN_TIERS[tier]["min_cuda_free_gb"])

            use_cuda = False
            if torch.cuda.is_available():
                try:
                    free_b, _ = torch.cuda.mem_get_info(0)
                    if free_b >= int(min_vram_gb * (1024 ** 3)):
                        use_cuda = True
                except Exception:
                    use_cuda = False

            from transformers import AutoModelForCausalLM, AutoTokenizer

            tok = AutoTokenizer.from_pretrained(model_dir, local_files_only=True)
            dev = "cuda:0" if use_cuda else "cpu"
            dt = torch.float16 if use_cuda else torch.float32
            try:
                try:
                    mdl = AutoModelForCausalLM.from_pretrained(
                        model_dir,
                        dtype=dt,
                        low_cpu_mem_usage=True,
                        local_files_only=True,
                    ).to(dev)
                except TypeError:
                    mdl = AutoModelForCausalLM.from_pretrained(
                        model_dir,
                        torch_dtype=dt,
                        low_cpu_mem_usage=True,
                        local_files_only=True,
                    ).to(dev)
            except Exception:
                dev = "cpu"
                try:
                    mdl = AutoModelForCausalLM.from_pretrained(
                        model_dir,
                        dtype=torch.float32,
                        low_cpu_mem_usage=True,
                        local_files_only=True,
                    ).to("cpu")
                except TypeError:
                    mdl = AutoModelForCausalLM.from_pretrained(
                        model_dir,
                        torch_dtype=torch.float32,
                        low_cpu_mem_usage=True,
                        local_files_only=True,
                    ).to("cpu")

            mdl.eval()
            self._local_tokenizer = tok
            self._local_model = mdl
            self._loaded_tier = tier
            self._local_device = dev

    def _generate_with_local_llm(self, system_prompt: str, user_prompt: str, max_new_tokens: int = 1200) -> str:
        self._ensure_local_llm_loaded()
        with self._model_lock:
            tok = self._local_tokenizer
            mdl = self._local_model
            messages = [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ]
            rendered = tok.apply_chat_template(messages, tokenize=False, add_generation_prompt=True)
            inputs = tok([rendered], return_tensors="pt").to(self._local_device)
            with torch.inference_mode():
                out_ids = mdl.generate(
                    **inputs,
                    max_new_tokens=max_new_tokens,
                    temperature=0.38,
                    top_p=0.90,
                    do_sample=True,
                    repetition_penalty=1.06,
                    pad_token_id=tok.eos_token_id,
                )
            gen_tokens = out_ids[0][inputs.input_ids.shape[1] :]
            result_txt = tok.decode(gen_tokens, skip_special_tokens=True).strip()

        # Nếu đang mượn VRAM trên Card đồ họa < 8GB, tự nhả ngay sau khi biên tập xong để nhường chỗ tạo giọng
        if self._local_device.startswith("cuda") and torch.cuda.is_available():
            try:
                free_b, total_b = torch.cuda.mem_get_info(0)
                if total_b < int(7.5 * (1024 ** 3)) or free_b < int(2.0 * (1024 ** 3)):
                    self.release_vram_for_voice_synthesis(force_unload_cpu_too=False)
            except Exception:
                pass
        return result_txt

    # ------------------------------------------------------------------
    # 3. Giao tiếp Google Gemini API (Xử lý Văn bản & Giọng Diễn Xuất Điện Ảnh)
    # ------------------------------------------------------------------

    @staticmethod
    def _score_gemini_model_id(mid: str, is_tts: bool = False) -> Tuple[int, float, int]:
        """Xếp hạng thông minh ưu tiên mô hình Flash tốc độ cao (loại trừ các bản Thinking chậm gây timeout)."""
        low = (mid or "").strip().lower()
        if "thinking" in low or "deep-research" in low:
            return (-1, 0.0, 0)

        ver_match = re.search(r"gemini-(\d+)(?:\.(\d+))?", low)
        if ver_match:
            major = int(ver_match.group(1))
            minor = int(ver_match.group(2) or 0)
            ver_num = float(major) + float(minor) * 0.1
        elif "latest" in low:
            ver_num = 3.75
        else:
            ver_num = 1.0

        is_stable = 0 if ("exp" in low or "001" in low) else (1 if "preview" in low else 2)
        if is_tts:
            tier_rank = 3 if ("flash-tts" in low and "lite" not in low) else (2 if "flash" in low else 1)
        else:
            if low == "gemini-flash-latest":
                tier_rank = 5
            elif "flash" in low and "lite" not in low:
                tier_rank = 5
            elif "flash-lite" in low:
                tier_rank = 4
            elif "pro" in low:
                tier_rank = 2
            else:
                tier_rank = 1
        return (tier_rank, ver_num, is_stable)

    @staticmethod
    def _build_fast_thinking_config(model_id: str) -> Optional[Dict]:
        """Giới hạn suy luận ngầm (Chain-of-Thought) để phản hồi kịch bản dài chỉ trong 2–5 giây thay vì 50 giây."""
        low = (model_id or "").strip().lower()
        if "tts" in low or "thinking" in low:
            return None
        if "gemini-2.5-flash" in low or low in ("gemini-flash-latest", "gemini-flash-lite-latest"):
            return {"thinkingBudget": 0}
        if low.startswith("gemini-3") and "flash" in low:
            return {"thinkingLevel": "LOW"}
        return None

    def discover_google_models(
        self,
        candidate_key: str = "",
        client_temp_key: str = "",
        persist_to_server: bool = False,
    ) -> Dict:
        """
        Truy vấn trực tiếp `GET /v1beta/models` trên đúng tài khoản Google API Key của người dùng
        để lấy danh sách 100% các model Text & TTS thực sự khả dụng (không bao giờ bị lỗi model cũ hết hạn).
        """
        clean_key = (candidate_key or "").strip() or self.resolve_effective_api_key(client_temp_key)
        if not clean_key:
            raise HTTPException(
                status_code=400,
                detail="Chưa có Khóa kết nối Google API để quét danh sách mô hình.",
            )

        raw_models: List[Dict] = []
        page_token = ""
        for _ in range(3):
            q = f"pageSize=100&key={urllib.parse.quote(clean_key)}"
            if page_token:
                q += f"&pageToken={urllib.parse.quote(page_token)}"
            url = f"https://generativelanguage.googleapis.com/v1beta/models?{q}"
            req = urllib.request.Request(url, method="GET")
            try:
                with urllib.request.urlopen(req, timeout=15.0) as resp:
                    data = json.loads(resp.read().decode("utf-8", errors="replace"))
            except urllib.error.HTTPError as http_err:
                code = int(http_err.code or 500)
                if code in (400, 401, 403):
                    raise HTTPException(
                        status_code=401,
                        detail="Khóa Google API không hợp lệ hoặc đã bị thu hồi. Vui lòng kiểm tra lại Khóa từ Google AI Studio.",
                    ) from http_err
                raise HTTPException(
                    status_code=502,
                    detail=f"Không thể lấy danh sách mô hình từ Google API (Mã {code}).",
                ) from http_err
            except urllib.error.URLError as net_err:
                raise HTTPException(
                    status_code=503,
                    detail="Không có kết nối mạng tới Google API. Bạn vẫn có thể sử dụng Bộ não Cục bộ Offline bình thường.",
                ) from net_err

            batch = data.get("models")
            if isinstance(batch, list):
                raw_models.extend(batch)
            page_token = str(data.get("nextPageToken") or "").strip()
            if not page_token:
                break

        skip_keywords = (
            "embedding",
            "imagen",
            "veo",
            "aqa",
            "learnlm",
            "robotics",
            "computer-use",
            "bison",
            "gecko",
            "-image",
            "image-generation",
            "native-audio-dialog",
            "live-",
        )

        text_entries: List[Tuple[Tuple[int, float, int], Dict]] = []
        tts_entries: List[Tuple[Tuple[int, float, int], Dict]] = []
        seen_ids: set[str] = set()

        for item in raw_models:
            if not isinstance(item, dict):
                continue
            methods = item.get("supportedGenerationMethods") or []
            if "generateContent" not in methods:
                continue
            raw_name = str(item.get("name") or "").strip()
            mid = raw_name.split("/", 1)[-1] if "/" in raw_name else raw_name
            low = mid.lower()
            if not mid or mid in seen_ids or not low.startswith("gemini-"):
                continue
            if any(sk in low for sk in skip_keywords):
                continue
            seen_ids.add(mid)
            disp = str(item.get("displayName") or mid).strip()
            label = f"{disp} ({mid})" if disp.lower() != low else mid

            if "tts" in low:
                tts_entries.append((self._score_gemini_model_id(mid, is_tts=True), {"id": mid, "label": label}))
            else:
                text_entries.append((self._score_gemini_model_id(mid, is_tts=False), {"id": mid, "label": label}))

        text_entries.sort(key=lambda x: x[0], reverse=True)
        tts_entries.sort(key=lambda x: x[0], reverse=True)

        text_list = [x[1] for x in text_entries]
        tts_list = [x[1] for x in tts_entries]

        cfg = self._load_raw_config()
        is_using_server_key = bool(cfg.get("gemini_api_key")) and (
            not candidate_key or candidate_key.strip() == cfg.get("gemini_api_key", "").strip()
        )
        if persist_to_server or is_using_server_key:
            if text_list:
                cfg["discovered_text_models"] = text_list
                valid_t_ids = {m["id"] for m in text_list}
                if cfg.get("gemini_text_model") not in valid_t_ids and cfg.get("gemini_text_model") != "auto":
                    cfg["gemini_text_model"] = "auto"
                cfg["resolved_text_model"] = (
                    text_list[0]["id"] if cfg.get("gemini_text_model") == "auto" else cfg["gemini_text_model"]
                )
            if tts_list:
                cfg["discovered_tts_models"] = tts_list
                valid_tts_ids = {m["id"] for m in tts_list}
                if cfg.get("gemini_tts_model") not in valid_tts_ids and cfg.get("gemini_tts_model") != "auto":
                    cfg["gemini_tts_model"] = "auto"
                cfg["resolved_tts_model"] = (
                    tts_list[0]["id"] if cfg.get("gemini_tts_model") == "auto" else cfg["gemini_tts_model"]
                )
            self._save_raw_config(cfg)

        return {
            "text_models": text_list,
            "tts_models": tts_list,
            "best_text_model": text_list[0]["id"] if text_list else "gemini-flash-latest",
            "best_tts_model": tts_list[0]["id"] if tts_list else "gemini-3.8-flash-tts",
        }

    def _build_ordered_text_candidates(self, api_key: str) -> List[str]:
        cfg = self._load_raw_config()
        chosen = str(cfg.get("gemini_text_model") or "auto").strip()
        disc = cfg.get("discovered_text_models")
        if not isinstance(disc, list) or len(disc) == 0:
            try:
                res = self.discover_google_models(candidate_key=api_key)
                disc = res.get("text_models") or []
            except Exception:
                disc = []

        valid_disc_ids = {str(item.get("id") or "").strip() for item in disc if isinstance(item, dict)}
        ordered: List[str] = []
        if chosen and chosen != "auto" and (not valid_disc_ids or chosen in valid_disc_ids):
            ordered.append(chosen)
        for item in disc:
            mid = str(item.get("id") or "").strip()
            if mid and mid not in ordered:
                ordered.append(mid)
        for fb in ("gemini-flash-latest", "gemini-3.8-flash", "gemini-3.6-flash", "gemini-2.5-flash", "gemini-2.0-flash"):
            if fb not in ordered:
                ordered.append(fb)
        return ordered

    def _build_ordered_tts_candidates(self, api_key: str) -> List[str]:
        cfg = self._load_raw_config()
        chosen = str(cfg.get("gemini_tts_model") or "auto").strip()
        disc = cfg.get("discovered_tts_models")
        if not isinstance(disc, list) or len(disc) == 0:
            try:
                res = self.discover_google_models(candidate_key=api_key)
                disc = res.get("tts_models") or []
            except Exception:
                disc = []

        valid_disc_ids = {str(item.get("id") or "").strip() for item in disc if isinstance(item, dict)}
        ordered: List[str] = []
        if chosen and chosen != "auto" and (not valid_disc_ids or chosen in valid_disc_ids):
            ordered.append(chosen)
        for item in disc:
            mid = str(item.get("id") or "").strip()
            if mid and mid not in ordered:
                ordered.append(mid)
        for fb in (
            "gemini-3.8-flash-tts",
            "gemini-3.8-flash-lite-tts",
            "gemini-3.1-flash-tts-preview",
            "gemini-2.5-flash-preview-tts",
            "gemini-2.5-flash-tts",
        ):
            if fb not in ordered:
                ordered.append(fb)
        return ordered

    def _call_google_gemini_rest(self, model_id: str, api_key: str, body_obj: Dict, timeout_sec: float = 85.0) -> Dict:
        clean_key = (api_key or "").strip()
        if not clean_key:
            raise HTTPException(
                status_code=400,
                detail="Chưa có Khóa kết nối Google API. Vui lòng nhập Khóa trong mục Cài đặt -> Đạo diễn Cáo Chao AI.",
            )
        safe_model = urllib.parse.quote((model_id or "gemini-flash-latest").strip(), safe="-_.")
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{safe_model}:generateContent?key={urllib.parse.quote(clean_key)}"
        req_bytes = json.dumps(body_obj, ensure_ascii=False).encode("utf-8")
        req = urllib.request.Request(
            url,
            data=req_bytes,
            headers={"Content-Type": "application/json; charset=utf-8"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=timeout_sec) as resp:
                raw = resp.read().decode("utf-8", errors="replace")
                return json.loads(raw)
        except urllib.error.HTTPError as http_err:
            err_body = ""
            try:
                err_body = http_err.read().decode("utf-8", errors="replace")
            except Exception:
                pass
            code = int(http_err.code or 500)
            low_err = err_body.lower()
            # Nếu mô hình chưa hỗ trợ tham số `thinkingConfig`, tự động gỡ bỏ và gọi lại tức thì
            if code == 400 and "thinking" in low_err and isinstance(body_obj.get("generationConfig"), dict) and "thinkingConfig" in body_obj["generationConfig"]:
                clean_body = json.loads(json.dumps(body_obj))
                clean_body["generationConfig"].pop("thinkingConfig", None)
                return self._call_google_gemini_rest(model_id=model_id, api_key=api_key, body_obj=clean_body, timeout_sec=timeout_sec)

            if code in (401, 403) or (code == 400 and ("api_key_invalid" in low_err or "api key not valid" in low_err)):
                raise HTTPException(
                    status_code=401,
                    detail="Khóa Google API không hợp lệ hoặc chưa bật quyền truy cập. Vui lòng kiểm tra lại Khóa trong Cài đặt.",
                ) from http_err
            if code in (404, 400) and ("not found" in low_err or "not supported" in low_err or "deprecated" in low_err or code == 404):
                raise HTTPException(
                    status_code=404,
                    detail=f"Phiên bản mô hình đám mây '{model_id}' không khả dụng trên tài khoản này.",
                ) from http_err
            if code == 429:
                raise HTTPException(
                    status_code=429,
                    detail="Tài khoản Google API tạm chạm giới hạn lượt gọi/phút. Vui lòng đợi vài giây rồi thử lại hoặc chuyển sang Bộ não Cục bộ Offline.",
                ) from http_err
            raise HTTPException(
                status_code=502,
                detail=f"Kết nối đám mây Google tạm gián đoạn (Mã {code}). Vui lòng thử lại sau giây lát.",
            ) from http_err
        except (TimeoutError, socket.timeout) as tm_err:
            raise HTTPException(
                status_code=504,
                detail="Đám mây Google phản hồi quá thời gian chờ trên đoạn dài. Vui lòng thử lại hoặc chọn bản Flash Lite trong Cài đặt AI.",
            ) from tm_err
        except urllib.error.URLError as net_err:
            if isinstance(getattr(net_err, "reason", None), (TimeoutError, socket.timeout)):
                raise HTTPException(
                    status_code=504,
                    detail="Kết nối tới Google API bị quá thời gian chờ. Hệ thống khuyến nghị thử lại hoặc dùng Bộ não Offline.",
                ) from net_err
            raise HTTPException(
                status_code=503,
                detail="Không có kết nối Internet tới dịch vụ Google API. Bạn có thể chuyển sang Bộ não Cục bộ Offline để làm việc không cần mạng.",
            ) from net_err
        except Exception as exc:
            raise HTTPException(
                status_code=500,
                detail=f"Không thể nhận phản hồi từ Đạo diễn Đám mây: {exc}",
            ) from exc

    def test_google_api_connection(self, candidate_key: str = "", client_temp_key: str = "", is_local_admin: bool = False) -> Dict:
        key_to_test = (candidate_key or "").strip() or self.resolve_effective_api_key(client_temp_key)
        disc_info = self.discover_google_models(
            candidate_key=key_to_test,
            persist_to_server=bool(is_local_admin and not (candidate_key or "").strip()),
        )
        candidates_to_try = self._build_ordered_text_candidates(key_to_test)
        # Cấp đủ 256 token đầu ra để các thế hệ mô hình có suy luận (Thinking) không bị hụt token trả lời
        body = {
            "contents": [{"role": "user", "parts": [{"text": "Trả lời ngắn gọn 2 chữ Tiếng Việt: Sẵn sàng"}]}],
            "generationConfig": {"maxOutputTokens": 256, "temperature": 0.1},
        }

        t0 = time.time()
        working_model = ""
        resp = None
        last_exc: Optional[HTTPException] = None
        for m_try in candidates_to_try[:5]:
            ping_gen_cfg: Dict = {"maxOutputTokens": 128, "temperature": 0.1}
            t_cfg = self._build_fast_thinking_config(m_try)
            if t_cfg is not None:
                ping_gen_cfg["thinkingConfig"] = t_cfg
            ping_body = {
                "contents": body["contents"],
                "generationConfig": ping_gen_cfg,
            }
            try:
                t0 = time.time()
                resp = self._call_google_gemini_rest(model_id=m_try, api_key=key_to_test, body_obj=ping_body, timeout_sec=18.0)
                if resp.get("candidates"):
                    working_model = m_try
                    break
            except HTTPException as exc:
                last_exc = exc
                if exc.status_code == 401:
                    raise
                continue

        if not working_model or not resp:
            if last_exc:
                raise last_exc
            raise HTTPException(status_code=502, detail="Kết nối thành công nhưng chưa tìm thấy mô hình khả dụng trên tài khoản này.")

        latency_ms = int(round((time.time() - t0) * 1000))
        cfg = self._load_raw_config()
        if is_local_admin and cfg.get("gemini_api_key"):
            cfg["resolved_text_model"] = working_model
            if cfg.get("gemini_text_model") not in ("auto", working_model):
                # Tự động chuyển mượt khỏi model cũ hết hạn (VD: gemini-2.5-flash) sang model hoạt động thực tế
                cfg["gemini_text_model"] = working_model
            if disc_info.get("best_tts_model"):
                cfg["resolved_tts_model"] = disc_info["best_tts_model"]
            self._save_raw_config(cfg)

        tts_ready_label = disc_info.get("best_tts_model") or "Sẵn sàng"
        return {
            "ok": True,
            "latency_ms": latency_ms,
            "model": working_model,
            "tts_model": tts_ready_label,
            "discovered_count": len(disc_info.get("text_models") or []),
            "status": self.get_public_status(is_local_admin=is_local_admin, client_temp_key=client_temp_key),
            "message": (
                f"Kết nối Google API thành công ({latency_ms} ms) • Đã tự động kích hoạt mô hình '{working_model}' "
                f"& Giọng Điện Ảnh '{tts_ready_label}' ({len(disc_info.get('text_models') or [])} model khả dụng)!"
            ),
        }

    def _generate_with_google_text(
        self,
        system_prompt: str,
        user_prompt: str,
        api_key: str,
        expect_json: bool = False,
    ) -> str:
        candidate_models = self._build_ordered_text_candidates(api_key)
        resp = None
        used_model = ""
        last_exc: Optional[HTTPException] = None
        for idx_m, m_try in enumerate(candidate_models[:4]):
            gen_cfg: Dict = {
                "temperature": 0.40,
                "maxOutputTokens": 8192,
            }
            if expect_json:
                gen_cfg["responseMimeType"] = "application/json"
            think_cfg = self._build_fast_thinking_config(m_try)
            if think_cfg is not None:
                gen_cfg["thinkingConfig"] = think_cfg

            body = {
                "systemInstruction": {"parts": [{"text": system_prompt}]},
                "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
                "generationConfig": gen_cfg,
            }
            try:
                resp = self._call_google_gemini_rest(model_id=m_try, api_key=api_key, body_obj=body, timeout_sec=85.0)
                used_model = m_try
                break
            except HTTPException as exc:
                last_exc = exc
                if exc.status_code == 401:
                    raise
                if exc.status_code in (404, 429, 502, 503, 504) and idx_m < min(3, len(candidate_models) - 1):
                    if exc.status_code == 404 and idx_m == 0:
                        try:
                            fresh = self.discover_google_models(candidate_key=api_key)
                            for fm in (fresh.get("text_models") or []):
                                if fm["id"] not in candidate_models:
                                    candidate_models.insert(1, fm["id"])
                        except Exception:
                            pass
                    continue
                raise

        if not resp and last_exc:
            raise last_exc

        if used_model:
            cfg = self._load_raw_config()
            if cfg.get("resolved_text_model") != used_model:
                cfg["resolved_text_model"] = used_model
                self._save_raw_config(cfg)

        resp = resp or {}
        parts = (((resp.get("candidates") or [{}])[0].get("content") or {}).get("parts")) or []
        texts = [str(p.get("text") or "") for p in parts if isinstance(p, dict) and p.get("text") and not p.get("thought")]
        if not texts:
            texts = [str(p.get("text") or "") for p in parts if isinstance(p, dict) and p.get("text")]
        out = "\n".join(texts).strip()
        if not out:
            raise HTTPException(status_code=502, detail="Đạo diễn AI chưa thể sinh nội dung cho đoạn văn bản này. Vui lòng thử lại.")
        return out

    def synthesize_gemini_acting_audio(
        self,
        spoken_text: str,
        emotion: str = "normal",
        voice_category: str = "female",
        acting_note: str = "",
        language: str = "vi",
        client_temp_key: str = "",
    ) -> Tuple[np.ndarray, int]:
        """
        Sinh bản thu Diễn xuất Điện ảnh giàu cảm xúc như Google Flow (24,000 Hz Mono float32)
        với hướng dẫn đạo diễn sắc thái chi tiết cho từng câu thoại.
        """
        api_key = self.resolve_effective_api_key(client_temp_key)
        if not api_key:
            raise HTTPException(
                status_code=400,
                detail="Chế độ Diễn xuất Điện ảnh yêu cầu Khóa kết nối Google API trong mục Cài đặt.",
            )

        clean_speech = re.sub(r"\[nghỉ\s+[0-9.]+\s*s?\]", "... ", spoken_text or "", flags=re.IGNORECASE)
        # Chuyển các thẻ diễn xuất sang gợi ý hành động tự nhiên cho mô hình Native Audio
        tag_hints = {
            r"\[thở dài\]": "(thở dài nhẹ) ",
            r"\[sụt sịt\]": "(sụt sịt nghẹn mũi) ",
            r"\[nghẹn giọng\]": "(nghẹn ngào run giọng) ",
            r"\[cười\]": "(bật cười tự nhiên) ",
            r"\[hừ giọng\]": "(hừ giọng khó chịu) ",
            r"\[ngạc nhiên\]": "(thảng thốt) ",
        }
        for pat, rep in tag_hints.items():
            clean_speech = re.sub(pat, rep, clean_speech, flags=re.IGNORECASE)
        clean_speech = re.sub(r"\[[^\[\]]*\]", " ", clean_speech)
        clean_speech = re.sub(r"\s+", " ", clean_speech).strip()
        if not clean_speech:
            return np.zeros(int(0.15 * DEFAULT_SAMPLE_RATE), dtype=np.float32), DEFAULT_SAMPLE_RATE

        base_emo = resolve_base_emotion_key(emotion)
        emo_directive = EMOTION_ACTING_DIRECTIVES.get(base_emo, EMOTION_ACTING_DIRECTIVES["normal"])
        if acting_note and acting_note.strip():
            emo_directive = f"{emo_directive} Lưu ý thêm: {acting_note.strip()}."

        lang_map = {"vi": "Tiếng Việt", "en": "English", "zh": "Chinese", "ja": "Japanese"}
        lang_name = lang_map.get((language or "vi").lower(), "Tiếng Việt")

        cat_low = (voice_category or "female").strip().lower()
        actor_voice = ACTOR_BASE_VOICES.get(cat_low, "Aoede")

        # Định dạng chuẩn Style-Prefix cho checkpoint TTS chuyên dụng (ngăn mô hình đọc nhầm câu lệnh hướng dẫn)
        style_prefix = emo_directive.rstrip(".!?: ")
        director_prompt = f"({lang_name}, {style_prefix}): {clean_speech}"

        body = {
            "contents": [{"parts": [{"text": director_prompt}]}],
            "generationConfig": {
                "responseModalities": ["AUDIO"],
                "speechConfig": {
                    "voiceConfig": {
                        "prebuiltVoiceConfig": {
                            "voiceName": actor_voice,
                        }
                    }
                },
            },
        }

        tts_candidates = self._build_ordered_tts_candidates(api_key)
        resp = None
        used_tts_model = ""
        last_tts_exc: Optional[HTTPException] = None
        for idx_m, m_try in enumerate(tts_candidates[:5]):
            try:
                resp = self._call_google_gemini_rest(model_id=m_try, api_key=api_key, body_obj=body, timeout_sec=75.0)
                used_tts_model = m_try
                break
            except HTTPException as exc:
                last_tts_exc = exc
                if exc.status_code == 401:
                    raise
                if exc.status_code in (404, 429, 502, 503, 504) and idx_m < min(4, len(tts_candidates) - 1):
                    if exc.status_code == 404 and idx_m == 0:
                        try:
                            fresh = self.discover_google_models(candidate_key=api_key)
                            for fm in (fresh.get("tts_models") or []):
                                if fm["id"] not in tts_candidates:
                                    tts_candidates.insert(1, fm["id"])
                        except Exception:
                            pass
                    continue
                raise

        if not resp and last_tts_exc:
            raise last_tts_exc

        if used_tts_model:
            cfg = self._load_raw_config()
            if cfg.get("resolved_tts_model") != used_tts_model:
                cfg["resolved_tts_model"] = used_tts_model
                self._save_raw_config(cfg)

        resp = resp or {}
        parts = (((resp.get("candidates") or [{}])[0].get("content") or {}).get("parts")) or []
        audio_b64 = ""
        mime_type = ""
        for p in parts:
            inline = p.get("inlineData") if isinstance(p, dict) else None
            if isinstance(inline, dict) and inline.get("data"):
                audio_b64 = str(inline["data"])
                mime_type = str(inline.get("mimeType") or "").lower()
                break

        if not audio_b64:
            raise HTTPException(
                status_code=502,
                detail="Dịch vụ Giọng Điện Ảnh chưa trả về luồng âm thanh cho câu này. Vui lòng thử lại.",
            )

        raw_bytes = base64.b64decode(audio_b64)
        wav_24k = self._decode_gemini_audio_bytes(raw_bytes, mime_type=mime_type)
        return wav_24k, DEFAULT_SAMPLE_RATE

    @staticmethod
    def _decode_gemini_audio_bytes(raw_bytes: bytes, mime_type: str = "") -> np.ndarray:
        """Giải mã luồng âm thanh trả về từ Google Native Audio (PCM 16-bit L16 hoặc RIFF WAV) về float32 24kHz."""
        if not raw_bytes:
            return np.zeros(2400, dtype=np.float32)

        sr_in = 24000
        m_rate = re.search(r"rate=(\d+)", mime_type or "")
        if m_rate:
            sr_in = max(8000, min(96000, int(m_rate.group(1))))

        if raw_bytes[:4] == b"RIFF" and raw_bytes[8:12] == b"WAVE":
            with wave.open(io.BytesIO(raw_bytes), "rb") as wf:
                sr_in = wf.getframerate()
                n_ch = wf.getnchannels()
                sampwidth = wf.getsampwidth()
                frames = wf.readframes(wf.getnframes())
            if sampwidth == 2:
                pcm = np.frombuffer(frames, dtype="<i2").astype(np.float32) / 32768.0
            elif sampwidth == 4:
                pcm = np.frombuffer(frames, dtype="<i4").astype(np.float32) / 2147483648.0
            else:
                pcm = np.zeros(2400, dtype=np.float32)
            if n_ch > 1 and len(pcm) >= n_ch:
                pcm = pcm[: (len(pcm) // n_ch) * n_ch].reshape(-1, n_ch).mean(axis=1)
        else:
            even_len = (len(raw_bytes) // 2) * 2
            pcm = np.frombuffer(raw_bytes[:even_len], dtype="<i2").astype(np.float32) / 32768.0

        if sr_in != DEFAULT_SAMPLE_RATE and len(pcm) > 32:
            from scipy import signal as sp_signal

            g = int(np.gcd(DEFAULT_SAMPLE_RATE, sr_in))
            pcm = sp_signal.resample_poly(pcm, up=DEFAULT_SAMPLE_RATE // g, down=sr_in // g).astype(np.float32)

        return np.clip(pcm, -0.99, 0.99).astype(np.float32)

    # ------------------------------------------------------------------
    # 4. Điều phối Thông minh & 4 Nghiệp vụ Trợ Lý Đạo Diễn Cáo Chao
    # ------------------------------------------------------------------

    def _dispatch_llm_query(
        self,
        system_prompt: str,
        user_prompt: str,
        client_temp_key: str = "",
        expect_json: bool = False,
        force_provider: Optional[str] = None,
    ) -> Tuple[str, str]:
        """
        Chọn nguồn trí tuệ tối ưu theo cấu hình người dùng (`google_api` vs `local_llm`),
        tự động dự phòng mượt sang Bộ não Cục bộ nếu mất mạng và đã tải gói Offline.
        Trả về `(response_text, provider_used)`.
        """
        cfg = self._load_raw_config()
        pref = force_provider or cfg["preferred_provider"]
        api_key = self.resolve_effective_api_key(client_temp_key)
        local_ok, _ = self.is_local_tier_installed(cfg["local_tier"])
        if not local_ok:
            for alt_k in LOCAL_BRAIN_TIERS:
                ok_a, _ = self.is_local_tier_installed(alt_k)
                if ok_a:
                    local_ok = True
                    break

        if pref == "google_api":
            if api_key:
                return self._generate_with_google_text(system_prompt, user_prompt, api_key, expect_json=expect_json), "google_api"
            if local_ok:
                return self._generate_with_local_llm(system_prompt, user_prompt), "local_llm"
            raise HTTPException(
                status_code=400,
                detail="Bạn đang chọn chế độ Đám mây Google nhưng chưa nhập API Key. Vui lòng nhập Key hoặc tải Bộ não Cục bộ trong Cài đặt.",
            )

        if pref == "local_llm":
            if local_ok:
                return self._generate_with_local_llm(system_prompt, user_prompt), "local_llm"
            if api_key:
                return self._generate_with_google_text(system_prompt, user_prompt, api_key, expect_json=expect_json), "google_api"
            raise HTTPException(
                status_code=400,
                detail="Bạn đang chọn Bộ não Cục bộ Offline nhưng chưa tải dữ liệu mô hình. Vui lòng mở Cài đặt -> bấm Tải Gói Nhẹ hoặc Gói Chuẩn.",
            )

        # Chế độ 'auto': Ưu tiên Google API (nhanh & không tốn RAM), nếu mất mạng/quá tải/timeout tự chuyển sang Local Offline
        if api_key:
            try:
                return self._generate_with_google_text(system_prompt, user_prompt, api_key, expect_json=expect_json), "google_api"
            except HTTPException as exc:
                if local_ok and exc.status_code in (429, 502, 503, 504):
                    return self._generate_with_local_llm(system_prompt, user_prompt), "local_llm"
                raise
        if local_ok:
            return self._generate_with_local_llm(system_prompt, user_prompt), "local_llm"

        raise HTTPException(
            status_code=400,
            detail="Đạo diễn Cáo Chao chưa được kết nối trí tuệ AI. Vui lòng mở mục Cài đặt để nhập Google API Key hoặc tải Bộ não Cục bộ Offline (1 chạm).",
        )

    def run_director_task(
        self,
        task_type: str,
        script_text: str,
        script_mode: str = "single",
        target_emotion: str = "normal",
        selected_profile: str = "",
        available_profiles: Optional[Dict] = None,
        custom_instruction: str = "",
        language: str = "vi",
        client_temp_key: str = "",
        lic_status: Optional[Dict] = None,
    ) -> Dict:
        """
        Thực thi nhiệm vụ của Đạo diễn Cáo Chao:
        - `act_direct`: Tự thêm thẻ diễn xuất, ngắt nhịp cảm xúc & phân vai đa nhân vật.
        - `polish_spoken`: Chuyển sang văn nói tự nhiên / biên tập theo lệnh / dịch khớp `.SRT`.
        - `scan_dict_and_safety`: Quét từ nước ngoài đề xuất Từ điển phát âm & viết lại mượt từ cấm nền tảng.
        - `character_emotion_prompts`: Gợi ý bộ 6 câu mồi chuẩn tính cách nhân vật cho Kho mẫu cảm xúc.
        """
        clean_task = (task_type or "act_direct").strip().lower()
        raw_in = (script_text or "").strip()
        profiles_map = available_profiles or {}

        if clean_task == "character_emotion_prompts":
            return self._task_character_emotion_prompts(
                profile_name=selected_profile,
                profiles_map=profiles_map,
                custom_instruction=custom_instruction,
                client_temp_key=client_temp_key,
            )

        if not raw_in and not (clean_task == "polish_spoken" and custom_instruction.strip()):
            raise HTTPException(status_code=400, detail="Vui lòng nhập nội dung kịch bản hoặc ý tưởng để Đạo diễn Cáo Chao xử lý.")

        if len(raw_in) > 16000:
            raise HTTPException(
                status_code=400,
                detail="Đoạn kịch bản gửi Đạo diễn AI quá dài (> 16.000 ký tự). Vui lòng chia theo từng cảnh/chương để đạt chất lượng diễn xuất tinh tế nhất.",
            )

        if clean_task == "scan_dict_and_safety":
            return self._task_scan_dict_and_safety(
                raw_text=raw_in,
                client_temp_key=client_temp_key,
                lic_status=lic_status,
            )

        if clean_task == "polish_spoken":
            return self._task_polish_spoken(
                raw_text=raw_in,
                script_mode=script_mode,
                target_emotion=target_emotion,
                custom_instruction=custom_instruction,
                language=language,
                client_temp_key=client_temp_key,
            )

        return self._task_act_direct(
            raw_text=raw_in,
            script_mode=script_mode,
            target_emotion=target_emotion,
            selected_profile=selected_profile,
            profiles_map=profiles_map,
            custom_instruction=custom_instruction,
            language=language,
            client_temp_key=client_temp_key,
        )

    def _task_act_direct(
        self,
        raw_text: str,
        script_mode: str,
        target_emotion: str,
        selected_profile: str,
        profiles_map: Dict,
        custom_instruction: str,
        language: str,
        client_temp_key: str,
    ) -> Dict:
        emo_lbl = EMOTION_PROFILES.get(resolve_base_emotion_key(target_emotion), EMOTION_PROFILES["normal"])["label"]
        is_srt = ("-->" in raw_text and bool(re.search(r"\d{2}:\d{2}:\d{2}", raw_text))) or script_mode == "srt"
        is_dialogue = script_mode == "dialogue"

        voice_roster_lines = []
        for v_name, v_meta in list(profiles_map.items())[:28]:
            cat = str((v_meta or {}).get("category") or "chung")
            emos = list(((v_meta or {}).get("emotions") or {"normal": ""}).keys())
            voice_roster_lines.append(f"- {v_name} (nhóm: {cat}, sắc thái sẵn có: {', '.join(emos[:6])})")
        roster_str = "\n".join(voice_roster_lines) if voice_roster_lines else f"- {selected_profile or 'Dẫn chuyện'}"

        emotion_names_vn = "bình thường, nhẹ nhàng, xúc động, buồn trầm, vui vẻ, hào hứng, tức giận, khóc sụt sịt, ngạc nhiên, thì thầm"

        if is_dialogue:
            mode_rule = (
                "Định dạng ĐẦU RA BẮT BUỘC là kịch bản Hội thoại Đa Vai, mỗi lượt thoại trên 1 dòng theo cú pháp:\n"
                "`[Tên Nhân Vật | sắc thái]: Lời thoại có gắn thẻ diễn xuất`\n"
                f"Chỉ chọn `Tên Nhân Vật` nằm trong Danh sách Kho Giọng sau:\n{roster_str}\n"
                f"Và chọn `sắc thái` phù hợp tâm lý câu nói trong nhóm: ({emotion_names_vn}). "
                "Tách riêng lời dẫn chuyện cho nhân vật Dẫn chuyện và lời trong ngoặc kép cho đúng nhân vật nói."
            )
        elif is_srt:
            mode_rule = (
                "Đầu vào là phụ đề `.SRT`. BẮT BUỘC GIỮ NGUYÊN 100% số thứ tự block và dòng mốc thời gian `00:00:xx,xxx --> 00:00:yy,yyy`, "
                "chỉ tinh chỉnh dấu câu nhấn nhá và chèn thẻ diễn xuất ngắn gọn vào dòng lời thoại."
            )
        else:
            mode_rule = (
                f"Giữ nguyên văn bản cho 1 giọng đọc ({selected_profile or 'Nhân vật chính'}) với tông chủ đạo `{emo_lbl}`. "
                "KHÔNG thêm tiền tố `[Tên nhân vật]:` ở đầu dòng nếu bản gốc không có."
            )

        sys_prompt = (
            "Bạn là Đạo Diễn Cáo Chao — đạo diễn lồng tiếng AI chuyên nghiệp của phòng thu ChaoStudio.\n"
            "Nhiệm vụ: Thổi hồn cảm xúc tự nhiên như diễn viên thật vào kịch bản mà KHÔNG làm sai lệch nội dung gốc.\n"
            "QUY TẮC:\n"
            f"1. Chỉ dùng các thẻ diễn xuất hợp lệ sau (đặt ở chỗ ngắt hơi tự nhiên, tiết chế tinh tế, không nhồi nhét mọi câu): {ALLOWED_ACTING_TAGS_DOC}.\n"
            "2. Tuyệt đối KHÔNG bịa thẻ tiếng Anh ngoài danh sách trên.\n"
            "3. Tinh chỉnh dấu `,`, `...` (ngập ngừng/lắng đọng), `!` (nhấn mạnh) để dẫn cao độ giọng đọc tự nhiên.\n"
            f"4. {mode_rule}\n"
            "5. Định dạng trả về văn bản thuần (KHÔNG bọc JSON, KHÔNG dùng markdown ```):\n"
            "Dòng đầu tiên ghi: GHI_CHU: <1 câu ngắn nhận xét cách đặt cảm xúc>\n"
            "Từ dòng thứ 2 trở đi: <toàn bộ kịch bản đã đạo diễn hoàn chỉnh>"
        )

        extra_req = f"\nYêu cầu riêng thêm từ người dùng: {custom_instruction.strip()}" if custom_instruction.strip() else ""
        usr_prompt = f"Kịch bản gốc cần đạo diễn cảm xúc:{extra_req}\n\n{raw_text}"

        raw_out, provider = self._dispatch_llm_query(
            system_prompt=sys_prompt,
            user_prompt=usr_prompt,
            client_temp_key=client_temp_key,
            expect_json=False,
        )

        final_script, note = _parse_note_and_script(
            raw_out,
            script_json_key="directed_script",
            default_note="Cáo Chao đã phân tích tâm lý câu thoại, thêm nhịp lấy hơi và điểm nhấn cảm xúc tự nhiên.",
        )

        # Dự phòng đảm bảo đúng cú pháp Đa Vai nếu Local LLM nhỏ quên ngoặc vuông
        if is_dialogue and "[" not in final_script and profiles_map:
            fallback_cast = auto_cast_raw_story_to_dialogue(
                final_script,
                available_profiles=profiles_map,
                default_narrator=selected_profile or None,
            )
            if fallback_cast.get("formatted_script"):
                final_script = fallback_cast["formatted_script"]

        added_tags = re.findall(r"\[(?:thở dài|sụt sịt|nghẹn giọng|cười|hừ giọng|ngạc nhiên|nghỉ\s+[0-9.]+s?|[^\[\]\n]+\|[^\[\]\n]+)\]", final_script, flags=re.IGNORECASE)
        return {
            "task_type": "act_direct",
            "provider": provider,
            "original_text": raw_text,
            "suggested_text": final_script,
            "director_note": note,
            "highlight_count": len(added_tags),
            "dictionary_suggestions": [],
            "safety_hits": [],
        }

    def _task_polish_spoken(
        self,
        raw_text: str,
        script_mode: str,
        target_emotion: str,
        custom_instruction: str,
        language: str,
        client_temp_key: str,
    ) -> Dict:
        is_srt = ("-->" in raw_text and bool(re.search(r"\d{2}:\d{2}:\d{2}", raw_text))) or script_mode == "srt"
        emo_lbl = EMOTION_PROFILES.get(resolve_base_emotion_key(target_emotion), EMOTION_PROFILES["normal"])["label"]
        lang_map = {"vi": "Tiếng Việt", "en": "Tiếng Anh", "zh": "Tiếng Trung", "ja": "Tiếng Nhật"}
        out_lang = lang_map.get((language or "vi").lower(), "Tiếng Việt")

        srt_clause = (
            "BẮT BUỘC giữ nguyên 100% số thứ tự và dòng thời gian `00:00:xx,xxx --> 00:00:yy,yyy` của file `.SRT`, "
            "đồng thời căn độ dài câu thoại gọn gàng vừa khít số giây hiển thị để không bị đọc gấp."
            if is_srt
            else "Chia câu vừa hơi thở tự nhiên của người nói, tránh câu ghép quá dài gây hụt hơi."
        )

        sys_prompt = (
            "Bạn là Đạo Diễn Cáo Chao — biên kịch và biên tập lời thoại phòng thu cao cấp.\n"
            f"Ngôn ngữ đầu ra: {out_lang}. Sắc thái hướng tới: {emo_lbl}.\n"
            "Nhiệm vụ: Biến văn viết cứng nhắc thành lời thoại văn nói tự nhiên, giàu hình ảnh và cuốn hút người nghe "
            "(hoặc thực hiện chính xác yêu cầu sáng tạo/dịch thuật người dùng giao).\n"
            f"- {srt_clause}\n"
            f"- Có thể kết hợp tinh tế các thẻ diễn xuất hợp lệ nếu phù hợp cảm xúc: {ALLOWED_ACTING_TAGS_DOC}.\n"
            "- Định dạng trả về văn bản thuần (KHÔNG bọc JSON, KHÔNG dùng markdown ```):\n"
            "Dòng đầu tiên ghi: GHI_CHU: <1 câu ngắn tóm tắt nội dung vừa biên tập>\n"
            "Từ dòng thứ 2 trở đi: <nội dung kịch bản hoàn chỉnh>"
        )

        if custom_instruction.strip() and raw_text:
            usr_prompt = f"Yêu cầu của người dùng: {custom_instruction.strip()}\n\nVăn bản hiện tại:\n{raw_text}"
        elif custom_instruction.strip():
            usr_prompt = f"Hãy sáng tác kịch bản lồng tiếng theo yêu cầu sau: {custom_instruction.strip()}"
        else:
            usr_prompt = f"Hãy chuyển đoạn văn bản sau thành lời thoại văn nói tự nhiên, mượt mà và truyền cảm hơn:\n\n{raw_text}"

        raw_out, provider = self._dispatch_llm_query(
            system_prompt=sys_prompt,
            user_prompt=usr_prompt,
            client_temp_key=client_temp_key,
            expect_json=False,
        )
        final_script, note = _parse_note_and_script(
            raw_out,
            script_json_key="polished_script",
            default_note="Cáo Chao đã biên tập lại câu chữ theo lối văn nói tự nhiên, dễ bắt cảm xúc.",
        )

        return {
            "task_type": "polish_spoken",
            "provider": provider,
            "original_text": raw_text,
            "suggested_text": final_script,
            "director_note": note,
            "highlight_count": max(1, abs(len(final_script.split()) - len(raw_text.split()))),
            "dictionary_suggestions": [],
            "safety_hits": [],
        }

    def _task_scan_dict_and_safety(
        self,
        raw_text: str,
        client_temp_key: str,
        lic_status: Optional[Dict] = None,
    ) -> Dict:
        scan_rep = scan_script_content(raw_text, lic_status=lic_status)
        existing_dict = {str(e.get("term") or "").strip().lower() for e in load_pronunciation_dict()}
        safety_hits = scan_rep.get("safe_word_matches") or []
        pre_cleaned = scan_rep.get("suggested_clean_text") or raw_text

        sys_prompt = (
            "Bạn là Đạo Diễn Cáo Chao — chuyên gia chuẩn hóa phát âm Tiếng Việt và tối ưu nội dung an toàn TikTok/YouTube.\n"
            "Thực hiện đồng thời 2 việc trên kịch bản:\n"
            "1. Tìm các từ Tiếng Anh, thương hiệu nước ngoài hoặc từ viết tắt xuất hiện trong kịch bản và gợi ý cách phiên âm Tiếng Việt dễ đọc chuẩn tự nhiên nhất (VD: `Livestream` -> `lai trờ rim`, `Marketing` -> `ma kết tinh`, `CEO` -> `xi i ô`).\n"
            "2. Nếu trong kịch bản có câu văn nhạy cảm/bạo lực/vi phạm chính sách nền tảng hoặc câu bị thay từ còn gượng, hãy viết lại câu đó thật mượt nghĩa, tự nhiên mà an toàn 100% với TikTok/YouTube (giữ nguyên mọi thẻ `[...]` nếu có).\n"
            'Trả về đúng JSON: `{"safe_fluent_script": "<toàn bộ kịch bản đã làm mượt từ nhạy cảm, giữ nguyên các từ tiếng Anh gốc để hệ thống tra từ điển>", '
            '"pronunciations": [{"term": "<từ gốc>", "pronunciation": "<phiên âm tiếng Việt>", "note": "<ghi chú ngắn>"}], '
            '"director_note": "<tóm tắt ngắn kết quả quét>"}`.'
        )

        hit_summary = (
            "Các từ nhạy cảm bộ lọc cơ sở đã phát hiện: "
            + ", ".join(f"'{h.get('term')}' (gợi ý: '{h.get('replacement')}')" for h in safety_hits)
            if safety_hits
            else "Kiểm tra thêm ngữ cảnh xem có cụm từ nhạy cảm ẩn nào dễ bị bóp tương tác TikTok/YouTube không."
        )
        usr_prompt = f"{hit_summary}\n\nKịch bản gốc:\n{raw_text}"

        raw_out, provider = self._dispatch_llm_query(
            system_prompt=sys_prompt,
            user_prompt=usr_prompt,
            client_temp_key=client_temp_key,
            expect_json=True,
        )
        parsed = _extract_json_block(raw_out)
        dict_suggestions: List[Dict] = []
        final_script = pre_cleaned
        note = "Cáo Chao đã rà soát từ mượn nước ngoài và độ an toàn nền tảng cho kịch bản."

        if parsed:
            cand_script = str(parsed.get("safe_fluent_script") or "").strip()
            if cand_script:
                final_script = cand_script
            if parsed.get("director_note"):
                note = str(parsed["director_note"]).strip()
            raw_prons = parsed.get("pronunciations")
            if isinstance(raw_prons, list):
                seen_terms = set(existing_dict)
                for item in raw_prons[:18]:
                    if not isinstance(item, dict):
                        continue
                    t_val = str(item.get("term") or "").strip()
                    p_val = str(item.get("pronunciation") or "").strip()
                    if not t_val or not p_val or len(t_val) < 2:
                        continue
                    if t_val.lower() in seen_terms or t_val.lower() == p_val.lower():
                        continue
                    seen_terms.add(t_val.lower())
                    dict_suggestions.append(
                        {
                            "term": t_val,
                            "pronunciation": p_val,
                            "note": str(item.get("note") or "Đề xuất bởi Đạo diễn Cáo Chao").strip()[:80],
                        }
                    )

        return {
            "task_type": "scan_dict_and_safety",
            "provider": provider,
            "original_text": raw_text,
            "suggested_text": final_script,
            "director_note": note,
            "highlight_count": len(dict_suggestions) + len(safety_hits),
            "dictionary_suggestions": dict_suggestions,
            "safety_hits": safety_hits,
        }

    def _task_character_emotion_prompts(
        self,
        profile_name: str,
        profiles_map: Dict,
        custom_instruction: str,
        client_temp_key: str,
    ) -> Dict:
        char_name = (profile_name or "Nhân vật").strip()
        p_entry = profiles_map.get(char_name) or {}
        cat = str(p_entry.get("category") or "chung")
        base_tx = str((p_entry.get("transcripts") or {}).get("normal") or "")

        target_emos = ["gentle", "emotional", "sad", "excited", "angry", "whisper"]
        sys_prompt = (
            "Bạn là Đạo Diễn Cáo Chao — chuyên gia thiết kế hồ sơ giọng nhân vật lồng tiếng.\n"
            "Hãy sáng tác 6 câu thoại mẫu Tiếng Việt (mỗi câu dài 18–28 từ, đọc khoảng 6–8.5 giây, giàu nhạc tính nguyên âm) "
            "phù hợp đúng khí chất, xưng hô và bối cảnh của nhân vật cho 6 sắc thái: "
            "`gentle` (Nhẹ nhàng), `emotional` (Xúc động nghẹn ngào), `sad` (Buồn trầm), `excited` (Hào hứng sôi nổi), `angry` (Tức giận đanh thép), `whisper` (Thì thầm bí mật).\n"
            'Trả về đúng JSON: `{"prompts": {"gentle": "...", "emotional": "...", "sad": "...", "excited": "...", "angry": "...", "whisper": "..."}, "persona_summary": "<mô tả ngắn chất giọng & tính cách nhân vật>"}`.'
        )
        usr_prompt = (
            f"Tên nhân vật: {char_name}\n"
            f" Phân nhóm: {cat}\n"
            f"Câu thoại mẫu gốc hiện có: {base_tx or '(chưa có)'}\n"
            f"Ghi chú tính cách thêm: {custom_instruction or 'Tự suy luận tự nhiên theo tên và câu mẫu gốc'}"
        )

        try:
            raw_out, provider = self._dispatch_llm_query(
                system_prompt=sys_prompt,
                user_prompt=usr_prompt,
                client_temp_key=client_temp_key,
                expect_json=True,
            )
            parsed = _extract_json_block(raw_out) or {}
        except HTTPException:
            # Nếu khách chưa bật AI, vẫn trả về bộ câu mẫu mặc định thông minh để không bao giờ bị chặn luồng
            parsed = {}
            provider = "builtin_preset"

        raw_map = parsed.get("prompts") if isinstance(parsed.get("prompts"), dict) else {}
        out_prompts: Dict[str, str] = {}
        for ek in target_emos:
            cand = str(raw_map.get(ek) or "").strip()
            if len(cand) >= 16:
                out_prompts[ek] = cand
            else:
                defaults = EMOTION_PROFILES.get(ek, {}).get("sample_prompts") or []
                out_prompts[ek] = defaults[0] if defaults else "Xin chào, đây là câu mẫu diễn xuất cảm xúc của nhân vật."

        return {
            "task_type": "character_emotion_prompts",
            "provider": provider,
            "profile_name": char_name,
            "persona_summary": str(parsed.get("persona_summary") or f"Bộ câu mồi diễn xuất chuẩn hóa riêng cho nhân vật {char_name}."),
            "prompts": out_prompts,
        }


# Singleton quản lý Đạo diễn Cáo Chao dùng chung toàn hệ thống
chao_director = ChaoAiDirectorManager()
