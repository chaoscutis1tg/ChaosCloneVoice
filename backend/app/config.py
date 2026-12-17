"""
================================================================================
MODULE: config.py (Quản lý Cấu hình & Hằng số Hệ thống)
ĐÂY LÀ MODULE GÌ:
    Nơi tập trung toàn bộ đường dẫn thư mục (samples, cache, bản build giao diện)
    và các ngưỡng thông số kỹ thuật cho xử lý âm thanh DSP cũng như mô hình AI.

HƯỚNG PHÁT TRIỂN TIẾP:
    - Đọc cấu hình động từ biến môi trường (.env) nếu triển khai lên máy chủ Cloud.
    - Bổ sung hằng số tinh chỉnh DSP chuyên sâu cho phòng thu lồng tiếng đa nhân vật.
================================================================================
"""

import json
import os
import sys

# Thư mục gốc của dự án (hỗ trợ cả chế độ phát triển lẫn chế độ nạp nhị phân mã hóa 100% trên RAM)
_THIS_FILE = globals().get("__file__") or ""
if _THIS_FILE and os.path.exists(_THIS_FILE):
    BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(_THIS_FILE), ".."))
    _DEFAULT_ROOT = os.path.abspath(os.path.join(BACKEND_DIR, ".."))
else:
    _DEFAULT_ROOT = os.path.abspath(os.environ.get("CHAOS_APP_ROOT") or os.getcwd())
    BACKEND_DIR = os.path.join(_DEFAULT_ROOT, "backend")

PROJECT_ROOT = os.path.abspath(os.environ.get("CHAOS_APP_ROOT") or _DEFAULT_ROOT)

# Thương hiệu sản phẩm thương mại thống nhất
BRAND_NAME = "ChaoStudio"
APP_VERSION = "3.7 Commercial"
APP_BUILD_TAG = "v3.7.0"
GITHUB_RELEASE_REPO = os.environ.get("CHAOS_UPDATE_REPO", "chaoscutis1tg/ChaosCloneVoice").strip()

# Đường dẫn kho mẫu giọng (.wav), file cấu hình nhân vật, bản quyền, pháp lý & cập nhật tự động
SAMPLES_DIR = os.path.join(PROJECT_ROOT, "samples")
PROMPT_CACHE_DIR = os.path.join(SAMPLES_DIR, ".prompt_cache")
BOT_TTS_CACHE_DIR = os.path.join(SAMPLES_DIR, ".bot_tts_cache")
BOT_API_CONFIG_FILE = os.path.join(SAMPLES_DIR, ".bot_api_config.json")
AI_DIRECTOR_CONFIG_FILE = os.path.join(SAMPLES_DIR, ".ai_director_config.json")
AI_MODELS_DIR = os.path.join(SAMPLES_DIR, ".ai_models")
JOBS_DIR = os.path.join(SAMPLES_DIR, ".jobs")
LOGS_DIR = os.path.join(SAMPLES_DIR, ".logs")
EXPORTS_DIR = os.path.join(SAMPLES_DIR, ".exports")
EMOTION_FORGE_DIR = os.path.join(EXPORTS_DIR, "emotion_forge")
EMOTION_BANK_BAKE_DIR = os.path.join(EXPORTS_DIR, "emotion_bank_bake")
UPDATES_DIR = os.path.join(SAMPLES_DIR, ".updates")
PRODUCTION_DIR = os.path.join(PROJECT_ROOT, "production")
PRODUCTION_DESKTOP_DIR = os.path.join(PRODUCTION_DIR, "Ban_Ung_Dung_1_May")
PRODUCTION_WEB_LAN_DIR = os.path.join(PRODUCTION_DIR, "Ban_Web_Mang_LAN")
MAX_STORED_JOBS = 20
PROFILES_FILE = os.path.join(SAMPLES_DIR, "profiles.json")
PRONUNCIATION_DICT_FILE = os.path.join(SAMPLES_DIR, "pronunciation_dict.json")
CONTENT_FILTERS_FILE = os.path.join(SAMPLES_DIR, "content_filters.json")
STUDIO_DRAFTS_FILE = os.path.join(SAMPLES_DIR, ".studio_drafts.json")
VENDOR_CONTACT_FILE = os.path.join(SAMPLES_DIR, "vendor_contact.json")
LICENSE_FILE = os.path.join(SAMPLES_DIR, ".license.json")
LICENSE_APP_FILE = os.path.join(SAMPLES_DIR, ".license_app.json")
LICENSE_WEB_FILE = os.path.join(SAMPLES_DIR, ".license_web.json")
LICENSE_LEDGER_FILE = os.path.join(SAMPLES_DIR, ".license_ledger.json")
LEGAL_CONSENT_FILE = os.path.join(SAMPLES_DIR, ".legal_consent.json")
LEGAL_CONSENT_APP_FILE = os.path.join(SAMPLES_DIR, ".legal_consent_app.json")
LEGAL_CONSENT_WEB_FILE = os.path.join(SAMPLES_DIR, ".legal_consent_web.json")
SELLER_PRIVATE_KEY_FILE = os.path.join(PROJECT_ROOT, ".seller_private_key.json")
_ENV_ICON = os.environ.get("CHAOS_ICON_PATH", "").strip()
APP_ICON_FILE = (
    _ENV_ICON
    if (_ENV_ICON and os.path.isfile(_ENV_ICON))
    else os.path.join(BACKEND_DIR, "app", "assets", "chaostudio.ico")
)
_ENV_EXE = os.environ.get("CHAOS_EXE_PATH", "").strip()
DESKTOP_EXE_FILE = (
    _ENV_EXE
    if (_ENV_EXE and os.path.isfile(_ENV_EXE))
    else os.path.join(PROJECT_ROOT, "ChaoStudio.exe")
)
EDITION_MODE_FILE = os.path.join(BACKEND_DIR, "app", "edition_mode.json")


def get_deployment_mode() -> str:
    """
    Xác định chế độ vận hành của bản cài đặt hiện tại:
    - `'desktop'` : Bản Ứng Dụng Cá Nhân (Khóa cứng chỉ chạy cục bộ 1 máy `127.0.0.1`, không phát LAN).
    - `'web_lan'` : Bản Web Phòng Thu (Cho phép kết nối nhiều máy qua mạng nội bộ LAN `0.0.0.0`).
    """
    mem_locked = str(getattr(sys, "_chaos_locked_edition", "") or "").strip().lower()
    if mem_locked in ("desktop", "web_lan"):
        return mem_locked

    if os.path.isfile(EDITION_MODE_FILE):
        try:
            with open(EDITION_MODE_FILE, "r", encoding="utf-8") as f:
                cfg = json.load(f)
            locked_mode = str(cfg.get("deployment_mode", "")).strip().lower()
            if locked_mode in ("desktop", "web_lan"):
                return locked_mode
        except Exception:
            pass

    env_mode = os.environ.get("CHAOS_RUNTIME_MODE", "").strip().lower()
    if env_mode in ("desktop", "web_lan"):
        return env_mode
    return "web_lan"


def get_active_license_file(deployment_mode: str = "") -> str:
    """Trả về đường dẫn file lưu License riêng biệt của Bản Ứng Dụng (`desktop`) hoặc Bản Web (`web_lan`)."""
    mode = (deployment_mode or get_deployment_mode()).strip().lower()
    return LICENSE_APP_FILE if mode == "desktop" else LICENSE_WEB_FILE


def get_active_legal_consent_file(deployment_mode: str = "") -> str:
    """Trả về đường dẫn file lưu biên bản đồng ý Điều khoản riêng theo từng phiên bản."""
    mode = (deployment_mode or get_deployment_mode()).strip().lower()
    return LEGAL_CONSENT_APP_FILE if mode == "desktop" else LEGAL_CONSENT_WEB_FILE

# Giới hạn an toàn Production chống quá tải RAM / VRAM khi chạy thương mại dài ngày
MAX_SCRIPT_CHARS = 45000
MAX_SCRIPT_LINES = 300
MAX_CONCURRENT_INFERENCE_WAITERS = 18
MAX_BOT_TTS_CACHE_ITEMS = 120
MAX_UPLOAD_BYTES = 30 * 1024 * 1024  # 30 MB (giọng mẫu tham chiếu)
MAX_TRANSCRIBE_UPLOAD_BYTES = 120 * 1024 * 1024  # 120 MB (file âm thanh/video dài cần tách lời)

# Đường dẫn thư mục giao diện tĩnh sau khi chạy `npm run build` (phục vụ bản Production)
FRONTEND_DIST_DIR = os.path.join(PROJECT_ROOT, "frontend", "dist")

# Phiên bản định dạng cache (đổi chuỗi này nếu cập nhật thuật toán lọc mẫu giọng)
PROMPT_CACHE_VERSION = "v8_true_clone_fidelity_aligned"

# Cổng mặc định của ứng dụng ở chế độ Production (gộp Web + API trên cùng 1 cổng)
DEFAULT_APP_PORT = int(os.environ.get("CHAOS_PORT", "5173"))

# Tham số chuẩn hóa tín hiệu âm thanh (Lõi AI 24kHz -> Xuất bản chuẩn Phòng thu Video/YouTube/CapCut 48kHz)
DEFAULT_SAMPLE_RATE = 24000
OUTPUT_SAMPLE_RATE = 48000
STUDIO_ROOM_TONE_DBFS = -64.0
REF_HIGHPASS_HZ = 45.0
OUT_HIGHPASS_HZ = 45.0
REF_MAX_DURATION_SEC = 10.5
REF_MIN_DURATION_SEC = 3.0
OUTPUT_PEAK_LIMIT = 0.92  # Tương đương khoảng -0.72 dBFS, ngăn chặn hoàn toàn clipping PCM_16
TARGET_LUFS = -16.0  # Chuẩn âm lượng phát thanh đồng đều YouTube / TikTok / Podcast (-16 LUFS)

# Phân nhóm danh mục Kho Giọng và preset Hiệu ứng Không gian Giọng (Voice Space FX)
VOICE_CATEGORIES = ["all", "male", "female", "narrator", "historical", "npc"]
VOICE_FX_PRESETS = {"clean", "broadcast", "mythic", "telephone"}

# Danh sách 13 thẻ phi ngôn ngữ hợp lệ duy nhất được mô hình OmniVoice huấn luyện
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

# Ánh xạ các thẻ diễn xuất Tiếng Việt thân thiện sang thẻ phi ngôn ngữ gốc của OmniVoice
VIETNAMESE_NONVERBAL_ALIASES = {
    "thở dài": "sigh",
    "tho dai": "sigh",
    "cười": "laughter",
    "bật cười": "laughter",
    "cuoi": "laughter",
    "laugh": "laughter",
    "hừ giọng": "dissatisfaction-hnn",
    "hừ": "dissatisfaction-hnn",
    "gằn giọng": "dissatisfaction-hnn",
    "hu giong": "dissatisfaction-hnn",
    "ngạc nhiên": "surprise-ah",
    "thảng thốt": "surprise-ah",
    "ngac nhien": "surprise-ah",
    "ồ": "surprise-oh",
    "hỏi nhẹ": "question-ah",
}

# Bảng thông số nhịp điệu, khoảng ngắt nghỉ (giây), công thức điêu khắc cảm xúc & câu mẫu gợi ý cho 10 sắc thái chuẩn
# (Thiết kế ưu tiên giữ nguyên 100% âm sắc giọng mẫu gốc - Formant-Preserving Prosody)
EMOTION_PROFILES = {
    "normal": {
        "label": "Bình thường",
        "speed_mul": 1.00,
        "comma_pause": 0.18,
        "period_pause": 0.34,
        "ellipsis_pause": 0.58,
        "exclaim_pause": 0.30,
        "instruct": None,
        "tremor": False,
        "auto_sniffle": False,
        "forge_pitch_st": 0.0,
        "forge_warmth": 0.0,
        "forge_tremor": 0.0,
        "sample_prompts": [
            "Xin chào các bạn, hôm nay chúng ta sẽ cùng khám phá một câu chuyện rất thú vị và ý nghĩa.",
            "Cảm ơn mọi người đã dành thời gian lắng nghe chia sẻ hôm nay, chúc các bạn một ngày làm việc hiệu quả.",
        ],
    },
    "gentle": {
        "label": "Nhẹ nhàng",
        "speed_mul": 0.93,
        "comma_pause": 0.24,
        "period_pause": 0.44,
        "ellipsis_pause": 0.72,
        "exclaim_pause": 0.38,
        "instruct": None,
        "tremor": False,
        "auto_sniffle": False,
        "forge_pitch_st": -0.25,
        "forge_warmth": 0.58,
        "forge_tremor": 0.0,
        "sample_prompts": [
            "Bạn cứ thong thả nghỉ ngơi một chút nhé, ngoài kia gió chiều đang rất êm và mọi chuyện rồi sẽ ổn cả thôi.",
            "Đêm đã khuya rồi, hãy nhắm mắt lại và để lòng mình thật bình yên sau một ngày dài vất vả nhé.",
            "Có những điều bình dị quanh ta nhưng khi chậm lại một nhịp, ta mới thấy lòng mình ấm áp đến lạ.",
        ],
    },
    "emotional": {
        "label": "Xúc động",
        "speed_mul": 0.91,
        "comma_pause": 0.28,
        "period_pause": 0.52,
        "ellipsis_pause": 0.80,
        "exclaim_pause": 0.44,
        "instruct": None,
        "tremor": False,
        "auto_sniffle": False,
        "forge_pitch_st": -0.42,
        "forge_warmth": 0.44,
        "forge_tremor": 0.46,
        "sample_prompts": [
            "Thật lòng cảm ơn bạn đã luôn ở lại bên mình trong những ngày khó khăn nhất... mình thực sự không biết phải nói sao cho hết.",
            "Nhìn lại chặng đường đã đi qua, có những khoảnh khắc tưởng chừng không vượt nổi, vậy mà hôm nay chúng ta đã làm được rồi.",
            "Bao nhiêu năm xa quê, hôm nay nghe lại tiếng gọi thân thương ấy mà sống mũi cứ cay cay lúc nào chẳng hay.",
        ],
    },
    "sad": {
        "label": "Buồn trầm",
        "speed_mul": 0.91,
        "comma_pause": 0.27,
        "period_pause": 0.52,
        "ellipsis_pause": 0.80,
        "exclaim_pause": 0.45,
        "instruct": None,
        "tremor": False,
        "auto_sniffle": False,
        "forge_pitch_st": -0.85,
        "forge_warmth": 0.50,
        "forge_tremor": 0.18,
        "sample_prompts": [
            "Chiều nay phố cũ vắng lặng quá... người từng hứa đi cùng nhau đến cuối con đường, giờ cũng chỉ còn lại trong ký ức.",
            "Hóa ra có những cuộc chia tay chẳng một lời trách móc, chỉ là hai người lặng lẽ rời xa nhau mãi mãi.",
            "Mưa ngoài hiên vẫn rơi đều như thế, chỉ có lòng người là chẳng còn nguyên vẹn như những ngày đầu tiên.",
        ],
    },
    "happy": {
        "label": "Vui vẻ",
        "speed_mul": 1.05,
        "comma_pause": 0.14,
        "period_pause": 0.25,
        "ellipsis_pause": 0.44,
        "exclaim_pause": 0.22,
        "instruct": None,
        "tremor": False,
        "auto_sniffle": False,
        "forge_pitch_st": 0.72,
        "forge_warmth": -0.28,
        "forge_tremor": 0.0,
        "sample_prompts": [
            "Chào buổi sáng cả nhà ơi! Hôm nay thời tiết tuyệt đẹp luôn, chúc mọi người một ngày tràn đầy niềm vui và may mắn nhé!",
            "Tin vui tới rồi bạn ơi, kế hoạch của tụi mình đã thành công tốt đẹp, tối nay nhất định phải gặp nhau ăn mừng thôi!",
            "Nghe câu chuyện của bạn mà mình vui lây luôn ấy, đúng là một khởi đầu không thể tuyệt vời hơn!",
        ],
    },
    "excited": {
        "label": "Hào hứng",
        "speed_mul": 1.11,
        "comma_pause": 0.12,
        "period_pause": 0.21,
        "ellipsis_pause": 0.38,
        "exclaim_pause": 0.18,
        "instruct": None,
        "tremor": False,
        "auto_sniffle": False,
        "forge_pitch_st": 1.32,
        "forge_warmth": -0.48,
        "forge_tremor": 0.0,
        "sample_prompts": [
            "Không thể tin nổi các bạn ơi! Giây phút chúng ta chờ đợi suốt bao lâu nay cuối cùng đã bùng nổ ngay tại đây rồi!",
            "Tuyệt vời quá anh em ơi! Chuẩn bị sẵn sàng chưa nào, hành trình hấp dẫn nhất năm chính thức bắt đầu ngay bây giờ!",
            "Cơ hội có một không hai đã mở ra ngay trước mắt rồi, hãy cùng bứt phá hết mình ngay hôm nay nhé!",
        ],
    },
    "angry": {
        "label": "Tức giận",
        "speed_mul": 1.06,
        "comma_pause": 0.12,
        "period_pause": 0.19,
        "ellipsis_pause": 0.36,
        "exclaim_pause": 0.16,
        "instruct": None,
        "tremor": False,
        "auto_sniffle": False,
        "forge_pitch_st": 0.38,
        "forge_warmth": -0.55,
        "forge_tremor": 0.0,
        "sample_prompts": [
            "Tôi đã nhắc đi nhắc lại chuyện này quá nhiều lần rồi! Tại sao đến giờ phút này mọi thứ vẫn chưa đâu vào đâu hả?",
            "Đủ rồi, đừng tìm thêm bất kỳ lý do nào nữa! Hãy nhìn thẳng vào sự thật và chịu trách nhiệm về việc mình làm đi!",
        ],
    },
    "crying": {
        "label": "Khóc sụt sịt",
        "speed_mul": 0.89,
        "comma_pause": 0.30,
        "period_pause": 0.58,
        "ellipsis_pause": 0.86,
        "exclaim_pause": 0.50,
        "instruct": None,
        "tremor": True,
        "auto_sniffle": True,
        "forge_pitch_st": -0.32,
        "forge_warmth": 0.35,
        "forge_tremor": 0.85,
        "sample_prompts": [
            "[sụt sịt] Mình đã cố gắng kìm nén suốt cả quãng đường về... [nghẹn giọng] nhưng sao nước mắt cứ rơi mãi không dừng được.",
            "[sụt sịt] Xin lỗi vì đã không giữ được bình tĩnh, mình thương mọi người nhiều lắm mà chẳng giúp được gì hơn.",
        ],
    },
    "surprised": {
        "label": "Ngạc nhiên",
        "speed_mul": 1.04,
        "comma_pause": 0.15,
        "period_pause": 0.27,
        "ellipsis_pause": 0.48,
        "exclaim_pause": 0.23,
        "instruct": None,
        "tremor": False,
        "auto_sniffle": False,
        "forge_pitch_st": 1.02,
        "forge_warmth": -0.22,
        "forge_tremor": 0.0,
        "sample_prompts": [
            "[ngạc nhiên] Ủa thật vậy luôn hả? Chuyện lớn như thế này mà bạn giấu kín đến tận hôm nay mới chịu bật mí sao!",
            "Trời ơi bất ngờ quá, mình hoàn toàn không nghĩ kết quả lại xoay chuyển ngoạn mục đến mức này luôn!",
        ],
    },
    "whisper": {
        "label": "Thì thầm",
        "speed_mul": 0.93,
        "comma_pause": 0.24,
        "period_pause": 0.42,
        "ellipsis_pause": 0.68,
        "exclaim_pause": 0.38,
        "instruct": None,
        "tremor": False,
        "auto_sniffle": False,
        "forge_pitch_st": -0.18,
        "forge_warmth": 0.75,
        "forge_tremor": 0.0,
        "sample_prompts": [
            "Suỵt, nói khẽ thôi nhé, đừng để ai nghe thấy câu chuyện bí mật mà mình sắp kể cho bạn ngay sau đây.",
            "Bước thật nhẹ thôi bạn ơi, cả căn phòng đang chìm trong yên tĩnh, chỉ một tiếng động nhỏ cũng làm họ thức giấc đấy.",
        ],
    },
}

# Các mẫu câu ảo giác quảng cáo / phụ đề YouTube thường gặp của Whisper trên khoảng lặng hoặc tiếng ồn nền
# (Thiết kế cắt theo từng mệnh đề/câu để bóc sạch vế ảo giác mà vẫn giữ nguyên lời thoại thật đi kèm)
WHISPER_HALLUCINATION_PATTERNS = [
    r"[^.!?…\n]*\bhãy\s+(?:subscribe|sub\b|đăng\s*ký|nhấn\s*đăng\s*ký|bấm\s*đăng\s*ký|bấm\s*like|nhấn\s*like|like\s+và)[^.!?…\n]*[.!?…]?",
    r"[^.!?…\n]*\b(?:subscribe|đăng\s+ký)\s+(?:cho\s+)?kênh\b[^.!?…\n]*[.!?…]?",
    r"[^.!?…\n]*\bghiền\s+mì\s+gõ\b[^.!?…\n]*[.!?…]?",
    r"[^.!?…\n]*\bla\s+la\s+school\b[^.!?…\n]*[.!?…]?",
    r"[^.!?…\n]*\bpops\s+kids?\b[^.!?…\n]*[.!?…]?",
    r"[^.!?…\n]*\bđể\s+không\s+bỏ\s+lỡ\s+những\s+video\b[^.!?…\n]*[.!?…]?",
    r"[^.!?…\n]*\bcảm\s+ơn\s+(?:các\s+bạn|quý\s+vị)\s+đã\s+(?:xem|theo\s+dõi|đón\s+xem|lắng\s+nghe)\s+video\b[^.!?…\n]*[.!?…]?",
    r"[^.!?…\n]*\bhẹn\s+gặp\s+lại\s+(?:các\s+bạn|quý\s+vị)\s+(?:trong|ở)\s+(?:những\s+)?video\b[^.!?…\n]*[.!?…]?",
    r"[^.!?…\n]*\bnhấn\s+chuông\s+thông\s+báo\b[^.!?…\n]*[.!?…]?",
    r"[^.!?…\n]*\bsubtitles?\s+by\b[^.!?…\n]*[.!?…]?",
    r"[^.!?…\n]*\bamara\.org\b[^.!?…\n]*[.!?…]?",
    r"[^.!?…\n]*\bthank(?:s|\s+you)\s+for\s+watching\b[^.!?…\n]*[.!?…]?",
    r"[^.!?…\n]*\bcheering\s+and\s+applause\b[^.!?…\n]*[.!?…]?",
]

# Bộ Phong cách Biến đổi Giọng & Diễn xuất (Voice-to-Voice Style Transfer Presets)
VOICE_STYLE_PRESETS = {
    "keep_natural": {
        "label": "Tự nhiên gốc (Chuẩn phòng thu)",
        "description": "Giữ nhịp đọc tự nhiên, trong trẻo và trung thực nhất với màu giọng đích",
        "emotion": "normal",
        "speed_mul": 1.00,
        "temperature": 0.30,
        "guidance_scale": 2.48,
        "voice_fx": "clean",
        "gap_sec": 0.36,
    },
    "movie_recap": {
        "label": "Thuyết minh Phim / Review Kịch tính",
        "description": "Tiết tấu cuốn hút, dày giọng phát thanh, dứt khoát chuẩn kênh Review Phim",
        "emotion": "normal",
        "speed_mul": 1.08,
        "temperature": 0.32,
        "guidance_scale": 2.48,
        "voice_fx": "broadcast",
        "gap_sec": 0.24,
    },
    "podcast_warm": {
        "label": "Podcast / Tâm sự Đêm khuya",
        "description": "Trầm ấm, chậm rãi, giàu chiều sâu cảm xúc và nhịp lấy hơi tự nhiên",
        "emotion": "sad",
        "speed_mul": 0.95,
        "temperature": 0.33,
        "guidance_scale": 2.45,
        "voice_fx": "broadcast",
        "gap_sec": 0.50,
    },
    "news_anchor": {
        "label": "Phát thanh viên / Bản tin Chuyên nghiệp",
        "description": "Phát âm đĩnh đạc, rõ nét từng chữ, âm lượng phát sóng chuẩn mực",
        "emotion": "normal",
        "speed_mul": 1.03,
        "temperature": 0.28,
        "guidance_scale": 2.55,
        "voice_fx": "broadcast",
        "gap_sec": 0.32,
    },
    "epic_historical": {
        "label": "Cổ trang / Sử thi Hào hùng",
        "description": "Khí thế uy nghiêm, đanh thép kết hợp không gian vang thần thoại sử thi",
        "emotion": "angry",
        "speed_mul": 0.98,
        "temperature": 0.34,
        "guidance_scale": 2.45,
        "voice_fx": "mythic",
        "gap_sec": 0.40,
    },
    "happy_commercial": {
        "label": "Quảng cáo / TVC Tươi sáng Năng lượng",
        "description": "Giọng tươi vui, hào hứng, tiết tấu linh hoạt thu hút người nghe",
        "emotion": "happy",
        "speed_mul": 1.06,
        "temperature": 0.36,
        "guidance_scale": 2.40,
        "voice_fx": "broadcast",
        "gap_sec": 0.24,
    },
    "emotional_drama": {
        "label": "Tự sự Xúc động / Nghẹn ngào",
        "description": "Nhịp đọc sâu lắng, rung cảm xúc tự nhiên cho cảnh phim bi / tâm trạng",
        "emotion": "crying",
        "speed_mul": 0.92,
        "temperature": 0.36,
        "guidance_scale": 2.40,
        "voice_fx": "clean",
        "gap_sec": 0.54,
    },
    "mystery_whisper": {
        "label": "Thì thầm Bí ẩn / Kể chuyện Đêm",
        "description": "Hơi thở cận mic nhỏ nhẹ, hồi hộp cho truyện trinh thám / bí ẩn",
        "emotion": "whisper",
        "speed_mul": 0.94,
        "temperature": 0.32,
        "guidance_scale": 2.42,
        "voice_fx": "clean",
        "gap_sec": 0.46,
    },
    "radio_comms": {
        "label": "Bộ đàm / Liên lạc Radio Tác chiến",
        "description": "Màu âm bộ đàm dải hẹp kết hợp giọng nói dứt khoát cho phim / game",
        "emotion": "angry",
        "speed_mul": 1.04,
        "temperature": 0.32,
        "guidance_scale": 2.45,
        "voice_fx": "telephone",
        "gap_sec": 0.26,
    },
}

# 4 ngôn ngữ đầu ra chính thức được hỗ trợ tạo giọng giữ nguyên màu âm nhân vật đã clone
SUPPORTED_LANGUAGES = {
    "vi": "Tiếng Việt",
    "en": "Tiếng Anh (English)",
    "zh": "Tiếng Trung (中文)",
    "ja": "Tiếng Nhật (日本語)",
}

# Các nhóm tính năng nâng cao dùng cho phân tầng gói Key Cơ Bản / VIP (mặc định mở 100%)
PREMIUM_FEATURE_KEYS = {
    "ai_director": "Đạo diễn Cáo Chao AI & Diễn xuất Điện ảnh",
    "multilingual": "Đa ngôn ngữ (Anh / Trung / Nhật)",
    "multi_speaker": "Hội thoại Đa Vai & Chia vai tự động",
    "voice_changer_blend": "Đổi giọng, Pha giọng & Tách lời Audio",
    "pro_export_queue": "Hàng đợi Đa Tập & Xuất Timeline Premiere / CapCut",
}

# Chỉ dẫn đạo diễn giọng nói chi tiết theo từng sắc thái cảm xúc (phục vụ Diễn xuất Điện ảnh & Đúc Bộ Mẫu Cảm Xúc)
EMOTION_ACTING_DIRECTIVES = {
    "normal": "Đọc tự nhiên, rõ chữ, nhịp thở điềm đạm, truyền cảm vừa phải như người thật trò chuyện.",
    "gentle": "Đọc thật nhẹ nhàng, êm ái, hơi thở mềm mại ấm áp, hạ nhẹ âm lượng cuối câu đầy vỗ về.",
    "emotional": "Đọc sâu lắng, xúc động nghẹn ngào từ đáy lòng, nhịp chậm lại ở những từ trọng tâm, hơi rung nhẹ nơi cổ họng.",
    "sad": "Đọc buồn trầm lắng, nhịp buông chậm, giọng hơi chùng xuống mang nỗi niềm tâm sự xót xa.",
    "happy": "Đọc tươi tắn, rạng rỡ như đang mỉm cười khi nói, âm điệu sáng, linh hoạt và giàu thiện cảm.",
    "excited": "Đọc hào hứng, bùng nổ năng lượng, tiết tấu sôi nổi cuốn hút, nhấn mạnh đầy phấn khích.",
    "angry": "Đọc đanh thép, gằn giọng dứt khoát, nhấn mạnh trọng âm đầy uy lực và bức xúc rõ rệt.",
    "crying": "Đọc trong trạng thái bật khóc nghẹn ngào, giọng run rẩy đứt quãng, nén tiếng nấc chân thật.",
    "surprised": "Đọc thảng thốt, bật cao giọng bất ngờ ở đầu câu, nhịp nhấn đầy kinh ngạc.",
    "whisper": "Đọc thì thầm nhỏ nhẹ sát micro, nhiều hơi gió bí ẩn, khẽ khàng như sợ người khác nghe thấy.",
}

# Khởi tạo sẵn các thư mục dữ liệu cần thiết
os.makedirs(SAMPLES_DIR, exist_ok=True)
os.makedirs(PROMPT_CACHE_DIR, exist_ok=True)
os.makedirs(AI_MODELS_DIR, exist_ok=True)
os.makedirs(JOBS_DIR, exist_ok=True)
os.makedirs(LOGS_DIR, exist_ok=True)
os.makedirs(EXPORTS_DIR, exist_ok=True)

