/**
 * ============================================================================
 * MODULE: layouts/DashboardLayout.jsx (Khung Điều hướng Tổng thể Ứng dụng)
 * ĐÂY LÀ MODULE GÌ:
 *   Cung cấp thanh điều hướng trên cùng (Top Navbar) tối giản cho bản Production,
 *   giúp giải phóng toàn bộ chiều ngang màn hình cho bố cục Phòng thu 2 cột.
 *
 * HƯỚNG PHÁT TRIỂN TIẾP:
 *   - Các module chờ mở rộng (`ImageGen.jsx`, `VideoGen.jsx`) vẫn được giữ sẵn route
 *     trong `App.jsx`. Khi hoàn thiện tính năng đó, chỉ cần bỏ dấu comment ở mảng
 *     `NAV_ITEMS` bên dưới để hiển thị tab lên thanh menu.
 * ============================================================================
 */

import { Link, useLocation } from 'react-router-dom';
import { Mic2, Settings, AudioWaveform } from 'lucide-react';

const NAV_ITEMS = [
  { path: '/', label: 'Phòng Thu Giọng AI', icon: Mic2 },
  // Bỏ comment 2 dòng dưới khi triển khai xong module Tạo Ảnh / Tạo Video AI:
  // { path: '/image-gen', label: 'Tạo Ảnh AI', icon: ImageIcon },
  // { path: '/video-gen', label: 'Tạo Video AI', icon: Video },
  { path: '/settings', label: 'Hệ thống & Mạng LAN', icon: Settings },
];

export default function DashboardLayout({ children }) {
  const location = useLocation();

  return (
            <div className="app-shell">
              <header className="top-navbar">
                <div className="brand-group">
                  <div className="brand-badge">
                    <AudioWaveform size={20} />
                  </div>
                  <span className="brand-title">Chaos Studio</span>
                  <span className="brand-version">v2.5 Production</span>
                </div>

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
                    <IconComponent size={16} />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </header>

          <main className="page-container">{children}</main>
        </div>
        );
}
