/**
 * ============================================================================
 * MODULE: components/AcousticMetricsGrid.jsx (Bảng Chỉ số Kỹ thuật Âm học)
 * ĐÂY LÀ MODULE GÌ:
 *   Hiển thị tường minh toàn bộ thông số kỹ thuật đo được của giọng nói
 *   (Tần số F0, Trọng tâm phổ, Biên độ Đỉnh/RMS, SNR, Thời lượng & 3 dải tần)
 *   theo tông màu Xanh Biển Nhẹ đồng nhất.
 * ============================================================================
 */

export default function AcousticMetricsGrid({ metrics }) {
  if (!metrics) return null;

  const lowPct = metrics.band_low_pct ?? 25;
  const midPct = metrics.band_mid_pct ?? 60;
  const highPct = metrics.band_high_pct ?? 15;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
      <div className="metrics-grid">
        <div className="metric-tile">
          <span className="metric-label">Tần số cơ bản (Pitch F0)</span>
          <span className="metric-value" style={{ color: '#7dd3fc' }}>
            {metrics.f0_mean_hz > 0 ? `${metrics.f0_mean_hz} Hz` : 'Đang đo...'}
          </span>
          <span className="metric-sub">
            {metrics.f0_min_hz > 0
              ? `Dải giọng: ${metrics.f0_min_hz} – ${metrics.f0_max_hz} Hz`
              : 'Vùng thanh quản hữu thanh'}
          </span>
        </div>

        <div className="metric-tile">
          <span className="metric-label">Trọng tâm phổ (Centroid)</span>
          <span className="metric-value" style={{ color: '#5eead4' }}>
            {metrics.spectral_centroid_hz ? `${metrics.spectral_centroid_hz} Hz` : '—'}
          </span>
          <span className="metric-sub">
            Dải thông 85%: {metrics.spectral_rolloff_hz || 0} Hz
          </span>
        </div>

        <div className="metric-tile">
          <span className="metric-label">Biên độ Đỉnh (Peak)</span>
          <span className="metric-value" style={{ color: '#bae6fd' }}>
            {metrics.peak_dbfs} dBFS
          </span>
          <span className="metric-sub">Biên độ tuyến tính: {metrics.peak_amplitude}</span>
        </div>

        <div className="metric-tile">
          <span className="metric-label">Độ lớn Phát sóng (LUFS / RMS)</span>
          <span className="metric-value" style={{ color: '#6ee7b7' }}>
            {typeof metrics.lufs_integrated === 'number'
              ? `${metrics.lufs_integrated} LUFS`
              : `${metrics.rms_dbfs} dBFS`}
          </span>
          <span className="metric-sub">
            RMS: {metrics.rms_dbfs} dBFS • TB: {metrics.rms_amplitude}
          </span>
        </div>

        <div className="metric-tile">
          <span className="metric-label">Độ sạch Tín hiệu (SNR)</span>
          <span className="metric-value" style={{ color: '#93c5fd' }}>
            {metrics.snr_db} dB
          </span>
          <span className="metric-sub">Độ động Crest: {metrics.crest_factor_db} dB</span>
        </div>

        <div className="metric-tile">
          <span className="metric-label">Định dạng & Thời lượng</span>
          <span className="metric-value">
            {(metrics.sample_rate / 1000).toFixed(1)} kHz • {metrics.duration_sec}s
          </span>
          <span className="metric-sub">
            {metrics.bit_depth || 16}-bit PCM • {metrics.channels === 2 ? 'Stereo' : 'Mono'}
          </span>
        </div>
      </div>

      <div className="metric-tile" style={{ padding: '0.62rem 0.85rem' }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '0.5rem',
            fontSize: '0.73rem',
            color: 'var(--text-muted)',
            marginBottom: '0.35rem',
          }}
        >
          <span>Phân bố năng lượng phổ âm thanh:</span>
          <div style={{ display: 'flex', gap: '0.85rem', flexWrap: 'wrap' }} className="mono">
            <span style={{ color: '#60a5fa' }}>Trầm (60–300Hz): {lowPct}%</span>
            <span style={{ color: '#38bdf8' }}>Trung thoại (0.3–3.4kHz): {midPct}%</span>
            <span style={{ color: '#2dd4bf' }}>Cao sáng (&gt;3.4kHz): {highPct}%</span>
          </div>
        </div>
        <div
          style={{
            display: 'flex',
            width: '100%',
            height: '7px',
            borderRadius: '999px',
            overflow: 'hidden',
            background: 'rgba(255,255,255,0.06)',
          }}
        >
          <div style={{ width: `${lowPct}%`, background: '#2563eb' }} />
          <div style={{ width: `${midPct}%`, background: '#0ea5e9' }} />
          <div style={{ width: `${highPct}%`, background: '#2dd4bf' }} />
        </div>
      </div>
    </div>
  );
}
