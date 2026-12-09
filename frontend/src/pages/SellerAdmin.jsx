/**
 * ============================================================================
 * MODULE: pages/SellerAdmin.jsx
 * Trung Tâm Phát Hành 2 Phiên Bản & Cấp License Key (Pastel Fox v2)
 * Chỉ hiển thị trên máy Chủ sở hữu (ẩn 100% trên bản giao khách)
 * ============================================================================
 */

import { useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import {
  KeyRound,
  Copy,
  Check,
  PackageCheck,
  Loader2,
  ShieldCheck,
  ArrowLeft,
  Headset,
  Save,
  Monitor,
  Globe,
  FolderCheck,
} from 'lucide-react';
import { ChaoIcon } from '../components/brand';
import { apiFetch, buildApiUrl, copyTextSafe } from '../services/api';

export default function SellerAdmin({ licenseInfo, onLicenseUpdated }) {
  const navigate = useNavigate();
  const [myHwid, setMyHwid] = useState(licenseInfo?.hwid || '');
  const [serverDeploymentMode, setServerDeploymentMode] = useState('web_lan');
  const [allVoices, setAllVoices] = useState([]);
  const [royaltyFreeVoices, setRoyaltyFreeVoices] = useState([]);

  const [buyerHwid, setBuyerHwid] = useState('');
  const [buyerName, setBuyerName] = useState('');
  const [buyerScope, setBuyerScope] = useState('single_pc');
  const [buyerPlan, setBuyerPlan] = useState('lifetime');
  const [customDays, setCustomDays] = useState(90);
  const [keyAllowedVoices, setKeyAllowedVoices] = useState([]);
  const [issuingKey, setIssuingKey] = useState(false);
  const [issuedResult, setIssuedResult] = useState(null);
  const [productionAutoSynced, setProductionAutoSynced] = useState(false);
  const [issueErr, setIssueErr] = useState('');
  const [copiedKey, setCopiedKey] = useState(false);
  const [activatingThisPc, setActivatingThisPc] = useState(false);

  const [adminName, setAdminName] = useState('Admin ChaoStudio');
  const [phoneZalo, setPhoneZalo] = useState('');
  const [contactLink, setContactLink] = useState('');
  const [savingContact, setSavingContact] = useState(false);
  const [contactSaved, setContactSaved] = useState(false);

  const [prodPackages, setProdPackages] = useState(null);
  const [exportingMode, setExportingMode] = useState('');
  const [exportMsg, setExportMsg] = useState('');
  const [exportErr, setExportErr] = useState('');

  useEffect(() => {
    let active = true;
    const loadSellerData = async () => {
      try {
        const res = await apiFetch('/api/seller/info');
        if (!res.ok) return;
        const data = await res.json();
        if (active) {
          if (data.hwid) setMyHwid(data.hwid);
          if (data.deployment_mode) setServerDeploymentMode(data.deployment_mode);
          const voicesList = Array.isArray(data.voices) ? data.voices : [];
          const rfList = Array.isArray(data.royalty_free_voices) ? data.royalty_free_voices : [];
          setAllVoices(voicesList);
          setRoyaltyFreeVoices(rfList);
          const defaultVoices = rfList.length > 0 ? rfList : voicesList.slice(0, 5);
          setKeyAllowedVoices((prev) => (prev.length > 0 ? prev : defaultVoices));
          if (data.vendor_contact) {
            setAdminName(data.vendor_contact.admin_name || 'Admin ChaoStudio');
            setPhoneZalo(data.vendor_contact.phone_zalo || '');
            setContactLink(data.vendor_contact.contact_link || '');
          }
          if (data.production_packages) {
            setProdPackages(data.production_packages);
          }
        }
      } catch {
        // ignore
      }
    };
    loadSellerData();
    return () => {
      active = false;
    };
  }, []);

  if (licenseInfo && !licenseInfo.is_seller_machine) {
    return <Navigate to="/" replace />;
  }

  const toggleKeyAllowedVoice = (vName) => {
    setKeyAllowedVoices((prev) =>
      prev.includes(vName) ? prev.filter((x) => x !== vName) : [...prev, vName]
    );
  };

  const handleIssueKey = async () => {
    if (!buyerHwid.trim() || issuingKey) return;
    setIssuingKey(true);
    setIssueErr('');
    setProductionAutoSynced(false);
    try {
      const payload = {
        target_hwid: buyerHwid.trim(),
        customer_name: buyerName.trim() || 'Khách hàng ChaoStudio',
        plan: buyerPlan,
        scope: buyerScope,
        allowed_voices: keyAllowedVoices,
      };
      if (buyerPlan === 'custom') {
        payload.duration_days = Math.max(1, Math.min(3650, Number(customDays) || 30));
      }
      const res = await apiFetch('/api/license/issue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Không thể tạo Mã Bản Quyền.');
      setIssuedResult(data.issued);
      if (data.production_packages) {
        setProdPackages(data.production_packages);
      }
      if (data.production_auto_synced) {
        setProductionAutoSynced(true);
      }
    } catch (err) {
      setIssueErr(err.message || 'Lỗi khi tạo Mã Bản Quyền.');
    } finally {
      setIssuingKey(false);
    }
  };

  const handleCopyKey = async () => {
    if (!issuedResult?.license_key) return;
    const ok = await copyTextSafe(issuedResult.license_key);
    if (ok) {
      setCopiedKey(true);
      setTimeout(() => setCopiedKey(false), 2200);
    }
  };

  const handleActivateDirectlyOnThisMachine = async () => {
    if (!issuedResult?.license_key || activatingThisPc) return;
    setActivatingThisPc(true);
    setIssueErr('');
    try {
      const res = await apiFetch('/api/license/activate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          license_key: issuedResult.license_key,
          accept_legal: false,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Key này không dành cho Mã máy hiện tại.');
      window.dispatchEvent(new CustomEvent('chaostudio-license-updated'));
      await onLicenseUpdated?.();
      navigate('/');
    } catch (err) {
      setIssueErr(err.message || 'Không thể kích hoạt cho máy này.');
    } finally {
      setActivatingThisPc(false);
    }
  };

  const handleSaveVendorContact = async () => {
    if (savingContact) return;
    setSavingContact(true);
    try {
      const res = await apiFetch('/api/seller/contact', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          admin_name: adminName.trim() || 'Admin ChaoStudio',
          phone_zalo: phoneZalo.trim(),
          contact_link: contactLink.trim(),
        }),
      });
      if (res.ok) {
        setContactSaved(true);
        setTimeout(() => setContactSaved(false), 2500);
        window.dispatchEvent(new CustomEvent('chaostudio-license-updated'));
      }
    } finally {
      setSavingContact(false);
    }
  };

  const handleExportPackageByMode = async (pkgMode) => {
    if (exportingMode) return;
    setExportingMode(pkgMode);
    setExportErr('');
    setExportMsg('');
    try {
      await apiFetch('/api/seller/contact', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          admin_name: adminName.trim() || 'Admin ChaoStudio',
          phone_zalo: phoneZalo.trim(),
          contact_link: contactLink.trim(),
        }),
      });

      const res = await apiFetch('/api/license/prepare-package', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          demo_profiles: royaltyFreeVoices,
          package_mode: pkgMode,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || 'Không thể đóng gói bộ cài thương mại.');
      }

      if (data.production_packages) {
        setProdPackages(data.production_packages);
      }

      const dlUrl = buildApiUrl(data.download_url);
      const a = document.createElement('a');
      a.href = dlUrl;
      a.download = data.filename || 'ChaoStudio_Release.zip';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);

      const folderNote =
        pkgMode === 'desktop'
          ? 'production/Ban_Ung_Dung_1_May/'
          : 'production/Ban_Web_Mang_LAN/';
      setExportMsg(
        `Đã lưu vào "${folderNote}${data.filename}" và tải về máy (nhúng mã hóa đủ ${allVoices.length} giọng chờ mở khóa theo Key)!`
      );
    } catch (err) {
      setExportErr(err.message || 'Lỗi khi xuất bộ cài giao khách.');
    } finally {
      setExportingMode('');
    }
  };

  const handleBuildBothToProductionFolder = async () => {
    if (exportingMode) return;
    setExportingMode('both');
    setExportErr('');
    setExportMsg('');
    try {
      await apiFetch('/api/seller/contact', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          admin_name: adminName.trim() || 'Admin ChaoStudio',
          phone_zalo: phoneZalo.trim(),
          contact_link: contactLink.trim(),
        }),
      });

      const res = await apiFetch('/api/license/build-production', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          demo_profiles: royaltyFreeVoices,
          package_mode: 'both',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || 'Không thể đóng gói vào thư mục production.');
      }
      if (data.production_packages) {
        setProdPackages(data.production_packages);
      }
      setExportMsg(
        `Đã cập nhật đồng thời ChaoStudioApplication.zip và ChaoStudioWebsite.zip vào "production/" (nhúng mã hóa đủ ${allVoices.length} giọng)!`
      );
    } catch (err) {
      setExportErr(err.message || 'Lỗi khi lưu vào thư mục production.');
    } finally {
      setExportingMode('');
    }
  };

  const isIssuedForCurrentPc =
    issuedResult && (issuedResult.hwid === myHwid || issuedResult.hwid === 'ANY');
  const currentRunningScope = serverDeploymentMode === 'desktop' ? 'single_pc' : 'lan_server';
  const canActivateDirectlyHere = Boolean(
    isIssuedForCurrentPc && issuedResult?.scope === currentRunningScope
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem', minWidth: 0 }}>
      {/* Đầu trang Quản trị */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: '0.65rem' }}>
        <div style={{ minWidth: 0 }}>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.45rem',
              fontSize: '0.68rem',
              fontWeight: 700,
              letterSpacing: '0.1em',
              textTransform: 'uppercase',
              color: 'var(--cs-primary-ink)',
              marginBottom: '0.18rem',
            }}
          >
            <span style={{ width: 14, height: 1.5, background: 'currentColor', display: 'inline-block' }} />
            <span>Bản Quản Trị • Chủ Sở Hữu</span>
          </div>
          <h1 style={{ fontSize: 'clamp(1.18rem, 2vw, 1.45rem)', fontWeight: 750, color: 'var(--cs-text)', lineHeight: 1.25 }}>
            Trung Tâm Phát Hành 2 Phiên Bản & Cấp License Key
          </h1>
          <p style={{ fontSize: '0.8rem', color: 'var(--cs-text-muted)', marginTop: '0.14rem' }}>
            Ký tạo License Key phân quyền từng giọng và xuất riêng Bản Ứng Dụng (1 Máy) & Bản Web (Mạng LAN)
          </p>
        </div>

        <button
          type="button"
          onClick={() => navigate('/')}
          className="btn-secondary"
        >
          <ArrowLeft size={14} />
          <span>Quay về Phòng thu</span>
        </button>
      </div>

      {/* BỐ CỤC 2 CỘT CHUẨN KIT V2: CỘT TRÁI CẤP KEY, CỘT PHẢI LIÊN HỆ & XUẤT BỘ CÀI */}
      <div className="studio-grid">
        {/* CỘT TRÁI: MỤC 1 — TẠO MỚI HOẶC GIA HẠN LICENSE KEY + CHỌN GIỌNG TRỰC TIẾP */}
        <div className="studio-left-panel">
          <div className="studio-card">
            <div className="section-header">
              <div className="section-title">
                <ChaoIcon name="key" width={18} style={{ color: 'var(--cs-primary-ink)' }} decorative />
                <span>1. Tạo Mới hoặc Gia Hạn License Key</span>
              </div>
              <span className="readonly-badge">ADMIN KEYGEN</span>
            </div>

            <div className="responsive-2col" style={{ gap: '0.75rem', marginBottom: '0.75rem' }}>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.36rem' }}>
                  <label className="field-label" style={{ marginBottom: 0 }}>
                    Mã Thiết Bị khách gửi
                  </label>
                  {myHwid && (
                    <button
                      type="button"
                      onClick={() => {
                        setBuyerHwid(myHwid);
                        if (!buyerName.trim()) setBuyerName('Chủ sở hữu ChaoStudio');
                        setBuyerScope(serverDeploymentMode === 'desktop' ? 'single_pc' : 'lan_server');
                      }}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        color: 'var(--cs-primary-ink)',
                        fontSize: '0.74rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      + Điền mã máy này
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  data-no-vn-ime="true"
                  placeholder="VD: CS-8A4F-29D1-E7C0"
                  value={buyerHwid}
                  onChange={(e) => setBuyerHwid(e.target.value)}
                  className="control-input mono"
                />
              </div>

              <div>
                <label className="field-label">Tên Khách hàng / Đơn vị đăng ký</label>
                <input
                  type="text"
                  placeholder="VD: Studio Truyền thông Minh Anh"
                  value={buyerName}
                  onChange={(e) => setBuyerName(e.target.value)}
                  className="control-input"
                />
              </div>
            </div>

            <div className="responsive-2col" style={{ gap: '0.7rem', marginBottom: '0.72rem' }}>
              <div style={{ minWidth: 0 }}>
                <label className="field-label">Loại phiên bản cấp cho khách</label>
                <select
                  value={buyerScope}
                  onChange={(e) => setBuyerScope(e.target.value)}
                  className="control-select"
                >
                  <option value="single_pc">Bản App 1 Máy (CHAO1-APP)</option>
                  <option value="lan_server">Bản Web LAN (CHAO1-WEB)</option>
                </select>
              </div>

              <div style={{ display: 'flex', gap: '0.45rem', minWidth: 0 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <label className="field-label">Thời hạn bản quyền</label>
                  <select
                    value={buyerPlan}
                    onChange={(e) => setBuyerPlan(e.target.value)}
                    className="control-select"
                  >
                    <option value="lifetime">Vĩnh viễn (Trọn đời)</option>
                    <option value="yearly">Gói 1 Năm (365 ngày)</option>
                    <option value="monthly">Gói 1 Tháng (30 ngày)</option>
                    <option value="trial">Gói Dùng thử (7 ngày)</option>
                    <option value="days_3">Gói 3 Ngày (72 giờ)</option>
                    <option value="custom">Tùy chỉnh số ngày...</option>
                  </select>
                </div>

                {buyerPlan === 'custom' && (
                  <div style={{ width: '84px', flexShrink: 0 }}>
                    <label className="field-label">Số ngày</label>
                    <input
                      type="number"
                      min={1}
                      max={3650}
                      value={customDays}
                      onChange={(e) => setCustomDays(Math.max(1, Math.min(3650, parseInt(e.target.value || '30', 10))))}
                      className="control-input mono"
                      style={{ textAlign: 'center', padding: '0.5rem 0.4rem' }}
                    />
                  </div>
                )}
              </div>
            </div>

            {/* BẢNG CHỌN GIỌNG DUY NHẤT NGAY TRONG MỤC 1 */}
            {allVoices.length > 0 && (
              <div
                className="sub-drawer"
                style={{
                  marginBottom: '0.9rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.55rem',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.45rem' }}>
                  <span style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--cs-text)' }}>
                    Chọn các Giọng mẫu mở khóa cho Key này ({keyAllowedVoices.length}/{allVoices.length} giọng):
                  </span>
                  <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                    {royaltyFreeVoices.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setKeyAllowedVoices(royaltyFreeVoices)}
                        className="tag-pill"
                        style={{ background: 'var(--cs-card-bg)' }}
                      >
                        Chỉ 7 Giọng Cơ Bản ({royaltyFreeVoices.length})
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setKeyAllowedVoices(allVoices)}
                      className="tag-pill"
                      style={{ background: 'var(--cs-card-bg)' }}
                    >
                      Chọn tất cả ({allVoices.length})
                    </button>
                    {keyAllowedVoices.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setKeyAllowedVoices([])}
                        className="tag-pill"
                        style={{ background: 'var(--cs-card-bg)' }}
                      >
                        Bỏ chọn (0)
                      </button>
                    )}
                  </div>
                </div>

                <span style={{ fontSize: '0.75rem', color: 'var(--cs-text-muted)', lineHeight: 1.48 }}>
                  Tích xanh giọng nào bên dưới rồi bấm <strong>Tạo License Key</strong>, khách chạy bộ cài <code>production/</code> và nhập mã Key sẽ tự động mở khóa kèm đúng <strong>{keyAllowedVoices.length} giọng</strong> đã tích (vẫn giữ nguyên 100% giọng riêng khách tự thêm):
                </span>

                {keyAllowedVoices.length === 0 && (
                  <div
                    style={{
                      padding: '0.52rem 0.72rem',
                      borderRadius: '9px',
                      background: 'var(--cs-warning-surface)',
                      border: '1px solid color-mix(in srgb, var(--cs-warning) 42%, var(--cs-border))',
                      fontSize: '0.75rem',
                      color: 'var(--cs-warning)',
                      lineHeight: 1.45,
                    }}
                  >
                    ⚠ Bạn đang bỏ trống <strong>0 giọng mẫu</strong> — khách nhập Key này sẽ không có giọng mẫu đi kèm (chỉ giữ giọng khách tự tải lên). Hãy tích chọn các giọng muốn gửi kèm Key!
                  </div>
                )}

                {prodPackages && Array.isArray(prodPackages.missing_voices) && prodPackages.missing_voices.length > 0 && (
                  <div
                    style={{
                      padding: '0.52rem 0.72rem',
                      borderRadius: '9px',
                      background: 'var(--cs-primary-soft)',
                      border: '1px solid color-mix(in srgb, var(--cs-primary) 42%, var(--cs-border))',
                      fontSize: '0.74rem',
                      color: 'var(--cs-primary-ink)',
                      lineHeight: 1.45,
                    }}
                  >
                    ↻ Phát hiện <strong>{prodPackages.missing_voices.length} giọng mới</strong> vừa thêm vào Kho Giọng: khi bạn bấm <strong>Tạo License Key</strong>, hệ thống sẽ tự động cập nhật luôn cả 2 gói <code>production/</code> để đảm bảo bản xuất ra kèm đủ 100% giọng đã tích.
                  </div>
                )}

                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: '0.32rem',
                    maxHeight: '132px',
                    overflowY: 'auto',
                    padding: '0.52rem',
                    borderRadius: '10px',
                    background: 'var(--cs-card-bg)',
                    border: '1px solid var(--cs-border)',
                  }}
                >
                  {allVoices.map((vName) => {
                    const picked = keyAllowedVoices.includes(vName);
                    return (
                      <button
                        key={vName}
                        type="button"
                        onClick={() => toggleKeyAllowedVoice(vName)}
                        className="tag-pill"
                        style={{
                          fontSize: '0.74rem',
                          background: picked ? 'var(--cs-success-surface)' : 'var(--cs-well-bg)',
                          borderColor: picked
                            ? 'color-mix(in srgb, var(--cs-success) 55%, var(--cs-border))'
                            : 'var(--cs-border)',
                          color: picked ? 'var(--cs-success)' : 'var(--cs-text-muted)',
                          fontWeight: picked ? 700 : 500,
                        }}
                      >
                        {picked ? '✓ ' : '+ '}
                        {vName}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={handleIssueKey}
              disabled={issuingKey || !buyerHwid.trim()}
              className="btn-generate"
            >
              {issuingKey ? <Loader2 size={17} className="loader" /> : <KeyRound size={17} />}
              <span>Tạo License Key ({keyAllowedVoices.length} giọng)</span>
            </button>

            {issueErr && (
              <div className="license-alert-error" style={{ marginTop: '0.75rem' }}>
                {issueErr}
              </div>
            )}

            {issuedResult && (
              <div
                className="sub-drawer"
                style={{
                  marginTop: '0.9rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.6rem',
                  background: 'var(--cs-success-surface)',
                  borderColor: 'color-mix(in srgb, var(--cs-success) 42%, var(--cs-border))',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                    <span className="readonly-badge">
                      {issuedResult.key_prefix || (issuedResult.scope === 'single_pc' ? 'CHAO1-APP' : 'CHAO1-WEB')}
                    </span>
                    <strong style={{ fontSize: '0.82rem', color: 'var(--cs-success)' }}>
                      {issuedResult.customer_name} • {issuedResult.plan_label} ({issuedResult.hwid})
                    </strong>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.42rem', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={handleCopyKey}
                      className="btn-secondary"
                      style={{ borderColor: 'var(--cs-primary)', color: 'var(--cs-primary-ink)' }}
                    >
                      {copiedKey ? <Check size={14} style={{ color: 'var(--cs-success)' }} /> : <Copy size={14} />}
                      <span>{copiedKey ? 'Đã sao chép Key!' : 'Sao chép Key gửi khách'}</span>
                    </button>

                    {canActivateDirectlyHere && (
                      <button
                        type="button"
                        onClick={handleActivateDirectlyOnThisMachine}
                        disabled={activatingThisPc}
                        className="btn-secondary"
                        style={{ borderColor: 'var(--cs-success)', color: 'var(--cs-success)' }}
                      >
                        {activatingThisPc ? <Loader2 size={14} className="loader" /> : <ShieldCheck size={14} />}
                        <span>Kích hoạt luôn cho máy này</span>
                      </button>
                    )}
                  </div>
                </div>

                <div
                  style={{
                    fontSize: '0.74rem',
                    color: 'var(--cs-text-muted)',
                    lineHeight: 1.46,
                    maxHeight: '50px',
                    overflowY: 'auto',
                    paddingRight: '0.25rem',
                  }}
                >
                  <strong style={{ color: 'var(--cs-text)' }}>
                    Giọng đi kèm Key khi khách nhập ({issuedResult.allowed_voices?.length || 0} giọng):
                  </strong>{' '}
                  {(issuedResult.allowed_voices || []).length > 0
                    ? (issuedResult.allowed_voices || []).join(', ')
                    : 'Chỉ giữ giọng riêng của khách'}
                </div>

                {productionAutoSynced && (
                  <div style={{ fontSize: '0.73rem', color: 'var(--cs-success)', fontWeight: 600 }}>
                    ✓ Đã tự động cập nhật lại cả 2 gói .ZIP trong thư mục production/ để nhúng đủ các giọng mới vừa tích!
                  </div>
                )}

                <code
                  style={{
                    display: 'block',
                    maxHeight: '76px',
                    overflowY: 'auto',
                    padding: '0.55rem 0.72rem',
                    borderRadius: '10px',
                    background: 'var(--cs-card-bg)',
                    border: '1px solid var(--cs-border-control)',
                    color: 'var(--cs-text)',
                    fontSize: '0.74rem',
                    wordBreak: 'break-all',
                    lineHeight: 1.46,
                  }}
                >
                  {issuedResult.license_key}
                </code>
              </div>
            )}
          </div>
        </div>

        {/* CỘT PHẢI: MỤC 2 LIÊN HỆ ADMIN & MỤC 3 XUẤT 2 BỘ CÀI .ZIP */}
        <div className="studio-right-panel">
          <div className="studio-card">
            <div className="section-header">
              <div className="section-title">
                <Headset size={17} style={{ color: 'var(--cs-primary-ink)' }} />
                <span>2. Thông Tin Liên Hệ Admin</span>
              </div>
              {contactSaved && (
                <span className="readonly-badge" style={{ textTransform: 'none', color: 'var(--cs-success)' }}>
                  <Check size={11} />
                  <span>Đã lưu</span>
                </span>
              )}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem', marginBottom: '0.78rem' }}>
              <div>
                <label className="field-label">Tên Admin / Đơn vị cung cấp</label>
                <input
                  type="text"
                  placeholder="VD: Admin ChaoStudio"
                  value={adminName}
                  onChange={(e) => setAdminName(e.target.value)}
                  className="control-input"
                />
              </div>

              <div className="responsive-2col">
                <div>
                  <label className="field-label">Số điện thoại / Zalo nhận cấp Key</label>
                  <input
                    type="text"
                    data-no-vn-ime="true"
                    placeholder="VD: 0912.345.678"
                    value={phoneZalo}
                    onChange={(e) => setPhoneZalo(e.target.value)}
                    className="control-input"
                  />
                </div>

                <div>
                  <label className="field-label">Website / Facebook / Email</label>
                  <input
                    type="text"
                    data-no-vn-ime="true"
                    placeholder="VD: contact@chaostudio.vn"
                    value={contactLink}
                    onChange={(e) => setContactLink(e.target.value)}
                    className="control-input"
                  />
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="button"
                onClick={handleSaveVendorContact}
                disabled={savingContact}
                className="btn-secondary"
                style={{ borderColor: 'var(--cs-primary)', color: 'var(--cs-primary-ink)' }}
              >
                {savingContact ? <Loader2 size={14} className="loader" /> : <Save size={14} />}
                <span>Lưu Thông Tin Liên Hệ Admin</span>
              </button>
            </div>
          </div>

          {/* MỤC 3: XUẤT 2 BỘ CÀI PHÁT HÀNH GIAO KHÁCH */}
          <div className="studio-card">
            <div className="section-header">
              <div className="section-title">
                <PackageCheck size={17} style={{ color: 'var(--cs-primary-ink)' }} />
                <span>3. Xuất Bộ Cài Phát Hành Giao Khách (.ZIP)</span>
              </div>
              <span className="readonly-badge" style={{ color: 'var(--cs-success)' }}>
                256-BIT ({allVoices.length} GIỌNG)
              </span>
            </div>

            <div
              style={{
                marginBottom: '0.85rem',
                padding: '0.72rem 0.9rem',
                borderRadius: '11px',
                background: 'var(--cs-success-surface)',
                border: '1px solid color-mix(in srgb, var(--cs-success) 38%, var(--cs-border))',
                fontSize: '0.77rem',
                color: 'var(--cs-text)',
                lineHeight: 1.52,
              }}
            >
              ✓ Toàn bộ <strong>{allVoices.length}/{allVoices.length} giọng mẫu</strong> được nhúng ẩn mã hóa 256-bit trực tiếp vào <strong>1 file <code>.EXE</code> duy nhất</strong> (không lộ mã nguồn hay file <code>.wav</code>). Khách chỉ tải 1 lần, về sau mở thêm giọng chỉ cần gửi mã Key mới từ <strong>Mục 1</strong>.
            </div>

            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '0.65rem',
                padding: '0.75rem 0.95rem',
                marginBottom: '0.85rem',
                borderRadius: '12px',
                background: 'var(--cs-primary-soft)',
                border: '1px solid color-mix(in srgb, var(--cs-primary) 38%, var(--cs-border))',
              }}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.16rem' }}>
                <span style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--cs-primary-ink)', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                  <FolderCheck size={16} />
                  <span>Lưu trực tiếp vào thư mục <code>production/</code></span>
                </span>
                <span style={{ fontSize: '0.74rem', color: 'var(--cs-text-muted)' }}>
                  Cập nhật đồng thời cả <code>ChaoStudioApplication.zip</code> & <code>ChaoStudioWebsite.zip</code>
                </span>
              </div>

              <button
                type="button"
                onClick={handleBuildBothToProductionFolder}
                disabled={Boolean(exportingMode)}
                className="btn-generate"
                style={{ width: 'auto', minHeight: '40px', padding: '0 1.1rem', fontSize: '0.81rem' }}
              >
                {exportingMode === 'both' ? <Loader2 size={15} className="loader" /> : <FolderCheck size={15} />}
                <span>
                  {exportingMode === 'both' ? 'Đang đóng gói...' : 'Cập Nhật Cả 2 Bản production/'}
                </span>
              </button>
            </div>

            <div className="cs-auto-fit-cards">
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '0.6rem',
                  padding: '0.82rem 0.88rem',
                  borderRadius: '13px',
                  background: 'var(--cs-well-bg)',
                  border: '1px solid var(--cs-border)',
                  minWidth: 0,
                }}
              >
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.42rem', fontWeight: 700, color: 'var(--cs-text)', fontSize: '0.86rem' }}>
                    <Monitor size={15} style={{ color: 'var(--cs-primary-ink)', flexShrink: 0 }} />
                    <span>Bản Ứng Dụng (1 Máy)</span>
                  </div>
                  <p style={{ fontSize: '0.74rem', color: 'var(--cs-text-muted)', lineHeight: 1.46, marginTop: '0.28rem' }}>
                    1 file <code>ChaoStudio.exe</code> duy nhất. Tự cài đặt 0–100% lần đầu rồi mở thẳng App. Khóa cứng 1 máy.
                  </p>
                  {prodPackages?.desktop?.exists && (
                    <p style={{ fontSize: '0.71rem', color: 'var(--cs-success)', fontWeight: 600, marginTop: '0.26rem' }}>
                      ✓ Sẵn sàng: {prodPackages.desktop.size_kb} KB ({prodPackages.desktop.embedded_voice_count ?? allVoices.length}/{allVoices.length} giọng)
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => handleExportPackageByMode('desktop')}
                  disabled={Boolean(exportingMode)}
                  className="btn-secondary"
                  style={{ width: '100%', borderColor: 'var(--cs-primary)', color: 'var(--cs-primary-ink)' }}
                  title="Đóng gói & tải về ChaoStudioApplication.zip"
                >
                  {exportingMode === 'desktop' ? (
                    <Loader2 size={14} className="loader" style={{ flexShrink: 0 }} />
                  ) : (
                    <Monitor size={14} style={{ flexShrink: 0 }} />
                  )}
                  <span>
                    {exportingMode === 'desktop' ? 'Đang xuất...' : 'Xuất ChaoStudioApplication.zip'}
                  </span>
                </button>
              </div>

              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '0.6rem',
                  padding: '0.82rem 0.88rem',
                  borderRadius: '13px',
                  background: 'var(--cs-well-bg)',
                  border: '1px solid var(--cs-border)',
                  minWidth: 0,
                }}
              >
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.42rem', fontWeight: 700, color: 'var(--cs-text)', fontSize: '0.86rem' }}>
                    <Globe size={15} style={{ color: 'var(--cs-primary-ink)', flexShrink: 0 }} />
                    <span>Bản Web (Mạng LAN)</span>
                  </div>
                  <p style={{ fontSize: '0.74rem', color: 'var(--cs-text-muted)', lineHeight: 1.46, marginTop: '0.28rem' }}>
                    1 file <code>ChaoStudio_WebLAN.exe</code> duy nhất. Mở kết nối Mạng LAN cho nhiều máy tính & điện thoại.
                  </p>
                  {prodPackages?.web_lan?.exists && (
                    <p style={{ fontSize: '0.71rem', color: 'var(--cs-success)', fontWeight: 600, marginTop: '0.26rem' }}>
                      ✓ Sẵn sàng: {prodPackages.web_lan.size_kb} KB ({prodPackages.web_lan.embedded_voice_count ?? allVoices.length}/{allVoices.length} giọng)
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => handleExportPackageByMode('web_lan')}
                  disabled={Boolean(exportingMode)}
                  className="btn-secondary"
                  style={{ width: '100%', borderColor: 'var(--cs-primary)', color: 'var(--cs-primary-ink)' }}
                  title="Đóng gói & tải về ChaoStudioWebsite.zip"
                >
                  {exportingMode === 'web_lan' ? (
                    <Loader2 size={14} className="loader" style={{ flexShrink: 0 }} />
                  ) : (
                    <Globe size={14} style={{ flexShrink: 0 }} />
                  )}
                  <span>
                    {exportingMode === 'web_lan' ? 'Đang xuất...' : 'Xuất ChaoStudioWebsite.zip'}
                  </span>
                </button>
              </div>
            </div>

            {exportMsg && (
              <div style={{ marginTop: '0.7rem', fontSize: '0.79rem', color: 'var(--cs-success)', fontWeight: 600 }}>
                {exportMsg}
              </div>
            )}
            {exportErr && (
              <div className="license-alert-error" style={{ marginTop: '0.7rem' }}>
                {exportErr}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
