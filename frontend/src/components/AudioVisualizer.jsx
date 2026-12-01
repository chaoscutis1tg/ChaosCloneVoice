/**
 * ============================================================================
 * MODULE: components/AudioVisualizer.jsx (Biểu đồ Dạng Sóng & Phổ Tần Số CHỈ XEM)
 * ĐÂY LÀ MODULE GÌ:
 *   Vẽ trực quan 2 biểu đồ kỹ thuật số độ phân giải cao bằng HTML5 Canvas (Retina DPI)
 *   ở chế độ CHỈ QUAN SÁT (`pointer-events: none` trên đồ thị - không cho chỉnh sửa):
 *   1. Biểu đồ Dạng sóng (Waveform Envelope): Biên độ [-1.0 .. +1.0] theo thời gian (s),
 *      có kim chỉ báo vị trí phát (Playhead) đồng bộ mượt với trình phát âm thanh.
 *   2. Biểu đồ Phổ tần số (Frequency Spectrum): Chuyển đổi linh hoạt giữa:
 *      - Đường cong Phổ biên độ - tần số FFT (`dBFS` theo `Hz`, đánh dấu F0 & Centroid).
 *      - Bản đồ nhiệt Ảnh phổ thời gian - tần số (Spectrogram Heatmap).
 *
 * HƯỚNG PHÁT TRIỂN TIẾP:
 *   - Có thể bổ sung chế độ phủ chồng 2 đường phổ (Overlay Giọng Mẫu vs Giọng Clone)
 *     trên cùng hệ trục Hz/dBFS nếu muốn nghiên cứu độ khớp âm sắc.
 * ============================================================================
 */

import { useEffect, useRef, useState } from 'react';
import { Activity, BarChart3, Eye } from 'lucide-react';

function magmaColor(normVal) {
  const t = Math.max(0, Math.min(1, normVal));
  // Bảng màu nhiệt khoa học Tím Đậm -> Đỏ Hồng -> Vàng Sáng
  if (t < 0.33) {
    const k = t / 0.33;
    return [Math.round(12 + 95 * k), Math.round(10 + 18 * k), Math.round(38 + 95 * k)];
  }
  if (t < 0.68) {
    const k = (t - 0.33) / 0.35;
    return [Math.round(107 + 125 * k), Math.round(28 + 52 * k), Math.round(133 - 35 * k)];
  }
  const k = (t - 0.68) / 0.32;
  return [Math.round(232 + 23 * k), Math.round(80 + 155 * k), Math.round(98 + 80 * k)];
}

export default function AudioVisualizer({ analysisData, playProgress = 0 }) {
  const waveformCanvasRef = useRef(null);
  const spectrumCanvasRef = useRef(null);
  const [spectrumMode, setSpectrumMode] = useState('fft'); // 'fft' | 'spectrogram'

  // Vẽ Biểu đồ Dạng sóng (Waveform) + Kim thời gian thực (View-only)
  useEffect(() => {
    const canvas = waveformCanvasRef.current;
    if (!canvas || !analysisData?.waveform?.length) return;

    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth || 640;
    const height = 148;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);

    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    const padLeft = 38;
    const padRight = 12;
    const padTop = 12;
    const padBottom = 22;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;
    const midY = padTop + plotH / 2;

    // Lưới ngang biên độ (+1.0, +0.5, 0.0, -0.5, -1.0)
    ctx.font = '10px JetBrains Mono, monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';

    const levels = [
      { v: 1.0, label: '+1.0' },
      { v: 0.5, label: '+0.5' },
      { v: 0.0, label: ' 0.0' },
      { v: -0.5, label: '-0.5' },
      { v: -1.0, label: '-1.0' },
    ];

    levels.forEach(({ v, label }) => {
      const y = midY - v * (plotH / 2);
      ctx.strokeStyle = v === 0 ? 'rgba(148, 163, 184, 0.28)' : 'rgba(148, 163, 184, 0.10)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(padLeft + plotW, y);
      ctx.stroke();

      ctx.fillStyle = 'rgba(148, 163, 184, 0.72)';
      ctx.fillText(label, padLeft - 6, y);
    });

    // Vẽ các cột dạng sóng âm đối xứng
    const wf = analysisData.waveform;
    const barStep = plotW / wf.length;
    const barW = Math.max(1.4, barStep * 0.68);

    const gradPlayed = ctx.createLinearGradient(0, padTop, 0, padTop + plotH);
    gradPlayed.addColorStop(0, '#67e8f9');
    gradPlayed.addColorStop(0.5, '#a78bfa');
    gradPlayed.addColorStop(1, '#67e8f9');

    const gradUnplayed = ctx.createLinearGradient(0, padTop, 0, padTop + plotH);
    gradUnplayed.addColorStop(0, 'rgba(139, 92, 246, 0.85)');
    gradUnplayed.addColorStop(0.5, 'rgba(244, 63, 94, 0.75)');
    gradUnplayed.addColorStop(1, 'rgba(139, 92, 246, 0.85)');

    for (let i = 0; i < wf.length; i++) {
      const x = padLeft + i * barStep;
      const ratio = i / wf.length;
      const yTop = midY - Math.min(1, Math.abs(wf[i].max)) * (plotH / 2);
      const yBot = midY + Math.min(1, Math.abs(wf[i].min)) * (plotH / 2);
      const h = Math.max(1.5, yBot - yTop);

      ctx.fillStyle = playProgress > 0 && ratio <= playProgress ? gradPlayed : gradUnplayed;
      ctx.fillRect(x, yTop, barW, h);
    }

    // Vạch thời gian thực khi đang nghe (Playhead)
    if (playProgress > 0 && playProgress <= 1) {
      const px = padLeft + playProgress * plotW;
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(px, padTop);
      ctx.lineTo(px, padTop + plotH);
      ctx.stroke();
    }

    // Nhãn trục thời gian (giây)
    const dur = analysisData.metrics?.duration_sec || 0;
    ctx.fillStyle = 'rgba(148, 163, 184, 0.75)';
    ctx.textBaseline = 'top';
    const ticks = 5;
    for (let t = 0; t <= ticks; t++) {
      const frac = t / ticks;
      const x = padLeft + frac * plotW;
      ctx.textAlign = t === 0 ? 'left' : t === ticks ? 'right' : 'center';
      ctx.fillText(`${(dur * frac).toFixed(2)}s`, x, padTop + plotH + 6);
    }
  }, [analysisData, playProgress]);

  // Vẽ Biểu đồ Phổ tần số FFT hoặc Ảnh phổ nhiệt Spectrogram (View-only)
  useEffect(() => {
    const canvas = spectrumCanvasRef.current;
    if (!canvas || !analysisData) return;

    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth || 640;
    const height = 172;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);

    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    const padLeft = 42;
    const padRight = 14;
    const padTop = 12;
    const padBottom = 24;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;
    const nyquist = analysisData.nyquistHz || 12000;

    if (spectrumMode === 'fft' && analysisData.spectrum?.length) {
      const minDb = -85;
      const maxDb = 0;
      const dbToY = (db) => {
        const clamped = Math.max(minDb, Math.min(maxDb, db));
        return padTop + ((maxDb - clamped) / (maxDb - minDb)) * plotH;
      };

      // Lưới ngang dBFS
      ctx.font = '10px JetBrains Mono, monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      [0, -20, -40, -60, -80].forEach((db) => {
        const y = dbToY(db);
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.11)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padLeft, y);
        ctx.lineTo(padLeft + plotW, y);
        ctx.stroke();

        ctx.fillStyle = 'rgba(148, 163, 184, 0.72)';
        ctx.fillText(`${db}dB`, padLeft - 6, y);
      });

      // Lưới dọc tần số Hz
      const freqTicks = [500, 2000, 4000, 6000, 8000, 10000, 12000].filter((f) => f <= nyquist);
      ctx.textBaseline = 'top';
      freqTicks.forEach((f) => {
        const x = padLeft + (f / nyquist) * plotW;
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
        ctx.beginPath();
        ctx.moveTo(x, padTop);
        ctx.lineTo(x, padTop + plotH);
        ctx.stroke();

        ctx.fillStyle = 'rgba(148, 163, 184, 0.75)';
        ctx.textAlign = f >= nyquist * 0.95 ? 'right' : 'center';
        ctx.fillText(f >= 1000 ? `${f / 1000}kHz` : `${f}Hz`, x, padTop + plotH + 6);
      });

      const spec = analysisData.spectrum;

      // Đường đỉnh phổ (Peak Hold - nét đứt mảnh)
      ctx.strokeStyle = 'rgba(244, 63, 94, 0.50)';
      ctx.lineWidth = 1.1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      spec.forEach((pt, idx) => {
        const x = padLeft + (pt.freqHz / nyquist) * plotW;
        const y = dbToY(pt.peakDb);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.setLineDash([]);

      // Tô vùng phổ trung bình (Average Spectrum Area)
      const areaGrad = ctx.createLinearGradient(0, padTop, 0, padTop + plotH);
      areaGrad.addColorStop(0, 'rgba(6, 182, 212, 0.48)');
      areaGrad.addColorStop(0.55, 'rgba(139, 92, 246, 0.25)');
      areaGrad.addColorStop(1, 'rgba(139, 92, 246, 0.02)');

      ctx.beginPath();
      spec.forEach((pt, idx) => {
        const x = padLeft + (pt.freqHz / nyquist) * plotW;
        const y = dbToY(pt.meanDb);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.lineTo(padLeft + (spec[spec.length - 1].freqHz / nyquist) * plotW, padTop + plotH);
      ctx.lineTo(padLeft + (spec[0].freqHz / nyquist) * plotW, padTop + plotH);
      ctx.closePath();
      ctx.fillStyle = areaGrad;
      ctx.fill();

      // Đường viền chính của phổ trung bình
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      spec.forEach((pt, idx) => {
        const x = padLeft + (pt.freqHz / nyquist) * plotW;
        const y = dbToY(pt.meanDb);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();

      // Đánh dấu vạch Trọng tâm phổ (Centroid Hz) nếu có
      const centroid = analysisData.metrics?.spectral_centroid_hz || 0;
      if (centroid > 0 && centroid < nyquist) {
        const cx = padLeft + (centroid / nyquist) * plotW;
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.75)';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([4, 2]);
        ctx.beginPath();
        ctx.moveTo(cx, padTop);
        ctx.lineTo(cx, padTop + plotH);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = '#fde047';
        ctx.textAlign = cx > padLeft + plotW - 90 ? 'right' : 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(`Trọng tâm: ${centroid}Hz`, cx + (cx > padLeft + plotW - 90 ? -4 : 4), padTop + 2);
      }
    } else if (analysisData.spectrogram?.length) {
      // Vẽ Bản đồ nhiệt Ảnh phổ (Spectrogram Time x Frequency)
      const sg = analysisData.spectrogram;
      const nCols = sg.length;
      const nBands = sg[0].length;
      const cellW = Math.ceil(plotW / nCols) + 0.5;
      const cellH = Math.ceil(plotH / nBands) + 0.5;

      for (let c = 0; c < nCols; c++) {
        const x = padLeft + (c / nCols) * plotW;
        const col = sg[c];
        for (let b = 0; b < nBands; b++) {
          const y = padTop + plotH - ((b + 1) / nBands) * plotH;
          const [r, g, bl] = magmaColor(col[b]);
          ctx.fillStyle = `rgb(${r},${g},${bl})`;
          ctx.fillRect(x, y, cellW, cellH);
        }
      }

      // Nhãn trục tung Hz (theo thang phi tuyến 1.35 khớp lúc trích xuất)
      ctx.font = '10px JetBrains Mono, monospace';
      ctx.fillStyle = 'rgba(148, 163, 184, 0.78)';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      [0, 0.25, 0.5, 0.75, 1.0].forEach((bRatio) => {
        const freq = Math.round(Math.pow(bRatio, 1.35) * nyquist);
        const y = padTop + plotH - bRatio * plotH;
        ctx.fillText(freq >= 1000 ? `${(freq / 1000).toFixed(1)}k` : `${freq}Hz`, padLeft - 5, y);
      });

      // Nhãn trục hoành thời gian
      const dur = analysisData.metrics?.duration_sec || 0;
      ctx.textBaseline = 'top';
      for (let t = 0; t <= 4; t++) {
        const frac = t / 4;
        const x = padLeft + frac * plotW;
        ctx.textAlign = t === 0 ? 'left' : t === 4 ? 'right' : 'center';
        ctx.fillText(`${(dur * frac).toFixed(2)}s`, x, padTop + plotH + 6);
      }
    }
  }, [analysisData, spectrumMode]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
      {/* Khung 1: Biểu đồ Dạng sóng âm (Waveform) */}
      <div className="chart-box">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.45rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.82rem', fontWeight: 600 }}>
            <Activity size={15} color="#a78bfa" />
            <span>Biểu đồ Dạng sóng (Waveform — Biên độ theo Thời gian)</span>
          </div>
          <span className="readonly-badge">
            <Eye size={11} />
            <span>Chỉ xem</span>
          </span>
        </div>
        <canvas ref={waveformCanvasRef} className="view-only-canvas" style={{ height: '148px' }} />
      </div>

      {/* Khung 2: Biểu đồ Phổ tần số (FFT Spectrum / Spectrogram) */}
      <div className="chart-box">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '0.5rem',
            marginBottom: '0.45rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.82rem', fontWeight: 600 }}>
            <BarChart3 size={15} color="#22d3ee" />
            <span>
              {spectrumMode === 'fft'
                ? 'Phổ Tần số Giọng nói (FFT — Cường độ dBFS / Tần số Hz)'
                : 'Ảnh Phổ Thời gian – Tần số (Spectrogram Heatmap)'}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <div className="segmented-tabs">
              <button
                type="button"
                className={`segmented-btn ${spectrumMode === 'fft' ? 'active' : ''}`}
                onClick={() => setSpectrumMode('fft')}
              >
                Phổ FFT (Hz)
              </button>
              <button
                type="button"
                className={`segmented-btn ${spectrumMode === 'spectrogram' ? 'active' : ''}`}
                onClick={() => setSpectrumMode('spectrogram')}
              >
                Ảnh phổ nhiệt
              </button>
            </div>
            <span className="readonly-badge">
              <Eye size={11} />
              <span>Chỉ xem</span>
            </span>
          </div>
        </div>
        <canvas ref={spectrumCanvasRef} className="view-only-canvas" style={{ height: '172px' }} />
      </div>
    </div>
  );
}

