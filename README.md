# ChaoStudio — Hệ Thống Phòng Thu & Sản Xuất Giọng Thoại AI

**ChaoStudio** là hệ thống nhân bản & sản xuất giọng thoại AI Tiếng Việt chuyên nghiệp, tích hợp khóa bản quyền theo Mã Thiết Bị (`CS-XXXX-XXXX-XXXX`) và tách biệt rõ **2 dòng sản phẩm phát hành thương mại** phục vụ cả khách hàng cá nhân lẫn khách hàng doanh nghiệp / phòng thu.

---

## 1. Phân biệt 2 Bản Phát Hành Giao Khách & Bản Quản Trị

| Phiên bản | Cách khởi chạy | Phạm vi mạng & Tính năng | Đối tượng khách hàng |
| :--- | :--- | :--- | :--- |
| **1. Bản Ứng Dụng Cá Nhân (`Chỉ 1 Máy`)** | Chỉ 1 file mã hóa **`ChaoStudio.exe`** (Tự hiện giao diện cài đặt 1 lần đầu duy nhất rồi vào thẳng App, **0% lộ thư mục code**) | Khóa cứng cục bộ **`127.0.0.1`** trên **1 máy tính duy nhất**, ẩn mục mạng LAN và chặn 100% kết nối từ máy khác. | Khách hàng cá nhân (Creator, Editor độc lập). |
| **2. Bản Web Phòng Thu (`Mạng LAN Đa Máy`)** | Chỉ 1 file mã hóa **`ChaoStudio_WebLAN.exe`** (Cửa sổ điều khiển Máy Chủ Web, **0% lộ thư mục code**) | Mở kết nối **Đa Dải Mạng LAN (`0.0.0.0:5173`)** cho phép nhiều máy tính, laptop, điện thoại trong cùng mạng nội bộ truy cập dùng chung Kho Giọng & Từ điển. | Phòng thu, Studio lồng tiếng, Công ty truyền thông. |
| **3. Bản Quản Trị (`Máy gốc của bạn`)** | Mở `start.bat` hoặc `ChaoStudio.exe` | Có tab **`Phát hành & Cấp Key`**, 2 nút xem trước **`Xem Bản App (1 Máy)`** / **`Xem Bản Web (LAN)`**, tự tạo License Key và xuất riêng 2 file `.ZIP` bộ cài. | Chỉ Chủ sở hữu phần mềm. |

---

## 2. Hướng dẫn Cấp Key & Xuất 2 Bản Phát Hành (Dành cho Chủ sở hữu)

1. Vào mục **`Phát hành & Cấp Key`** (`/seller`) trên thanh Header:
   - **Mục 1 (Tạo / Gia hạn License Key)**: Nhập Mã Thiết Bị khách gửi -> chọn đúng **Loại phiên bản** (*Bản Ứng Dụng — Chỉ 1 Máy* hoặc *Bản Web — Chia sẻ Mạng LAN*) + **Thời hạn** (*7 ngày / 1 Tháng / 1 Năm / Tùy chỉnh ngày / Vĩnh viễn*) -> bấm **Tạo License Key**. *(Lưu ý: Key gói "Chỉ 1 Máy" không thể đem kích hoạt sang "Bản Web Mạng LAN")*.
   - **Mục 2 (Thông Tin Liên Hệ Admin)**: Điền *Tên, SĐT/Zalo, Link hỗ trợ* của bạn để hiển thị trên màn hình khách khi họ cần mua hoặc gia hạn Key.
   - **Mục 3 (Lưu trữ & Xuất 2 Bộ Cài Mã Hóa Kín trong thư mục `production/`)**:
     - Toàn bộ mã Backend & giao diện Frontend được biên dịch, nén và **mã hóa 256-bit nhúng thẳng vào 1 file `.EXE` duy nhất** (nạp 100% trên RAM, không xuất bất kỳ thư mục `backend`, `frontend`, `.py`, `.pyc` hay `.js` nào sang máy khách):
       - `production/Ban_Ung_Dung_1_May/ChaoStudio_Ban_Ung_Dung_1May.zip` (Chỉ chứa **`ChaoStudio.exe`** + `README.md`).
       - `production/Ban_Web_Mang_LAN/ChaoStudio_Ban_Web_Mang_LAN.zip` (Chỉ chứa **`ChaoStudio_WebLAN.exe`** + `README.md`).
     - Bạn có thể bấm **`Cập Nhật Cả 2 Bản Vào Thư Mục production/`** để làm mới đồng thời cả 2 gói hoặc tải lẻ từng gói trực tiếp trên giao diện.
2. Trên góc trái thanh Header của máy Quản trị, bạn có thể bấm **`🖥 Xem App (1 Máy)`** hoặc **`🌐 Xem Web (LAN)`** bất cứ lúc nào để xem trước trực tiếp giao diện của từng bản phát hành.
