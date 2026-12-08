"""
================================================================================
ENTRYPOINT: main.py (Điểm khởi chạy máy chủ Backend ChaoStudio)
ĐÂY LÀ MODULE GÌ:
    File dẫn nhập gọn nhẹ xuất biến `app` từ package kiến trúc module `app.main`.
    Cho phép khởi chạy máy chủ bằng lệnh:
        uvicorn main:app --host 0.0.0.0 --port 5173

HƯỚNG PHÁT TRIỂN TIẾP:
    Không viết logic nghiệp vụ trực tiếp tại file này. Mọi nâng cấp vui lòng chỉnh sửa
    trong các module chuyên biệt bên trong thư mục `backend/app/`.
================================================================================
"""

from app.main import app

__all__ = ["app"]
