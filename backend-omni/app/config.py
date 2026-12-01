"""
================================================================================
MODULE: config.py (Quản lý Cấu hình & Hằng số Hệ thống)
ĐÂY LÀ MODULE GÌ:
    Nơi tập trung toàn bộ đường dẫn thư mục (samples, cache, bản build giao diện)
    và các ngưỡng thông số kỹ thuật cho xử lý âm thanh DSP cũng như mô hình AI.

HƯỚNG PHÁT TRIỂN TIẾP:
    - Đọc cấu hình động từ biến môi trường (.env) nếu triển khai lên máy chủ Cloud.
    - Bổ sung hằng số cấu hình cho các module tương lai (VD: thư mục lưu ảnh/video xuất ra,
      giới hạn độ dài kịch bản tối đa cho từng cấp người dùng).
================================================================================
"""

import os

# Thư mục gốc của toàn bộ dự án (ChaosCloneVoice/)
BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
PROJECT_ROOT = os.path.abspath(os.path.join(BACKEND_DIR, ".."))

# Đường dẫn kho mẫu giọng (.wav), file cấu hình nhân vật và bộ nhớ đệm đặc trưng giọng
SAMPLES_DIR = os.path.join(PROJECT_ROOT, "samples")
PROMPT_CACHE_DIR = os.path.join(SAMPLES_DIR, ".prompt_cache")
JOBS_DIR = os.path.join(SAMPLES_DIR, ".jobs")
MAX_STORED_JOBS = 15
PROFILES_FILE = os.path.join(SAMPLES_DIR, "profiles.json")

# Đường dẫn thư mục giao diện tĩnh sau khi chạy `npm run build` (phục vụ bản Production)
FRONTEND_DIST_DIR = os.path.join(PROJECT_ROOT, "frontend", "dist")

# Phiên bản định dạng cache (đổi chuỗi này nếu cập nhật thuật toán lọc mẫu giọng)
PROMPT_CACHE_VERSION = "v4_natural_55hz_vi"

# Cổng mặc định của ứng dụng ở chế độ Production (gộp Web + API trên cùng 1 cổng)
DEFAULT_APP_PORT = int(os.environ.get("CHAOS_PORT", "5173"))

# Tham số chuẩn hóa tín hiệu âm thanh (55Hz giữ trọn âm ngực trầm giọng nam/nữ tự nhiên)
DEFAULT_SAMPLE_RATE = 24000
REF_HIGHPASS_HZ = 55.0
OUT_HIGHPASS_HZ = 55.0
REF_MAX_DURATION_SEC = 10.5
REF_MIN_DURATION_SEC = 3.0
OUTPUT_PEAK_LIMIT = 0.92  # Tương đương khoảng -0.72 dBFS, ngăn chặn hoàn toàn clipping PCM_16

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

# Bảng thông số nhịp điệu, khoảng ngắt nghỉ (giây) & sắc thái âm học cho 7 chế độ Cảm xúc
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
    },
    "happy": {
        "label": "Vui vẻ",
        "speed_mul": 1.04,
        "comma_pause": 0.14,
        "period_pause": 0.25,
        "ellipsis_pause": 0.44,
        "exclaim_pause": 0.22,
        "instruct": None,
        "tremor": False,
        "auto_sniffle": False,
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
    },
    "sad": {
        "label": "Buồn trầm",
        "speed_mul": 0.93,
        "comma_pause": 0.26,
        "period_pause": 0.50,
        "ellipsis_pause": 0.78,
        "exclaim_pause": 0.45,
        "instruct": None,
        "tremor": False,
        "auto_sniffle": False,
    },
    "crying": {
        "label": "Khóc sụt sịt",
        "speed_mul": 0.90,
        "comma_pause": 0.30,
        "period_pause": 0.58,
        "ellipsis_pause": 0.86,
        "exclaim_pause": 0.50,
        "instruct": None,
        "tremor": True,
        "auto_sniffle": True,
    },
    "surprised": {
        "label": "Ngạc nhiên",
        "speed_mul": 1.03,
        "comma_pause": 0.15,
        "period_pause": 0.27,
        "ellipsis_pause": 0.48,
        "exclaim_pause": 0.23,
        "instruct": None,
        "tremor": False,
        "auto_sniffle": False,
    },
    "whisper": {
        "label": "Thì thầm",
        "speed_mul": 0.94,
        "comma_pause": 0.24,
        "period_pause": 0.42,
        "ellipsis_pause": 0.68,
        "exclaim_pause": 0.38,
        "instruct": "whisper",
        "tremor": False,
        "auto_sniffle": False,
    },
}

# Các mẫu câu ảo giác (hallucination) thường gặp của Whisper trên khoảng lặng/nhạc nền
WHISPER_HALLUCINATION_PATTERNS = [
    r"hãy\s+subscribe.*",
    r"đăng\s+ký\s+kênh.*",
    r"cảm\s+ơn\s+các\s+bạn\s+đã\s+xem\s+video.*",
    r"subtitles?\s+by.*",
    r"amara\.org.*",
]

# Khởi tạo sẵn các thư mục dữ liệu cần thiết
os.makedirs(SAMPLES_DIR, exist_ok=True)
os.makedirs(PROMPT_CACHE_DIR, exist_ok=True)
os.makedirs(JOBS_DIR, exist_ok=True)

