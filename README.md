# ChaoStudio — Hệ Thống Phòng Thu & Sản Xuất Giọng Thoại AI

**ChaoStudio** là hệ thống nhân bản & sản xuất giọng thoại AI Tiếng Việt chuyên nghiệp, hỗ trợ dựng hội thoại đa nhân vật, khớp thời gian phụ đề `.SRT`, chuẩn hóa âm lượng phát thanh `-16 LUFS` (Dual-Mono), khóa bản quyền Offline RSA-2048 theo Mã Thiết Bị (`CS-XXXX-XXXX-XXXX`) và tách biệt rõ **2 dòng sản phẩm phát hành thương mại**.

---

## Phần I — Quản Trị Bản Quyền & Phát Hành Thương Mại (Dành cho Chủ Sở Hữu)

### 1. Phân biệt 2 Bản Phát Hành Giao Khách & Bản Quản Trị

| Phiên bản | Cách khởi chạy | Phạm vi mạng & Tính năng | Đối tượng khách hàng |
| :--- | :--- | :--- | :--- |
| **1. Bản Ứng Dụng Cá Nhân (`Chỉ 1 Máy`)** | Chỉ 1 file mã hóa **`ChaoStudio.exe`** (Tự hiện giao diện cài đặt đồ họa ở lần đầu tiên rồi vào thẳng App, **0% lộ thư mục code**) | Khóa cứng cục bộ **`127.0.0.1`** trên **1 máy tính duy nhất**, ẩn mục mạng LAN và chặn `403` mọi kết nối từ máy khác. | Khách hàng cá nhân (Creator, Editor độc lập). |
| **2. Bản Web Phòng Thu (`Mạng LAN Đa Máy`)** | Chỉ 1 file mã hóa **`ChaoStudio_WebLAN.exe`** (Cửa sổ điều khiển Máy Chủ Web, **0% lộ thư mục code**) | Mở kết nối **Đa Dải Mạng LAN (`0.0.0.0:5173`)** cho phép nhiều máy tính, laptop, điện thoại trong cùng mạng nội bộ truy cập dùng chung Kho Giọng & Từ điển. | Phòng thu, Studio lồng tiếng, Công ty truyền thông. |
| **3. Bản Quản Trị (`Máy gốc của bạn`)** | Mở `start.bat` hoặc `ChaoStudio.exe` (khi có `.seller_private_key.json`) | Có tab **`Phát hành & Cấp Key`**, 2 nút xem trước **`🖥 Xem App (1 Máy)`** / **`🌐 Xem Web (LAN)`**, ký tạo License Key và xuất riêng 2 gói `.ZIP` thương mại. | Chỉ Chủ sở hữu phần mềm. |

### 2. Hướng dẫn Cấp Key & Xuất 2 Bộ Cài Mã Hóa (`production/`)

1. Mở mục **`Phát hành & Cấp Key`** (`/seller`) trên thanh Header (chỉ xuất hiện trên `localhost` của máy có khóa bí mật `.seller_private_key.json`):
   - **Tạo / Gia hạn License Key**: Nhập Mã Thiết Bị (`HWID`) khách gửi -> chọn đúng **Loại phiên bản** (*Bản Ứng Dụng 1 Máy — `CHAO1-APP`* hoặc *Bản Web Mạng LAN — `CHAO1-WEB`*) + **Thời hạn** (*3 ngày / 7 ngày / 1 Tháng / 1 Năm / Tùy chỉnh ngày / Vĩnh viễn*) -> bấm **Tạo License Key**. *(Hai loại Key `CHAO1-APP` và `CHAO1-WEB` tách biệt 2 chiều, không thể dùng chéo cho nhau; Key cũ/hết hạn tự động thu hồi vĩnh viễn)*.
   - **Thông Tin Liên Hệ Admin**: Cập nhật *Tên đơn vị, SĐT/Zalo, Link hỗ trợ* để hiển thị trên màn hình kích hoạt/gia hạn của khách.
   - **Đóng Gói 2 Bộ Cài Mã Hóa Kín vào `production/`**:
     - Toàn bộ mã Backend & giao diện Frontend được biên dịch bytecode (`optimize=2`), nén và **mã hóa 256-bit (`SHA-256 CTR + HMAC-SHA256`) nhúng thẳng vào 1 file `.EXE` duy nhất** (giải mã & nạp 100% trên RAM qua `MetaPathFinder`, không ghi `.py`/`.pyc`/`.js` ra ổ đĩa máy khách):
       - `production/Ban_Ung_Dung_1_May/ChaoStudioApplication.zip` (Chỉ gồm **`ChaoStudio.exe`** + `README.md` + 7 giọng miễn bản quyền).
       - `production/Ban_Web_Mang_LAN/ChaoStudioWebsite.zip` (Chỉ gồm **`ChaoStudio_WebLAN.exe`** + `README.md` + 7 giọng miễn bản quyền).

### 3. Tự Động Phát Hành `.ZIP` Lên GitHub Releases (CI/CD)

Quy trình `.github/workflows/release.yml` tự động chạy mỗi khi đẩy code mới lên nhánh `main`:
- Tự động build Frontend, biên dịch & mã hóa 256-bit cả 2 bộ cài `.EXE`, tạo bảng mã băm `SHA256SUMS.txt` và xuất bản lên mục **GitHub Releases (`Latest`)** kèm 2 file `.ZIP` trong phần **Assets**.
- Tag phát hành được gắn trên commit mồ côi sạch (không đính kèm mã nguồn hay mẫu giọng `.wav` riêng vào gói `Source code`). Nếu kho code chính để **Private**, có thể cấu hình thêm GitHub Secrets `PUBLIC_RELEASE_REPO` + `PUBLIC_RELEASE_TOKEN` để tự đẩy 2 bản `.ZIP` sang một kho **Public** chuyên cho khách tải về.

---

## Phần II — Kiến Trúc Kỹ Thuật & Hướng Dẫn Phát Triển (Dành cho Kỹ Sư Kế Nhiệm)

### 1. Sơ Đồ Thư Mục Dự Án

```text
ChaosCloneVoice/
├── backend/                        # Máy chủ FastAPI, Động cơ Giọng AI, DSP & Đóng gói
│   ├── main.py                     # Entrypoint mỏng cho Uvicorn (`from app.main import app`)
│   ├── requirements.txt            # Danh sách thư viện Python cốt lõi (PyTorch CUDA 12.6 / CPU)
│   └── app/
│       ├── config.py               # Hằng số đường dẫn, giới hạn tải, cấu hình Cảm xúc & Voice FX
│       ├── licensing.py            # Sinh mã HWID phần cứng, ký/kiểm chứng License RSA-2048 Offline
│       ├── network.py              # Cấu hình CORS/PNA mạng LAN, mở Firewall & chẩn đoán GPU
│       ├── text_processor.py       # Chuẩn hóa số/ngày/tiền tệ Tiếng Việt, tách truyện dài & parse .SRT
│       ├── audio_dsp.py            # Khử nhiễu Wiener, lọc fizz 9.6kHz, khớp LTAS, -16 LUFS & WSOLA
│       ├── audio_analyzer.py       # Đo thông số âm học (LUFS, F0, Peak/RMS dBFS, SNR, dải tần)
│       ├── engine.py               # Quản lý mô hình AI, LRU Prompt Cache & tổng hợp giọng theo vế
│       ├── job_manager.py          # Hàng đợi chạy ngầm bền vững, ghép Master, xuất WAV/MP3/SRT/ZIP
│       ├── routes.py               # Toàn bộ REST API (`/api/...` & `/api/seller/...`)
│       ├── desktop_app.py          # Cửa sổ Desktop Native (`pywebview` + Win32 3D Icon, khóa 127.0.0.1)
│       ├── packager.py             # Trình biên dịch C# + Mã hóa 256-bit In-Memory Single-EXE & CI CLI
│       ├── main.py                 # Khởi tạo FastAPI, chốt chặn bảo mật LAN/1-Máy & phục vụ SPA
│       └── assets/chaostudio.ico   # Biểu tượng 3D đa độ phân giải (16px..256px) cho EXE & cửa sổ Win32
├── frontend/                       # Giao diện React 19 + Vite (Tông màu Ocean Blue & Seafoam Teal)
│   └── src/
│       ├── layouts/DashboardLayout.jsx         # Khung bố cục chính, kiểm tra License & chế độ Xem thử
│       ├── pages/
│       │   ├── VoiceStudio.jsx                 # Phòng thu chính (4 chế độ kịch bản, Sóng/Phổ, Lịch sử)
│       │   ├── Settings.jsx                    # Cài đặt hệ thống, Bản quyền, Mạng LAN & Từ điển phát âm
│       │   └── SellerAdmin.jsx                 # Trung tâm Phát hành 2 phiên bản & Cấp License Key
│       ├── components/
│       │   ├── StudioHeader.jsx                # Thanh điều hướng, trạng thái Job ngầm & huy hiệu License
│       │   ├── LegalAndLicenseGate.jsx         # Cổng kích hoạt/gia hạn License Key & Điều khoản pháp lý
│       │   ├── VoiceSelector.jsx               # Chọn nhân vật, phân loại danh mục & tạo mẫu giọng mới
│       │   ├── VoiceMicRecorder.jsx            # Thu âm trực tiếp từ Micro xuất chuẩn WAV 24kHz 16-bit
│       │   ├── TuningPanel.jsx                 # Bảng preset chất lượng, tốc độ, -16 LUFS & Không gian giọng
│       │   ├── BatchResultCard.jsx             # Thẻ câu thoại lẻ trong hội thoại đa vai / hàng loạt
│       │   ├── JobHistoryDrawer.jsx            # Ngăn lịch sử lưu trữ 20 phiên tạo giọng gần nhất
│       │   ├── OceanAudioPlayer.jsx            # Trình phát âm thanh đồng bộ tiến độ với biểu đồ sóng
│       │   ├── AudioVisualizer.jsx             # Biểu đồ Waveform, Phổ FFT & Ocean Spectrogram (Chỉ xem)
│       │   └── AcousticMetricsGrid.jsx         # Lưới thông số kỹ thuật âm thanh chi tiết
│       ├── services/api.js                     # Wrapper gọi API, giải mã header âm học & lưu tùy chọn
│       └── utils/audioMetrics.js               # Giải mã OfflineAudioContext 24kHz & tính Radix-2 FFT
├── samples/                        # Dữ liệu người dùng phát sinh (tự loại trừ mẫu riêng khỏi Git)
│   ├── profiles.json               # Danh sách hồ sơ nhân vật & lời mẫu gốc (`transcripts`)
│   ├── pronunciation_dict.json     # Từ điển chuẩn hóa phát âm từ viết tắt / tiếng nước ngoài
│   ├── .prompt_cache/              # Bộ đệm đặc trưng giọng trên đĩa giúp tăng tốc lần gọi sau
│   ├── .jobs/                      # Lưu bền vững 20 phiên âm thanh gần nhất + Master + SRT
│   └── .logs/                      # Nhật ký lỗi xoay vòng (`RotatingFileHandler`, tối đa 2MB x 3)
├── production/                     # Nơi xuất 2 gói .ZIP thương mại đã mã hóa giao cho khách
├── .github/workflows/release.yml   # Pipeline CI tự động đóng gói & đăng GitHub Releases
├── install.bat                     # Kịch bản cài đặt tự động môi trường Dev/Local (Python 3.10 + GPU)
├── start.bat                       # Kịch bản khởi chạy Máy chủ Phòng thu Web/LAN (giữ mở cửa sổ CMD)
└── ChaoStudio.exe                  # Trình khởi chạy cửa sổ Desktop trên máy phát triển
```

### 2. Luồng Xử Lý Tổng Hợp Âm Thanh (End-to-End Pipeline)

1. **Tiếp nhận, Bóc băng Audio & Điều phối (`routes.py` -> `engine.py` / `job_manager.py`)**:
   - **Tách lời từ File Audio/Video (`POST /api/audio/transcribe`)**: Phân đoạn khoảng ngắt hơi bằng bộ lọc VAD dải giọng nói (`detect_speech_segments_vad` ở 16 kHz) và nhận diện Tiếng Việt từng câu trên GPU, xuất đồng thời 3 dạng (`Từng dòng thoại`, `Khớp mốc giây CapCut .SRT`, `Đoạn văn gộp`) để đổi giọng mới giữ nguyên nội dung & nhịp hình.
   - **Điều phối tạo giọng (`POST /api/jobs`)**: Ghi nhận vào hàng đợi luồng nền `BackgroundJobManager` (`samples/.jobs/`), đảm bảo tiến trình vẫn chạy an toàn ngay cả khi người dùng tải lại trang hoặc đóng trình duyệt.
2. **Tiền xử lý Ngôn ngữ & Kịch bản (`text_processor.py`)**:
   - Áp dụng từ điển phát âm tùy chỉnh (`pronunciation_dict.json`), chuyển đổi số đếm, ngày tháng, phần trăm, tiền tệ sang chữ Tiếng Việt tự nhiên.
   - Tự động chia đoạn văn/chương truyện dài thành các câu vừa hơi thở, nhận diện cú pháp hội thoại đa vai `[Nhân vật | Cảm xúc]: Lời thoại`, thẻ diễn xuất (`[thở dài]`, `[cười]`, `[sụt sịt]`, `[nghỉ 0.5s]`) và mốc thời gian phụ đề `.SRT`.
3. **Trích xuất Đặc trưng & Suy luận AI (`engine.py`)**:
   - Quản lý bộ đệm `VoiceClonePrompt` theo cơ chế **LRU giới hạn cố định trên RAM** kết hợp lưu đĩa (`samples/.prompt_cache/`) và chốt tự giải phóng VRAM khi gặp ngoại lệ `OutOfMemoryError`.
   - Khóa `class_temperature=0.0` cho bộ lượng tử hóa âm thanh 8 lớp RVQ kết hợp bộ giải mã `audio_tokenizer` chạy chính xác ở **FP32** để triệt tiêu hoàn toàn hiện tượng rè/xì hạt điện tử trên tai nghe.
4. **Hậu kỳ Tín hiệu Số Phòng thu (`audio_dsp.py` -> `audio_analyzer.py`)**:
   - Lọc thông cao `55 Hz` giữ âm ngực trầm, khử xì cao tần `9.6 kHz` + cổng mở rộng khoảng lặng (`clean_vocoder_fizz_and_floor`), khớp màu âm tham chiếu (`match_reference_timbre`), co giãn tốc độ bảo toàn cao độ WSOLA (cho chế độ khớp `.SRT`), áp hiệu ứng không gian (`Voice FX`), chuẩn hóa âm lượng **`-16 LUFS`** kèm `smooth_peak_limiter` và xuất chuẩn **WAV 24kHz 16-bit Dual-Mono (2 kênh L+R cân bằng)**.

### 3. Môi Trường Phát Triển & Kiểm Thử Dành Cho Lập Trình Viên

- **Cài đặt lần đầu trên máy Dev Windows**:
  Chạy `install.bat` (tự động thiết lập Python 3.10 venv trong `backend/venv`, nhận diện GPU NVIDIA cài PyTorch CUDA 12.6 hoặc bản CPU, và build `frontend/dist`).
- **Chạy chế độ Phát triển (Hot-Reload song song Backend + Frontend)**:
  1. Khởi chạy API Backend ở cổng `8000`:
     ```powershell
     cd backend
     .\venv\Scripts\python.exe -m uvicorn main:app --reload --host 127.0.0.1 --port 8000
     ```
  2. Khởi chạy Vite Dev Server ở cổng `5173` (đã cấu hình tự động proxy `/api` sang `127.0.0.1:8000` trong `frontend/vite.config.js`):
     ```powershell
     cd frontend
     npm run dev
     ```
- **Chạy chế độ Production gộp 1 cổng (`5173`)**:
  Chạy `start.bat` (chế độ Web/LAN) hoặc mở `ChaoStudio.exe` (chế độ cửa sổ Desktop).
- **Danh mục Kiểm tra Chất lượng (Checklist) trước khi Commit / Đóng gói**:
  1. Kiểm tra cú pháp Backend: `backend\venv\Scripts\python.exe -m py_compile backend\main.py backend\app\*.py`
  2. Kiểm tra ESLint & Build Frontend: `cd frontend` -> `npm run lint` -> `npm run build`
  3. Đóng gói cập nhật 2 bản `.ZIP` thương mại vào `production/`:
     ```powershell
     cd backend
     .\venv\Scripts\python.exe -m app.packager --ci-release --version v3.0.0 --out-dir ..\production
     ```

### 4. Điểm Mở Rộng Nhanh & Quy Tắc Bảo Trì

- **Thêm Sắc thái Cảm xúc hoặc Hiệu ứng Giọng mới**: Khai báo cấu hình tại `EMOTION_PROFILES` / `VOICE_FX_PRESETS` trong `backend/app/config.py`, bổ sung hàm DSP tương ứng trong `backend/app/audio_dsp.py`, và thêm nhãn hiển thị trong `frontend/src/services/api.js` (`EMOTION_OPTIONS`) hoặc `TuningPanel.jsx`.
- **Thêm Endpoint API mới**: Khai báo tại `backend/app/routes.py`. Lưu ý mọi API tác động đến tạo giọng/dữ liệu cần đi qua hàm kiểm tra bản quyền `require_unlocked_license()`, và mọi API quản trị `/api/seller/*` phải đi qua `require_localhost_seller(request)`.
- **Quy ước Giao diện & Trải nghiệm**:
  - Duy trì thống nhất bảng màu *Xanh Đại Dương & Ngọc Biển* (`#0ea5e9` / `#38bdf8` / `#2dd4bf` trên nền tối `#09111b`), không dùng tông màu tím/hồng.
  - Hai biểu đồ Sóng âm & Phổ tần số (`AudioVisualizer.jsx`) luôn giữ chế độ chỉ quan sát (`pointer-events: none`), việc tua phát thực hiện trên `OceanAudioPlayer.jsx`.
  - Các ô checkbox cam kết pháp lý (`LegalAndLicenseGate.jsx`, `VoiceSelector.jsx`) luôn mặc định chưa tích (`false`), người dùng chủ động tích xác nhận mới mở nút thao tác.
  - Không hiển thị tên thư viện/mô hình nội bộ hay thuật ngữ mã nguồn ra giao diện người dùng cuối; mọi lỗi hệ thống ghi vào `samples/.logs/chaostudio.log` và trả thông báo Tiếng Việt rõ ràng.
