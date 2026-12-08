/**
 * ============================================================================
 * MODULE: components/TuningPanel.jsx (Bảng Chế Độ Chất Lượng & Tinh Chỉnh Thân Thiện)
 * ĐÂY LÀ MODULE GÌ:
 *   Cung cấp 3 Chế độ chất lượng thông minh (Tự nhiên / Bám sát mẫu / Phòng thu Cao cấp),
 *   4 Hiệu ứng Không gian Giọng cùng ngăn Tùy chỉnh nâng cao đã được Việt hóa hoàn toàn
 *   dễ hiểu cho người dùng thương mại (không chứa thuật ngữ kỹ thuật hay tên model).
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
  Volume2,
  Radio,
} from 'lucide-react';
import { VOICE_FX_OPTIONS } from '../services/api';

const SMART_PRESETS = [
  {
    id: 'natural',
    title: 'Tự nhiên',
    sub: 'Mượt mà • Mặc định',
    icon: Sparkles,
    color: '#2dd4bf',
    temperature: 0.42,
    guidanceScale: 2.15,
    numSteps: 0,
    classTemperature: 0.04,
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
    classTemperature: 0.00,
    timbreMatch: true,
    normalizeNumbers: true,
    denoise: true,
  },
  {
    id: 'studio',
    title: 'Phòng thu Pro',
    sub: 'Độ nét & chi tiết cao',
    icon: Award,
    color: '#7dd3fc',
    temperature: 0.36,
    guidanceScale: 2.35,
    numSteps: 56,
    classTemperature: 0.02,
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
  normalizeLufs,
  setNormalizeLufs,
  voiceFx,
  setVoiceFx,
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
          <span>Chất lượng Giọng & Không gian Âm</span>
        </div>
        {presetId === 'custom' && (
          <span className="readonly-badge" style={{ fontSize: '0.63rem' }}>
            Tùy chỉnh
          </span>
        )}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.72rem' }}>
        {/* 3 Chế độ Chất lượng thông minh */}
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

        {/* Thanh trượt Tốc độ & Độ biểu cảm */}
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
              <span style={{ color: 'var(--text-muted)' }}>Độ biểu cảm ngữ điệu</span>
              <span className="mono" style={{ color: '#e0f2fe', fontWeight: 600 }}>
                {Math.round(temperature * 100)}%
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

        {/* Hiệu ứng Không gian Giọng */}
        <div>
          <label className="field-label" style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
            <Radio size={12} color="#38bdf8" />
            <span>Không gian âm thanh phòng thu</span>
          </label>
          <select
            value={voiceFx}
            onChange={(e) => setVoiceFx(e.target.value)}
            className="control-select"
            style={{ height: '35px', fontSize: '0.8rem' }}
          >
            {VOICE_FX_OPTIONS.map((fx) => (
              <option key={fx.id} value={fx.id}>
                {fx.label}
              </option>
            ))}
          </select>
        </div>

        {/* Nút mở Ngăn kéo Tùy chỉnh nâng cao thân thiện */}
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
            <span>Tùy chỉnh nâng cao (Tăng tốc, Độ giống mẫu...)</span>
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.32rem', color: '#7dd3fc', fontSize: '0.7rem' }}>
            <span>
              {normalizeLufs ? 'Đều tiếng • ' : ''}
              {seedLocked ? `Mã giọng #${seedValue}` : 'Linh hoạt'}
            </span>
            {showAdvanced ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </span>
        </button>

        {showAdvanced && (
          <div className="sub-drawer" style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
            <div>
              <label className="field-label">Chế độ tăng tốc phần cứng</label>
              <select
                value={renderDevice}
                onChange={(e) => setRenderDevice(e.target.value)}
                className="control-select"
                style={{ height: '35px', fontSize: '0.81rem' }}
              >
                <option value="auto">Tự động tối ưu theo thiết bị</option>
                <option value="gpu">Tăng tốc Card đồ họa rời (Tốc độ cao)</option>
                <option value="cpu">Vi xử lý tiêu chuẩn (Tương thích mọi máy)</option>
              </select>
            </div>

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
                  Giữ màu giọng đồng nhất xuyên suốt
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
                    title="Đổi mã màu giọng mới nhưng vẫn giữ cố định ổn định cho các câu"
                  >
                    <RefreshCw size={11} color="#38bdf8" />
                    <span>Đổi</span>
                  </button>
                </div>
              ) : (
                <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', flexShrink: 0 }}>
                  Tự do
                </span>
              )}
            </div>

            <div className="responsive-2col">
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.74rem', marginBottom: '0.25rem' }}>
                  <span style={{ color: 'var(--text-muted)' }}>Độ giống giọng mẫu</span>
                  <span className="mono" style={{ color: '#e0f2fe', fontWeight: 600 }}>
                    {Math.round(((guidanceScale - 1.2) / 2.2) * 100)}%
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
                  <span>Mềm mại</span>
                  <span>Cân bằng</span>
                  <span>Rất sát mẫu</span>
                </div>
              </div>

              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.74rem', marginBottom: '0.25rem' }}>
                  <span style={{ color: 'var(--text-muted)' }}>Độ tự nhiên hơi thở</span>
                  <span className="mono" style={{ color: '#e0f2fe', fontWeight: 600 }}>
                    {Math.round((classTemperature / 0.2) * 100)}%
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
                  <span>Ổn định</span>
                  <span>Tự nhiên</span>
                  <span>Sinh động</span>
                </div>
              </div>
            </div>

            <div>
              <label className="field-label">Mức độ chi tiết xử lý âm thanh</label>
              <select
                value={numSteps}
                onChange={(e) => {
                  setNumSteps(parseInt(e.target.value, 10));
                  onMarkCustomPreset?.();
                }}
                className="control-select"
                style={{ height: '35px', fontSize: '0.81rem' }}
              >
                <option value={0}>Tự động tối ưu theo cấu hình máy</option>
                <option value={24}>Nhanh — Nghe duyệt kịch bản nháp</option>
                <option value={32}>Tiêu chuẩn — Cân bằng tốc độ & độ rõ</option>
                <option value={44}>Chi tiết cao — Bám sát âm sắc giọng gốc</option>
                <option value={56}>Phòng thu Cao cấp — Mượt mà & sắc nét nhất</option>
              </select>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
              <label className="toggle-row">
                <span style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', color: '#e2e8f0' }}>
                  <Volume2 size={14} color="#2dd4bf" style={{ flexShrink: 0 }} />
                  <span>Cân bằng âm lượng đồng đều chuẩn YouTube / TikTok</span>
                </span>
                <input
                  type="checkbox"
                  checked={normalizeLufs}
                  onChange={(e) => setNormalizeLufs(e.target.checked)}
                  style={{ width: '15px', height: '15px', accentColor: '#0ea5e9', flexShrink: 0 }}
                />
              </label>

              <label className="toggle-row">
                <span style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', color: '#e2e8f0' }}>
                  <AudioLines size={14} color="#2dd4bf" style={{ flexShrink: 0 }} />
                  <span>Tự động cân bằng độ ấm theo màu giọng mẫu gốc</span>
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
                  <span>Tự động đọc chuẩn Số, Ngày tháng, Tiền tệ & % Tiếng Việt</span>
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
                  <span>Lọc tạp âm nền phòng thu thông minh</span>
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
