"""
================================================================================
PACKAGE: backend/app
MÔ TẢ:
    Hệ thống lõi Backend của ứng dụng ChaoStudio (Phòng thu & Sản xuất Giọng Thoại AI).
    Thiết kế theo kiến trúc phân tầng Module (Modular Architecture) tách biệt rõ ràng:
    Cấu hình & Bản quyền -> Xử lý kịch bản Tiếng Việt -> Xử lý tín hiệu DSP ->
    Phân tích âm học -> Động cơ giọng AI -> Điều phối Job chạy ngầm -> API & Đóng gói.

SƠ ĐỒ 12 MODULE CHỨC NĂNG TRONG `backend/app/`:
    - config.py         : Đường dẫn hệ thống, phiên bản (`desktop` / `web_lan`) và hằng số DSP/AI.
    - licensing.py      : Định danh phần cứng HWID (`CS-...`), ký & xác thực License Key RSA-2048 Offline.
    - network.py        : Quản lý CORS/PNA mạng nội bộ LAN, tường lửa và chẩn đoán phần cứng GPU.
    - text_processor.py : Chuẩn hóa số/ngày/tiền tệ Tiếng Việt, tách truyện dài, kịch bản đa vai & phụ đề `.SRT`.
    - audio_dsp.py      : Khử nhiễu phổ, cân bằng âm sắc, lọc fizz cao tần, chuẩn hóa `-16 LUFS` & Voice FX.
    - audio_analyzer.py : Đo đạc thông số âm học (LUFS, F0, RMS/Peak dBFS, SNR, phân bố dải tần...).
    - engine.py         : Quản lý vòng đời mô hình giọng nói, bộ nhớ đệm LRU và tổng hợp theo từng vế cảm xúc.
    - job_manager.py    : Hàng đợi chạy ngầm bền vững, ghép file Master, xuất `.SRT`/`.WAV`/`.MP3`/`.ZIP` & lịch sử 20 phiên.
    - routes.py         : Định nghĩa toàn bộ REST API phục vụ giao diện phòng thu & trung tâm phát hành.
    - packager.py       : Biên dịch & đóng gói mã hóa 256-bit In-Memory Single-EXE cho 2 bản thương mại + CI Release.
    - desktop_app.py    : Khởi chạy cửa sổ Desktop Native (`pywebview` + Win32 3D Icon) khóa cục bộ `127.0.0.1`.
    - main.py           : Khởi tạo FastAPI Server, chốt chặn bảo mật LAN/Desktop và phục vụ SPA từ ổ đĩa hoặc RAM.

HƯỚNG PHÁT TRIỂN TIẾP CHO KỸ SƯ KẾ NHIỆM:
    - Mở rộng thêm cảm xúc hoặc hiệu ứng phòng thu: Khai báo tại `config.py` (`EMOTION_PROFILES` / `VOICE_FX_PRESETS`)
      và xử lý DSP tương ứng tại `audio_dsp.py`.
    - Tích hợp thêm động cơ giọng nói mới: Kế thừa giao diện `synthesize()` của `VoiceCloneEngine` trong `engine.py`
      mà không cần sửa đổi tầng `job_manager.py`, `audio_dsp.py` hay giao diện Frontend.
================================================================================
"""


