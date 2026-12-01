/**
 * ============================================================================
 * MODULE [CHỜ PHÁT TRIỂN TIẾP]: pages/ImageGen.jsx (Tạo Ảnh AI)
 * ĐÂY LÀ MODULE GÌ:
 *   Khung giao diện dự phòng cho tính năng Tạo Ảnh Minh Họa Kịch Bản bằng AI
 *   (VD: kết nối Stable Diffusion / ComfyUI / Flux API).
 *
 * HƯỚNG PHÁT TRIỂN TIẾP:
 *   1. Xây dựng router `/api/image/generate` tại thư mục `backend-omni/app/`.
 *   2. Gọi `apiFetch('/api/image/generate', ...)` tại component này.
 *   3. Bỏ dấu comment dòng `/image-gen` trong `layouts/DashboardLayout.jsx` để hiện lên thanh menu.
 * ============================================================================
 */

import { ImageIcon } from 'lucide-react';

export default function ImageGen() {
  return (
    <div className="studio-card" style={{ textAlign: 'center', padding: '4rem 2rem', maxWidth: '680px', margin: '2rem auto' }}>
      <ImageIcon size={52} color="var(--primary-hover)" style={{ marginBottom: '1rem' }} />
      <h1 style={{ fontSize: '1.35rem', marginBottom: '0.5rem' }}>Module Tạo Ảnh AI</h1>
      <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>
        Module khung đã được chuẩn bị sẵn cấu trúc để tích hợp thêm trong các phiên bản tiếp theo.
      </p>
    </div>
  );
}
