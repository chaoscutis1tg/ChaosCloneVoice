/**
 * ============================================================================
 * MODULE: layouts/DashboardLayout.jsx (Khung Điều Hướng & Phân Biệt 2 Bản Phát Hành)
 * ĐÂY LÀ MODULE GÌ:
 *   1. Tách biệt rõ 3 chế độ hiển thị:
 *      - `Bản Quản Trị & Phát Hành` (chỉ có trên máy Chủ sở hữu tại localhost).
 *      - `Bản Ứng Dụng • 1 Máy` (chạy App độc lập ChaoStudio.exe trên 1 máy, không LAN).
 *      - `Bản Web • Mạng LAN` (chạy trên trình duyệt Web, chia sẻ nhiều máy trong mạng LAN).
 *   2. Cho phép Chủ sở hữu bấm xem trước trực tiếp giao diện của cả 2 bản phát hành
 *      (`Xem Bản App 1 Máy` | `Xem Bản Web LAN`) ngay trên thanh Header.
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
  Monitor,
  Globe,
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
  const [serverEditionInfo, setServerEditionInfo] = useState({
    deployment_mode: 'web_lan',
    lan_allowed: true,
    edition_label: 'Bản Web • Mạng LAN',
  });
  const [showLicenseModal, setShowLicenseModal] = useState(false);

  // '' (chế độ thật) | 'desktop' (mô phỏng Bản App 1 Máy) | 'web_lan' (mô phỏng Bản Web LAN)
  const [previewEdition, setPreviewEdition] = useState('');

  const broadcastPreviewMode = (mode) => {
    setPreviewEdition(mode);
    window.__chaos_preview_edition = mode;
    window.dispatchEvent(new CustomEvent('chaostudio-preview-changed', { detail: mode }));
    if (mode && location.pathname === '/seller') {
      navigate('/');
    }
  };

  const syncGlobalStatus = useCallback(async () => {
    try {
      const res = await apiFetch('/api/status');
      if (!res.ok) return;
      const data = await res.json();
      setActiveJob(data.active_job || null);
      if (data.license) setLicenseInfo(data.license);
      if (data.legal) setLegalInfo(data.legal);
      if (data.vendor_contact) setVendorContact(data.vendor_contact);
      setServerEditionInfo({
        deployment_mode: data.deployment_mode || 'web_lan',
        lan_allowed: Boolean(data.lan_allowed),
        edition_label: data.edition_label || 'Bản Web • Mạng LAN',
      });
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
          setServerEditionInfo({
            deployment_mode: data.deployment_mode || 'web_lan',
            lan_allowed: Boolean(data.lan_allowed),
            edition_label: data.edition_label || 'Bản Web • Mạng LAN',
          });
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
  const isSimulatingCustomer = isRealPublisherMachine && Boolean(previewEdition);
  const effectiveIsPublisher = isRealPublisherMachine && !isSimulatingCustomer;

  const simulatedScope =
    previewEdition === 'desktop'
      ? 'single_pc'
      : previewEdition === 'web_lan'
        ? 'lan_server'
        : licenseInfo?.scope;

  const effectiveLicense = licenseInfo
    ? {
        ...licenseInfo,
        is_seller_machine: effectiveIsPublisher,
        scope: simulatedScope,
        scope_label:
          simulatedScope === 'single_pc'
            ? 'Bản Ứng Dụng (Chỉ 1 Máy)'
            : 'Bản Web (Mạng LAN Đa Máy)',
      }
    : null;

  const effectiveCustomerBadge = isSimulatingCustomer
    ? previewEdition === 'desktop'
      ? 'Bản Ứng Dụng • 1 Máy'
      : 'Bản Web • Mạng LAN'
    : !serverEditionInfo.lan_allowed || serverEditionInfo.deployment_mode === 'desktop'
      ? 'Bản Ứng Dụng • 1 Máy'
      : 'Bản Web • Mạng LAN';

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

  return (
    <div className="app-shell">
      {/* Thanh báo hiệu khi Chủ sở hữu đang xem trước 1 trong 2 Bản Phát Hành */}
      {isSimulatingCustomer && (
        <div
          style={{
            background: 'linear-gradient(90deg, rgba(14, 165, 233, 0.22), rgba(45, 212, 191, 0.18))',
            borderBottom: '1px solid rgba(56, 189, 248, 0.38)',
            padding: '0.38rem 1rem',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '0.55rem',
            fontSize: '0.75rem',
            color: '#e0f2fe',
          }}
        >
          <span>
            Đang xem trước giao diện:{' '}
            <strong style={{ color: '#5eead4' }}>
              {previewEdition === 'desktop'
                ? 'Bản Ứng Dụng Desktop (Chỉ 1 Máy • Đã khóa & ẩn mạng LAN)'
                : 'Bản Web Phòng Thu (Mở chia sẻ nhiều máy qua Mạng LAN)'}
            </strong>
          </span>

          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
            <button
              type="button"
              onClick={() =>
                broadcastPreviewMode(previewEdition === 'desktop' ? 'web_lan' : 'desktop')
              }
              className="tag-pill"
              style={{
                fontSize: '0.7rem',
                padding: '0.15rem 0.55rem',
                background: 'rgba(14, 165, 233, 0.18)',
                borderColor: 'rgba(56, 189, 248, 0.45)',
                color: '#bae6fd',
              }}
            >
              {previewEdition === 'desktop' ? <Globe size={11} /> : <Monitor size={11} />}
              <span>
                {previewEdition === 'desktop'
                  ? 'Chuyển xem Bản Web LAN'
                  : 'Chuyển xem Bản App 1 Máy'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => broadcastPreviewMode('')}
              className="tag-pill"
              style={{
                fontSize: '0.7rem',
                padding: '0.15rem 0.6rem',
                background: 'rgba(16, 185, 129, 0.24)',
                borderColor: 'rgba(52, 211, 153, 0.55)',
                color: '#ffffff',
                fontWeight: 600,
              }}
            >
              <EyeOff size={11} />
              <span>Về Bản Quản Trị</span>
            </button>
          </div>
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

          {/* Nhãn phân biệt phiên bản */}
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
                title="Phiên bản Quản trị của Chủ sở hữu: Có quyền cấp Key và xuất cả 2 bản phát hành (App 1 Máy & Web LAN)"
              >
                Bản Quản Trị
              </span>
            ) : (
              <span
                className="brand-version"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.28rem',
                  color: effectiveCustomerBadge.includes('1 Máy') ? '#99f6e4' : '#bae6fd',
                  borderColor: effectiveCustomerBadge.includes('1 Máy')
                    ? 'rgba(45, 212, 191, 0.35)'
                    : 'rgba(56, 189, 248, 0.35)',
                  background: effectiveCustomerBadge.includes('1 Máy')
                    ? 'rgba(45, 212, 191, 0.11)'
                    : 'rgba(14, 165, 233, 0.11)',
                }}
              >
                {effectiveCustomerBadge.includes('1 Máy') ? (
                  <Monitor size={11} />
                ) : (
                  <Globe size={11} />
                )}
                <span>{effectiveCustomerBadge}</span>
              </span>
            ))}

          {/* 2 Nút Xem trước nhanh 2 Bản Phát Hành ngay trên Header của Admin */}
          {statusLoaded && effectiveIsPublisher && (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.32rem' }}>
              <button
                type="button"
                onClick={() => broadcastPreviewMode('desktop')}
                className="tag-pill"
                style={{
                  fontSize: '0.68rem',
                  padding: '0.17rem 0.52rem',
                  color: '#99f6e4',
                  borderColor: 'rgba(45, 212, 191, 0.32)',
                  background: 'rgba(45, 212, 191, 0.08)',
                }}
                title="Xem thử giao diện Bản Ứng Dụng Cá Nhân (Chỉ 1 Máy, ẩn chia sẻ LAN)"
              >
                <Monitor size={11} />
                <span>Xem Bản App (1 Máy)</span>
              </button>

              <button
                type="button"
                onClick={() => broadcastPreviewMode('web_lan')}
                className="tag-pill"
                style={{
                  fontSize: '0.68rem',
                  padding: '0.17rem 0.52rem',
                  color: '#7dd3fc',
                  borderColor: 'rgba(56, 189, 248, 0.32)',
                  background: 'rgba(14, 165, 233, 0.08)',
                }}
                title="Xem thử giao diện Bản Web Phòng Thu (Dùng chung nhiều máy qua Mạng LAN)"
              >
                <Globe size={11} />
                <span>Xem Bản Web (LAN)</span>
              </button>
            </div>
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
                  title="Cấp License Key & Xuất riêng 2 bộ cài: Bản App 1 Máy và Bản Web Mạng LAN"
                >
                  <Award size={15} />
                  <span>Phát hành & Cấp Key</span>
                </Link>
              )}
            </nav>
          )}

          {/* Nút LICENSE cố định nổi bật trên Header */}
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
