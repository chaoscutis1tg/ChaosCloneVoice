/**
 * ============================================================================
 * MODULE: components/AudioVisualizer.jsx
 * Biểu đồ Dạng Sóng & Phổ Tần Số FFT / Spectrogram Tự Động Đổi Màu Sáng/Tối
 * ============================================================================
 */

import { useEffect, useRef, useState } from 'react';
import { Eye } from 'lucide-react';
import { ChaoIcon } from './brand';
import { useChaoTheme } from '../utils/theme';

function pastelSpectrogramColor(normVal, isDark) {
  const t = Math.max(0, Math.min(1, normVal));
  if (isDark) {
    if (t < 0.30) {
      const k = t / 0.30;
      return [Math.round(18 + 18 * k), Math.round(26 + 52 * k), Math.round(41 + 78 * k)];
    }
    if (t < 0.65) {
      const k = (t - 0.30) / 0.35;
      return [Math.round(36 + 71 * k), Math.round(78 + 106 * k), Math.round(119 + 101 * k)];
    }
    if (t < 0.88) {
      const k = (t - 0.65) / 0.23;
      return [Math.round(107 + 61 * k), Math.round(184 + 46 * k), Math.round(220 - 13 * k)];
    }
    const k = (t - 0.88) / 0.12;
    return [Math.round(168 + 76 * k), Math.round(230 + 18 * k), Math.round(207 + 43 * k)];
  }

  // Light Mode: Ice Pearl (#F1F6FA) -> Pastel Ocean (#8ECAE6) -> Ocean (#3A8BB5) -> Slate Navy (#2B3A55)
  if (t < 0.28) {
    const k = t / 0.28;
    return [Math.round(241 - 46 * k), Math.round(246 - 20 * k), Math.round(250 - 8 * k)];
  }
  if (t < 0.62) {
    const k = (t - 0.28) / 0.34;
    return [Math.round(195 - 88 * k), Math.round(226 - 42 * k), Math.round(242 - 22 * k)];
  }
  if (t < 0.86) {
    const k = (t - 0.62) / 0.24;
    return [Math.round(107 - 49 * k), Math.round(184 - 45 * k), Math.round(220 - 39 * k)];
  }
  const k = (t - 0.86) / 0.14;
  return [Math.round(58 - 15 * k), Math.round(139 - 81 * k), Math.round(181 - 96 * k)];
}

export default function AudioVisualizer({ analysisData, playProgress = 0 }) {
  const { isDark } = useChaoTheme();
  const containerRef = useRef(null);
  const waveformCanvasRef = useRef(null);
  const spectrumCanvasRef = useRef(null);
  const [spectrumMode, setSpectrumMode] = useState('fft');
  const [canvasWidth, setCanvasWidth] = useState(0);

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

    const labelColor = isDark ? 'rgba(169, 188, 212, 0.85)' : 'rgba(91, 110, 138, 0.88)';
    const gridColor = isDark ? 'rgba(142, 202, 230, 0.10)' : 'rgba(43, 58, 85, 0.08)';
    const zeroColor = isDark ? 'rgba(142, 202, 230, 0.30)' : 'rgba(107, 184, 220, 0.45)';

    ctx.font = '10px Cascadia Mono, Consolas, monospace';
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
      ctx.strokeStyle = v === 0 ? zeroColor : gridColor;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(padLeft + plotW, y);
      ctx.stroke();

      ctx.fillStyle = labelColor;
      ctx.fillText(label, padLeft - 6, y);
    });

    const wf = analysisData.waveform;
    const barStep = plotW / wf.length;
    const barW = Math.max(1.4, barStep * 0.68);

    const gradPlayed = ctx.createLinearGradient(0, padTop, 0, padTop + plotH);
    if (isDark) {
      gradPlayed.addColorStop(0, '#F4B8A8');
      gradPlayed.addColorStop(0.5, '#A8E6CF');
      gradPlayed.addColorStop(1, '#F4B8A8');
    } else {
      gradPlayed.addColorStop(0, '#2B3A55');
      gradPlayed.addColorStop(0.5, '#1F628A');
      gradPlayed.addColorStop(1, '#2B3A55');
    }

    const gradUnplayed = ctx.createLinearGradient(0, padTop, 0, padTop + plotH);
    if (isDark) {
      gradUnplayed.addColorStop(0, 'rgba(142, 202, 230, 0.90)');
      gradUnplayed.addColorStop(0.5, 'rgba(107, 184, 220, 0.72)');
      gradUnplayed.addColorStop(1, 'rgba(168, 216, 234, 0.88)');
    } else {
      gradUnplayed.addColorStop(0, '#5BA7CE');
      gradUnplayed.addColorStop(0.5, '#8ECAE6');
      gradUnplayed.addColorStop(1, '#5BA7CE');
    }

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
      ctx.strokeStyle = isDark ? '#F2F5FA' : '#2B3A55';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(px, padTop);
      ctx.lineTo(px, padTop + plotH);
      ctx.stroke();
    }

    const dur = analysisData.metrics?.duration_sec || 0;
    ctx.fillStyle = labelColor;
    ctx.textBaseline = 'top';
    const ticks = isCompact ? 3 : 5;
    for (let t = 0; t <= ticks; t++) {
      const frac = t / ticks;
      const x = padLeft + frac * plotW;
      ctx.textAlign = t === 0 ? 'left' : t === ticks ? 'right' : 'center';
      ctx.fillText(`${(dur * frac).toFixed(2)}s`, x, padTop + plotH + 6);
    }
  }, [analysisData, playProgress, canvasWidth, isDark]);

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

    const labelColor = isDark ? 'rgba(169, 188, 212, 0.85)' : 'rgba(91, 110, 138, 0.88)';
    const gridColor = isDark ? 'rgba(142, 202, 230, 0.10)' : 'rgba(43, 58, 85, 0.08)';

    if (spectrumMode === 'fft' && analysisData.spectrum?.length) {
      const minDb = -85;
      const maxDb = 0;
      const dbToY = (db) => {
        const clamped = Math.max(minDb, Math.min(maxDb, db));
        return padTop + ((maxDb - clamped) / (maxDb - minDb)) * plotH;
      };

      ctx.font = '10px Cascadia Mono, Consolas, monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      [0, -20, -40, -60, -80].forEach((db) => {
        const y = dbToY(db);
        ctx.strokeStyle = gridColor;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padLeft, y);
        ctx.lineTo(padLeft + plotW, y);
        ctx.stroke();

        ctx.fillStyle = labelColor;
        ctx.fillText(`${db}dB`, padLeft - 6, y);
      });

      const freqTicks = (isCompact ? [1000, 4000, 8000, 12000] : [500, 2000, 4000, 6000, 8000, 10000, 12000]).filter(
        (f) => f <= nyquist
      );
      ctx.textBaseline = 'top';
      freqTicks.forEach((f) => {
        const x = padLeft + (f / nyquist) * plotW;
        ctx.strokeStyle = gridColor;
        ctx.beginPath();
        ctx.moveTo(x, padTop);
        ctx.lineTo(x, padTop + plotH);
        ctx.stroke();

        ctx.fillStyle = labelColor;
        ctx.textAlign = f >= nyquist * 0.95 ? 'right' : 'center';
        ctx.fillText(f >= 1000 ? `${f / 1000}kHz` : `${f}Hz`, x, padTop + plotH + 5);
      });

      const spec = analysisData.spectrum;

      ctx.strokeStyle = isDark ? 'rgba(142, 202, 230, 0.42)' : 'rgba(58, 139, 181, 0.38)';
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

      const areaGrad = ctx.createLinearGradient(0, padTop, 0, padTop + plotH);
      if (isDark) {
        areaGrad.addColorStop(0, 'rgba(142, 202, 230, 0.42)');
        areaGrad.addColorStop(0.55, 'rgba(107, 184, 220, 0.16)');
        areaGrad.addColorStop(1, 'rgba(107, 184, 220, 0.02)');
      } else {
        areaGrad.addColorStop(0, 'rgba(107, 184, 220, 0.45)');
        areaGrad.addColorStop(0.6, 'rgba(142, 202, 230, 0.20)');
        areaGrad.addColorStop(1, 'rgba(142, 202, 230, 0.03)');
      }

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

      ctx.strokeStyle = isDark ? '#8ECAE6' : '#2C7BA3';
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
        ctx.strokeStyle = isDark ? '#A8E6CF' : '#2A7D5F';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([4, 2]);
        ctx.beginPath();
        ctx.moveTo(cx, padTop);
        ctx.lineTo(cx, padTop + plotH);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = isDark ? '#A8E6CF' : '#2A7D5F';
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
          const [r, g, bl] = pastelSpectrogramColor(col[b], isDark);
          ctx.fillStyle = `rgb(${r},${g},${bl})`;
          ctx.fillRect(x, y, cellW, cellH);
        }
      }

      ctx.font = '10px Cascadia Mono, Consolas, monospace';
      ctx.fillStyle = labelColor;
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
  }, [analysisData, spectrumMode, canvasWidth, isDark]);

  const isMobileCanvas = canvasWidth > 0 && canvasWidth < 440;

  return (
    <div ref={containerRef} style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
      <div className="chart-box">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.45rem', marginBottom: '0.45rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.82rem', fontWeight: 700, color: 'var(--cs-text)' }}>
            <ChaoIcon name="waveform" width={16} style={{ color: 'var(--cs-primary-ink)' }} decorative />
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
            marginBottom: '0.45rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.82rem', fontWeight: 700, color: 'var(--cs-text)' }}>
            <ChaoIcon name="spectrum" width={16} style={{ color: 'var(--cs-primary-ink)' }} decorative />
            <span>
              {spectrumMode === 'fft'
                ? 'Phổ Tần số Giọng nói (FFT — dBFS / Hz)'
                : 'Ảnh Phổ Thời gian – Tần số (Spectrogram)'}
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
