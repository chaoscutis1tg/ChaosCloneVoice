/**
 * ============================================================================
 * MODULE: layouts/DashboardLayout.jsx (Khung Điều Hướng, Phân Biệt Phiên Bản & License Header)
 * ĐÂY LÀ MODULE GÌ:
 *   1. Phân biệt rõ ràng 2 phiên bản:
 *      - `Bản Quản Trị & Phát Hành` (chỉ có trên máy Chủ sở hữu tại localhost): Có nhãn
 *        nhận diện riêng, tab `Phát hành & Cấp Key` và nút `Xem thử Bản Người Dùng` 1 chạm.
 *      - `Bản Người Dùng` (bộ cài .ZIP phát hành cho khách): Giao diện người dùng thuần khiết,
 *        ẩn 100% công cụ tạo Key/đóng gói, bắt buộc nhập License Key mới mở khóa Phòng Thu.
 *   2. Nút `License` luôn hiển thị trên thanh Header để nhập/đổi/gỡ Key mọi lúc.
 * ============================================================================
 */

import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Mic2,
  Settings,
  KeyRound,
  ShieldCheck,
  Lock,
  Award,
  Loader2,
  Eye,
  EyeOff,
} from 'lucide-react';
import { apiFetch } from '../services/api';
import LegalAndLicenseGate from '../components/LegalAndLicenseGate';
import SellerAdmin from '../pages/SellerAdmin';

const NAV_ITEMS = [
  { path: '/', label: 'Phòng Thu Giọng AI', icon: Mic2 },
  { path: '/settings', label: 'Cài đặt Hệ thống', icon: Settings },
];

export default function DashboardLayout({ children }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [statusLoaded, setStatusLoaded] = useState(false);
  const [activeJob, setActiveJob] = useState(null);
  const [licenseInfo, setLicenseInfo] = useState(null);
  const [legalInfo, setLegalInfo] = useState(null);
  const [vendorContact, setVendorContact] = useState(null);
  const [showLicenseModal, setShowLicenseModal] = useState(false);

  // Cho phép Chủ sở hữu bật chế độ "Xem thử đúng giao diện Bản Người Dùng phát hành ra"
  const [previewAsCustomer, setPreviewAsCustomer] = useState(false);

  const syncGlobalStatus = useCallback(async () => {
    try {
      const res = await apiFetch('/api/status');
      if (!res.ok) return;
      const data = await res.json();
      setActiveJob(data.active_job || null);
      if (data.license) setLicenseInfo(data.license);
      if (data.legal) setLegalInfo(data.legal);
      if (data.vendor_contact) setVendorContact(data.vendor_contact);
      setStatusLoaded(true);
    } catch {
      // Giữ trạng thái chờ nếu máy chủ đang khởi động
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    const poll = async () => {
      try {
        const res = await apiFetch('/api/status');
        if (!res.ok) return;
        const data = await res.json();
        if (mounted) {
          setActiveJob(data.active_job || null);
          if (data.license) setLicenseInfo(data.license);
          if (data.legal) setLegalInfo(data.legal);
          if (data.vendor_contact) setVendorContact(data.vendor_contact);
          setStatusLoaded(true);
        }
      } catch {
        // Bỏ qua lỗi mạng tạm thời
      }
    };

    poll();
    const id = setInterval(poll, 3000);
    const handleOpenLicense = () => setShowLicenseModal(true);
    const handleRefreshLicense = () => {
      poll();
    };
    window.addEventListener('chaostudio-open-license', handleOpenLicense);
    window.addEventListener('chaostudio-open-legal', handleOpenLicense);
    window.addEventListener('chaostudio-license-updated', handleRefreshLicense);
    return () => {
      mounted = false;
      clearInterval(id);
      window.removeEventListener('chaostudio-open-license', handleOpenLicense);
      window.removeEventListener('chaostudio-open-legal', handleOpenLicense);
      window.removeEventListener('chaostudio-license-updated', handleRefreshLicense);
    };
  }, []);

  const isRealPublisherMachine = Boolean(licenseInfo?.is_seller_machine);
  const effectiveIsPublisher = isRealPublisherMachine && !previewAsCustomer;
  const effectiveLicense = licenseInfo
    ? { ...licenseInfo, is_seller_machine: effectiveIsPublisher }
    : null;

  const isUnlocked = Boolean(licenseInfo?.valid && legalInfo?.accepted);
  const isExpired = Boolean(licenseInfo && !licenseInfo.valid && licenseInfo.state === 'expired');
  const isOnSellerRoute = location.pathname === '/seller' && effectiveIsPublisher;

  const headerLicenseLabel = !statusLoaded
    ? 'License: Đang kiểm tra...'
    : isUnlocked
      ? licenseInfo.days_remaining < 0
        ? `License: ${licenseInfo.plan_label || 'Vĩnh viễn'}`
        : licenseInfo.expiring_soon
          ? `License: Còn ${licenseInfo.days_remaining} ngày • Gia hạn`
          : `License: ${licenseInfo.plan_label} (${licenseInfo.days_remaining} ngày)`
      : isExpired
        ? 'License: Đã hết hạn • Nhập Key mới'
        : 'License: Chưa kích hoạt • Nhập Key';

  const handleToggleCustomerPreview = () => {
    const next = !previewAsCustomer;
    setPreviewAsCustomer(next);
    if (next && location.pathname === '/seller') {
      navigate('/');
    }
  };

  return (
    <div className="app-shell">
      {/* Thanh báo hiệu khi Chủ sở hữu đang bật chế độ xem thử Bản Phát Hành Cho Người Dùng */}
      {isRealPublisherMachine && previewAsCustomer && (
        <div
          style={{
            background: 'linear-gradient(90deg, rgba(14, 165, 233, 0.22), rgba(45, 212, 191, 0.18))',
            borderBottom: '1px solid rgba(56, 189, 248, 0.38)',
            padding: '0.38rem 1rem',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '0.75rem',
            fontSize: '0.76rem',
            color: '#e0f2fe',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.38rem' }}>
            <Eye size={13} color="#38bdf8" />
            <span>
              Đang mô phỏng đúng 100% giao diện <strong>Bản Người Dùng (Phát hành cho khách)</strong> — ẩn toàn bộ công cụ Tạo Key & Đóng gói.
            </span>
          </span>
          <button
            type="button"
            onClick={handleToggleCustomerPreview}
            className="tag-pill"
            style={{
              fontSize: '0.71rem',
              padding: '0.16rem 0.6rem',
              background: 'rgba(14, 165, 233, 0.28)',
              borderColor: 'rgba(56, 189, 248, 0.55)',
              color: '#ffffff',
              fontWeight: 600,
            }}
          >
            <EyeOff size={11} />
            <span>Thoát xem thử • Về Bản Quản Trị</span>
          </button>
        </div>
      )}

      <LegalAndLicenseGate
        license={effectiveLicense}
        legal={legalInfo}
        vendorContact={vendorContact}
        openModal={showLicenseModal}
        onCloseModal={() => setShowLicenseModal(false)}
        onStateUpdated={syncGlobalStatus}
      />

      <header className="top-navbar">
        <div className="brand-group">
          <div
            className="brand-badge"
            style={{
              width: '36px',
              height: '36px',
              padding: 0,
              background: 'transparent',
              boxShadow: '0 4px 14px rgba(14, 165, 233, 0.28)',
              overflow: 'hidden',
            }}
          >
            <img
              src="/logo-icon.png"
              alt="ChaoStudio"
              style={{ width: '36px', height: '36px', display: 'block' }}
            />
          </div>
          <span className="brand-title">ChaoStudio</span>

          {/* Nhãn phân biệt rõ ràng Bản Quản Trị Phát Hành vs Bản Người Dùng */}
          {statusLoaded &&
            (effectiveIsPublisher ? (
              <span
                className="brand-version"
                style={{
                  color: '#5eead4',
                  borderColor: 'rgba(45, 212, 191, 0.42)',
                  background: 'rgba(45, 212, 191, 0.12)',
                  fontWeight: 600,
                }}
                title="Phiên bản gốc trên máy Chủ sở hữu: Có quyền tạo License Key và xuất bộ cài .ZIP phát hành cho khách"
              >
                Bản Quản Trị & Phát Hành
              </span>
            ) : (
              <span
                className="brand-version"
                style={{
                  color: '#bae6fd',
                  borderColor: 'rgba(56, 189, 248, 0.28)',
                  background: 'rgba(14, 165, 233, 0.10)',
                }}
                title="Phiên bản thương mại dành cho Người dùng cuối"
              >
                Bản Người Dùng
              </span>
            ))}

          {/* Nút chuyển nhanh xem thử giao diện Bản Người Dùng (chỉ hiện trên máy Chủ sở hữu) */}
          {statusLoaded && isRealPublisherMachine && !previewAsCustomer && (
            <button
              type="button"
              onClick={handleToggleCustomerPreview}
              className="tag-pill"
              style={{
                fontSize: '0.69rem',
                padding: '0.18rem 0.55rem',
                color: '#7dd3fc',
                borderColor: 'rgba(56, 189, 248, 0.3)',
                background: 'rgba(14, 165, 233, 0.08)',
              }}
              title="Xem thử giao diện y hệt bản .ZIP khi khách hàng cài trên máy của họ"
            >
              <Eye size={11} />
              <span>Xem như Khách hàng</span>
            </button>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap' }}>
          {isUnlocked && activeJob && (
            <Link to="/" className="nav-running-pill" title="Nhấn để quay về xem tiến trình tạo giọng đang chạy ngầm">
              <span className="mini-eq" aria-hidden="true">
                <span />
                <span />
                <span />
                <span />
              </span>
              <span>
                Đang xử lý:{' '}
                {activeJob.total_items > 1
                  ? `Câu ${activeJob.current_index || activeJob.completed_items + 1}/${activeJob.total_items}`
                  : activeJob.voice_label || 'Giọng AI'}
              </span>
            </Link>
          )}

          {/* Thanh điều hướng: Phòng Thu & Cài đặt CHỈ hiện khi đã kích hoạt License Key */}
          {(isUnlocked || effectiveIsPublisher) && (
            <nav className="top-nav-links">
              {isUnlocked &&
                NAV_ITEMS.map((item) => {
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

              {effectiveIsPublisher && (
                <Link
                  to="/seller"
                  className={`top-nav-item ${location.pathname === '/seller' ? 'active' : ''}`}
                  title="Tạo License Key cho khách (hoặc cho máy này) & Xuất bộ cài .ZIP Bản Người Dùng"
                >
                  <Award size={15} />
                  <span>Phát hành & Cấp Key</span>
                </Link>
              )}
            </nav>
          )}

          {/* Nút LICENSE cố định nổi bật trên Header để nhập/đổi/gỡ Key */}
          <button
            type="button"
            onClick={() => setShowLicenseModal(true)}
            className="btn-secondary"
            style={{
              padding: '0.42rem 0.85rem',
              fontSize: '0.78rem',
              fontWeight: 600,
              borderRadius: '999px',
              background: isUnlocked
                ? 'linear-gradient(135deg, rgba(16, 185, 129, 0.16), rgba(45, 212, 191, 0.10))'
                : 'linear-gradient(135deg, rgba(245, 158, 11, 0.18), rgba(217, 119, 6, 0.10))',
              borderColor: isUnlocked
                ? 'rgba(52, 211, 153, 0.48)'
                : 'rgba(251, 191, 36, 0.50)',
              boxShadow: isUnlocked
                ? '0 2px 10px rgba(16, 185, 129, 0.12)'
                : '0 2px 12px rgba(245, 158, 11, 0.14)',
              color: isUnlocked ? '#6ee7b7' : '#fde68a',
            }}
            title={
              isUnlocked
                ? `Bản quyền: ${licenseInfo?.customer_name || 'Đã kích hoạt'} — Nhấn để xem thông tin hoặc đổi/gỡ Key`
                : 'Nhấn để nhập Mã Bản Quyền (License Key) mở khóa phần mềm'
            }
          >
            <span
              style={{
                width: '7px',
                height: '7px',
                borderRadius: '50%',
                background: isUnlocked ? '#34d399' : '#fbbf24',
                boxShadow: isUnlocked
                  ? '0 0 8px rgba(52, 211, 153, 0.8)'
                  : '0 0 8px rgba(251, 191, 36, 0.8)',
                flexShrink: 0,
              }}
            />
            {isUnlocked ? (
              <ShieldCheck size={14} color="#34d399" />
            ) : statusLoaded ? (
              <KeyRound size={14} color="#fbbf24" />
            ) : (
              <Lock size={14} color="#7dd3fc" />
            )}
            <span>{headerLicenseLabel}</span>
          </button>
        </div>
      </header>

      <main className="page-container">
        {!statusLoaded ? (
          <div
            className="studio-card"
            style={{
              maxWidth: '480px',
              margin: '3.5rem auto',
              padding: '1.6rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.7rem',
              color: '#bae6fd',
              fontSize: '0.88rem',
            }}
          >
            <Loader2 size={18} className="loader" color="#38bdf8" />
            <span>Đang kết nối & kiểm tra bản quyền ChaoStudio...</span>
          </div>
        ) : isOnSellerRoute ? (
          <SellerAdmin licenseInfo={licenseInfo} onLicenseUpdated={syncGlobalStatus} />
        ) : !isUnlocked ? (
          <LegalAndLicenseGate
            license={effectiveLicense}
            legal={legalInfo}
            vendorContact={vendorContact}
            inlineLock
            onStateUpdated={syncGlobalStatus}
          />
        ) : (
          children
        )}
      </main>
    </div>
  );
}
