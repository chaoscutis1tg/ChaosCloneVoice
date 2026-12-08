/**
 * ============================================================================
 * MODULE: pages/SellerAdmin.jsx (Trang Riêng Chủ Sở Hữu: Tạo License Key & Đóng Gói Bán Hàng)
 * ĐÂY LÀ MODULE GÌ:
 *   Trang quản trị độc lập tại `/seller` CHỈ hoạt động trực tiếp trên máy gốc của
 *   Chủ sở hữu phần mềm (`localhost` có khóa bí mật). Trên máy khách hàng hoặc máy khác
 *   trong mạng LAN, trang này tự động ẩn hoàn toàn và không thể truy cập.
 *   1. Tự tạo Mã Bản Quyền (License Key) theo Mã Thiết Bị (cho khách hoặc cho chính máy bạn).
 *   2. Xuất file `.ZIP` bộ cài thương mại sạch để giao cho khách mua (đặt sẵn ở trạng thái Khóa).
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
} from 'lucide-react';
import { apiFetch, copyTextSafe } from '../services/api';

export default function SellerAdmin({ licenseInfo, onLicenseUpdated }) {
  const navigate = useNavigate();
  const [myHwid, setMyHwid] = useState(licenseInfo?.hwid || '');
  const [allVoices, setAllVoices] = useState([]);

  const [buyerHwid, setBuyerHwid] = useState('');
  const [buyerName, setBuyerName] = useState('');
  const [buyerPlan, setBuyerPlan] = useState('lifetime');
  const [issuingKey, setIssuingKey] = useState(false);
  const [issuedResult, setIssuedResult] = useState(null);
  const [issueErr, setIssueErr] = useState('');
  const [copiedKey, setCopiedKey] = useState(false);
  const [activatingThisPc, setActivatingThisPc] = useState(false);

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
      const res = await apiFetch('/api/license/issue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          target_hwid: buyerHwid.trim(),
          customer_name: buyerName.trim() || 'Khách hàng ChaoStudio',
          plan: buyerPlan,
        }),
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
      const res = await apiFetch('/api/license/export-package', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ demo_profiles: selectedDemoVoices }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Không thể đóng gói bộ cài thương mại.');
      }
      const disp = res.headers.get('content-disposition') || '';
      const fnMatch = disp.match(/filename="?([^"]+)"?/i);
      const downloadName = fnMatch ? fnMatch[1] : 'ChaoStudio_Commercial_Release.zip';

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = downloadName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 5000);

      setExportMsg(
        `Đã tải về bộ cài giao khách "${downloadName}" (Kèm ${selectedDemoVoices.length} giọng mẫu Demo • Trạng thái khóa sẵn chờ nhập Key)!`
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
    <div style={{ maxWidth: '880px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
      {/* Thanh tiêu đề */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.68rem' }}>
          <div className="brand-badge" style={{ width: '38px', height: '38px' }}>
            <Award size={20} />
          </div>
          <div>
            <h1 style={{ fontSize: 'clamp(1.12rem, 2.2vw, 1.28rem)', fontWeight: 700, color: '#f0f9ff' }}>
              Trung Tâm Cấp Mã Bản Quyền & Đóng Gói Bán Hàng
            </h1>
            <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '0.1rem' }}>
              Trang riêng dành cho Chủ sở hữu phần mềm ChaoStudio (Hoàn toàn không có trên bộ cài giao khách)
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

      {/* BẢNG PHÂN BIỆT RÕ RÀNG 2 PHIÊN BẢN: BẢN QUẢN TRỊ (MÁY BẠN) VS BẢN NGƯỜI DÙNG (GIAO KHÁCH) */}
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
            <strong style={{ color: '#5eead4', display: 'block', marginBottom: '0.22rem' }}>
              ● Bản Quản Trị & Phát Hành (Đang chạy trên máy bạn)
            </strong>
            <span style={{ color: '#cbd5e1' }}>
              Có nhãn <strong>Bản Quản Trị & Phát Hành</strong> trên Header, có mục <strong>Phát hành & Cấp Key</strong> này để bạn tự sinh License Key và xuất file bộ cài <code>.ZIP</code> bán cho khách.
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
            <strong style={{ color: '#7dd3fc', display: 'block', marginBottom: '0.22rem' }}>
              ● Bản Người Dùng (File .ZIP xuất ở Mục 2 giao khách)
            </strong>
            <span style={{ color: '#cbd5e1' }}>
              Hiện nhãn <strong>Bản Người Dùng</strong>, <strong>không có</strong> trang Tạo Key này, mã nguồn đã khóa bảo mật và luôn ở trạng thái <strong>Khóa chờ nhập License Key</strong> khi khách mới cài.
            </span>
          </div>
        </div>
      </div>

      {/* KHỐI 1: TẠO MÃ BẢN QUYỀN (LICENSE KEY) */}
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
            <span>1. Tạo Mã Bản Quyền (License Key) Mới</span>
          </div>
          <span className="readonly-badge" style={{ color: '#5eead4', borderColor: 'rgba(45, 212, 191, 0.4)' }}>
            CHỦ SỞ HỮU
          </span>
        </div>

        <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.5, marginBottom: '0.85rem' }}>
          Khi khách hàng cài phần mềm, màn hình của họ sẽ bị khóa và hiện một <strong>Mã Thiết Bị (`CS-...`)</strong>. Bạn chỉ cần dán Mã Thiết Bị khách gửi vào ô bên dưới để tạo Key mở khóa riêng cho máy đó:
        </p>

        <div className="responsive-2col" style={{ gap: '0.75rem', marginBottom: '0.75rem' }}>
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label className="field-label">Mã Thiết Bị cần cấp quyền</label>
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
            </select>
          </div>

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
                Key đã tạo cho "{issuedResult.customer_name}" • Máy: {issuedResult.hwid} • {issuedResult.plan_label}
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

      {/* KHỐI 2: ĐÓNG GÓI BỘ CÀI THƯƠNG MẠI GIAO CHO KHÁCH MUA */}
      <div className="studio-card">
        <div className="section-header" style={{ flexWrap: 'wrap' }}>
          <div className="section-title">
            <PackageCheck size={16} color="#38bdf8" />
            <span>2. Xuất Bộ Cài Đặt Thương Mại Giao Cho Khách Hàng (.ZIP)</span>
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
          Tự động đóng gói một bản cài đặt <strong>ChaoStudio</strong> sạch hoàn toàn để bạn gửi cho người mua: Đã khóa bảo mật mã nguồn, loại bỏ công cụ Tạo Key này, xóa dữ liệu lịch sử cá nhân và đặt phần mềm ở trạng thái <strong>Khóa chờ nhập License Key</strong>.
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
              {isExportingPkg ? 'Đang đóng gói bộ cài thương mại...' : 'Tải Bộ Cài Giao Khách (.ZIP)'}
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
