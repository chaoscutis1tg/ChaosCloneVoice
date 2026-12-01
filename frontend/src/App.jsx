/**
 * ============================================================================
 * MODULE: App.jsx (Bộ Định Tuyến Giao Diện Chính - React Router)
 * ĐÂY LÀ MODULE GÌ:
 *   Khai báo bản đồ đường dẫn trang (Routes) của toàn bộ giao diện Web.
 *   Trang chủ `/` mở trực tiếp Phòng Thu Giọng AI 2 cột (`VoiceStudio`).
 * ============================================================================
 */

import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import DashboardLayout from './layouts/DashboardLayout';
import VoiceStudio from './pages/VoiceStudio';
import ImageGen from './pages/ImageGen';
import VideoGen from './pages/VideoGen';
import Settings from './pages/Settings';
import './index.css';

  export default function App() {
    return (
      <Router>
        <DashboardLayout>
          <Routes>
            <Route path="/" element={<VoiceStudio />} />
            <Route path="/image-gen" element={<ImageGen />} />
            <Route path="/video-gen" element={<VideoGen />} />
            <Route path="/settings" element={<Settings />} />
          </Routes>
        </DashboardLayout>
      </Router>
    );
  }
