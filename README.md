# ChaoStudio — Hệ Thống Phòng Thu & Sản Xuất Giọng Thoại AI

**ChaoStudio** là phần mềm Web chạy cục bộ (Local & LAN) chuyên sâu 100% cho **Nhân bản & Sản xuất Giọng Thoại AI Tiếng Việt**, tích hợp khóa bản quyền theo Mã Thiết Bị (`CS-XXXX-XXXX-XXXX`) và tuân thủ quy định pháp luật Việt Nam.

---

## 1. Phân biệt 2 Phiên bản: Bản Quản Trị Phát Hành vs Bản Người Dùng

Hệ thống tự động tách biệt rõ ràng giữa **máy gốc của Chủ sở hữu** và **bộ cài phát hành cho Khách hàng**:

| Tiêu chí | Bản Quản Trị & Phát Hành (Trên máy Chủ sở hữu) | Bản Người Dùng (File `.ZIP` phát hành cho khách) |
| :--- | :--- | :--- |
| **Nhãn trên Header & Cửa sổ `start.bat`** | Hiện nhãn **`Bản Quản Trị & Phát Hành`** + nút **`Xem như Khách hàng`** | Hiện nhãn **`Bản Người Dùng`** (giao diện người dùng thuần khiết) |
| **Công cụ Tạo License Key & Đóng gói** | Có mục **`Phát hành & Cấp Key`** (`/seller`) ngay trên thanh Header | **Bị loại bỏ 100%** (khách hàng không thấy và không thể tự tạo Key) |
| **Trạng thái Khóa Bản quyền (`License`)** | Bắt buộc nhập Key tại nút **`License`** trên Header mới mở Phòng Thu (có nút *Gỡ Key* để test khóa bất kỳ lúc nào) | Mặc định **Khóa 100%** — chỉ hiện Mã Thiết Bị và ô nhập `License Key`, nhập đúng Key mới mở Phòng Thu |
| **Bảo mật Mã nguồn & Kho Giọng riêng** | Chứa mã nguồn gốc để bạn phát triển & kho giọng đầy đủ của bạn | Đã biên dịch sang mã nhị phân bảo mật (ẩn 100% mã nguồn `.py`/`.jsx`) và chỉ chứa các giọng Demo bạn tích chọn |

---

## 2. Cách Tự Tạo License Key & Xuất Bản Phát Hành Giao Khách (Dành cho Chủ sở hữu)

### A. Cách tự tạo License Key (Cho máy của bạn hoặc cho Khách mua)
1. Chạy **`start.bat`** để mở ứng dụng tại `http://localhost:5173`.
2. Bấm vào mục **`Phát hành & Cấp Key`** trên thanh Header (hoặc bấm liên kết **`Tự tạo License Key mở khóa`** ngay dưới màn hình khóa).
3. Tại mục **1. Tạo Mã Bản Quyền (License Key) Mới**:
   - **Nếu tạo Key cho chính máy của bạn**: Bấm **`+ Điền Mã của máy này`** -> chọn gói -> bấm **`Tạo Mã License Key`** -> bấm **`Kích hoạt luôn cho máy này`**.
   - **Nếu tạo Key bán cho khách**: Dán **Mã Thiết Bị (`CS-...`)** khách gửi + nhập **Tên khách hàng** + chọn gói (*Dùng thử 7 ngày / 1 Tháng / 1 Năm / Vĩnh viễn*) -> bấm **`Tạo Mã License Key`** -> bấm **`Sao chép Key gửi khách`**.
4. *(Tùy chọn bằng dòng lệnh nhanh)*:
   ```powershell
   cd backend-omni
   .\venv\Scripts\python.exe -m app.licensing issue --hwid CS-XXXX-XXXX-XXXX --customer "Ten Khach Hang" --plan lifetime
   ```

### B. Cách xuất Bộ cài Bản Người Dùng (`.ZIP`) gửi cho Khách mua
1. Vào mục **`Phát hành & Cấp Key`** (`/seller`) -> kéo xuống mục **2. Xuất Bộ Cài Đặt Thương Mại Giao Cho Khách Hàng (`.ZIP`)**.
2. Tích chọn các giọng mẫu Demo muốn tặng kèm khách (mặc định `0` giọng để giữ riêng toàn bộ kho giọng cá nhân của bạn).
3. Bấm **`Tải Bộ Cài Giao Khách (.ZIP)`** và gửi file `.ZIP` này cho khách hàng.
4. Bạn có thể bấm nút **`Xem như Khách hàng`** trên thanh Header bất cứ lúc nào (kết hợp nút **`Gỡ Key & Khóa phần mềm`** trong mục `License`) để kiểm tra trực tiếp trải nghiệm y hệt bản khách hàng nhận được.

---

## 3. Quy trình Cài đặt & Sử dụng (Chỉ 2 file `.bat`)

1. **Cài đặt lần đầu**: Nhấp chuột phải vào **`install.bat`** chọn **Run as administrator**.
2. **Khởi động sử dụng**: Nhấp đúp vào **`start.bat`** — trình duyệt tự mở tại `http://localhost:5173`.
3. **Kích hoạt License trên Header**: Sao chép **Mã Thiết Bị (`CS-XXXX-XXXX-XXXX`)** gửi nhà cung cấp -> dán **License Key (`CHAO1...`)** vào ô kích hoạt để mở khóa toàn bộ Phòng Thu.
