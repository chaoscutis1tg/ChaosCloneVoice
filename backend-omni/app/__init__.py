"""
================================================================================
PACKAGE: backend-omni/app
MÔ TẢ:
    Hệ thống lõi Backend của ứng dụng Chaos Studio (Lồng tiếng & Sao chép giọng AI).
    Được thiết kế theo kiến trúc phân tầng Module (Modular Architecture) giúp tách biệt
    rõ ràng giữa: Cấu hình -> Xử lý văn bản -> Xử lý tín hiệu DSP -> Phân tích âm học
    -> Động cơ AI (OmniVoice) -> Giao tiếp mạng LAN & API.

SƠ ĐỒ CÁC MODULE TRONG PACKAGE:
    - config.py         : Quản lý đường dẫn thư mục, hằng số âm thanh và cấu hình AI.
    - network.py        : Xử lý kết nối mạng LAN, CORS/PNA và chẩn đoán phần cứng GPU.
    - text_processor.py : Tiền xử lý kịch bản Tiếng Việt, lọc thẻ rác và chuẩn hóa dấu câu.
    - audio_dsp.py      : Khử nhiễu phổ Wiener, lọc tần số thấp, cắt khoảng lặng & chống rè.
    - audio_analyzer.py : Đo đạc thông số âm học (F0, RMS/Peak dBFS, SNR, dải tần...).
    - engine.py         : Quản lý vòng đời mô hình OmniVoice, Whisper ASR và Prompt Cache.
    - job_manager.py    : Quản lý tiến trình tạo giọng chạy ngầm bền vững (không mất khi thoát trang).
    - routes.py         : Định nghĩa toàn bộ REST API phục vụ Frontend.
    - main.py           : Điểm lắp ghép FastAPI Server và phục vụ Web UI bản Production.

HƯỚNG PHÁT TRIỂN TIẾP:
    - Khi cần thêm mô hình TTS mới (VD: F5-TTS, VietTTS) hoặc tính năng Tạo Ảnh/Video AI,
      chỉ cần tạo thêm engine mới kế thừa cấu trúc của `engine.py` và đăng ký router mới
      vào `main.py` mà không làm ảnh hưởng các module DSP và phân tích âm học sẵn có.
================================================================================
"""

