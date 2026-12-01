/**
 * ============================================================================
 * MODULE: components/TuningPanel.jsx (Bảng Tinh chỉnh Giọng đọc & Khử Tạp Âm)
 * ĐÂY LÀ MODULE GÌ:
 *   Cung cấp các tham số điều khiển quá trình tổng hợp âm thanh của OmniVoice:
 *   - Thiết bị xử lý (Tự động / GPU / CPU).
 *   - Tốc độ đọc (`speed`: 0.6x – 1.6x).
 *   - Độ biến thiên ngữ điệu (`temperature`: 0.1 – 1.0).
 *   - Chế độ Lọc nhiễu nền mẫu giọng & Khử tạp âm thông minh (`denoise`).
 *
 * HƯỚNG PHÁT TRIỂN TIẾP:
 *   - Có thể mở thêm mục "Nâng cao" cho phép chỉnh `guidance_scale` (CFG) hoặc
 *     cao độ dịch giọng (Pitch Shift +/- semitones) nếu người dùng chuyên nghiệp cần.
 * ============================================================================
 */

import { Sliders, Sparkles } from 'lucide-react';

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
          <Sliders size={17} color="var(--secondary)" />
          <span>2. Tinh chỉnh Âm học & Khử tạp âm</span>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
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

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', marginBottom: '0.35rem' }}>
              <span style={{ color: 'var(--text-muted)' }}>Tốc độ đọc</span>
              <span className="mono" style={{ color: '#e2e8f0', fontWeight: 600 }}>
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
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.68rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
              <span>Chậm (0.6x)</span>
              <span>Chuẩn (1.0x)</span>
              <span>Nhanh (1.6x)</span>
            </div>
          </div>

          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', marginBottom: '0.35rem' }}>
              <span style={{ color: 'var(--text-muted)' }}>Biến thiên ngữ điệu</span>
              <span className="mono" style={{ color: '#e2e8f0', fontWeight: 600 }}>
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
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.68rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
              <span>Sạch & Ổn định</span>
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
            gap: '0.75rem',
            padding: '0.65rem 0.8rem',
            borderRadius: '10px',
            background: 'rgba(139, 92, 246, 0.08)',
            border: '1px solid rgba(139, 92, 246, 0.22)',
            cursor: 'pointer',
            fontSize: '0.82rem',
          }}
        >
          <span style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', color: '#e2e8f0' }}>
            <Sparkles size={15} color="#a78bfa" />
            <span>Lọc nhiễu nền Wiener + Khử tạp âm AI tự động</span>
          </span>
          <input
            type="checkbox"
            checked={denoise}
            onChange={(e) => setDenoise(e.target.checked)}
            style={{ width: '16px', height: '16px', accentColor: 'var(--primary)' }}
          />
        </label>
      </div>
    </div>
  );
}

