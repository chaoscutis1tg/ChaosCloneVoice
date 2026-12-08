/**
 * ============================================================================
 * MODULE: pages/SellerAdmin.jsx (Trung Tâm Phát Hành, Cấp Key & Đóng Gói Bản Người Dùng)
 * ĐÂY LÀ MODULE GÌ:
 *   Trang quản trị riêng của Chủ sở hữu phần mềm tại `/seller` (Ẩn 100% ở Bản Người Dùng):
 *   1. Cấp License Key mới hoặc Key gia hạn theo Mã Thiết Bị (hỗ trợ Vĩnh viễn, Năm,
 *      Tháng, Dùng thử 7 ngày hoặc Tùy chỉnh số ngày bất kỳ).
 *   2. Cài đặt Thông tin Liên hệ Admin (Tên, Zalo/SĐT, Kênh hỗ trợ) để hiển thị trực tiếp
 *      trên màn hình của khách hàng khi họ mới cài hoặc khi Key hết hạn cần gia hạn.
 *   3. Xuất file `.ZIP` Bản Người Dùng kèm Ứng dụng Desktop `ChaoStudio.exe` giao cho khách.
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
} from 'lucide-react';
import { apiFetch, buildApiUrl, copyTextSafe } from '../services/api';

export default function SellerAdmin({ licenseInfo, onLicenseUpdated }) {
  const navigate = useNavigate();
  const [myHwid, setMyHwid] = useState(licenseInfo?.hwid || '');
  const [allVoices, setAllVoices] = useState([]);

  // Form cấp / gia hạn License Key
  const [buyerHwid, setBuyerHwid] = useState('');
  const [buyerName, setBuyerName] = useState('');
  const [buyerPlan, setBuyerPlan] = useState('lifetime');
  const [customDays, setCustomDays] = useState(90);
  const [issuingKey, setIssuingKey] = useState(false);
  const [issuedResult, setIssuedResult] = useState(null);
  const [issueErr, setIssueErr] = useState('');
  const [copiedKey, setCopiedKey] = useState(false);
  const [activatingThisPc, setActivatingThisPc] = useState(false);

  // Thông tin Liên hệ Admin nhúng vào Bản Người Dùng khi khách hết hạn Key
  const [adminName, setAdminName] = useState('Admin ChaoStudio');
  const [phoneZalo, setPhoneZalo] = useState('');
  const [contactLink, setContactLink] = useState('');
  const [savingContact, setSavingContact] = useState(false);
  const [contactSaved, setContactSaved] = useState(false);

  // Xuất bộ cài .ZIP Bản Người Dùng
  const [selectedDemoVoices, setSelectedDemoVoices] = useState([]);
  const [isExportingPkg, setIsExportingPkg] = useState(false);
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
          if (Array.isArray(data.voices)) setAllVoices(data.voices);
          if (data.vendor_contact) {
            setAdminName(data.vendor_contact.admin_name || 'Admin ChaoStudio');
            setPhoneZalo(data.vendor_contact.phone_zalo || '');
            setContactLink(data.vendor_contact.contact_link || '');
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

  const handleIssueKey = async () => {
    if (!buyerHwid.trim() || issuingKey) return;
    setIssuingKey(true);
    setIssueErr('');
    try {
      const payload = {
        target_hwid: buyerHwid.trim(),
        customer_name: buyerName.trim() || 'Khách hàng ChaoStudio',
        plan: buyerPlan,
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
          accept_legal: true,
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

  const toggleDemoVoice = (vName) => {
    setSelectedDemoVoices((prev) =>
      prev.includes(vName) ? prev.filter((x) => x !== vName) : [...prev, vName]
    );
  };

  const handleExportCustomerZip = async () => {
    if (isExportingPkg) return;
    setIsExportingPkg(true);
    setExportErr('');
    setExportMsg('');
    try {
      // Lưu luôn thông tin liên hệ Admin hiện tại trước khi đóng gói giao khách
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
        body: JSON.stringify({ demo_profiles: selectedDemoVoices }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || 'Không thể đóng gói bộ cài thương mại.');
      }

      // Kích hoạt tải file HTTP chuẩn (tương thích 100% với cả Desktop App lẫn Trình duyệt)
      const dlUrl = buildApiUrl(data.download_url);
      const a = document.createElement('a');
      a.href = dlUrl;
      a.download = data.filename || 'ChaoStudio_Commercial_Release.zip';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);

      setExportMsg(
        `Đã đóng gói "${data.filename}" (Bản Người Dùng kèm App Desktop ChaoStudio.exe • ${selectedDemoVoices.length} giọng Demo)!`
      );
    } catch (err) {
      setExportErr(err.message || 'Lỗi khi xuất bộ cài giao khách.');
    } finally {
      setIsExportingPkg(false);
    }
  };

  const isIssuedForCurrentPc =
    issuedResult && (issuedResult.hwid === myHwid || issuedResult.hwid === 'ANY');

  return (
    <div style={{ maxWidth: '900px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1.05rem' }}>
      {/* Thanh tiêu đề */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.68rem' }}>
          <div className="brand-badge" style={{ width: '38px', height: '38px' }}>
            <Award size={20} />
          </div>
          <div>
            <h1 style={{ fontSize: 'clamp(1.12rem, 2.2vw, 1.28rem)', fontWeight: 700, color: '#f0f9ff' }}>
              Trung Tâm Phát Hành, Cấp Key & Đóng Gói Ứng Dụng
            </h1>
            <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '0.1rem' }}>
              Trang riêng dành cho Chủ sở hữu phần mềm ChaoStudio (Ẩn hoàn toàn trên Bản Người Dùng giao khách)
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

      {/* BẢNG PHÂN BIỆT 2 PHIÊN BẢN */}
      <div className="studio-card" style={{ padding: '0.95rem 1.15rem' }}>
        <div className="responsive-2col" style={{ gap: '0.8rem' }}>
          <div
            style={{
              padding: '0.75rem 0.9rem',
              borderRadius: '9px',
              background: 'rgba(45, 212, 191, 0.08)',
              border: '1px solid rgba(45, 212, 191, 0.30)',
              fontSize: '0.78rem',
              lineHeight: 1.5,
            }}
          >
            <strong style={{ color: '#5eead4', display: 'block', marginBottom: '0.2rem' }}>
              ● Bản Quản Trị & Phát Hành (Máy của bạn)
            </strong>
            <span style={{ color: '#cbd5e1' }}>
              Dùng để tự cấp Key mới / Key gia hạn cho khách khi hết hạn và xuất file <code>.ZIP</code> ứng dụng Desktop <strong>ChaoStudio.exe</strong>.
            </span>
          </div>

          <div
            style={{
              padding: '0.75rem 0.9rem',
              borderRadius: '9px',
              background: 'rgba(14, 165, 233, 0.08)',
              border: '1px solid rgba(56, 189, 248, 0.28)',
              fontSize: '0.78rem',
              lineHeight: 1.5,
            }}
          >
            <strong style={{ color: '#7dd3fc', display: 'block', marginBottom: '0.2rem' }}>
              ● Bản Người Dùng (App giao cho khách)
            </strong>
            <span style={{ color: '#cbd5e1' }}>
              Chạy như App Desktop độc lập (<code>ChaoStudio.exe</code>). Khi hết hạn Key sẽ tự khóa và hiện thông tin liên hệ của bạn; khách chỉ cần dán Key mới là dùng tiếp ngay.
            </span>
          </div>
        </div>
      </div>

      {/* KHỐI 1: CẤP MỚI HOẶC GIA HẠN LICENSE KEY */}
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
            <span>1. Cấp Mới hoặc Gia Hạn License Key Theo Mã Thiết Bị</span>
          </div>
          <span className="readonly-badge" style={{ color: '#5eead4', borderColor: 'rgba(45, 212, 191, 0.4)' }}>
            ADMIN KEYGEN
          </span>
        </div>

        <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.5, marginBottom: '0.82rem' }}>
          Khi khách mới cài hoặc khi Key cũ hết hạn, khách gửi <strong>Mã Thiết Bị (`CS-...`)</strong> cho bạn. Bạn nhập vào dưới đây để tạo Key mới — khách dán Key mới vào là mở khóa tiếp tục sử dụng ngay (giữ nguyên 100% kho giọng của khách):
        </p>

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
          <div style={{ flex: '1 1 220px' }}>
            <label className="field-label">Gói thời hạn bản quyền</label>
            <select
              value={buyerPlan}
              onChange={(e) => setBuyerPlan(e.target.value)}
              className="control-select"
              style={{ height: '38px', fontSize: '0.84rem' }}
            >
              <option value="lifetime">Bản quyền Vĩnh viễn (Trọn đời theo máy)</option>
              <option value="yearly">Gói 1 Năm (365 ngày)</option>
              <option value="monthly">Gói 1 Tháng (30 ngày)</option>
              <option value="trial">Gói Dùng thử (7 ngày)</option>
              <option value="custom">Tùy chỉnh số ngày (Nhập ngày bất kỳ)...</option>
            </select>
          </div>

          {buyerPlan === 'custom' && (
            <div style={{ width: '130px' }}>
              <label className="field-label">Số ngày hiệu lực</label>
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
            style={{ width: 'auto', height: '38px', padding: '0 1.3rem', fontSize: '0.84rem' }}
          >
            {issuingKey ? <Loader2 size={15} className="loader" /> : <KeyRound size={15} />}
            <span>Tạo Mã License Key</span>
          </button>
        </div>

        {issueErr && (
          <div style={{ marginTop: '0.6rem', fontSize: '0.77rem', color: '#fca5a5' }}>{issueErr}</div>
        )}

        {issuedResult && (
          <div className="sub-drawer" style={{ marginTop: '0.85rem', display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.45rem' }}>
              <span style={{ fontSize: '0.8rem', color: '#6ee7b7', fontWeight: 600 }}>
                Key đã ký cho "{issuedResult.customer_name}" • Máy: {issuedResult.hwid} •{' '}
                {issuedResult.duration_days > 0 ? `${issuedResult.duration_days} ngày` : 'Vĩnh viễn'}
              </span>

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

                {isIssuedForCurrentPc && (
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
                    <span>Kích hoạt luôn cho máy này</span>
                  </button>
                )}
              </div>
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

      {/* KHỐI 2: THÔNG TIN LIÊN HỆ ADMIN KHI KHÁCH HẾT HẠN KEY */}
      <div className="studio-card">
        <div className="section-header" style={{ flexWrap: 'wrap' }}>
          <div className="section-title">
            <Headset size={16} color="#38bdf8" />
            <span>2. Thông Tin Liên Hệ Admin (Hiển thị khi Khách hàng cần Cấp / Gia hạn Key)</span>
          </div>
          {contactSaved && (
            <span className="readonly-badge" style={{ color: '#6ee7b7', borderColor: 'rgba(16, 185, 129, 0.4)' }}>
              <Check size={11} />
              <span>Đã lưu thông tin liên hệ</span>
            </span>
          )}
        </div>

        <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.48, marginBottom: '0.75rem' }}>
          Điền Số điện thoại / Zalo hoặc Link liên hệ của bạn để hiển thị ngay trên màn hình Mở khóa & Gia hạn của khách hàng (giúp khách liên hệ đúng bạn khi hết hạn Key):
        </p>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
            gap: '0.65rem',
            marginBottom: '0.7rem',
          }}
        >
          <div>
            <label className="field-label">Tên Admin / Thương hiệu cung cấp</label>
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

      {/* KHỐI 3: ĐÓNG GÓI BỘ CÀI APP DESKTOP BẢN NGƯỜI DÙNG (.ZIP) */}
      <div className="studio-card">
        <div className="section-header" style={{ flexWrap: 'wrap' }}>
          <div className="section-title">
            <PackageCheck size={16} color="#2dd4bf" />
            <span>3. Xuất Bộ Cài Ứng Dụng Desktop Giao Cho Khách Hàng (.ZIP)</span>
          </div>
          {selectedDemoVoices.length > 0 && (
            <button
              type="button"
              onClick={() => setSelectedDemoVoices([])}
              className="tag-pill"
              style={{ fontSize: '0.7rem' }}
            >
              Bỏ chọn tất cả ({selectedDemoVoices.length})
            </button>
          )}
        </div>

        <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.5, marginBottom: '0.75rem' }}>
          Đóng gói trọn bộ ứng dụng <strong>ChaoStudio.exe (Desktop App có biểu tượng riêng, không cần mở trình duyệt)</strong> để gửi người mua: Đã khóa bảo mật mã nguồn, nhúng sẵn thông tin liên hệ Admin ở Mục 2 và đặt ở trạng thái <strong>Khóa chờ nhập License Key</strong>.
        </p>

        {allVoices.length > 0 && (
          <div style={{ marginBottom: '0.75rem' }}>
            <label className="field-label">
              Chọn các giọng mẫu Demo muốn tặng kèm trong bộ cài giao khách (Không chọn = Giữ riêng 100% kho giọng của bạn):
            </label>
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: '0.35rem',
                maxHeight: '125px',
                overflowY: 'auto',
                padding: '0.55rem 0.65rem',
                borderRadius: '8px',
                background: 'rgba(6, 12, 22, 0.72)',
                border: '1px solid rgba(56, 189, 248, 0.18)',
              }}
            >
              {allVoices.map((vName) => {
                const picked = selectedDemoVoices.includes(vName);
                return (
                  <button
                    key={vName}
                    type="button"
                    onClick={() => toggleDemoVoice(vName)}
                    className="tag-pill"
                    style={{
                      fontSize: '0.72rem',
                      background: picked ? 'rgba(16, 185, 129, 0.22)' : 'rgba(14, 165, 233, 0.08)',
                      borderColor: picked ? 'rgba(16, 185, 129, 0.55)' : 'rgba(148, 163, 184, 0.2)',
                      color: picked ? '#6ee7b7' : '#94a3b8',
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

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.6rem' }}>
          <span style={{ fontSize: '0.76rem', color: '#bae6fd' }}>
            Giọng mẫu tặng kèm khách: <strong>{selectedDemoVoices.length}</strong> / {allVoices.length} giọng
          </span>

          <button
            type="button"
            onClick={handleExportCustomerZip}
            disabled={isExportingPkg}
            className="btn-secondary"
            style={{
              height: '38px',
              padding: '0 1.15rem',
              background: 'rgba(14, 165, 233, 0.22)',
              borderColor: 'rgba(56, 189, 248, 0.52)',
              color: '#f0f9ff',
              fontWeight: 600,
            }}
          >
            {isExportingPkg ? (
              <Loader2 size={15} className="loader" />
            ) : (
              <PackageCheck size={15} color="#2dd4bf" />
            )}
            <span>
              {isExportingPkg ? 'Đang đóng gói ứng dụng giao khách...' : 'Tải Bộ Cài App Giao Khách (.ZIP)'}
            </span>
          </button>
        </div>

        {exportMsg && (
          <div style={{ marginTop: '0.6rem', fontSize: '0.77rem', color: '#6ee7b7' }}>{exportMsg}</div>
        )}
        {exportErr && (
          <div style={{ marginTop: '0.6rem', fontSize: '0.77rem', color: '#fca5a5' }}>{exportErr}</div>
        )}
      </div>
    </div>
  );
}
