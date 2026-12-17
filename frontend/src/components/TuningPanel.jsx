/**
 * ============================================================================
 * MODULE: components/TuningPanel.jsx
 * Ngăn Thu Gọn Chất Lượng Giọng & Không Gian Âm Thanh (Pastel Fox v2)
 * Mặc định thu gọn sạch sẽ, hiển thị nhãn tóm tắt cấu hình đang dùng;
 * bấm 1 chạm để mở 3 Preset thông minh, tốc độ, không gian âm & tùy chỉnh sâu.
 * ============================================================================
 */

import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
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
  X,
} from 'lucide-react';
import { ChaoIcon } from './brand';
import { PAUSE_SCALE_OPTIONS, PLATFORM_LUFS_OPTIONS, VOICE_FX_OPTIONS } from '../services/api';

const SMART_PRESETS = [
  {
    id: 'similarity',
    title: 'Giống mẫu gốc nhất',
    sub: 'Nguyên bản 100% • Mặc định',
    icon: Target,
    temperature: 0.30,
    guidanceScale: 2.50,
    numSteps: 0,
    classTemperature: 0.00,
    timbreMatch: false,
    normalizeNumbers: true,
    denoise: true,
  },
  {
    id: 'natural',
    title: 'Diễn cảm linh hoạt',
    sub: 'Biến thiên ngữ điệu & hơi thở',
    icon: Sparkles,
    temperature: 0.42,
    guidanceScale: 2.15,
    numSteps: 0,
    classTemperature: 0.04,
    timbreMatch: true,
    normalizeNumbers: true,
    denoise: true,
  },
  {
    id: 'studio',
    title: 'Phòng thu Pro',
    sub: 'Độ nét cao • 52 bước giải mã',
    icon: Award,
    temperature: 0.32,
    guidanceScale: 2.45,
    numSteps: 52,
    classTemperature: 0.00,
    timbreMatch: false,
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
  targetLufs = -16,
  setTargetLufs,
  pauseScale = 1.0,
  setPauseScale,
  voiceFx,
  setVoiceFx,
  seedLocked,
  setSeedLocked,
  seedValue,
  setSeedValue,
  isModal = false,
  onClose,
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);

  useEffect(() => {
    if (!isModal) return undefined;
    const onKey = (ev) => {
      if (ev.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isModal, onClose]);

  const activePresetTitle =
    SMART_PRESETS.find((p) => p.id === presetId)?.title || 'Tùy chỉnh';
  const activeFxShort =
    voiceFx === 'none' || !voiceFx || voiceFx === 'clean'
      ? 'Gốc'
      : VOICE_FX_OPTIONS.find((f) => f.id === voiceFx)?.label?.split('(')[0]?.trim() || 'Hiệu ứng';

  const bodyContent = (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem', paddingTop: isModal ? 0 : '0.85rem' }}>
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
                    <IconComp size={14} style={{ color: 'var(--cs-primary-ink)', flexShrink: 0 }} />
                    <span>{preset.title}</span>
                  </div>
                  <span className="preset-card-sub">{preset.sub}</span>
                </button>
              );
            })}
          </div>

          {/* Thanh trượt Tốc độ & Độ biểu cảm */}
          <div className="responsive-2col" style={{ gap: '0.85rem' }}>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', marginBottom: '0.26rem' }}>
                <span style={{ color: 'var(--cs-text-muted)', fontWeight: 600 }}>Tốc độ đọc</span>
                <span className="mono" style={{ color: 'var(--cs-primary-ink)', fontWeight: 700 }}>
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
                aria-label="Tốc độ đọc"
              />
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', marginBottom: '0.26rem' }}>
                <span style={{ color: 'var(--cs-text-muted)', fontWeight: 600 }}>Độ biểu cảm ngữ điệu</span>
                <span className="mono" style={{ color: 'var(--cs-primary-ink)', fontWeight: 700 }}>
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
                aria-label="Độ biểu cảm ngữ điệu"
              />
            </div>
          </div>

          {/* Hiệu ứng Không gian Giọng, Chuẩn Âm lượng LUFS & Độ dài nhịp nghỉ */}
          <div>
            <label className="field-label" style={{ display: 'flex', alignItems: 'center', gap: '0.38rem' }}>
              <Radio size={13} style={{ color: 'var(--cs-primary-ink)' }} />
              <span>Không gian âm thanh phòng thu</span>
            </label>
            <select
              value={voiceFx}
              onChange={(e) => setVoiceFx(e.target.value)}
              className="control-select"
              style={{ fontSize: '0.84rem' }}
            >
              {VOICE_FX_OPTIONS.map((fx) => (
                <option key={fx.id} value={fx.id}>
                  {fx.label}
                </option>
              ))}
            </select>
          </div>

          <div className="responsive-2col" style={{ gap: '0.7rem' }}>
            <div>
              <label className="field-label" style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                <Volume2 size={13} style={{ color: 'var(--cs-primary-ink)' }} />
                <span>Chuẩn âm lượng nền tảng</span>
              </label>
              <select
                value={normalizeLufs ? String(targetLufs) : 'off'}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === 'off') {
                    setNormalizeLufs(false);
                  } else {
                    setNormalizeLufs(true);
                    setTargetLufs?.(Number(val));
                  }
                }}
                className="control-select"
                style={{ fontSize: '0.82rem' }}
              >
                {PLATFORM_LUFS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={String(opt.value)}>
                    {opt.label}
                  </option>
                ))}
                <option value="off">Giữ biên độ thô (Tắt cân bằng LUFS)</option>
              </select>
            </div>

            <div>
              <label className="field-label">Độ dài nhịp nghỉ dấu câu</label>
              <select
                value={String(pauseScale)}
                onChange={(e) => setPauseScale?.(parseFloat(e.target.value))}
                className="control-select"
                style={{ fontSize: '0.82rem' }}
              >
                {PAUSE_SCALE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={String(opt.value)}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Nút mở Ngăn Tùy chỉnh sâu */}
          <button
            type="button"
            className="btn-secondary"
            onClick={() => setShowAdvanced((v) => !v)}
            style={{ width: '100%', justifyContent: 'space-between', padding: '0.44rem 0.75rem', flexWrap: 'wrap', gap: '0.35rem' }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', minWidth: 0 }}>
              <AudioLines size={14} style={{ color: 'var(--cs-primary-ink)', flexShrink: 0 }} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>Thông số chuyên sâu</span>
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', color: 'var(--cs-primary-ink)', fontSize: '0.72rem' }}>
              <span>
                {normalizeLufs ? 'Đều tiếng • ' : ''}
                {seedLocked ? `Mã #${seedValue}` : 'Linh hoạt'}
              </span>
              {showAdvanced ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </span>
          </button>

          {showAdvanced && (
            <div className="sub-drawer" style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <div>
                <label className="field-label">Chế độ tăng tốc phần cứng</label>
                <select
                  value={renderDevice}
                  onChange={(e) => setRenderDevice(e.target.value)}
                  className="control-select"
                  style={{ fontSize: '0.83rem' }}
                >
                  <option value="auto">Tự động tối ưu theo thiết bị</option>
                  <option value="gpu">Tăng tốc Card đồ họa rời (Tốc độ cao)</option>
                  <option value="cpu">Vi xử lý tiêu chuẩn (Tương thích mọi máy)</option>
                </select>
              </div>

              <div className="toggle-row" style={{ cursor: 'default' }}>
                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.45rem',
                    cursor: 'pointer',
                    minWidth: 0,
                  }}
                >
                  <input
                    type="checkbox"
                    checked={seedLocked}
                    onChange={(e) => setSeedLocked(e.target.checked)}
                    style={{ width: '15px', height: '15px', accentColor: 'var(--cs-primary)', flexShrink: 0 }}
                  />
                  <Lock size={13} style={{ color: seedLocked ? 'var(--cs-primary-ink)' : 'var(--cs-text-muted)', flexShrink: 0 }} />
                  <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    Giữ màu giọng đồng nhất xuyên suốt
                  </span>
                </label>

                {seedLocked ? (
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', flexShrink: 0 }}>
                    <span className="mono" style={{ fontSize: '0.75rem', color: 'var(--cs-primary-ink)', fontWeight: 700 }}>
                      #{seedValue}
                    </span>
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ padding: '0.18rem 0.48rem', minHeight: '28px', fontSize: '0.7rem' }}
                      onClick={() => setSeedValue(Math.floor(10 + Math.random() * 9980))}
                      title="Đổi mã màu giọng mới nhưng vẫn giữ cố định ổn định cho các câu"
                    >
                      <RefreshCw size={11} />
                      <span>Đổi</span>
                    </button>
                  </div>
                ) : (
                  <span style={{ fontSize: '0.72rem', color: 'var(--cs-text-subtle)', flexShrink: 0 }}>
                    Tự do
                  </span>
                )}
              </div>

              <div className="responsive-2col">
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.76rem', marginBottom: '0.25rem' }}>
                    <span style={{ color: 'var(--cs-text-muted)' }}>Độ giống giọng mẫu</span>
                    <span className="mono" style={{ color: 'var(--cs-primary-ink)', fontWeight: 700 }}>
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
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.67rem', color: 'var(--cs-text-subtle)', marginTop: '0.12rem' }}>
                    <span>Mềm mại</span>
                    <span>Cân bằng</span>
                    <span>Rất sát mẫu</span>
                  </div>
                </div>

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.76rem', marginBottom: '0.25rem' }}>
                    <span style={{ color: 'var(--cs-text-muted)' }}>Độ tự nhiên hơi thở</span>
                    <span className="mono" style={{ color: 'var(--cs-primary-ink)', fontWeight: 700 }}>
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
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.67rem', color: 'var(--cs-text-subtle)', marginTop: '0.12rem' }}>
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
                  style={{ fontSize: '0.83rem' }}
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
                  <span style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                    <Volume2 size={14} style={{ color: 'var(--cs-primary-ink)', flexShrink: 0 }} />
                    <span>Cân bằng âm lượng đồng đều chuẩn YouTube / TikTok</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={normalizeLufs}
                    onChange={(e) => setNormalizeLufs(e.target.checked)}
                    style={{ width: '15px', height: '15px', accentColor: 'var(--cs-primary)', flexShrink: 0 }}
                  />
                </label>

                <label className="toggle-row">
                  <span style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                    <AudioLines size={14} style={{ color: 'var(--cs-primary-ink)', flexShrink: 0 }} />
                    <span>Tự động cân bằng độ ấm theo màu giọng mẫu gốc</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={timbreMatch}
                    onChange={(e) => {
                      setTimbreMatch(e.target.checked);
                      onMarkCustomPreset?.();
                    }}
                    style={{ width: '15px', height: '15px', accentColor: 'var(--cs-primary)', flexShrink: 0 }}
                  />
                </label>

                <label className="toggle-row">
                  <span style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                    <Languages size={14} style={{ color: 'var(--cs-primary-ink)', flexShrink: 0 }} />
                    <span>Tự động đọc chuẩn Số, Ngày tháng, Tiền tệ & % Tiếng Việt</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={normalizeNumbers}
                    onChange={(e) => setNormalizeNumbers(e.target.checked)}
                    style={{ width: '15px', height: '15px', accentColor: 'var(--cs-primary)', flexShrink: 0 }}
                  />
                </label>

                <label className="toggle-row">
                  <span style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                    <ShieldCheck size={14} style={{ color: 'var(--cs-primary-ink)', flexShrink: 0 }} />
                    <span>Lọc tạp âm nền phòng thu thông minh</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={denoise}
                    onChange={(e) => {
                      setDenoise(e.target.checked);
                      onMarkCustomPreset?.();
                    }}
                    style={{ width: '15px', height: '15px', accentColor: 'var(--cs-primary)', flexShrink: 0 }}
                  />
                </label>
              </div>
            </div>
          )}
    </div>
  );

  if (isModal) {
    return createPortal(
      <div
        className="cs-modal-backdrop centered"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose?.();
        }}
      >
        <div className="cs-popup-card wide" role="dialog" aria-modal="true">
          <div className="cs-popup-header">
            <div>
              <div className="cs-popup-title">
                <ChaoIcon name="sliders" width={18} style={{ color: 'var(--cs-primary-ink)' }} decorative />
                <span>Tinh chỉnh Giọng & Không gian Âm</span>
                <span className="readonly-badge" style={{ fontSize: '0.65rem', textTransform: 'none' }}>
                  {activePresetTitle} • {speed.toFixed(2)}x
                </span>
              </div>
              <p className="cs-popup-sub">
                Điều chỉnh tốc độ đọc, chuẩn độ lớn LUFS nền tảng, không gian phòng thu và thông số nâng cao.
              </p>
            </div>
            <button
              type="button"
              className="cs-popup-close"
              onClick={onClose}
              aria-label="Đóng cửa sổ tinh chỉnh"
            >
              <X size={16} />
            </button>
          </div>
          {bodyContent}
          <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: '0.35rem', borderTop: '1px solid var(--cs-border)' }}>
            <button
              type="button"
              onClick={onClose}
              className="btn-generate"
              style={{ width: 'auto', minHeight: '38px', padding: '0 1.2rem', fontSize: '0.83rem' }}
            >
              <span>Áp dụng & Đóng</span>
            </button>
          </div>
        </div>
      </div>,
      document.body
    );
  }

  return (
    <div className="cs-collapsible">
      <button
        type="button"
        className="cs-collapsible-trigger"
        onClick={() => setIsOpen((v) => !v)}
        aria-expanded={isOpen}
      >
        <div className="cs-collapsible-title">
          <ChaoIcon name="sliders" width={18} style={{ color: 'var(--cs-primary-ink)' }} decorative />
          <span>Tinh chỉnh Giọng & Không gian Âm</span>
        </div>

        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
          <span className="cs-collapsible-summary">
            {activePresetTitle} • {speed.toFixed(2)}x • {normalizeLufs ? `${targetLufs} LUFS` : activeFxShort}
          </span>
          {isOpen ? (
            <ChevronUp size={16} style={{ color: 'var(--cs-text-muted)' }} />
          ) : (
            <ChevronDown size={16} style={{ color: 'var(--cs-text-muted)' }} />
          )}
        </div>
      </button>
      {isOpen && <div className="cs-collapsible-body">{bodyContent}</div>}
    </div>
  );
}
