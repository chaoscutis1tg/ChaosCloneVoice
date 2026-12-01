/**
 * ============================================================================
 * MODULE: components/TuningPanel.jsx (Bảng Tinh chỉnh Giọng đọc & Khử Tạp Âm)
 * ĐÂY LÀ MODULE GÌ:
 *   Cung cấp các tham số điều khiển quá trình tổng hợp âm thanh của OmniVoice
 *   với bố cục cố định, số liệu dạng bảng (tabular-nums) không gây xê dịch giao diện.
 * ============================================================================
 */

import { Sliders, ShieldCheck } from 'lucide-react';

export default function TuningPanel({
  renderDevice,
  setRenderDevice,
  speed,
  setSpeed,
  temperature,
  setTemperature,
  denoise,
  setDenoise,
}) {
  return (
    <div className="studio-card">
      <div className="section-header">
        <div className="section-title">
          <Sliders size={16} color="#2dd4bf" />
          <span>2. Tinh chỉnh Âm học & Khử tạp âm</span>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
        <div>
          <label className="field-label">Phần cứng xử lý (Render Device)</label>
          <select
            value={renderDevice}
            onChange={(e) => setRenderDevice(e.target.value)}
            className="control-select"
          >
            <option value="auto">Tự động (Ưu tiên GPU NVIDIA nếu khả dụng)</option>
            <option value="gpu">GPU NVIDIA (CUDA tốc độ cao)</option>
            <option value="cpu">CPU (Tương thích mọi máy tính)</option>
          </select>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.9rem' }}>
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.76rem', marginBottom: '0.28rem' }}>
              <span style={{ color: 'var(--text-muted)' }}>Tốc độ đọc</span>
              <span className="mono" style={{ color: '#e0f2fe', fontWeight: 600 }}>
                {speed.toFixed(2)}x
              </span>
            </div>
            <input
              type="range"
              min="0.6"
              max="1.6"
              step="0.05"
              value={speed}
              onChange={(e) => setSpeed(parseFloat(e.target.value))}
            />
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.67rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
              <span>0.6x</span>
              <span>Chuẩn 1.0x</span>
              <span>1.6x</span>
            </div>
          </div>

          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.76rem', marginBottom: '0.28rem' }}>
              <span style={{ color: 'var(--text-muted)' }}>Biến thiên ngữ điệu</span>
              <span className="mono" style={{ color: '#e0f2fe', fontWeight: 600 }}>
                {temperature.toFixed(2)}
              </span>
            </div>
            <input
              type="range"
              min="0.1"
              max="1.0"
              step="0.05"
              value={temperature}
              onChange={(e) => setTemperature(parseFloat(e.target.value))}
            />
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.67rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
              <span>Ổn định</span>
              <span>Cân bằng</span>
              <span>Biểu cảm</span>
            </div>
          </div>
        </div>

        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.6rem',
            padding: '0.55rem 0.75rem',
            borderRadius: '9px',
            background: 'rgba(14, 165, 233, 0.08)',
            border: '1px solid rgba(56, 189, 248, 0.24)',
            cursor: 'pointer',
            fontSize: '0.8rem',
          }}
        >
          <span style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', color: '#e2e8f0' }}>
            <ShieldCheck size={15} color="#38bdf8" />
            <span>Lọc nhiễu nền Wiener + Khử tạp âm AI tự động</span>
          </span>
          <input
            type="checkbox"
            checked={denoise}
            onChange={(e) => setDenoise(e.target.checked)}
            style={{ width: '15px', height: '15px', accentColor: '#0ea5e9', flexShrink: 0 }}
          />
        </label>
      </div>
    </div>
  );
}
