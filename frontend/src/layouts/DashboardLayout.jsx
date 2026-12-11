/**
 * ============================================================================
 * MODULE: layouts/DashboardLayout.jsx
 * Khung Điều Hướng Sidebar Trái Pastel Fox v2 + Chuyển Giao diện Sáng/Tối
 * & Phân Biệt 3 Chế Độ (Bản Quản Trị / Bản Ứng Dụng 1 Máy / Bản Web Mạng LAN)
 * ============================================================================
 */

import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ShieldCheck,
  KeyRound,
  Lock,
  Loader2,
  Monitor,
  Globe,
  EyeOff,
  ArrowUpCircle,
  CheckCircle2,
  RefreshCw,
} from 'lucide-react';
import { ChaoLogo, ChaoMascot, ChaoIcon } from '../components/brand';
import { apiFetch, buildBrowserLegalAckKey } from '../services/api';
import { attachGlobalVietnameseIme } from '../utils/vietnameseIme';
import { useChaoTheme } from '../utils/theme';
import LegalAndLicenseGate, { LegalTermsScrollModal } from '../components/LegalAndLicenseGate';
import AutoUpdateModal from '../components/AutoUpdateModal';

const SellerAdmin = lazy(() => import('../pages/SellerAdmin'));

const NAV_ITEMS = [
  { path: '/', label: 'Phòng thu giọng AI', iconName: 'waveform' },
  { path: '/voice-changer', label: 'Đổi giọng & Phong cách', iconName: 'voice-clone' },
  { path: '/settings', label: 'Cài đặt hệ thống', iconName: 'settings' },
];

export default function DashboardLayout({ children }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { theme, isDark, toggleTheme } = useChaoTheme();

  const [statusLoaded, setStatusLoaded] = useState(false);
  const [activeJob, setActiveJob] = useState(null);
  const [licenseInfo, setLicenseInfo] = useState(null);
  const [legalInfo, setLegalInfo] = useState(null);
  const [vendorContact, setVendorContact] = useState(null);
  const [totalProfiles, setTotalProfiles] = useState(0);
  const [serverEditionInfo, setServerEditionInfo] = useState({
    deployment_mode: 'web_lan',
    lan_allowed: true,
    edition_label: 'Bản Web • Mạng LAN',
  });
  const [showLicenseModal, setShowLicenseModal] = useState(false);
  const [showUpdateModal, setShowUpdateModal] = useState(false);
  const [autoStartUpdateSeq, setAutoStartUpdateSeq] = useState(0);
  const [updateInfo, setUpdateInfo] = useState(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [buildVersion, setBuildVersion] = useState('');
  const [browserAckTick, setBrowserAckTick] = useState(0);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const workspaceScrollRef = useRef(null);
  const initialUiBundleIdRef = useRef('');

  const checkSoftwareUpdate = useCallback(async (force = false) => {
    setCheckingUpdate(true);
    try {
      const res = await apiFetch(`/api/system/update/check${force ? '?force=true' : ''}`);
      if (res.ok) {
        const data = await res.json();
        setUpdateInfo(data);
        window.dispatchEvent(new CustomEvent('chaostudio-update-info', { detail: data }));
        return data;
      }
    } catch {
      // Bỏ qua êm khi khách dùng Offline không có mạng
    } finally {
      setCheckingUpdate(false);
    }
    return null;
  }, []);

  useEffect(() => {
    if (workspaceScrollRef.current) {
      workspaceScrollRef.current.scrollTop = 0;
    }
  }, [location.pathname]);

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
      if (data.build_version) setBuildVersion(data.build_version);
      if (typeof data.total_profiles === 'number') setTotalProfiles(data.total_profiles);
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

  // Kích hoạt Bộ gõ Tiếng Việt chuẩn chính tả (Telex / VNI) toàn cục
  useEffect(() => {
    return attachGlobalVietnameseIme();
  }, []);

  // Tự đóng sidebar di động khi nhấn phím Escape
  useEffect(() => {
    if (!mobileSidebarOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setMobileSidebarOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileSidebarOpen]);

  useEffect(() => {
    let mounted = true;
    const poll = async () => {
      try {
        const res = await apiFetch('/api/status');
        if (!res.ok) return;
        const data = await res.json();
        if (mounted) {
          if (data.ui_bundle_id) {
            if (!initialUiBundleIdRef.current) {
              initialUiBundleIdRef.current = data.ui_bundle_id;
            } else if (
              initialUiBundleIdRef.current !== data.ui_bundle_id &&
              !data.active_job
            ) {
              window.location.reload();
              return;
            }
          }
          setActiveJob(data.active_job || null);
          if (data.license) setLicenseInfo(data.license);
          if (data.legal) setLegalInfo(data.legal);
          if (data.vendor_contact) setVendorContact(data.vendor_contact);
          if (data.build_version) setBuildVersion(data.build_version);
          if (typeof data.total_profiles === 'number') setTotalProfiles(data.total_profiles);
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
    const handleOpenUpdater = (ev) => {
      setShowUpdateModal(true);
      if (ev?.detail?.autoStart) {
        setAutoStartUpdateSeq((n) => n + 1);
      } else if (ev?.detail?.forceCheck) {
        checkSoftwareUpdate(true);
      }
    };
    const handleRefreshLicense = () => {
      poll();
    };
    const initCheckTimer = setTimeout(() => {
      checkSoftwareUpdate(false);
    }, 250);
    const periodicUpdateTimer = setInterval(() => {
      checkSoftwareUpdate(false);
    }, 15 * 60 * 1000);

    window.addEventListener('chaostudio-open-license', handleOpenLicense);
    window.addEventListener('chaostudio-open-legal', handleOpenLicense);
    window.addEventListener('chaostudio-open-updater', handleOpenUpdater);
    window.addEventListener('chaostudio-license-updated', handleRefreshLicense);
    return () => {
      mounted = false;
      clearInterval(id);
      clearTimeout(initCheckTimer);
      clearInterval(periodicUpdateTimer);
      window.removeEventListener('chaostudio-open-license', handleOpenLicense);
      window.removeEventListener('chaostudio-open-legal', handleOpenLicense);
      window.removeEventListener('chaostudio-open-updater', handleOpenUpdater);
      window.removeEventListener('chaostudio-license-updated', handleRefreshLicense);
    };
  }, [checkSoftwareUpdate]);

  // Tự động khóa phần mềm đúng từng giây ngay khoảnh khắc License Key hết hạn
  useEffect(() => {
    if (!licenseInfo?.valid || !(licenseInfo?.expires_at > 0)) return undefined;
    const msLeft = licenseInfo.expires_at * 1000 - Date.now();
    const delayMs = Math.max(250, Math.min(msLeft + 350, 30000));
    const expTimer = setTimeout(() => {
      if (Date.now() >= licenseInfo.expires_at * 1000) {
        setShowLicenseModal(false);
      }
      syncGlobalStatus();
    }, delayMs);
    return () => clearTimeout(expTimer);
  }, [licenseInfo?.valid, licenseInfo?.expires_at, syncGlobalStatus]);

  const isRealPublisherMachine = Boolean(licenseInfo?.is_seller_machine);
  const isSimulatingCustomer = isRealPublisherMachine && Boolean(previewEdition);
  const effectiveIsPublisher = isRealPublisherMachine && !isSimulatingCustomer;

  const simulatedScope =
    previewEdition === 'desktop'
      ? 'single_pc'
      : previewEdition === 'web_lan'
        ? 'lan_server'
        : licenseInfo?.scope;

  const effectiveDeploymentMode = isSimulatingCustomer
    ? previewEdition
    : serverEditionInfo.deployment_mode || 'web_lan';

  const effectiveLicense = licenseInfo
    ? {
        ...licenseInfo,
        is_seller_machine: effectiveIsPublisher,
        scope: simulatedScope,
        scope_label:
          simulatedScope === 'single_pc'
            ? 'Bản Ứng Dụng (Chỉ 1 Máy)'
            : 'Bản Web (Mạng LAN Đa Máy)',
        required_scope: simulatedScope,
        required_key_prefix: simulatedScope === 'single_pc' ? 'CHAO1-APP' : 'CHAO1-WEB',
      }
    : null;

  const effectiveCustomerBadge = isSimulatingCustomer
    ? previewEdition === 'desktop'
      ? 'Bản Ứng Dụng • 1 Máy'
      : 'Bản Web • Mạng LAN'
    : !serverEditionInfo.lan_allowed || serverEditionInfo.deployment_mode === 'desktop'
      ? 'Bản Ứng Dụng • 1 Máy'
      : 'Bản Web • Mạng LAN';

  // Trên Bản Web LAN: mỗi trình duyệt máy trạm truy cập lần đầu (theo từng Key mới) đều phải cuộn đọc & xác nhận Pháp lý
  let hasBrowserAckForCurrentKey = Boolean(legalInfo?.accepted);
  if (licenseInfo?.valid && effectiveDeploymentMode === 'web_lan') {
    try {
      const ackKey = buildBrowserLegalAckKey(licenseInfo, legalInfo);
      hasBrowserAckForCurrentKey = localStorage.getItem(ackKey) === '1' && Boolean(legalInfo?.accepted);
    } catch {
      hasBrowserAckForCurrentKey = Boolean(legalInfo?.accepted);
    }
  }
  void browserAckTick;

  const needsMandatoryLegalScrollModal = Boolean(
    licenseInfo?.valid && (!legalInfo?.accepted || !hasBrowserAckForCurrentKey)
  );
  const isUnlocked = Boolean(licenseInfo?.valid && legalInfo?.accepted && !needsMandatoryLegalScrollModal);
  const isExpired = Boolean(
    licenseInfo && !licenseInfo.valid && (licenseInfo.state === 'expired' || licenseInfo.state === 'revoked')
  );
  const isOnSellerRoute = location.pathname === '/seller' && effectiveIsPublisher;

  const headerLicenseLabel = !statusLoaded
    ? 'Đang tải...'
    : isUnlocked
      ? effectiveIsPublisher
        ? 'Quản trị'
        : licenseInfo.max_renders > 0
          ? `Demo ${licenseInfo.renders_remaining ?? 0}/${licenseInfo.max_renders}`
          : licenseInfo.days_remaining < 0
            ? 'Vĩnh viễn'
            : licenseInfo.expiring_soon
              ? `Còn ${licenseInfo.days_remaining} ngày`
              : `${licenseInfo.days_remaining} ngày`
      : needsMandatoryLegalScrollModal
        ? 'Xác nhận ĐK'
        : isExpired
          ? 'Hết hạn • Nhập Key'
          : 'Nhập Key';

  const currentPageLabel = isOnSellerRoute
    ? 'Phát hành & Cấp Key'
    : location.pathname === '/voice-changer'
      ? 'Đổi giọng & Phong cách'
      : location.pathname === '/settings'
        ? 'Cài đặt hệ thống'
        : 'Phòng thu giọng AI';

  const handleOpenHistoryShortcut = () => {
    setMobileSidebarOpen(false);
    if (location.pathname !== '/') {
      navigate('/');
      setTimeout(() => {
        window.dispatchEvent(new CustomEvent('chaostudio-open-history'));
      }, 90);
    } else {
      window.dispatchEvent(new CustomEvent('chaostudio-open-history'));
    }
  };

  return (
    <div className="app-shell">
      {/* Thanh báo hiệu khi Chủ sở hữu đang xem trước 1 trong 2 Bản Phát Hành */}
      {isSimulatingCustomer && (
        <div className="cs-preview-banner">
          <span>
            Đang mô phỏng giao diện khách hàng:{' '}
            <strong>
              {previewEdition === 'desktop'
                ? 'Bản Ứng Dụng Desktop (Chỉ 1 Máy • Ẩn mạng LAN)'
                : 'Bản Web Phòng Thu (Chia sẻ nhiều máy qua Mạng LAN)'}
            </strong>
          </span>

          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() =>
                broadcastPreviewMode(previewEdition === 'desktop' ? 'web_lan' : 'desktop')
              }
              className="tag-pill"
            >
              {previewEdition === 'desktop' ? <Globe size={12} /> : <Monitor size={12} />}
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
                background: 'var(--cs-success-surface)',
                borderColor: 'color-mix(in srgb, var(--cs-success) 45%, var(--cs-border))',
                color: 'var(--cs-success)',
              }}
            >
              <EyeOff size={12} />
              <span>Thoát xem thử • Về Bản Quản Trị</span>
            </button>
          </div>
        </div>
      )}

      <AutoUpdateModal
        open={showUpdateModal}
        onClose={() => setShowUpdateModal(false)}
        updateInfo={updateInfo}
        isChecking={checkingUpdate}
        onRecheck={checkSoftwareUpdate}
        isPublisher={effectiveIsPublisher}
        autoStartSeq={autoStartUpdateSeq}
      />

      <LegalAndLicenseGate
        license={effectiveLicense}
        legal={legalInfo}
        vendorContact={vendorContact}
        openModal={showLicenseModal && !needsMandatoryLegalScrollModal}
        onCloseModal={() => setShowLicenseModal(false)}
        onStateUpdated={syncGlobalStatus}
      />

      {statusLoaded && !isOnSellerRoute && needsMandatoryLegalScrollModal && (
        <LegalTermsScrollModal
          key={effectiveLicense?.key_fingerprint || 'legal'}
          license={effectiveLicense}
          legal={legalInfo}
          onAccepted={async () => {
            setBrowserAckTick((n) => n + 1);
            await syncGlobalStatus();
          }}
        />
      )}

      <div className="cs-app-layout">
        {/* Scrim nền mờ cho Sidebar trên màn hình nhỏ */}
        {mobileSidebarOpen && (
          <div
            className="cs-mobile-sidebar-scrim"
            onClick={() => setMobileSidebarOpen(false)}
            aria-hidden="true"
          />
        )}

        {/* THANH ĐIỀU HƯỚNG SIDEBAR DỌC BÊN TRÁI (CHUẨN PASTEL FOX KIT V2) */}
        <aside
          className={`cs-sidebar ${mobileSidebarOpen ? 'mobile-open' : ''}`}
          aria-label="Điều hướng chính ChaoStudio"
        >
          <Link to="/" className="cs-sidebar-brand" title="Trang chủ Phòng thu ChaoStudio">
            <ChaoLogo theme={theme} variant="horizontal" width={168} />
          </Link>

          {/* Thẻ Phiên Bản (Bản Quản Trị / Bản App 1 Máy / Bản Web LAN) */}
          <div className="cs-edition-card">
            <div className="cs-edition-icon" aria-hidden="true">
              {effectiveIsPublisher ? (
                <ChaoIcon name="shield" width={19} decorative />
              ) : effectiveCustomerBadge.includes('1 Máy') ? (
                <ChaoIcon name="desktop" width={19} decorative />
              ) : (
                <ChaoIcon name="globe" width={19} decorative />
              )}
            </div>
            <div className="cs-edition-meta">
              <strong>
                {!statusLoaded
                  ? 'Đang kết nối...'
                  : effectiveIsPublisher
                    ? 'Bản Quản Trị'
                    : effectiveCustomerBadge}
              </strong>
              <small>
                {effectiveIsPublisher
                  ? 'Chủ sở hữu & Phát hành'
                  : effectiveCustomerBadge.includes('1 Máy')
                    ? 'Chạy độc lập trên máy'
                    : 'Phòng thu mạng nội bộ'}
              </small>
            </div>
          </div>

          {/* Nút xem thử nhanh 2 bản phát hành dành riêng cho Admin */}
          {statusLoaded && effectiveIsPublisher && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.36rem' }}>
              <button
                type="button"
                onClick={() => broadcastPreviewMode('desktop')}
                className="tag-pill"
                style={{ justifyContent: 'center', padding: '0.32rem 0.4rem', fontSize: '0.71rem' }}
                title="Xem thử giao diện Bản Ứng Dụng 1 Máy"
              >
                <Monitor size={12} />
                <span>Xem App</span>
              </button>
              <button
                type="button"
                onClick={() => broadcastPreviewMode('web_lan')}
                className="tag-pill"
                style={{ justifyContent: 'center', padding: '0.32rem 0.4rem', fontSize: '0.71rem' }}
                title="Xem thử giao diện Bản Web Mạng LAN"
              >
                <Globe size={12} />
                <span>Xem Web</span>
              </button>
            </div>
          )}

          {(isUnlocked || effectiveIsPublisher) && (
            <>
              <div className="cs-nav-section-label">Điều hướng ứng dụng</div>
              <nav className="cs-sidebar-nav">
                {isUnlocked &&
                  NAV_ITEMS.map((item) => {
                    const isActive = location.pathname === item.path;
                    return (
                      <Link
                        key={item.path}
                        to={item.path}
                        onClick={() => setMobileSidebarOpen(false)}
                        className={`cs-nav-link ${isActive ? 'active' : ''}`}
                      >
                        <ChaoIcon name={item.iconName} width={19} decorative />
                        <span>{item.label}</span>
                        {isActive && <span className="cs-nav-dot" aria-hidden="true" />}
                      </Link>
                    );
                  })}

                {effectiveIsPublisher && (
                  <Link
                    to="/seller"
                    onClick={() => setMobileSidebarOpen(false)}
                    className={`cs-nav-link ${location.pathname === '/seller' ? 'active' : ''}`}
                    title="Cấp License Key & Xuất riêng 2 bộ cài Bản App 1 Máy và Bản Web Mạng LAN"
                  >
                    <ChaoIcon name="key" width={19} decorative />
                    <span>Phát hành & Cấp Key</span>
                    {location.pathname === '/seller' && <span className="cs-nav-dot" aria-hidden="true" />}
                  </Link>
                )}
              </nav>
            </>
          )}

          {isUnlocked && (
            <>
              <div className="cs-nav-section-label">Tiện ích phòng thu</div>
              <div className="cs-sidebar-nav">
                <button
                  type="button"
                  onClick={handleOpenHistoryShortcut}
                  className="cs-nav-link"
                  title="Mở ngăn Lịch sử 20 phiên tạo giọng gần nhất"
                >
                  <ChaoIcon name="history" width={19} decorative />
                  <span>Lịch sử bản thu</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMobileSidebarOpen(false);
                    setShowLicenseModal(true);
                  }}
                  className="cs-nav-link"
                  title="Xem thông tin Mã Thiết Bị, thời hạn Key & Điều khoản pháp lý"
                >
                  <ChaoIcon name="shield" width={19} decorative />
                  <span>Bản quyền & Pháp lý</span>
                  {totalProfiles > 0 && (
                    <span className="cs-nav-badge" title="Số giọng hiện có trên máy">
                      {totalProfiles} giọng
                    </span>
                  )}
                </button>
              </div>
            </>
          )}

          <div className="cs-sidebar-spacer" />

          {/* Thẻ Linh vật Cáo Chao góc dưới Sidebar (tự xoay tròn khi có tiến trình tạo giọng đang chạy) */}
          <div className="cs-sidebar-mascot-card">
            <ChaoMascot
              state={activeJob ? 'loading' : 'welcome'}
              theme={theme}
              width={48}
              height={48}
              orbit={false}
              decorative
            />
            <div style={{ minWidth: 0 }}>
              <strong>{activeJob ? 'Chao đang xử lý âm thanh...' : 'Mỗi giọng nói, một dấu ấn.'}</strong>
              <p>
                {activeJob
                  ? 'Tiến trình tạo giọng đang chạy ngầm ổn định.'
                  : 'Xử lý cục bộ an toàn 100% trên thiết bị của bạn.'}
              </p>
            </div>
          </div>

          <div className="cs-sidebar-foot">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.38rem' }}>
              <span
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: '50%',
                  background: isUnlocked ? 'var(--cs-success)' : 'var(--cs-warning)',
                }}
              />
              <span>
                ChaoStudio{' '}
                {(!updateInfo?.is_standalone_exe && !updateInfo?.update_available && updateInfo?.latest_version) ||
                  buildVersion ||
                  'v3.3.0'}
              </span>
            </span>
            <span>Pastel Fox</span>
          </div>
        </aside>

        {/* KHUNG NỘI DUNG CHÍNH BÊN PHẢI */}
        <div className="cs-main-shell">
          <header className="cs-topbar">
            <div className="cs-topbar-left">
              <button
                type="button"
                className="cs-mobile-menu-btn"
                onClick={() => setMobileSidebarOpen((v) => !v)}
                aria-label="Mở menu điều hướng"
              >
                <ChaoIcon name={mobileSidebarOpen ? 'close' : 'menu'} width={20} decorative />
              </button>

              <div className="cs-breadcrumb">
                <span>ChaoStudio</span>
                <span style={{ opacity: 0.45 }}>/</span>
                <strong>{currentPageLabel}</strong>
              </div>
            </div>

            <div className="cs-topbar-actions">
              {isUnlocked && activeJob && (
                <Link
                  to="/"
                  className="nav-running-pill"
                  title="Nhấn để quay về xem tiến trình tạo giọng đang chạy"
                >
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

              {/* Nút Phiên Bản & Cập Nhật Tự Động 1 Chạm luôn hiển thị cố định trên Header:
                  - Chưa phải bản mới nhất -> Nút Xanh nước biển (bấm 1 chạm tự tải & tự cập nhật ngay)
                  - Đã là bản mới nhất     -> Nút Xanh lá cây "Bản mới nhất / Latest Version" */}
              {statusLoaded && (
                <button
                  type="button"
                  onClick={() => {
                    if (updateInfo?.update_available) {
                      setShowUpdateModal(true);
                      if (updateInfo.can_trigger_update && !activeJob) {
                        setAutoStartUpdateSeq((n) => n + 1);
                      }
                    } else {
                      setShowUpdateModal(true);
                      checkSoftwareUpdate(true);
                    }
                  }}
                  className={`cs-version-pill ${
                    updateInfo?.update_available
                      ? 'update-ready'
                      : checkingUpdate && !updateInfo
                        ? 'checking'
                        : 'latest'
                  }`}
                  title={
                    updateInfo?.update_available
                      ? `Đã có phiên bản mới ${updateInfo.latest_version} — Bấm để phần mềm tự động cập nhật ngay (không cần tải lại gói)`
                      : `Phần mềm đang ở phiên bản mới nhất (${
                          (!updateInfo?.is_standalone_exe && updateInfo?.latest_version) ||
                          buildVersion ||
                          updateInfo?.current_version ||
                          'v3.3.0'
                        }) — Nhấn để kiểm tra cập nhật`
                  }
                >
                  {updateInfo?.update_available ? (
                    <>
                      <ArrowUpCircle size={12} />
                      <span>Update {updateInfo.latest_version}</span>
                    </>
                  ) : checkingUpdate && !updateInfo ? (
                    <>
                      <RefreshCw size={11} className="loader" />
                      <span>Kiểm tra...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 size={12} />
                      <span>
                        Latest{' '}
                        {(!updateInfo?.is_standalone_exe && updateInfo?.latest_version) ||
                          buildVersion ||
                          updateInfo?.current_version ||
                          'v3.3.0'}
                      </span>
                    </>
                  )}
                </button>
              )}

              {/* Nút chuyển chế độ Sáng / Tối gọn nhẹ */}
              <button
                type="button"
                onClick={toggleTheme}
                className="cs-theme-btn"
                aria-label={isDark ? 'Chuyển sang giao diện Sáng' : 'Chuyển sang giao diện Tối'}
                title={isDark ? 'Chuyển sang giao diện Sáng dịu mắt (Trắng Ngọc Trai)' : 'Chuyển sang giao diện Tối (Xanh Navy)'}
              >
                <ChaoIcon name={isDark ? 'sun' : 'moon'} width={13} decorative />
                <span>{isDark ? 'Sáng' : 'Tối'}</span>
              </button>

              {/* Badge LICENSE nhỏ gọn, tinh tế trên Topbar */}
              <button
                type="button"
                onClick={() => setShowLicenseModal(true)}
                className={`cs-license-pill ${isUnlocked ? 'valid' : 'locked'}`}
                title={
                  isUnlocked
                    ? `Bản quyền: ${licenseInfo?.plan_label || 'Đã kích hoạt'} — ${licenseInfo?.customer_name || 'ChaoStudio'} (Nhấn để xem chi tiết hoặc đổi Key)`
                    : 'Nhấn để nhập Mã Bản Quyền (License Key) mở khóa phần mềm'
                }
              >
                {isUnlocked ? (
                  <ShieldCheck size={12} />
                ) : statusLoaded ? (
                  <KeyRound size={12} />
                ) : (
                  <Lock size={12} />
                )}
                <span>{headerLicenseLabel}</span>
              </button>
            </div>
          </header>

          {/* Thanh chuyển trang nhanh 1 chạm tự động hiển thị trên Màn hình dọc hẹp / Chia đôi cửa sổ / Máy tính bảng / Điện thoại */}
          {statusLoaded && (isUnlocked || effectiveIsPublisher) && (
            <nav className="cs-quick-nav-bar" aria-label="Chuyển nhanh khu vực làm việc">
              {isUnlocked &&
                NAV_ITEMS.map((item) => {
                  const isActive = location.pathname === item.path;
                  return (
                    <Link
                      key={item.path}
                      to={item.path}
                      className={`cs-quick-nav-pill ${isActive ? 'active' : ''}`}
                    >
                      <ChaoIcon name={item.iconName} width={16} decorative />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}

              {effectiveIsPublisher && (
                <Link
                  to="/seller"
                  className={`cs-quick-nav-pill ${location.pathname === '/seller' ? 'active' : ''}`}
                >
                  <ChaoIcon name="key" width={16} decorative />
                  <span>Phát hành & Cấp Key</span>
                </Link>
              )}

              {isUnlocked && (
                <button
                  type="button"
                  onClick={handleOpenHistoryShortcut}
                  className="cs-quick-nav-pill"
                >
                  <ChaoIcon name="history" width={16} decorative />
                  <span>Lịch sử</span>
                </button>
              )}
            </nav>
          )}

          <div ref={workspaceScrollRef} className="cs-workspace-scroll">
            <main className="page-container">
              {!statusLoaded ? (
                <div
                  className="studio-card"
                  style={{
                    maxWidth: '460px',
                    margin: '4rem auto',
                    padding: '1.8rem',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '0.85rem',
                    textAlign: 'center',
                  }}
                >
                  <ChaoMascot state="loading" theme={theme} width={104} height={104} loading="eager" />
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', fontWeight: 600 }}>
                    <Loader2 size={17} className="loader" style={{ color: 'var(--cs-primary)' }} />
                    <span>Đang khởi động & kiểm tra bản quyền ChaoStudio...</span>
                  </div>
                </div>
              ) : isOnSellerRoute ? (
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
                      Đang mở Trung tâm Phát hành & Quản trị...
                    </div>
                  }
                >
                  <SellerAdmin licenseInfo={licenseInfo} onLicenseUpdated={syncGlobalStatus} />
                </Suspense>
              ) : needsMandatoryLegalScrollModal ? (
                <div
                  className="studio-card"
                  style={{
                    maxWidth: '520px',
                    margin: '3.5rem auto',
                    padding: '1.75rem',
                    textAlign: 'center',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: '0.75rem',
                  }}
                >
                  <ChaoMascot state="thinking" theme={theme} width={110} height={110} />
                  <p style={{ fontSize: '0.88rem', color: 'var(--cs-text-muted)', lineHeight: 1.6 }}>
                    Vui lòng kéo đọc hết nội dung và xác nhận{' '}
                    <strong style={{ color: 'var(--cs-text)' }}>
                      Điều khoản Dịch vụ & Tuyên bố Miễn trừ Trách nhiệm
                    </strong>{' '}
                    trên hộp thoại đang mở để truy cập Phòng thu.
                  </p>
                </div>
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
        </div>
      </div>
    </div>
  );
}
