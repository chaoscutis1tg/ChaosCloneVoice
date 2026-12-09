/**
 * ============================================================================
 * MODULE: pages/SellerAdmin.jsx (Trung Tâm Phát Hành 2 Phiên Bản: Bản App 1 Máy & Bản Web LAN)
 * ĐÂY LÀ MODULE GÌ:
 *   Trang quản trị riêng của Chủ sở hữu phần mềm tại `/seller` (Ẩn 100% trên bản khách):
 *   1. Cấp License Key mới / Key gia hạn theo đúng loại phiên bản:
 *      - `Bản Ứng Dụng (Chỉ 1 Máy)` (`scope = 'single_pc'`)
 *      - `Bản Web (Chia sẻ Mạng LAN Đa Máy)` (`scope = 'lan_server'`)
 *   2. Cài đặt Thông tin Liên hệ Admin nhúng sẵn vào màn hình của khách khi hết hạn Key.
 *   3. Xuất riêng biệt 2 bộ cài `.ZIP`:
 *      - `Bản Ứng Dụng Desktop (Chỉ 1 Máy)` -> kèm `ChaoStudio.exe`, khóa cứng `127.0.0.1`.
 *      - `Bản Web Mạng LAN (Đa Máy)` -> chạy trình duyệt Web, mở kết nối LAN cả văn phòng.
 * ============================================================================
 */

import { useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import {
  Award,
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
import { apiFetch, buildApiUrl, copyTextSafe } from '../services/api';

export default function SellerAdmin({ licenseInfo, onLicenseUpdated }) {
  const navigate = useNavigate();
  const [myHwid, setMyHwid] = useState(licenseInfo?.hwid || '');
  const [serverDeploymentMode, setServerDeploymentMode] = useState('web_lan');
  const [allVoices, setAllVoices] = useState([]);
  const [royaltyFreeVoices, setRoyaltyFreeVoices] = useState([]);

  // Form cấp / gia hạn License Key + tích chọn trực tiếp danh sách giọng mở khóa cho Key
  const [buyerHwid, setBuyerHwid] = useState('');
  const [buyerName, setBuyerName] = useState('');
  const [buyerScope, setBuyerScope] = useState('single_pc');
  const [buyerPlan, setBuyerPlan] = useState('lifetime');
  const [customDays, setCustomDays] = useState(90);
  const [keyAllowedVoices, setKeyAllowedVoices] = useState([]);
  const [issuingKey, setIssuingKey] = useState(false);
  const [issuedResult, setIssuedResult] = useState(null);
  const [issueErr, setIssueErr] = useState('');
  const [copiedKey, setCopiedKey] = useState(false);
  const [activatingThisPc, setActivatingThisPc] = useState(false);

  // Thông tin Liên hệ Admin nhúng vào bản giao khách
  const [adminName, setAdminName] = useState('Admin ChaoStudio');
  const [phoneZalo, setPhoneZalo] = useState('');
  const [contactLink, setContactLink] = useState('');
  const [savingContact, setSavingContact] = useState(false);
  const [contactSaved, setContactSaved] = useState(false);

  // Xuất riêng 2 bộ cài .ZIP lưu trực tiếp vào thư mục production/
  const [prodPackages, setProdPackages] = useState(null);
  const [exportingMode, setExportingMode] = useState(''); // '' | 'desktop' | 'web_lan' | 'both'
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
        `Đã lưu vào "${folderNote}${data.filename}" và tải về máy (đã nhúng mã hóa đủ ${allVoices.length} giọng chờ mở khóa theo Key)!`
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
        `Đã cập nhật đồng thời ChaoStudioApplication.zip và ChaoStudioWebsite.zip vào "production/" (nhúng mã hóa đủ ${allVoices.length} giọng chờ mở khóa theo Key)!`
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
    <div style={{ maxWidth: '920px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1.05rem' }}>
      {/* Thanh tiêu đề */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.68rem' }}>
          <div className="brand-badge" style={{ width: '38px', height: '38px' }}>
            <Award size={20} />
          </div>
          <div>
            <h1 style={{ fontSize: 'clamp(1.12rem, 2.2vw, 1.28rem)', fontWeight: 700, color: '#f0f9ff' }}>
              Trung Tâm Phát Hành 2 Phiên Bản & Cấp License Key
            </h1>
            <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '0.1rem' }}>
              Quản trị độc quyền của Chủ sở hữu: Xuất riêng Bản Ứng Dụng (1 Máy) và Bản Web (Mạng LAN Đa Máy)
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => navigate('/')}
          className="btn-secondary"
          style={{ height: '36px' }}
        >
          <ArrowLeft size={14} />
          <span>Quay về Phòng Thu</span>
        </button>
      </div>

      {/* BẢNG PHÂN BIỆT RÕ 2 DÒNG SẢN PHẨM THƯƠNG MẠI */}
      <div className="studio-card" style={{ padding: '0.95rem 1.15rem' }}>
        <div className="responsive-2col" style={{ gap: '0.8rem' }}>
          <div
            style={{
              padding: '0.78rem 0.92rem',
              borderRadius: '10px',
              background: 'rgba(45, 212, 191, 0.08)',
              border: '1px solid rgba(45, 212, 191, 0.32)',
              fontSize: '0.78rem',
              lineHeight: 1.5,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.42rem', color: '#5eead4', fontWeight: 700, marginBottom: '0.22rem' }}>
              <Monitor size={15} />
              <span>1. Bản Ứng Dụng Cá Nhân (Chỉ 1 Máy)</span>
            </div>
            <span style={{ color: '#cbd5e1' }}>
              Đóng gói kín 100% mã hóa nhị phân vào <strong>1 file duy nhất</strong> <code>ChaoStudio.exe</code> (không lộ bất kỳ thư mục <code>backend</code>, <code>frontend</code>, <code>.py</code> hay <code>.pyc</code> nào). Bấm là dùng ngay, khóa cứng <strong>chỉ 1 máy</strong>.
            </span>
          </div>

          <div
            style={{
              padding: '0.78rem 0.92rem',
              borderRadius: '10px',
              background: 'rgba(14, 165, 233, 0.08)',
              border: '1px solid rgba(56, 189, 248, 0.32)',
              fontSize: '0.78rem',
              lineHeight: 1.5,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.42rem', color: '#7dd3fc', fontWeight: 700, marginBottom: '0.22rem' }}>
              <Globe size={15} />
              <span>2. Bản Web Phòng Thu (Dùng Chung Mạng LAN)</span>
            </div>
            <span style={{ color: '#cbd5e1' }}>
              Đóng gói kín 100% mã hóa nhị phân vào <strong>1 file duy nhất</strong> <code>ChaoStudio_WebLAN.exe</code> (không lộ thư mục code). Bật Bảng Điều Khiển Máy Chủ Web chia sẻ <strong>Đa Dải Mạng LAN</strong> cho nhiều máy & điện thoại.
            </span>
          </div>
        </div>
      </div>

      {/* KHỐI 1: CẤP MỚI HOẶC GIA HẠN LICENSE KEY THEO PHIÊN BẢN */}
      <div
        className="studio-card"
        style={{
          borderColor: 'rgba(45, 212, 191, 0.42)',
          background: 'linear-gradient(135deg, rgba(14, 165, 233, 0.09), rgba(45, 212, 191, 0.05))',
        }}
      >
        <div className="section-header" style={{ flexWrap: 'wrap' }}>
          <div className="section-title">
            <KeyRound size={16} color="#2dd4bf" />
            <span>1. Tạo Mới hoặc Gia Hạn License Key Theo Gói Sản Phẩm</span>
          </div>
          <span className="readonly-badge" style={{ color: '#5eead4', borderColor: 'rgba(45, 212, 191, 0.4)' }}>
            ADMIN KEYGEN
          </span>
        </div>

        <div className="responsive-2col" style={{ gap: '0.75rem', marginBottom: '0.75rem' }}>
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label className="field-label">Mã Thiết Bị khách gửi</label>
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
                    color: '#38bdf8',
                    fontSize: '0.72rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  + Điền Mã của máy này ({myHwid})
                </button>
              )}
            </div>
            <input
              type="text"
              placeholder="VD: CS-8A4F-29D1-E7C0"
              value={buyerHwid}
              onChange={(e) => setBuyerHwid(e.target.value)}
              className="control-input mono"
              style={{ height: '38px', fontSize: '0.84rem' }}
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
              style={{ height: '38px', fontSize: '0.84rem' }}
            />
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'end', gap: '0.7rem', flexWrap: 'wrap' }}>
          <div style={{ flex: '1.2 1 230px' }}>
            <label className="field-label">Loại phiên bản cấp cho khách</label>
            <select
              value={buyerScope}
              onChange={(e) => setBuyerScope(e.target.value)}
              className="control-select"
              style={{ height: '38px', fontSize: '0.83rem' }}
            >
              <option value="single_pc">Bản Ứng Dụng (Chỉ 1 Máy) — Mã CHAO1-APP...</option>
              <option value="lan_server">Bản Web (Mạng LAN Đa Máy) — Mã CHAO1-WEB...</option>
            </select>
          </div>

          <div style={{ flex: '1 1 200px' }}>
            <label className="field-label">Thời hạn bản quyền</label>
            <select
              value={buyerPlan}
              onChange={(e) => setBuyerPlan(e.target.value)}
              className="control-select"
              style={{ height: '38px', fontSize: '0.83rem' }}
            >
              <option value="lifetime">Vĩnh viễn (Trọn đời theo máy)</option>
              <option value="yearly">Gói 1 Năm (365 ngày)</option>
              <option value="monthly">Gói 1 Tháng (30 ngày)</option>
              <option value="trial">Gói Dùng thử (7 ngày)</option>
              <option value="days_3">Gói 3 Ngày (72 giờ)</option>
              <option value="custom">Tùy chỉnh số ngày...</option>
            </select>
          </div>

          {buyerPlan === 'custom' && (
            <div style={{ width: '115px' }}>
              <label className="field-label">Số ngày</label>
              <input
                type="number"
                min={1}
                max={3650}
                value={customDays}
                onChange={(e) => setCustomDays(Math.max(1, Math.min(3650, parseInt(e.target.value || '30', 10))))}
                className="control-input mono"
                style={{ height: '38px', fontSize: '0.84rem', textAlign: 'center' }}
              />
            </div>
          )}

          <button
            type="button"
            onClick={handleIssueKey}
            disabled={issuingKey || !buyerHwid.trim()}
            className="btn-generate"
            style={{ width: 'auto', height: '38px', padding: '0 1.25rem', fontSize: '0.84rem' }}
          >
            {issuingKey ? <Loader2 size={15} className="loader" /> : <KeyRound size={15} />}
            <span>Tạo License Key</span>
          </button>
        </div>

        {/* BẢNG TÍCH CHỌN GIỌNG CẤP CHO KEY DUY NHẤT — HIỂN THỊ TRỰC TIẾP NGAY TẠI MỤC 1 (KHÔNG ẨN SAU TAB) */}
        {allVoices.length > 0 && (
          <div
            style={{
              marginTop: '0.82rem',
              padding: '0.72rem 0.86rem',
              borderRadius: '10px',
              background: 'rgba(6, 12, 22, 0.72)',
              border: '1px solid rgba(45, 212, 191, 0.34)',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.52rem',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.45rem' }}>
              <span style={{ fontSize: '0.79rem', fontWeight: 700, color: '#99f6e4' }}>
                Chọn các Giọng mẫu mở khóa cho Key này (Đang tích {keyAllowedVoices.length}/{allVoices.length} giọng):
              </span>
              <div style={{ display: 'flex', gap: '0.34rem', flexWrap: 'wrap' }}>
                {royaltyFreeVoices.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setKeyAllowedVoices(royaltyFreeVoices)}
                    className="tag-pill"
                    style={{
                      fontSize: '0.7rem',
                      color: '#99f6e4',
                      borderColor: 'rgba(45, 212, 191, 0.48)',
                      background: 'rgba(45, 212, 191, 0.14)',
                      fontWeight: 600,
                    }}
                  >
                    Chỉ 7 Giọng Cơ Bản ({royaltyFreeVoices.length})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setKeyAllowedVoices(allVoices)}
                  className="tag-pill"
                  style={{ fontSize: '0.7rem', fontWeight: 600 }}
                >
                  Chọn tất cả ({allVoices.length})
                </button>
                {keyAllowedVoices.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setKeyAllowedVoices([])}
                    className="tag-pill"
                    style={{ fontSize: '0.7rem' }}
                  >
                    Bỏ chọn tất cả (0)
                  </button>
                )}
              </div>
            </div>

            <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
              Bạn tích xanh những giọng nào ở dưới đây rồi bấm <strong>Tạo License Key</strong>, mã Key sẽ ký mở khóa đúng <strong>{keyAllowedVoices.length} giọng</strong> đó từ kho mã hóa trong <code>.EXE</code> (đồng thời giữ nguyên 100% các giọng riêng khách tự thêm trên máy họ):
            </span>

            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: '0.34rem',
                maxHeight: '132px',
                overflowY: 'auto',
                padding: '0.5rem 0.6rem',
                borderRadius: '8px',
                background: 'rgba(4, 9, 17, 0.82)',
                border: '1px solid rgba(56, 189, 248, 0.16)',
              }}
            >
              {allVoices.map((vName) => {
                const picked = keyAllowedVoices.includes(vName);
                const isSafeFree = royaltyFreeVoices.includes(vName);
                return (
                  <button
                    key={vName}
                    type="button"
                    onClick={() => toggleKeyAllowedVoice(vName)}
                    className="tag-pill"
                    style={{
                      fontSize: '0.72rem',
                      background: picked
                        ? 'rgba(16, 185, 129, 0.25)'
                        : isSafeFree
                          ? 'rgba(45, 212, 191, 0.09)'
                          : 'rgba(14, 165, 233, 0.06)',
                      borderColor: picked
                        ? 'rgba(16, 185, 129, 0.60)'
                        : isSafeFree
                          ? 'rgba(45, 212, 191, 0.32)'
                          : 'rgba(148, 163, 184, 0.18)',
                      color: picked ? '#6ee7b7' : isSafeFree ? '#99f6e4' : '#94a3b8',
                      fontWeight: picked ? 600 : 400,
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

        {issueErr && (
          <div style={{ marginTop: '0.6rem', fontSize: '0.77rem', color: '#fca5a5' }}>{issueErr}</div>
        )}

        {issuedResult && (
          <div className="sub-drawer" style={{ marginTop: '0.85rem', display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.45rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                <span
                  className="readonly-badge"
                  style={{
                    color: issuedResult.scope === 'single_pc' ? '#5eead4' : '#7dd3fc',
                    borderColor:
                      issuedResult.scope === 'single_pc'
                        ? 'rgba(45, 212, 191, 0.45)'
                        : 'rgba(56, 189, 248, 0.45)',
                  }}
                >
                  {issuedResult.key_prefix || (issuedResult.scope === 'single_pc' ? 'CHAO1-APP' : 'CHAO1-WEB')}
                </span>
                <span style={{ fontSize: '0.79rem', color: '#6ee7b7', fontWeight: 600 }}>
                  Key "{issuedResult.customer_name}" • {issuedResult.scope_label} •{' '}
                  {issuedResult.plan_label} ({issuedResult.duration_days > 0 ? `${issuedResult.duration_days} ngày` : 'Vĩnh viễn'} • {issuedResult.hwid})
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={handleCopyKey}
                  className="btn-secondary"
                  style={{
                    padding: '0.3rem 0.72rem',
                    fontSize: '0.75rem',
                    background: 'rgba(14, 165, 233, 0.22)',
                    borderColor: 'rgba(56, 189, 248, 0.48)',
                    color: '#f0f9ff',
                  }}
                >
                  {copiedKey ? <Check size={13} color="#10b981" /> : <Copy size={13} />}
                  <span>{copiedKey ? 'Đã sao chép Key!' : 'Sao chép Key gửi khách'}</span>
                </button>

                {canActivateDirectlyHere ? (
                  <button
                    type="button"
                    onClick={handleActivateDirectlyOnThisMachine}
                    disabled={activatingThisPc}
                    className="btn-secondary"
                    style={{
                      padding: '0.3rem 0.75rem',
                      fontSize: '0.75rem',
                      background: 'rgba(16, 185, 129, 0.22)',
                      borderColor: 'rgba(16, 185, 129, 0.5)',
                      color: '#f0f9ff',
                      fontWeight: 600,
                    }}
                  >
                    {activatingThisPc ? <Loader2 size={13} className="loader" /> : <ShieldCheck size={13} color="#6ee7b7" />}
                    <span>Kích hoạt luôn cho bản này</span>
                  </button>
                ) : (
                  isIssuedForCurrentPc && (
                    <span style={{ fontSize: '0.72rem', color: '#94a3b8' }}>
                      (Mã {issuedResult.scope === 'single_pc' ? 'CHAO1-APP chỉ kích hoạt trên Bản Ứng Dụng' : 'CHAO1-WEB chỉ kích hoạt trên Bản Web LAN'})
                    </span>
                  )
                )}
              </div>
            </div>

            <div style={{ fontSize: '0.74rem', color: '#99f6e4', lineHeight: 1.48 }}>
              <strong>Giọng đã ký mở khóa trong Key này ({issuedResult.allowed_voices?.length || 0} giọng + giữ nguyên giọng riêng của khách):</strong>{' '}
              {(issuedResult.allowed_voices || []).length > 0
                ? (issuedResult.allowed_voices || []).join(', ')
                : 'Không mở giọng đóng gói (khách tự thu/tải giọng riêng)'}
            </div>

            <code
              style={{
                display: 'block',
                padding: '0.6rem 0.75rem',
                borderRadius: '8px',
                background: 'rgba(5, 11, 20, 0.92)',
                border: '1px solid rgba(56, 189, 248, 0.22)',
                color: '#bae6fd',
                fontSize: '0.75rem',
                wordBreak: 'break-all',
                lineHeight: 1.5,
              }}
            >
              {issuedResult.license_key}
            </code>
          </div>
        )}
      </div>

      {/* KHỐI 2: THÔNG TIN LIÊN HỆ ADMIN KHI KHÁCH CẦN CẤP / GIA HẠN KEY */}
      <div className="studio-card">
        <div className="section-header" style={{ flexWrap: 'wrap' }}>
          <div className="section-title">
            <Headset size={16} color="#38bdf8" />
            <span>2. Thông Tin Liên Hệ Admin (Nhúng vào cả 2 Bản Phát Hành)</span>
          </div>
          {contactSaved && (
            <span className="readonly-badge" style={{ color: '#6ee7b7', borderColor: 'rgba(16, 185, 129, 0.4)' }}>
              <Check size={11} />
              <span>Đã lưu thông tin liên hệ</span>
            </span>
          )}
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
            gap: '0.65rem',
            marginBottom: '0.7rem',
          }}
        >
          <div>
            <label className="field-label">Tên Admin / Đơn vị cung cấp</label>
            <input
              type="text"
              placeholder="VD: Admin ChaoStudio"
              value={adminName}
              onChange={(e) => setAdminName(e.target.value)}
              className="control-input"
              style={{ height: '36px', fontSize: '0.82rem' }}
            />
          </div>

          <div>
            <label className="field-label">Số điện thoại / Zalo nhận cấp Key</label>
            <input
              type="text"
              data-no-vn-ime="true"
              placeholder="VD: 0912.345.678 (Zalo)"
              value={phoneZalo}
              onChange={(e) => setPhoneZalo(e.target.value)}
              className="control-input"
              style={{ height: '36px', fontSize: '0.82rem' }}
            />
          </div>

          <div>
            <label className="field-label">Website / Facebook / Telegram / Email</label>
            <input
              type="text"
              data-no-vn-ime="true"
              placeholder="VD: https://zalo.me/0912345678"
              value={contactLink}
              onChange={(e) => setContactLink(e.target.value)}
              className="control-input"
              style={{ height: '36px', fontSize: '0.82rem' }}
            />
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button
            type="button"
            onClick={handleSaveVendorContact}
            disabled={savingContact}
            className="btn-secondary"
            style={{
              height: '35px',
              background: 'rgba(14, 165, 233, 0.16)',
              borderColor: 'rgba(56, 189, 248, 0.42)',
              color: '#f0f9ff',
            }}
          >
            {savingContact ? <Loader2 size={14} className="loader" /> : <Save size={14} color="#38bdf8" />}
            <span>Lưu Thông Tin Liên Hệ Admin</span>
          </button>
        </div>
      </div>

      {/* KHỐI 3: XUẤT RIÊNG BIỆT 2 BỘ CÀI PHÁT HÀNH (.ZIP) */}
      <div className="studio-card">
        <div className="section-header" style={{ flexWrap: 'wrap' }}>
          <div className="section-title">
            <PackageCheck size={16} color="#2dd4bf" />
            <span>3. Xuất Bộ Cài Phát Hành Giao Khách (.ZIP — Đã Nhúng Mã Hóa Đủ {allVoices.length} Giọng Trong .EXE)</span>
          </div>
          <span className="readonly-badge" style={{ color: '#6ee7b7', borderColor: 'rgba(16, 185, 129, 0.42)' }}>
            KHO MÃ HÓA 256-BIT ({allVoices.length}/{allVoices.length} GIỌNG)
          </span>
        </div>

        <div
          style={{
            marginBottom: '0.85rem',
            padding: '0.68rem 0.88rem',
            borderRadius: '9px',
            background: 'rgba(16, 185, 129, 0.08)',
            border: '1px solid rgba(52, 211, 153, 0.30)',
            fontSize: '0.76rem',
            color: '#d1fae5',
            lineHeight: 1.5,
          }}
        >
          ✓ Toàn bộ <strong>{allVoices.length}/{allVoices.length} giọng mẫu</strong> của bạn được cắt gọn chuẩn phòng thu (~9s) và <strong>nhúng ẩn mã hóa 256-bit trực tiếp vào 1 file <code>.EXE</code> duy nhất</strong> (không lộ bất kỳ file <code>.wav</code> nào ra ngoài khi chưa có Key). Khách chỉ cần tải bộ cài <code>.ZIP</code> này <strong>1 lần</strong> — về sau bạn tích chọn giọng nào ở <strong>Mục 1</strong> để tạo Key gửi khách, máy khách dán Key là <strong>lấy được ngay toàn bộ các giọng bạn đã tích</strong>!
        </div>

        {/* NÚT CẬP NHẬT ĐỒNG THỜI CẢ 2 THƯ MỤC TRONG production/ */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '0.65rem',
            padding: '0.72rem 0.92rem',
            marginBottom: '0.85rem',
            borderRadius: '10px',
            background: 'rgba(14, 165, 233, 0.08)',
            border: '1px solid rgba(56, 189, 248, 0.28)',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.18rem' }}>
            <span style={{ fontSize: '0.8rem', fontWeight: 600, color: '#e0f2fe', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <FolderCheck size={15} color="#2dd4bf" />
              <span>Thư mục lưu trữ gửi khách trên ổ cứng: <code>production/</code></span>
            </span>
            <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
              Tự động lưu <code>ChaoStudioApplication.zip</code> (<code>production/Ban_Ung_Dung_1_May/</code>) và <code>ChaoStudioWebsite.zip</code> (<code>production/Ban_Web_Mang_LAN/</code>)
            </span>
          </div>

          <button
            type="button"
            onClick={handleBuildBothToProductionFolder}
            disabled={Boolean(exportingMode)}
            className="btn-generate"
            style={{ width: 'auto', height: '37px', padding: '0 1.1rem', fontSize: '0.8rem' }}
          >
            {exportingMode === 'both' ? <Loader2 size={14} className="loader" /> : <FolderCheck size={15} />}
            <span>
              {exportingMode === 'both'
                ? 'Đang đóng gói vào production/...'
                : 'Cập Nhật Cả 2 Bản Vào Thư Mục production/'}
            </span>
          </button>
        </div>

        {/* 2 HỘP XUẤT RIÊNG BIỆT: BẢN ỨNG DỤNG 1 MÁY vs BẢN WEB MẠNG LAN */}
        <div className="responsive-2col" style={{ gap: '0.85rem' }}>
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: '0.7rem',
              padding: '0.9rem 1rem',
              borderRadius: '11px',
              background: 'rgba(45, 212, 191, 0.07)',
              border: '1px solid rgba(45, 212, 191, 0.34)',
            }}
          >
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700, color: '#99f6e4', fontSize: '0.86rem' }}>
                <Monitor size={16} color="#2dd4bf" />
                <span>Gói 1: Bản Ứng Dụng (Chỉ 1 Máy)</span>
              </div>
              <p style={{ fontSize: '0.76rem', color: '#cbd5e1', lineHeight: 1.48, marginTop: '0.32rem' }}>
                Chỉ gồm <strong>1 file thực thi mã hóa</strong> <code>ChaoStudio.exe</code> (ẩn 100% mã nguồn). Khách bấm vào tự hiện giao diện cài đặt 1 lần duy nhất rồi mở thẳng App. Khóa cứng <strong>chỉ 1 máy</strong>.
              </p>
              {prodPackages?.desktop?.exists && (
                <p style={{ fontSize: '0.71rem', color: '#5eead4', marginTop: '0.28rem' }}>
                  ✓ Đã lưu sẵn: <code>{prodPackages.desktop.relative_path}</code> ({prodPackages.desktop.size_kb} KB)
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={() => handleExportPackageByMode('desktop')}
              disabled={Boolean(exportingMode)}
              className="btn-secondary"
              style={{
                width: '100%',
                height: '38px',
                justifyContent: 'center',
                background: 'rgba(20, 184, 166, 0.22)',
                borderColor: 'rgba(45, 212, 191, 0.55)',
                color: '#f0fdfa',
                fontWeight: 600,
              }}
            >
              {exportingMode === 'desktop' ? (
                <Loader2 size={15} className="loader" />
              ) : (
                <Monitor size={15} color="#5eead4" />
              )}
              <span>
                {exportingMode === 'desktop' ? 'Đang đóng gói ChaoStudioApplication.zip...' : 'Xuất & Tải ChaoStudioApplication.zip'}
              </span>
            </button>
          </div>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: '0.7rem',
              padding: '0.9rem 1rem',
              borderRadius: '11px',
              background: 'rgba(14, 165, 233, 0.08)',
              border: '1px solid rgba(56, 189, 248, 0.36)',
            }}
          >
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700, color: '#bae6fd', fontSize: '0.86rem' }}>
                <Globe size={16} color="#38bdf8" />
                <span>Gói 2: Bản Web (Mạng LAN Đa Máy)</span>
              </div>
              <p style={{ fontSize: '0.76rem', color: '#cbd5e1', lineHeight: 1.48, marginTop: '0.32rem' }}>
                Chỉ gồm <strong>1 file thực thi mã hóa</strong> <code>ChaoStudio_WebLAN.exe</code> (ẩn 100% mã nguồn). Bật cửa sổ điều khiển Máy chủ Web mở kết nối <strong>Mạng LAN nội bộ</strong> cho cả phòng thu.
              </p>
              {prodPackages?.web_lan?.exists && (
                <p style={{ fontSize: '0.71rem', color: '#7dd3fc', marginTop: '0.28rem' }}>
                  ✓ Đã lưu sẵn: <code>{prodPackages.web_lan.relative_path}</code> ({prodPackages.web_lan.size_kb} KB)
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={() => handleExportPackageByMode('web_lan')}
              disabled={Boolean(exportingMode)}
              className="btn-secondary"
              style={{
                width: '100%',
                height: '38px',
                justifyContent: 'center',
                background: 'rgba(14, 165, 233, 0.22)',
                borderColor: 'rgba(56, 189, 248, 0.55)',
                color: '#f0f9ff',
                fontWeight: 600,
              }}
            >
              {exportingMode === 'web_lan' ? (
                <Loader2 size={15} className="loader" />
              ) : (
                <Globe size={15} color="#7dd3fc" />
              )}
              <span>
                {exportingMode === 'web_lan' ? 'Đang đóng gói ChaoStudioWebsite.zip...' : 'Xuất & Tải ChaoStudioWebsite.zip'}
              </span>
            </button>
          </div>
        </div>

        {exportMsg && (
          <div style={{ marginTop: '0.65rem', fontSize: '0.77rem', color: '#6ee7b7' }}>{exportMsg}</div>
        )}
        {exportErr && (
          <div style={{ marginTop: '0.65rem', fontSize: '0.77rem', color: '#fca5a5' }}>{exportErr}</div>
        )}
      </div>
    </div>
  );
}
