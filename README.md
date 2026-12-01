# Chaos Studio v2.5 — Hệ Thống Lồng Tiếng AI & Phân Tích Phổ Giọng (Production)

**Chaos Studio** là ứng dụng Web chạy cục bộ (Local & LAN Web App) chuyên dụng cho **Sao chép giọng nói Tiếng Việt (Voice Cloning)** kết hợp **Trạm phân tích tín hiệu âm học trực quan**. Hệ thống vận hành hoàn toàn offline trên máy cá nhân, tích hợp bộ lọc khử tạp âm DSP đa tầng và phục vụ đồng thời Giao diện + API trên **1 cửa sổ máy chủ duy nhất**.

---

## 1. Tính năng nổi bật

- **Diễn xuất Cảm xúc Đa Sắc Thái & Ngắt nghỉ Chính xác (Giữ 100% Giọng Mẫu Gốc)**:
  - **7 Sắc thái diễn xuất**: *Bình thường, Vui vẻ, Tức giận, Buồn trầm, Khóc nghẹn • Sụt sịt, Ngạc nhiên, Thì thầm* — tự động điều phối tốc độ, nhịp ngắt câu và vi động lực học bảo toàn Formant ngay cả khi nhân vật chỉ có 1 file mẫu `normal.wav` duy nhất.
  - **Thanh Thẻ Diễn Xuất & Ngắt Nghỉ 1 chạm**: Bấm chèn trực tiếp `[sụt sịt]`, `[nghẹn giọng]` *(rung thanh quản 5.8Hz nén khóc)*, `[thở dài]`, `[cười]`, `[hừ giọng]`, `[ngạc nhiên]`, `[nghỉ 0.5s]`, `[nghỉ 1s]` ngay tại vị trí con trỏ kịch bản, kết hợp **Khóa Seed ổn định** chống trôi màu giọng ở câu dài.
- **Bám sát giọng mẫu tối đa & Chống giọng Robot / Kim loại (Anti-Robotic Suite)**:
  - **Xem & chỉnh sửa Lời mẫu gốc (`Ref Transcript`)**: Cho phép xem câu thoại Whisper tự nhận diện từ file mẫu và chỉnh sửa chuẩn 100% dấu câu Tiếng Việt cho từng nhân vật, giúp AI căn chỉnh âm vị chính xác tuyệt đối.
  - **3 Chế độ Preset thông minh**: Chọn nhanh **Tự nhiên (Chống Robot)**, **Bám sát mẫu (Giống gốc nhất)** hoặc **Studio Nét cao (56 bước)**, kèm ngăn kéo **Tinh chỉnh nâng cao** (`CFG Guidance`, `Diffusion Steps`, `Micro-shimmer thanh quản`).
  - **Giữ trọn độ ấm ngực `55 Hz` & Khớp màu âm mẫu (`LTAS Timbre Matching ±3dB`)**: Bảo toàn dải trầm tự nhiên `55–80 Hz` của giọng thật, nối khoảng thở mượt `15ms` raised-cosine, kết hợp cân bằng đường bao phổ trung bình dài hạn và khử gắt dải `3.2–4.8 kHz`.
  - **Bộ đọc Số, Ngày tháng, Giờ, Tiền tệ & `%` Tiếng Việt tự nhiên**: Tự động chuyển `15/08/2026`, `14h30`, `150k`, `500.000đ`, `15%`, chữ IN HOA và viết tắt thành lời đọc Tiếng Việt chuẩn trước khi đưa vào mô hình AI.
- **Tự động nhận diện mọi dòng Card đồ họa GPU & Driver (`install.bat` & `start.bat`)**: Tự động dò tên Card (RTX 50-series Blackwell, RTX 40/30/20-series, GTX hoặc máy chỉ dùng CPU Intel/AMD) và phiên bản NVIDIA Driver để cài/đồng bộ chính xác kênh PyTorch (`cu130`, `cu128`, `cu126`, `cu124`, `cu121` hoặc `cpu`) khi mang sang bất kỳ máy nào.
- **Chạy ngầm bền vững & Nút Xóa Cache 1 chạm**: Dù đang tạo 1 câu hay hàng chục câu mà bạn chuyển tab, nhấn F5 hay tắt trình duyệt, máy chủ vẫn chạy đến khi xong 100%; kèm nút **Xóa Cache** làm sạch tức thì bộ nhớ đệm giọng nói tránh lẫn âm cũ.
- **Trạm Giám Sát Sóng Âm & Phổ Tần Số (Chế độ Chỉ Xem - View Only)**:
  - **Biểu đồ dạng sóng (Waveform Envelope)**, **Phổ tần số FFT (`dBFS / Hz`)** & **Ảnh phổ nhiệt (`Spectrogram`)** tông Xanh Biển Nhẹ.
  - **Bảng thông số âm học đầy đủ**: Đo chính xác `Pitch F0 (Hz)`, `Spectral Centroid & 85% Rolloff (Hz)`, `Peak (dBFS)`, `RMS (dBFS)`, `SNR (dB)`, `Crest Factor (dB)` và Tỷ trọng 3 dải tần `Trầm / Trung thoại / Cao sáng (%)`.
- **Kết nối Đa Dải Mạng (`192.168.1.x`, `192.168.2.x`, `10.x.x.x`, VLAN & VPN) & Tương thích Đa Phương Tiện**: Tự động cấu hình Windows Firewall chế độ toàn dải (`RemoteIP=Any`, `Edge=Yes`), hỗ trợ Private Network Access và giao diện chuẩn Responsive kèm hiệu ứng Animation sóng âm thời gian thực trên cả Màn hình 4K, Laptop, iPad và Điện thoại di động.

---

## 2. Hướng dẫn Cài đặt & Sử dụng (Chỉ với 2 file `.bat`)

Dự án được tối giản chỉ gồm đúng **2 file thực thi** tại thư mục gốc:

### Bước 1: Cài đặt lần đầu (`install.bat`)
1. Nhấp đúp chuột vào **`install.bat`** *(khuyên dùng: nhấn chuột phải chọn **Run as administrator** để script tự động mở sẵn cổng mạng LAN `5173` trên Tường lửa Windows)*.
2. Trình cài đặt sẽ tự động thực hiện trọn gói:
   - Kiểm tra/cài đặt **Python 3.10** và **Node.js** (nếu máy chưa có).
   - Cài đặt thư viện giao diện và **đóng gói sẵn bản Web Production** (`frontend/dist`).
   - Tự động dò phiên bản **NVIDIA Driver** trên máy để cài đúng bản **PyTorch CUDA** tương thích (`cu124`, `cu126` hoặc `cu130`).
   - Mở quyền kết nối nội bộ (`LocalSubnet`) cho cổng `5173` trên Windows Firewall.

### Bước 2: Khởi động & Sử dụng hàng ngày (`start.bat`)
1. Nhấp đúp chuột vào **`start.bat`**.
2. Hệ thống khởi chạy **1 cửa sổ máy chủ duy nhất** và **tự động mở trình duyệt** tại `http://localhost:5173` ngay khi mô hình AI sẵn sàng.
3. **Truy cập từ máy khác cùng mạng LAN**:
   - Xem địa chỉ `http://<IP-LAN>:5173` hiện ngay trên cửa sổ `start.bat` hoặc nhấn nút sao chép địa chỉ LAN ở góc phải trên cùng của giao diện Web, sau đó mở trên trình duyệt của máy tính/điện thoại cùng mạng.

### Giải thích nhanh các thông số trên giao diện
| Thông số | Ý nghĩa kỹ thuật |
| :--- | :--- |
| **Tần số cơ bản (`Pitch F0`)** | Tần số dao động dây thanh quản (`Hz`). Giọng nam thường ~`85–165 Hz`, giọng nữ ~`165–260 Hz`. |
| **Trọng tâm phổ (`Centroid`)** | Điểm cân bằng năng lượng tần số (`Hz`). Giá trị càng cao giọng càng sáng và rõ phụ âm xì. |
| **Biên độ Đỉnh (`Peak dBFS`)** | Ngưỡng biên độ lớn nhất. Được giới hạn an toàn quanh `-0.7 dBFS` (`<= 0.92`) để không bao giờ bị rè/vỡ tiếng. |
| **Biên độ Hiệu dụng (`RMS dBFS`)** | Độ lớn âm lượng cảm nhận trung bình của câu thoại (chuẩn phát thanh sạch thường từ `-22` đến `-16 dBFS`). |
| **Độ sạch tín hiệu (`SNR dB`)** | Tỷ số Tín hiệu tiếng nói trên Nhiễu nền (`dB`). Giá trị càng lớn (`> 30 dB`) âm thanh càng trong sạch. |

---

## 3. Kiến trúc Thư mục & Hệ thống Module (Dành cho Phát triển tiếp)

Mã nguồn được phân tách rõ ràng thành các Module độc lập, mỗi file đều có khối chú thích đầu trang giải thích nhiệm vụ và hướng mở rộng:

```text
ChaosCloneVoice/
├── install.bat                      # [Script 1/2] Cài đặt môi trường, CUDA, Firewall LAN & Build Production
├── start.bat                        # [Script 2/2] Khởi chạy máy chủ hợp nhất 1 cửa sổ & tự mở trình duyệt
├── README.md                        # Tài liệu hướng dẫn sử dụng & kiến trúc phát triển hệ thống
├── samples/                         # Kho lưu trữ file giọng mẫu (.wav), profiles.json & .prompt_cache/
│
├── backend-omni/                    # HỆ THỐNG BACKEND (FastAPI + OmniVoice + SciPy DSP)
│   ├── main_omni.py                 # Điểm vào (Entrypoint) gọn nhẹ trỏ tới package app.main
│   ├── requirements.txt             # Danh sách thư viện Python cốt lõi
│   └── app/                         # Package chứa các Module nghiệp vụ Backend:
│       ├── config.py                # [Module Cấu hình] Đường dẫn, hằng số tần số lọc, ngưỡng âm lượng
│       ├── network.py               # [Module Mạng & GPU] Dò IP LAN vật lý, CORS/PNA & kiểm tra Driver CUDA
│       ├── text_processor.py        # [Module Văn bản] Chuẩn hóa câu Tiếng Việt, lọc thẻ rác & kiểm tra ASR
│       ├── audio_dsp.py             # [Module Xử lý DSP] Lọc 80Hz, khử nhiễu Wiener, cắt lặng & Soft-Limiter
│       ├── audio_analyzer.py        # [Module Đo Âm học] Tính F0 Pitch, Peak/RMS dBFS, SNR, Centroid & 3 dải tần
│       ├── engine.py                # [Module Động cơ AI] Quản lý OmniVoice, Whisper ASR & Cache đặc trưng giọng
│       ├── job_manager.py           # [Module Chạy ngầm] Hàng đợi tạo giọng bền vững (không mất khi thoát trang)
│       ├── routes.py                # [Module API Router] Các endpoint /api/status, /api/jobs, /api/profiles...
│       └── main.py                  # [Module App Server] Gắn kết API và phục vụ giao diện tĩnh frontend/dist
│
└── frontend/                        # HỆ THỐNG GIAO DIỆN WEB (React 19 + Vite + Web Audio FFT)
    ├── vite.config.js               # Cấu hình Vite & Proxy /api khi lập trình ở chế độ Dev
    └── src/
        ├── services/
        │   └── api.js               # [Module Kết nối API] Gọi HTTP tự động & giải mã Header X-Audio-Analysis
        ├── utils/
        │   └── audioMetrics.js      # [Module Toán Âm thanh] Giải mã AudioBuffer, tính FFT Radix-2 & Spectrogram
        ├── components/
        │   ├── StudioHeader.jsx     # [Component Header] Trạng thái AI, cảnh báo GPU & sao chép nhanh link LAN
        │   ├── VoiceSelector.jsx    # [Component Nhân vật] Chọn giọng, xem phổ mẫu gốc & tải lên giọng mới
        │   ├── TuningPanel.jsx      # [Component Tinh chỉnh] Điều chỉnh Thiết bị, Tốc độ, Ngữ điệu & Khử tạp âm
        │   ├── AudioVisualizer.jsx  # [Component Đồ thị] Vẽ Canvas Retina cho Dạng sóng & Phổ FFT/Spectrogram (Chỉ xem)
        │   ├── OceanAudioPlayer.jsx # [Component Trình phát] Trình phát âm thanh Dark Ocean đồng bộ Sóng âm & Nghe liền mạch
        │   ├── AcousticMetricsGrid.jsx # [Component Thông số] Lưới 6 chỉ số kỹ thuật & thanh năng lượng 3 dải tần
        │   └── BatchResultCard.jsx  # [Component Hàng loạt] Thẻ kết quả gọn kèm Tạo lại từng câu & Mini-Waveform
        ├── layouts/
        │   └── DashboardLayout.jsx  # [Layout Khung] Thanh điều hướng gọn nhẹ (có sẵn mốc bật tab mở rộng)
        └── pages/
            ├── VoiceStudio.jsx      # [Trang Chính] Phòng thu 2 cột điều phối kết xuất & hiển thị phân tích
            ├── Settings.jsx         # [Trang Cấu hình] Quản lý IP mạng LAN & bộ nhớ đệm đặc trưng giọng
            ├── ImageGen.jsx         # [Module Chờ Mở Rộng] Khung tính năng Tạo Ảnh AI minh họa kịch bản
            └── VideoGen.jsx         # [Module Chờ Mở Rộng] Khung tính năng Tạo Video / Lip-Sync AI
```

### Hướng dẫn dành cho Lập trình viên khi muốn phát triển tiếp

1. **Chế độ Lập trình trực tiếp (Hot-Reload Development)**:
   - Chạy Backend riêng ở cổng `8000`: `cd backend-omni && uvicorn main_omni:app --port 8000 --reload`
   - Chạy Frontend Vite ở cổng `5173`: `cd frontend && npm run dev` (file `vite.config.js` đã cấu hình sẵn Proxy chuyển tiếp `/api` sang `127.0.0.1:8000`).
   - Sau khi sửa xong giao diện, chạy `cd frontend && npm run build` để cập nhật bản Production cho `start.bat`.
2. **Mở rộng thêm tính năng Tạo Ảnh / Tạo Video AI**:
   - Viết logic xử lý mới trong `backend-omni/app/` (ví dụ `image_routes.py`) và gắn `application.include_router(...)` tại `backend-omni/app/main.py`.
   - Hoàn thiện giao diện tại `frontend/src/pages/ImageGen.jsx` hoặc `VideoGen.jsx`, sau đó bỏ dấu comment dòng menu tương ứng trong `frontend/src/layouts/DashboardLayout.jsx`.
3. **Tinh chỉnh thêm bộ lọc âm thanh**:
   - Toàn bộ hàm lọc nhiễu đầu vào và chống rè đầu ra nằm độc lập tại `backend-omni/app/audio_dsp.py`; các phép đo chỉ số mới (như LUFS hoặc Formants) có thể thêm trực tiếp vào `backend-omni/app/audio_analyzer.py` để tự động truyền qua Header `X-Audio-Analysis` lên giao diện.
