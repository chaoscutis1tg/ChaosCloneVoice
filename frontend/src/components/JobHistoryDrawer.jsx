/**
 * ============================================================================
 * MODULE: components/JobHistoryDrawer.jsx
 * Ngăn Lịch Sử 20 Phiên Tạo Giọng Gần Nhất (Pastel Fox v2)
 * ============================================================================
 */

import { useEffect } from 'react';
import {
  X,
  RefreshCw,
  FolderOpen,
  Download,
  FileText,
  Trash2,
  Users,
  LayoutList,
  Mic,
  Film,
} from 'lucide-react';
import { ChaoMascot, ChaoIcon } from './brand';
import { buildApiUrl } from '../services/api';
import { useChaoTheme } from '../utils/theme';

function formatTimestampVi(unixSec) {
  if (!unixSec) return '';
  try {
    const d = new Date(unixSec * 1000);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const mo = String(d.getMonth() + 1).padStart(2, '0');
    return `${hh}:${mm} • ${dd}/${mo}`;
  } catch {
    return '';
  }
}

export default function JobHistoryDrawer({
  isOpen,
  onClose,
  jobs,
  isLoading,
  currentJobId,
  onRefresh,
  onOpenJob,
  onDeleteJob,
}) {
  const { theme } = useChaoTheme();

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="history-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="history-drawer" role="dialog" aria-modal="true" aria-label="Lịch sử bản thu">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: 10,
                display: 'grid',
                placeItems: 'center',
                background: 'var(--cs-primary-soft)',
                color: 'var(--cs-primary-ink)',
              }}
            >
              <ChaoIcon name="history" width={19} decorative />
            </div>
            <div>
              <h2 style={{ fontSize: '0.98rem', fontWeight: 700, color: 'var(--cs-text)' }}>
                Lịch Sử Bản Thu ({jobs.length}/20)
              </h2>
              <p style={{ fontSize: '0.74rem', color: 'var(--cs-text-muted)' }}>
                Lưu bền vững trên máy — mở lại không cần tạo lại
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.38rem' }}>
            <button
              type="button"
              onClick={onRefresh}
              className="btn-secondary"
              style={{ padding: '0.34rem 0.56rem', minHeight: '34px' }}
              aria-label="Làm mới lịch sử"
              title="Làm mới danh sách lịch sử"
            >
              <RefreshCw size={14} className={isLoading ? 'loader' : ''} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="btn-secondary"
              style={{ padding: '0.34rem 0.56rem', minHeight: '34px' }}
              aria-label="Đóng ngăn lịch sử"
              title="Đóng ngăn lịch sử"
            >
              <X size={15} />
            </button>
          </div>
        </div>

        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.6rem',
            paddingRight: '0.2rem',
          }}
        >
          {isLoading && jobs.length === 0 ? (
            <>
              <div className="skeleton-shimmer" style={{ height: '92px' }} />
              <div className="skeleton-shimmer" style={{ height: '92px' }} />
              <div className="skeleton-shimmer" style={{ height: '92px' }} />
            </>
          ) : jobs.length === 0 ? (
            <div
              style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                textAlign: 'center',
                color: 'var(--cs-text-muted)',
                fontSize: '0.84rem',
                gap: '0.65rem',
                padding: '2rem 1rem',
              }}
            >
              <ChaoMascot state="sleeping" theme={theme} width={132} height={132} />
              <strong style={{ color: 'var(--cs-text)', fontSize: '0.94rem' }}>
                Chưa có bản thu nào trong lịch sử
              </strong>
              <span>Các phiên tạo giọng hoàn tất sẽ tự động lưu tại đây để bạn nghe và tải lại bất cứ lúc nào.</span>
            </div>
          ) : (
            jobs.map((jb) => {
              const isCurrent = jb.job_id === currentJobId;
              const isRunning = jb.status === 'queued' || jb.status === 'running';
              const ModeIcon =
                jb.mode === 'srt'
                  ? Film
                  : jb.mode === 'dialogue'
                    ? Users
                    : jb.mode === 'batch'
                      ? LayoutList
                      : Mic;
              const modeLabel =
                jb.mode === 'srt'
                  ? `Khớp .SRT (${jb.completed_items}/${jb.total_items})`
                  : jb.mode === 'dialogue'
                    ? 'Hội thoại Đa Vai'
                    : jb.mode === 'batch'
                      ? `Tách dòng (${jb.completed_items}/${jb.total_items})`
                      : 'Câu đơn';

              return (
                <div
                  key={jb.job_id}
                  className={`batch-item-card ${isCurrent ? 'selected' : ''}`}
                  style={{ padding: '0.75rem 0.9rem', gap: '0.48rem' }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', minWidth: 0 }}>
                      <span className="readonly-badge" style={{ fontSize: '0.65rem', textTransform: 'none' }}>
                        <ModeIcon size={11} />
                        <span>{modeLabel}</span>
                      </span>
                      <strong
                        style={{
                          fontSize: '0.82rem',
                          color: 'var(--cs-text)',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {jb.voice_label || 'Giọng AI'}
                      </strong>
                    </div>

                    <span className="mono" style={{ fontSize: '0.7rem', color: 'var(--cs-text-muted)' }}>
                      {jb.duration_sec > 0 ? `${jb.duration_sec}s • ` : ''}
                      {formatTimestampVi(jb.created_at)}
                    </span>
                  </div>

                  {jb.preview_text && (
                    <p
                      style={{
                        fontSize: '0.78rem',
                        color: 'var(--cs-text-muted)',
                        lineHeight: 1.45,
                        display: '-webkit-box',
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                      }}
                    >
                      &ldquo;{jb.preview_text}&rdquo;
                    </p>
                  )}

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.38rem', flexWrap: 'wrap', marginTop: '0.12rem' }}>
                    <button
                      type="button"
                      onClick={() => onOpenJob(jb.job_id)}
                      className="btn-secondary"
                      style={{
                        padding: '0.28rem 0.65rem',
                        minHeight: '32px',
                        fontSize: '0.74rem',
                        borderColor: isCurrent ? 'var(--cs-primary)' : undefined,
                        color: isCurrent ? 'var(--cs-primary-ink)' : undefined,
                      }}
                    >
                      <FolderOpen size={12} />
                      <span>{isCurrent ? 'Đang mở trên bàn dựng' : 'Khôi phục bản thu'}</span>
                    </button>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                      {jb.completed_items > 0 && (
                        <>
                          <a
                            href={buildApiUrl(`/api/jobs/${jb.job_id}/master-audio?format=wav&download=true`)}
                            className="btn-secondary"
                            style={{ padding: '0.24rem 0.46rem', minHeight: '30px', fontSize: '0.7rem' }}
                            title="Tải file Master WAV"
                          >
                            <Download size={11} />
                            <span>WAV</span>
                          </a>
                          <a
                            href={buildApiUrl(`/api/jobs/${jb.job_id}/master-audio?format=mp3&download=true`)}
                            className="btn-secondary"
                            style={{ padding: '0.24rem 0.46rem', minHeight: '30px', fontSize: '0.7rem' }}
                            title="Tải file Master MP3 nhẹ"
                          >
                            <Download size={11} />
                            <span>MP3</span>
                          </a>
                          <a
                            href={buildApiUrl(`/api/jobs/${jb.job_id}/srt`)}
                            className="btn-secondary"
                            style={{ padding: '0.24rem 0.46rem', minHeight: '30px', fontSize: '0.7rem' }}
                            title="Tải file phụ đề chuẩn .SRT"
                          >
                            <FileText size={11} />
                            <span>SRT</span>
                          </a>
                        </>
                      )}
                      {!isRunning && (
                        <button
                          type="button"
                          onClick={() => onDeleteJob(jb.job_id)}
                          className="btn-secondary"
                          style={{
                            padding: '0.24rem 0.44rem',
                            minHeight: '30px',
                            fontSize: '0.7rem',
                            color: 'var(--cs-error)',
                            borderColor: 'color-mix(in srgb, var(--cs-error) 32%, var(--cs-border))',
                          }}
                          aria-label="Xóa bản thu"
                          title="Xóa bản thu này khỏi lịch sử"
                        >
                          <Trash2 size={11} />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
