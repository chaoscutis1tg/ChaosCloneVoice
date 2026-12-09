/**
 * ============================================================================
 * MODULE: components/StudioHeader.jsx (Thanh Trạng Thái ChaoStudio & Kết Nối LAN)
 * ĐÂY LÀ MODULE GÌ:
 *   Hiển thị trạng thái sẵn sàng của động cơ ChaoStudio AI (ẩn hoàn toàn tên model
 *   kỹ thuật bên dưới), nút mở Ngăn Lịch sử 20 bản thu, làm sạch bộ nhớ đệm và
 *   sao chép 1 chạm địa chỉ mạng LAN nội bộ.
 * ============================================================================
 */

import { useEffect, useState } from 'react';
import { Wifi, Copy, Check, AlertTriangle, X, Trash2, Loader2, History, RefreshCw } from 'lucide-react';
import { copyTextSafe } from '../services/api';

export default function StudioHeader({
  serverStatus,
  onClearAllCache,
  isClearingCache,
  cacheClearedDone,
  onOpenHistory,
  historyCount = 0,
  onRetryEngine,
  isRetryingEngine = false,
}) {
  const [copied, setCopied] = useState(false);
  const [dismissedHwNotice, setDismissedHwNotice] = useState(false);
  const [previewEdition, setPreviewEdition] = useState(() => window.__chaos_preview_edition || '');

  useEffect(() => {
    const onPreviewChange = (ev) => setPreviewEdition(ev.detail || '');
    window.addEventListener('chaostudio-preview-changed', onPreviewChange);
    return () => window.removeEventListener('chaostudio-preview-changed', onPreviewChange);
  }, []);

  const isDesktopSinglePc =
    previewEdition === 'desktop'
      ? true
      : previewEdition === 'web_lan'
        ? false
        : Boolean(
            serverStatus &&
              (serverStatus.lan_allowed === false || serverStatus.deployment_mode === 'desktop')
          );

  const primaryLanUrl = !isDesktopSinglePc ? serverStatus?.lan_urls?.[0] || '' : '';
  const hwNotice = serverStatus?.hardware_notice || '';

  const handleCopyLan = async () => {
    if (!primaryLanUrl) return;
    const ok = await copyTextSafe(primaryLanUrl);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const isEngineFailed =
    Boolean(serverStatus.connected) &&
    !serverStatus.ready &&
    !serverStatus.loading &&
    !isRetryingEngine;

  const statusColor = serverStatus.ready
    ? '#10b981'
    : isEngineFailed || !serverStatus.connected
      ? '#f87171'
      : '#f59e0b';

  const modeBadge =
    serverStatus.acceleration_mode === 'gpu' ? 'Tăng tốc Đồ họa' : 'Chế độ Chuẩn';

  const statusText = serverStatus.ready
    ? `ChaoStudio AI Sẵn sàng (${modeBadge})`
    : !serverStatus.connected
      ? 'Đang kết nối máy chủ...'
      : isEngineFailed
        ? 'Động cơ AI cần nạp lại'
        : serverStatus.init_stage || 'Đang khởi động ChaoStudio AI...';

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
        <div style={{ minWidth: 0 }}>
          <h1
            style={{
              fontSize: 'clamp(1.08rem, 2.2vw, 1.32rem)',
              fontWeight: 700,
              letterSpacing: '-0.02em',
              color: '#f0f9ff',
            }}
          >
            ChaoStudio — Phòng Thu & Sản Xuất Giọng Thoại AI
          </h1>
          <p style={{ fontSize: '0.81rem', color: 'var(--text-muted)', marginTop: '0.15rem', lineHeight: 1.45 }}>
            Nhân bản giọng nói Tiếng Việt tự nhiên • Hội thoại đa nhân vật & Phụ đề .SRT • Xử lý cục bộ an toàn bảo mật
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.48rem', maxWidth: '100%' }}>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.45rem',
              padding: '0.35rem 0.78rem',
              borderRadius: '999px',
              fontSize: '0.75rem',
              fontWeight: 500,
              whiteSpace: 'nowrap',
              background: 'rgba(12, 22, 36, 0.85)',
              border: `1px solid ${statusColor}55`,
              color: '#e2e8f0',
            }}
          >
            <span
              className="status-beacon"
              style={{
                background: statusColor,
                boxShadow: `0 0 8px ${statusColor}`,
              }}
            />
            <span>{statusText}</span>
            {isEngineFailed && onRetryEngine && (
              <button
                type="button"
                onClick={onRetryEngine}
                disabled={isRetryingEngine}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.28rem',
                  marginLeft: '0.25rem',
                  padding: '0.14rem 0.52rem',
                  borderRadius: '999px',
                  border: '1px solid rgba(248, 113, 113, 0.55)',
                  background: 'rgba(239, 68, 68, 0.22)',
                  color: '#fee2e2',
                  fontSize: '0.7rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
                title="Bấm để nạp lại động cơ giọng nói AI"
              >
                <RefreshCw size={11} />
                <span>Thử nạp lại</span>
              </button>
            )}
          </div>

          {onOpenHistory && (
            <button
              type="button"
              onClick={onOpenHistory}
              className="btn-secondary"
              style={{
                borderRadius: '999px',
                padding: '0.35rem 0.78rem',
                fontSize: '0.76rem',
              }}
              title="Xem, nghe lại và khôi phục 20 phiên tạo giọng gần nhất"
            >
              <History size={13} color="#2dd4bf" />
              <span>Lịch sử{historyCount > 0 ? ` (${historyCount})` : ''}</span>
            </button>
          )}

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
              title="Làm mới bộ nhớ đệm giọng nói để đảm bảo âm thanh sạch tuyệt đối"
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
                  ? 'Đã làm sạch bộ đệm!'
                  : `Làm mới bộ đệm${serverStatus.cached_prompts ? ` (${serverStatus.cached_prompts})` : ''}`}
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

      {isEngineFailed && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '0.75rem',
            padding: '0.55rem 0.9rem',
            borderRadius: '9px',
            background: 'rgba(239, 68, 68, 0.11)',
            border: '1px solid rgba(248, 113, 113, 0.36)',
            fontSize: '0.78rem',
            color: '#fecaca',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <AlertTriangle size={15} color="#f87171" style={{ flexShrink: 0 }} />
            <span>
              {serverStatus.error ||
                'Chưa thể nạp động cơ giọng nói AI (hãy kiểm tra kết nối mạng lần đầu hoặc bộ nhớ máy rồi bấm Thử nạp lại).'}
            </span>
          </div>
          {onRetryEngine && (
            <button
              type="button"
              onClick={onRetryEngine}
              disabled={isRetryingEngine}
              className="btn-secondary"
              style={{
                padding: '0.28rem 0.72rem',
                fontSize: '0.74rem',
                borderColor: 'rgba(248, 113, 113, 0.5)',
                background: 'rgba(239, 68, 68, 0.2)',
                color: '#fff1f2',
                fontWeight: 600,
              }}
            >
              <RefreshCw size={12} />
              <span>Thử nạp lại ngay</span>
            </button>
          )}
        </div>
      )}

      {hwNotice && !dismissedHwNotice && (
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
            <span>{hwNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setDismissedHwNotice(true)}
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
