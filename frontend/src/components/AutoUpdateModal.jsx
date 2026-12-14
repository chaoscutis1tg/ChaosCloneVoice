/**
 * ============================================================================
 * MODULE: components/AutoUpdateModal.jsx
 * Hộp Thoại Kiểm Tra & Tự Động Cập Nhật 1 Chạm Từ GitHub Releases (Pastel Fox v2)
 * Hỗ trợ đồng thời Bản Ứng Dụng 1 Máy (ChaoStudio.exe) & Bản Web Mạng LAN
 * ============================================================================
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUpCircle,
  CheckCircle2,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
  AlertTriangle,
} from 'lucide-react';
import { ChaoMascot } from './brand';
import { apiFetch } from '../services/api';
import { useChaoTheme } from '../utils/theme';

export default function AutoUpdateModal({
  open,
  onClose,
  updateInfo,
  isChecking,
  onRecheck,
  isPublisher = false,
  autoStartSeq = 0,
}) {
  const { theme } = useChaoTheme();
  const [phase, setPhase] = useState('idle'); // idle | downloading | verifying | restarting | reconnecting | error
  const [progressPct, setProgressPct] = useState(0);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const pollTimerRef = useRef(null);
  const reconnectTimerRef = useRef(null);
  const lastAutoStartedSeqRef = useRef(0);

  useEffect(() => {
    return () => {
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
      if (reconnectTimerRef.current) clearInterval(reconnectTimerRef.current);
    };
  }, []);

  const isBusyUpdating =
    phase === 'downloading' ||
    phase === 'verifying' ||
    phase === 'restarting' ||
    phase === 'reconnecting';

  const startReconnectWatcher = useCallback((expectedTag) => {
    if (reconnectTimerRef.current) clearInterval(reconnectTimerRef.current);
    let sawServerDown = false;
    let ticks = 0;

    reconnectTimerRef.current = setInterval(async () => {
      ticks += 1;
      try {
        const res = await apiFetch('/api/status');
        if (!res.ok) {
          sawServerDown = true;
          return;
        }
        const data = await res.json();
        const liveBuild = data?.build_version || '';
        if (sawServerDown || (expectedTag && liveBuild === expectedTag) || ticks >= 5) {
          clearInterval(reconnectTimerRef.current);
          reconnectTimerRef.current = null;
          window.location.reload();
        }
      } catch {
        sawServerDown = true;
      }
    }, 1000);
  }, []);

  const currentVer = updateInfo?.current_version || 'v3.4.0';
  const latestVer = updateInfo?.latest_version || '';
  const hasUpdate = Boolean(updateInfo?.update_available && latestVer);
  const isOffline = Boolean(updateInfo?.offline);
  const canSelfUpdate = Boolean(updateInfo?.can_trigger_update);
  const editionName =
    updateInfo?.edition === 'desktop' ? 'Bản Ứng Dụng (1 Máy)' : 'Bản Web (Mạng LAN)';
  const safeReleaseUrl = (updateInfo?.release_url || 'https://github.com/chaoscutis1tg/ChaosCloneVoice/releases/latest').replace(
    /^(https:\/\/github\.com\/[^/]+\/[^/]+\/releases)\/tag\/[^/?#]+/i,
    '$1/latest'
  );

  const handleApplyOneClickUpdate = useCallback(async () => {
    if (isBusyUpdating) return;
    setErrorMsg('');
    setPhase('downloading');
    setProgressPct(4);
    setStatusMsg('Đang kết nối tải gói cập nhật chính thức từ GitHub Releases...');

    try {
      const res = await apiFetch('/api/system/update/apply', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || 'Không thể khởi chạy tiến trình cập nhật tự động.');
      }

      const targetTag = data.target_version || latestVer || '';
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);

      pollTimerRef.current = setInterval(async () => {
        try {
          const stRes = await apiFetch('/api/system/update/status');
          if (!stRes.ok) return;
          const stData = await stRes.json();
          const job = stData?.job || {};

          if (job.phase === 'error') {
            clearInterval(pollTimerRef.current);
            pollTimerRef.current = null;
            setPhase('error');
            setErrorMsg(job.error || 'Tải gói cập nhật không thành công. Vui lòng thử lại.');
            return;
          }

          if (typeof job.progress_pct === 'number') {
            setProgressPct(job.progress_pct);
          }
          if (job.message) {
            setStatusMsg(job.message);
          }
          if (job.phase) {
            setPhase(job.phase);
          }

          if (job.phase === 'restarting') {
            clearInterval(pollTimerRef.current);
            pollTimerRef.current = null;
            setPhase('reconnecting');
            setProgressPct(100);
            setStatusMsg(
              'Đã xác thực hoàn tất! Phần mềm đang tự thay file .EXE mới và khởi động lại trong giây lát...'
            );
            startReconnectWatcher(targetTag);
          }
        } catch {
          // Khi tiến trình cũ vừa thoát để tráo file .EXE, chuyển sang chờ máy chủ mới lên lại
          clearInterval(pollTimerRef.current);
          pollTimerRef.current = null;
          setPhase('reconnecting');
          setProgressPct(100);
          setStatusMsg('Đang khởi động phiên bản mới & tự động kết nối lại...');
          startReconnectWatcher(targetTag);
        }
      }, 450);
    } catch (err) {
      setPhase('error');
      setErrorMsg(err.message || 'Không thể bắt đầu cập nhật tự động.');
    }
  }, [isBusyUpdating, startReconnectWatcher, latestVer]);

  useEffect(() => {
    if (
      !open ||
      !autoStartSeq ||
      lastAutoStartedSeqRef.current === autoStartSeq ||
      isBusyUpdating ||
      !hasUpdate ||
      !canSelfUpdate
    ) {
      return undefined;
    }
    lastAutoStartedSeqRef.current = autoStartSeq;
    const timer = setTimeout(() => {
      handleApplyOneClickUpdate();
    }, 30);
    return () => clearTimeout(timer);
  }, [
    open,
    autoStartSeq,
    isBusyUpdating,
    hasUpdate,
    canSelfUpdate,
    handleApplyOneClickUpdate,
  ]);

  if (!open) return null;

  return (
    <div
      className="cs-modal-backdrop centered"
      style={{ zIndex: 155 }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !isBusyUpdating) {
          onClose?.();
        }
      }}
    >
      <div
        className="license-card"
        style={{
          maxWidth: '540px',
          width: '100%',
          gap: '0.9rem',
          padding: '1.35rem 1.45rem',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0 }}>
            <div className={`license-emblem ${hasUpdate ? '' : 'unlocked'}`}>
              {hasUpdate ? <ArrowUpCircle size={22} /> : <CheckCircle2 size={22} />}
            </div>
            <div style={{ minWidth: 0 }}>
              <h2 style={{ fontSize: '1.08rem', fontWeight: 750, color: 'var(--cs-text)' }}>
                Cập Nhật Phần Mềm ChaoStudio
              </h2>
              <p style={{ fontSize: '0.78rem', color: 'var(--cs-text-muted)', marginTop: '0.14rem' }}>
                {editionName} • Phiên bản đang chạy: <strong className="mono">{currentVer}</strong>
              </p>
            </div>
          </div>

          {!isBusyUpdating && (
            <button
              type="button"
              onClick={onClose}
              className="btn-secondary"
              style={{ padding: '0.32rem 0.5rem', minHeight: '34px' }}
              title="Đóng cửa sổ"
            >
              <X size={15} />
            </button>
          )}
        </div>

        {isBusyUpdating ? (
          <div
            style={{
              borderRadius: '14px',
              border: '1px dashed var(--cs-border-control)',
              background: 'var(--cs-well-bg)',
              padding: '1.25rem 1rem',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              textAlign: 'center',
              gap: '0.75rem',
            }}
          >
            <ChaoMascot state="loading" theme={theme} width={104} height={104} loading="eager" />
            <div style={{ width: '100%', maxWidth: '420px', display: 'flex', flexDirection: 'column', gap: '0.42rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', fontWeight: 700 }}>
                <span style={{ color: 'var(--cs-primary-ink)' }}>
                  {phase === 'reconnecting'
                    ? 'Đang tự mở lại phiên bản mới...'
                    : phase === 'verifying'
                      ? 'Đang xác thực toàn vẹn SHA-256...'
                      : `Đang tải bản cập nhật ${latestVer}...`}
                </span>
                <span className="mono" style={{ color: 'var(--cs-primary-ink)' }}>
                  {Math.max(4, progressPct)}%
                </span>
              </div>
              <div className="job-progress-track" style={{ height: '9px' }}>
                <div className="job-progress-fill" style={{ width: `${Math.max(6, progressPct)}%` }} />
              </div>
              <span style={{ fontSize: '0.75rem', color: 'var(--cs-text-muted)', lineHeight: 1.48 }}>
                {statusMsg}
              </span>
            </div>
          </div>
        ) : (
          <>
            <div className="responsive-2col" style={{ gap: '0.65rem' }}>
              <div className="metric-tile">
                <span className="metric-label">Phiên bản trên máy</span>
                <span className="metric-value" style={{ fontSize: '0.94rem' }}>
                  {currentVer}
                </span>
                <span className="metric-sub">Đang hoạt động ổn định</span>
              </div>

              <div className="metric-tile">
                <span className="metric-label">Bản Production mới nhất</span>
                <span
                  className="metric-value"
                  style={{
                    fontSize: '0.94rem',
                    color: isOffline
                      ? 'var(--cs-text-muted)'
                      : hasUpdate
                        ? 'var(--cs-primary-ink)'
                        : 'var(--cs-success)',
                  }}
                >
                  {isChecking
                    ? 'Đang kiểm tra...'
                    : isOffline
                      ? 'Chế độ Offline'
                      : latestVer || currentVer}
                </span>
                <span className="metric-sub">
                  {isOffline
                    ? 'Máy đang không kết nối Internet'
                    : hasUpdate
                      ? `Gói tải gọn ${updateInfo?.asset_size_mb ? `${updateInfo.asset_size_mb} MB` : '~12 MB'}`
                      : 'Bạn đang ở bản mới nhất ✓'}
                </span>
              </div>
            </div>

            <div
              className="sub-drawer"
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '0.38rem',
                fontSize: '0.77rem',
                color: 'var(--cs-text-muted)',
                lineHeight: 1.5,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.42rem', color: 'var(--cs-text)', fontWeight: 700 }}>
                <ShieldCheck size={15} style={{ color: 'var(--cs-success)', flexShrink: 0 }} />
                <span>Cơ chế Cập nhật An toàn 1 Chạm:</span>
              </div>
              <span>• <strong>Không phải cài đặt lại </strong> — mở lên sử dụng ngay trong vài giây.</span>
              <span>• <strong>Giữ nguyên 100% License Key</strong>, giọng mẫu riêng, từ điển phát âm & lịch sử bản thu.</span>
              <span>• Tự kiểm tra mã toàn vẹn <code>SHA-256</code> hoàn chỉnh rồi mới thay <code>.EXE</code> và tự khởi động lại.</span>
              {updateInfo?.edition !== 'desktop' && (
                <span>• Tự động cập nhật kèm tài liệu tích hợp Bot mới nhất (<code>API_INTEGRATION.md</code>).</span>
              )}
            </div>

            {errorMsg && (
              <div className="license-alert-error">
                <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
                <span>{errorMsg}</span>
              </div>
            )}

            {isPublisher && !updateInfo?.is_standalone_exe && (
              <div
                style={{
                  padding: '0.62rem 0.85rem',
                  borderRadius: '10px',
                  background: 'var(--cs-primary-soft)',
                  border: '1px solid color-mix(in srgb, var(--cs-primary) 38%, var(--cs-border))',
                  fontSize: '0.76rem',
                  color: 'var(--cs-primary-ink)',
                  lineHeight: 1.48,
                }}
              >
                <Sparkles size={13} style={{ verticalAlign: '-2px', marginRight: '0.35rem' }} />
                <strong>Máy Chủ sở hữu (Bản Quản Trị):</strong> Máy của bạn là kho mã nguồn gốc phát hành lên GitHub. Trên máy khách chạy <code>ChaoStudio.exe</code> hoặc <code>ChaoStudio_WebLAN.exe</code>, nút cập nhật dưới đây sẽ tự động tải bản mới từ GitHub Releases và tự khởi động lại!
              </div>
            )}

            {hasUpdate && !canSelfUpdate && !isPublisher && (
              <div
                style={{
                  padding: '0.62rem 0.85rem',
                  borderRadius: '10px',
                  background: 'var(--cs-warning-surface)',
                  border: '1px solid color-mix(in srgb, var(--cs-warning) 38%, var(--cs-border))',
                  fontSize: '0.76rem',
                  color: 'var(--cs-warning)',
                  lineHeight: 1.48,
                }}
              >
                Máy chủ Phòng thu đã có bản cập nhật <strong>{latestVer}</strong>. Vui lòng bấm <strong>Cập nhật 1 chạm</strong> trực tiếp trên trình duyệt của <strong>Máy chủ chính</strong>, sau đó nhấn làm mới trang trên máy này.
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.55rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => onRecheck?.(true)}
                  disabled={isChecking}
                  className="btn-secondary"
                >
                  <RefreshCw size={14} className={isChecking ? 'loader' : ''} />
                  <span>{isChecking ? 'Đang kiểm tra...' : 'Kiểm tra lại ngay'}</span>
                </button>

                {safeReleaseUrl && (
                  <a
                    href={safeReleaseUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="btn-secondary"
                    title="Mở thẳng bản Production mới nhất trên GitHub Releases (tự chuyển hướng tới bản mới nhất, không bao giờ lỗi 404 khi xóa bản cũ)"
                  >
                    <ExternalLink size={13} />
                    <span>Trang Release</span>
                  </a>
                )}
              </div>

              {hasUpdate && canSelfUpdate && (
                <button
                  type="button"
                  onClick={handleApplyOneClickUpdate}
                  className="btn-generate"
                  style={{ width: 'auto', minHeight: '42px', padding: '0 1.2rem', fontSize: '0.85rem' }}
                >
                  <ArrowUpCircle size={17} />
                  <span>Cập Nhật Tự Động ({latestVer})</span>
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

