/**
 * ============================================================================
 * MODULE: components/BatchResultCard.jsx (Thẻ Kết Quả Hàng Loạt Gọn & Tạo Lại Từng Câu)
 * ĐÂY LÀ MODULE GÌ:
 *   Hiển thị từng câu thoại trong chế độ Hàng loạt với bố cục gọn gàng, chuyên nghiệp:
 *   - Trình phát Dark Ocean tích hợp ngay trên thẻ (không dùng thanh `<audio>` trắng chói).
 *   - Mini-Waveform chỉ xem, bấm nghe câu nào tự động chiếu Sóng & Phổ FFT của câu đó.
 *   - Nút "Tạo lại" cho phép kết xuất lại riêng 1 câu chưa ưng ý mà giữ nguyên các câu khác.
 * ============================================================================
 */

import { useEffect, useRef } from 'react';
import { BarChart2, Download, Clock, RotateCcw } from 'lucide-react';
import OceanAudioPlayer from './OceanAudioPlayer';

export default function BatchResultCard({
  index,
  item,
  isSelected,
  playTrigger = 0,
  isJobBusy = false,
  onSelectInspect,
  onProgressUpdate,
  onAudioEnded,
  onRetrySingle,
}) {
  const miniCanvasRef = useRef(null);

  useEffect(() => {
    const canvas = miniCanvasRef.current;
    const wf = item?.analysis?.waveform;
    if (!canvas || !wf?.length) return;

    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth || 180;
    const h = 26;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);

    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    const mid = h / 2;
    const step = w / wf.length;
    const barW = Math.max(1.1, step * 0.66);

    ctx.fillStyle = isSelected ? '#5eead4' : 'rgba(56, 189, 248, 0.78)';
    for (let i = 0; i < wf.length; i++) {
      const yTop = mid - Math.min(1, Math.abs(wf[i].max)) * (h * 0.46);
      const yBot = mid + Math.min(1, Math.abs(wf[i].min)) * (h * 0.46);
      ctx.fillRect(i * step, yTop, barW, Math.max(1.2, yBot - yTop));
    }
  }, [item, isSelected]);

  const m = item?.analysis?.metrics || item?.metrics;

  return (
    <div
      className={`batch-item-card fade-in-result ${isSelected ? 'selected' : ''} ${
        item.status === 'running' ? 'running' : ''
      }`}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
        <div
          onClick={() => item.status === 'completed' && item.url && onSelectInspect?.(item)}
          style={{
            fontSize: '0.83rem',
            color: '#f1f5f9',
            lineHeight: 1.4,
            flex: '1 1 210px',
            cursor: item.status === 'completed' ? 'pointer' : 'default',
          }}
          title={item.status === 'completed' ? 'Nhấn để xem chi tiết Sóng âm & Phổ tần số của câu này' : undefined}
        >
          <span className="mono" style={{ color: isSelected ? '#2dd4bf' : '#38bdf8', fontWeight: 700, marginRight: '0.35rem' }}>
            #{index + 1}
          </span>
          <span>{item.line}</span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexShrink: 0 }}>
          {m && item.status === 'completed' && (
            <span className="mono" style={{ fontSize: '0.69rem', color: 'var(--text-muted)', marginRight: '0.2rem' }}>
              {m.duration_sec}s {m.f0_mean_hz > 0 ? `• ${m.f0_mean_hz}Hz` : ''}
            </span>
          )}

          {(item.status === 'completed' || item.status === 'failed') && onRetrySingle && (
            <button
              type="button"
              onClick={() => onRetrySingle(index)}
              disabled={isJobBusy}
              className="btn-secondary"
              style={{ padding: '0.22rem 0.5rem', fontSize: '0.71rem' }}
              title="Tạo lại riêng câu này (giữ nguyên các câu khác)"
            >
              <RotateCcw size={12} color="#38bdf8" />
              <span>Tạo lại</span>
            </button>
          )}

          {item.status === 'completed' && item.url && (
            <>
              <button
                type="button"
                onClick={() => onSelectInspect(item)}
                className="btn-secondary"
                style={{
                  padding: '0.22rem 0.52rem',
                  fontSize: '0.71rem',
                  borderColor: isSelected ? 'rgba(45, 212, 191, 0.5)' : undefined,
                  color: isSelected ? '#5eead4' : undefined,
                }}
                title="Chiếu biểu đồ Sóng âm & Phổ FFT của câu này bên dưới"
              >
                <BarChart2 size={12} color={isSelected ? '#2dd4bf' : '#38bdf8'} />
                <span>{isSelected ? 'Đang xem phổ' : 'Phổ'}</span>
              </button>
              <a
                href={item.url}
                download={`Cau_${String(index + 1).padStart(2, '0')}.wav`}
                className="btn-secondary"
                style={{ padding: '0.22rem 0.48rem', fontSize: '0.71rem' }}
                title="Tải file WAV câu này"
              >
                <Download size={12} />
              </a>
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
              title="Dạng sóng thu nhỏ (Chỉ xem)"
            >
              <canvas ref={miniCanvasRef} className="view-only-canvas" style={{ height: '26px' }} />
            </div>
          )}
        </div>
      ) : item.status === 'running' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.38rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.76rem', color: '#7dd3fc' }}>
            <span className="mini-eq" style={{ color: '#38bdf8' }} aria-hidden="true">
              <span />
              <span />
              <span />
              <span />
            </span>
            <span>Đang tổng hợp sóng âm câu #{index + 1} trên máy chủ...</span>
          </div>
          <div className="skeleton-shimmer" style={{ height: '22px' }} />
        </div>
      ) : item.status === 'pending' ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.42rem', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
          <Clock size={13} />
          <span>Đang chờ tới lượt tổng hợp...</span>
        </div>
      ) : (
        <p style={{ fontSize: '0.78rem', color: '#fca5a5' }}>Lỗi: {item.error || 'Không tạo được câu thoại này'}</p>
      )}
    </div>
  );
}
