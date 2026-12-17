/**
 * ============================================================================
 * MODULE: components/ChaoDirectorBar.jsx
 * Thanh Trợ Lý "Đạo Diễn Cáo Chao AI" & Khung Đối Chiếu Đề Xuất Kịch Bản
 *   - Đại diện bởi linh vật Cáo Chao đeo tai nghe phòng thu chuyển đổi biểu cảm.
 *   - Hỗ trợ song song Trí tuệ Đám mây Google (API) & Bộ não Cục bộ Offline.
 *   - Cung cấp 4 công cụ: Đạo diễn cảm xúc tự động, Chuyển sang văn nói/Dịch SRT,
 *     Quét Từ điển phát âm & Từ nhạy cảm, và Đúc Bộ Mẫu Cảm Xúc Thật cho nhân vật.
 * ============================================================================
 */

import { useState, useEffect } from 'react';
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
  ChevronUp,
  Layers,
  AlertTriangle,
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
            padding: '0.06rem 0.36rem',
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
  const [showCustomPrompt, setShowCustomPrompt] = useState(false);
  const [customInstruction, setCustomInstruction] = useState('');
  const [proposal, setProposal] = useState(null);
  const [undoSnapshot, setUndoSnapshot] = useState(null);
  const [selectedPronTerms, setSelectedPronTerms] = useState({});
  const [savingPronDict, setSavingPronDict] = useState(false);
  const [pronSavedDone, setPronSavedDone] = useState(false);

  // Hộp thoại Đúc Bộ Mẫu Cảm Xúc Thật 1-Chạm cho nhân vật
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
    if (!showBakeModal || isBakingBank) return undefined;
    const onEsc = (ev) => {
      if (ev.key === 'Escape') setShowBakeModal(false);
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [showBakeModal, isBakingBank]);

  // Xác định biểu cảm sống động của Cáo Chao theo trạng thái công việc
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

  const brainBadgeText =
    activeBrain === 'google_api'
      ? 'Đám mây Google'
      : activeBrain === 'local_llm'
        ? 'Cục bộ Offline'
        : 'Chưa kết nối AI';

  const handleRunTask = async (taskType) => {
    if (disabled || busyTask) return;
    if (isLockedByLicense) {
      onNotice?.('Tính năng Đạo diễn Cáo Chao AI thuộc Gói VIP. Vui lòng liên hệ Admin để mở khóa.');
      return;
    }
    if (!isAiReady) {
      onNotice?.(
        'Đạo diễn Cáo Chao chưa được kết nối trí tuệ AI. Hãy bấm nút "Cài đặt AI" bên phải để nhập Google API Key hoặc tải Bộ não Cục bộ Offline.'
      );
      return;
    }
    if (!text.trim() && !(taskType === 'polish_spoken' && customInstruction.trim())) {
      onNotice?.('Vui lòng nhập lời thoại kịch bản (hoặc gõ yêu cầu sáng tác cho Cáo Chao) trước khi thực hiện.');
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
    setUndoSnapshot({
      text,
      scriptMode,
    });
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
    if (undoSnapshot.scriptMode) {
      setScriptMode(undoSnapshot.scriptMode);
    }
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

  const handleOpenBakeModal = async () => {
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

    // Khởi tạo sẵn bộ câu mồi mặc định, nếu AI sẵn sàng có thể bấm gợi ý theo tính cách nhân vật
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
        marginBottom: '0.58rem',
        borderRadius: '14px',
        background:
          'linear-gradient(135deg, color-mix(in srgb, var(--cs-primary-soft) 72%, var(--cs-card-bg)), var(--cs-card-bg))',
        border: '1px solid color-mix(in srgb, var(--cs-primary) 34%, var(--cs-border))',
        padding: '0.56rem 0.68rem',
        display: 'flex',
        flexDirection: 'column',
        gap: '0.48rem',
      }}
    >
      {/* Hàng 1: Avatar Cáo Chao + Trạng thái Bộ Não + Công tắc Diễn xuất Điện ảnh + Cài đặt */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '0.45rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.52rem', minWidth: 0 }}>
          <div
            style={{
              position: 'relative',
              width: '38px',
              height: '38px',
              borderRadius: '11px',
              background: 'var(--cs-card-bg)',
              border: '1.5px solid color-mix(in srgb, var(--cs-primary) 48%, var(--cs-border))',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'hidden',
              flexShrink: 0,
              boxShadow: '0 3px 10px rgba(14, 165, 233, 0.14)',
            }}
            title="Đạo Diễn Cáo Chao — Trợ lý biên tập cảm xúc & diễn xuất giọng nói"
          >
            <ChaoMascot
              state={mascotState}
              theme={theme}
              width={36}
              height={36}
              loading="eager"
            />
          </div>

          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.38rem', flexWrap: 'wrap' }}>
              <span
                style={{
                  fontSize: '0.8rem',
                  fontWeight: 800,
                  color: 'var(--cs-text)',
                  letterSpacing: '-0.01em',
                }}
              >
                Đạo Diễn Cáo Chao
              </span>

              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.24rem',
                  padding: '0.1rem 0.44rem',
                  borderRadius: '999px',
                  fontSize: '0.67rem',
                  fontWeight: 700,
                  background: isAiReady
                    ? 'color-mix(in srgb, var(--cs-success) 15%, var(--cs-card-bg))'
                    : 'var(--cs-well-bg)',
                  color: isAiReady ? 'var(--cs-success)' : 'var(--cs-text-muted)',
                  border: `1px solid ${
                    isAiReady
                      ? 'color-mix(in srgb, var(--cs-success) 38%, var(--cs-border))'
                      : 'var(--cs-border)'
                  }`,
                }}
              >
                <span
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: '50%',
                    background: isAiReady ? 'var(--cs-success)' : 'var(--cs-text-subtle)',
                  }}
                />
                <span>{brainBadgeText}</span>
              </span>
            </div>
            <div
              style={{
                fontSize: '0.7rem',
                color: 'var(--cs-text-muted)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {busyTask
                ? 'Cáo Chao đang đọc kịch bản và đặt điểm nhấn cảm xúc...'
                : cinematicActing && canUseCinematic
                  ? 'Đang bật Giọng Điện Ảnh: Diễn xuất giàu cảm xúc rồi phủ màu giọng nhân vật'
                  : 'Tự thêm nhịp thở, thẻ diễn xuất, làm mượt văn nói & đúc mẫu cảm xúc thật'}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
          {/* Công tắc Giọng Diễn Xuất Điện Ảnh (Google Flow Prosody + Character Timbre) */}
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
                  'Chế độ Diễn xuất Điện ảnh cần Khóa kết nối Google API. Hãy nhập Khóa miễn phí trong Cài đặt AI!'
                );
                return;
              }
              setCinematicActing((prev) => !prev);
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.32rem',
              minHeight: '30px',
              padding: '0.18rem 0.6rem',
              borderRadius: '999px',
              fontSize: '0.72rem',
              fontWeight: 700,
              cursor: disabled ? 'not-allowed' : 'pointer',
              background:
                cinematicActing && canUseCinematic
                  ? 'var(--cs-cta-gradient)'
                  : 'var(--cs-card-bg)',
              color: cinematicActing && canUseCinematic ? 'var(--cs-cta-text)' : 'var(--cs-text)',
              border: `1px solid ${
                cinematicActing && canUseCinematic ? 'var(--cs-primary)' : 'var(--cs-border)'
              }`,
              boxShadow:
                cinematicActing && canUseCinematic
                  ? 'var(--cs-cta-shadow)'
                  : 'none',
              transition: 'all 0.16s ease',
            }}
            title="Khi bật: Tạo ngữ điệu diễn xuất cảm xúc thật trên đám mây rồi phủ 100% màu giọng nhân vật đang chọn"
          >
            <Film size={12} />
            <span>Diễn xuất Điện ảnh: {cinematicActing && canUseCinematic ? 'BẬT' : 'TẮT'}</span>
          </button>

          {undoSnapshot && (
            <button
              type="button"
              onClick={handleUndoProposal}
              disabled={disabled || Boolean(busyTask)}
              className="btn-secondary"
              style={{
                minHeight: '30px',
                padding: '0.18rem 0.54rem',
                fontSize: '0.71rem',
                borderRadius: '999px',
              }}
              title="Khôi phục lại kịch bản trước khi áp dụng đề xuất của Cáo Chao"
            >
              <RotateCcw size={12} />
              <span>Hoàn tác</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => navigate('/settings#chao-ai-director')}
            className="btn-secondary"
            style={{
              minHeight: '30px',
              padding: '0.18rem 0.54rem',
              fontSize: '0.71rem',
              borderRadius: '999px',
              borderColor: !isAiReady ? 'var(--cs-primary)' : undefined,
              color: !isAiReady ? 'var(--cs-primary-ink)' : undefined,
            }}
            title="Cấu hình Google API Key hoặc tải Bộ não Cục bộ Offline"
          >
            <SettingsIcon size={12} />
            <span>{isAiReady ? 'Não AI' : 'Cài đặt AI'}</span>
          </button>
        </div>
      </div>

      {/* Hàng 2: Các nút hành động 1 chạm của Đạo Diễn Cáo Chao */}
      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.34rem' }}>
        <button
          type="button"
          disabled={disabled || Boolean(busyTask)}
          onClick={() => handleRunTask('act_direct')}
          className="btn-secondary"
          style={{
            minHeight: '31px',
            padding: '0.2rem 0.62rem',
            fontSize: '0.73rem',
            fontWeight: 700,
            background: 'var(--cs-card-bg)',
            borderColor: 'color-mix(in srgb, var(--cs-primary) 42%, var(--cs-border))',
            color: 'var(--cs-primary-ink)',
          }}
          title="Tự động phân tích tâm lý câu thoại, thêm dấu ngắt hơi, chèn thẻ [thở dài]/[nghẹn giọng] và phân vai hội thoại"
        >
          {busyTask === 'act_direct' ? <Loader2 size={13} className="loader" /> : <Sparkles size={13} />}
          <span>
            {scriptMode === 'dialogue'
              ? 'Đạo diễn Đa Vai & Cảm xúc'
              : 'Tự thêm Cảm xúc & Nhịp thở'}
          </span>
        </button>

        <button
          type="button"
          disabled={disabled || Boolean(busyTask)}
          onClick={() => handleRunTask('polish_spoken')}
          className="btn-secondary"
          style={{
            minHeight: '31px',
            padding: '0.2rem 0.58rem',
            fontSize: '0.73rem',
            background: 'var(--cs-card-bg)',
          }}
          title="Chuyển văn viết khô khan sang lời kể chuyện/thoại đời thường tự nhiên (giữ nguyên mốc giờ nếu là .SRT)"
        >
          {busyTask === 'polish_spoken' ? <Loader2 size={13} className="loader" /> : <BookOpen size={13} />}
          <span>{scriptMode === 'srt' ? 'Làm mượt khớp giây .SRT' : 'Chuyển sang Văn nói'}</span>
        </button>

        <button
          type="button"
          disabled={disabled || Boolean(busyTask)}
          onClick={() => handleRunTask('scan_dict_and_safety')}
          className="btn-secondary"
          style={{
            minHeight: '31px',
            padding: '0.2rem 0.58rem',
            fontSize: '0.73rem',
            background: 'var(--cs-card-bg)',
          }}
          title="Tự tìm từ tiếng Anh gợi ý phiên âm Tiếng Việt & viết lại mượt nghĩa các câu dính từ hạn chế TikTok/YouTube"
        >
          {busyTask === 'scan_dict_and_safety' ? (
            <Loader2 size={13} className="loader" />
          ) : (
            <ShieldCheck size={13} />
          )}
          <span>Đề xuất Phiên âm & Lách từ cấm</span>
        </button>

        <button
          type="button"
          disabled={disabled || Boolean(busyTask)}
          onClick={handleOpenBakeModal}
          className="btn-secondary"
          style={{
            minHeight: '31px',
            padding: '0.2rem 0.58rem',
            fontSize: '0.73rem',
            background: 'var(--cs-card-bg)',
          }}
          title="Đúc 1 chạm trọn bộ 6 file mẫu cảm xúc thật (.wav) lưu vào nhân vật để chạy Offline cũng giàu cảm xúc"
        >
          <Layers size={13} style={{ color: 'var(--cs-primary-ink)' }} />
          <span>Đúc Bộ Mẫu Cảm Xúc</span>
        </button>

        <button
          type="button"
          disabled={disabled || Boolean(busyTask)}
          onClick={() => setShowCustomPrompt((v) => !v)}
          className="tag-pill"
          style={{
            minHeight: '31px',
            padding: '0.18rem 0.55rem',
            fontSize: '0.72rem',
            background: showCustomPrompt ? 'var(--cs-primary-soft)' : 'var(--cs-card-bg)',
            marginLeft: 'auto',
          }}
          title="Gõ yêu cầu biên tập, dịch thuật hoặc sáng tác riêng cho Đạo diễn Cáo Chao"
        >
          <span>Giao việc riêng</span>
          {showCustomPrompt ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
        </button>
      </div>

      {/* Ô nhập lệnh tự do cho Đạo Diễn Cáo Chao */}
      {showCustomPrompt && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.38rem',
            flexWrap: 'wrap',
            paddingTop: '0.12rem',
          }}
        >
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
            placeholder="VD: Viết lại theo giọng review phim hồi hộp, dịch sang Tiếng Việt khớp khẩu hình, viết đoạn mở đầu..."
            style={{
              flex: '1 1 240px',
              minHeight: '34px',
              fontSize: '0.79rem',
              background: 'var(--cs-card-bg)',
            }}
          />
          <button
            type="button"
            disabled={disabled || Boolean(busyTask) || (!customInstruction.trim() && !text.trim())}
            onClick={() => handleRunTask('polish_spoken')}
            className="btn-generate"
            style={{
              width: 'auto',
              minHeight: '34px',
              padding: '0 0.8rem',
              fontSize: '0.76rem',
            }}
          >
            {busyTask ? <Loader2 size={13} className="loader" /> : <Send size={13} />}
            <span>Nhờ Cáo Chao thực hiện</span>
          </button>
        </div>
      )}

      {/* Khung Xem Trước Đối Chiếu Đề Xuất Từ Cáo Chao (Bản Gốc vs Bản Đề Xuất) */}
      {proposal && (
        <div
          style={{
            marginTop: '0.18rem',
            padding: '0.68rem',
            borderRadius: '12px',
            background: 'var(--cs-card-bg)',
            border: '1.5px solid color-mix(in srgb, var(--cs-primary) 50%, var(--cs-border))',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.55rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '0.5rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <ChaoMascot state="success" theme={theme} width={42} height={42} />
              <div>
                <div style={{ fontSize: '0.79rem', fontWeight: 800, color: 'var(--cs-primary-ink)' }}>
                  Đề xuất từ Đạo Diễn Cáo Chao ({proposal.provider === 'google_api' ? 'Đám mây Google' : 'Cục bộ Offline'})
                </div>
                <div style={{ fontSize: '0.75rem', color: 'var(--cs-text-muted)' }}>
                  {proposal.director_note}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setProposal(null)}
              className="btn-secondary"
              style={{ minHeight: '26px', padding: '0.15rem 0.42rem' }}
              title="Đóng bản đề xuất"
            >
              <X size={13} />
            </button>
          </div>

          {proposal.suggested_text && (
            <div
              className="responsive-2col"
              style={{ gap: '0.5rem', alignItems: 'stretch' }}
            >
              <div
                style={{
                  padding: '0.52rem 0.62rem',
                  borderRadius: '10px',
                  background: 'var(--cs-well-bg)',
                  border: '1px solid var(--cs-border)',
                  maxHeight: '185px',
                  overflowY: 'auto',
                  fontSize: '0.79rem',
                  lineHeight: 1.55,
                  whiteSpace: 'pre-wrap',
                  color: 'var(--cs-text-muted)',
                }}
              >
                <div style={{ fontSize: '0.68rem', fontWeight: 700, textTransform: 'uppercase', marginBottom: '0.25rem' }}>
                  Bản hiện tại
                </div>
                {proposal.original_text || '(Trống)'}
              </div>

              <div
                style={{
                  padding: '0.52rem 0.62rem',
                  borderRadius: '10px',
                  background: 'color-mix(in srgb, var(--cs-primary-soft) 45%, var(--cs-card-bg))',
                  border: '1px solid color-mix(in srgb, var(--cs-primary) 38%, var(--cs-border))',
                  maxHeight: '185px',
                  overflowY: 'auto',
                  fontSize: '0.81rem',
                  lineHeight: 1.58,
                  whiteSpace: 'pre-wrap',
                  color: 'var(--cs-text)',
                }}
              >
                <div
                  style={{
                    fontSize: '0.68rem',
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    color: 'var(--cs-primary-ink)',
                    marginBottom: '0.25rem',
                  }}
                >
                  Bản Cáo Chao đề xuất
                </div>
                {renderHighlightedScriptPreview(proposal.suggested_text)}
              </div>
            </div>
          )}

          {/* Bảng gợi ý thêm nhanh Từ điển phát âm (nếu có) */}
          {Array.isArray(proposal.dictionary_suggestions) && proposal.dictionary_suggestions.length > 0 && (
            <div
              style={{
                padding: '0.52rem 0.62rem',
                borderRadius: '10px',
                background: 'var(--cs-well-bg)',
                border: '1px solid var(--cs-border)',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.38rem',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem' }}>
                <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--cs-text)' }}>
                  Phát hiện {proposal.dictionary_suggestions.length} từ nước ngoài / viết tắt nên lưu vào Từ điển phát âm:
                </span>
                <button
                  type="button"
                  disabled={savingPronDict || pronSavedDone}
                  onClick={handleQuickSavePronunciations}
                  className="btn-secondary"
                  style={{
                    minHeight: '28px',
                    padding: '0.15rem 0.6rem',
                    fontSize: '0.72rem',
                    borderColor: pronSavedDone ? 'var(--cs-success)' : 'var(--cs-primary)',
                    color: pronSavedDone ? 'var(--cs-success)' : 'var(--cs-primary-ink)',
                  }}
                >
                  {savingPronDict ? (
                    <Loader2 size={12} className="loader" />
                  ) : (
                    <Check size={12} />
                  )}
                  <span>{pronSavedDone ? 'Đã lưu vào Từ điển!' : 'Lưu các từ đã chọn vào Từ điển'}</span>
                </button>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.34rem' }}>
                {proposal.dictionary_suggestions.map((item) => {
                  const checked = Boolean(selectedPronTerms[item.term]);
                  return (
                    <label
                      key={item.term}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.3rem',
                        padding: '0.2rem 0.48rem',
                        borderRadius: '8px',
                        background: 'var(--cs-card-bg)',
                        border: `1px solid ${checked ? 'var(--cs-primary)' : 'var(--cs-border)'}`,
                        fontSize: '0.73rem',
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

          <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '0.42rem' }}>
            <button
              type="button"
              onClick={() => setProposal(null)}
              className="btn-secondary"
              style={{ minHeight: '33px', padding: '0 0.75rem', fontSize: '0.76rem' }}
            >
              <span>Giữ bản cũ</span>
            </button>

            <button
              type="button"
              onClick={handleApplyProposal}
              className="btn-generate"
              style={{ width: 'auto', minHeight: '33px', padding: '0 0.95rem', fontSize: '0.77rem' }}
            >
              <Check size={14} />
              <span>Áp dụng vào Kịch bản</span>
            </button>
          </div>
        </div>
      )}

      {/* Modal Đúc Bộ Mẫu Cảm Xúc Thật 1-Chạm cho Nhân Vật */}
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
                    width={52}
                    height={52}
                  />
                  <div>
                    <h3 className="cs-popup-title" style={{ margin: 0 }}>
                      Đúc Bộ Mẫu Cảm Xúc Thật Cho Nhân Vật
                    </h3>
                    <p className="cs-popup-sub" style={{ margin: '0.16rem 0 0' }}>
                      Dùng ngữ điệu Diễn xuất Điện ảnh phủ màu giọng nhân vật để tạo đủ bộ file .WAV cảm xúc dùng lâu dài cả khi Offline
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
                <div className="license-warning-callout" style={{ marginBottom: '0.75rem' }}>
                  <AlertTriangle size={16} />
                  <span style={{ fontSize: '0.78rem' }}>
                    Để đúc nguồn diễn xuất cảm xúc thật lần đầu cho nhân vật, bạn cần nhập Khóa Google API trong trang{' '}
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
                    </button>
                    . Sau khi đúc xong, các mẫu .WAV này lưu vĩnh viễn trên máy để dùng 100% Offline!
                  </span>
                </div>
              )}

              <div className="responsive-2col" style={{ gap: '0.6rem', marginBottom: '0.65rem' }}>
                <div>
                  <label className="control-label">Nhân vật cần bổ sung cảm xúc</label>
                  <select
                    className="control-select"
                    value={resolvedBakeProfile}
                    disabled={isBakingBank}
                    onChange={(e) => setBakeProfile(e.target.value)}
                  >
                    {profileKeys.map((pk) => (
                      <option key={pk} value={pk}>
                        {pk} ({Object.keys(profiles[pk]?.emotions || {}).length} sắc thái hiện có)
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="control-label">Mô tả khí chất riêng (Tùy chọn)</label>
                  <div style={{ display: 'flex', gap: '0.35rem' }}>
                    <input
                      type="text"
                      className="control-input"
                      value={bakePersonaNote}
                      disabled={isBakingBank}
                      onChange={(e) => setBakePersonaNote(e.target.value)}
                      placeholder="VD: Nữ MC truyền cảm, Tướng quân cổ trang..."
                    />
                    <button
                      type="button"
                      disabled={isBakingBank || loadingBakePrompts || !isAiReady}
                      onClick={handleSuggestPersonaPrompts}
                      className="btn-secondary"
                      style={{ whiteSpace: 'nowrap', padding: '0 0.65rem' }}
                      title="Nhờ Cáo Chao tự viết 6 câu thoại mẫu hợp với tên và tính cách nhân vật này"
                    >
                      {loadingBakePrompts ? <Loader2 size={13} className="loader" /> : <Sparkles size={13} />}
                      <span>Soạn câu mồi</span>
                    </button>
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', marginBottom: '0.75rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '0.77rem', fontWeight: 700, color: 'var(--cs-text)' }}>
                    Chọn các sắc thái muốn đúc & chỉnh câu thoại mẫu (6–9 giây/câu):
                  </span>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.32rem', fontSize: '0.74rem', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={bakeOverwrite}
                      disabled={isBakingBank}
                      onChange={(e) => setBakeOverwrite(e.target.checked)}
                    />
                    <span>Ghi đè nếu trùng tên sắc thái cũ</span>
                  </label>
                </div>

                {BAKEABLE_EMOTIONS.map((em) => {
                  const checked = bakeSelectedEmos.includes(em.id);
                  return (
                    <div
                      key={em.id}
                      style={{
                        padding: '0.48rem 0.6rem',
                        borderRadius: '10px',
                        background: checked ? 'var(--cs-well-bg)' : 'transparent',
                        border: `1px solid ${checked ? 'var(--cs-primary)' : 'var(--cs-border)'}`,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.32rem',
                      }}
                    >
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer' }}>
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
                          style={{ minHeight: '32px', fontSize: '0.77rem' }}
                        />
                      )}
                    </div>
                  );
                })}
              </div>

              {bakeError && (
                <div className="license-alert-error" style={{ marginBottom: '0.65rem' }}>
                  <AlertTriangle size={15} />
                  <span>{bakeError}</span>
                </div>
              )}

              {bakeResult && (
                <div
                  style={{
                    padding: '0.58rem 0.7rem',
                    marginBottom: '0.65rem',
                    borderRadius: '10px',
                    background: 'var(--cs-success-surface)',
                    border: '1px solid color-mix(in srgb, var(--cs-success) 45%, var(--cs-border))',
                    fontSize: '0.78rem',
                    color: 'var(--cs-text)',
                  }}
                >
                  <strong>Hoàn tất!</strong> Đã lưu {bakeResult.baked_count} mẫu cảm xúc thật vào nhân vật{' '}
                  <strong>{bakeResult.profile_name}</strong>:{' '}
                  {(bakeResult.items || []).map((it) => it.label).join(', ')}. Từ giờ bạn có thể chọn ngay trong ô Sắc thái kể cả khi chạy Offline!
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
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
                  style={{ width: 'auto', padding: '0 1.1rem' }}
                >
                  {isBakingBank ? <Loader2 size={15} className="loader" /> : <Sparkles size={15} />}
                  <span>
                    {isBakingBank
                      ? `Cáo Chao đang diễn xuất & đúc ${bakeSelectedEmos.length} sắc thái...`
                      : `Đúc & Lưu ${bakeSelectedEmos.length} Sắc Thái Thật`}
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
