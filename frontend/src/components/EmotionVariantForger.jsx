/**
 * ============================================================================
 * MODULE: components/EmotionVariantForger.jsx
 * Thiết Kế & Đúc Biến Thể Cảm Xúc Từ Giọng Gốc (Multi-Take & Custom Tagging)
 *   1. Chọn Giọng gốc từ Kho Giọng hoặc Tải file / Thu Micro mới.
 *   2. Chọn nhóm cảm xúc đích (Nhẹ nhàng, Xúc động, Buồn, Vui, Hào hứng...),
 *      tự động gợi ý câu mẫu hợp ngữ điệu (cho phép sửa tự do) + tùy chọn chỉnh tay
 *      Cao độ giữ Formant, Độ rung cảm xúc, Độ ấm/hơi thở & Tốc độ.
 *   3. Mỗi lượt bấm sinh ra 3 phương án (3 Option) có ngữ điệu & nhấn nhá khác nhau;
 *      bấm "Tạo thêm 3 phương án mới" luôn sinh bộ mới không trùng lặp, giữ nguyên
 *      lịch sử phiên để nghe đối chiếu và gắn nhiều Tag (VD: Nhẹ nhàng 1, Nhẹ nhàng 2).
 * ============================================================================
 */

import { useState, useMemo } from 'react';
import {
  Sparkles,
  Loader2,
  RefreshCw,
  Check,
  Tag,
  Sliders,
  Upload,
  Mic,
  X,
  Download,
  PlusCircle,
  Volume2,
} from 'lucide-react';
import {
  apiFetch,
  buildApiUrl,
  EMOTION_OPTIONS,
  VOICE_CATEGORY_OPTIONS,
  getProfileEmotionLabel,
} from '../services/api';
import VoiceMicRecorder from './VoiceMicRecorder';
import OceanAudioPlayer from './OceanAudioPlayer';

const FORGEABLE_EMOTIONS = EMOTION_OPTIONS.filter((e) => e.id !== 'normal').concat(
  EMOTION_OPTIONS.filter((e) => e.id === 'normal')
);

function computeSuggestedTagLabel(profiles, charName, baseEmoId) {
  const emoObj = EMOTION_OPTIONS.find((e) => e.id === baseEmoId) || EMOTION_OPTIONS[1];
  const baseShort = emoObj.shortLabel || 'Nhẹ nhàng';
  const entry = charName && profiles?.[charName] ? profiles[charName] : null;
  if (!entry || !entry.emotions) return baseShort;

  const emoKeys = Object.keys(entry.emotions);
  const labelsMap = entry.emotion_labels || {};
  let matchingCount = 0;
  for (const ek of emoKeys) {
    if (ek === baseEmoId || ek.startsWith(`${baseEmoId}_`)) {
      matchingCount += 1;
    } else if (labelsMap[ek]?.base_emotion === baseEmoId) {
      matchingCount += 1;
    }
  }
  if (matchingCount === 0) return baseShort;
  return `${baseShort} ${matchingCount + 1}`;
}

export default function EmotionVariantForger({
  profiles = {},
  initialProfile = '',
  isModal = false,
  onClose,
  onVariantSaved,
}) {
  const profileKeys = useMemo(() => Object.keys(profiles || {}), [profiles]);

  // 1. Nguồn giọng gốc
  const [sourceMode, setSourceMode] = useState('library'); // 'library' | 'upload' | 'mic'
  const [rootProfileChoice, setRootProfileChoice] = useState(() => initialProfile || '');
  const [sourceEmotion, setSourceEmotion] = useState('normal');
  const [uploadFile, setUploadFile] = useState(null);
  const [uploadConsent, setUploadConsent] = useState(false);

  const rootProfile =
    rootProfileChoice && profiles[rootProfileChoice]
      ? rootProfileChoice
      : initialProfile && profiles[initialProfile]
        ? initialProfile
        : profileKeys[0] || '';

  // 2. Cảm xúc đích, câu mẫu nghe thử & tinh chỉnh kỹ thuật
  const [baseEmotion, setBaseEmotion] = useState('gentle');
  const [promptIdx, setPromptIdx] = useState(0);
  const [previewText, setPreviewText] = useState(
    () => EMOTION_OPTIONS.find((e) => e.id === 'gentle')?.prompts?.[0] || ''
  );
  const [isCustomText, setIsCustomText] = useState(false);

  const [autoTune, setAutoTune] = useState(true);
  const [showManualSliders, setShowManualSliders] = useState(false);
  const [pitchSemi, setPitchSemi] = useState(-0.25);
  const [warmthBreath, setWarmthBreath] = useState(0.58);
  const [tremorLevel, setTremorLevel] = useState(0.0);
  const [speedVal, setSpeedVal] = useState(0.93);

  // 3. Lịch sử các phương án sinh ra trong phiên & trạng thái gắn Tag
  const [roundCounter, setRoundCounter] = useState(0);
  const [generatedOptions, setGeneratedOptions] = useState([]);
  const [selectedTakeId, setSelectedTakeId] = useState('');
  const [isForging, setIsForging] = useState(false);
  const [forgeError, setForgeError] = useState('');

  // 4. Lưu & gắn Tag
  const [saveMode, setSaveMode] = useState('attach_emotion'); // 'attach_emotion' | 'new_profile'
  const [targetSaveCharChoice, setTargetSaveCharChoice] = useState('');
  const [customTagInput, setCustomTagInput] = useState('');
  const [tagManuallyEdited, setTagManuallyEdited] = useState(false);
  const [slotMode, setSlotMode] = useState('auto_new'); // 'auto_new' | 'overwrite'
  const [newCharName, setNewCharName] = useState('');
  const [newCharCategory, setNewCharCategory] = useState('');
  const [isSavingTag, setIsSavingTag] = useState(false);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState('');
  const [savedBadgesByTake, setSavedBadgesByTake] = useState({});

  const targetSaveChar =
    sourceMode === 'library'
      ? targetSaveCharChoice && profiles[targetSaveCharChoice]
        ? targetSaveCharChoice
        : rootProfile
      : targetSaveCharChoice || rootProfile;

  const activeEmoMeta = useMemo(
    () => EMOTION_OPTIONS.find((e) => e.id === baseEmotion) || EMOTION_OPTIONS[1],
    [baseEmotion]
  );

  const selectedOption = useMemo(
    () => generatedOptions.find((o) => o.take_id === selectedTakeId) || generatedOptions[0] || null,
    [generatedOptions, selectedTakeId]
  );

  const autoSuggestedTag = useMemo(
    () =>
      computeSuggestedTagLabel(
        profiles,
        targetSaveChar,
        selectedOption?.base_emotion || baseEmotion
      ),
    [profiles, targetSaveChar, selectedOption, baseEmotion]
  );

  const tagLabel = tagManuallyEdited ? customTagInput : autoSuggestedTag;

  const handleSelectBaseEmotion = (emoId) => {
    setBaseEmotion(emoId);
    const found = EMOTION_OPTIONS.find((e) => e.id === emoId);
    if (found?.defaultRecipe) {
      setPitchSemi(found.defaultRecipe.pitch);
      setWarmthBreath(found.defaultRecipe.warmth);
      setTremorLevel(found.defaultRecipe.tremor);
      setSpeedVal(found.defaultRecipe.speed);
    }
    if (!isCustomText && found?.prompts?.length) {
      setPromptIdx(0);
      setPreviewText(found.prompts[0]);
    }
    setTagManuallyEdited(false);
    setSaveSuccessMsg('');
  };

  const handleCycleSuggestedPrompt = () => {
    const list = activeEmoMeta?.prompts || [];
    if (list.length === 0) return;
    const nextIdx = (promptIdx + 1) % list.length;
    setPromptIdx(nextIdx);
    setPreviewText(list[nextIdx]);
    setIsCustomText(false);
  };

  const handleForgeThreeOptions = async () => {
    if (isForging) return;
    setForgeError('');
    setSaveSuccessMsg('');

    if (sourceMode === 'library') {
      if (!rootProfile) {
        setForgeError('Vui lòng chọn Nhân vật gốc trong Kho giọng.');
        return;
      }
    } else {
      if (!uploadFile) {
        setForgeError('Vui lòng chọn file âm thanh hoặc thu âm Micro làm giọng gốc.');
        return;
      }
      if (!uploadConsent) {
        setForgeError('Vui lòng tích xác nhận quyền sử dụng hợp pháp đối với giọng mẫu tải lên.');
        return;
      }
    }

    const nextRound = roundCounter + 1;
    setIsForging(true);
    try {
      const fd = new FormData();
      fd.append('base_emotion', baseEmotion);
      fd.append('option_count', '3');
      fd.append('round_index', String(nextRound));
      fd.append('auto_tune', autoTune ? 'true' : 'false');
      if (previewText.trim()) {
        fd.append('preview_text', previewText.trim());
      }
      if (!autoTune) {
        fd.append('pitch_semitones', String(pitchSemi));
        fd.append('warmth_breath', String(warmthBreath));
        fd.append('tremor_intensity', String(tremorLevel));
        fd.append('speed', String(speedVal));
      }

      if (sourceMode === 'library') {
        fd.append('sample_name', rootProfile);
        fd.append('source_emotion', sourceEmotion || 'normal');
      } else {
        fd.append('file', uploadFile);
        fd.append('voice_consent', 'true');
      }

      const res = await apiFetch('/api/emotions/forge', {
        method: 'POST',
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || 'Không thể sinh biến thể cảm xúc. Vui lòng thử lại.');
      }

      const newItems = (data.options || []).map((opt) => ({
        ...opt,
        round_number: nextRound,
      }));

      setRoundCounter(nextRound);
      setGeneratedOptions((prev) => [...newItems, ...prev].slice(0, 12));
      if (newItems.length > 0) {
        setSelectedTakeId(newItems[0].take_id);
        setTagManuallyEdited(false);
        if (sourceMode === 'library' && rootProfile) {
          setTargetSaveCharChoice(rootProfile);
          setNewCharName(`${rootProfile} - ${computeSuggestedTagLabel(profiles, rootProfile, baseEmotion)}`);
        }
      }
    } catch (err) {
      setForgeError(err.message || 'Lỗi khi tạo phương án cảm xúc.');
    } finally {
      setIsForging(false);
    }
  };

  const handleSaveTaggedVariant = async () => {
    if (!selectedOption || isSavingTag) return;
    setForgeError('');
    setSaveSuccessMsg('');

    const cleanTargetChar = targetSaveChar.trim();
    const cleanTag = tagLabel.trim();

    if (saveMode === 'attach_emotion') {
      if (!cleanTargetChar) {
        setForgeError('Vui lòng chọn hoặc nhập tên Nhân vật gốc để gắn Tag cảm xúc.');
        return;
      }
      if (!cleanTag) {
        setForgeError('Vui lòng nhập tên Tag cảm xúc (ví dụ: Nhẹ nhàng 1, Nhẹ nhàng 2, Hào hứng...).');
        return;
      }
    } else if (!newCharName.trim()) {
      setForgeError('Vui lòng đặt tên cho Nhân vật độc lập mới.');
      return;
    }

    setIsSavingTag(true);
    try {
      const res = await apiFetch('/api/emotions/forge/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          take_id: selectedOption.take_id,
          save_mode: saveMode,
          target_profile_name: cleanTargetChar,
          tag_label: cleanTag,
          slot_mode: slotMode,
          new_profile_name: newCharName.trim(),
          category: newCharCategory,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || 'Không thể lưu Tag cảm xúc.');
      }

      const saved = data.saved || {};
      const badgeLabel =
        saved.save_mode === 'new_profile'
          ? `Nhân vật: ${saved.profile_name}`
          : `${saved.profile_name} • ${saved.tag_label}`;

      setSavedBadgesByTake((prev) => ({
        ...prev,
        [selectedOption.take_id]: badgeLabel,
      }));
      setTagManuallyEdited(false);

      if (saved.save_mode === 'new_profile') {
        setSaveSuccessMsg(`Đã tạo nhân vật độc lập "${saved.profile_name}" trong Kho giọng!`);
      } else {
        setSaveSuccessMsg(
          `Đã gắn Tag "${saved.tag_label}" vào nhân vật "${saved.profile_name}". Có thể chọn dùng ngay ở ô Sắc thái hoặc viết [${saved.profile_name} | ${saved.tag_label}]: ... trong Đa Vai!`
        );
      }

      onVariantSaved?.(saved, data.profiles || null);
    } catch (err) {
      setForgeError(err.message || 'Lỗi khi lưu sắc thái cảm xúc.');
    } finally {
      setIsSavingTag(false);
    }
  };

  const activeCharEmotions = useMemo(() => {
    const targetName = sourceMode === 'library' ? rootProfile : targetSaveChar;
    const entry = targetName && profiles[targetName] ? profiles[targetName] : null;
    if (!entry?.emotions) return [];
    return Object.keys(entry.emotions).map((ek) => ({
      id: ek,
      label: getProfileEmotionLabel(entry, ek),
    }));
  }, [profiles, rootProfile, targetSaveChar, sourceMode]);

  const quickTagSuggestions = useMemo(() => {
    const emoId = selectedOption?.base_emotion || baseEmotion;
    const emoShort =
      EMOTION_OPTIONS.find((e) => e.id === emoId)?.shortLabel || 'Nhẹ nhàng';
    const baseAuto = computeSuggestedTagLabel(profiles, targetSaveChar, emoId);
    const extras =
      emoId === 'gentle'
        ? [`${emoShort} 1`, `${emoShort} 2`, 'Tâm sự êm dịu', 'Kể chuyện đêm']
        : emoId === 'emotional'
          ? [`${emoShort} 1`, `${emoShort} 2`, 'Nghẹn ngào', 'Tự sự sâu lắng']
          : emoId === 'excited'
            ? [`${emoShort} 1`, `${emoShort} 2`, 'Hào hứng mở màn', 'Review sôi nổi']
            : emoId === 'sad'
              ? [`${emoShort} 1`, `${emoShort} 2`, 'Buồn sâu lắng', 'Hoài niệm']
              : emoId === 'happy'
                ? [`${emoShort} 1`, `${emoShort} 2`, 'Vui tươi tự nhiên']
                : [`${emoShort} 1`, `${emoShort} 2`];
    return Array.from(new Set([baseAuto, ...extras])).slice(0, 5);
  }, [profiles, targetSaveChar, baseEmotion, selectedOption]);

  const cardBody = (
    <div
      className={isModal ? 'studio-card' : ''}
      style={
        isModal
          ? {
              width: '100%',
              maxWidth: '1020px',
              maxHeight: '90vh',
              overflowY: 'auto',
              padding: '1.15rem 1.25rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.9rem',
            }
          : {
              display: 'flex',
              flexDirection: 'column',
              gap: '1rem',
            }
      }
    >
      {/* Thanh tiêu đề khi mở dạng Cửa sổ trong Bước 01 Phòng thu */}
      {isModal && (
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: '0.75rem',
            paddingBottom: '0.65rem',
            borderBottom: '1px solid var(--cs-border)',
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
              <Sparkles size={17} style={{ color: 'var(--cs-primary-ink)' }} />
              <h2 style={{ fontSize: '1.06rem', fontWeight: 750, color: 'var(--cs-text)', margin: 0 }}>
                Thiết kế Biến thể Cảm xúc từ Giọng gốc
              </h2>
            </div>
            <p style={{ fontSize: '0.77rem', color: 'var(--cs-text-muted)', margin: '0.2rem 0 0' }}>
              Mỗi lượt bấm sinh ra 3 phương án cảm xúc có ngữ điệu khác nhau để bạn nghe thử, chọn bản hay nhất rồi gắn Tag (VD: Nhẹ nhàng 1, Nhẹ nhàng 2, Xúc động, Hào hứng...).
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="btn-secondary"
            style={{ minHeight: '32px', padding: '0.2rem 0.55rem' }}
            aria-label="Đóng cửa sổ tạo cảm xúc"
          >
            <X size={15} />
          </button>
        </div>
      )}

      <div className="studio-grid" style={{ alignItems: 'start' }}>
        {/* CỘT TRÁI: CHỌN GIỌNG GỐC + CHỌN CẢM XÚC + BẤM TẠO 3 PHƯƠNG ÁN */}
        <div className={isModal ? 'sub-drawer' : 'studio-card'} style={{ display: 'flex', flexDirection: 'column', gap: '0.78rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem' }}>
            <span style={{ fontSize: '0.84rem', fontWeight: 750, color: 'var(--cs-text)' }}>
              1. Chọn Giọng gốc & Sắc thái muốn tạo
            </span>
            <div className="segmented-tabs">
              <button
                type="button"
                className={`segmented-btn ${sourceMode === 'library' ? 'active' : ''}`}
                onClick={() => setSourceMode('library')}
              >
                Kho giọng ({profileKeys.length})
              </button>
              <button
                type="button"
                className={`segmented-btn ${sourceMode === 'upload' ? 'active' : ''}`}
                onClick={() => setSourceMode('upload')}
              >
                <Upload size={12} />
                <span>Tải file</span>
              </button>
              <button
                type="button"
                className={`segmented-btn ${sourceMode === 'mic' ? 'active' : ''}`}
                onClick={() => setSourceMode('mic')}
              >
                <Mic size={12} />
                <span>Thu Micro</span>
              </button>
            </div>
          </div>

          {sourceMode === 'library' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.48rem' }}>
              <div className="responsive-2col" style={{ gap: '0.55rem' }}>
                <div>
                  <label className="field-label">Nhân vật gốc</label>
                  <select
                    value={rootProfile}
                    onChange={(e) => {
                      const nextChar = e.target.value;
                      setRootProfileChoice(nextChar);
                      setSourceEmotion('normal');
                      setTargetSaveCharChoice(nextChar);
                      setTagManuallyEdited(false);
                    }}
                    className="control-select"
                  >
                    {profileKeys.map((pk) => (
                      <option key={pk} value={pk}>
                        {pk} ({Object.keys(profiles[pk]?.emotions || {}).length} sắc thái)
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="field-label">Mẫu nguồn làm gốc</label>
                  <select
                    value={sourceEmotion}
                    onChange={(e) => setSourceEmotion(e.target.value)}
                    className="control-select"
                  >
                    {Object.keys(profiles[rootProfile]?.emotions || { normal: 'normal' }).map((ek) => (
                      <option key={ek} value={ek}>
                        {getProfileEmotionLabel(profiles[rootProfile], ek)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {activeCharEmotions.length > 0 && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '0.28rem',
                    padding: '0.42rem 0.58rem',
                    borderRadius: '9px',
                    background: 'var(--cs-well-bg)',
                    border: '1px solid var(--cs-border)',
                  }}
                >
                  <span style={{ fontSize: '0.7rem', color: 'var(--cs-text-muted)', fontWeight: 600 }}>
                    Sắc thái hiện có ({activeCharEmotions.length}):
                  </span>
                  {activeCharEmotions.map((em) => (
                    <span
                      key={em.id}
                      className="tag-pill"
                      style={{
                        cursor: 'default',
                        fontSize: '0.69rem',
                        padding: '0.12rem 0.46rem',
                        background: 'var(--cs-card-bg)',
                        color: 'var(--cs-primary-ink)',
                      }}
                    >
                      ✓ {em.label}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {sourceMode === 'upload' ? (
                <div>
                  <label className="field-label">Chọn file giọng gốc (.WAV, .MP3, .M4A, .MP4 — khuyên dùng 5–12 giây rõ tiếng)</label>
                  <input
                    type="file"
                    accept=".wav,.mp3,.m4a,.ogg,.flac,.aac,.mp4,.mov,audio/*,video/*"
                    onChange={(e) => {
                      const f = e.target.files?.[0] || null;
                      setUploadFile(f);
                    }}
                    className="control-input"
                    style={{ padding: '0.4rem 0.6rem', fontSize: '0.78rem' }}
                  />
                  {uploadFile && (
                    <span style={{ display: 'block', fontSize: '0.72rem', color: 'var(--cs-success)', marginTop: '0.25rem' }}>
                      Đã chọn: {uploadFile.name}
                    </span>
                  )}
                </div>
              ) : (
                <VoiceMicRecorder
                  onRecordedFile={(recFile) => {
                    setUploadFile(recFile);
                  }}
                />
              )}

              <label
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '0.45rem',
                  fontSize: '0.73rem',
                  color: 'var(--cs-text-muted)',
                  cursor: 'pointer',
                  padding: '0.45rem 0.6rem',
                  borderRadius: '9px',
                  background: 'var(--cs-well-bg)',
                  border: '1px solid var(--cs-border)',
                }}
              >
                <input
                  type="checkbox"
                  checked={uploadConsent}
                  onChange={(e) => setUploadConsent(e.target.checked)}
                  style={{ marginTop: '2px', accentColor: 'var(--cs-primary)' }}
                />
                <span>
                  Tôi xác nhận có quyền sử dụng hợp pháp giọng mẫu gốc này (theo Nghị định 13/2023/NĐ-CP) và chịu trách nhiệm trước pháp luật.
                </span>
              </label>
            </div>
          )}

          {/* Danh sách 10 cảm xúc đích */}
          <div>
            <label className="field-label">Loại cảm xúc muốn biến đổi sang</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.34rem' }}>
              {FORGEABLE_EMOTIONS.map((em) => {
                const isAct = baseEmotion === em.id;
                return (
                  <button
                    key={em.id}
                    type="button"
                    onClick={() => handleSelectBaseEmotion(em.id)}
                    className="tag-pill"
                    style={{
                      fontSize: '0.75rem',
                      padding: '0.26rem 0.64rem',
                      background: isAct ? 'var(--cs-primary-soft)' : 'var(--cs-card-bg)',
                      borderColor: isAct ? 'var(--cs-primary)' : 'var(--cs-border)',
                      color: isAct ? 'var(--cs-primary-ink)' : 'var(--cs-text)',
                      fontWeight: isAct ? 700 : 500,
                    }}
                  >
                    {em.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Câu thoại mẫu để nghe thử cảm xúc */}
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem', marginBottom: '0.3rem', flexWrap: 'wrap' }}>
              <label className="field-label" style={{ marginBottom: 0 }}>
                Câu thoại nghe thử ({activeEmoMeta.shortLabel})
              </label>
              <button
                type="button"
                onClick={handleCycleSuggestedPrompt}
                className="tag-pill"
                style={{ fontSize: '0.7rem', padding: '0.14rem 0.5rem', background: 'var(--cs-card-bg)' }}
                title="Đổi sang câu thoại mẫu gợi ý khác hợp với cảm xúc này"
              >
                <RefreshCw size={11} />
                <span>Đổi câu mẫu gợi ý</span>
              </button>
            </div>
            <textarea
              rows={2}
              value={previewText}
              onChange={(e) => {
                setPreviewText(e.target.value);
                setIsCustomText(true);
              }}
              placeholder="Nhập câu thoại (6–12 giây) để nghe thử và đúc làm mẫu cảm xúc..."
              className="control-textarea"
              style={{ minHeight: '64px', fontSize: '0.81rem', background: 'var(--cs-card-bg)' }}
            />
          </div>

          {/* Chế độ Tự động vs Tinh chỉnh tay chuyên sâu */}
          <div
            style={{
              padding: '0.55rem 0.7rem',
              borderRadius: '10px',
              background: 'var(--cs-well-bg)',
              border: '1px solid var(--cs-border)',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.5rem',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem' }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.42rem', fontSize: '0.76rem', fontWeight: 650, color: 'var(--cs-text)', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={autoTune}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setAutoTune(checked);
                    if (!checked) setShowManualSliders(true);
                  }}
                  style={{ accentColor: 'var(--cs-primary)' }}
                />
                <span>Tự động phối chuẩn sắc thái {activeEmoMeta.shortLabel}</span>
              </label>

              <button
                type="button"
                onClick={() => {
                  const nextOpen = !showManualSliders;
                  setShowManualSliders(nextOpen);
                  if (nextOpen) setAutoTune(false);
                }}
                className="tag-pill"
                style={{ fontSize: '0.7rem', padding: '0.14rem 0.52rem', background: 'var(--cs-card-bg)' }}
              >
                <Sliders size={11} />
                <span>{showManualSliders ? 'Ẩn chỉnh tay' : 'Chỉnh tay chuyên sâu'}</span>
              </button>
            </div>

            {showManualSliders && (
              <div className="responsive-2col" style={{ gap: '0.55rem', paddingTop: '0.25rem' }}>
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.35rem', fontSize: '0.72rem', marginBottom: '0.2rem' }}>
                    <span style={{ color: 'var(--cs-text-muted)' }}>Cao độ (giữ giọng gốc)</span>
                    <strong style={{ color: 'var(--cs-primary-ink)', whiteSpace: 'nowrap' }}>
                      {pitchSemi > 0 ? `+${pitchSemi.toFixed(2)}` : pitchSemi.toFixed(2)} st
                    </strong>
                  </div>
                  <input
                    type="range"
                    min="-2.5"
                    max="2.5"
                    step="0.05"
                    value={pitchSemi}
                    onChange={(e) => {
                      setAutoTune(false);
                      setPitchSemi(Number(e.target.value));
                    }}
                    className="range-slider"
                  />
                </div>

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.35rem', fontSize: '0.72rem', marginBottom: '0.2rem' }}>
                    <span style={{ color: 'var(--cs-text-muted)' }}>Độ ấm ↔ Sáng nổi</span>
                    <strong style={{ color: 'var(--cs-primary-ink)', whiteSpace: 'nowrap' }}>
                      {warmthBreath >= 0
                        ? `Ấm +${Math.round(warmthBreath * 100)}%`
                        : `Sáng ${Math.round(Math.abs(warmthBreath) * 100)}%`}
                    </strong>
                  </div>
                  <input
                    type="range"
                    min="-1"
                    max="1"
                    step="0.05"
                    value={warmthBreath}
                    onChange={(e) => {
                      setAutoTune(false);
                      setWarmthBreath(Number(e.target.value));
                    }}
                    className="range-slider"
                  />
                </div>

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.35rem', fontSize: '0.72rem', marginBottom: '0.2rem' }}>
                    <span style={{ color: 'var(--cs-text-muted)' }}>Độ rung / nghẹn</span>
                    <strong style={{ color: 'var(--cs-primary-ink)', whiteSpace: 'nowrap' }}>
                      {Math.round(tremorLevel * 100)}%
                    </strong>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={tremorLevel}
                    onChange={(e) => {
                      setAutoTune(false);
                      setTremorLevel(Number(e.target.value));
                    }}
                    className="range-slider"
                  />
                </div>

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.35rem', fontSize: '0.72rem', marginBottom: '0.2rem' }}>
                    <span style={{ color: 'var(--cs-text-muted)' }}>Tốc độ nhịp đọc</span>
                    <strong style={{ color: 'var(--cs-primary-ink)', whiteSpace: 'nowrap' }}>
                      {speedVal.toFixed(2)}x
                    </strong>
                  </div>
                  <input
                    type="range"
                    min="0.75"
                    max="1.30"
                    step="0.02"
                    value={speedVal}
                    onChange={(e) => {
                      setAutoTune(false);
                      setSpeedVal(Number(e.target.value));
                    }}
                    className="range-slider"
                  />
                </div>
              </div>
            )}
          </div>

          {forgeError && (
            <div style={{ fontSize: '0.76rem', color: 'var(--cs-error)', fontWeight: 600, lineHeight: 1.45 }}>
              {forgeError}
            </div>
          )}

          <button
            type="button"
            onClick={handleForgeThreeOptions}
            disabled={isForging}
            className="btn-generate"
            style={{ minHeight: '42px', fontSize: '0.84rem' }}
          >
            {isForging ? (
              <>
                <Loader2 size={16} className="loader" />
                <span>Đang đúc 3 phương án {activeEmoMeta.shortLabel} mới...</span>
              </>
            ) : roundCounter === 0 ? (
              <>
                <Sparkles size={16} />
                <span>Tạo 3 phương án &ldquo;{activeEmoMeta.shortLabel}&rdquo; để nghe thử</span>
              </>
            ) : (
              <>
                <RefreshCw size={15} />
                <span>Tạo thêm 3 phương án mới (Lượt #{roundCounter + 1} • Ngữ điệu khác)</span>
              </>
            )}
          </button>
        </div>

        {/* CỘT PHẢI: DANH SÁCH CÁC PHƯƠNG ÁN ĐÃ TẠO + NGHE SO SÁNH + GẮN TAG LƯU */}
        <div className={isModal ? 'sub-drawer' : 'studio-card'} style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem' }}>
            <span style={{ fontSize: '0.84rem', fontWeight: 750, color: 'var(--cs-text)' }}>
              2. Nghe chọn bản tốt nhất & Gắn Tag cảm xúc ({generatedOptions.length})
            </span>
            {generatedOptions.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setGeneratedOptions([]);
                  setSelectedTakeId('');
                  setSaveSuccessMsg('');
                }}
                className="tag-pill"
                style={{ fontSize: '0.69rem', padding: '0.12rem 0.48rem' }}
              >
                Xóa danh sách thử
              </button>
            )}
          </div>

          {generatedOptions.length === 0 ? (
            <div
              style={{
                padding: '1.6rem 1rem',
                borderRadius: '11px',
                background: 'var(--cs-well-bg)',
                border: '1px dashed var(--cs-border)',
                textAlign: 'center',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '0.45rem',
                color: 'var(--cs-text-muted)',
              }}
            >
              <Volume2 size={24} style={{ color: 'var(--cs-primary-ink)', opacity: 0.8 }} />
              <strong style={{ fontSize: '0.83rem', color: 'var(--cs-text)' }}>
                Chưa có phương án nghe thử nào
              </strong>
              <span style={{ fontSize: '0.75rem', maxWidth: '380px', lineHeight: 1.5 }}>
                Chọn giọng gốc và loại cảm xúc bên trái rồi bấm <strong>Tạo 3 phương án</strong>. Mỗi lần bấm sẽ tạo ra các bản nhấn nhá khác nhau để bạn nghe và lưu lại những bản ưng ý nhất (VD: Nhẹ nhàng 1, Nhẹ nhàng 2, Hào hứng...).
              </span>
            </div>
          ) : (
            <>
              <div
                className="cs-scroll-stack"
                style={{ maxHeight: isModal ? '275px' : '350px', gap: '0.5rem' }}
              >
                {generatedOptions.map((opt) => {
                  const isPicked = selectedOption?.take_id === opt.take_id;
                  const savedBadge = savedBadgesByTake[opt.take_id];
                  const pVal = opt.recipe?.pitch_semitones ?? 0;
                  return (
                    <div
                      key={opt.take_id}
                      onClick={() => {
                        setSelectedTakeId(opt.take_id);
                        setTagManuallyEdited(false);
                        setSaveSuccessMsg('');
                      }}
                      style={{
                        flexShrink: 0,
                        padding: '0.58rem 0.72rem',
                        borderRadius: '10px',
                        cursor: 'pointer',
                        background: isPicked ? 'var(--cs-primary-soft)' : 'var(--cs-card-bg)',
                        border: `1.5px solid ${isPicked ? 'var(--cs-primary)' : 'var(--cs-border)'}`,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.42rem',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.38rem', flexWrap: 'wrap' }}>
                          <span
                            className="readonly-badge"
                            style={{
                              fontSize: '0.67rem',
                              background: isPicked ? 'var(--cs-primary)' : undefined,
                              color: isPicked ? '#fff' : 'var(--cs-primary-ink)',
                            }}
                          >
                            Lượt #{opt.round_number} • Bản {opt.option_index}
                          </span>
                          <strong style={{ fontSize: '0.79rem', color: 'var(--cs-text)' }}>
                            {opt.nuance_title}
                          </strong>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', flexWrap: 'wrap' }}>
                          {savedBadge && (
                            <span
                              className="readonly-badge"
                              style={{ fontSize: '0.66rem', color: 'var(--cs-success)', textTransform: 'none' }}
                            >
                              <Check size={10} />
                              <span>Đã lưu: {savedBadge}</span>
                            </span>
                          )}
                          <span style={{ fontSize: '0.69rem', color: 'var(--cs-text-muted)' }}>
                            {opt.duration_sec}s
                            {opt.f0_hz > 0 ? ` • ${opt.f0_hz}Hz` : ''}
                            {` • ${pVal >= 0 ? `+${pVal}` : pVal}st`}
                          </span>
                          <a
                            href={buildApiUrl(`${opt.audio_url}?format=wav&download=true`)}
                            onClick={(e) => e.stopPropagation()}
                            className="tag-pill"
                            style={{ fontSize: '0.67rem', padding: '0.1rem 0.38rem' }}
                            title="Tải lẻ file .WAV của phương án này"
                          >
                            <Download size={10} />
                            <span>WAV</span>
                          </a>
                        </div>
                      </div>

                      <div onClick={(e) => e.stopPropagation()}>
                        <OceanAudioPlayer src={buildApiUrl(opt.audio_url)} compact />
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* KHUNG GẮN TAG CẢM XÚC & LƯU CHO BẢN ĐANG CHỌN */}
              {selectedOption && (
                <div
                  style={{
                    padding: '0.72rem 0.82rem',
                    borderRadius: '11px',
                    background: 'var(--cs-well-bg)',
                    border: '1px solid color-mix(in srgb, var(--cs-primary) 42%, var(--cs-border))',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.58rem',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem' }}>
                    <span style={{ fontSize: '0.78rem', fontWeight: 750, color: 'var(--cs-primary-ink)', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                      <Tag size={13} />
                      <span>
                        Gắn Tag cho: Lượt #{selectedOption.round_number} • Bản {selectedOption.option_index} ({selectedOption.base_emotion_label})
                      </span>
                    </span>

                    <div className="segmented-tabs">
                      <button
                        type="button"
                        className={`segmented-btn ${saveMode === 'attach_emotion' ? 'active' : ''}`}
                        onClick={() => setSaveMode('attach_emotion')}
                        style={{ fontSize: '0.71rem', minHeight: '27px', padding: '0.14rem 0.5rem' }}
                      >
                        Gắn vào Nhân vật gốc
                      </button>
                      <button
                        type="button"
                        className={`segmented-btn ${saveMode === 'new_profile' ? 'active' : ''}`}
                        onClick={() => {
                          setSaveMode('new_profile');
                          if (!newCharName.trim()) {
                            const baseChar = targetSaveChar || selectedOption.source_sample_name || 'Giọng Mới';
                            setNewCharName(`${baseChar} - ${tagLabel || selectedOption.base_emotion_label}`);
                          }
                        }}
                        style={{ fontSize: '0.71rem', minHeight: '27px', padding: '0.14rem 0.5rem' }}
                      >
                        Tách Nhân vật riêng
                      </button>
                    </div>
                  </div>

                  {saveMode === 'attach_emotion' ? (
                    <>
                      <div className="responsive-2col" style={{ gap: '0.5rem' }}>
                        <div>
                          <label className="field-label">Nhân vật nhận Tag cảm xúc</label>
                          {sourceMode === 'library' && profileKeys.length > 0 ? (
                            <select
                              value={targetSaveChar}
                              onChange={(e) => {
                                setTargetSaveCharChoice(e.target.value);
                                setTagManuallyEdited(false);
                              }}
                              className="control-select"
                              style={{ background: 'var(--cs-card-bg)' }}
                            >
                              {profileKeys.map((pk) => (
                                <option key={pk} value={pk}>
                                  {pk}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <input
                              type="text"
                              list="chaos-forger-char-list"
                              value={targetSaveChar}
                              onChange={(e) => setTargetSaveCharChoice(e.target.value)}
                              placeholder="Chọn hoặc nhập tên nhân vật..."
                              className="control-input"
                              style={{ background: 'var(--cs-card-bg)' }}
                            />
                          )}
                          <datalist id="chaos-forger-char-list">
                            {profileKeys.map((pk) => (
                              <option key={pk} value={pk} />
                            ))}
                          </datalist>
                        </div>

                        <div>
                          <label className="field-label">Tên Tag cảm xúc hiển thị</label>
                          <input
                            type="text"
                            value={tagLabel}
                            onChange={(e) => {
                              setCustomTagInput(e.target.value);
                              setTagManuallyEdited(true);
                            }}
                            placeholder="VD: Nhẹ nhàng 1, Nhẹ nhàng 2, Hào hứng..."
                            className="control-input"
                            style={{ background: 'var(--cs-card-bg)' }}
                          />
                        </div>
                      </div>

                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.35rem' }}>
                        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.26rem' }}>
                          <span style={{ fontSize: '0.69rem', color: 'var(--cs-text-muted)' }}>Gợi ý nhanh:</span>
                          {quickTagSuggestions.map((sug) => (
                            <button
                              key={sug}
                              type="button"
                              onClick={() => {
                                setCustomTagInput(sug);
                                setTagManuallyEdited(true);
                              }}
                              className="tag-pill"
                              style={{
                                fontSize: '0.69rem',
                                padding: '0.11rem 0.45rem',
                                background: tagLabel === sug ? 'var(--cs-primary-soft)' : 'var(--cs-card-bg)',
                                borderColor: tagLabel === sug ? 'var(--cs-primary)' : undefined,
                                color: tagLabel === sug ? 'var(--cs-primary-ink)' : undefined,
                              }}
                            >
                              {sug}
                            </button>
                          ))}
                        </div>

                        <select
                          value={slotMode}
                          onChange={(e) => setSlotMode(e.target.value)}
                          className="control-select"
                          style={{ width: 'auto', minHeight: '28px', fontSize: '0.71rem', padding: '0 0.48rem', background: 'var(--cs-card-bg)' }}
                          title="Chọn cách xử lý nếu tên Tag này đã tồn tại trên nhân vật"
                        >
                          <option value="auto_new">Nếu trùng Tag: Tự thêm số (VD: Nhẹ nhàng 2)</option>
                          <option value="overwrite">Nếu trùng Tag: Ghi đè bản cũ</option>
                        </select>
                      </div>
                    </>
                  ) : (
                    <div className="responsive-2col" style={{ gap: '0.5rem' }}>
                      <div>
                        <label className="field-label">Tên Nhân vật mới độc lập</label>
                        <input
                          type="text"
                          value={newCharName}
                          onChange={(e) => setNewCharName(e.target.value)}
                          placeholder="VD: Thanh Lương - Nhẹ nhàng 2"
                          className="control-input"
                          style={{ background: 'var(--cs-card-bg)' }}
                        />
                      </div>
                      <div>
                        <label className="field-label">Nhóm danh mục</label>
                        <select
                          value={newCharCategory}
                          onChange={(e) => setNewCharCategory(e.target.value)}
                          className="control-select"
                          style={{ background: 'var(--cs-card-bg)' }}
                        >
                          <option value="">Theo giọng gốc</option>
                          {VOICE_CATEGORY_OPTIONS.filter((c) => c.id !== 'all').map((cat) => (
                            <option key={cat.id} value={cat.id}>
                              {cat.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}

                  {saveSuccessMsg && (
                    <div
                      style={{
                        fontSize: '0.74rem',
                        color: 'var(--cs-success)',
                        fontWeight: 650,
                        padding: '0.42rem 0.6rem',
                        borderRadius: '8px',
                        background: 'var(--cs-success-surface)',
                        lineHeight: 1.45,
                      }}
                    >
                      ✓ {saveSuccessMsg}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={handleSaveTaggedVariant}
                    disabled={isSavingTag}
                    className="btn-generate"
                    style={{ minHeight: '38px', fontSize: '0.81rem' }}
                  >
                    {isSavingTag ? (
                      <>
                        <Loader2 size={14} className="loader" />
                        <span>Đang lưu sắc thái cảm xúc...</span>
                      </>
                    ) : (
                      <>
                        <PlusCircle size={15} />
                        <span>
                          {saveMode === 'new_profile'
                            ? `Lưu thành Nhân vật mới "${newCharName.trim() || '...'}"`
                            : `Gắn Tag "${tagLabel.trim() || '...'}" vào "${targetSaveChar || '...'}"`}
                        </span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );

  if (!isModal) {
    return cardBody;
  }

  return (
    <div
      className="history-backdrop"
      style={{
        justifyContent: 'center',
        alignItems: 'center',
        padding: '0.9rem',
        zIndex: 140,
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose?.();
        }
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Thiết kế biến thể cảm xúc từ giọng gốc"
    >
      {cardBody}
    </div>
  );
}
