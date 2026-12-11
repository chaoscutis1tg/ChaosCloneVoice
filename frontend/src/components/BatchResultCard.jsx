/**
 * ============================================================================
 * MODULE: components/BatchResultCard.jsx
 * Thẻ Kết Quả Hàng Loạt & Hội Thoại Đa Vai (Đồng Bộ Theme Sáng/Tối Pastel Fox)
 * ============================================================================
 */

import { useEffect, useRef, useState } from 'react';
import { BarChart2, Download, Clock, RotateCcw, User, Edit3, Check, X, Sparkles, Loader2 } from 'lucide-react';
import { apiFetch, buildApiUrl, EMOTION_OPTIONS } from '../services/api';
import { useChaoTheme } from '../utils/theme';
import OceanAudioPlayer from './OceanAudioPlayer';

const EMO_SHORT_MAP = Object.fromEntries(EMOTION_OPTIONS.map((e) => [e.id, e.shortLabel]));

function formatTimelineMark(sec) {
  if (typeof sec !== 'number' || !Number.isFinite(sec)) return '';
  const m = Math.floor(sec / 60);
  const s = (sec % 60).toFixed(1);
  return `${m}:${Number(s) < 10 ? '0' : ''}${s}`;
}

export default function BatchResultCard({
  jobId,
  index,
  item,
  availableSpeakers = [],
  showSpeakerBadge = false,
  isSelected,
  playTrigger = 0,
  isJobBusy = false,
  onSelectInspect,
  onProgressUpdate,
  onAudioEnded,
  onRetrySingle,
  onTakeApplied,
  defaultSpeaker = '',
  language = 'vi',
}) {
  const miniCanvasRef = useRef(null);
  const { isDark } = useChaoTheme();
  const [isEditing, setIsEditing] = useState(false);
  const [editText, setEditText] = useState('');
  const [editSpeaker, setEditSpeaker] = useState('');
  const [editEmotion, setEditEmotion] = useState('normal');
  const [editSpeed, setEditSpeed] = useState('');
  const [editGainDb, setEditGainDb] = useState('0');

  const [showTakesPanel, setShowTakesPanel] = useState(false);
  const [isGeneratingTakes, setIsGeneratingTakes] = useState(false);
  const [takesSession, setTakesSession] = useState(null);
  const [applyingTakeIdx, setApplyingTakeIdx] = useState(-1);
  const [takesErr, setTakesErr] = useState('');

  const handleOpenOrGenerateTakes = async () => {
    if (showTakesPanel && takesSession) {
      setShowTakesPanel(false);
      return;
    }
    const sp = item?.speaker || item?.speaker_label || defaultSpeaker || availableSpeakers[0] || '';
    if (!sp || !item?.line || isGeneratingTakes || isJobBusy) return;
    setShowTakesPanel(true);
    setIsGeneratingTakes(true);
    setTakesErr('');
    try {
      const res = await apiFetch('/api/takes/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: item.line,
          sample_name: sp,
          emotion: item.emotion || 'normal',
          speed: item.item_speed || 1.0,
          language: language || 'vi',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Không thể tạo 3 biến thể diễn xuất.');
      setTakesSession(data);
    } catch (err) {
      setTakesErr(err.message || 'Lỗi tạo 3 biến thể.');
    } finally {
      setIsGeneratingTakes(false);
    }
  };

  const handleChooseTake = async (takeIdx) => {
    if (!jobId || !takesSession?.session_id || applyingTakeIdx >= 0) return;
    setApplyingTakeIdx(takeIdx);
    setTakesErr('');
    try {
      const res = await apiFetch(`/api/jobs/${jobId}/items/${index}/apply-take`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          session_id: takesSession.session_id,
          take_index: takeIdx,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Không thể áp dụng phương án đã chọn.');
      setShowTakesPanel(false);
      if (data.job) {
        await onTakeApplied?.(data.job, index);
      }
    } catch (err) {
      setTakesErr(err.message || 'Lỗi khi áp dụng phương án.');
    } finally {
      setApplyingTakeIdx(-1);
    }
  };

  const toggleInlineEditor = () => {
    if (isEditing) {
      setIsEditing(false);
      return;
    }
    setEditText(item?.line || '');
    setEditSpeaker(item?.speaker || item?.speaker_label || availableSpeakers[0] || '');
    setEditEmotion(item?.emotion || 'normal');
    setEditSpeed(item?.item_speed ? String(item.item_speed) : '');
    setEditGainDb(typeof item?.item_gain_db === 'number' ? String(item.item_gain_db) : '0');
    setIsEditing(true);
  };

  const handleApplyInlineEdit = () => {
    const cleanTxt = editText.trim();
    if (!cleanTxt || isJobBusy || !onRetrySingle) return;
    setIsEditing(false);
    onRetrySingle(index, {
      text: cleanTxt,
      speaker: editSpeaker || undefined,
      emotion: editEmotion || 'normal',
      speed: editSpeed ? Number(editSpeed) : 0,
      gain_db: Number(editGainDb || 0),
    });
  };

  useEffect(() => {
    const canvas = miniCanvasRef.current;
    const wf = item?.analysis?.waveform;
    if (!canvas || !wf?.length) return;

    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth || 135;
    const h = 26;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);

    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    const mid = h / 2;
    const step = w / wf.length;
    const barW = Math.max(1.1, step * 0.66);

    if (isDark) {
      ctx.fillStyle = isSelected ? '#A8E6CF' : '#8ECAE6';
    } else {
      ctx.fillStyle = isSelected ? '#1F628A' : '#5AA6CE';
    }

    for (let i = 0; i < wf.length; i++) {
      const yTop = mid - Math.min(1, Math.abs(wf[i].max)) * (h * 0.46);
      const yBot = mid + Math.min(1, Math.abs(wf[i].min)) * (h * 0.46);
      ctx.fillRect(i * step, yTop, barW, Math.max(1.2, yBot - yTop));
    }
  }, [item, isSelected, isDark]);

  const m = item?.analysis?.metrics || item?.metrics;
  const emoLabel = EMO_SHORT_MAP[item.emotion] || item.emotion;
  const hasTimeline =
    typeof item.start_sec === 'number' && typeof item.end_sec === 'number';

  const wavDownloadUrl = jobId
    ? buildApiUrl(`/api/jobs/${jobId}/items/${index}/audio?format=wav&download=true`)
    : item.url;
  const mp3DownloadUrl = jobId
    ? buildApiUrl(`/api/jobs/${jobId}/items/${index}/audio?format=mp3&download=true`)
    : null;

  return (
    <div
      className={`batch-item-card fade-in-result ${isSelected ? 'selected' : ''} ${
        item.status === 'running' ? 'running' : ''
      }`}
    >
      {/* Hàng 1: Số thứ tự, Nhân vật, Thời lượng & Thanh nút thao tác gọn không tràn */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '0.35rem 0.45rem',
          minWidth: 0,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '0.36rem',
            minWidth: 0,
          }}
        >
          <span
            className="mono"
            style={{
              fontSize: '0.78rem',
              color: isSelected ? 'var(--cs-success)' : 'var(--cs-primary-ink)',
              fontWeight: 700,
            }}
          >
            #{index + 1}
          </span>

          {(showSpeakerBadge || item.has_speaker_tag) && item.speaker_label && (
            <span
              className="readonly-badge"
              style={{
                textTransform: 'none',
                fontSize: '0.69rem',
                maxWidth: '210px',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              <User size={10} style={{ flexShrink: 0 }} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {item.speaker_label}
                {item.emotion && item.emotion !== 'normal' ? ` • ${emoLabel}` : ''}
              </span>
            </span>
          )}

          {item.item_speed && Number(item.item_speed) > 0 && (
            <span className="readonly-badge mono" style={{ fontSize: '0.66rem', padding: '0.06rem 0.36rem' }}>
              {Number(item.item_speed).toFixed(2).replace(/\.?0+$/, '')}x
            </span>
          )}

          {typeof item.item_gain_db === 'number' && Math.abs(item.item_gain_db) >= 0.05 && (
            <span className="readonly-badge mono" style={{ fontSize: '0.66rem', padding: '0.06rem 0.36rem' }}>
              {item.item_gain_db > 0 ? `+${item.item_gain_db}` : item.item_gain_db}dB
            </span>
          )}

          {item.status === 'completed' && (
            <span className="mono" style={{ fontSize: '0.69rem', color: 'var(--cs-text-muted)' }}>
              {hasTimeline
                ? `${formatTimelineMark(item.start_sec)}–${formatTimelineMark(item.end_sec)}`
                : m
                  ? `${m.duration_sec}s`
                  : ''}
              {m?.lufs_integrated ? ` • ${m.lufs_integrated} LUFS` : ''}
            </span>
          )}
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.26rem',
            flexWrap: 'wrap',
            minWidth: 0,
            maxWidth: '100%',
          }}
        >
          {(item.status === 'completed' || item.status === 'failed' || item.status === 'cancelled') && onRetrySingle && (
            <>
              <button
                type="button"
                onClick={toggleInlineEditor}
                disabled={isJobBusy}
                className="btn-secondary"
                style={{
                  padding: '0.14rem 0.42rem',
                  minHeight: '26px',
                  fontSize: '0.7rem',
                  borderRadius: '8px',
                  borderColor: isEditing ? 'var(--cs-primary)' : undefined,
                  color: isEditing ? 'var(--cs-primary-ink)' : undefined,
                }}
                title="Sửa lời thoại, đổi nhân vật hoặc cảm xúc riêng câu này (tự ghép lại Master & .SRT)"
              >
                <Edit3 size={10} />
                <span>{isEditing ? 'Đóng' : 'Sửa'}</span>
              </button>

              {jobId && item.status === 'completed' && (
                <button
                  type="button"
                  onClick={handleOpenOrGenerateTakes}
                  disabled={isJobBusy || isGeneratingTakes}
                  className="btn-secondary"
                  style={{
                    padding: '0.14rem 0.42rem',
                    minHeight: '26px',
                    fontSize: '0.7rem',
                    borderRadius: '8px',
                    borderColor: showTakesPanel ? 'var(--cs-primary)' : undefined,
                    color: showTakesPanel ? 'var(--cs-primary-ink)' : undefined,
                  }}
                  title="Tạo 3 phương án nhấn nhá tự nhiên khác nhau để nghe và chốt bản hay nhất"
                >
                  {isGeneratingTakes ? <Loader2 size={10} className="loader" /> : <Sparkles size={10} />}
                  <span>3 Take</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => onRetrySingle(index)}
                disabled={isJobBusy}
                className="btn-secondary"
                style={{ padding: '0.14rem 0.42rem', minHeight: '26px', fontSize: '0.7rem', borderRadius: '8px' }}
                title="Tạo lại riêng câu này (tự động ghép lại file Master & cập nhật phụ đề .SRT)"
              >
                <RotateCcw size={10} />
                <span>{item.status === 'cancelled' ? 'Tiếp' : 'Tạo lại'}</span>
              </button>
            </>
          )}

          {item.status === 'completed' && item.url && (
            <>
              <button
                type="button"
                onClick={() => onSelectInspect(item)}
                className="btn-secondary"
                style={{
                  padding: '0.14rem 0.42rem',
                  minHeight: '26px',
                  fontSize: '0.7rem',
                  borderRadius: '8px',
                  borderColor: isSelected ? 'var(--cs-primary)' : undefined,
                  color: isSelected ? 'var(--cs-primary-ink)' : undefined,
                }}
                title="Xem biểu đồ Sóng âm & Phổ FFT của câu này bên dưới"
              >
                <BarChart2 size={10} />
                <span>{isSelected ? 'Đang xem' : 'Phổ'}</span>
              </button>

              <a
                href={wavDownloadUrl}
                download={`Cau_${String(index + 1).padStart(2, '0')}.wav`}
                className="btn-secondary"
                style={{ padding: '0.14rem 0.38rem', minHeight: '26px', fontSize: '0.69rem', borderRadius: '8px' }}
                title="Tải file WAV câu này"
              >
                <Download size={10} />
                <span>WAV</span>
              </a>

              {mp3DownloadUrl && (
                <a
                  href={mp3DownloadUrl}
                  download={`Cau_${String(index + 1).padStart(2, '0')}.mp3`}
                  className="btn-secondary"
                  style={{ padding: '0.14rem 0.38rem', minHeight: '26px', fontSize: '0.69rem', borderRadius: '8px' }}
                  title="Tải file MP3 câu này"
                >
                  <Download size={10} />
                  <span>MP3</span>
                </a>
              )}
            </>
          )}
        </div>
      </div>

      {/* Hàng 2: Nội dung câu thoại rõ ràng, tự xuống dòng không bao giờ bị ép tràn chữ */}
      <div
        onClick={() => item.status === 'completed' && item.url && onSelectInspect?.(item)}
        style={{
          fontSize: '0.83rem',
          color: 'var(--cs-text)',
          lineHeight: 1.5,
          minWidth: 0,
          overflowWrap: 'anywhere',
          wordBreak: 'break-word',
          cursor: item.status === 'completed' ? 'pointer' : 'default',
        }}
        title={item.status === 'completed' ? 'Nhấn để xem chi tiết Sóng âm & Phổ tần số của câu này' : undefined}
      >
        {item.line}
      </div>

      {isEditing && (
        <div
          className="sub-drawer"
          style={{
            marginTop: '0.45rem',
            padding: '0.58rem 0.7rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.45rem',
          }}
        >
          <textarea
            className="control-textarea"
            rows={2}
            value={editText}
            onChange={(e) => setEditText(e.target.value)}
            placeholder="Nhập lại lời thoại cho câu này..."
            style={{ minHeight: '56px', fontSize: '0.82rem', background: 'var(--cs-card-bg)' }}
          />
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.42rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap', flex: '1 1 240px' }}>
              {availableSpeakers.length > 0 && (
                <select
                  value={availableSpeakers.includes(editSpeaker) ? editSpeaker : availableSpeakers[0]}
                  onChange={(e) => setEditSpeaker(e.target.value)}
                  className="control-select"
                  style={{ minHeight: '32px', fontSize: '0.76rem', padding: '0.2rem 0.55rem', flex: '1 1 135px' }}
                  title="Đổi giọng nhân vật riêng cho câu này"
                >
                  {availableSpeakers.map((sp) => (
                    <option key={sp} value={sp}>
                      Vai: {sp}
                    </option>
                  ))}
                </select>
              )}

              <select
                value={editEmotion}
                onChange={(e) => setEditEmotion(e.target.value)}
                className="control-select"
                style={{ minHeight: '32px', fontSize: '0.76rem', padding: '0.2rem 0.55rem', flex: '1 1 118px' }}
                title="Đổi sắc thái diễn xuất riêng cho câu này"
              >
                {EMOTION_OPTIONS.map((em) => (
                  <option key={em.id} value={em.id}>
                    {em.shortLabel}
                  </option>
                ))}
              </select>

              <select
                value={editSpeed}
                onChange={(e) => setEditSpeed(e.target.value)}
                className="control-select mono"
                style={{ minHeight: '32px', fontSize: '0.74rem', padding: '0.2rem 0.48rem', flex: '1 1 108px' }}
                title="Tốc độ đọc riêng cho câu này"
              >
                <option value="">Tốc độ chung</option>
                <option value="0.75">0.75x (Chậm)</option>
                <option value="0.85">0.85x</option>
                <option value="0.95">0.95x</option>
                <option value="1">1.00x (Chuẩn)</option>
                <option value="1.08">1.08x</option>
                <option value="1.15">1.15x (Nhanh)</option>
                <option value="1.25">1.25x</option>
                <option value="1.35">1.35x</option>
              </select>

              <select
                value={editGainDb}
                onChange={(e) => setEditGainDb(e.target.value)}
                className="control-select mono"
                style={{ minHeight: '32px', fontSize: '0.74rem', padding: '0.2rem 0.48rem', flex: '1 1 98px' }}
                title="Tăng/giảm âm lượng riêng câu này (-6dB đến +6dB)"
              >
                <option value="-4.5">-4.5 dB</option>
                <option value="-3">-3.0 dB</option>
                <option value="-1.5">-1.5 dB</option>
                <option value="0">0 dB (Chuẩn)</option>
                <option value="1.5">+1.5 dB</option>
                <option value="3">+3.0 dB</option>
                <option value="4.5">+4.5 dB</option>
                <option value="6">+6.0 dB</option>
              </select>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                className="btn-secondary"
                style={{ minHeight: '32px', padding: '0 0.55rem', fontSize: '0.73rem' }}
              >
                <X size={12} />
                <span>Hủy</span>
              </button>
              <button
                type="button"
                onClick={handleApplyInlineEdit}
                disabled={isJobBusy || !editText.trim()}
                className="btn-generate"
                style={{ width: 'auto', minHeight: '32px', padding: '0 0.75rem', fontSize: '0.74rem' }}
              >
                <Check size={12} />
                <span>Lưu & Tạo lại câu này</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {showTakesPanel && (
        <div
          className="sub-drawer"
          style={{
            marginTop: '0.45rem',
            padding: '0.58rem 0.72rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.45rem',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem' }}>
            <span style={{ fontSize: '0.77rem', fontWeight: 700, color: 'var(--cs-primary-ink)' }}>
              Đạo Diễn Chọn Take — Nghe thử 3 biến thể nhấn nhá cho câu #{index + 1}
            </span>
            <button
              type="button"
              onClick={() => setShowTakesPanel(false)}
              className="tag-pill"
              style={{ padding: '0.14rem 0.38rem' }}
            >
              <X size={12} />
            </button>
          </div>

          {isGeneratingTakes ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.77rem', color: 'var(--cs-primary-ink)' }}>
              <Loader2 size={14} className="loader" />
              <span>Đang tổng hợp 3 biến thể nhấn nhá tự nhiên...</span>
            </div>
          ) : takesErr ? (
            <span style={{ fontSize: '0.75rem', color: 'var(--cs-error)' }}>{takesErr}</span>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.42rem' }}>
              {(takesSession?.takes || []).map((tk) => (
                <div
                  key={tk.take_index}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '0.45rem',
                    padding: '0.42rem 0.6rem',
                    borderRadius: '9px',
                    background: 'var(--cs-card-bg)',
                    border: '1px solid var(--cs-border)',
                  }}
                >
                  <div style={{ flex: '1 1 220px', minWidth: 0 }}>
                    <div style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--cs-text)', marginBottom: '0.2rem' }}>
                      {tk.label} ({tk.duration_sec}s)
                    </div>
                    <OceanAudioPlayer src={buildApiUrl(tk.audio_url)} compact />
                  </div>
                  <button
                    type="button"
                    onClick={() => handleChooseTake(tk.take_index)}
                    disabled={applyingTakeIdx >= 0}
                    className="btn-generate"
                    style={{ width: 'auto', minHeight: '32px', padding: '0 0.72rem', fontSize: '0.74rem' }}
                  >
                    {applyingTakeIdx === tk.take_index ? <Loader2 size={12} className="loader" /> : <Check size={12} />}
                    <span>Chốt bản này</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {item.status === 'completed' && item.url ? (
        <div className="batch-player-row">
          <div style={{ flex: '1 1 240px', minWidth: 0 }}>
            <OceanAudioPlayer
              src={item.url}
              compact
              playTrigger={playTrigger}
              onPlayStart={() => onSelectInspect?.(item)}
              onProgress={(ratio) => {
                if (isSelected) onProgressUpdate?.(ratio);
              }}
              onEnded={onAudioEnded}
            />
          </div>
          {item.analysis?.waveform && (
            <div
              onClick={() => onSelectInspect?.(item)}
              style={{ width: '135px', flexShrink: 0, cursor: 'pointer' }}
              className="batch-mini-wave"
              title="Dạng sóng thu nhỏ (Nhấn để mở biểu đồ chi tiết)"
            >
              <canvas ref={miniCanvasRef} className="view-only-canvas" style={{ height: '26px' }} />
            </div>
          )}
        </div>
      ) : item.status === 'running' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.38rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.78rem', color: 'var(--cs-primary-ink)', fontWeight: 600 }}>
            <span className="mini-eq" aria-hidden="true">
              <span />
              <span />
              <span />
              <span />
            </span>
            <span>
              Đang tổng hợp sóng âm {item.speaker_label ? `vai "${item.speaker_label}"` : `câu #${index + 1}`}...
            </span>
          </div>
          <div className="skeleton-shimmer" style={{ height: '22px' }} />
        </div>
      ) : item.status === 'pending' ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.42rem', fontSize: '0.76rem', color: 'var(--cs-text-muted)' }}>
          <Clock size={13} />
          <span>Đang chờ tới lượt tổng hợp...</span>
        </div>
      ) : item.status === 'cancelled' ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.42rem', fontSize: '0.76rem', color: 'var(--cs-text-muted)' }}>
          <span>⏹ Đã dừng theo yêu cầu (Bấm &ldquo;Tạo tiếp&rdquo; nếu muốn tạo câu này)</span>
        </div>
      ) : (
        <p style={{ fontSize: '0.79rem', color: 'var(--cs-error)', fontWeight: 550 }}>
          Lỗi: {item.error || 'Không tạo được câu thoại này'}
        </p>
      )}
    </div>
  );
}
