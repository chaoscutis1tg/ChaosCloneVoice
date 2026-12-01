/**
 * ============================================================================
 * MODULE: components/StudioHeader.jsx (Thanh Trạng thái Hệ thống & Kết nối LAN)
 * ĐÂY LÀ MODULE GÌ:
 *   Hiển thị gọn gàng trạng thái trực tuyến của động cơ AI, thiết bị tính toán (GPU/CPU),
 *   nút sao chép nhanh link mạng LAN và thông báo Driver CUDA có thể đóng gọn.
 * ============================================================================
 */

import { useState } from 'react';
import { Wifi, Copy, Check, AlertTriangle, X, Trash2, Loader2 } from 'lucide-react';

export default function StudioHeader({ serverStatus, onClearAllCache, isClearingCache, cacheClearedDone }) {
  const [copied, setCopied] = useState(false);
  const [dismissedGpuNotice, setDismissedGpuNotice] = useState(false);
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
      : '#f87171';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', marginBottom: '1rem' }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '0.65rem',
        }}
      >
        <div>
          <h1 style={{ fontSize: '1.3rem', fontWeight: 700, letterSpacing: '-0.02em', color: '#f0f9ff' }}>
            Phòng Thu & Phân Tích Giọng Thoại AI
          </h1>
          <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
            Sao chép giọng nói Tiếng Việt tự nhiên • Chạy ngầm bền vững • Phân tích Sóng âm & Phổ tần số
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.42rem',
              padding: '0.35rem 0.75rem',
              borderRadius: '999px',
              fontSize: '0.76rem',
              fontWeight: 500,
              whiteSpace: 'nowrap',
              background: 'rgba(12, 22, 36, 0.85)',
              border: `1px solid ${statusColor}55`,
              color: '#e2e8f0',
            }}
          >
            <span
              style={{
                width: '7px',
                height: '7px',
                borderRadius: '50%',
                background: statusColor,
                boxShadow: `0 0 7px ${statusColor}`,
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

          {onClearAllCache && (
            <button
              type="button"
              onClick={onClearAllCache}
              disabled={isClearingCache}
              className="btn-secondary"
              style={{
                borderRadius: '999px',
                padding: '0.35rem 0.78rem',
                fontSize: '0.76rem',
                borderColor: cacheClearedDone ? 'rgba(16, 185, 129, 0.45)' : undefined,
                color: cacheClearedDone ? '#6ee7b7' : undefined,
              }}
              title="Xóa toàn bộ Cache đặc trưng giọng & bộ nhớ đệm âm thanh để tránh lẫn âm cũ"
            >
              {isClearingCache ? (
                <Loader2 key="spin" size={13} className="loader" color="#38bdf8" />
              ) : cacheClearedDone ? (
                <Check key="done" size={13} color="#10b981" />
              ) : (
                <Trash2 key="tr" size={13} color="#38bdf8" />
              )}
              <span>
                {cacheClearedDone
                  ? 'Đã làm sạch Cache!'
                  : `Xóa Cache Âm${serverStatus.cached_prompts ? ` (${serverStatus.cached_prompts})` : ''}`}
              </span>
            </button>
          )}

          {primaryLanUrl && (
            <button
              type="button"
              onClick={handleCopyLan}
              className="btn-secondary"
              style={{ borderRadius: '999px', padding: '0.35rem 0.78rem', fontSize: '0.76rem' }}
              title="Nhấn để chép đường dẫn cho máy khác cùng mạng LAN"
            >
              <Wifi size={13} color="#38bdf8" />
              <span className="mono">{primaryLanUrl}</span>
              {copied ? <Check key="ok" size={13} color="#10b981" /> : <Copy key="cp" size={13} />}
            </button>
          )}
        </div>
      </div>

      {serverStatus.gpu_warning && !dismissedGpuNotice && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.75rem',
            padding: '0.5rem 0.85rem',
            borderRadius: '9px',
            background: 'rgba(245, 158, 11, 0.09)',
            border: '1px solid rgba(245, 158, 11, 0.28)',
            fontSize: '0.78rem',
            color: '#fde68a',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <AlertTriangle size={15} style={{ flexShrink: 0 }} />
            <span>{serverStatus.gpu_warning}</span>
          </div>
          <button
            type="button"
            onClick={() => setDismissedGpuNotice(true)}
            title="Ẩn thông báo này"
            style={{
              background: 'transparent',
              border: 'none',
              color: '#fcd34d',
              cursor: 'pointer',
              display: 'flex',
              padding: '2px',
              flexShrink: 0,
            }}
          >
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
