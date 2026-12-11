/**
 * ============================================================================
 * MODULE: components/StudioHeader.jsx
 * Đầu trang Phòng thu ChaoStudio Pastel Fox v2: Trạng thái AI, Lịch sử & LAN
 * ============================================================================
 */

import { useEffect, useState } from 'react';
import { Wifi, Copy, Check, AlertTriangle, X, Loader2, RefreshCw } from 'lucide-react';
import { ChaoIcon, ChaoMascot } from './brand';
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

  const statusTone = serverStatus.ready
    ? 'var(--cs-success)'
    : isEngineFailed || !serverStatus.connected
      ? 'var(--cs-error)'
      : 'var(--cs-warning)';

  const statusBg = serverStatus.ready
    ? 'var(--cs-success-surface)'
    : isEngineFailed || !serverStatus.connected
      ? 'var(--cs-error-surface)'
      : 'var(--cs-warning-surface)';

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
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem', marginBottom: '1.15rem' }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-end',
          flexWrap: 'wrap',
          gap: '0.8rem',
        }}
      >
        <div style={{ minWidth: 0 }}>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.45rem',
              fontSize: '0.7rem',
              fontWeight: 700,
              letterSpacing: '0.1em',
              textTransform: 'uppercase',
              color: 'var(--cs-primary-ink)',
              marginBottom: '0.25rem',
            }}
          >
            <span style={{ width: 14, height: 1.5, background: 'currentColor', display: 'inline-block' }} />
            <span>ChaoStudio • Voice Lab</span>
          </div>
          <h1
            style={{
              fontSize: 'clamp(1.28rem, 2.2vw, 1.68rem)',
              fontWeight: 750,
              letterSpacing: '-0.025em',
              color: 'var(--cs-text)',
              lineHeight: 1.25,
            }}
          >
            Phòng thu giọng AI
          </h1>
          <p style={{ fontSize: '0.84rem', color: 'var(--cs-text-muted)', marginTop: '0.2rem', lineHeight: 1.5 }}>
            Nhân bản giọng nói Tiếng Việt • Hội thoại đa nhân vật • Khớp phụ đề .SRT
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.48rem', maxWidth: '100%' }}>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.48rem',
              minHeight: '36px',
              maxWidth: '100%',
              minWidth: 0,
              padding: '0.34rem 0.82rem',
              borderRadius: '999px',
              fontSize: '0.77rem',
              fontWeight: 650,
              whiteSpace: 'nowrap',
              background: statusBg,
              border: `1px solid color-mix(in srgb, ${statusTone} 38%, var(--cs-border))`,
              color: statusTone,
            }}
          >
            {!serverStatus.ready && !isEngineFailed ? (
              <ChaoMascot state="loading" width={20} height={20} orbit={false} decorative />
            ) : (
              <span
                className="status-beacon"
                style={{
                  background: statusTone,
                }}
              />
            )}
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>{statusText}</span>
            {isEngineFailed && onRetryEngine && (
              <button
                type="button"
                onClick={onRetryEngine}
                disabled={isRetryingEngine}
                className="tag-pill"
                style={{
                  marginLeft: '0.2rem',
                  padding: '0.12rem 0.52rem',
                  fontSize: '0.71rem',
                  background: 'var(--cs-card-bg)',
                  borderColor: 'color-mix(in srgb, var(--cs-error) 45%, var(--cs-border))',
                  color: 'var(--cs-error)',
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
              style={{ borderRadius: '999px', padding: '0.35rem 0.82rem', minHeight: '36px', fontSize: '0.78rem' }}
              title="Xem, nghe lại và khôi phục 20 phiên tạo giọng gần nhất"
            >
              <ChaoIcon name="history" width={16} decorative />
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
                padding: '0.35rem 0.82rem',
                minHeight: '36px',
                fontSize: '0.78rem',
                borderColor: cacheClearedDone ? 'var(--cs-success)' : undefined,
                color: cacheClearedDone ? 'var(--cs-success)' : undefined,
              }}
              title="Làm mới bộ nhớ đệm giọng nói để đảm bảo âm thanh sạch tuyệt đối"
            >
              {isClearingCache ? (
                <Loader2 size={14} className="loader" />
              ) : cacheClearedDone ? (
                <Check size={14} />
              ) : (
                <ChaoIcon name="refresh" width={15} decorative />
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
              style={{ borderRadius: '999px', padding: '0.35rem 0.82rem', minHeight: '36px', fontSize: '0.77rem' }}
              title="Nhấn để chép đường dẫn cho máy khác cùng mạng LAN"
            >
              <Wifi size={14} style={{ color: 'var(--cs-primary-ink)' }} />
              <span className="mono">{primaryLanUrl}</span>
              {copied ? <Check size={13} style={{ color: 'var(--cs-success)' }} /> : <Copy size={13} />}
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
            padding: '0.62rem 0.95rem',
            borderRadius: '12px',
            background: 'var(--cs-error-surface)',
            border: '1px solid color-mix(in srgb, var(--cs-error) 38%, var(--cs-border))',
            fontSize: '0.8rem',
            color: 'var(--cs-error)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <AlertTriangle size={16} style={{ flexShrink: 0 }} />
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
              style={{ color: 'var(--cs-error)', borderColor: 'var(--cs-error)' }}
            >
              <RefreshCw size={13} />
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
            padding: '0.55rem 0.9rem',
            borderRadius: '11px',
            background: 'var(--cs-warning-surface)',
            border: '1px solid color-mix(in srgb, var(--cs-warning) 35%, var(--cs-border))',
            fontSize: '0.8rem',
            color: 'var(--cs-warning)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <AlertTriangle size={15} style={{ flexShrink: 0 }} />
            <span>{hwNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setDismissedHwNotice(true)}
            aria-label="Ẩn thông báo phần cứng"
            title="Ẩn thông báo này"
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--cs-warning)',
              cursor: 'pointer',
              display: 'flex',
              padding: '3px',
              flexShrink: 0,
            }}
          >
            <X size={15} />
          </button>
        </div>
      )}
    </div>
  );
}
