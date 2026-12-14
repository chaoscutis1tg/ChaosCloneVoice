/**
 * ============================================================================
 * MODULE: components/LicenseCertificateModal.jsx
 * Khung Xem trước & Xuất Giấy Chứng Nhận Quyền Sử Dụng Phần Mềm (.PNG)
 * ============================================================================
 */

import { useEffect, useRef, useState } from 'react';
import { Check, Copy, Download, Moon, Sun, X } from 'lucide-react';
import {
  buildCertificateSerial,
  downloadCertificatePngDirect,
  renderLicenseCertificateToCanvas,
} from '../services/licenseCertificate';

const CERT_THEME_STORAGE_KEY = 'chaostudio_cert_theme_v2';

export default function LicenseCertificateModal({ open, record, vendorInfo, onClose }) {
  const [certTheme, setCertTheme] = useState(() => {
    try {
      return localStorage.getItem(CERT_THEME_STORAGE_KEY) === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  const [previewUrl, setPreviewUrl] = useState('');
  const [copyStatus, setCopyStatus] = useState(''); // '' | 'copied' | 'unsupported'
  const canvasRef = useRef(null);

  useEffect(() => {
    if (!open || !record) return undefined;
    let active = true;

    const renderPreview = async () => {
      const offscreen = canvasRef.current || document.createElement('canvas');
      canvasRef.current = offscreen;
      await renderLicenseCertificateToCanvas(offscreen, record, vendorInfo, certTheme);
      if (!active) return;
      setPreviewUrl(offscreen.toDataURL('image/png'));
    };

    renderPreview();
    return () => {
      active = false;
    };
  }, [open, record, vendorInfo, certTheme]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open || !record) return null;

  const handleSelectTheme = (nextTheme) => {
    setCertTheme(nextTheme);
    try {
      localStorage.setItem(CERT_THEME_STORAGE_KEY, nextTheme);
    } catch {
      // ignore
    }
  };

  const handleDownload = async () => {
    await downloadCertificatePngDirect(record, vendorInfo, certTheme);
  };

  const handleCopyImageToClipboard = async () => {
    try {
      const offscreen = canvasRef.current || document.createElement('canvas');
      canvasRef.current = offscreen;
      await renderLicenseCertificateToCanvas(offscreen, record, vendorInfo, certTheme);
      const blob = await new Promise((resolve) => offscreen.toBlob(resolve, 'image/png'));
      if (!blob || !navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
        setCopyStatus('unsupported');
        setTimeout(() => setCopyStatus(''), 2600);
        return;
      }
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      setCopyStatus('copied');
      setTimeout(() => setCopyStatus(''), 2400);
    } catch {
      setCopyStatus('unsupported');
      setTimeout(() => setCopyStatus(''), 2600);
    }
  };

  const serialCode = buildCertificateSerial(record);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Xem trước Giấy chứng nhận bản quyền"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 140,
        background: 'var(--cs-backdrop)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1rem',
      }}
    >
      <div
        className="studio-card"
        style={{
          width: 'min(920px, 100%)',
          maxHeight: '92vh',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.8rem',
          padding: '1rem 1.15rem',
          boxShadow: 'var(--cs-shadow-float)',
          overflow: 'hidden',
        }}
      >
        {/* Thanh đầu Modal: Tiêu đề & Nút chuyển đổi 2 mẫu Sáng / Tối */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '0.65rem',
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '0.96rem', fontWeight: 700, color: 'var(--cs-text)' }}>
              Giấy chứng nhận quyền sử dụng • {record.customer_name || 'Khách hàng'}
            </div>
            <div style={{ fontSize: '0.75rem', color: 'var(--cs-text-muted)' }}>
              Mã số: <span className="mono">{serialCode}</span> • Thiết bị:{' '}
              <span className="mono">{record.hwid}</span>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <div
              className="segmented-tabs"
              style={{ display: 'inline-grid', gridTemplateColumns: 'repeat(2, auto)' }}
            >
              <button
                type="button"
                className={`segmented-btn ${certTheme === 'light' ? 'active' : ''}`}
                onClick={() => handleSelectTheme('light')}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', padding: '0.32rem 0.7rem' }}
              >
                <Sun size={13} />
                <span>Mẫu Sáng trang trọng</span>
              </button>
              <button
                type="button"
                className={`segmented-btn ${certTheme === 'dark' ? 'active' : ''}`}
                onClick={() => handleSelectTheme('dark')}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', padding: '0.32rem 0.7rem' }}
              >
                <Moon size={13} />
                <span>Mẫu Tối hiện đại</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="btn-secondary"
              style={{ minHeight: '34px', padding: '0 0.55rem' }}
              aria-label="Đóng xem trước"
            >
              <X size={15} />
            </button>
          </div>
        </div>

        {/* Vùng hiển thị ảnh chứng nhận thực tế */}
        <div
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            padding: '0.65rem',
            borderRadius: '12px',
            background: 'var(--cs-well-bg)',
            border: '1px solid var(--cs-border)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {previewUrl ? (
            <img
              src={previewUrl}
              alt={`Chứng nhận bản quyền ${record.customer_name || ''}`}
              style={{
                width: '100%',
                height: 'auto',
                maxHeight: '64vh',
                objectFit: 'contain',
                borderRadius: '10px',
                boxShadow: '0 8px 24px rgba(15, 23, 42, 0.14)',
              }}
            />
          ) : (
            <div style={{ padding: '2.5rem', fontSize: '0.82rem', color: 'var(--cs-text-muted)' }}>
              Đang dựng bản xem trước...
            </div>
          )}
        </div>

        {/* Thanh thao tác cuối Modal */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '0.55rem',
          }}
        >
          <span style={{ fontSize: '0.75rem', color: 'var(--cs-text-muted)' }}>
            {copyStatus === 'unsupported'
              ? 'Trình duyệt hiện tại chặn chép ảnh trực tiếp — bạn hãy bấm Tải ảnh (.PNG) nhé.'
              : 'Bạn có thể chép trực tiếp ảnh để bấm Ctrl+V vào khung chat Zalo hoặc tải file .PNG.'}
          </span>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={handleCopyImageToClipboard}
              className="btn-secondary"
              style={{ borderColor: 'var(--cs-primary)', color: 'var(--cs-primary-ink)' }}
            >
              {copyStatus === 'copied' ? (
                <Check size={14} style={{ color: 'var(--cs-success)' }} />
              ) : (
                <Copy size={14} />
              )}
              <span>{copyStatus === 'copied' ? 'Đã chép ảnh vào bộ nhớ!' : 'Sao chép ảnh (Dán Zalo)'}</span>
            </button>

            <button
              type="button"
              onClick={handleDownload}
              className="btn-generate"
              style={{ width: 'auto', minHeight: '38px', padding: '0 1.05rem', fontSize: '0.82rem' }}
            >
              <Download size={15} />
              <span>Tải ảnh (.PNG)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
