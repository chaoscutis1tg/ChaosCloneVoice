/**
 * ============================================================================
 * MODULE: layouts/DashboardLayout.jsx (Khung Điều hướng Tổng thể & Báo hiệu Chạy Ngầm)
 * ĐÂY LÀ MODULE GÌ:
 *   Cung cấp thanh điều hướng trên cùng (Top Navbar) tông xanh biển nhẹ ổn định,
 *   đồng thời theo dõi trạng thái tác vụ đang chạy ngầm (`active_job`) để hiển thị
 *   nhãn tiến trình ngay trên thanh menu dù người dùng đang ở trang Cài đặt.
 *
 * HƯỚNG PHÁT TRIỂN TIẾP:
 *   - Các module chờ mở rộng (`ImageGen.jsx`, `VideoGen.jsx`) vẫn được giữ sẵn route
 *     trong `App.jsx`. Khi hoàn thiện, bỏ dấu comment ở `NAV_ITEMS` để bật lên menu.
 * ============================================================================
 */

import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Mic2, Settings, AudioWaveform } from 'lucide-react';
import { apiFetch } from '../services/api';

const NAV_ITEMS = [
  { path: '/', label: 'Phòng Thu Giọng AI', icon: Mic2 },
  // Bỏ comment 2 dòng dưới khi triển khai xong module Tạo Ảnh / Tạo Video AI:
  // { path: '/image-gen', label: 'Tạo Ảnh AI', icon: ImageIcon },
  // { path: '/video-gen', label: 'Tạo Video AI', icon: Video },
  { path: '/settings', label: 'Cài đặt & Mạng LAN', icon: Settings },
];

export default function DashboardLayout({ children }) {
  const location = useLocation();
  const [activeJob, setActiveJob] = useState(null);

  useEffect(() => {
    let mounted = true;
    const checkBgJob = async () => {
      try {
        const res = await apiFetch('/api/status');
        if (!res.ok) return;
        const data = await res.json();
        if (mounted) {
          setActiveJob(data.active_job || null);
        }
      } catch {
        // Bỏ qua lỗi mạng tạm thời
      }
    };

    checkBgJob();
    const id = setInterval(checkBgJob, 2500);
    return () => {
      mounted = false;
      clearInterval(id);
    };
  }, []);

  return (
    <div className="app-shell">
      <header className="top-navbar">
        <div className="brand-group">
          <div className="brand-badge">
            <AudioWaveform size={19} />
          </div>
          <span className="brand-title">Chaos Studio</span>
          <span className="brand-version">v2.5 Production</span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexWrap: 'wrap' }}>
          {activeJob && (
            <Link to="/" className="nav-running-pill" title="Nhấn để quay về xem tiến trình tạo giọng đang chạy ngầm">
              <span className="mini-eq" aria-hidden="true">
                <span />
                <span />
                <span />
                <span />
              </span>
              <span>
                Đang tạo ngầm:{' '}
                {activeJob.total_items > 1
                  ? `Câu ${activeJob.current_index || activeJob.completed_items + 1}/${activeJob.total_items}`
                  : activeJob.voice_label || 'Giọng AI'}
              </span>
            </Link>
          )}

          <nav className="top-nav-links">
            {NAV_ITEMS.map((item) => {
              const IconComponent = item.icon;
              const isActive = location.pathname === item.path;
              return (
                <Link
                  key={item.path}
                  to={item.path}
                  className={`top-nav-item ${isActive ? 'active' : ''}`}
                >
                  <IconComponent size={15} />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>
      </header>

      <main className="page-container">{children}</main>
    </div>
  );
}
