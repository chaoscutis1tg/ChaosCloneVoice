/**
 * ============================================================================
 * MODULE: pages/VoiceChanger.jsx
 * Biến Đổi Giọng & Phong Cách Diễn Xuất (Voice-to-Voice & Style Transfer - Pastel Fox v2)
 *   01 Nguồn Giọng Gốc (Tải Audio/Video hoặc Thu Micro)
 *   02 Chọn Giọng Đích & Phong Cách Mới (9 Style Phòng Thu + Khớp Khung Hình / Nhịp Tự Nhiên)
 *   03 Nghe Đối Chiếu Trước / Sau & Xuất File (.WAV 48kHz / .MP3 / .SRT / .ZIP)
 * ============================================================================
 */

import { useState, useRef, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Upload,
  Loader2,
  Sparkles,
  Download,
  DownloadCloud,
  FileText,
  StopCircle,
  Check,
  Search,
  X,
  ArrowRight,
  Headphones,
  Waves,
  Clock,
  Edit3,
  Star,
} from 'lucide-react';
import { ChaoMascot, ChaoIcon } from '../components/brand';
import { chaoAsset } from '../components/brand/assetPaths';
import {
  apiFetch,
  buildApiUrl,
  VOICE_STYLE_PRESET_OPTIONS,
  VOICE_CATEGORY_OPTIONS,
  loadStudioPreferences,
  loadFavoriteVoices,
  toggleFavoriteVoice,
  sortWithFavoritesFirst,
} from '../services/api';
import { useChaoTheme } from '../utils/theme';
import VoiceMicRecorder from '../components/VoiceMicRecorder';
import OceanAudioPlayer from '../components/OceanAudioPlayer';
import EmotionVariantForger from '../components/EmotionVariantForger';

const LAST_JOB_STORAGE_KEY = 'chaos_active_job_id';

export default function VoiceChanger() {
  const { theme } = useChaoTheme();
  const navigate = useNavigate();
  const initialPrefs = loadStudioPreferences();

  // Danh sách nhân vật được cấp quyền theo License Key hiện tại
  const [profiles, setProfiles] = useState({});
  const [changerTab, setChangerTab] = useState('voice_to_voice'); // 'voice_to_voice' | 'emotion_forger'
  const [targetMode, setTargetMode] = useState('library'); // 'library' | 'upload'
  const [targetProfile, setTargetProfile] = useState('');
  const [voiceCategory, setVoiceCategory] = useState('all');
  const [voiceSearch, setVoiceSearch] = useState('');
  const [targetCustomFile, setTargetCustomFile] = useState(null);
  const [targetConsent, setTargetConsent] = useState(false);
  const [targetPreviewUrl, setTargetPreviewUrl] = useState('');
  const [loadingTargetPreview, setLoadingTargetPreview] = useState(false);

  // Nguồn giọng gốc cần biến đổi
  const [sourceMode, setSourceMode] = useState('upload'); // 'upload' | 'mic'
  const [sourceFile, setSourceFile] = useState(null);
  const [sourcePreviewUrl, setSourcePreviewUrl] = useState('');
  const [isolateVocals, setIsolateVocals] = useState(false);
  const [favoriteVoices, setFavoriteVoices] = useState(() => loadFavoriteVoices());
  const sourceInputRef = useRef(null);
  const targetInputRef = useRef(null);
  const sourceUrlRef = useRef('');
  const targetPreviewRef = useRef('');
  const resultMasterUrlRef = useRef('');

  // Phong cách & nhịp thời gian
  const [styleId, setStyleId] = useState('movie_recap');
  const [timingMode, setTimingMode] = useState('natural_style'); // 'natural_style' | 'sync_original'
  const [speed, setSpeed] = useState(1.0);

  // Kịch bản bóc băng từ file nguồn (cho phép xem/chỉnh lại nếu muốn)
  const [transcription, setTranscription] = useState(null);
  const [editedScript, setEditedScript] = useState('');
  const [useEditedScript, setUseEditedScript] = useState(false);
  const [showScriptDrawer, setShowScriptDrawer] = useState(false);
  const [isPreTranscribing, setIsPreTranscribing] = useState(false);

  // Trạng thái tiến trình chuyển đổi giọng
  const [activeJob, setActiveJob] = useState(null);
  const [resultMasterBlobUrl, setResultMasterBlobUrl] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    return () => {
      if (sourceUrlRef.current) URL.revokeObjectURL(sourceUrlRef.current);
      if (targetPreviewRef.current) URL.revokeObjectURL(targetPreviewRef.current);
      if (resultMasterUrlRef.current) URL.revokeObjectURL(resultMasterUrlRef.current);
    };
  }, []);

  const fetchProfiles = useCallback(async () => {
    try {
      const res = await apiFetch('/api/profiles');
      if (!res.ok) return;
      const data = await res.json();
      if (data && typeof data.profiles === 'object' && data.profiles !== null) {
        setProfiles(data.profiles);
        const keys = Object.keys(data.profiles);
        setTargetProfile((prev) => (prev && data.profiles[prev] ? prev : keys[0] || ''));
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        const res = await apiFetch('/api/profiles');
        if (!res.ok || !active) return;
        const data = await res.json();
        if (active && data && typeof data.profiles === 'object' && data.profiles !== null) {
          setProfiles(data.profiles);
          const keys = Object.keys(data.profiles);
          setTargetProfile((prev) => (prev && data.profiles[prev] ? prev : keys[0] || ''));
        }
      } catch {
        // ignore
      }
    };
    init();
    const onLicChanged = () => {
      fetchProfiles();
    };
    const onFavSync = (ev) => {
      setFavoriteVoices(Array.isArray(ev?.detail) ? ev.detail : loadFavoriteVoices());
    };
    window.addEventListener('chaostudio-license-updated', onLicChanged);
    window.addEventListener('chaostudio-favorites-changed', onFavSync);
    return () => {
      active = false;
      window.removeEventListener('chaostudio-license-updated', onLicChanged);
      window.removeEventListener('chaostudio-favorites-changed', onFavSync);
    };
  }, [fetchProfiles]);

  const assignSourceFile = (nextFile) => {
    setSourceFile(nextFile);
    setNotice('');
    setTranscription(null);
    setEditedScript('');
    setUseEditedScript(false);
    if (sourceUrlRef.current) {
      URL.revokeObjectURL(sourceUrlRef.current);
      sourceUrlRef.current = '';
    }
    if (nextFile) {
      const nextUrl = URL.createObjectURL(nextFile);
      sourceUrlRef.current = nextUrl;
      setSourcePreviewUrl(nextUrl);
    } else {
      setSourcePreviewUrl('');
    }
  };

  const handlePreviewTargetVoice = async () => {
    if (!targetProfile || loadingTargetPreview) return;
    setLoadingTargetPreview(true);
    setNotice('');
    try {
      const qs = new URLSearchParams({
        sample_name: targetProfile,
        emotion: 'normal',
        cleaned: 'true',
      });
      const res = await apiFetch(`/api/reference-audio?${qs.toString()}`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Không tải được mẫu giọng đích.');
      }
      const blob = await res.blob();
      if (targetPreviewRef.current) URL.revokeObjectURL(targetPreviewRef.current);
      const nextUrl = URL.createObjectURL(blob);
      targetPreviewRef.current = nextUrl;
      setTargetPreviewUrl(nextUrl);
    } catch (err) {
      setNotice(err.message || 'Lỗi nghe thử giọng đích.');
    } finally {
      setLoadingTargetPreview(false);
    }
  };

  const handlePreTranscribeSource = async () => {
    if (!sourceFile || isPreTranscribing) return;
    setIsPreTranscribing(true);
    setNotice('');
    try {
      const fd = new FormData();
      fd.append('file', sourceFile);
      fd.append('pause_split_sec', '0.32');
      fd.append('isolate_vocals', isolateVocals ? 'true' : 'false');
      const res = await apiFetch('/api/audio/transcribe', { method: 'POST', body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Không nhận diện được lời thoại từ tệp nguồn.');
      setTranscription(data);
      const nextTxt =
        timingMode === 'sync_original'
          ? data.srt_text || data.lines_text || ''
          : data.lines_text || data.merged_text || '';
      setEditedScript(nextTxt);
      setUseEditedScript(true);
      setShowScriptDrawer(true);
    } catch (err) {
      setNotice(err.message || 'Lỗi tách lời từ tệp nguồn.');
    } finally {
      setIsPreTranscribing(false);
    }
  };

  const loadCompletedResultAudio = useCallback(async (jobObj) => {
    if (!jobObj) return;
    const targetUrl =
      jobObj.master_audio_url ||
      jobObj.items?.find((it) => it.status === 'completed' && it.audio_url)?.audio_url;
    if (!targetUrl) return;
    try {
      const res = await apiFetch(targetUrl);
      if (!res.ok) return;
      const blob = await res.blob();
      if (resultMasterUrlRef.current) URL.revokeObjectURL(resultMasterUrlRef.current);
      const nextBlobUrl = URL.createObjectURL(blob);
      resultMasterUrlRef.current = nextBlobUrl;
      setResultMasterBlobUrl(nextBlobUrl);
    } catch {
      // ignore
    }
  }, []);

  const runningJobId =
    activeJob && (activeJob.status === 'queued' || activeJob.status === 'running')
      ? activeJob.job_id
      : null;

  useEffect(() => {
    if (!runningJobId) return undefined;
    let stopped = false;

    const poll = async () => {
      try {
        const res = await apiFetch(`/api/jobs/${runningJobId}`);
        if (!res.ok) return;
        const { job } = await res.json();
        if (!stopped && job) {
          setActiveJob(job);
          if (job.status === 'completed') {
            setIsCancelling(false);
            await loadCompletedResultAudio(job);
          } else if (job.status === 'failed' || job.status === 'cancelled') {
            setIsCancelling(false);
            if (job.status === 'failed' && job.error) {
              setNotice('Lỗi biến đổi giọng: ' + job.error);
            }
          }
        }
      } catch {
        // ignore transient network hiccup
      }
    };

    const timer = setInterval(poll, 1100);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [runningJobId, loadCompletedResultAudio]);

  const handleStartConversion = async () => {
    if (isSubmitting || runningJobId) return;
    if (!sourceFile && !(useEditedScript && editedScript.trim())) {
      setNotice('Vui lòng tải lên tệp âm thanh/video gốc hoặc thu âm bằng Micro ở Bước 01.');
      return;
    }
    if (targetMode === 'library' && !targetProfile) {
      setNotice('Vui lòng chọn nhân vật giọng đích ở Bước 02.');
      return;
    }
    if (targetMode === 'upload') {
      if (!targetCustomFile) {
        setNotice('Vui lòng chọn tệp mẫu giọng đích ở Bước 02.');
        return;
      }
      if (!targetConsent) {
        setNotice('Vui lòng tích xác nhận quyền sử dụng hợp pháp đối với giọng mẫu đích tải lên.');
        return;
      }
    }

    setIsSubmitting(true);
    setNotice('');
    if (resultMasterUrlRef.current) {
      URL.revokeObjectURL(resultMasterUrlRef.current);
      resultMasterUrlRef.current = '';
    }
    setResultMasterBlobUrl('');

    const fd = new FormData();
    if (useEditedScript && editedScript.trim()) {
      fd.append('override_script', editedScript.trim());
    } else if (sourceFile) {
      fd.append('source_file', sourceFile);
    }

    if (targetMode === 'library') {
      fd.append('target_sample_name', targetProfile);
    } else if (targetCustomFile) {
      fd.append('target_voice_file', targetCustomFile);
      fd.append('target_voice_consent', targetConsent ? 'true' : 'false');
    }

    fd.append('style_id', styleId);
    fd.append('timing_mode', timingMode);
    fd.append('speed', String(speed));
    fd.append('isolate_vocals', isolateVocals ? 'true' : 'false');
    fd.append('render_device', initialPrefs.defaultDevice || 'auto');
    fd.append('seed', String(initialPrefs.seedLocked ? initialPrefs.defaultSeed || 42 : 0));

    try {
      const res = await apiFetch('/api/voice-convert', { method: 'POST', body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || 'Không thể khởi chạy biến đổi giọng & phong cách.');
      }
      if (data.transcription) {
        setTranscription(data.transcription);
        const autoTxt =
          timingMode === 'sync_original'
            ? data.transcription.srt_text || data.transcription.lines_text || ''
            : data.transcription.lines_text || data.transcription.merged_text || '';
        setEditedScript(autoTxt);
      }
      if (data.job) {
        setActiveJob(data.job);
        try {
          localStorage.setItem(LAST_JOB_STORAGE_KEY, data.job.job_id);
        } catch {
          // ignore
        }
        if (data.job.status === 'completed') {
          await loadCompletedResultAudio(data.job);
        }
      }
    } catch (err) {
      setNotice(err.message || 'Không thể kết nối máy chủ ChaoStudio.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCancelConversion = async () => {
    if (!activeJob?.job_id || isCancelling) return;
    setIsCancelling(true);
    try {
      const res = await apiFetch(`/api/jobs/${activeJob.job_id}/cancel`, { method: 'POST' });
      if (res.ok) {
        const { job } = await res.json();
        setActiveJob(job);
      }
    } catch {
      // ignore
    } finally {
      if (!runningJobId) setIsCancelling(false);
    }
  };

  const handleOpenInMainStudio = () => {
    if (activeJob?.job_id) {
      try {
        localStorage.setItem(LAST_JOB_STORAGE_KEY, activeJob.job_id);
      } catch {
        // ignore
      }
    }
    navigate('/');
  };

  const profileKeys = Object.keys(profiles);
  const favCountInLibrary = profileKeys.filter((k) => favoriteVoices.includes(k)).length;
  const isTargetFavorite = Boolean(targetProfile && favoriteVoices.includes(targetProfile));
  const filteredVoices = sortWithFavoritesFirst(
    profileKeys.filter((k) => {
      const matchCat =
        voiceCategory === 'all'
          ? true
          : voiceCategory === 'favorites'
            ? favoriteVoices.includes(k)
            : (profiles[k]?.category || '') === voiceCategory;
      const matchSearch =
        !voiceSearch.trim() || k.toLowerCase().includes(voiceSearch.trim().toLowerCase());
      return matchCat && matchSearch;
    }),
    favoriteVoices
  );

  const activeStyleObj =
    VOICE_STYLE_PRESET_OPTIONS.find((s) => s.id === styleId) || VOICE_STYLE_PRESET_OPTIONS[0];
  const isBusy = isSubmitting || Boolean(runningJobId);
  const completedCount = (activeJob?.items || []).filter((x) => x.status === 'completed').length;
  const totalCount = activeJob?.total_items || 0;
  const progressPct =
    totalCount > 0
      ? Math.min(
          100,
          Math.round(((completedCount + (activeJob?.status === 'running' ? 0.35 : 0)) / totalCount) * 100)
        )
      : 15;

  const primaryDownloadWavUrl = activeJob?.job_id
    ? activeJob.master_audio_url
      ? buildApiUrl(`/api/jobs/${activeJob.job_id}/master-audio?format=wav&download=true`)
      : buildApiUrl(`/api/jobs/${activeJob.job_id}/items/0/audio?format=wav&download=true`)
    : '';

  const primaryDownloadMp3Url = activeJob?.job_id
    ? activeJob.master_audio_url
      ? buildApiUrl(`/api/jobs/${activeJob.job_id}/master-audio?format=mp3&download=true`)
      : buildApiUrl(`/api/jobs/${activeJob.job_id}/items/0/audio?format=mp3&download=true`)
    : '';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
      {/* Đầu trang Đổi Giọng & Phong Cách */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-end',
          flexWrap: 'wrap',
          gap: '0.8rem',
        }}
      >
        <div>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.45rem',
              fontSize: '0.7rem',
              fontWeight: 700,
              letterSpacing: '0.1em',
              textTransform: 'uppercase',
              color: 'var(--cs-primary-ink)',
              marginBottom: '0.24rem',
            }}
          >
            <span style={{ width: 14, height: 1.5, background: 'currentColor', display: 'inline-block' }} />
            <span>Voice-to-Voice & Style Transfer</span>
          </div>
          <h1 style={{ fontSize: 'clamp(1.25rem, 2.2vw, 1.58rem)', fontWeight: 750, color: 'var(--cs-text)' }}>
            Biến Đổi Giọng Nói & Phong Cách Diễn Xuất
          </h1>
          <p style={{ fontSize: '0.84rem', color: 'var(--cs-text-muted)', marginTop: '0.16rem' }}>
            Giữ nguyên nội dung file ghi âm hoặc video gốc, biến đổi sang giọng nhân vật mới & kiểu đọc mới chỉ với 1 chạm
          </p>
        </div>

        <button type="button" onClick={() => navigate('/')} className="btn-secondary">
          <ChaoIcon name="waveform" width={15} decorative />
          <span>Về Phòng thu Kịch bản</span>
        </button>
      </div>

      {notice && (
        <div
          className="license-alert-error"
          style={{ alignItems: 'center', justifyContent: 'space-between' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
            <ChaoMascot state="error" theme={theme} width={42} height={42} decorative />
            <span>{notice}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice('')}
            className="btn-secondary"
            style={{ padding: '0.26rem 0.5rem', minHeight: '30px' }}
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Thanh chuyển đổi 2 công cụ: Đổi Giọng File Audio/Video vs Thiết Kế Sắc Thái Cảm Xúc Từ Giọng Gốc */}
      <div
        className="studio-card"
        style={{
          padding: '0.45rem',
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: '0.45rem',
        }}
      >
        <button
          type="button"
          onClick={() => setChangerTab('voice_to_voice')}
          className={changerTab === 'voice_to_voice' ? 'btn-secondary' : 'tag-pill'}
          style={{
            justifyContent: 'center',
            minHeight: '40px',
            borderRadius: '10px',
            fontSize: '0.83rem',
            fontWeight: changerTab === 'voice_to_voice' ? 750 : 600,
            borderColor: changerTab === 'voice_to_voice' ? 'var(--cs-primary)' : 'transparent',
            background: changerTab === 'voice_to_voice' ? 'var(--cs-primary-soft)' : 'transparent',
            color: changerTab === 'voice_to_voice' ? 'var(--cs-primary-ink)' : 'var(--cs-text-muted)',
          }}
        >
          <Waves size={15} />
          <span>Đổi giọng từ File Audio / Video</span>
        </button>

        <button
          type="button"
          onClick={() => setChangerTab('emotion_forger')}
          className={changerTab === 'emotion_forger' ? 'btn-secondary' : 'tag-pill'}
          style={{
            justifyContent: 'center',
            minHeight: '40px',
            borderRadius: '10px',
            fontSize: '0.83rem',
            fontWeight: changerTab === 'emotion_forger' ? 750 : 600,
            borderColor: changerTab === 'emotion_forger' ? 'var(--cs-primary)' : 'transparent',
            background: changerTab === 'emotion_forger' ? 'var(--cs-primary-soft)' : 'transparent',
            color: changerTab === 'emotion_forger' ? 'var(--cs-primary-ink)' : 'var(--cs-text-muted)',
          }}
        >
          <Sparkles size={15} />
          <span>Tạo Sắc thái Cảm xúc từ Giọng gốc (Đa phương án & Gắn Tag)</span>
        </button>
      </div>

      {changerTab === 'emotion_forger' ? (
        <EmotionVariantForger
          profiles={profiles}
          initialProfile={targetProfile}
          onVariantSaved={async (saved) => {
            await fetchProfiles();
            if (saved?.profile_name) {
              setTargetProfile(saved.profile_name);
            }
          }}
        />
      ) : (
      <div className="studio-grid">
        {/* ==================== CỘT TRÁI: 01 NGUỒN GIỌNG GỐC -> 02 GIỌNG ĐÍCH & STYLE ==================== */}
        <div className="studio-left-panel">
          {/* BƯỚC 01: NGUỒN GIỌNG GỐC */}
          <div className="studio-card">
            <div className="section-header" style={{ marginBottom: '0.75rem' }}>
              <div className="section-title">
                <span className="step-badge">01</span>
                <ChaoIcon name="audio-import" width={18} style={{ color: 'var(--cs-primary-ink)' }} decorative />
                <span>Nguồn Giọng Gốc Cần Biến Đổi</span>
              </div>

              <div className="segmented-tabs">
                <button
                  type="button"
                  className={`segmented-btn ${sourceMode === 'upload' ? 'active' : ''}`}
                  onClick={() => setSourceMode('upload')}
                >
                  Tải Audio / Video
                </button>
                <button
                  type="button"
                  className={`segmented-btn ${sourceMode === 'mic' ? 'active' : ''}`}
                  onClick={() => setSourceMode('mic')}
                >
                  Thu Micro
                </button>
              </div>
            </div>

            {sourceMode === 'upload' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                <input
                  ref={sourceInputRef}
                  type="file"
                  accept=".wav,.mp3,.m4a,.ogg,.flac,.aac,.mp4,.mov,.mkv,.webm,audio/*,video/*"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) assignSourceFile(f);
                  }}
                />

                <div
                  onClick={() => !isBusy && sourceInputRef.current?.click()}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '0.8rem',
                    flexWrap: 'wrap',
                    padding: '0.85rem 1rem',
                    borderRadius: '13px',
                    border: `1.5px dashed ${sourceFile ? 'var(--cs-primary)' : 'var(--cs-border-control)'}`,
                    background: sourceFile ? 'var(--cs-primary-soft)' : 'var(--cs-well-bg)',
                    cursor: isBusy ? 'not-allowed' : 'pointer',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0, flex: '1 1 230px' }}>
                    <img
                      src={chaoAsset(`illustrations/upload-audio-${theme}.svg`)}
                      alt=""
                      width="52"
                      height="40"
                      style={{ objectFit: 'contain', flexShrink: 0 }}
                    />
                    <div style={{ minWidth: 0 }}>
                      <strong
                        style={{
                          display: 'block',
                          fontSize: '0.84rem',
                          color: 'var(--cs-text)',
                          overflow: sourceFile ? 'hidden' : 'visible',
                          textOverflow: sourceFile ? 'ellipsis' : 'clip',
                          whiteSpace: sourceFile ? 'nowrap' : 'normal',
                          lineHeight: 1.38,
                        }}
                      >
                        {sourceFile ? sourceFile.name : 'Chọn tệp Giọng gốc hoặc Video CapCut'}
                      </strong>
                      <span style={{ fontSize: '0.75rem', color: 'var(--cs-text-muted)' }}>
                        {sourceFile
                          ? `${(sourceFile.size / (1024 * 1024)).toFixed(2)} MB • Sẵn sàng biến đổi`
                          : 'Hỗ trợ .WAV, .MP3, .M4A, .MP4, .MOV, .OGG (tối đa 120 MB)'}
                      </span>
                    </div>
                  </div>

                  <span className="btn-secondary" style={{ minHeight: '34px', fontSize: '0.76rem' }}>
                    <Upload size={14} />
                    <span>{sourceFile ? 'Đổi tệp khác' : 'Chọn tệp'}</span>
                  </span>
                </div>
              </div>
            ) : (
              <VoiceMicRecorder onRecordedFile={(wavFile) => assignSourceFile(wavFile)} />
            )}

            {sourceMode === 'upload' && (
              <label
                style={{
                  marginTop: '0.58rem',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.45rem',
                  fontSize: '0.75rem',
                  color: 'var(--cs-text-muted)',
                  cursor: 'pointer',
                }}
                title="Tự động lọc giảm tiếng nhạc nền có sẵn trong video gốc để bóc tách giọng nói rõ hơn (không chèn thêm bất kỳ nhạc nền nào)"
              >
                <input
                  type="checkbox"
                  checked={isolateVocals}
                  onChange={(e) => setIsolateVocals(e.target.checked)}
                  style={{ width: '14px', height: '14px', accentColor: 'var(--cs-primary)' }}
                />
                <span>Lọc giảm nhạc nền có sẵn trong video gốc (Tách giọng rõ hơn khi video vướng nhạc)</span>
              </label>
            )}

            {sourcePreviewUrl && (
              <div
                style={{
                  marginTop: '0.7rem',
                  padding: '0.6rem 0.78rem',
                  borderRadius: '11px',
                  background: 'var(--cs-well-bg)',
                  border: '1px solid var(--cs-border)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.42rem',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--cs-text)', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                    <Headphones size={13} style={{ color: 'var(--cs-primary-ink)' }} />
                    <span>Nghe lại Giọng gốc ban đầu:</span>
                  </span>

                  <button
                    type="button"
                    onClick={() => {
                      if (!showScriptDrawer && !editedScript && sourceFile) {
                        handlePreTranscribeSource();
                      } else {
                        setShowScriptDrawer((v) => !v);
                      }
                    }}
                    disabled={isPreTranscribing || isBusy}
                    className="tag-pill"
                    style={{ background: 'var(--cs-card-bg)', fontSize: '0.72rem' }}
                    title="Xem trước hoặc sửa lại câu chữ trước khi đổi sang giọng mới"
                  >
                    {isPreTranscribing ? <Loader2 size={11} className="loader" /> : <Edit3 size={11} />}
                    <span>
                      {isPreTranscribing
                        ? 'Đang nhận diện lời...'
                        : showScriptDrawer
                          ? 'Ẩn lời thoại'
                          : 'Xem / sửa lời thoại (Tùy chọn)'}
                    </span>
                  </button>
                </div>

                <OceanAudioPlayer src={sourcePreviewUrl} compact />
              </div>
            )}

            {showScriptDrawer && (
              <div className="sub-drawer" style={{ marginTop: '0.65rem', display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem' }}>
                  <span style={{ fontSize: '0.77rem', fontWeight: 700, color: 'var(--cs-text)' }}>
                    Lời thoại nhận diện từ giọng gốc {transcription?.segment_count ? `(${transcription.segment_count} câu)` : ''}
                  </span>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.73rem', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={useEditedScript}
                      onChange={(e) => setUseEditedScript(e.target.checked)}
                      style={{ accentColor: 'var(--cs-primary)' }}
                    />
                    <span>Dùng nội dung đã chỉnh sửa này</span>
                  </label>
                </div>
                <textarea
                  className="control-textarea"
                  rows={3}
                  value={editedScript}
                  onChange={(e) => {
                    setEditedScript(e.target.value);
                    setUseEditedScript(true);
                  }}
                  placeholder="Nội dung lời thoại sẽ tự động hiển thị tại đây..."
                  style={{ minHeight: '86px', fontSize: '0.83rem', background: 'var(--cs-card-bg)' }}
                />
              </div>
            )}
          </div>

          {/* BƯỚC 02: CHỌN GIỌNG ĐÍCH & KIỂU PHONG CÁCH MỚI */}
          <div className={`studio-card ${isBusy ? 'generating-glow' : ''}`}>
            <div className="section-header" style={{ marginBottom: '0.75rem' }}>
              <div className="section-title">
                <span className="step-badge">02</span>
                <ChaoIcon name="voice-clone" width={18} style={{ color: 'var(--cs-primary-ink)' }} decorative />
                <span>Chọn Giọng Đích & Phong Cách Mới</span>
              </div>

              <div className="segmented-tabs">
                <button
                  type="button"
                  className={`segmented-btn ${targetMode === 'library' ? 'active' : ''}`}
                  onClick={() => setTargetMode('library')}
                >
                  Kho Giọng ({profileKeys.length})
                </button>
                <button
                  type="button"
                  className={`segmented-btn ${targetMode === 'upload' ? 'active' : ''}`}
                  onClick={() => setTargetMode('upload')}
                >
                  Mẫu Giọng Riêng
                </button>
              </div>
            </div>

            {/* Chọn giọng đích */}
            {targetMode === 'library' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.58rem', marginBottom: '0.9rem' }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem' }}>
                  {favCountInLibrary > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const nextCat = voiceCategory === 'favorites' ? 'all' : 'favorites';
                        setVoiceCategory(nextCat);
                        if (nextCat === 'favorites') {
                          const pool = profileKeys.filter((k) => favoriteVoices.includes(k));
                          if (pool.length > 0 && !pool.includes(targetProfile)) {
                            setTargetProfile(pool[0]);
                          }
                        }
                      }}
                      className="tag-pill"
                      style={{
                        fontSize: '0.71rem',
                        padding: '0.18rem 0.54rem',
                        background: voiceCategory === 'favorites' ? 'var(--cs-warning-surface)' : 'var(--cs-well-bg)',
                        borderColor:
                          voiceCategory === 'favorites'
                            ? 'color-mix(in srgb, var(--cs-warning) 55%, var(--cs-border))'
                            : 'var(--cs-border)',
                        color: voiceCategory === 'favorites' ? 'var(--cs-warning)' : 'var(--cs-text-muted)',
                        fontWeight: voiceCategory === 'favorites' ? 700 : 600,
                      }}
                    >
                      ★ Yêu thích ({favCountInLibrary})
                    </button>
                  )}
                  {VOICE_CATEGORY_OPTIONS.map((cat) => {
                    const isAct = voiceCategory === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => {
                          setVoiceCategory(cat.id);
                          const pool =
                            cat.id === 'all'
                              ? profileKeys
                              : profileKeys.filter((k) => (profiles[k]?.category || '') === cat.id);
                          if (pool.length > 0 && !pool.includes(targetProfile)) {
                            setTargetProfile(pool[0]);
                          }
                        }}
                        className="tag-pill"
                        style={{
                          fontSize: '0.71rem',
                          padding: '0.18rem 0.54rem',
                          background: isAct ? 'var(--cs-primary-soft)' : 'var(--cs-well-bg)',
                          borderColor: isAct ? 'var(--cs-primary)' : 'var(--cs-border)',
                          color: isAct ? 'var(--cs-primary-ink)' : 'var(--cs-text-muted)',
                          fontWeight: isAct ? 700 : 500,
                        }}
                      >
                        {cat.label}
                      </button>
                    );
                  })}
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
                  <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', flex: '1 1 250px', minWidth: 0 }}>
                    {profileKeys.length > 6 && (
                      <div style={{ position: 'relative', flex: '1 1 140px' }}>
                        <Search
                          size={13}
                          style={{
                            position: 'absolute',
                            left: '0.68rem',
                            top: '50%',
                            transform: 'translateY(-50%)',
                            color: 'var(--cs-text-subtle)',
                            pointerEvents: 'none',
                          }}
                        />
                        <input
                          type="text"
                          value={voiceSearch}
                          onChange={(e) => {
                            const v = e.target.value;
                            setVoiceSearch(v);
                            if (v.trim()) {
                              const found = profileKeys.find((k) =>
                                k.toLowerCase().includes(v.trim().toLowerCase())
                              );
                              if (found) setTargetProfile(found);
                            }
                          }}
                          placeholder="Tìm giọng đích..."
                          className="control-input"
                          style={{ minHeight: '38px', fontSize: '0.81rem', paddingLeft: '1.95rem' }}
                        />
                      </div>
                    )}

                    <select
                      value={filteredVoices.includes(targetProfile) ? targetProfile : filteredVoices[0] || ''}
                      onChange={(e) => {
                        setTargetProfile(e.target.value);
                        setTargetPreviewUrl('');
                      }}
                      className="control-select"
                      style={{ flex: '2 1 200px', minHeight: '38px' }}
                    >
                      {filteredVoices.length === 0 ? (
                        <option value="">(Không tìm thấy giọng phù hợp)</option>
                      ) : (
                        filteredVoices.map((p) => (
                          <option key={p} value={p}>
                            Đổi sang giọng: {favoriteVoices.includes(p) ? `★ ${p}` : p}
                          </option>
                        ))
                      )}
                    </select>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                    {targetProfile && (
                      <button
                        type="button"
                        onClick={() => setFavoriteVoices(toggleFavoriteVoice(targetProfile))}
                        className="btn-secondary"
                        style={{
                          minHeight: '38px',
                          padding: '0 0.54rem',
                          borderColor: isTargetFavorite
                            ? 'color-mix(in srgb, var(--cs-warning) 55%, var(--cs-border))'
                            : undefined,
                          background: isTargetFavorite ? 'var(--cs-warning-surface)' : undefined,
                          color: isTargetFavorite ? 'var(--cs-warning)' : 'var(--cs-text-muted)',
                        }}
                        title={
                          isTargetFavorite
                            ? `Bỏ ghim "${targetProfile}" khỏi giọng Yêu thích`
                            : `Ghim "${targetProfile}" lên đầu danh sách Yêu thích`
                        }
                        aria-label="Ghim giọng đích yêu thích"
                      >
                        <Star size={13} fill={isTargetFavorite ? 'currentColor' : 'none'} />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={handlePreviewTargetVoice}
                      disabled={!targetProfile || loadingTargetPreview}
                      className="btn-secondary"
                      style={{ minHeight: '38px', padding: '0 0.72rem', fontSize: '0.76rem' }}
                      title="Nghe thử màu âm của giọng đích"
                    >
                      {loadingTargetPreview ? <Loader2 size={13} className="loader" /> : <Headphones size={13} />}
                      <span>Nghe mẫu</span>
                    </button>
                  </div>
                </div>

                {targetPreviewUrl && (
                  <div style={{ paddingTop: '0.15rem' }}>
                    <OceanAudioPlayer src={targetPreviewUrl} compact autoPlay />
                  </div>
                )}
              </div>
            ) : (
              <div className="sub-drawer" style={{ marginBottom: '0.9rem', display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                <input
                  ref={targetInputRef}
                  type="file"
                  accept=".wav,.mp3,.m4a,.ogg,.flac,audio/*"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) setTargetCustomFile(f);
                  }}
                />
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '0.8rem', color: 'var(--cs-text)', fontWeight: 600 }}>
                    {targetCustomFile ? `Giọng đích: ${targetCustomFile.name}` : 'Tải mẫu giọng đích (5–10 giây rõ tiếng)'}
                  </span>
                  <button
                    type="button"
                    onClick={() => targetInputRef.current?.click()}
                    className="btn-secondary"
                    style={{ minHeight: '34px', fontSize: '0.76rem' }}
                  >
                    <Upload size={13} />
                    <span>{targetCustomFile ? 'Đổi mẫu' : 'Chọn file mẫu'}</span>
                  </button>
                </div>

                <label style={{ display: 'flex', alignItems: 'flex-start', gap: '0.48rem', fontSize: '0.75rem', color: 'var(--cs-text-muted)', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={targetConsent}
                    onChange={(e) => setTargetConsent(e.target.checked)}
                    style={{ marginTop: '2px', accentColor: 'var(--cs-primary)' }}
                  />
                  <span>Tôi xác nhận có quyền sử dụng hợp pháp đối với mẫu giọng đích này.</span>
                </label>
              </div>
            )}

            {/* LƯỚI 9 KIỂU PHONG CÁCH DIỄN XUẤT (STYLE PRESETS) */}
            <div style={{ marginBottom: '0.85rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.45rem' }}>
                <label className="field-label" style={{ marginBottom: 0 }}>
                  Kiểu Phong Cách Diễn Xuất Mới (Style)
                </label>
                <span style={{ fontSize: '0.73rem', color: 'var(--cs-primary-ink)', fontWeight: 700 }}>
                  {activeStyleObj.label}
                </span>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(152px, 1fr))',
                  gap: '0.48rem',
                }}
              >
                {VOICE_STYLE_PRESET_OPTIONS.map((st) => {
                  const picked = styleId === st.id;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setStyleId(st.id)}
                      className={`preset-card ${picked ? 'active' : ''}`}
                      style={{ textAlign: 'left', padding: '0.58rem 0.7rem' }}
                      title={st.description}
                    >
                      <div className="preset-card-title" style={{ justifyContent: 'space-between', width: '100%' }}>
                        <span style={{ fontSize: '0.8rem' }}>{st.label}</span>
                        {picked && <Check size={13} style={{ color: 'var(--cs-primary-ink)', flexShrink: 0 }} />}
                      </div>
                      <span className="preset-card-sub" style={{ fontSize: '0.7rem' }}>
                        {st.badge}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div
                style={{
                  marginTop: '0.48rem',
                  fontSize: '0.75rem',
                  color: 'var(--cs-text-muted)',
                  padding: '0.42rem 0.68rem',
                  borderRadius: '9px',
                  background: 'var(--cs-well-bg)',
                  border: '1px solid var(--cs-border)',
                }}
              >
                <Sparkles size={12} style={{ color: 'var(--cs-primary-ink)', verticalAlign: '-1px', marginRight: '0.35rem' }} />
                {activeStyleObj.description}
              </div>
            </div>

            {/* CHẾ ĐỘ GIỮ NHỊP THỜI GIAN & TỐC ĐỘ */}
            <div className="responsive-2col" style={{ gap: '0.75rem', marginBottom: '0.9rem', alignItems: 'end' }}>
              <div>
                <label className="field-label" style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <Clock size={13} style={{ color: 'var(--cs-primary-ink)' }} />
                  <span>Chế độ nhịp thời lượng</span>
                </label>
                <select
                  value={timingMode}
                  onChange={(e) => setTimingMode(e.target.value)}
                  className="control-select"
                  style={{ fontSize: '0.82rem' }}
                >
                  <option value="natural_style">Nhịp tự nhiên theo Phong cách mới (Mượt nhất)</option>
                  <option value="sync_original">Khớp khung hình Video gốc (Auto Sync CapCut)</option>
                </select>
              </div>

              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.77rem', marginBottom: '0.25rem' }}>
                  <span style={{ color: 'var(--cs-text-muted)', fontWeight: 600 }}>Tốc độ tinh chỉnh</span>
                  <span className="mono" style={{ color: 'var(--cs-primary-ink)', fontWeight: 700 }}>
                    {speed.toFixed(2)}x
                  </span>
                </div>
                <input
                  type="range"
                  min="0.70"
                  max="1.40"
                  step="0.05"
                  value={speed}
                  onChange={(e) => setSpeed(parseFloat(e.target.value))}
                />
              </div>
            </div>

            {isBusy && (
              <div className="job-progress-banner" style={{ marginBottom: '0.75rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.79rem', gap: '0.5rem' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.48rem', color: 'var(--cs-primary-ink)', fontWeight: 700, minWidth: 0 }}>
                    <ChaoMascot state="loading" theme={theme} width={26} height={26} orbit={false} decorative />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {isSubmitting
                        ? 'Đang tách lời & phân tích nhịp giọng gốc...'
                        : isCancelling
                          ? 'Đang dừng an toàn...'
                          : totalCount > 1
                            ? `Đang biến đổi câu ${activeJob?.current_index || 1}/${totalCount} sang "${activeJob?.voice_label}"...`
                            : `Đang biến đổi sang giọng "${activeJob?.voice_label}"...`}
                    </span>
                  </span>
                  {totalCount > 0 && (
                    <span className="mono" style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--cs-primary-ink)' }}>
                      {completedCount}/{totalCount}
                    </span>
                  )}
                </div>
                <div className="job-progress-track">
                  <div className="job-progress-fill" style={{ width: `${Math.max(12, progressPct)}%` }} />
                </div>
              </div>
            )}

            <div className="generate-action-row">
              {runningJobId && (
                <button
                  type="button"
                  onClick={handleCancelConversion}
                  disabled={isCancelling}
                  className="btn-secondary"
                  style={{
                    minHeight: '48px',
                    padding: '0 1rem',
                    borderRadius: '12px',
                    background: 'var(--cs-error-surface)',
                    borderColor: 'var(--cs-error)',
                    color: 'var(--cs-error)',
                    fontWeight: 700,
                  }}
                >
                  {isCancelling ? <Loader2 size={16} className="loader" /> : <StopCircle size={16} />}
                  <span>Dừng</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleStartConversion}
                disabled={
                  isBusy ||
                  (!sourceFile && !(useEditedScript && editedScript.trim())) ||
                  (targetMode === 'library' && !targetProfile) ||
                  (targetMode === 'upload' && (!targetCustomFile || !targetConsent))
                }
                className={`btn-generate ${isBusy ? 'is-generating' : ''}`}
              >
                {isBusy ? <Loader2 size={18} className="loader" /> : <Sparkles size={18} />}
                <span>
                  {isBusy
                    ? 'Đang biến đổi giọng...'
                    : `Biến đổi giọng • ${activeStyleObj.label}`}
                </span>
              </button>
            </div>
          </div>
        </div>

        {/* ==================== CỘT PHẢI: 03 KẾT QUẢ ĐỐI CHIẾU TRƯỚC / SAU & XUẤT FILE ==================== */}
        <div className="studio-right-panel">
          <div className={`studio-card ${isBusy ? 'generating-glow' : ''}`}>
            <div className="section-header" style={{ flexWrap: 'wrap', gap: '0.5rem' }}>
              <div className="section-title">
                <span className="step-badge">03</span>
                <ChaoIcon name="headphones" width={18} style={{ color: 'var(--cs-primary-ink)' }} decorative />
                <span>Kết Quả Biến Đổi & Đối Chiếu Trước / Sau</span>
              </div>

              {activeJob?.status === 'completed' && (
                <span className="readonly-badge" style={{ color: 'var(--cs-success)', textTransform: 'none' }}>
                  <Check size={11} />
                  <span>Hoàn tất ({completedCount} câu)</span>
                </span>
              )}
            </div>

            {!isSubmitting && activeJob && completedCount > 0 ? (
              <div className="fade-in-result" style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                {/* Thẻ nghe Giọng Đã Biến Đổi Mới */}
                <div
                  style={{
                    padding: '0.9rem 1rem',
                    borderRadius: '14px',
                    background: 'var(--cs-primary-soft)',
                    border: '1px solid color-mix(in srgb, var(--cs-primary) 42%, var(--cs-border))',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.65rem',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.65rem', minWidth: 0 }}>
                    <ChaoMascot
                      state={isBusy ? 'loading' : 'success'}
                      theme={theme}
                      width={44}
                      height={44}
                      orbit={false}
                      decorative
                    />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <strong style={{ display: 'block', fontSize: '0.9rem', color: 'var(--cs-text)', lineHeight: 1.38 }}>
                        Giọng Mới: {activeJob.voice_label} • {activeStyleObj.label}
                      </strong>
                      <span style={{ fontSize: '0.76rem', color: 'var(--cs-text-muted)', display: 'block', marginTop: '0.14rem', lineHeight: 1.45 }}>
                        {timingMode === 'sync_original'
                          ? 'Đã khớp đúng mốc thời gian bản gốc (CapCut Time-Sync)'
                          : 'Đã diễn đạt theo nhịp tự nhiên của phong cách mới'}{' '}
                        {activeJob.master_metrics?.duration_sec ? `• ${activeJob.master_metrics.duration_sec}s` : ''}
                      </span>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.36rem', flexWrap: 'wrap' }}>
                    {primaryDownloadWavUrl && (
                      <a
                        href={primaryDownloadWavUrl}
                        className="btn-secondary"
                        style={{ minHeight: '31px', padding: '0.22rem 0.56rem', fontSize: '0.74rem', borderColor: 'var(--cs-primary)', color: 'var(--cs-primary-ink)' }}
                      >
                        <Download size={13} />
                        <span>Tải WAV</span>
                      </a>
                    )}

                    {primaryDownloadMp3Url && (
                      <a
                        href={primaryDownloadMp3Url}
                        className="btn-secondary"
                        style={{ minHeight: '31px', padding: '0.22rem 0.56rem', fontSize: '0.74rem' }}
                      >
                        <Download size={13} />
                        <span>Tải MP3</span>
                      </a>
                    )}

                    <a
                      href={buildApiUrl(`/api/jobs/${activeJob.job_id}/srt`)}
                      className="btn-secondary"
                      style={{ minHeight: '31px', padding: '0.22rem 0.54rem', fontSize: '0.74rem' }}
                      title="Tải phụ đề .SRT khớp giây"
                    >
                      <FileText size={13} />
                      <span>.SRT</span>
                    </a>

                    <a
                      href={buildApiUrl(`/api/jobs/${activeJob.job_id}/srt?style=short`)}
                      className="btn-secondary"
                      style={{ minHeight: '31px', padding: '0.22rem 0.54rem', fontSize: '0.74rem' }}
                      title="Tải phụ đề .SRT nhịp ngắn 3–5 chữ cho video dọc TikTok / Shorts"
                    >
                      <FileText size={13} />
                      <span>.SRT TikTok</span>
                    </a>

                    {totalCount > 1 && (
                      <a
                        href={buildApiUrl(`/api/jobs/${activeJob.job_id}/zip?format=wav`)}
                        className="btn-secondary"
                        style={{ minHeight: '31px', padding: '0.22rem 0.54rem', fontSize: '0.74rem' }}
                        title="Tải trọn bộ ZIP từng câu + Master + SRT"
                      >
                        <DownloadCloud size={13} />
                        <span>ZIP</span>
                      </a>
                    )}
                  </div>

                  <OceanAudioPlayer
                    src={
                      resultMasterBlobUrl ||
                      buildApiUrl(
                        activeJob.master_audio_url ||
                          activeJob.items?.find((x) => x.status === 'completed')?.audio_url ||
                          ''
                      )
                    }
                    autoPlay
                  />
                </div>

                {/* Đối chiếu nhanh với Giọng gốc ban đầu */}
                {sourcePreviewUrl && (
                  <div
                    style={{
                      padding: '0.7rem 0.9rem',
                      borderRadius: '12px',
                      background: 'var(--cs-well-bg)',
                      border: '1px solid var(--cs-border)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.4rem',
                    }}
                  >
                    <span style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--cs-text-muted)' }}>
                      Đối chiếu A/B — Bản thu Giọng gốc ban đầu:
                    </span>
                    <OceanAudioPlayer src={sourcePreviewUrl} compact />
                  </div>
                )}

                {/* Danh sách từng câu đã chuyển đổi (khi có nhiều câu) */}
                {Array.isArray(activeJob.items) && activeJob.items.length > 1 && (
                  <div
                    className="cs-scroll-stack"
                    style={{
                      gap: '0.52rem',
                      maxHeight: activeJob.items.length <= 6 ? 'none' : '520px',
                      overflowY: activeJob.items.length <= 6 ? 'visible' : 'auto',
                    }}
                  >
                    {activeJob.items.map((it) => (
                      <div
                        key={it.index}
                        style={{
                          flexShrink: 0,
                          padding: '0.65rem 0.85rem',
                          borderRadius: '11px',
                          background: 'var(--cs-well-bg)',
                          border: '1px solid var(--cs-border)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '0.42rem',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem 0.5rem', fontSize: '0.76rem' }}>
                          <strong style={{ color: 'var(--cs-primary-ink)' }}>
                            Câu #{it.index + 1}
                            {typeof it.start_sec === 'number' && typeof it.end_sec === 'number'
                              ? ` (${it.start_sec.toFixed(1)}s → ${it.end_sec.toFixed(1)}s)`
                              : ''}
                          </strong>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.32rem' }}>
                            <span style={{ color: 'var(--cs-text-muted)', fontSize: '0.72rem' }}>
                              {it.status === 'completed' ? 'Đã xong ✓' : it.status === 'running' ? 'Đang xử lý...' : 'Chờ'}
                            </span>
                            {it.status === 'completed' && activeJob?.job_id && (
                              <>
                                <a
                                  href={buildApiUrl(`/api/jobs/${activeJob.job_id}/items/${it.index}/audio?format=wav&download=true`)}
                                  download={`Cau_${String(it.index + 1).padStart(2, '0')}.wav`}
                                  className="btn-secondary"
                                  style={{ padding: '0.16rem 0.42rem', minHeight: '26px', fontSize: '0.69rem', borderRadius: '7px' }}
                                  title="Tải WAV riêng câu này"
                                >
                                  <Download size={10} />
                                  <span>WAV</span>
                                </a>
                                <a
                                  href={buildApiUrl(`/api/jobs/${activeJob.job_id}/items/${it.index}/audio?format=mp3&download=true`)}
                                  download={`Cau_${String(it.index + 1).padStart(2, '0')}.mp3`}
                                  className="btn-secondary"
                                  style={{ padding: '0.16rem 0.42rem', minHeight: '26px', fontSize: '0.69rem', borderRadius: '7px' }}
                                  title="Tải MP3 riêng câu này"
                                >
                                  <Download size={10} />
                                  <span>MP3</span>
                                </a>
                              </>
                            )}
                          </div>
                        </div>
                        <span style={{ fontSize: '0.8rem', color: 'var(--cs-text)', lineHeight: 1.45 }}>
                          {it.line}
                        </span>
                        {it.status === 'completed' && it.audio_url && (
                          <OceanAudioPlayer src={buildApiUrl(it.audio_url)} compact />
                        )}
                      </div>
                    ))}
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    onClick={handleOpenInMainStudio}
                    className="btn-secondary"
                    style={{ borderColor: 'var(--cs-primary)', color: 'var(--cs-primary-ink)' }}
                  >
                    <Waves size={14} />
                    <span>Mở bản thu này trong Phòng Thu Kịch Bản chính</span>
                    <ArrowRight size={14} />
                  </button>
                </div>
              </div>
            ) : (
              <div
                style={{
                  borderRadius: '16px',
                  border: '1px dashed var(--cs-border-control)',
                  background: 'var(--cs-well-bg)',
                }}
              >
                {isBusy ? (
                  <div className="synth-stage" style={{ minHeight: '290px' }}>
                    <ChaoMascot state="loading" theme={theme} width={128} height={128} loading="eager" />
                    <div className="synth-wave-bars" aria-hidden="true">
                      {Array.from({ length: 12 }).map((_, i) => (
                        <span key={i} className="synth-wave-bar" />
                      ))}
                    </div>
                    <h3 style={{ fontSize: '1.04rem', fontWeight: 700, color: 'var(--cs-text)' }}>
                      Chao đang khoác màu giọng & phong cách mới...
                    </h3>
                    <p style={{ fontSize: '0.82rem', color: 'var(--cs-text-muted)', maxWidth: '390px', lineHeight: 1.55 }}>
                      Giữ trọn nội dung lời nói gốc và tái tạo sắc thái chuẩn phòng thu 48kHz.
                    </p>
                  </div>
                ) : (
                  <div className="cs-mascot-empty-stage" style={{ minHeight: '290px' }}>
                    <div className="cs-mascot-halo">
                      <ChaoMascot
                        state="listening"
                        theme={theme}
                        width={154}
                        height={154}
                        loading="eager"
                        className="cs-mascot-float"
                      />
                    </div>
                    <span className="tag-pill" style={{ cursor: 'default' }}>
                      <ChaoIcon name="voice-clone" width={14} decorative />
                      <span>Đổi giọng & Đổi Style 1 chạm</span>
                    </span>
                    <h3 style={{ fontSize: '1.18rem', fontWeight: 750, color: 'var(--cs-text)' }}>
                      Cùng một lời nói. Diện mạo hoàn toàn mới.
                    </h3>
                    <p style={{ fontSize: '0.83rem', color: 'var(--cs-text-muted)', maxWidth: '410px', lineHeight: 1.58 }}>
                      Tải file thu âm / video CapCut hoặc thu Micro ở <strong>Bước 01</strong>, chọn nhân vật & một trong <strong>9 Phong cách diễn xuất</strong> ở <strong>Bước 02</strong> rồi bấm <strong>Biến Đổi</strong>.
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
      )}
    </div>
  );
}
