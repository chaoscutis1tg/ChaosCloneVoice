/**
 * ============================================================================
 * MODULE: components/VoiceSelector.jsx (Quản lý Hồ sơ Nhân vật & Lời Mẫu Gốc)
 * ĐÂY LÀ MODULE GÌ:
 *   Cho phép người dùng chọn nhân vật + sắc thái từ kho lưu trữ (`samples/`),
 *   xem nhanh biểu đồ Sóng/Phổ của giọng mẫu gốc, xem/chỉnh sửa chính xác
 *   lời thoại trong file mẫu (`ref_text`) để tối đa hóa độ giống giọng (Voice Similarity),
 *   hoặc tải lên file mẫu mới kèm lời thoại gốc.
 *
 * HƯỚNG PHÁT TRIỂN TIẾP:
 *   - Tích hợp thu âm trực tiếp từ Microphone trên trình duyệt với thanh đo âm lượng.
 *   - Hỗ trợ gắn thẻ phân loại giọng (Nam/Nữ, Miền Bắc/Trung/Nam).
 * ============================================================================
 */

import { useRef, useState, useCallback } from 'react';
import { FolderOpen, UploadCloud, Save, Loader2, Eye, FileText, Check, Search, X } from 'lucide-react';
import { apiFetch } from '../services/api';

const EMOTIONS = [
  { id: 'normal', label: 'Bình thường' },
  { id: 'happy', label: 'Vui vẻ • Hào hứng' },
  { id: 'angry', label: 'Tức giận • Đanh thép' },
  { id: 'sad', label: 'Buồn trầm • Tâm sự' },
  { id: 'crying', label: 'Khóc nghẹn • Sụt sịt' },
  { id: 'surprised', label: 'Ngạc nhiên • Thảng thốt' },
  { id: 'whisper', label: 'Thì thầm • Tâm tình' },
];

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
  newProfileTranscript,
  setNewProfileTranscript,
  file,
  setFile,
  isSavingSample,
  onSaveNewProfile,
  onInspectReference,
  isLoadingRef,
  onTranscriptSaved,
  connected,
}) {
  const fileInputRef = useRef(null);
  const profileKeys = Object.keys(profiles);
  const [searchTerm, setSearchTerm] = useState('');

  const filteredProfileKeys = searchTerm.trim()
    ? profileKeys.filter((k) => k.toLowerCase().includes(searchTerm.trim().toLowerCase()))
    : profileKeys;

  // Quản lý khung Xem / Sửa Lời Mẫu Gốc (`ref_text`) giúp AI căn chỉnh âm vị chính xác 100%
  const [showTranscriptEditor, setShowTranscriptEditor] = useState(false);
  const [refTranscript, setRefTranscript] = useState('');
  const [isCustomTranscript, setIsCustomTranscript] = useState(false);
  const [isLoadingTranscript, setIsLoadingTranscript] = useState(false);
  const [isSavingTranscript, setIsSavingTranscript] = useState(false);
  const [transcriptSavedDone, setTranscriptSavedDone] = useState(false);
  const [transcriptError, setTranscriptError] = useState('');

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
      if (onTranscriptSaved) onTranscriptSaved();
    } catch (err) {
      setTranscriptError(err.message || 'Lỗi kết nối khi lưu lời mẫu');
    } finally {
      setIsSavingTranscript(false);
    }
  };

  const hasSavedTranscript = Boolean(
    selectedProfile &&
      (profiles[selectedProfile]?.transcripts?.[selectedEmotion] ||
        profiles[selectedProfile]?.transcripts?.normal)
  );

  return (
    <div className="studio-card" style={{ padding: '0.95rem 1.1rem' }}>
      <div className="section-header" style={{ marginBottom: '0.7rem' }}>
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
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.62rem' }}>
          {profileKeys.length > 8 && (
            <div style={{ position: 'relative' }}>
              <Search
                size={13}
                color="#94a3b8"
                style={{ position: 'absolute', left: '0.68rem', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}
              />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => {
                  const val = e.target.value;
                  setSearchTerm(val);
                  if (val.trim()) {
                    const match = profileKeys.find((k) => k.toLowerCase().includes(val.trim().toLowerCase()));
                    if (match && match !== selectedProfile) {
                      setSelectedProfile(match);
                      setSelectedEmotion('normal');
                    }
                  }
                }}
                placeholder={`Gõ tìm nhanh trong ${profileKeys.length} nhân vật (VD: Độ Mixi, Mỵ Châu...)`}
                className="control-input"
                style={{ height: '33px', fontSize: '0.78rem', paddingLeft: '1.95rem', paddingRight: searchTerm ? '1.9rem' : '0.7rem' }}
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
              <label className="field-label">Nhân vật ({filteredProfileKeys.length})</label>
              <select
                value={selectedProfile}
                onChange={(e) => {
                  const nextProf = e.target.value;
                  setSelectedProfile(nextProf);
                  setSelectedEmotion('normal');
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
                      : '(Không khớp tên tìm kiếm)'}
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
                  if (showTranscriptEditor && selectedProfile) {
                    loadTranscriptForCurrent(selectedProfile, nextEmo);
                  }
                }}
                className="control-select"
                disabled={!selectedProfile}
              >
                {EMOTIONS.map((em) => {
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

          {selectedProfile && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '0.5rem' }}>
              <button
                type="button"
                onClick={onInspectReference}
                disabled={isLoadingRef}
                className="btn-secondary"
                style={{ justifyContent: 'center', minWidth: 0 }}
              >
                {isLoadingRef ? (
                  <Loader2 key="spin" size={14} className="loader" />
                ) : (
                  <Eye key="eye" size={14} color="#38bdf8" />
                )}
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  Xem Sóng & Phổ mẫu
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const nextOpen = !showTranscriptEditor;
                  setShowTranscriptEditor(nextOpen);
                  if (nextOpen && selectedProfile) {
                    loadTranscriptForCurrent(selectedProfile, selectedEmotion);
                  }
                }}
                className="btn-secondary"
                style={{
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
                <span>{hasSavedTranscript ? 'Lời mẫu ✓' : 'Lời mẫu gốc'}</span>
              </button>
            </div>
          )}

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
                  {isCustomTranscript ? 'Đã chuẩn hóa' : 'Whisper tự nhận diện'}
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
                    <span>Whisper đang nhận diện lời thoại từ file mẫu...</span>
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
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
          <div className="responsive-2col">
            <div>
              <label className="field-label">Tên nhân vật</label>
              <input
                type="text"
                placeholder="VD: Phát thanh viên..."
                value={newProfileName}
                onChange={(e) => setNewProfileName(e.target.value)}
                className="control-input"
              />
            </div>
            <div>
              <label className="field-label">Sắc thái</label>
              <select
                value={newProfileEmotion}
                onChange={(e) => setNewProfileEmotion(e.target.value)}
                className="control-select"
              >
                {EMOTIONS.map((em) => (
                  <option key={em.id} value={em.id}>
                    {em.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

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
              if (e.target.files?.[0]) setFile(e.target.files[0]);
            }}
          />

          <div>
            <label className="field-label">
              Lời thoại trong file mẫu (Tùy chọn — giúp giống mẫu nhất)
            </label>
            <input
              type="text"
              placeholder="Để trống nếu muốn Whisper tự nhận diện..."
              value={newProfileTranscript}
              onChange={(e) => setNewProfileTranscript(e.target.value)}
              className="control-input"
              style={{ fontSize: '0.81rem' }}
            />
          </div>

          {file && (
            <button
              type="button"
              onClick={onSaveNewProfile}
              disabled={isSavingSample}
              className="btn-secondary"
              style={{
                width: '100%',
                justifyContent: 'center',
                background: 'rgba(14, 165, 233, 0.20)',
                borderColor: 'rgba(56, 189, 248, 0.45)',
                color: '#f0f9ff',
              }}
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
