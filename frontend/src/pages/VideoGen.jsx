/**
 * ============================================================================
 * MODULE [CHỜ PHÁT TRIỂN TIẾP]: pages/VideoGen.jsx (Tạo Video / Đồng bộ Khẩu hình AI)
 * ĐÂY LÀ MODULE GÌ:
 *   Khung giao diện dự phòng cho tính năng Ghép Video / Nhép môi nhân vật (Lip-sync)
 *   từ file âm thanh đã tạo ở `VoiceStudio.jsx` (VD: SadTalker / MuseTalk / LivePortrait).
 *
 * HƯỚNG PHÁT TRIỂN TIẾP:
 *   1. Tạo router `/api/video/lipsync` nhận đầu vào là ảnh nhân vật + file WAV từ VoiceStudio.
 *   2. Bỏ dấu comment dòng `/video-gen` trong `layouts/DashboardLayout.jsx` để mở tab trên menu.
 * ============================================================================
 */

import { Video } from 'lucide-react';

export default function VideoGen() {
  return (
    <div className="studio-card" style={{ textAlign: 'center', padding: '4rem 2rem', maxWidth: '680px', margin: '2rem auto' }}>
      <Video size={52} color="var(--secondary)" style={{ marginBottom: '1rem' }} />
      <h1 style={{ fontSize: '1.35rem', marginBottom: '0.5rem' }}>Module Tạo Video AI</h1>
      <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>
        Module khung đã được chuẩn bị sẵn cấu trúc để tích hợp Lip-Sync / Video AI trong tương lai.
      </p>
    </div>
  );
}
