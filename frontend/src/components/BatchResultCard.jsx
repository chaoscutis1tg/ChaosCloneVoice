/**
 * ============================================================================
 * MODULE: components/BatchResultCard.jsx (Thẻ Kết quả & Sóng âm thu gọn cho Hàng loạt)
 * ĐÂY LÀ MODULE GÌ:
 *   Hiển thị từng câu thoại trong chế độ Hàng loạt kèm Mini-Waveform chỉ xem,
 *   trạng thái đang chờ/đang chạy/hoàn tất và nút chiếu lên màn hình phân tích lớn.
 * ============================================================================
 */

import { useEffect, useRef } from 'react';
import { BarChart2, Download, Loader2, Clock } from 'lucide-react';

export default function BatchResultCard({ index, item, isSelected, onSelectInspect }) {
  const miniCanvasRef = useRef(null);

  useEffect(() => {
    const canvas = miniCanvasRef.current;
    const wf = item?.analysis?.waveform;
    if (!canvas || !wf?.length) return;

    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth || 260;
    const h = 32;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);

    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    const mid = h / 2;
    const step = w / wf.length;
    const barW = Math.max(1.2, step * 0.65);

    ctx.fillStyle = isSelected ? '#5eead4' : 'rgba(56, 189, 248, 0.82)';
    for (let i = 0; i < wf.length; i++) {
      const yTop = mid - Math.min(1, Math.abs(wf[i].max)) * (h * 0.46);
      const yBot = mid + Math.min(1, Math.abs(wf[i].min)) * (h * 0.46);
      ctx.fillRect(i * step, yTop, barW, Math.max(1.2, yBot - yTop));
    }
  }, [item, isSelected]);

  const m = item?.analysis?.metrics || item?.metrics;

  return (
    <div
      style={{
        background: isSelected ? 'rgba(14, 165, 233, 0.12)' : 'rgba(10, 18, 30, 0.72)',
        border: `1px solid ${isSelected ? 'rgba(56, 189, 248, 0.48)' : 'var(--border-light)'}`,
        borderRadius: '11px',
        padding: '0.75rem 0.95rem',
        display: 'flex',
        flexDirection: 'column',
        gap: '0.5rem',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem' }}>
        <p style={{ fontSize: '0.84rem', color: '#f1f5f9', lineHeight: 1.45, flex: 1 }}>
          <strong style={{ color: '#38bdf8' }}>#{index + 1}.</strong> {item.line}
        </p>

        {item.status === 'completed' && item.url && (
          <div style={{ display: 'flex', gap: '0.38rem', flexShrink: 0 }}>
            <button
              type="button"
              onClick={() => onSelectInspect(item)}
              className="btn-secondary"
              style={{ padding: '0.26rem 0.58rem', fontSize: '0.73rem' }}
            >
              <BarChart2 size={13} color="#38bdf8" />
              <span>Xem Phổ</span>
            </button>
            <a
              href={item.url}
              download={`ChaosVoice_${index + 1}.wav`}
              className="btn-secondary"
              style={{ padding: '0.26rem 0.52rem', fontSize: '0.73rem' }}
              title="Tải file WAV câu này"
            >
              <Download size={13} />
            </a>
          </div>
        )}
      </div>

      {item.status === 'completed' && item.url ? (
        <>
          {item.analysis?.waveform && (
            <canvas ref={miniCanvasRef} className="view-only-canvas" style={{ height: '32px' }} />
          )}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
            <audio controls src={item.url} style={{ height: '32px', flex: 1, minWidth: '200px' }} />
            {m && (
              <div className="mono" style={{ fontSize: '0.71rem', color: 'var(--text-muted)', display: 'flex', gap: '0.6rem' }}>
                <span>{m.duration_sec}s</span>
                {m.f0_mean_hz > 0 && <span>F0:{m.f0_mean_hz}Hz</span>}
                <span>RMS:{m.rms_dbfs}dB</span>
              </div>
            )}
          </div>
        </>
      ) : item.status === 'running' ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.78rem', color: '#7dd3fc' }}>
          <Loader2 size={14} className="loader" />
          <span>Đang tổng hợp câu thoại này trên máy chủ...</span>
        </div>
      ) : item.status === 'pending' ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
          <Clock size={14} />
          <span>Đang nằm trong hàng đợi xử lý...</span>
        </div>
      ) : (
        <p style={{ fontSize: '0.79rem', color: '#fca5a5' }}>❌ {item.error || 'Lỗi khi tạo câu thoại này'}</p>
      )}
    </div>
  );
}
