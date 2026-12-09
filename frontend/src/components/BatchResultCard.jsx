/**
 * ============================================================================
 * MODULE: components/BatchResultCard.jsx
 * Thẻ Kết Quả Hàng Loạt & Hội Thoại Đa Vai (Đồng Bộ Theme Sáng/Tối Pastel Fox)
 * ============================================================================
 */

import { useEffect, useRef } from 'react';
import { BarChart2, Download, Clock, RotateCcw, User } from 'lucide-react';
import { buildApiUrl, EMOTION_OPTIONS } from '../services/api';
import { useChaoTheme } from '../utils/theme';
import OceanAudioPlayer from './OceanAudioPlayer';

const EMO_SHORT_MAP = Object.fromEntries(EMOTION_OPTIONS.map((e) => [e.id, e.shortLabel]));

function formatTimelineMark(sec) {
  if (typeof sec !== 'number' || !Number.isFinite(sec)) return '';
  const m = Math.floor(sec / 60);
  const s = (sec % 60).toFixed(1);
  return `${m}:${Number(s) < 10 ? '0' : ''}${s}`;
}

export default function BatchResultCard({
  jobId,
  index,
  item,
  showSpeakerBadge = false,
  isSelected,
  playTrigger = 0,
  isJobBusy = false,
  onSelectInspect,
  onProgressUpdate,
  onAudioEnded,
  onRetrySingle,
}) {
  const miniCanvasRef = useRef(null);
  const { isDark } = useChaoTheme();

  useEffect(() => {
    const canvas = miniCanvasRef.current;
    const wf = item?.analysis?.waveform;
    if (!canvas || !wf?.length) return;

    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth || 135;
    const h = 26;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);

    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    const mid = h / 2;
    const step = w / wf.length;
    const barW = Math.max(1.1, step * 0.66);

    if (isDark) {
      ctx.fillStyle = isSelected ? '#A8E6CF' : '#8ECAE6';
    } else {
      ctx.fillStyle = isSelected ? '#1F628A' : '#5AA6CE';
    }

    for (let i = 0; i < wf.length; i++) {
      const yTop = mid - Math.min(1, Math.abs(wf[i].max)) * (h * 0.46);
      const yBot = mid + Math.min(1, Math.abs(wf[i].min)) * (h * 0.46);
      ctx.fillRect(i * step, yTop, barW, Math.max(1.2, yBot - yTop));
    }
  }, [item, isSelected, isDark]);

  const m = item?.analysis?.metrics || item?.metrics;
  const emoLabel = EMO_SHORT_MAP[item.emotion] || item.emotion;
  const hasTimeline =
    typeof item.start_sec === 'number' && typeof item.end_sec === 'number';

  const wavDownloadUrl = jobId
    ? buildApiUrl(`/api/jobs/${jobId}/items/${index}/audio?format=wav&download=true`)
    : item.url;
  const mp3DownloadUrl = jobId
    ? buildApiUrl(`/api/jobs/${jobId}/items/${index}/audio?format=mp3&download=true`)
    : null;

  return (
    <div
      className={`batch-item-card fade-in-result ${isSelected ? 'selected' : ''} ${
        item.status === 'running' ? 'running' : ''
      }`}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.45rem' }}>
        <div
          onClick={() => item.status === 'completed' && item.url && onSelectInspect?.(item)}
          style={{
            fontSize: '0.84rem',
            color: 'var(--cs-text)',
            lineHeight: 1.48,
            flex: '1 1 220px',
            cursor: item.status === 'completed' ? 'pointer' : 'default',
          }}
          title={item.status === 'completed' ? 'Nhấn để xem chi tiết Sóng âm & Phổ tần số của câu này' : undefined}
        >
          <span
            className="mono"
            style={{
              color: isSelected ? 'var(--cs-success)' : 'var(--cs-primary-ink)',
              fontWeight: 700,
              marginRight: '0.4rem',
            }}
          >
            #{index + 1}
          </span>

          {(showSpeakerBadge || item.has_speaker_tag) && item.speaker_label && (
            <span
              className="readonly-badge"
              style={{
                textTransform: 'none',
                fontSize: '0.7rem',
                marginRight: '0.42rem',
                verticalAlign: 'middle',
              }}
            >
              <User size={11} />
              <span>
                {item.speaker_label}
                {item.emotion && item.emotion !== 'normal' ? ` • ${emoLabel}` : ''}
              </span>
            </span>
          )}

          <span>{item.line}</span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.32rem', flexShrink: 0, flexWrap: 'wrap' }}>
          {item.status === 'completed' && (
            <span className="mono" style={{ fontSize: '0.7rem', color: 'var(--cs-text-muted)', marginRight: '0.15rem' }}>
              {hasTimeline
                ? `${formatTimelineMark(item.start_sec)}→${formatTimelineMark(item.end_sec)}`
                : m
                  ? `${m.duration_sec}s`
                  : ''}
              {m?.lufs_integrated ? ` • ${m.lufs_integrated} LUFS` : ''}
            </span>
          )}

          {(item.status === 'completed' || item.status === 'failed' || item.status === 'cancelled') && onRetrySingle && (
            <button
              type="button"
              onClick={() => onRetrySingle(index)}
              disabled={isJobBusy}
              className="btn-secondary"
              style={{ padding: '0.22rem 0.5rem', minHeight: '30px', fontSize: '0.72rem' }}
              title="Tạo lại riêng câu này (tự động ghép lại file Master & cập nhật phụ đề .SRT)"
            >
              <RotateCcw size={11} />
              <span>{item.status === 'cancelled' ? 'Tạo tiếp' : 'Tạo lại'}</span>
            </button>
          )}

          {item.status === 'completed' && item.url && (
            <>
              <button
                type="button"
                onClick={() => onSelectInspect(item)}
                className="btn-secondary"
                style={{
                  padding: '0.22rem 0.5rem',
                  minHeight: '30px',
                  fontSize: '0.72rem',
                  borderColor: isSelected ? 'var(--cs-primary)' : undefined,
                  color: isSelected ? 'var(--cs-primary-ink)' : undefined,
                }}
                title="Chiếu biểu đồ Sóng âm & Phổ FFT của câu này bên dưới"
              >
                <BarChart2 size={11} />
                <span>{isSelected ? 'Đang xem' : 'Phổ'}</span>
              </button>

              <a
                href={wavDownloadUrl}
                download={`Cau_${String(index + 1).padStart(2, '0')}.wav`}
                className="btn-secondary"
                style={{ padding: '0.22rem 0.46rem', minHeight: '30px', fontSize: '0.71rem' }}
                title="Tải file WAV chuẩn câu này"
              >
                <Download size={11} />
                <span>WAV</span>
              </a>

              {mp3DownloadUrl && (
                <a
                  href={mp3DownloadUrl}
                  download={`Cau_${String(index + 1).padStart(2, '0')}.mp3`}
                  className="btn-secondary"
                  style={{ padding: '0.22rem 0.46rem', minHeight: '30px', fontSize: '0.71rem' }}
                  title="Tải file MP3 gọn nhẹ câu này"
                >
                  <Download size={11} />
                  <span>MP3</span>
                </a>
              )}
            </>
          )}
        </div>
      </div>

      {item.status === 'completed' && item.url ? (
        <div className="batch-player-row">
          <div style={{ flex: '1 1 240px', minWidth: 0 }}>
            <OceanAudioPlayer
              src={item.url}
              compact
              playTrigger={playTrigger}
              onPlayStart={() => onSelectInspect?.(item)}
              onProgress={(ratio) => {
                if (isSelected) onProgressUpdate?.(ratio);
              }}
              onEnded={onAudioEnded}
            />
          </div>
          {item.analysis?.waveform && (
            <div
              onClick={() => onSelectInspect?.(item)}
              style={{ width: '135px', flexShrink: 0, cursor: 'pointer' }}
              className="batch-mini-wave"
              title="Dạng sóng thu nhỏ (Nhấn để mở biểu đồ chi tiết)"
            >
              <canvas ref={miniCanvasRef} className="view-only-canvas" style={{ height: '26px' }} />
            </div>
          )}
        </div>
      ) : item.status === 'running' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.38rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.78rem', color: 'var(--cs-primary-ink)', fontWeight: 600 }}>
            <span className="mini-eq" aria-hidden="true">
              <span />
              <span />
              <span />
              <span />
            </span>
            <span>
              Đang tổng hợp sóng âm {item.speaker_label ? `vai "${item.speaker_label}"` : `câu #${index + 1}`}...
            </span>
          </div>
          <div className="skeleton-shimmer" style={{ height: '22px' }} />
        </div>
      ) : item.status === 'pending' ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.42rem', fontSize: '0.76rem', color: 'var(--cs-text-muted)' }}>
          <Clock size={13} />
          <span>Đang chờ tới lượt tổng hợp...</span>
        </div>
      ) : item.status === 'cancelled' ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.42rem', fontSize: '0.76rem', color: 'var(--cs-text-muted)' }}>
          <span>⏹ Đã dừng theo yêu cầu (Bấm &ldquo;Tạo tiếp&rdquo; nếu muốn tạo câu này)</span>
        </div>
      ) : (
        <p style={{ fontSize: '0.79rem', color: 'var(--cs-error)', fontWeight: 550 }}>
          Lỗi: {item.error || 'Không tạo được câu thoại này'}
        </p>
      )}
    </div>
  );
}
