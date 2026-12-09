/**
 * ============================================================================
 * MODULE: components/VoiceSelector.jsx (Quản lý Kho Giọng Chuyên Sâu & Thu Micro)
 * ĐÂY LÀ MODULE GÌ:
 *   Trung tâm quản lý toàn diện Kho Giọng nhân vật (`samples/`):
 *   - Lọc nhanh nhân vật theo Nhóm thẻ (`Tất cả`, `Nam`, `Nữ`, `Dẫn chuyện`, `Cổ trang`, `NPC`)
 *     kết hợp ô tìm kiếm tức thì.
 *   - Xem Sóng & Phổ mẫu gốc, xem/chỉnh sửa chính xác Lời mẫu gốc (`ref_text`).
 *   - Quản lý chuyên sâu: Đổi tên nhân vật, Gắn nhóm thẻ, Xóa sắc thái lẻ hoặc Xóa nhân vật.
 *   - Thêm giọng mới bằng Tải file âm thanh (.wav/.mp3) HOẶC Thu âm trực tiếp từ Micro trên Web.
 * ============================================================================
 */

import { useRef, useState, useCallback } from 'react';
import {
  FolderOpen,
  UploadCloud,
  Save,
  Loader2,
  Eye,
  FileText,
  Check,
  Search,
  X,
  Settings2,
  Trash2,
  Mic,
  ShieldCheck,
  AlertTriangle,
} from 'lucide-react';
import { apiFetch, EMOTION_OPTIONS, VOICE_CATEGORY_OPTIONS } from '../services/api';
import VoiceMicRecorder from './VoiceMicRecorder';

export default function VoiceSelector({
  profiles,
  selectedProfile,
  setSelectedProfile,
  selectedEmotion,
  setSelectedEmotion,
  isCreatingProfile,
  setIsCreatingProfile,
  newProfileName,
  setNewProfileName,
  newProfileEmotion,
  setNewProfileEmotion,
  newProfileCategory,
  setNewProfileCategory,
  newProfileTranscript,
  setNewProfileTranscript,
  voiceConsent,
  setVoiceConsent,
  file,
  setFile,
  isSavingSample,
  onSaveNewProfile,
  onInspectReference,
  isLoadingRef,
  onTranscriptSaved,
  onProfilesMutated,
  connected,
  licenseInfo,
}) {
  const fileInputRef = useRef(null);
  const profileKeys = Object.keys(profiles);
  const existingNormSet = new Set(profileKeys.map((k) => k.trim().toLowerCase()));
  const missingKeyVoices =
    licenseInfo?.allowed_voices_mode === 'selected' && Array.isArray(licenseInfo?.allowed_voices)
      ? licenseInfo.allowed_voices.filter((v) => v && !existingNormSet.has(String(v).trim().toLowerCase()))
      : [];
  const [searchTerm, setSearchTerm] = useState('');
  const [activeCategory, setActiveCategory] = useState('all');
  const [addSourceMode, setAddSourceMode] = useState('upload'); // 'upload' | 'mic'

  const filteredProfileKeys = profileKeys.filter((k) => {
    const matchCat =
      activeCategory === 'all' || (profiles[k]?.category || '') === activeCategory;
    const matchSearch =
      !searchTerm.trim() || k.toLowerCase().includes(searchTerm.trim().toLowerCase());
    return matchCat && matchSearch;
  });

  // Quản lý khung Xem / Sửa Lời Mẫu Gốc (`ref_text`)
  const [showTranscriptEditor, setShowTranscriptEditor] = useState(false);
  const [refTranscript, setRefTranscript] = useState('');
  const [isCustomTranscript, setIsCustomTranscript] = useState(false);
  const [isLoadingTranscript, setIsLoadingTranscript] = useState(false);
  const [isSavingTranscript, setIsSavingTranscript] = useState(false);
  const [transcriptSavedDone, setTranscriptSavedDone] = useState(false);
  const [transcriptError, setTranscriptError] = useState('');

  // Quản lý khung Đổi tên / Phân nhóm / Xóa nhân vật
  const [showManageDrawer, setShowManageDrawer] = useState(false);
  const [renameInput, setRenameInput] = useState('');
  const [categoryInput, setCategoryInput] = useState('');
  const [isMutatingProfile, setIsMutatingProfile] = useState(false);
  const [manageFeedback, setManageFeedback] = useState('');
  const [manageError, setManageError] = useState('');
  const [confirmDeleteScope, setConfirmDeleteScope] = useState(''); // '' | 'emotion' | 'profile'

  // Chấm điểm Chất lượng Mẫu Giọng tự động (0-100 điểm) khi tải file hoặc thu Micro
  const [sampleReport, setSampleReport] = useState(null);
  const [isEvaluatingSample, setIsEvaluatingSample] = useState(false);

  const handleCandidateSampleFile = useCallback(
    async (nextFile) => {
      setFile(nextFile);
      if (!nextFile) {
        setSampleReport(null);
        return;
      }
      setIsEvaluatingSample(true);
      try {
        const fd = new FormData();
        fd.append('file', nextFile);
        const res = await apiFetch('/api/profiles/evaluate', {
          method: 'POST',
          body: fd,
        });
        if (res.ok) {
          const data = await res.json();
          setSampleReport(data.report || null);
        } else {
          setSampleReport(null);
        }
      } catch {
        setSampleReport(null);
      } finally {
        setIsEvaluatingSample(false);
      }
    },
    [setFile]
  );

  const syncManageFields = (profName) => {
    setRenameInput(profName || '');
    setCategoryInput(profiles[profName]?.category || '');
    setConfirmDeleteScope('');
    setManageError('');
    setManageFeedback('');
  };

  const loadTranscriptForCurrent = useCallback(async (profileName, emotionId) => {
    if (!profileName) return;
    setIsLoadingTranscript(true);
    setTranscriptError('');
    try {
      const qs = new URLSearchParams({
        sample_name: profileName,
        emotion: emotionId || 'normal',
      });
      const res = await apiFetch(`/api/profiles/transcript?${qs.toString()}`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Chưa đọc được lời mẫu');
      }
      const data = await res.json();
      setRefTranscript(data.transcript || '');
      setIsCustomTranscript(Boolean(data.is_custom));
    } catch (err) {
      setTranscriptError(err.message || 'Không thể tải lời mẫu gốc');
    } finally {
      setIsLoadingTranscript(false);
    }
  }, []);

  const handleSaveTranscript = async () => {
    if (!selectedProfile || isSavingTranscript) return;
    setIsSavingTranscript(true);
    setTranscriptError('');
    try {
      const res = await apiFetch('/api/profiles/transcript', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sample_name: selectedProfile,
          emotion: selectedEmotion,
          transcript: refTranscript,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Lưu lời mẫu thất bại');
      }
      const data = await res.json();
      setRefTranscript(data.transcript || '');
      setIsCustomTranscript(Boolean(data.transcript));
      setTranscriptSavedDone(true);
      setTimeout(() => setTranscriptSavedDone(false), 2400);
      onTranscriptSaved?.();
    } catch (err) {
      setTranscriptError(err.message || 'Lỗi kết nối khi lưu lời mẫu');
    } finally {
      setIsSavingTranscript(false);
    }
  };

  const handleSaveProfileMeta = async () => {
    if (!selectedProfile || isMutatingProfile) return;
    const trimmedName = renameInput.trim();
    if (!trimmedName) {
      setManageError('Tên nhân vật không được để trống.');
      return;
    }
    setIsMutatingProfile(true);
    setManageError('');
    setManageFeedback('');
    try {
      const res = await apiFetch('/api/profiles/meta', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          old_name: selectedProfile,
          new_name: trimmedName,
          category: categoryInput || '',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || 'Không thể cập nhật nhân vật');
      }
      setManageFeedback('Đã cập nhật hồ sơ!');
      setTimeout(() => setManageFeedback(''), 2200);
      await onProfilesMutated?.(data.name || trimmedName);
    } catch (err) {
      setManageError(err.message || 'Lỗi cập nhật nhân vật');
    } finally {
      setIsMutatingProfile(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!selectedProfile || !confirmDeleteScope || isMutatingProfile) return;
    setIsMutatingProfile(true);
    setManageError('');
    try {
      const qs = new URLSearchParams({ sample_name: selectedProfile });
      if (confirmDeleteScope === 'emotion') {
        qs.set('emotion', selectedEmotion);
      }
      const res = await apiFetch(`/api/profiles?${qs.toString()}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || 'Xóa giọng thất bại');
      }
      setConfirmDeleteScope('');
      if (data.deleted_scope === 'emotion') {
        setSelectedEmotion('normal');
        await onProfilesMutated?.(selectedProfile);
      } else {
        setShowManageDrawer(false);
        const remaining = profileKeys.filter((k) => k !== selectedProfile);
        await onProfilesMutated?.(remaining[0] || '');
      }
    } catch (err) {
      setManageError(err.message || 'Lỗi khi xóa giọng');
    } finally {
      setIsMutatingProfile(false);
    }
  };

  const hasSavedTranscript = Boolean(
    selectedProfile &&
      (profiles[selectedProfile]?.transcripts?.[selectedEmotion] ||
        profiles[selectedProfile]?.transcripts?.normal)
  );

  const emotionCountForSelected = selectedProfile
    ? Object.keys(profiles[selectedProfile]?.emotions || {}).length
    : 0;

  return (
    <div className="studio-card" style={{ padding: '0.95rem 1.1rem' }}>
      <div className="section-header" style={{ marginBottom: '0.68rem' }}>
        <div className="section-title">
          <span className="step-badge">1</span>
          {isCreatingProfile ? (
            <UploadCloud key="up" size={15} color="#38bdf8" />
          ) : (
            <FolderOpen key="dir" size={15} color="#38bdf8" />
          )}
          <span>Chọn Giọng & Sắc Thái</span>
        </div>

        <div className="segmented-tabs">
          <button
            type="button"
            className={`segmented-btn ${!isCreatingProfile ? 'active' : ''}`}
            onClick={() => setIsCreatingProfile(false)}
          >
            Kho Giọng ({profileKeys.length})
          </button>
          <button
            type="button"
            className={`segmented-btn ${isCreatingProfile ? 'active' : ''}`}
            onClick={() => setIsCreatingProfile(true)}
          >
            + Thêm Giọng
          </button>
        </div>
      </div>

      {!isCreatingProfile ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.58rem' }}>
          {/* Thanh lọc Nhóm thẻ nhân vật (Tất cả / Nam / Nữ / Dẫn chuyện / Cổ trang / NPC) */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.28rem' }}>
            {VOICE_CATEGORY_OPTIONS.map((cat) => {
              const count =
                cat.id === 'all'
                  ? profileKeys.length
                  : profileKeys.filter((k) => (profiles[k]?.category || '') === cat.id).length;
              const isAct = activeCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    setActiveCategory(cat.id);
                    const nextList =
                      cat.id === 'all'
                        ? profileKeys
                        : profileKeys.filter((k) => (profiles[k]?.category || '') === cat.id);
                    if (nextList.length > 0 && !nextList.includes(selectedProfile)) {
                      setSelectedProfile(nextList[0]);
                      setSelectedEmotion('normal');
                      syncManageFields(nextList[0]);
                    }
                  }}
                  className="tag-pill"
                  style={{
                    fontSize: '0.69rem',
                    padding: '0.16rem 0.5rem',
                    background: isAct ? 'rgba(14, 165, 233, 0.24)' : 'rgba(12, 22, 38, 0.72)',
                    borderColor: isAct ? 'rgba(56, 189, 248, 0.52)' : 'rgba(56, 189, 248, 0.14)',
                    color: isAct ? '#f0f9ff' : '#94a3b8',
                    fontWeight: isAct ? 600 : 400,
                  }}
                >
                  {cat.label}
                  {count > 0 ? ` (${count})` : ''}
                </button>
              );
            })}
          </div>

          {profileKeys.length > 6 && (
            <div style={{ position: 'relative' }}>
              <Search
                size={13}
                color="#94a3b8"
                style={{
                  position: 'absolute',
                  left: '0.68rem',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  pointerEvents: 'none',
                }}
              />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => {
                  const val = e.target.value;
                  setSearchTerm(val);
                  if (val.trim()) {
                    const pool =
                      activeCategory === 'all'
                        ? profileKeys
                        : profileKeys.filter((k) => (profiles[k]?.category || '') === activeCategory);
                    const match = pool.find((k) => k.toLowerCase().includes(val.trim().toLowerCase()));
                    if (match && match !== selectedProfile) {
                      setSelectedProfile(match);
                      setSelectedEmotion('normal');
                      syncManageFields(match);
                    }
                  }
                }}
                placeholder={`Tìm nhanh trong ${filteredProfileKeys.length} nhân vật (VD: Lạc Long Quân, Độ Mixi...)`}
                className="control-input"
                style={{
                  height: '33px',
                  fontSize: '0.78rem',
                  paddingLeft: '1.95rem',
                  paddingRight: searchTerm ? '1.9rem' : '0.7rem',
                }}
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  style={{
                    position: 'absolute',
                    right: '0.5rem',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    background: 'transparent',
                    border: 'none',
                    color: '#94a3b8',
                    cursor: 'pointer',
                    display: 'flex',
                  }}
                  title="Xóa tìm kiếm"
                >
                  <X size={13} />
                </button>
              )}
            </div>
          )}

          <div className="responsive-2col" style={{ gap: '0.6rem' }}>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.35rem' }}>
                <label className="field-label" style={{ marginBottom: 0 }}>
                  Nhân vật ({filteredProfileKeys.length})
                </label>
                {licenseInfo?.allowed_voices_mode === 'selected' && (
                  <span
                    style={{
                      fontSize: '0.66rem',
                      color: '#5eead4',
                      fontWeight: 600,
                    }}
                    title="Danh sách giọng đã được mở theo phạm vi phân quyền của License Key hiện tại"
                  >
                    Theo quyền Key ({profileKeys.length})
                  </span>
                )}
              </div>
              <select
                style={{ marginTop: '0.26rem' }}
                value={filteredProfileKeys.includes(selectedProfile) ? selectedProfile : (filteredProfileKeys[0] || '')}
                onChange={(e) => {
                  const nextProf = e.target.value;
                  setSelectedProfile(nextProf);
                  setSelectedEmotion('normal');
                  syncManageFields(nextProf);
                  if (showTranscriptEditor && nextProf) {
                    loadTranscriptForCurrent(nextProf, 'normal');
                  }
                }}
                className="control-select"
              >
                {filteredProfileKeys.length === 0 ? (
                  <option value="">
                    {profileKeys.length === 0
                      ? connected
                        ? '(Chưa có nhân vật)'
                        : '(Đang tải kho giọng...)'
                      : '(Chưa có nhân vật trong nhóm này)'}
                  </option>
                ) : (
                  filteredProfileKeys.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label className="field-label">Sắc thái diễn xuất</label>
              <select
                value={selectedEmotion}
                onChange={(e) => {
                  const nextEmo = e.target.value;
                  setSelectedEmotion(nextEmo);
                  setConfirmDeleteScope('');
                  if (showTranscriptEditor && selectedProfile) {
                    loadTranscriptForCurrent(selectedProfile, nextEmo);
                  }
                }}
                className="control-select"
                disabled={!selectedProfile}
              >
                {EMOTION_OPTIONS.map((em) => {
                  const hasFile = profiles[selectedProfile]?.emotions?.[em.id];
                  return (
                    <option key={em.id} value={em.id}>
                      {em.label} {hasFile ? '✓' : '(Giữ giọng gốc)'}
                    </option>
                  );
                })}
              </select>
            </div>
          </div>

          {profileKeys.length > 0 && missingKeyVoices.length > 0 && connected && (
            <div
              style={{
                padding: '0.52rem 0.72rem',
                borderRadius: '8px',
                background: 'rgba(245, 158, 11, 0.12)',
                border: '1px solid rgba(245, 158, 11, 0.38)',
                fontSize: '0.73rem',
                color: '#fde68a',
                lineHeight: 1.45,
              }}
            >
              Key của bạn còn cấp thêm <strong>{missingKeyVoices.length} giọng</strong> ({missingKeyVoices.join(', ')}), nhưng file <code>.EXE</code> đang mở là bản cũ chưa nhúng các giọng này. Hãy chạy bản <code>ChaoStudio.exe</code> mới nhất từ Admin để hiển thị đủ 100%!
            </div>
          )}

          {profileKeys.length === 0 && connected && (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '0.45rem',
                padding: '0.65rem 0.78rem',
                borderRadius: '9px',
                background: 'rgba(14, 165, 233, 0.09)',
                border: '1px solid rgba(56, 189, 248, 0.28)',
                fontSize: '0.75rem',
                color: '#cbd5e1',
                lineHeight: 1.48,
              }}
            >
              <span>
                {licenseInfo?.allowed_voices_mode === 'selected' && (licenseInfo?.allowed_voices?.length || 0) > 0
                  ? `Key của bạn được cấp quyền giọng (${licenseInfo.allowed_voices.join(', ')}), nhưng gói cài hiện tại chưa đính kèm file mẫu của giọng này. Bạn có thể liên hệ Admin gửi bản cài mới nhất hoặc tự thêm giọng riêng ngay bên dưới.`
                  : 'Kho giọng mẫu hiện đang trống. Hãy bấm nút bên dưới để tải file ghi âm (.WAV/.MP3) hoặc thu trực tiếp bằng Micro của bạn.'}
              </span>
              <button
                type="button"
                onClick={() => setIsCreatingProfile(true)}
                className="btn-secondary"
                style={{
                  alignSelf: 'flex-start',
                  padding: '0.32rem 0.75rem',
                  fontSize: '0.74rem',
                  borderColor: 'rgba(45, 212, 191, 0.5)',
                  background: 'rgba(20, 184, 166, 0.18)',
                  color: '#f0fdfa',
                  fontWeight: 600,
                }}
              >
                <UploadCloud size={13} color="#5eead4" />
                <span>+ Tải file / Thu Micro giọng mới ngay</span>
              </button>
            </div>
          )}

          {selectedProfile && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr auto auto', gap: '0.42rem' }}>
              <button
                type="button"
                onClick={onInspectReference}
                disabled={isLoadingRef}
                className="btn-secondary"
                style={{ justifyContent: 'center', minWidth: 0, padding: '0.42rem 0.55rem' }}
              >
                {isLoadingRef ? (
                  <Loader2 key="spin" size={14} className="loader" />
                ) : (
                  <Eye key="eye" size={14} color="#38bdf8" />
                )}
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  Sóng & Phổ mẫu
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const nextOpen = !showTranscriptEditor;
                  setShowTranscriptEditor(nextOpen);
                  if (nextOpen) {
                    setShowManageDrawer(false);
                    loadTranscriptForCurrent(selectedProfile, selectedEmotion);
                  }
                }}
                className="btn-secondary"
                style={{
                  padding: '0.42rem 0.62rem',
                  borderColor: showTranscriptEditor
                    ? 'rgba(56, 189, 248, 0.50)'
                    : hasSavedTranscript
                      ? 'rgba(45, 212, 191, 0.35)'
                      : undefined,
                  background: showTranscriptEditor ? 'rgba(14, 165, 233, 0.18)' : undefined,
                  color: showTranscriptEditor ? '#f0f9ff' : undefined,
                }}
                title="Xem hoặc chỉnh sửa chính xác nội dung câu nói trong file mẫu để AI bắt giống giọng gốc nhất"
              >
                <FileText size={14} color={hasSavedTranscript ? '#2dd4bf' : '#38bdf8'} />
                <span>{hasSavedTranscript ? 'Lời mẫu ✓' : 'Lời mẫu'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const nextOpen = !showManageDrawer;
                  setShowManageDrawer(nextOpen);
                  if (nextOpen) {
                    setShowTranscriptEditor(false);
                    syncManageFields(selectedProfile);
                  }
                }}
                className="btn-secondary"
                style={{
                  padding: '0.42rem 0.62rem',
                  borderColor: showManageDrawer ? 'rgba(56, 189, 248, 0.50)' : undefined,
                  background: showManageDrawer ? 'rgba(14, 165, 233, 0.18)' : undefined,
                  color: showManageDrawer ? '#f0f9ff' : undefined,
                }}
                title="Đổi tên nhân vật, gắn nhóm thẻ (Nam/Nữ/Cổ trang/NPC) hoặc xóa giọng"
              >
                <Settings2 size={14} color="#38bdf8" />
                <span>Quản lý</span>
              </button>
            </div>
          )}

          {/* Ngăn kéo Sửa Lời Mẫu Gốc */}
          {selectedProfile && showTranscriptEditor && (
            <div className="sub-drawer">
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '0.5rem',
                  marginBottom: '0.38rem',
                }}
              >
                <span style={{ fontSize: '0.73rem', fontWeight: 600, color: '#bae6fd' }}>
                  Lời thoại chuẩn của mẫu "{selectedProfile}"
                </span>
                <span className="readonly-badge" style={{ fontSize: '0.63rem' }}>
                  {isCustomTranscript ? 'Đã chuẩn hóa' : 'ChaoStudio AI nhận diện'}
                </span>
              </div>

              {isLoadingTranscript ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.45rem',
                      fontSize: '0.76rem',
                      color: '#7dd3fc',
                    }}
                  >
                    <Loader2 size={14} color="#38bdf8" className="loader" />
                    <span>ChaoStudio AI đang nhận diện lời thoại từ file mẫu...</span>
                  </div>
                  <div className="skeleton-shimmer" style={{ height: '54px' }} />
                </div>
              ) : (
                <>
                  <textarea
                    className="control-textarea"
                    rows={2}
                    style={{ minHeight: '62px', fontSize: '0.8rem', padding: '0.45rem 0.65rem' }}
                    placeholder="Nhập chính xác nội dung câu nói trong file mẫu (để trống nếu muốn AI tự nhận diện lại)..."
                    value={refTranscript}
                    onChange={(e) => setRefTranscript(e.target.value)}
                  />
                  {transcriptError && (
                    <div style={{ fontSize: '0.72rem', color: 'var(--danger)', marginTop: '0.3rem' }}>
                      {transcriptError}
                    </div>
                  )}
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '0.5rem',
                      marginTop: '0.45rem',
                    }}
                  >
                    <span style={{ fontSize: '0.69rem', color: 'var(--text-muted)', lineHeight: 1.35 }}>
                      Khớp đúng dấu câu Tiếng Việt giúp giọng Clone giống mẫu rõ rệt.
                    </span>
                    <button
                      type="button"
                      onClick={handleSaveTranscript}
                      disabled={isSavingTranscript}
                      className="btn-secondary"
                      style={{
                        padding: '0.32rem 0.68rem',
                        fontSize: '0.74rem',
                        background: transcriptSavedDone
                          ? 'rgba(16, 185, 129, 0.20)'
                          : 'rgba(14, 165, 233, 0.20)',
                        borderColor: transcriptSavedDone
                          ? 'rgba(16, 185, 129, 0.48)'
                          : 'rgba(56, 189, 248, 0.42)',
                        color: transcriptSavedDone ? '#6ee7b7' : '#f0f9ff',
                      }}
                    >
                      {isSavingTranscript ? (
                        <Loader2 size={13} className="loader" />
                      ) : transcriptSavedDone ? (
                        <Check size={13} color="#10b981" />
                      ) : (
                        <Save size={13} />
                      )}
                      <span>{transcriptSavedDone ? 'Đã lưu!' : 'Lưu lời mẫu'}</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Ngăn kéo Quản lý Nhân vật: Đổi tên, Phân nhóm thẻ, Xóa giọng */}
          {selectedProfile && showManageDrawer && (
            <div className="sub-drawer" style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '0.74rem', fontWeight: 600, color: '#bae6fd' }}>
                  Quản lý hồ sơ "{selectedProfile}"
                </span>
                {manageFeedback && (
                  <span style={{ fontSize: '0.71rem', color: '#34d399', fontWeight: 600 }}>{manageFeedback}</span>
                )}
              </div>

              <div className="responsive-2col" style={{ gap: '0.5rem' }}>
                <div>
                  <label className="field-label">Đổi tên nhân vật</label>
                  <input
                    type="text"
                    value={renameInput}
                    onChange={(e) => setRenameInput(e.target.value)}
                    className="control-input"
                    style={{ height: '33px', fontSize: '0.79rem' }}
                  />
                </div>
                <div>
                  <label className="field-label">Phân nhóm thẻ</label>
                  <select
                    value={categoryInput}
                    onChange={(e) => setCategoryInput(e.target.value)}
                    className="control-select"
                    style={{ height: '33px', fontSize: '0.79rem' }}
                  >
                    <option value="">Chưa gắn nhóm</option>
                    {VOICE_CATEGORY_OPTIONS.filter((c) => c.id !== 'all').map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {manageError && (
                <div style={{ fontSize: '0.72rem', color: '#fca5a5' }}>{manageError}</div>
              )}

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.45rem' }}>
                {!confirmDeleteScope ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.38rem', flexWrap: 'wrap' }}>
                    {emotionCountForSelected > 1 && profiles[selectedProfile]?.emotions?.[selectedEmotion] && (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteScope('emotion')}
                        disabled={isMutatingProfile}
                        className="btn-secondary"
                        style={{
                          padding: '0.28rem 0.55rem',
                          fontSize: '0.71rem',
                          borderColor: 'rgba(248, 113, 113, 0.35)',
                          color: '#fca5a5',
                        }}
                      >
                        <Trash2 size={12} />
                        <span>Xóa sắc thái "{selectedEmotion}"</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setConfirmDeleteScope('profile')}
                      disabled={isMutatingProfile || profileKeys.length <= 1}
                      className="btn-secondary"
                      style={{
                        padding: '0.28rem 0.55rem',
                        fontSize: '0.71rem',
                        borderColor: 'rgba(248, 113, 113, 0.35)',
                        color: '#fca5a5',
                      }}
                      title={profileKeys.length <= 1 ? 'Cần giữ ít nhất 1 nhân vật trong kho' : 'Xóa toàn bộ nhân vật này'}
                    >
                      <Trash2 size={12} />
                      <span>Xóa nhân vật</span>
                    </button>
                  </div>
                ) : (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.38rem', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '0.71rem', color: '#fecaca', fontWeight: 600 }}>
                      {confirmDeleteScope === 'emotion'
                        ? `Xóa riêng mẫu "${selectedEmotion}"?`
                        : `Xóa vĩnh viễn "${selectedProfile}"?`}
                    </span>
                    <button
                      type="button"
                      onClick={handleConfirmDelete}
                      disabled={isMutatingProfile}
                      className="btn-secondary"
                      style={{
                        padding: '0.24rem 0.55rem',
                        fontSize: '0.71rem',
                        background: 'rgba(239, 68, 68, 0.24)',
                        borderColor: 'rgba(248, 113, 113, 0.6)',
                        color: '#fee2e2',
                      }}
                    >
                      {isMutatingProfile ? <Loader2 size={12} className="loader" /> : <span>Chắc chắn xóa</span>}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteScope('')}
                      className="btn-secondary"
                      style={{ padding: '0.24rem 0.48rem', fontSize: '0.71rem' }}
                    >
                      Hủy
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleSaveProfileMeta}
                  disabled={isMutatingProfile}
                  className="btn-secondary"
                  style={{
                    padding: '0.3rem 0.68rem',
                    fontSize: '0.74rem',
                    background: 'rgba(14, 165, 233, 0.22)',
                    borderColor: 'rgba(56, 189, 248, 0.45)',
                    color: '#f0f9ff',
                  }}
                >
                  {isMutatingProfile ? <Loader2 size={13} className="loader" /> : <Save size={13} />}
                  <span>Lưu hồ sơ</span>
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.68rem' }}>
          <div className="responsive-2col" style={{ gap: '0.55rem' }}>
            <div>
              <label className="field-label">Tên nhân vật</label>
              <input
                type="text"
                placeholder="VD: Thuyết minh viên..."
                value={newProfileName}
                onChange={(e) => setNewProfileName(e.target.value)}
                className="control-input"
              />
            </div>
            <div>
              <label className="field-label">Nhóm nhân vật</label>
              <select
                value={newProfileCategory}
                onChange={(e) => setNewProfileCategory(e.target.value)}
                className="control-select"
              >
                <option value="">Tự động phân nhóm</option>
                {VOICE_CATEGORY_OPTIONS.filter((c) => c.id !== 'all').map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <div style={{ flex: '1 1 130px' }}>
              <label className="field-label">Sắc thái mẫu</label>
              <select
                value={newProfileEmotion}
                onChange={(e) => setNewProfileEmotion(e.target.value)}
                className="control-select"
              >
                {EMOTION_OPTIONS.map((em) => (
                  <option key={em.id} value={em.id}>
                    {em.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="field-label">Nguồn âm thanh mẫu</label>
              <div className="segmented-tabs">
                <button
                  type="button"
                  className={`segmented-btn ${addSourceMode === 'upload' ? 'active' : ''}`}
                  onClick={() => {
                    setAddSourceMode('upload');
                    setFile(null);
                    setSampleReport(null);
                  }}
                >
                  <UploadCloud size={12} style={{ marginRight: '4px', verticalAlign: 'middle' }} />
                  Tải file
                </button>
                <button
                  type="button"
                  className={`segmented-btn ${addSourceMode === 'mic' ? 'active' : ''}`}
                  onClick={() => {
                    setAddSourceMode('mic');
                    setFile(null);
                    setSampleReport(null);
                  }}
                >
                  <Mic size={12} style={{ marginRight: '4px', verticalAlign: 'middle' }} />
                  Thu Micro
                </button>
              </div>
            </div>
          </div>

          {addSourceMode === 'upload' ? (
            <>
              <div
                className={`upload-dropzone ${file ? 'active' : ''}`}
                onClick={() => fileInputRef.current?.click()}
              >
                <UploadCloud size={20} color="#38bdf8" />
                <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                  {file ? file.name : 'Chọn file mẫu (.wav, .mp3 — khuyên dùng 4–10s rõ tiếng)'}
                </span>
              </div>

              <input
                type="file"
                accept="audio/*"
                ref={fileInputRef}
                style={{ display: 'none' }}
                onChange={(e) => {
                  if (e.target.files?.[0]) handleCandidateSampleFile(e.target.files[0]);
                }}
              />
            </>
          ) : (
            <VoiceMicRecorder
              onRecordedFile={(wavFile) => handleCandidateSampleFile(wavFile)}
              onApplySamplePrompt={(sampleTxt) => setNewProfileTranscript(sampleTxt)}
            />
          )}

          {/* Thẻ Chấm Điểm Chất Lượng Mẫu Giọng Tự Động (0-100 điểm) */}
          {file && isEvaluatingSample && (
            <div className="skeleton-shimmer" style={{ height: '58px' }} />
          )}

          {file && !isEvaluatingSample && sampleReport && (
            <div
              className="sub-drawer"
              style={{
                padding: '0.55rem 0.72rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.35rem',
                borderColor:
                  sampleReport.score >= 85
                    ? 'rgba(16, 185, 129, 0.42)'
                    : sampleReport.score >= 68
                      ? 'rgba(56, 189, 248, 0.36)'
                      : 'rgba(245, 158, 11, 0.42)',
                background:
                  sampleReport.score >= 85
                    ? 'rgba(16, 185, 129, 0.08)'
                    : sampleReport.score >= 68
                      ? 'rgba(14, 165, 233, 0.08)'
                      : 'rgba(245, 158, 11, 0.08)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem' }}>
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                    fontSize: '0.75rem',
                    fontWeight: 700,
                    color:
                      sampleReport.score >= 85
                        ? '#6ee7b7'
                        : sampleReport.score >= 68
                          ? '#7dd3fc'
                          : '#fde68a',
                  }}
                >
                  {sampleReport.score >= 68 ? (
                    <ShieldCheck size={14} />
                  ) : (
                    <AlertTriangle size={14} />
                  )}
                  <span>
                    Điểm mẫu giọng: {sampleReport.score}/100 • {sampleReport.tier_label}
                  </span>
                </span>
                <span className="mono" style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                  Thoại: {sampleReport.speech_sec}s • Sạch: {sampleReport.snr_db}dB
                </span>
              </div>

              <div
                style={{
                  height: '5px',
                  borderRadius: '999px',
                  background: 'rgba(15, 23, 42, 0.85)',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    height: '100%',
                    width: `${sampleReport.score}%`,
                    background:
                      sampleReport.score >= 85
                        ? 'linear-gradient(90deg, #059669, #10b981, #34d399)'
                        : sampleReport.score >= 68
                          ? 'linear-gradient(90deg, #0284c7, #38bdf8, #2dd4bf)'
                          : 'linear-gradient(90deg, #d97706, #f59e0b)',
                  }}
                />
              </div>

              {sampleReport.warnings?.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.16rem' }}>
                  {sampleReport.warnings.map((w, idx) => (
                    <span key={idx} style={{ fontSize: '0.7rem', color: '#fde68a', lineHeight: 1.38 }}>
                      • {w}
                    </span>
                  ))}
                </div>
              ) : (
                <span style={{ fontSize: '0.7rem', color: '#cbd5e1', lineHeight: 1.38 }}>
                  {sampleReport.recommendation}
                </span>
              )}
            </div>
          )}

          <div>
            <label className="field-label">
              Lời thoại trong file mẫu (Khuyên nhập — giúp giống mẫu nhất)
            </label>
            <input
              type="text"
              placeholder="Để trống nếu muốn ChaoStudio AI tự nhận diện..."
              value={newProfileTranscript}
              onChange={(e) => setNewProfileTranscript(e.target.value)}
              className="control-input"
              style={{ fontSize: '0.81rem' }}
            />
          </div>

          <label
            className="toggle-row"
            style={{
              justifyContent: 'flex-start',
              alignItems: 'flex-start',
              gap: '0.5rem',
              padding: '0.48rem 0.65rem',
              background: voiceConsent ? 'rgba(16, 185, 129, 0.10)' : 'rgba(14, 165, 233, 0.06)',
              borderColor: voiceConsent ? 'rgba(16, 185, 129, 0.38)' : 'rgba(56, 189, 248, 0.22)',
            }}
          >
            <input
              type="checkbox"
              checked={Boolean(voiceConsent)}
              onChange={(e) => setVoiceConsent?.(e.target.checked)}
              style={{ width: '15px', height: '15px', accentColor: '#0ea5e9', flexShrink: 0, marginTop: '2px' }}
            />
            <span style={{ fontSize: '0.73rem', color: '#cbd5e1', lineHeight: 1.4 }}>
              Tôi xác nhận có quyền sử dụng hợp pháp giọng mẫu này (theo Nghị định 13/2023/NĐ-CP) và chịu trách nhiệm trước pháp luật.
            </span>
          </label>

          {file && (
            <button
              type="button"
              onClick={onSaveNewProfile}
              disabled={isSavingSample || !voiceConsent}
              className="btn-secondary"
              style={{
                width: '100%',
                justifyContent: 'center',
                background: 'rgba(14, 165, 233, 0.22)',
                borderColor: 'rgba(56, 189, 248, 0.48)',
                color: '#f0f9ff',
              }}
              title={!voiceConsent ? 'Vui lòng tích xác nhận quyền sử dụng giọng mẫu ở trên' : undefined}
            >
              {isSavingSample ? <Loader2 key="ld" size={14} className="loader" /> : <Save key="sv" size={14} />}
              <span>Lưu mẫu vào Kho Giọng "{newProfileName || 'Mới'}"</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
