/**
 * ============================================================================
 * MODULE: components/StudioHeader.jsx (Thanh Trạng thái Hệ thống & Kết nối LAN)
 * ĐÂY LÀ MODULE GÌ:
 *   Hiển thị tóm tắt trạng thái trực tuyến của động cơ AI (Sẵn sàng / Đang nạp),
 *   thiết bị xử lý hiện hành (GPU/CPU), cảnh báo Driver CUDA (nếu có) và nút
 *   sao chép nhanh đường dẫn mạng LAN để chia sẻ cho thiết bị khác cùng Wi-Fi/Switch.
 *
 * HƯỚNG PHÁT TRIỂN TIẾP:
 *   - Có thể thêm nút bật mã QR (QR Code Popover) từ `primaryLanUrl` để quét bằng điện thoại.
 * ============================================================================
 */

import { useState } from 'react';
import { Wifi, Copy, Check, AlertTriangle } from 'lucide-react';

export default function StudioHeader({ serverStatus }) {
  const [copied, setCopied] = useState(false);
  const primaryLanUrl = serverStatus?.lan_urls?.[0] || '';

  const handleCopyLan = async () => {
    if (!primaryLanUrl) return;
    try {
      await navigator.clipboard.writeText(primaryLanUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt('Sao chép địa chỉ mạng LAN:', primaryLanUrl);
    }
  };

  const statusColor = serverStatus.ready
    ? '#10b981'
    : serverStatus.connected
      ? '#f59e0b'
      : '#f43f5e';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginBottom: '1.25rem' }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '0.75rem',
        }}
      >
        <div>
          <h1 style={{ fontSize: '1.45rem', fontWeight: 700, letterSpacing: '-0.02em', marginBottom: '0.2rem' }}>
            Phòng Thu & Phân Tích Giọng Thoại AI
          </h1>
          <p style={{ fontSize: '0.86rem', color: 'var(--text-muted)' }}>
            Sao chép giọng nói Tiếng Việt chất lượng cao • Hiển thị trực quan Sóng âm, Phổ tần số & Thông số âm học
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.55rem' }}>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.45rem',
              padding: '0.38rem 0.8rem',
              borderRadius: '999px',
              fontSize: '0.78rem',
              fontWeight: 500,
              background: 'rgba(15, 23, 42, 0.75)',
              border: `1px solid ${statusColor}55`,
              color: '#e2e8f0',
            }}
          >
            <span
              style={{
                width: '8px',
                height: '8px',
                borderRadius: '50%',
                background: statusColor,
                boxShadow: `0 0 8px ${statusColor}`,
              }}
            />
            <span>
              {serverStatus.ready
                ? `OmniVoice Sẵn sàng (${(serverStatus.active_device || 'cpu').toUpperCase()})`
                : serverStatus.connected
                  ? 'Đang nạp mô hình AI...'
                  : 'Đang kết nối máy chủ...'}
            </span>
          </div>

          {primaryLanUrl && (
            <button
              type="button"
              onClick={handleCopyLan}
              className="btn-secondary"
              style={{ borderRadius: '999px', padding: '0.38rem 0.8rem', fontSize: '0.78rem' }}
              title="Nhấn để chép đường dẫn cho máy khác cùng mạng LAN"
            >
              <Wifi size={13} color="#a78bfa" />
              <span className="mono">{primaryLanUrl}</span>
              {copied ? <Check key="ok" size={13} color="#10b981" /> : <Copy key="cp" size={13} />}
            </button>
          )}
        </div>
      </div>

      {serverStatus.gpu_warning && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.6rem',
            padding: '0.65rem 0.95rem',
            borderRadius: '10px',
            background: 'rgba(245, 158, 11, 0.10)',
            border: '1px solid rgba(245, 158, 11, 0.32)',
            fontSize: '0.81rem',
            color: '#fde68a',
          }}
        >
          <AlertTriangle size={16} style={{ flexShrink: 0 }} />
          <span>{serverStatus.gpu_warning}</span>
        </div>
      )}
    </div>
  );
}

