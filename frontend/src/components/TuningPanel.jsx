/**
 * ============================================================================
 * MODULE: components/TuningPanel.jsx (Bảng Preset Chống Robot & Tinh chỉnh Âm học)
 * ĐÂY LÀ MODULE GÌ:
 *   Cung cấp 3 Chế độ thông minh (Tự nhiên / Bám sát mẫu / Studio Nét cao) cùng
 *   ngăn kéo "Tinh chỉnh nâng cao" điều khiển CFG Guidance, Diffusion Steps,
 *   Micro-shimmer thanh quản, Khớp màu âm mẫu LTAS và Đọc số Tiếng Việt tự động.
 *
 * HƯỚNG PHÁT TRIỂN TIẾP:
 *   - Cho phép người dùng lưu cấu hình tinh chỉnh riêng thành Preset cá nhân.
 * ============================================================================
 */

import { useState } from 'react';
import {
  Sliders,
  ShieldCheck,
  Sparkles,
  Target,
  Award,
  ChevronDown,
  ChevronUp,
  AudioLines,
  Languages,
  Lock,
  RefreshCw,
} from 'lucide-react';

const SMART_PRESETS = [
  {
    id: 'natural',
    title: 'Tự nhiên',
    sub: 'Chống Robot • Mặc định',
    icon: Sparkles,
    color: '#2dd4bf',
    temperature: 0.42,
    guidanceScale: 2.15,
    numSteps: 0,
    classTemperature: 0.08,
    timbreMatch: true,
    normalizeNumbers: true,
    denoise: true,
  },
  {
    id: 'similarity',
    title: 'Bám sát mẫu',
    sub: 'Giống giọng gốc nhất',
    icon: Target,
    color: '#38bdf8',
    temperature: 0.30,
    guidanceScale: 2.65,
    numSteps: 44,
    classTemperature: 0.05,
    timbreMatch: true,
    normalizeNumbers: true,
    denoise: true,
  },
  {
    id: 'studio',
    title: 'Studio Nét cao',
    sub: '56 bước giải mã sâu',
    icon: Award,
    color: '#7dd3fc',
    temperature: 0.36,
    guidanceScale: 2.35,
    numSteps: 56,
    classTemperature: 0.07,
    timbreMatch: true,
    normalizeNumbers: true,
    denoise: true,
  },
];

export default function TuningPanel({
  renderDevice,
  setRenderDevice,
  presetId,
  onApplyPreset,
  onMarkCustomPreset,
  speed,
  setSpeed,
  temperature,
  setTemperature,
  guidanceScale,
  setGuidanceScale,
  numSteps,
  setNumSteps,
  classTemperature,
  setClassTemperature,
  timbreMatch,
  setTimbreMatch,
  normalizeNumbers,
  setNormalizeNumbers,
  denoise,
  setDenoise,
  seedLocked,
  setSeedLocked,
  seedValue,
  setSeedValue,
}) {
  const [showAdvanced, setShowAdvanced] = useState(false);

  return (
    <div className="studio-card" style={{ padding: '0.95rem 1.1rem' }}>
      <div className="section-header" style={{ marginBottom: '0.68rem' }}>
        <div className="section-title">
          <span className="step-badge">3</span>
          <Sliders size={15} color="#2dd4bf" />
          <span>Chế độ Chất lượng & Tinh chỉnh</span>
        </div>
        {presetId === 'custom' && (
          <span className="readonly-badge" style={{ fontSize: '0.63rem' }}>
            Tùy chỉnh
          </span>
        )}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.72rem' }}>
        {/* 3 Chế độ Preset thông minh */}
        <div className="preset-grid">
          {SMART_PRESETS.map((preset) => {
            const IconComp = preset.icon;
            const isActive = presetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                className={`preset-card ${isActive ? 'active' : ''}`}
                onClick={() => onApplyPreset(preset)}
              >
                <div className="preset-card-title">
                  <IconComp size={13} color={preset.color} style={{ flexShrink: 0 }} />
                  <span>{preset.title}</span>
                </div>
                <span className="preset-card-sub">{preset.sub}</span>
              </button>
            );
          })}
        </div>

        {/* Thanh trượt Tốc độ & Ngữ điệu chính nằm gọn trên 1 hàng */}
        <div className="responsive-2col" style={{ gap: '0.8rem' }}>
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.74rem', marginBottom: '0.22rem' }}>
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
          </div>

          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.74rem', marginBottom: '0.22rem' }}>
              <span style={{ color: 'var(--text-muted)' }}>Biến thiên ngữ điệu</span>
              <span className="mono" style={{ color: '#e0f2fe', fontWeight: 600 }}>
                {temperature.toFixed(2)}
              </span>
            </div>
            <input
              type="range"
              min="0.10"
              max="1.00"
              step="0.02"
              value={temperature}
              onChange={(e) => {
                setTemperature(parseFloat(e.target.value));
                onMarkCustomPreset?.();
              }}
            />
          </div>
        </div>

        {/* Nút mở Ngăn kéo Cấu hình Chuyên sâu (Phần cứng, Seed, CFG, Steps, LTAS, Đọc số TV) */}
        <button
          type="button"
          className="btn-secondary"
          onClick={() => setShowAdvanced((v) => !v)}
          style={{
            width: '100%',
            justifyContent: 'space-between',
            padding: '0.42rem 0.72rem',
            background: showAdvanced ? 'rgba(14, 165, 233, 0.14)' : 'rgba(8, 15, 26, 0.65)',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
            <AudioLines size={14} color="#38bdf8" />
            <span>Cấu hình chuyên sâu (Thiết bị, Seed, CFG...)</span>
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.32rem', color: '#7dd3fc', fontSize: '0.7rem' }}>
            <span className="mono">
              {seedLocked ? `Seed #${seedValue}` : 'Ngẫu nhiên'} • CFG {guidanceScale.toFixed(1)}
            </span>
            {showAdvanced ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </span>
        </button>

        {showAdvanced && (
          <div className="sub-drawer" style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
            <div>
              <label className="field-label">Phần cứng xử lý (Render Device)</label>
              <select
                value={renderDevice}
                onChange={(e) => setRenderDevice(e.target.value)}
                className="control-select"
                style={{ height: '35px', fontSize: '0.81rem' }}
              >
                <option value="auto">Tự động (Ưu tiên GPU NVIDIA nếu khả dụng)</option>
                <option value="gpu">GPU NVIDIA (CUDA tốc độ cao)</option>
                <option value="cpu">CPU (Tương thích mọi máy tính)</option>
              </select>
            </div>

            {/* Khóa Hạt Giống Giọng (Seed Lock) */}
            <div
              className="toggle-row"
              style={{
                cursor: 'default',
                padding: '0.42rem 0.65rem',
                background: seedLocked ? 'rgba(14, 165, 233, 0.09)' : 'rgba(8, 15, 26, 0.55)',
              }}
            >
              <label
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.45rem',
                  cursor: 'pointer',
                  color: '#e2e8f0',
                  minWidth: 0,
                }}
              >
                <input
                  type="checkbox"
                  checked={seedLocked}
                  onChange={(e) => setSeedLocked(e.target.checked)}
                  style={{ width: '14px', height: '14px', accentColor: '#0ea5e9', flexShrink: 0 }}
                />
                <Lock size={13} color={seedLocked ? '#2dd4bf' : '#94a3b8'} style={{ flexShrink: 0 }} />
                <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  Khóa Seed ổn định giọng
                </span>
              </label>

              {seedLocked ? (
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', flexShrink: 0 }}>
                  <span className="mono" style={{ fontSize: '0.73rem', color: '#7dd3fc', fontWeight: 600 }}>
                    #{seedValue}
                  </span>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ padding: '0.16rem 0.45rem', fontSize: '0.68rem' }}
                    onClick={() => setSeedValue(Math.floor(10 + Math.random() * 9980))}
                    title="Đổi mã hạt giống mới nhưng vẫn giữ cố định ổn định cho các câu"
                  >
                    <RefreshCw size={11} color="#38bdf8" />
                    <span>Đổi</span>
                  </button>
                </div>
              ) : (
                <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', flexShrink: 0 }}>
                  Ngẫu nhiên
                </span>
              )}
            </div>

            <div className="responsive-2col">
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.74rem', marginBottom: '0.25rem' }}>
                  <span style={{ color: 'var(--text-muted)' }}>Độ bám mẫu (CFG)</span>
                  <span className="mono" style={{ color: '#e0f2fe', fontWeight: 600 }}>
                    {guidanceScale.toFixed(2)}
                  </span>
                </div>
                <input
                  type="range"
                  min="1.20"
                  max="3.40"
                  step="0.05"
                  value={guidanceScale}
                  onChange={(e) => {
                    setGuidanceScale(parseFloat(e.target.value));
                    onMarkCustomPreset?.();
                  }}
                />
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.65rem', color: 'var(--text-muted)', marginTop: '0.12rem' }}>
                  <span>Mềm 1.2</span>
                  <span>Chuẩn 2.2</span>
                  <span>Rất sát 3.4</span>
                </div>
              </div>

              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.74rem', marginBottom: '0.25rem' }}>
                  <span style={{ color: 'var(--text-muted)' }}>Độ mềm thanh quản</span>
                  <span className="mono" style={{ color: '#e0f2fe', fontWeight: 600 }}>
                    {classTemperature.toFixed(2)}
                  </span>
                </div>
                <input
                  type="range"
                  min="0.00"
                  max="0.20"
                  step="0.01"
                  value={classTemperature}
                  onChange={(e) => {
                    setClassTemperature(parseFloat(e.target.value));
                    onMarkCustomPreset?.();
                  }}
                />
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.65rem', color: 'var(--text-muted)', marginTop: '0.12rem' }}>
                  <span>0.00</span>
                  <span>Khử Robot 0.08</span>
                  <span>0.20</span>
                </div>
              </div>
            </div>

            <div>
              <label className="field-label">Số bước giải mã âm thanh (Diffusion Steps)</label>
              <select
                value={numSteps}
                onChange={(e) => {
                  setNumSteps(parseInt(e.target.value, 10));
                  onMarkCustomPreset?.();
                }}
                className="control-select"
                style={{ height: '35px', fontSize: '0.81rem' }}
              >
                <option value={0}>Tự động tối ưu (36 bước GPU / 28 bước CPU)</option>
                <option value={24}>24 bước — Nhanh (Nghe thử kịch bản)</option>
                <option value={32}>32 bước — Tiêu chuẩn</option>
                <option value={44}>44 bước — Bám sát chi tiết giọng mẫu</option>
                <option value={56}>56 bước — Studio Nét cao (Mượt & Sạch nhất)</option>
              </select>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
              <label className="toggle-row">
                <span style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', color: '#e2e8f0' }}>
                  <AudioLines size={14} color="#2dd4bf" style={{ flexShrink: 0 }} />
                  <span>Khớp độ ấm & màu âm mẫu gốc (±3dB LTAS)</span>
                </span>
                <input
                  type="checkbox"
                  checked={timbreMatch}
                  onChange={(e) => {
                    setTimbreMatch(e.target.checked);
                    onMarkCustomPreset?.();
                  }}
                  style={{ width: '15px', height: '15px', accentColor: '#0ea5e9', flexShrink: 0 }}
                />
              </label>

              <label className="toggle-row">
                <span style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', color: '#e2e8f0' }}>
                  <Languages size={14} color="#38bdf8" style={{ flexShrink: 0 }} />
                  <span>Tự động đọc số, ngày tháng, tiền tệ & % Tiếng Việt</span>
                </span>
                <input
                  type="checkbox"
                  checked={normalizeNumbers}
                  onChange={(e) => setNormalizeNumbers(e.target.checked)}
                  style={{ width: '15px', height: '15px', accentColor: '#0ea5e9', flexShrink: 0 }}
                />
              </label>

              <label className="toggle-row">
                <span style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', color: '#e2e8f0' }}>
                  <ShieldCheck size={14} color="#38bdf8" style={{ flexShrink: 0 }} />
                  <span>Lọc nhiễu nền thông minh & giữ dải trầm 55Hz</span>
                </span>
                <input
                  type="checkbox"
                  checked={denoise}
                  onChange={(e) => {
                    setDenoise(e.target.checked);
                    onMarkCustomPreset?.();
                  }}
                  style={{ width: '15px', height: '15px', accentColor: '#0ea5e9', flexShrink: 0 }}
                />
              </label>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
