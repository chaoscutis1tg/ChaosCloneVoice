/**
 * ============================================================================
 * MODULE: components/JobHistoryDrawer.jsx (Ngăn Lịch Sử 20 Phiên Tạo Giọng)
 * ĐÂY LÀ MODULE GÌ:
 *   Ngăn trượt bên phải lưu giữ tới 20 phiên tạo giọng gần nhất trên máy chủ:
 *   - Cho phép xem lại kịch bản, thời lượng, nhân vật tham gia và mở khôi phục
 *     nguyên vẹn biểu đồ Sóng âm / Phổ FFT / từng câu thoại chỉ với 1 cú nhấp.
 *   - Hỗ trợ tải nhanh file Master `.WAV`, `.MP3`, phụ đề `.SRT` hoặc xóa phiên cũ.
 * ============================================================================
 */

import {
  History,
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
import { buildApiUrl } from '../services/api';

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
  if (!isOpen) return null;

  return (
    <div
      className="history-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="history-drawer" role="dialog" aria-label="Lịch sử bản thu">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <History size={18} color="#38bdf8" />
            <div>
              <h2 style={{ fontSize: '0.96rem', fontWeight: 700, color: '#f0f9ff' }}>
                Lịch Sử Bản Thu ({jobs.length}/20)
              </h2>
              <p style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                Lưu bền vững trên máy chủ — mở lại không cần tạo lại
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.38rem' }}>
            <button
              type="button"
              onClick={onRefresh}
              className="btn-secondary"
              style={{ padding: '0.32rem 0.55rem' }}
              title="Làm mới danh sách lịch sử"
            >
              <RefreshCw size={13} className={isLoading ? 'loader' : ''} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="btn-secondary"
              style={{ padding: '0.32rem 0.55rem' }}
              title="Đóng ngăn lịch sử"
            >
              <X size={14} />
            </button>
          </div>
        </div>

        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.58rem',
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
                color: 'var(--text-muted)',
                fontSize: '0.82rem',
                gap: '0.5rem',
                padding: '2rem 1rem',
              }}
            >
              <History size={34} color="rgba(56, 189, 248, 0.45)" />
              <span>Chưa có phiên tạo giọng nào được lưu trong lịch sử.</span>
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
                  style={{ padding: '0.7rem 0.85rem', gap: '0.45rem' }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.38rem', minWidth: 0 }}>
                      <span
                        className="readonly-badge"
                        style={{
                          fontSize: '0.62rem',
                          textTransform: 'none',
                          color: jb.mode === 'dialogue' ? '#5eead4' : '#7dd3fc',
                          borderColor:
                            jb.mode === 'dialogue'
                              ? 'rgba(45, 212, 191, 0.36)'
                              : 'rgba(56, 189, 248, 0.28)',
                        }}
                      >
                        <ModeIcon size={11} />
                        <span>{modeLabel}</span>
                      </span>
                      <strong
                        style={{
                          fontSize: '0.8rem',
                          color: '#e0f2fe',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {jb.voice_label || 'Giọng AI'}
                      </strong>
                    </div>

                    <span className="mono" style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                      {jb.duration_sec > 0 ? `${jb.duration_sec}s • ` : ''}
                      {formatTimestampVi(jb.created_at)}
                    </span>
                  </div>

                  {jb.preview_text && (
                    <p
                      style={{
                        fontSize: '0.76rem',
                        color: '#cbd5e1',
                        lineHeight: 1.4,
                        display: '-webkit-box',
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                      }}
                    >
                      "{jb.preview_text}"
                    </p>
                  )}

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.38rem', flexWrap: 'wrap', marginTop: '0.1rem' }}>
                    <button
                      type="button"
                      onClick={() => onOpenJob(jb.job_id)}
                      className="btn-secondary"
                      style={{
                        padding: '0.26rem 0.62rem',
                        fontSize: '0.73rem',
                        background: isCurrent ? 'rgba(45, 212, 191, 0.18)' : 'rgba(14, 165, 233, 0.18)',
                        borderColor: isCurrent ? 'rgba(45, 212, 191, 0.48)' : 'rgba(56, 189, 248, 0.40)',
                        color: '#f0f9ff',
                      }}
                    >
                      <FolderOpen size={12} />
                      <span>{isCurrent ? 'Đang mở trên bàn dựng' : 'Mở & Xem Sóng/Phổ'}</span>
                    </button>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                      {jb.completed_items > 0 && (
                        <>
                          <a
                            href={buildApiUrl(`/api/jobs/${jb.job_id}/master-audio?format=wav&download=true`)}
                            className="btn-secondary"
                            style={{ padding: '0.24rem 0.45rem', fontSize: '0.69rem' }}
                            title="Tải file Master WAV"
                          >
                            <Download size={11} />
                            <span>WAV</span>
                          </a>
                          <a
                            href={buildApiUrl(`/api/jobs/${jb.job_id}/master-audio?format=mp3&download=true`)}
                            className="btn-secondary"
                            style={{ padding: '0.24rem 0.45rem', fontSize: '0.69rem' }}
                            title="Tải file Master MP3 nhẹ"
                          >
                            <Download size={11} color="#2dd4bf" />
                            <span>MP3</span>
                          </a>
                          <a
                            href={buildApiUrl(`/api/jobs/${jb.job_id}/srt`)}
                            className="btn-secondary"
                            style={{ padding: '0.24rem 0.45rem', fontSize: '0.69rem' }}
                            title="Tải file phụ đề chuẩn .SRT"
                          >
                            <FileText size={11} color="#7dd3fc" />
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
                            padding: '0.24rem 0.42rem',
                            fontSize: '0.69rem',
                            color: '#fca5a5',
                            borderColor: 'rgba(248, 113, 113, 0.25)',
                          }}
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

