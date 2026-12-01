/**
 * ============================================================================
 * MODULE: components/BatchResultCard.jsx (Thẻ Kết quả & Sóng âm thu gọn cho Hàng loạt)
 * ĐÂY LÀ MODULE GÌ:
 *   Hiển thị từng câu thoại đã kết xuất trong chế độ Hàng loạt (Batch Mode):
 *   - Trình phát nghe thử nhanh + thông số cốt lõi (Thời lượng, F0 Hz, RMS dBFS).
 *   - Biểu đồ Mini-Waveform chỉ xem (`pointer-events: none`).
 *   - Nút "Phân tích Sóng/Phổ" để đẩy câu bất kỳ lên màn hình đồ thị lớn.
 *
 * HƯỚNG PHÁT TRIỂN TIẾP:
 *   - Thêm nút "Tạo lại câu này" (Re-generate single line) nếu muốn render lại 1 dòng lẻ.
 * ============================================================================
 */

import { useEffect, useRef } from 'react';
import { BarChart2, Download } from 'lucide-react';

export default function BatchResultCard({ index, item, isSelected, onSelectInspect }) {
  const miniCanvasRef = useRef(null);

  useEffect(() => {
    const canvas = miniCanvasRef.current;
    const wf = item?.analysis?.waveform;
    if (!canvas || !wf?.length) return;

    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth || 260;
    const h = 34;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);

    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    const mid = h / 2;
    const step = w / wf.length;
    const barW = Math.max(1.2, step * 0.65);

    ctx.fillStyle = isSelected ? '#22d3ee' : 'rgba(167, 139, 250, 0.78)';
    for (let i = 0; i < wf.length; i++) {
      const yTop = mid - Math.min(1, Math.abs(wf[i].max)) * (h * 0.46);
      const yBot = mid + Math.min(1, Math.abs(wf[i].min)) * (h * 0.46);
      ctx.fillRect(i * step, yTop, barW, Math.max(1.2, yBot - yTop));
    }
  }, [item, isSelected]);

  const m = item?.analysis?.metrics;

  return (
    <div
      style={{
        background: isSelected ? 'rgba(6, 182, 212, 0.08)' : 'rgba(10, 13, 22, 0.62)',
        border: `1px solid ${isSelected ? 'rgba(6, 182, 212, 0.45)' : 'var(--border-light)'}`,
        borderRadius: '12px',
        padding: '0.85rem 1rem',
        display: 'flex',
        flexDirection: 'column',
        gap: '0.55rem',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem' }}>
        <p style={{ fontSize: '0.86rem', color: '#f1f5f9', lineHeight: 1.45, flex: 1 }}>
          <strong style={{ color: '#a78bfa' }}>#{index + 1}.</strong> {item.line}
        </p>

        {item.success && (
          <div style={{ display: 'flex', gap: '0.4rem', flexShrink: 0 }}>
            <button
              type="button"
              onClick={() => onSelectInspect(item)}
              className="btn-secondary"
              style={{ padding: '0.28rem 0.6rem', fontSize: '0.74rem' }}
            >
              <BarChart2 size={13} color="#22d3ee" />
              <span>Xem Phổ</span>
            </button>
            <a
              href={item.url}
              download={`ChaosVoice_${index + 1}.wav`}
              className="btn-secondary"
              style={{ padding: '0.28rem 0.55rem', fontSize: '0.74rem' }}
              title="Tải file WAV câu này"
            >
              <Download size={13} />
            </a>
          </div>
        )}
      </div>

      {item.success ? (
        <>
          <canvas ref={miniCanvasRef} className="view-only-canvas" style={{ height: '34px' }} />
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
            <audio controls src={item.url} style={{ height: '32px', flex: 1, minWidth: '200px' }} />
            {m && (
              <div className="mono" style={{ fontSize: '0.72rem', color: 'var(--text-muted)', display: 'flex', gap: '0.65rem' }}>
                <span>{m.duration_sec}s</span>
                {m.f0_mean_hz > 0 && <span>F0:{m.f0_mean_hz}Hz</span>}
                <span>RMS:{m.rms_dbfs}dB</span>
              </div>
            )}
          </div>
        </>
      ) : (
        <p style={{ fontSize: '0.8rem', color: '#fda4af' }}>❌ {item.error || 'Lỗi khi tạo câu thoại này'}</p>
      )}
    </div>
  );
}

