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

import { Suspense, lazy } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import DashboardLayout from './layouts/DashboardLayout';
import './index.css';

const VoiceStudio = lazy(() => import('./pages/VoiceStudio'));
const VoiceChanger = lazy(() => import('./pages/VoiceChanger'));
const Settings = lazy(() => import('./pages/Settings'));

export default function App() {
  return (
    <Router>
      <DashboardLayout>
        <Suspense
          fallback={
            <div
              className="studio-card"
              style={{
                maxWidth: '420px',
                margin: '3.5rem auto',
                padding: '1.35rem',
                textAlign: 'center',
                fontSize: '0.84rem',
                color: 'var(--cs-text-muted)',
              }}
            >
              Đang mở không gian làm việc...
            </div>
          }
        >
          <Routes>
            <Route path="/" element={<VoiceStudio />} />
            <Route path="/voice-changer" element={<VoiceChanger />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/seller" element={<Navigate to="/" replace />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </DashboardLayout>
    </Router>
  );
}
