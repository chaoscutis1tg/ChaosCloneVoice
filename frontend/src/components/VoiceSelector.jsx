/**
 * ============================================================================
 * MODULE: components/VoiceSelector.jsx (Quản lý Hồ sơ Nhân vật & Mẫu Giọng)
 * ĐÂY LÀ MODULE GÌ:
 *   Cho phép người dùng chọn nhân vật + biểu cảm từ kho lưu trữ (`samples/`),
 *   bấm nút xem/nghe nhanh thông số sóng & phổ của giọng mẫu gốc, hoặc tải lên
 *   file ghi âm mới để lưu vào kho nhân vật.
 *
 * HƯỚNG PHÁT TRIỂN TIẾP:
 *   - Thêm nút thu âm trực tiếp từ Microphone trình duyệt (`MediaRecorder API`).
 *   - Thêm bộ lọc tìm kiếm nhanh hoặc phân nhóm nhân vật (Nam / Nữ / Kể chuyện).
 * ============================================================================
 */

import { useRef } from 'react';
import { FolderOpen, UploadCloud, Save, Loader2, Eye } from 'lucide-react';

const EMOTIONS = [
  { id: 'normal', label: 'Bình thường' },
  { id: 'happy', label: 'Vui vẻ' },
  { id: 'angry', label: 'Tức giận' },
  { id: 'sad', label: 'Buồn bã' },
  { id: 'surprised', label: 'Ngạc nhiên' },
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
  file,
  setFile,
  isSavingSample,
  onSaveNewProfile,
  onInspectReference,
  isLoadingRef,
  connected,
}) {
  const fileInputRef = useRef(null);
  const profileKeys = Object.keys(profiles);

  return (
    <div className="studio-card">
      <div className="section-header">
        <div className="section-title">
          {isCreatingProfile ? (
            <UploadCloud key="up" size={17} color="var(--primary-hover)" />
          ) : (
            <FolderOpen key="dir" size={17} color="var(--primary-hover)" />
          )}
          <span>1. Hồ sơ Nhân vật (Voice Profile)</span>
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
            + Thêm Mẫu Mới
          </button>
        </div>
      </div>

      {!isCreatingProfile ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1.15fr 1fr', gap: '0.75rem' }}>
            <div>
              <label className="field-label">Nhân vật</label>
              <select
                value={selectedProfile}
                onChange={(e) => {
                  setSelectedProfile(e.target.value);
                  setSelectedEmotion('normal');
                }}
                className="control-select"
              >
                {profileKeys.length === 0 ? (
                  <option value="">
                    {connected ? '(Chưa có nhân vật)' : '(Đang tải kho giọng...)'}
                  </option>
                ) : (
                  profileKeys.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label className="field-label">Sắc thái mẫu</label>
              <select
                value={selectedEmotion}
                onChange={(e) => setSelectedEmotion(e.target.value)}
                className="control-select"
                disabled={!selectedProfile}
              >
                {EMOTIONS.map((em) => {
                  const hasFile = profiles[selectedProfile]?.emotions?.[em.id];
                  return (
                    <option key={em.id} value={em.id}>
                      {em.label} {hasFile ? '✓' : '(Mặc định)'}
                    </option>
                  );
                })}
              </select>
            </div>
          </div>

          {selectedProfile && (
            <button
              type="button"
              onClick={onInspectReference}
              disabled={isLoadingRef}
              className="btn-secondary"
              style={{ width: '100%', justifyContent: 'center' }}
            >
              {isLoadingRef ? (
                <Loader2 key="spin" size={14} className="loader" />
              ) : (
                <Eye key="eye" size={14} color="#67e8f9" />
              )}
              <span>Xem Sóng âm, Phổ & Thông số của Giọng Mẫu "{selectedProfile}"</span>
            </button>
          )}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: '0.75rem' }}>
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
            <UploadCloud size={22} color="var(--primary-hover)" />
            <span style={{ fontSize: '0.83rem', color: 'var(--text-secondary)' }}>
              {file ? file.name : 'Nhấn để chọn file giọng mẫu (.wav, .mp3 - khuyên dùng 4–10s rõ tiếng)'}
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

          {file && (
            <button
              type="button"
              onClick={onSaveNewProfile}
              disabled={isSavingSample}
              className="btn-secondary"
              style={{
                width: '100%',
                justifyContent: 'center',
                background: 'rgba(139, 92, 246, 0.22)',
                borderColor: 'rgba(139, 92, 246, 0.45)',
                color: '#fff',
              }}
            >
              {isSavingSample ? <Loader2 key="ld" size={15} className="loader" /> : <Save key="sv" size={15} />}
              <span>Lưu mẫu vào Kho Giọng "{newProfileName || 'Mới'}"</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
