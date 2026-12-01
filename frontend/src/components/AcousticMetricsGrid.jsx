/**
 * ============================================================================
 * MODULE: components/AcousticMetricsGrid.jsx (Bảng Chỉ số Kỹ thuật Âm học)
 * ĐÂY LÀ MODULE GÌ:
 *   Hiển thị tường minh toàn bộ thông số đo đạc được của tín hiệu giọng nói:
 *   - Cao độ cơ bản F0 (Hz) & Dải biến thiên thanh quản (Min - Max Hz).
 *   - Trọng tâm phổ (Spectral Centroid Hz) & Ngưỡng dải thông 85% (Rolloff Hz).
 *   - Biên độ đỉnh (Peak dBFS & Linear) và Biên độ hiệu dụng trung bình (RMS dBFS).
 *   - Hệ số đỉnh độ động (Crest Factor dB) & Tỷ số Tín hiệu/Nhiễu nền (SNR dB).
 *   - Tần số lấy mẫu (Sample Rate Hz), Độ sâu Bit & Tỷ trọng năng lượng 3 dải tần.
 *
 * HƯỚNG PHÁT TRIỂN TIẾP:
 *   - Có thể gắn thêm ngưỡng cảnh báo màu sắc nếu người dùng tải mẫu giọng có SNR < 15 dB.
 * ============================================================================
 */

export default function AcousticMetricsGrid({ metrics }) {
  if (!metrics) return null;

  const lowPct = metrics.band_low_pct ?? 25;
  const midPct = metrics.band_mid_pct ?? 60;
  const highPct = metrics.band_high_pct ?? 15;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
      <div className="metrics-grid">
        <div className="metric-tile">
          <span className="metric-label">Tần số cơ bản (Pitch F0)</span>
          <span className="metric-value" style={{ color: '#c4b5fd' }}>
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
          <span className="metric-value" style={{ color: '#67e8f9' }}>
            {metrics.spectral_centroid_hz ? `${metrics.spectral_centroid_hz} Hz` : '—'}
          </span>
          <span className="metric-sub">
            Dải thông 85%: {metrics.spectral_rolloff_hz || 0} Hz
          </span>
        </div>

        <div className="metric-tile">
          <span className="metric-label">Biên độ Đỉnh (Peak)</span>
          <span className="metric-value" style={{ color: '#fda4af' }}>
            {metrics.peak_dbfs} dBFS
          </span>
          <span className="metric-sub">Biên độ tuyến tính: {metrics.peak_amplitude}</span>
        </div>

        <div className="metric-tile">
          <span className="metric-label">Biên độ Hiệu dụng (RMS)</span>
          <span className="metric-value" style={{ color: '#6ee7b7' }}>
            {metrics.rms_dbfs} dBFS
          </span>
          <span className="metric-sub">Năng lượng TB: {metrics.rms_amplitude}</span>
        </div>

        <div className="metric-tile">
          <span className="metric-label">Độ sạch Tín hiệu (SNR)</span>
          <span className="metric-value" style={{ color: '#fde047' }}>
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

      {/* Thanh phân bổ năng lượng 3 dải tần số giọng nói */}
      <div className="metric-tile" style={{ padding: '0.7rem 0.9rem' }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '0.5rem',
            fontSize: '0.74rem',
            color: 'var(--text-muted)',
            marginBottom: '0.4rem',
          }}
        >
          <span>Phân bố năng lượng phổ âm thanh:</span>
          <div style={{ display: 'flex', gap: '0.9rem' }} className="mono">
            <span style={{ color: '#a78bfa' }}>Trầm (60–300Hz): {lowPct}%</span>
            <span style={{ color: '#22d3ee' }}>Trung thoại (0.3–3.4kHz): {midPct}%</span>
            <span style={{ color: '#f472b6' }}>Cao sáng (&gt;3.4kHz): {highPct}%</span>
          </div>
        </div>
        <div
          style={{
            display: 'flex',
            width: '100%',
            height: '8px',
            borderRadius: '999px',
            overflow: 'hidden',
            background: 'rgba(255,255,255,0.06)',
          }}
        >
          <div style={{ width: `${lowPct}%`, background: '#8b5cf6' }} />
          <div style={{ width: `${midPct}%`, background: '#06b6d4' }} />
          <div style={{ width: `${highPct}%`, background: '#ec4899' }} />
        </div>
      </div>
    </div>
  );
}

