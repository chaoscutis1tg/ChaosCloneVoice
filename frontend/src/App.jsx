/**
 * ============================================================================
 * MODULE: App.jsx (Bộ Định Tuyến Giao Diện Chính - Chuyên Dụng Clone Giọng Nói)
 * ĐÂY LÀ MODULE GÌ:
 *   Khai báo bản đồ đường dẫn trang (Routes) tập trung 100% cho hệ thống
 *   Sao chép & Sản xuất Giọng Thoại AI ChaoStudio:
 *   - `/`         : Phòng Thu & Phân Tích Giọng Thoại AI (`VoiceStudio`).
 *   - `/settings` : Cài đặt Hệ thống, Mạng nội bộ & Tùy chọn Mặc định (`Settings`).
 *   - `/seller`   : Trang Cấp Key & Đóng gói bán hàng (chỉ hoạt động trên máy Chủ sở hữu).
 * ============================================================================
 */

import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import DashboardLayout from './layouts/DashboardLayout';
import VoiceStudio from './pages/VoiceStudio';
import VoiceChanger from './pages/VoiceChanger';
import Settings from './pages/Settings';
import './index.css';

export default function App() {
  return (
    <Router>
      <DashboardLayout>
        <Routes>
          <Route path="/" element={<VoiceStudio />} />
          <Route path="/voice-changer" element={<VoiceChanger />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/seller" element={<Navigate to="/" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </DashboardLayout>
    </Router>
  );
}
