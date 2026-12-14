"""
================================================================================
MODULE: api_docs_generator.py (Trình Tạo Tài Liệu Tích Hợp Bot & REST API .MD)
ĐÂY LÀ MODULE GÌ:
    Sinh tài liệu hướng dẫn tích hợp REST API chuẩn Markdown (`API_INTEGRATION.md`)
    đóng gói kèm trong `ChaoStudioWebsite.zip`, tự động cập nhật mỗi khi nâng cấp
    phiên bản mới (`updater.py`) và phục vụ trực tiếp qua `GET /api/v1/docs.md`.

LƯU Ý KIẾN TRÚC:
    Chỉ sử dụng thư viện chuẩn Python (0% phụ thuộc FastAPI / PyTorch) để trình
    đóng gói CI trên GitHub Actions (`packager.py --ci-release`) gọi trực tiếp.
================================================================================
"""

from datetime import datetime, timezone

API_INTEGRATION_MD_FILENAME = "API_INTEGRATION.md"


def build_api_integration_markdown(
    version_tag: str = "v3.6.0",
    base_url: str = "http://<IP_LAN_MAY_CHU>:5173",
    sample_voice: str = "Thanh Lương",
) -> str:
    """Sinh nội dung đầy đủ của tệp tài liệu `API_INTEGRATION.md` cho Bản Web Mạng LAN."""
    clean_ver = (version_tag or "v3.6.0").strip()
    clean_base = (base_url or "http://<IP_LAN_MAY_CHU>:5173").rstrip("/")
    clean_voice = (sample_voice or "Thanh Lương").strip()
    updated_date = datetime.now(timezone.utc).strftime("%d/%m/%Y")

    return f"""# ChaoStudio Web LAN — Tài Liệu Tích Hợp Bot & Hệ Thống Tự Động (REST API v1)

- **Phiên bản phát hành:** `{clean_ver}` *(Cập nhật: {updated_date})*
- **Phạm vi áp dụng:** Dành riêng cho **Bản Web Phòng Thu Mạng LAN (`ChaoStudio_WebLAN.exe`)**
- **Địa chỉ gốc (Base URL):** `{clean_base}` *(Cổng mặc định cố định: `5173`)*
- **Cơ chế xác thực:** **Gọi tự do trong mạng nội bộ LAN (Mặc định không cần API Key)** — chỉ cần máy chủ `ChaoStudio_WebLAN.exe` đang mở và còn thời hạn **License Key Bản Web (`CHAO1-WEB...`)**. *(Nếu chạy trên mạng Wi-Fi dùng chung nhiều phòng ban, quản trị viên có thể tùy chọn bật `X-LAN-Token` trong mục Cài đặt hệ thống).*

---

## 1. Điều Kiện Tiên Quyết Trước Khi Kết Nối Bot

1. Khởi chạy **`ChaoStudio_WebLAN.exe`** trên máy chủ Windows trong mạng LAN (có thể tích **"Tự khởi động ngầm cùng Windows"** và bấm **"Ẩn xuống Khay hệ thống"** để chạy Server API 24/7).
2. Trên lần kích hoạt đầu tiên, mở trình duyệt tại `http://localhost:5173`, dán **License Key Bản Web (`CHAO1-WEB...`)** và xác nhận **Điều khoản Pháp lý** 1 lần duy nhất.
3. Bấm nút **"Mở Tường Lửa LAN"** trên cửa sổ điều khiển Máy chủ Web LAN để mở cổng TCP `5173` cho các máy tính, Server Bot, Docker container (`n8n`, `Python`, `Node.js`) trong cùng mạng nội bộ gọi vào.
4. Kiểm tra kết nối nhanh từ máy chạy Bot:
   ```bash
   curl "{clean_base}/api/v1/health"
   ```

---

## 2. Danh Mục Toàn Bộ Endpoint Dành Cho Bot (`/api/v1`)

| Phương thức & Đường dẫn | Chức năng chính | Định dạng gửi / nhận |
| :--- | :--- | :--- |
| `GET /api/v1/health` | Kiểm tra máy chủ AI sẵn sàng, phần cứng GPU/CPU & thời hạn License | Trả về `JSON` |
| `GET /api/v1/voices` | Lấy danh sách toàn bộ Giọng nhân vật, Sắc thái, Ngôn ngữ đang mở khóa | Trả về `JSON` |
| `GET /api/v1/styles` | Lấy 9 kiểu Phong cách chuyển đổi giọng (`Style Transfer`) | Trả về `JSON` |
| `POST /api/v1/tts` | **Tạo giọng trực tiếp 1 lệnh** (có `use_cache` phản hồi tức thì cho câu lặp) | Gửi `JSON` -> Nhận `.MP3`/`.WAV` hoặc `Base64` |
| `POST /api/v1/jobs` | **Dựng kịch bản Hàng loạt / Đa vai / `.SRT`** (hỗ trợ `wait` & `webhook_url`) | Gửi `JSON` -> Nhận `JSON` tiến trình / kết quả |
| `POST /api/v1/jobs/{{job_id}}/resume` | **Phục hồi tiếp kịch bản dở dang** hoặc chỉ tạo lại riêng các câu bị lỗi | Gửi `JSON` -> Nhận `JSON` |
| `GET /api/v1/jobs/{{job_id}}` | Tra cứu tiến độ, mốc thời gian từng câu & link tải của phiên `job_id` | Trả về `JSON` |
| `GET /api/v1/jobs/{{job_id}}/master` | Tải tệp âm thanh **Master ghép tổng** (`?format=wav` hoặc `mp3`) | Trả về tệp âm thanh nhị phân |
| `GET /api/v1/jobs/{{job_id}}/items/{{index}}/audio` | Tải tệp âm thanh lẻ của câu thứ `index` (`0, 1, 2...`) | Trả về tệp âm thanh nhị phân |
| `GET /api/v1/jobs/{{job_id}}/srt` | Tải phụ đề khớp mili-giây (`?style=standard` hoặc `?style=short` TikTok) | Trả về tệp `.SRT` (UTF-8) |
| `GET /api/v1/jobs/{{job_id}}/zip` | Tải trọn gói `.ZIP` (`Master` + toàn bộ câu lẻ + `.SRT` chuẩn & TikTok) | Trả về tệp `.ZIP` |
| `POST /api/v1/transcribe` | **Tách lời thoại từ Audio / Video** sang Văn bản & Phụ đề `.SRT` | Gửi `multipart/form-data` -> Nhận `JSON` |
| `POST /api/v1/voice-convert` | **Biến đổi Giọng nói & Phong cách** từ tệp Audio/Video gốc | Gửi `multipart/form-data` -> Nhận `JSON` |
| `GET /api/v1/docs.md` | Tải bản cập nhật mới nhất của chính tệp tài liệu `API_INTEGRATION.md` này | Trả về `text/markdown` |

---

## 3. Chi Tiết Từng Nhóm API & Cấu Trúc Dữ Liệu

### 3.1. Tra cứu Trạng thái & Danh sách Giọng (`GET /api/v1/health` & `GET /api/v1/voices`)

- **`GET {clean_base}/api/v1/health`** — Dùng để Bot kiểm tra `engine_ready == true` trước khi đẩy hàng đợi lớn:
  ```json
  {{
    "ok": true,
    "brand": "ChaoStudio",
    "version": "{clean_ver}",
    "api_version": "v1",
    "edition": "web_lan",
    "engine_ready": true,
    "acceleration": "gpu",
    "license_valid": true,
    "license_plan": "Gói 1 Năm",
    "license_tier": "vip",
    "available_voices_count": 36,
    "supported_languages": ["vi", "en", "zh", "ja"]
  }}
  ```

- **`GET {clean_base}/api/v1/voices`** — Lấy danh sách tên nhân vật hợp lệ truyền vào trường `"voice"`:
  ```json
  {{
    "ok": true,
    "count": 36,
    "default_voice": "{clean_voice}",
    "voices": [
      {{
        "name": "{clean_voice}",
        "category": "narrator",
        "emotions": ["normal"],
        "royalty_free": true
      }}
    ],
    "emotions": ["normal", "happy", "angry", "sad", "crying", "surprised", "whisper"],
    "languages": ["vi", "en", "zh", "ja"],
    "voice_fx": ["clean", "broadcast", "mythic", "telephone"]
  }}
  ```

---

### 3.2. Tạo Giọng Trực Tiếp 1 Lệnh (`POST /api/v1/tts`)

Phù hợp nhất cho **Bot Telegram, Bot Discord, Trợ lý ảo AI, Tổng đài nội bộ, Thông báo tự động** cần gửi đoạn văn bản và nhận ngay luồng âm thanh `.MP3` / `.WAV` trong 1 lần gọi duy nhất.

- **URL:** `POST {clean_base}/api/v1/tts`
- **Header:** `Content-Type: application/json`
- **Body JSON:**
  ```json
  {{
    "text": "Xin chào! Hệ thống tự động đã tổng hợp xong bản tin sáng nay với chất lượng phòng thu.",
    "voice": "{clean_voice}",
    "emotion": "normal",
    "language": "vi",
    "speed": 1.0,
    "format": "mp3",
    "response_type": "audio",
    "voice_fx": "clean",
    "normalize_numbers": true,
    "normalize_lufs": true,
    "target_lufs": -16.0,
    "pause_scale": 1.0,
    "use_cache": true,
    "denoise": true,
    "seed": 42
  }}
  ```
- **Giải thích tham số nâng cao:**
  - `target_lufs`: Chuẩn độ lớn âm thanh theo nền tảng: `-14.0` (TikTok / Shorts / Reels nổi bật), `-16.0` (YouTube / Podcast tiêu chuẩn - mặc định), `-18.0` (Sách nói êm dịu).
  - `pause_scale`: Hệ số độ dài nhịp nghỉ tại dấu câu (`0.7` nhịp nhanh, `1.0` chuẩn tự nhiên, `1.35` chậm sâu lắng).
  - `use_cache`: `true` *(mặc định)* — Các câu thông báo/lời chào trùng lặp sẽ trả về ngay trong `< 5 ms` từ bộ nhớ đệm (`X-Cache: HIT`) mà không tốn tài nguyên GPU.
  - `text` *(bắt buộc)*: Nội dung cần đọc. Hỗ trợ chèn thẻ diễn xuất tự nhiên như `[cười]`, `[thở dài]`, `[sụt sịt]`, `[nghẹn giọng]`, `[hừ giọng]`, `[nghỉ 0.5s]`, `[nghỉ 1s]`.
  - `voice` *(tùy chọn)*: Tên giọng trong `/api/v1/voices` (bỏ trống sẽ tự lấy giọng mặc định đầu tiên).
  - `emotion`: `"normal"` (Bình thường), `"happy"` (Vui vẻ), `"angry"` (Tức giận), `"sad"` (Buồn trầm), `"crying"` (Khóc sụt sịt), `"surprised"` (Ngạc nhiên), `"whisper"` (Thì thầm).
  - `voice_fx`: `"clean"` (Phòng thu gốc), `"broadcast"` (Phát thanh / Podcast dày ấm), `"mythic"` (Vang sử thi / Cổ trang), `"telephone"` (Bộ đàm / Điện thoại).
  - `language`: `"vi"` (Tiếng Việt - mặc định), `"en"` (Tiếng Anh), `"zh"` (Tiếng Trung), `"ja"` (Tiếng Nhật) *(Đa ngôn ngữ yêu cầu Key Gói VIP)*.
  - `format`: `"mp3"` (nhẹ, tối ưu gửi Bot Telegram/Discord/Web) hoặc `"wav"` (chuẩn phòng thu 48kHz PCM).
  - `response_type`:
    - `"audio"` *(mặc định)*: Trả trực tiếp dữ liệu nhị phân `audio/mpeg` hoặc `audio/wav` (kèm HTTP Header `X-Duration-Sec`, `X-LUFS`).
    - `"base64"` (hoặc `"json"`): Trả về JSON `{{"ok": true, "format": "mp3", "mime_type": "audio/mpeg", "duration_sec": 4.82, "audio_base64": "//uQx..."}}` rất tiện cho workflow JSON.

---

### 3.3. Dựng Kịch Bản Hàng Loạt / Hội Thoại Đa Vai & Xuất `.SRT` (`POST /api/v1/jobs`)

Phù hợp nhất cho **n8n, Make.com, Tool sản xuất Video Review Phim / Kể chuyện / Tin tức tự động** cần xuất cả bản ghép Master, từng file câu lẻ và file phụ đề `.SRT` khớp khung hình.

- **URL:** `POST {clean_base}/api/v1/jobs`
- **Header:** `Content-Type: application/json`
- **Body JSON:**
  ```json
  {{
    "text": "[{clean_voice}]: Xin chào các bạn đã quay trở lại chuyên mục công nghệ.\\n[{clean_voice} | vui vẻ | 1.08x]: Chỉ với một luồng API, toàn bộ giọng đọc và phụ đề đã tự động sẵn sàng!",
    "mode": "auto",
    "voice": "{clean_voice}",
    "emotion": "normal",
    "language": "vi",
    "speed": 1.0,
    "dialogue_gap_sec": 0.38,
    "target_lufs": -16.0,
    "pause_scale": 1.0,
    "voice_fx": "clean",
    "preset_id": "natural",
    "wait": true,
    "timeout_sec": 300,
    "webhook_url": null,
    "webhook_secret": null
  }}
  ```
- **Hỗ trợ Webhook tự động (`webhook_url`):**
  - Với kịch bản dài hàng trăm câu (`"wait": false`), bạn có thể truyền `"webhook_url": "http://<IP_N8N>:5678/webhook/chaostudio-done"`. Ngay khi render xong, máy chủ ChaoStudio sẽ tự động gửi HTTP `POST` kèm toàn bộ link tải `downloads` (và chữ ký `X-ChaoStudio-Signature: sha256=...` nếu bạn truyền `webhook_secret`).
  - Nếu tiến trình bị ngắt giữa chừng, gọi `POST {clean_base}/api/v1/jobs/{{job_id}}/resume` với `{{"only_failed": false}}` để tạo tiếp các câu còn lại mà không phải chạy lại từ đầu.
- **Chế độ `mode` thông minh:**
  - `"auto"` *(khuyên dùng)*: Tự nhận diện `"srt"` (nếu có mốc `00:00:01,000 --> ...`), `"dialogue"` (nếu có thẻ `[Tên Vai]: ...`), `"batch"` (nếu có nhiều dòng), hoặc `"single"`.
  - Cú pháp **Đa Vai** hỗ trợ chỉ định tốc độ và âm lượng riêng từng câu: `[Tên Vai | sắc thái | 1.1x | +2dB]: Nội dung câu thoại`.
- **Chế độ `wait`:**
  - `"wait": true`: Kết nối HTTP tự chờ đến khi render xong toàn bộ các câu rồi trả về kết quả hoàn chỉnh kèm mọi đường dẫn tải file ngay lập tức (không cần tự viết vòng lặp Poll trong `n8n`!).
  - `"wait": false` *(mặc định cho kịch bản rất dài)*: Trả ngay `job_id`, sau đó Bot gọi `GET {clean_base}/api/v1/jobs/{{job_id}}` mỗi 1–2 giây cho tới khi `status == "completed"`.
- **Kết quả JSON trả về khi hoàn tất:**
  ```json
  {{
    "ok": true,
    "job_id": "20261214_142000_a1b2c3",
    "status": "completed",
    "total_items": 2,
    "completed_items": 2,
    "duration_sec": 8.45,
    "downloads": {{
      "master_wav_url": "{clean_base}/api/v1/jobs/20261214_142000_a1b2c3/master?format=wav",
      "master_mp3_url": "{clean_base}/api/v1/jobs/20261214_142000_a1b2c3/master?format=mp3",
      "srt_standard_url": "{clean_base}/api/v1/jobs/20261214_142000_a1b2c3/srt?style=standard",
      "srt_tiktok_url": "{clean_base}/api/v1/jobs/20261214_142000_a1b2c3/srt?style=short",
      "zip_wav_url": "{clean_base}/api/v1/jobs/20261214_142000_a1b2c3/zip?format=wav",
      "zip_mp3_url": "{clean_base}/api/v1/jobs/20261214_142000_a1b2c3/zip?format=mp3"
    }},
    "items": [
      {{
        "index": 0,
        "status": "completed",
        "speaker": "{clean_voice}",
        "text": "Xin chào các bạn đã quay trở lại chuyên mục công nghệ.",
        "start_sec": 0.0,
        "end_sec": 3.62,
        "wav_url": "{clean_base}/api/v1/jobs/20261214_142000_a1b2c3/items/0/audio?format=wav",
        "mp3_url": "{clean_base}/api/v1/jobs/20261214_142000_a1b2c3/items/0/audio?format=mp3"
      }}
    ]
  }}
  ```

---

### 3.4. Tách Lời Thoại Audio/Video & Đổi Giọng Style Transfer

1. **Tách lời thoại sang Văn bản & `.SRT` (`POST /api/v1/transcribe` — `multipart/form-data`):**
   - Trường `file`: Tệp `.mp3`, `.wav`, `.m4a`, `.mp4`, `.mov`, `.mkv` (tối đa `120 MB`).
   - Trường `isolate_vocals`: `true` hoặc `false` (bật lọc giảm nhạc nền nếu video gốc vướng nhạc).
   - Trường `pause_split_sec`: `0.32` (ngưỡng ngắt câu theo nhịp lấy hơi).
   - Trả về JSON gồm `merged_text` (đoạn văn gộp), `lines_text` (từng câu xuống dòng), `srt_text` (nội dung file `.SRT` hoàn chỉnh) và mảng `segments`.

2. **Đổi Giọng & Phong Cách từ Audio/Video gốc (`POST /api/v1/voice-convert` — `multipart/form-data`):**
   - Trường `source_file`: Tệp âm thanh / video gốc cần đổi giọng.
   - Trường `target_voice`: Tên nhân vật đích trong Kho giọng (VD: `{clean_voice}`).
   - Trường `style_id`: Một trong 9 phong cách:
     `keep_natural` (Tự nhiên gốc), `movie_recap` (Thuyết minh Phim), `podcast_warm` (Podcast Đêm khuya), `news_anchor` (Phát thanh viên), `epic_historical` (Cổ trang • Sử thi), `happy_commercial` (Quảng cáo • TVC), `emotional_drama` (Tự sự Xúc động), `mystery_whisper` (Thì thầm Bí ẩn), `radio_comms` (Bộ đàm Radio).
   - Trường `timing_mode`: `"sync_original"` (khớp khít mốc giây video gốc CapCut) hoặc `"natural_style"` (thả nhịp đọc tự nhiên).
   - Trường `wait`: `"true"` (chờ nhận luôn link tải Master + `.SRT`) hoặc `"false"`.

---

## 4. Mã Nguồn Tích Hợp Mẫu (Copy & Chạy Ngay)

### 4.1. Lệnh cURL (Terminal / CMD / Bash)
```bash
# Tạo nhanh 1 file MP3 từ văn bản
curl -X POST "{clean_base}/api/v1/tts" ^
  -H "Content-Type: application/json" ^
  -d "{{\\"text\\": \\"Xin chào từ hệ thống Bot tự động ChaoStudio!\\", \\"voice\\": \\"{clean_voice}\\", \\"format\\": \\"mp3\\"}}" ^
  --output bot_reply.mp3
```

### 4.2. Python (`requests` — Dùng cho Bot Telegram, AI Agent, Tool Auto Video)
```python
import requests

BASE_URL = "{clean_base}"

# 1. Tạo giọng nhanh 1 lệnh (gửi thẳng vào Telegram send_voice / lưu ra file)
resp = requests.post(
    f"{{BASE_URL}}/api/v1/tts",
    json={{
        "text": "Chào bạn! Báo cáo doanh thu hôm nay tăng trưởng 25% so với tuần trước.",
        "voice": "{clean_voice}",
        "emotion": "happy",
        "format": "mp3",
    }},
    timeout=120,
)
resp.raise_for_status()
with open("thong_bao_bot.mp3", "wb") as f:
    f.write(resp.content)
print("Đã tạo xong file âm thanh, thời lượng:", resp.headers.get("X-Duration-Sec"), "giây")

# 2. Dựng kịch bản nhiều câu + Tải gói ZIP (Master + Câu lẻ + Phụ đề .SRT)
job_resp = requests.post(
    f"{{BASE_URL}}/api/v1/jobs",
    json={{
        "text": "Câu mở đầu video tự động.\\nCâu thứ hai khớp sẵn phụ đề TikTok!",
        "voice": "{clean_voice}",
        "mode": "batch",
        "wait": True,
    }},
    timeout=300,
).json()

zip_bytes = requests.get(job_resp["downloads"]["zip_wav_url"], timeout=60).content
with open("goi_video_hoan_chinh.zip", "wb") as zf:
    zf.write(zip_bytes)
```

### 4.3. Node.js / JavaScript (`fetch` — Dùng cho Bot Discord, Zalo, Web Backend)
```javascript
import fs from "node:fs/promises";

const BASE_URL = "{clean_base}";

async function synthesizeForBot(text) {{
  const res = await fetch(`${{BASE_URL}}/api/v1/tts`, {{
    method: "POST",
    headers: {{ "Content-Type": "application/json" }},
    body: JSON.stringify({{
      text,
      voice: "{clean_voice}",
      emotion: "normal",
      format: "mp3",
    }}),
  }});
  if (!res.ok) throw new Error(await res.text());
  const buf = Buffer.from(await res.arrayBuffer());
  await fs.writeFile("discord_voice.mp3", buf);
  console.log("Tạo giọng thành công:", buf.length, "bytes");
}}

synthesizeForBot("Xin chào cộng đồng Discord từ ChaoStudio Bot API!");
```

### 4.4. Cấu hình Node `HTTP Request` trong **n8n** hoặc **Make.com**
- **Method:** `POST`
- **URL:** `{clean_base}/api/v1/jobs` *(hoặc `{clean_base}/api/v1/tts` với `"response_type": "base64"` nếu muốn nhận Base64 ngay trong 1 node)*
- **Body Content Type:** `JSON`
- **JSON Payload:**
  ```json
  {{
    "text": "{{{{ $json.script_content }}}}",
    "voice": "{clean_voice}",
    "mode": "auto",
    "wait": true
  }}
  ```
- Node tiếp theo chỉ cần dùng `HTTP Request (GET)` tải `{{{{ $json.downloads.master_mp3_url }}}}` và `{{{{ $json.downloads.srt_tiktok_url }}}}` để ghép thẳng vào FFmpeg / CapCut!

---

## 5. Mã Trạng Thái HTTP & Xử Lý Sự Cố Thường Gặp

| Mã HTTP | Ý nghĩa & Cách khắc phục |
| :--- | :--- |
| `200 OK` | Thành công — Dữ liệu âm thanh hoặc JSON kết quả hợp lệ. |
| `400 Bad Request` | Văn bản đầu vào trống, sai định dạng tệp hoặc nội dung vi phạm bộ lọc chống lừa đảo. |
| `403 Forbidden` | Máy chủ đang chạy nhầm *Bản Ứng Dụng 1 Máy*, Key `CHAO1-WEB` đã hết hạn, chưa xác nhận Điều khoản lần đầu trên máy chủ, hoặc chọn Giọng/Ngôn ngữ ngoài phạm vi Key. |
| `404 Not Found` | Mã `job_id` hoặc chỉ số câu `index` không tồn tại. |
| `503 Service Unavailable` | Động cơ AI đang trong vài giây khởi động đầu tiên — đợi `GET /api/v1/health` báo `engine_ready: true` rồi gọi lại. |
| *Không kết nối được từ máy khác* | Bấm nút **"Mở Tường Lửa LAN"** trên cửa sổ `ChaoStudio_WebLAN.exe` và kiểm tra 2 máy đang cùng lớp mạng nội bộ (LAN / Wi-Fi / VPN nội bộ). |
"""

