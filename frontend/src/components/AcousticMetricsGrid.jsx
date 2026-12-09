/**
 * ============================================================================
 * MODULE: components/AcousticMetricsGrid.jsx
 * Bảng 6 Chỉ số Kỹ thuật Âm học & Phân Bố Năng Lượng Phổ (Pastel Fox v2)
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
          <span className="metric-value" style={{ color: 'var(--cs-primary-ink)' }}>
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
          <span className="metric-value" style={{ color: 'var(--cs-success)' }}>
            {metrics.spectral_centroid_hz ? `${metrics.spectral_centroid_hz} Hz` : '—'}
          </span>
          <span className="metric-sub">
            Dải thông 85%: {metrics.spectral_rolloff_hz || 0} Hz
          </span>
        </div>

        <div className="metric-tile">
          <span className="metric-label">Biên độ Đỉnh (Peak)</span>
          <span className="metric-value">
            {metrics.peak_dbfs} dBFS
          </span>
          <span className="metric-sub">Biên độ tuyến tính: {metrics.peak_amplitude}</span>
        </div>

        <div className="metric-tile">
          <span className="metric-label">Độ lớn Phát sóng (LUFS / RMS)</span>
          <span className="metric-value" style={{ color: 'var(--cs-success)' }}>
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
          <span className="metric-value" style={{ color: 'var(--cs-primary-ink)' }}>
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

      <div className="metric-tile" style={{ padding: '0.68rem 0.9rem' }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '0.5rem',
            fontSize: '0.75rem',
            color: 'var(--cs-text-muted)',
            marginBottom: '0.4rem',
          }}
        >
          <span style={{ fontWeight: 600 }}>Phân bố năng lượng phổ âm thanh:</span>
          <div style={{ display: 'flex', gap: '0.85rem', flexWrap: 'wrap' }} className="mono">
            <span style={{ color: 'var(--cs-text)' }}>Trầm (60–300Hz): {lowPct}%</span>
            <span style={{ color: 'var(--cs-primary-ink)', fontWeight: 700 }}>Trung thoại (0.3–3.4kHz): {midPct}%</span>
            <span style={{ color: 'var(--cs-success)' }}>Cao sáng (&gt;3.4kHz): {highPct}%</span>
          </div>
        </div>
        <div
          style={{
            display: 'flex',
            width: '100%',
            height: '8px',
            borderRadius: '999px',
            overflow: 'hidden',
            background: 'var(--cs-border)',
          }}
        >
          <div style={{ width: `${lowPct}%`, background: '#3A7CA5' }} />
          <div style={{ width: `${midPct}%`, background: '#6BB8DC' }} />
          <div style={{ width: `${highPct}%`, background: '#6EC8A7' }} />
        </div>
      </div>
    </div>
  );
}
