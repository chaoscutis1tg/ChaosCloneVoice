/**
 * ============================================================================
 * MODULE: components/ChaoDirectorBar.jsx
 * Thanh Trợ Lý "Đạo Diễn Cáo Chao AI" Tinh Gọn 1 Dòng (Single-Row Studio Strip)
 *   - Thiết kế tối giản trên 1 hàng ngang duy nhất (~42px), dành trọn không gian cho ô Kịch bản.
 *   - 2 nút chính 1-chạm (Thêm cảm xúc, Làm mượt) + Menu gọn "Tiện ích ▾" + Công tắc "Điện ảnh".
 * ============================================================================
 */

import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
  Sparkles,
  Loader2,
  Check,
  RotateCcw,
  X,
  BookOpen,
  ShieldCheck,
  Film,
  Send,
  Settings as SettingsIcon,
  ChevronDown,
  Layers,
  AlertTriangle,
  MessageSquarePlus,
} from 'lucide-react';
import { ChaoMascot } from './brand';
import { apiFetch, EMOTION_OPTIONS } from '../services/api';
import { useChaoTheme } from '../utils/theme';

const BAKEABLE_EMOTIONS = [
  { id: 'gentle', label: 'Nhẹ nhàng • Êm dịu' },
  { id: 'emotional', label: 'Xúc động • Nghẹn ngào' },
  { id: 'sad', label: 'Buồn trầm • Tâm sự' },
  { id: 'excited', label: 'Hào hứng • Sôi nổi' },
  { id: 'angry', label: 'Tức giận • Đanh thép' },
  { id: 'whisper', label: 'Thì thầm • Bí ẩn' },
];

function renderHighlightedScriptPreview(rawText) {
  const txt = String(rawText || '');
  if (!txt) return null;
  const parts = txt.split(/(\[[^[\]\n]{1,72}\])/g);
  return parts.map((seg, idx) => {
    if (seg.startsWith('[') && seg.endsWith(']')) {
      return (
        <span
          key={idx}
          style={{
            display: 'inline-block',
            padding: '0.05rem 0.34rem',
            margin: '0 0.08rem',
            borderRadius: '6px',
            background: 'color-mix(in srgb, var(--cs-primary) 18%, transparent)',
            border: '1px solid color-mix(in srgb, var(--cs-primary) 42%, var(--cs-border))',
            color: 'var(--cs-primary-ink)',
            fontWeight: 700,
            fontSize: '0.82em',
          }}
        >
          {seg}
        </span>
      );
    }
    return <span key={idx}>{seg}</span>;
  });
}

export default function ChaoDirectorBar({
  text,
  setText,
  scriptMode,
  setScriptMode,
  selectedProfile,
  selectedEmotion,
  language,
  profiles,
  aiDirectorStatus,
  cinematicActing,
  setCinematicActing,
  isLockedByLicense = false,
  disabled = false,
  onNotice,
  onSuccessNotice,
  onProfilesReload,
}) {
  const { theme } = useChaoTheme();
  const navigate = useNavigate();

  const [busyTask, setBusyTask] = useState('');
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const moreMenuRef = useRef(null);

  const [showCustomPrompt, setShowCustomPrompt] = useState(false);
  const [customInstruction, setCustomInstruction] = useState('');
  const [proposal, setProposal] = useState(null);
  const [undoSnapshot, setUndoSnapshot] = useState(null);
  const [selectedPronTerms, setSelectedPronTerms] = useState({});
  const [savingPronDict, setSavingPronDict] = useState(false);
  const [pronSavedDone, setPronSavedDone] = useState(false);

  // Hộp thoại Đúc Bộ Mẫu Cảm Xúc Thật 1-Chạm
  const [showBakeModal, setShowBakeModal] = useState(false);
  const [bakeProfile, setBakeProfile] = useState('');
  const [bakeSelectedEmos, setBakeSelectedEmos] = useState(() =>
    BAKEABLE_EMOTIONS.map((e) => e.id)
  );
  const [bakePrompts, setBakePrompts] = useState({});
  const [bakePersonaNote, setBakePersonaNote] = useState('');
  const [bakeOverwrite, setBakeOverwrite] = useState(false);
  const [loadingBakePrompts, setLoadingBakePrompts] = useState(false);
  const [isBakingBank, setIsBakingBank] = useState(false);
  const [bakeError, setBakeError] = useState('');
  const [bakeResult, setBakeResult] = useState(null);

  const profileKeys = Object.keys(profiles || {});
  const isAiReady = Boolean(aiDirectorStatus?.ready);
  const canUseCinematic = Boolean(aiDirectorStatus?.cinematic_voice_ready);
  const activeBrain = aiDirectorStatus?.active_brain || 'none';
  const resolvedBakeProfile =
    bakeProfile && profiles?.[bakeProfile]
      ? bakeProfile
      : selectedProfile && profiles?.[selectedProfile]
        ? selectedProfile
        : profileKeys[0] || '';

  useEffect(() => {
    if (!showMoreMenu) return undefined;
    const onOutside = (ev) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(ev.target)) {
        setShowMoreMenu(false);
      }
    };
    const onEsc = (ev) => {
      if (ev.key === 'Escape') setShowMoreMenu(false);
    };
    document.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onEsc);
    };
  }, [showMoreMenu]);

  useEffect(() => {
    if (!showBakeModal || isBakingBank) return undefined;
    const onEsc = (ev) => {
      if (ev.key === 'Escape') setShowBakeModal(false);
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [showBakeModal, isBakingBank]);

  let mascotState = 'hero';
  if (busyTask || isBakingBank || loadingBakePrompts) {
    mascotState = 'thinking';
  } else if (proposal) {
    mascotState = 'success';
  } else if (cinematicActing && canUseCinematic) {
    mascotState = 'speaking';
  } else if (showCustomPrompt) {
    mascotState = 'listening';
  } else if (!isAiReady) {
    mascotState = 'quiet';
  }

  const brainTooltip =
    activeBrain === 'google_api'
      ? 'Đạo Diễn Cáo Chao: Đang kết nối Đám mây Google (Bấm để mở Cài đặt AI)'
      : activeBrain === 'local_llm'
        ? 'Đạo Diễn Cáo Chao: Đang chạy Bộ não Cục bộ Offline (Bấm để mở Cài đặt AI)'
        : 'Đạo Diễn Cáo Chao: Chưa kết nối AI — Bấm để cài đặt';

  const handleRunTask = async (taskType) => {
    if (disabled || busyTask) return;
    setShowMoreMenu(false);
    if (isLockedByLicense) {
      onNotice?.('Tính năng Đạo diễn Cáo Chao AI thuộc Gói VIP. Vui lòng liên hệ Admin để mở khóa.');
      return;
    }
    if (!isAiReady) {
      onNotice?.(
        'Đạo diễn Cáo Chao chưa kết nối AI. Hãy bấm vào biểu tượng Cáo Chao để nhập Google API Key hoặc tải Bộ não Offline.'
      );
      return;
    }
    if (!text.trim() && !(taskType === 'polish_spoken' && customInstruction.trim())) {
      onNotice?.('Vui lòng nhập kịch bản vào ô bên dưới trước khi thực hiện.');
      return;
    }

    setBusyTask(taskType);
    onNotice?.('');
    try {
      const res = await apiFetch('/api/ai-director/assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          task_type: taskType,
          script_text: text,
          script_mode: scriptMode,
          target_emotion: selectedEmotion || 'normal',
          selected_profile: selectedProfile || profileKeys[0] || '',
          custom_instruction: customInstruction.trim(),
          language: language || 'vi',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || 'Đạo diễn Cáo Chao chưa thể xử lý đoạn kịch bản này.');
      }
      setProposal(data);
      setPronSavedDone(false);
      const nextChecks = {};
      (data.dictionary_suggestions || []).forEach((item) => {
        if (item?.term) nextChecks[item.term] = true;
      });
      setSelectedPronTerms(nextChecks);
    } catch (err) {
      onNotice?.(err.message || 'Lỗi kết nối tới Đạo diễn Cáo Chao.');
    } finally {
      setBusyTask('');
    }
  };

  const handleApplyProposal = () => {
    if (!proposal?.suggested_text) return;
    setUndoSnapshot({ text, scriptMode });
    const nextScript = proposal.suggested_text;
    setText(nextScript);
    if (
      proposal.task_type === 'act_direct' &&
      scriptMode === 'single' &&
      /^\s*\[[^[\]\n]+\]\s*[:：]/m.test(nextScript)
    ) {
      setScriptMode('dialogue');
    }
    setProposal(null);
    onSuccessNotice?.('Đã áp dụng kịch bản cảm xúc từ Đạo diễn Cáo Chao!');
  };

  const handleUndoProposal = () => {
    if (!undoSnapshot) return;
    setText(undoSnapshot.text);
    if (undoSnapshot.scriptMode) setScriptMode(undoSnapshot.scriptMode);
    setUndoSnapshot(null);
    onSuccessNotice?.('Đã hoàn tác về kịch bản gốc.');
  };

  const handleQuickSavePronunciations = async () => {
    if (!proposal?.dictionary_suggestions?.length || savingPronDict) return;
    const chosen = proposal.dictionary_suggestions.filter((it) => selectedPronTerms[it.term]);
    if (chosen.length === 0) return;

    setSavingPronDict(true);
    try {
      const res = await apiFetch('/api/ai-director/pronunciation-quick-add', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entries: chosen }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Không thể lưu vào Từ điển phát âm.');
      setPronSavedDone(true);
      onSuccessNotice?.(`Đã thêm ${chosen.length} từ vào Từ điển phát âm chung!`);
    } catch (err) {
      onNotice?.(err.message || 'Lỗi khi lưu từ điển phát âm.');
    } finally {
      setSavingPronDict(false);
    }
  };

  const handleOpenBakeModal = () => {
    setShowMoreMenu(false);
    if (isLockedByLicense) {
      onNotice?.('Tính năng Đúc Bộ Mẫu Cảm Xúc Thật thuộc Gói VIP.');
      return;
    }
    const targetChar = selectedProfile || profileKeys[0] || '';
    if (!targetChar) {
      onNotice?.('Vui lòng chọn hoặc thêm ít nhất 1 nhân vật trong Kho Giọng trước.');
      return;
    }
    setBakeProfile(targetChar);
    setBakeError('');
    setBakeResult(null);
    setShowBakeModal(true);

    const initMap = {};
    BAKEABLE_EMOTIONS.forEach((em) => {
      const std = EMOTION_OPTIONS.find((x) => x.id === em.id);
      initMap[em.id] = std?.prompts?.[0] || '';
    });
    setBakePrompts(initMap);
  };

  const handleSuggestPersonaPrompts = async () => {
    if (!resolvedBakeProfile || loadingBakePrompts) return;
    setLoadingBakePrompts(true);
    setBakeError('');
    try {
      const res = await apiFetch('/api/ai-director/assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          task_type: 'character_emotion_prompts',
          script_text: '',
          selected_profile: resolvedBakeProfile,
          custom_instruction: bakePersonaNote.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Không thể soạn câu mồi tính cách.');
      if (data.prompts && typeof data.prompts === 'object') {
        setBakePrompts((prev) => ({ ...prev, ...data.prompts }));
      }
    } catch (err) {
      setBakeError(err.message || 'Không thể gợi ý câu mồi tự động.');
    } finally {
      setLoadingBakePrompts(false);
    }
  };

  const handleExecuteBakeBank = async () => {
    if (!resolvedBakeProfile || bakeSelectedEmos.length === 0 || isBakingBank) return;
    setIsBakingBank(true);
    setBakeError('');
    setBakeResult(null);
    try {
      const res = await apiFetch('/api/ai-director/bake-emotion-bank', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profile_name: resolvedBakeProfile,
          emotions: bakeSelectedEmos,
          custom_prompts: bakePrompts,
          persona_note: bakePersonaNote.trim(),
          overwrite_existing: bakeOverwrite,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Không thể hoàn tất đúc bộ mẫu cảm xúc.');
      setBakeResult(data);
      onProfilesReload?.();
      onSuccessNotice?.(
        `Đã đúc và lưu ${data.baked_count || 0} sắc thái cảm xúc thật cho nhân vật "${data.profile_name}"!`
      );
    } catch (err) {
      setBakeError(err.message || 'Lỗi khi đúc bộ mẫu cảm xúc.');
    } finally {
      setIsBakingBank(false);
    }
  };

  return (
    <div
      style={{
        marginBottom: '0.48rem',
        borderRadius: '11px',
        background:
          'linear-gradient(135deg, color-mix(in srgb, var(--cs-primary-soft) 65%, var(--cs-card-bg)), var(--cs-card-bg))',
        border: '1px solid color-mix(in srgb, var(--cs-primary) 30%, var(--cs-border))',
        padding: '0.34rem 0.48rem',
        display: 'flex',
        flexDirection: 'column',
        gap: '0.38rem',
      }}
    >
      {/* THANH 1 DÒNG DUY NHẤT GỌN THOÁNG */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '0.32rem',
          flexWrap: 'wrap',
        }}
      >
        {/* Huy hiệu Linh vật Cáo Chao (Bấm mở nhanh Cài đặt AI) */}
        <button
          type="button"
          onClick={() => navigate('/settings#chao-ai-director')}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.36rem',
            padding: '0.12rem 0.45rem 0.12rem 0.18rem',
            borderRadius: '999px',
            background: 'var(--cs-card-bg)',
            border: '1px solid color-mix(in srgb, var(--cs-primary) 38%, var(--cs-border))',
            cursor: 'pointer',
            flexShrink: 0,
          }}
          title={brainTooltip}
        >
          <ChaoMascot state={mascotState} theme={theme} width={26} height={26} loading="eager" />
          <span style={{ fontSize: '0.74rem', fontWeight: 800, color: 'var(--cs-text)' }}>
            Cáo Chao
          </span>
          <span
            style={{
              width: 7,
              height: 7,
              borderRadius: '50%',
              background: isAiReady ? 'var(--cs-success)' : 'var(--cs-text-subtle)',
              flexShrink: 0,
            }}
          />
        </button>

        {/* Nút chính 1: Thêm cảm xúc / Đạo diễn Đa Vai */}
        <button
          type="button"
          disabled={disabled || Boolean(busyTask)}
          onClick={() => handleRunTask('act_direct')}
          className="btn-secondary"
          style={{
            minHeight: '29px',
            padding: '0.14rem 0.54rem',
            fontSize: '0.72rem',
            fontWeight: 700,
            borderRadius: '8px',
            background: 'var(--cs-card-bg)',
            borderColor: 'color-mix(in srgb, var(--cs-primary) 42%, var(--cs-border))',
            color: 'var(--cs-primary-ink)',
          }}
          title="Tự thêm nhịp thở, thẻ diễn xuất [thở dài]/[nghẹn giọng] và phân vai cảm xúc"
        >
          {busyTask === 'act_direct' ? <Loader2 size={12} className="loader" /> : <Sparkles size={12} />}
          <span>{scriptMode === 'dialogue' ? 'Phân vai & Cảm xúc' : 'Thêm cảm xúc'}</span>
        </button>

        {/* Nút chính 2: Làm mượt văn nói / Khớp SRT */}
        <button
          type="button"
          disabled={disabled || Boolean(busyTask)}
          onClick={() => handleRunTask('polish_spoken')}
          className="btn-secondary"
          style={{
            minHeight: '29px',
            padding: '0.14rem 0.52rem',
            fontSize: '0.72rem',
            borderRadius: '8px',
            background: 'var(--cs-card-bg)',
          }}
          title="Chuyển văn viết sang lời thoại tự nhiên (giữ nguyên mốc giờ nếu là .SRT)"
        >
          {busyTask === 'polish_spoken' ? <Loader2 size={12} className="loader" /> : <BookOpen size={12} />}
          <span>{scriptMode === 'srt' ? 'Mượt .SRT' : 'Làm mượt'}</span>
        </button>

        {/* Menu gọn chứa các tiện ích phụ để không bao giờ tràn dòng */}
        <div ref={moreMenuRef} style={{ position: 'relative' }}>
          <button
            type="button"
            disabled={disabled || Boolean(busyTask)}
            onClick={() => setShowMoreMenu((v) => !v)}
            className="btn-secondary"
            style={{
              minHeight: '29px',
              padding: '0.14rem 0.48rem',
              fontSize: '0.72rem',
              borderRadius: '8px',
              background: showMoreMenu || showCustomPrompt ? 'var(--cs-primary-soft)' : 'var(--cs-card-bg)',
            }}
            title="Mở thêm tiện ích của Đạo Diễn Cáo Chao"
          >
            {busyTask === 'scan_dict_and_safety' ? (
              <Loader2 size={12} className="loader" />
            ) : (
              <ChevronDown size={12} />
            )}
            <span>Tiện ích AI</span>
          </button>

          {showMoreMenu && (
            <div className="cs-dropdown-menu" style={{ minWidth: '235px', zIndex: 50 }}>
              <button
                type="button"
                className="cs-dropdown-item"
                disabled={!text.trim()}
                onClick={() => handleRunTask('scan_dict_and_safety')}
              >
                <ShieldCheck size={14} style={{ color: 'var(--cs-primary-ink)', flexShrink: 0 }} />
                <span>Quét phiên âm & Lách từ cấm</span>
              </button>

              <button
                type="button"
                className="cs-dropdown-item"
                onClick={() => {
                  setShowMoreMenu(false);
                  setShowCustomPrompt((v) => !v);
                }}
              >
                <MessageSquarePlus size={14} style={{ color: 'var(--cs-primary-ink)', flexShrink: 0 }} />
                <span>{showCustomPrompt ? 'Ẩn ô Giao việc riêng' : 'Giao việc riêng cho Cáo Chao...'}</span>
              </button>

              <button
                type="button"
                className="cs-dropdown-item"
                onClick={handleOpenBakeModal}
              >
                <Layers size={14} style={{ color: 'var(--cs-primary-ink)', flexShrink: 0 }} />
                <span>Đúc Bộ mẫu cảm xúc nhân vật...</span>
              </button>

              <div className="cs-dropdown-divider" />

              <button
                type="button"
                className="cs-dropdown-item"
                onClick={() => {
                  setShowMoreMenu(false);
                  navigate('/settings#chao-ai-director');
                }}
              >
                <SettingsIcon size={14} style={{ color: 'var(--cs-primary-ink)', flexShrink: 0 }} />
                <span>Cài đặt Não AI & Chọn Model</span>
              </button>
            </div>
          )}
        </div>

        {/* Nhóm bên phải: Hoàn tác (khi có) + Công tắc gọn Giọng Điện Ảnh */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', marginLeft: 'auto' }}>
          {undoSnapshot && (
            <button
              type="button"
              onClick={handleUndoProposal}
              disabled={disabled || Boolean(busyTask)}
              className="btn-secondary"
              style={{
                minHeight: '28px',
                padding: '0.12rem 0.46rem',
                fontSize: '0.7rem',
                borderRadius: '999px',
              }}
              title="Hoàn tác về kịch bản trước khi áp dụng AI"
            >
              <RotateCcw size={11} />
              <span>Hoàn tác</span>
            </button>
          )}

          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              if (isLockedByLicense) {
                onNotice?.('Chế độ Diễn xuất Điện ảnh thuộc Gói VIP.');
                return;
              }
              if (!canUseCinematic) {
                onNotice?.(
                  'Giọng Điện Ảnh cần Khóa Google API. Bấm vào biểu tượng Cáo Chao để nhập Khóa miễn phí!'
                );
                return;
              }
              setCinematicActing((prev) => !prev);
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.28rem',
              minHeight: '28px',
              padding: '0.12rem 0.54rem',
              borderRadius: '999px',
              fontSize: '0.71rem',
              fontWeight: 700,
              cursor: disabled ? 'not-allowed' : 'pointer',
              background:
                cinematicActing && canUseCinematic ? 'var(--cs-cta-gradient)' : 'var(--cs-card-bg)',
              color: cinematicActing && canUseCinematic ? 'var(--cs-cta-text)' : 'var(--cs-text-muted)',
              border: `1px solid ${
                cinematicActing && canUseCinematic ? 'var(--cs-primary)' : 'var(--cs-border)'
              }`,
              boxShadow: cinematicActing && canUseCinematic ? 'var(--cs-cta-shadow)' : 'none',
              transition: 'all 0.15s ease',
            }}
            title="Bật để tạo ngữ điệu diễn xuất cảm xúc thật trên đám mây rồi phủ 100% màu giọng nhân vật đang chọn"
          >
            <Film size={11} />
            <span>Điện ảnh{cinematicActing && canUseCinematic ? ' • BẬT' : ''}</span>
          </button>
        </div>
      </div>

      {/* Ô nhập lệnh tự do (chỉ mở khi chọn "Giao việc riêng") */}
      {showCustomPrompt && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.34rem' }}>
          <input
            type="text"
            className="control-input"
            value={customInstruction}
            onChange={(e) => setCustomInstruction(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleRunTask('polish_spoken');
              }
            }}
            placeholder="Giao việc cho Cáo Chao (VD: Viết lại kịch tính hơn, dịch khớp giây SRT...)"
            style={{
              flex: 1,
              minHeight: '32px',
              fontSize: '0.77rem',
              background: 'var(--cs-card-bg)',
            }}
          />
          <button
            type="button"
            disabled={disabled || Boolean(busyTask) || (!customInstruction.trim() && !text.trim())}
            onClick={() => handleRunTask('polish_spoken')}
            className="btn-generate"
            style={{ width: 'auto', minHeight: '32px', padding: '0 0.72rem', fontSize: '0.74rem' }}
          >
            {busyTask ? <Loader2 size={12} className="loader" /> : <Send size={12} />}
            <span>Thực hiện</span>
          </button>
          <button
            type="button"
            onClick={() => setShowCustomPrompt(false)}
            className="btn-secondary"
            style={{ minHeight: '32px', padding: '0 0.45rem' }}
            title="Thu gọn"
          >
            <X size={13} />
          </button>
        </div>
      )}

      {/* Khung Xem Trước Đối Chiếu Đề Xuất Từ Cáo Chao */}
      {proposal && (
        <div
          style={{
            marginTop: '0.12rem',
            padding: '0.62rem',
            borderRadius: '11px',
            background: 'var(--cs-card-bg)',
            border: '1.5px solid color-mix(in srgb, var(--cs-primary) 48%, var(--cs-border))',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.48rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <ChaoMascot state="success" theme={theme} width={36} height={36} />
              <div>
                <div style={{ fontSize: '0.77rem', fontWeight: 800, color: 'var(--cs-primary-ink)' }}>
                  Đề xuất từ Cáo Chao ({proposal.provider === 'google_api' ? 'Đám mây Google' : 'Cục bộ Offline'})
                </div>
                <div style={{ fontSize: '0.73rem', color: 'var(--cs-text-muted)' }}>
                  {proposal.director_note}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setProposal(null)}
              className="btn-secondary"
              style={{ minHeight: '25px', padding: '0.1rem 0.38rem' }}
              title="Đóng"
            >
              <X size={13} />
            </button>
          </div>

          {proposal.suggested_text && (
            <div className="responsive-2col" style={{ gap: '0.45rem', alignItems: 'stretch' }}>
              <div
                style={{
                  padding: '0.48rem 0.58rem',
                  borderRadius: '9px',
                  background: 'var(--cs-well-bg)',
                  border: '1px solid var(--cs-border)',
                  maxHeight: '175px',
                  overflowY: 'auto',
                  fontSize: '0.78rem',
                  lineHeight: 1.52,
                  whiteSpace: 'pre-wrap',
                  color: 'var(--cs-text-muted)',
                }}
              >
                <div style={{ fontSize: '0.66rem', fontWeight: 700, textTransform: 'uppercase', marginBottom: '0.2rem' }}>
                  Bản gốc
                </div>
                {proposal.original_text || '(Trống)'}
              </div>

              <div
                style={{
                  padding: '0.48rem 0.58rem',
                  borderRadius: '9px',
                  background: 'color-mix(in srgb, var(--cs-primary-soft) 45%, var(--cs-card-bg))',
                  border: '1px solid color-mix(in srgb, var(--cs-primary) 38%, var(--cs-border))',
                  maxHeight: '175px',
                  overflowY: 'auto',
                  fontSize: '0.8rem',
                  lineHeight: 1.55,
                  whiteSpace: 'pre-wrap',
                  color: 'var(--cs-text)',
                }}
              >
                <div
                  style={{
                    fontSize: '0.66rem',
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    color: 'var(--cs-primary-ink)',
                    marginBottom: '0.2rem',
                  }}
                >
                  Bản đề xuất
                </div>
                {renderHighlightedScriptPreview(proposal.suggested_text)}
              </div>
            </div>
          )}

          {Array.isArray(proposal.dictionary_suggestions) && proposal.dictionary_suggestions.length > 0 && (
            <div
              style={{
                padding: '0.48rem 0.58rem',
                borderRadius: '9px',
                background: 'var(--cs-well-bg)',
                border: '1px solid var(--cs-border)',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.35rem',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.35rem' }}>
                <span style={{ fontSize: '0.73rem', fontWeight: 700, color: 'var(--cs-text)' }}>
                  Gợi ý {proposal.dictionary_suggestions.length} phiên âm Từ điển:
                </span>
                <button
                  type="button"
                  disabled={savingPronDict || pronSavedDone}
                  onClick={handleQuickSavePronunciations}
                  className="btn-secondary"
                  style={{
                    minHeight: '26px',
                    padding: '0.12rem 0.54rem',
                    fontSize: '0.71rem',
                    borderColor: pronSavedDone ? 'var(--cs-success)' : 'var(--cs-primary)',
                    color: pronSavedDone ? 'var(--cs-success)' : 'var(--cs-primary-ink)',
                  }}
                >
                  {savingPronDict ? <Loader2 size={11} className="loader" /> : <Check size={11} />}
                  <span>{pronSavedDone ? 'Đã lưu!' : 'Lưu vào Từ điển'}</span>
                </button>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem' }}>
                {proposal.dictionary_suggestions.map((item) => {
                  const checked = Boolean(selectedPronTerms[item.term]);
                  return (
                    <label
                      key={item.term}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.28rem',
                        padding: '0.16rem 0.44rem',
                        borderRadius: '7px',
                        background: 'var(--cs-card-bg)',
                        border: `1px solid ${checked ? 'var(--cs-primary)' : 'var(--cs-border)'}`,
                        fontSize: '0.72rem',
                        cursor: 'pointer',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setSelectedPronTerms((prev) => ({
                            ...prev,
                            [item.term]: e.target.checked,
                          }))
                        }
                      />
                      <strong>{item.term}</strong>
                      <span style={{ color: 'var(--cs-text-muted)' }}>&rarr;</span>
                      <span style={{ color: 'var(--cs-primary-ink)', fontWeight: 600 }}>
                        {item.pronunciation}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '0.38rem' }}>
            <button
              type="button"
              onClick={() => setProposal(null)}
              className="btn-secondary"
              style={{ minHeight: '31px', padding: '0 0.68rem', fontSize: '0.74rem' }}
            >
              <span>Bỏ qua</span>
            </button>
            <button
              type="button"
              onClick={handleApplyProposal}
              className="btn-generate"
              style={{ width: 'auto', minHeight: '31px', padding: '0 0.85rem', fontSize: '0.75rem' }}
            >
              <Check size={13} />
              <span>Áp dụng</span>
            </button>
          </div>
        </div>
      )}

      {/* Modal Đúc Bộ Mẫu Cảm Xúc Thật 1-Chạm */}
      {showBakeModal &&
        createPortal(
          <div
            className="cs-modal-backdrop centered"
            onClick={(e) => {
              if (e.target === e.currentTarget && !isBakingBank) setShowBakeModal(false);
            }}
          >
            <div
              className="cs-popup-card wide"
              role="dialog"
              aria-modal="true"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="cs-popup-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                  <ChaoMascot
                    state={isBakingBank ? 'thinking' : bakeResult ? 'success' : 'hero'}
                    theme={theme}
                    width={48}
                    height={48}
                  />
                  <div>
                    <h3 className="cs-popup-title" style={{ margin: 0 }}>
                      Đúc Bộ Mẫu Cảm Xúc Thật Cho Nhân Vật
                    </h3>
                    <p className="cs-popup-sub" style={{ margin: '0.14rem 0 0' }}>
                      Tạo đủ bộ file .WAV cảm xúc thật phủ màu giọng nhân vật để dùng lâu dài cả khi Offline
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={isBakingBank}
                  onClick={() => setShowBakeModal(false)}
                  className="cs-popup-close"
                  aria-label="Đóng hộp thoại"
                >
                  <X size={15} />
                </button>
              </div>

              {!canUseCinematic && (
                <div className="license-warning-callout" style={{ marginBottom: '0.5rem' }}>
                  <AlertTriangle size={16} />
                  <span style={{ fontSize: '0.78rem' }}>
                    Cần kết nối Khóa Google API trong{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setShowBakeModal(false);
                        navigate('/settings#chao-ai-director');
                      }}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: 'var(--cs-primary-ink)',
                        fontWeight: 700,
                        textDecoration: 'underline',
                        cursor: 'pointer',
                        padding: 0,
                      }}
                    >
                      Cài đặt AI
                    </button>{' '}
                    để đúc lần đầu. Sau khi lưu, các mẫu .WAV hoạt động 100% Offline!
                  </span>
                </div>
              )}

              <div className="responsive-2col" style={{ gap: '0.55rem' }}>
                <div>
                  <label className="control-label">Nhân vật</label>
                  <select
                    className="control-select"
                    value={resolvedBakeProfile}
                    disabled={isBakingBank}
                    onChange={(e) => setBakeProfile(e.target.value)}
                  >
                    {profileKeys.map((pk) => (
                      <option key={pk} value={pk}>
                        {pk} ({Object.keys(profiles[pk]?.emotions || {}).length} sắc thái)
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="control-label">Gợi ý khí chất (Tùy chọn)</label>
                  <div style={{ display: 'flex', gap: '0.35rem' }}>
                    <input
                      type="text"
                      className="control-input"
                      value={bakePersonaNote}
                      disabled={isBakingBank}
                      onChange={(e) => setBakePersonaNote(e.target.value)}
                      placeholder="VD: Nữ MC truyền cảm, Tướng quân..."
                    />
                    <button
                      type="button"
                      disabled={isBakingBank || loadingBakePrompts || !isAiReady}
                      onClick={handleSuggestPersonaPrompts}
                      className="btn-secondary"
                      style={{ whiteSpace: 'nowrap', padding: '0 0.6rem' }}
                    >
                      {loadingBakePrompts ? <Loader2 size={13} className="loader" /> : <Sparkles size={13} />}
                      <span>Soạn mẫu</span>
                    </button>
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--cs-text)' }}>
                    Chọn sắc thái & câu thoại mẫu (6–9 giây/câu):
                  </span>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.73rem', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={bakeOverwrite}
                      disabled={isBakingBank}
                      onChange={(e) => setBakeOverwrite(e.target.checked)}
                    />
                    <span>Ghi đè nếu trùng tên</span>
                  </label>
                </div>

                {BAKEABLE_EMOTIONS.map((em) => {
                  const checked = bakeSelectedEmos.includes(em.id);
                  return (
                    <div
                      key={em.id}
                      style={{
                        padding: '0.42rem 0.55rem',
                        borderRadius: '9px',
                        background: checked ? 'var(--cs-well-bg)' : 'transparent',
                        border: `1px solid ${checked ? 'var(--cs-primary)' : 'var(--cs-border)'}`,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.28rem',
                      }}
                    >
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.38rem', fontSize: '0.77rem', fontWeight: 700, cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={isBakingBank}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setBakeSelectedEmos((prev) => [...prev, em.id]);
                            } else {
                              setBakeSelectedEmos((prev) => prev.filter((x) => x !== em.id));
                            }
                          }}
                        />
                        <span>{em.label}</span>
                      </label>
                      {checked && (
                        <input
                          type="text"
                          className="control-input"
                          disabled={isBakingBank}
                          value={bakePrompts[em.id] || ''}
                          onChange={(e) =>
                            setBakePrompts((prev) => ({ ...prev, [em.id]: e.target.value }))
                          }
                          style={{ minHeight: '31px', fontSize: '0.76rem' }}
                        />
                      )}
                    </div>
                  );
                })}
              </div>

              {bakeError && (
                <div className="license-alert-error">
                  <AlertTriangle size={15} />
                  <span>{bakeError}</span>
                </div>
              )}

              {bakeResult && (
                <div
                  style={{
                    padding: '0.54rem 0.68rem',
                    borderRadius: '10px',
                    background: 'var(--cs-success-surface)',
                    border: '1px solid color-mix(in srgb, var(--cs-success) 45%, var(--cs-border))',
                    fontSize: '0.77rem',
                    color: 'var(--cs-text)',
                  }}
                >
                  <strong>Hoàn tất!</strong> Đã lưu {bakeResult.baked_count} sắc thái thật vào{' '}
                  <strong>{bakeResult.profile_name}</strong>:{' '}
                  {(bakeResult.items || []).map((it) => it.label).join(', ')}.
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.45rem' }}>
                <button
                  type="button"
                  disabled={isBakingBank}
                  onClick={() => setShowBakeModal(false)}
                  className="btn-secondary"
                >
                  <span>Đóng</span>
                </button>
                <button
                  type="button"
                  disabled={isBakingBank || !canUseCinematic || bakeSelectedEmos.length === 0}
                  onClick={handleExecuteBakeBank}
                  className="btn-generate"
                  style={{ width: 'auto', padding: '0 1rem' }}
                >
                  {isBakingBank ? <Loader2 size={15} className="loader" /> : <Sparkles size={15} />}
                  <span>
                    {isBakingBank
                      ? `Đang đúc ${bakeSelectedEmos.length} sắc thái...`
                      : `Đúc & Lưu ${bakeSelectedEmos.length} Sắc Thái`}
                  </span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
