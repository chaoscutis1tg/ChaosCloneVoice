/**
 * ============================================================================
 * MODULE: components/AudioVisualizer.jsx (Biểu đồ Dạng Sóng & Phổ Tần Số CHỈ XEM)
 * ĐÂY LÀ MODULE GÌ:
 *   Vẽ trực quan 2 biểu đồ kỹ thuật số độ nét cao (Retina DPI + ResizeObserver)
 *   tông Xanh Biển Nhẹ ở chế độ CHỈ QUAN SÁT (`pointer-events: none`):
 *   1. Biểu đồ Dạng sóng (Waveform Envelope): Biên độ [-1.0 .. +1.0] theo thời gian (s).
 *   2. Biểu đồ Phổ tần số (Frequency Spectrum): Phổ FFT (dBFS/Hz) & Ảnh phổ Ocean Heatmap.
 * ============================================================================
 */

import { useEffect, useRef, useState } from 'react';
import { Activity, BarChart3, Eye } from 'lucide-react';

function oceanSpectrogramColor(normVal) {
  const t = Math.max(0, Math.min(1, normVal));
  // Thang màu Đại dương khoa học: Xanh Đêm -> Xanh Biển -> Lam Sáng -> Ngọc Bích -> Trắng Băng
  if (t < 0.30) {
    const k = t / 0.30;
    return [Math.round(7 + 5 * k), Math.round(15 + 55 * k), Math.round(28 + 88 * k)];
  }
  if (t < 0.62) {
    const k = (t - 0.30) / 0.32;
    return [Math.round(12 + 28 * k), Math.round(70 + 108 * k), Math.round(116 + 118 * k)];
  }
  if (t < 0.86) {
    const k = (t - 0.62) / 0.24;
    return [Math.round(40 + 65 * k), Math.round(178 + 56 * k), Math.round(234 - 12 * k)];
  }
  const k = (t - 0.86) / 0.14;
  return [Math.round(105 + 135 * k), Math.round(234 + 16 * k), Math.round(222 + 30 * k)];
}

export default function AudioVisualizer({ analysisData, playProgress = 0 }) {
  const containerRef = useRef(null);
  const waveformCanvasRef = useRef(null);
  const spectrumCanvasRef = useRef(null);
  const [spectrumMode, setSpectrumMode] = useState('fft');
  const [canvasWidth, setCanvasWidth] = useState(0);

  // Tự động cập nhật kích thước sắc nét khi người dùng thu phóng cửa sổ trình duyệt
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setCanvasWidth(Math.floor(entry.contentRect.width));
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Vẽ Biểu đồ Dạng sóng âm (Waveform)
  useEffect(() => {
    const canvas = waveformCanvasRef.current;
    if (!canvas || !analysisData?.waveform?.length) return;

    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth || 640;
    const isCompact = width < 440;
    const height = isCompact ? 124 : 142;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);

    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    const padLeft = 38;
    const padRight = 12;
    const padTop = 10;
    const padBottom = 22;
    const plotW = Math.max(40, width - padLeft - padRight);
    const plotH = height - padTop - padBottom;
    const midY = padTop + plotH / 2;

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
      ctx.strokeStyle = v === 0 ? 'rgba(125, 211, 252, 0.25)' : 'rgba(148, 163, 184, 0.10)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(padLeft + plotW, y);
      ctx.stroke();

      ctx.fillStyle = 'rgba(148, 163, 184, 0.76)';
      ctx.fillText(label, padLeft - 6, y);
    });

    const wf = analysisData.waveform;
    const barStep = plotW / wf.length;
    const barW = Math.max(1.4, barStep * 0.68);

    const gradPlayed = ctx.createLinearGradient(0, padTop, 0, padTop + plotH);
    gradPlayed.addColorStop(0, '#bae6fd');
    gradPlayed.addColorStop(0.5, '#5eead4');
    gradPlayed.addColorStop(1, '#bae6fd');

    const gradUnplayed = ctx.createLinearGradient(0, padTop, 0, padTop + plotH);
    gradUnplayed.addColorStop(0, 'rgba(56, 189, 248, 0.88)');
    gradUnplayed.addColorStop(0.5, 'rgba(14, 165, 233, 0.72)');
    gradUnplayed.addColorStop(1, 'rgba(45, 212, 191, 0.85)');

    for (let i = 0; i < wf.length; i++) {
      const x = padLeft + i * barStep;
      const ratio = i / wf.length;
      const yTop = midY - Math.min(1, Math.abs(wf[i].max)) * (plotH / 2);
      const yBot = midY + Math.min(1, Math.abs(wf[i].min)) * (plotH / 2);
      const h = Math.max(1.5, yBot - yTop);

      ctx.fillStyle = playProgress > 0 && ratio <= playProgress ? gradPlayed : gradUnplayed;
      ctx.fillRect(x, yTop, barW, h);
    }

    if (playProgress > 0 && playProgress <= 1) {
      const px = padLeft + playProgress * plotW;
      ctx.strokeStyle = '#f0f9ff';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(px, padTop);
      ctx.lineTo(px, padTop + plotH);
      ctx.stroke();
    }

    const dur = analysisData.metrics?.duration_sec || 0;
    ctx.fillStyle = 'rgba(148, 163, 184, 0.78)';
    ctx.textBaseline = 'top';
    const ticks = isCompact ? 3 : 5;
    for (let t = 0; t <= ticks; t++) {
      const frac = t / ticks;
      const x = padLeft + frac * plotW;
      ctx.textAlign = t === 0 ? 'left' : t === ticks ? 'right' : 'center';
      ctx.fillText(`${(dur * frac).toFixed(2)}s`, x, padTop + plotH + 6);
    }
  }, [analysisData, playProgress, canvasWidth]);

  // Vẽ Biểu đồ Phổ tần số FFT / Ảnh phổ Spectrogram
  useEffect(() => {
    const canvas = spectrumCanvasRef.current;
    if (!canvas || !analysisData) return;

    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth || 640;
    const isCompact = width < 440;
    const height = isCompact ? 148 : 165;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);

    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    const padLeft = 42;
    const padRight = 14;
    const padTop = 10;
    const padBottom = 22;
    const plotW = Math.max(40, width - padLeft - padRight);
    const plotH = height - padTop - padBottom;
    const nyquist = analysisData.nyquistHz || 12000;

    if (spectrumMode === 'fft' && analysisData.spectrum?.length) {
      const minDb = -85;
      const maxDb = 0;
      const dbToY = (db) => {
        const clamped = Math.max(minDb, Math.min(maxDb, db));
        return padTop + ((maxDb - clamped) / (maxDb - minDb)) * plotH;
      };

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

        ctx.fillStyle = 'rgba(148, 163, 184, 0.75)';
        ctx.fillText(`${db}dB`, padLeft - 6, y);
      });

      const freqTicks = (isCompact ? [1000, 4000, 8000, 12000] : [500, 2000, 4000, 6000, 8000, 10000, 12000]).filter(
        (f) => f <= nyquist
      );
      ctx.textBaseline = 'top';
      freqTicks.forEach((f) => {
        const x = padLeft + (f / nyquist) * plotW;
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
        ctx.beginPath();
        ctx.moveTo(x, padTop);
        ctx.lineTo(x, padTop + plotH);
        ctx.stroke();

        ctx.fillStyle = 'rgba(148, 163, 184, 0.78)';
        ctx.textAlign = f >= nyquist * 0.95 ? 'right' : 'center';
        ctx.fillText(f >= 1000 ? `${f / 1000}kHz` : `${f}Hz`, x, padTop + plotH + 5);
      });

      const spec = analysisData.spectrum;

      // Đường bao đỉnh phổ (Peak Hold)
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.42)';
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

      // Vùng năng lượng phổ trung bình (Xanh Biển Nhẹ)
      const areaGrad = ctx.createLinearGradient(0, padTop, 0, padTop + plotH);
      areaGrad.addColorStop(0, 'rgba(56, 189, 248, 0.44)');
      areaGrad.addColorStop(0.55, 'rgba(14, 165, 233, 0.18)');
      areaGrad.addColorStop(1, 'rgba(14, 165, 233, 0.02)');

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

      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      spec.forEach((pt, idx) => {
        const x = padLeft + (pt.freqHz / nyquist) * plotW;
        const y = dbToY(pt.meanDb);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();

      const centroid = analysisData.metrics?.spectral_centroid_hz || 0;
      if (centroid > 0 && centroid < nyquist) {
        const cx = padLeft + (centroid / nyquist) * plotW;
        ctx.strokeStyle = 'rgba(45, 212, 191, 0.80)';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([4, 2]);
        ctx.beginPath();
        ctx.moveTo(cx, padTop);
        ctx.lineTo(cx, padTop + plotH);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = '#5eead4';
        ctx.textAlign = cx > padLeft + plotW - 95 ? 'right' : 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(`Trọng tâm: ${centroid}Hz`, cx + (cx > padLeft + plotW - 95 ? -4 : 4), padTop + 2);
      }
    } else if (analysisData.spectrogram?.length) {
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
          const [r, g, bl] = oceanSpectrogramColor(col[b]);
          ctx.fillStyle = `rgb(${r},${g},${bl})`;
          ctx.fillRect(x, y, cellW, cellH);
        }
      }

      ctx.font = '10px JetBrains Mono, monospace';
      ctx.fillStyle = 'rgba(148, 163, 184, 0.80)';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      [0, 0.25, 0.5, 0.75, 1.0].forEach((bRatio) => {
        const freq = Math.round(Math.pow(bRatio, 1.35) * nyquist);
        const y = padTop + plotH - bRatio * plotH;
        ctx.fillText(freq >= 1000 ? `${(freq / 1000).toFixed(1)}k` : `${freq}Hz`, padLeft - 5, y);
      });

      const dur = analysisData.metrics?.duration_sec || 0;
      ctx.textBaseline = 'top';
      for (let t = 0; t <= 4; t++) {
        const frac = t / 4;
        const x = padLeft + frac * plotW;
        ctx.textAlign = t === 0 ? 'left' : t === 4 ? 'right' : 'center';
        ctx.fillText(`${(dur * frac).toFixed(2)}s`, x, padTop + plotH + 5);
      }
    }
  }, [analysisData, spectrumMode, canvasWidth]);

  const isMobileCanvas = canvasWidth > 0 && canvasWidth < 440;

  return (
    <div ref={containerRef} style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
      <div className="chart-box">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.45rem', marginBottom: '0.4rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.8rem', fontWeight: 600 }}>
            <Activity size={15} color="#38bdf8" style={{ flexShrink: 0 }} />
            <span>Biểu đồ Dạng sóng (Waveform — Biên độ / Thời gian)</span>
          </div>
          <span className="readonly-badge">
            <Eye size={11} />
            <span>Chỉ xem</span>
          </span>
        </div>
        <canvas
          ref={waveformCanvasRef}
          className="view-only-canvas"
          style={{ height: isMobileCanvas ? '124px' : '142px' }}
        />
      </div>

      <div className="chart-box">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '0.5rem',
            marginBottom: '0.4rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.8rem', fontWeight: 600 }}>
            <BarChart3 size={15} color="#2dd4bf" style={{ flexShrink: 0 }} />
            <span>
              {spectrumMode === 'fft'
                ? 'Phổ Tần số Giọng nói (FFT — dBFS / Hz)'
                : 'Ảnh Phổ Thời gian – Tần số (Ocean Spectrogram)'}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.45rem' }}>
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
        <canvas
          ref={spectrumCanvasRef}
          className="view-only-canvas"
          style={{ height: isMobileCanvas ? '148px' : '165px' }}
        />
      </div>
    </div>
  );
}
