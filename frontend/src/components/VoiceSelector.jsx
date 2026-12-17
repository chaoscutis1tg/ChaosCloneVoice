/**
 * ============================================================================
 * MODULE: components/VoiceSelector.jsx
 * Bước 01: Chọn Giọng, Sắc Thái & Thêm Giọng Mới (Pastel Fox v2)
 * ============================================================================
 */

import { useRef, useState, useCallback, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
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
  Star,
  Sparkles,
  Headphones,
  Scissors,
  RotateCcw,
  FileAudio,
  Plus,
} from 'lucide-react';
import { ChaoIcon } from './brand';
import { chaoAsset } from './brand/assetPaths';
import {
  apiFetch,
  EMOTION_OPTIONS,
  VOICE_CATEGORY_OPTIONS,
  buildProfileEmotionOptions,
  getProfileEmotionLabel,
  loadFavoriteVoices,
  toggleFavoriteVoice,
  sortWithFavoritesFirst,
} from '../services/api';
import { useChaoTheme } from '../utils/theme';
import VoiceMicRecorder from './VoiceMicRecorder';
import OceanAudioPlayer from './OceanAudioPlayer';
import EmotionVariantForger from './EmotionVariantForger';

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
  const { theme } = useChaoTheme();
  const fileInputRef = useRef(null);
  const profileKeys = Object.keys(profiles);
  const existingNormSet = new Set(profileKeys.map((k) => k.trim().toLowerCase()));
  const missingKeyVoices =
    licenseInfo?.allowed_voices_mode === 'selected' && Array.isArray(licenseInfo?.allowed_voices)
      ? licenseInfo.allowed_voices.filter((v) => v && !existingNormSet.has(String(v).trim().toLowerCase()))
      : [];

  const missingNoticeId =
    missingKeyVoices.length > 0
      ? `key_missing_voices:${licenseInfo?.key_fingerprint || 'default'}:${[...missingKeyVoices]
          .map((v) => String(v).trim().toLowerCase())
          .sort()
          .join('|')}`
      : '';

  const [dismissedNoticeIds, setDismissedNoticeIds] = useState(() => {
    try {
      const raw = localStorage.getItem('chaostudio_acked_key_notices_v1');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  const [sessionKeptNoticeIds, setSessionKeptNoticeIds] = useState([]);

  const serverAckedNotices = Array.isArray(licenseInfo?.acknowledged_notices)
    ? licenseInfo.acknowledged_notices
    : [];

  const isMissingNoticeHidden =
    !missingNoticeId ||
    dismissedNoticeIds.includes(missingNoticeId) ||
    (serverAckedNotices.includes(missingNoticeId) && !sessionKeptNoticeIds.includes(missingNoticeId));

  const persistNoticeAckToDisk = useCallback((noticeId, hideImmediately = false) => {
    if (!noticeId) return;
    if (hideImmediately) {
      setSessionKeptNoticeIds((prev) => prev.filter((id) => id !== noticeId));
      setDismissedNoticeIds((prev) => {
        const next = prev.includes(noticeId) ? prev : [noticeId, ...prev].slice(0, 80);
        try {
          localStorage.setItem('chaostudio_acked_key_notices_v1', JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
    } else {
      setSessionKeptNoticeIds((prev) => (prev.includes(noticeId) ? prev : [...prev, noticeId]));
      try {
        const raw = localStorage.getItem('chaostudio_acked_key_notices_v1');
        const prev = raw ? JSON.parse(raw) : [];
        const arr = Array.isArray(prev) ? prev : [];
        if (!arr.includes(noticeId)) {
          localStorage.setItem(
            'chaostudio_acked_key_notices_v1',
            JSON.stringify([noticeId, ...arr].slice(0, 80))
          );
        }
      } catch {
        // ignore
      }
    }
    apiFetch('/api/license/ack-notice', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ notice_id: noticeId }),
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!missingNoticeId || isMissingNoticeHidden || !connected || profileKeys.length === 0) {
      return undefined;
    }
    // Sau khi đã hiển thị rõ trên màn hình lần đầu (~1.5s), tự động lưu dấu đã thông báo xuống ổ cứng
    // để lần sau tắt App mở lại không còn hiện lặp lại gây phiền.
    const timer = setTimeout(() => {
      persistNoticeAckToDisk(missingNoticeId, false);
    }, 1500);
    return () => clearTimeout(timer);
  }, [missingNoticeId, isMissingNoticeHidden, connected, profileKeys.length, persistNoticeAckToDisk]);
  const [searchTerm, setSearchTerm] = useState('');
  const [activeCategory, setActiveCategory] = useState('all');
  const [addSourceMode, setAddSourceMode] = useState('upload');
  const [favoriteVoices, setFavoriteVoices] = useState(() => loadFavoriteVoices());

  useEffect(() => {
    const onFavSync = (ev) => {
      if (Array.isArray(ev?.detail)) {
        setFavoriteVoices(ev.detail);
      } else {
        setFavoriteVoices(loadFavoriteVoices());
      }
    };
    window.addEventListener('chaostudio-favorites-changed', onFavSync);
    return () => window.removeEventListener('chaostudio-favorites-changed', onFavSync);
  }, []);

  const favCountInLibrary = profileKeys.filter((k) => favoriteVoices.includes(k)).length;
  const isCurrentFavorite = Boolean(selectedProfile && favoriteVoices.includes(selectedProfile));

  const filteredProfileKeys = sortWithFavoritesFirst(
    profileKeys.filter((k) => {
      const matchCat =
        activeCategory === 'all'
          ? true
          : activeCategory === 'favorites'
            ? favoriteVoices.includes(k)
            : (profiles[k]?.category || '') === activeCategory;
      const matchSearch =
        !searchTerm.trim() || k.toLowerCase().includes(searchTerm.trim().toLowerCase());
      return matchCat && matchSearch;
    }),
    favoriteVoices
  );

  const [showTranscriptEditor, setShowTranscriptEditor] = useState(false);
  const [refTranscript, setRefTranscript] = useState('');
  const [isCustomTranscript, setIsCustomTranscript] = useState(false);
  const [isLoadingTranscript, setIsLoadingTranscript] = useState(false);
  const [isSavingTranscript, setIsSavingTranscript] = useState(false);
  const [transcriptSavedDone, setTranscriptSavedDone] = useState(false);
  const [transcriptError, setTranscriptError] = useState('');

  const [showManageDrawer, setShowManageDrawer] = useState(false);
  const [showEmotionForgerModal, setShowEmotionForgerModal] = useState(false);
  const [emotionForgerStartMode, setEmotionForgerStartMode] = useState('ai_forge');
  const [addTargetMode, setAddTargetMode] = useState('new_character'); // 'new_character' | 'existing_emotion'
  const [targetExistingChar, setTargetExistingChar] = useState('');
  const [existingBaseEmotion, setExistingBaseEmotion] = useState('gentle');
  const [existingCustomTag, setExistingCustomTag] = useState('');
  const [existingTagEdited, setExistingTagEdited] = useState(false);
  const [existingSlotMode, setExistingSlotMode] = useState('auto_new');
  const [existingAutoTrim, setExistingAutoTrim] = useState(true);
  const [isAttachingExistingEmo, setIsAttachingExistingEmo] = useState(false);
  const [attachExistingErr, setAttachExistingErr] = useState('');
  const [renameInput, setRenameInput] = useState('');
  const [categoryInput, setCategoryInput] = useState('');
  const [isMutatingProfile, setIsMutatingProfile] = useState(false);
  const [manageFeedback, setManageFeedback] = useState('');
  const [manageError, setManageError] = useState('');
  const [confirmDeleteScope, setConfirmDeleteScope] = useState('');

  const [sampleReport, setSampleReport] = useState(null);
  const [isEvaluatingSample, setIsEvaluatingSample] = useState(false);

  // State cho Tự động cắt "Đoạn Mẫu Vàng 6–10s" & Cắt thủ công
  const [rawBackupFile, setRawBackupFile] = useState(null);
  const [rawBackupReport, setRawBackupReport] = useState(null);
  const [isOptimizingSample, setIsOptimizingSample] = useState(false);
  const [optSummary, setOptSummary] = useState(null);
  const [showManualTrim, setShowManualTrim] = useState(false);
  const [trimStartInput, setTrimStartInput] = useState('0.0');
  const [trimEndInput, setTrimEndInput] = useState('8.0');
  const [optErr, setOptErr] = useState('');
  const optPreviewUrlRef = useRef('');
  const isBlendLocked = Boolean(
    licenseInfo?.features && licenseInfo.features.voice_changer_blend === false
  );

  // State cho Trạm Pha Trộn Giọng Độc Quyền (Voice Blender)
  const [blendVoiceA, setBlendVoiceA] = useState('');
  const [blendVoiceB, setBlendVoiceB] = useState('');
  const [blendRatioB, setBlendRatioB] = useState(0.45);
  const [blendPitchSemi, setBlendPitchSemi] = useState(0.0);
  const [blendTestText, setBlendTestText] = useState(
    'Xin chào các bạn, đây là màu giọng nhân vật mới vừa được pha trộn độc quyền.'
  );
  const [blendPreviewUrl, setBlendPreviewUrl] = useState('');
  const [isBlendingPreview, setIsBlendingPreview] = useState(false);
  const [isSavingBlend, setIsSavingBlend] = useState(false);
  const [blendErr, setBlendErr] = useState('');
  const blendUrlRef = useRef('');

  useEffect(() => {
    return () => {
      if (blendUrlRef.current) URL.revokeObjectURL(blendUrlRef.current);
      if (optPreviewUrlRef.current) URL.revokeObjectURL(optPreviewUrlRef.current);
    };
  }, []);

  const resolvedBlendA =
    blendVoiceA && profileKeys.includes(blendVoiceA) ? blendVoiceA : profileKeys[0] || '';
  const resolvedBlendB =
    blendVoiceB && profileKeys.includes(blendVoiceB)
      ? blendVoiceB
      : profileKeys.find((k) => k !== resolvedBlendA) || profileKeys[0] || '';

  const handlePreviewBlendedVoice = async () => {
    if (!resolvedBlendA || !resolvedBlendB || isBlendingPreview) return;
    setIsBlendingPreview(true);
    setBlendErr('');
    try {
      const res = await apiFetch('/api/profiles/blend-preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          voice_a: resolvedBlendA,
          voice_b: resolvedBlendB,
          ratio_b: blendRatioB,
          pitch_semitones: blendPitchSemi,
          sample_text: blendTestText.trim(),
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Không thể nghe thử giọng pha trộn.');
      }
      const blob = await res.blob();
      if (blendUrlRef.current) URL.revokeObjectURL(blendUrlRef.current);
      const nextUrl = URL.createObjectURL(blob);
      blendUrlRef.current = nextUrl;
      setBlendPreviewUrl(nextUrl);
    } catch (err) {
      setBlendErr(err.message || 'Lỗi tạo bản nghe thử giọng pha.');
    } finally {
      setIsBlendingPreview(false);
    }
  };

  const handleSaveBlendedVoice = async () => {
    const targetName = newProfileName.trim();
    if (!targetName) {
      setBlendErr('Vui lòng nhập Tên nhân vật ở ô phía trên trước khi lưu giọng pha.');
      return;
    }
    if (!resolvedBlendA || !resolvedBlendB || isSavingBlend) return;
    setIsSavingBlend(true);
    setBlendErr('');
    try {
      const res = await apiFetch('/api/profiles/blend-save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          new_name: targetName,
          voice_a: resolvedBlendA,
          voice_b: resolvedBlendB,
          ratio_b: blendRatioB,
          pitch_semitones: blendPitchSemi,
          category: newProfileCategory || '',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Không thể lưu giọng pha trộn.');
      setNewProfileName('');
      setIsCreatingProfile(false);
      setAddSourceMode('upload');
      await onProfilesMutated?.(data.name || targetName);
    } catch (err) {
      setBlendErr(err.message || 'Lỗi khi lưu giọng pha vào Kho Giọng.');
    } finally {
      setIsSavingBlend(false);
    }
  };

  const handleCandidateSampleFile = async (nextFile) => {
    setFile(nextFile);
    if (nextFile && !newProfileName?.trim()) {
      const cleanStem = (nextFile.name || '')
        .replace(/\.[^.]+$/, '')
        .replace(/[_-]+/g, ' ')
        .trim()
        .slice(0, 42);
      if (cleanStem) setNewProfileName(cleanStem);
    }
    setRawBackupFile(null);
    setRawBackupReport(null);
    setOptSummary(null);
    setOptErr('');
    if (optPreviewUrlRef.current) {
      URL.revokeObjectURL(optPreviewUrlRef.current);
      optPreviewUrlRef.current = '';
    }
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
        if (data.report?.duration_sec) {
          setTrimStartInput('0.0');
          setTrimEndInput(Math.min(10, Number(data.report.duration_sec)).toFixed(1));
        }
      } else {
        setSampleReport(null);
      }
    } catch {
      setSampleReport(null);
    } finally {
      setIsEvaluatingSample(false);
    }
  };

  const handleOptimizeGoldenSample = async (manualMode = false, cleanBgm = false) => {
    const sourceFile = rawBackupFile || file;
    if (!sourceFile || isOptimizingSample) return;
    setIsOptimizingSample(true);
    setOptErr('');
    try {
      const fd = new FormData();
      fd.append('file', sourceFile);
      if (cleanBgm) {
        fd.append('clean_bgm', 'true');
      }
      if (manualMode) {
        fd.append('trim_start_sec', String(parseFloat(trimStartInput) || 0));
        fd.append('trim_end_sec', String(parseFloat(trimEndInput) || 8));
      } else {
        fd.append('trim_start_sec', '-1');
        fd.append('trim_end_sec', '-1');
      }
      const res = await apiFetch('/api/profiles/optimize-sample', {
        method: 'POST',
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Không thể cắt tối ưu mẫu giọng.');

      const binStr = atob(data.audio_base64 || '');
      const bytes = new Uint8Array(binStr.length);
      for (let i = 0; i < binStr.length; i++) {
        bytes[i] = binStr.charCodeAt(i);
      }
      const baseStem = (sourceFile.name || 'MauGiong').replace(/\.[^.]+$/, '');
      const goldenFile = new File([bytes], `${baseStem}_MauVang_24kHz.wav`, {
        type: 'audio/wav',
      });
      if (!rawBackupFile) {
        setRawBackupFile(sourceFile);
        setRawBackupReport(sampleReport);
      }
      if (optPreviewUrlRef.current) URL.revokeObjectURL(optPreviewUrlRef.current);
      const nextUrl = URL.createObjectURL(goldenFile);
      optPreviewUrlRef.current = nextUrl;

      setFile(goldenFile);
      setSampleReport(data.optimized_report || sampleReport);
      setTrimStartInput(String(data.start_sec ?? 0));
      setTrimEndInput(String(data.end_sec ?? 8));
      setOptSummary({
        mode: data.mode,
        beforeScore: data.original_report?.score ?? sampleReport?.score ?? 0,
        afterScore: data.optimized_report?.score ?? 0,
        startSec: data.start_sec,
        endSec: data.end_sec,
        origDur: data.original_duration_sec,
        trimmedDur: data.trimmed_duration_sec,
        previewUrl: nextUrl,
      });
    } catch (err) {
      setOptErr(err.message || 'Lỗi khi trích xuất Mẫu Vàng.');
    } finally {
      setIsOptimizingSample(false);
    }
  };

  const handleRestoreOriginalSample = () => {
    if (!rawBackupFile) return;
    setFile(rawBackupFile);
    if (rawBackupReport) setSampleReport(rawBackupReport);
    setRawBackupFile(null);
    setRawBackupReport(null);
    setOptSummary(null);
    setOptErr('');
    if (optPreviewUrlRef.current) {
      URL.revokeObjectURL(optPreviewUrlRef.current);
      optPreviewUrlRef.current = '';
    }
  };

  const syncManageFields = (profName) => {
    setRenameInput(profName || '');
    setCategoryInput(profiles[profName]?.category || '');
    setConfirmDeleteScope('');
    setManageError('');
    setManageFeedback('');
  };

  const loadTranscriptForCurrent = async (profileName, emotionId) => {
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
  };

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
        profiles[selectedProfile]?.transcripts?.normal ||
        Object.values(profiles[selectedProfile]?.transcripts || {}).some(Boolean))
  );

  const emotionCountForSelected = selectedProfile
    ? Object.keys(profiles[selectedProfile]?.emotions || {}).length
    : 0;

  const resolvedExistingTargetChar =
    targetExistingChar && profileKeys.includes(targetExistingChar)
      ? targetExistingChar
      : selectedProfile && profileKeys.includes(selectedProfile)
        ? selectedProfile
        : profileKeys[0] || '';

  const autoExistingEmotionTag = (() => {
    const emoObj = EMOTION_OPTIONS.find((e) => e.id === existingBaseEmotion) || EMOTION_OPTIONS[1];
    const baseShort = emoObj?.shortLabel || emoObj?.label || 'Nhẹ nhàng';
    const entry = resolvedExistingTargetChar ? profiles[resolvedExistingTargetChar] : null;
    if (!entry?.emotions) return baseShort;
    const labelsMap = entry.emotion_labels || {};
    let count = 0;
    for (const ek of Object.keys(entry.emotions)) {
      if (ek === existingBaseEmotion || ek.startsWith(`${existingBaseEmotion}_`)) {
        count += 1;
      } else if (labelsMap[ek]?.base_emotion === existingBaseEmotion) {
        count += 1;
      }
    }
    return count === 0 ? baseShort : `${baseShort} ${count + 1}`;
  })();

  const resolvedExistingTagLabel = existingTagEdited ? existingCustomTag : autoExistingEmotionTag;

  const handleAttachEmotionToExistingCharacter = async () => {
    if (isAttachingExistingEmo) return;
    setAttachExistingErr('');
    if (!resolvedExistingTargetChar) {
      setAttachExistingErr('Vui lòng chọn nhân vật cần thêm file cảm xúc.');
      return;
    }
    if (!file) {
      setAttachExistingErr('Vui lòng chọn file âm thanh (.WAV, .MP3...) hoặc thu Micro.');
      return;
    }
    if (!resolvedExistingTagLabel.trim()) {
      setAttachExistingErr('Vui lòng nhập Tên Tag cảm xúc hiển thị (VD: Nhẹ nhàng, Nhẹ nhàng 2...).');
      return;
    }
    if (!voiceConsent) {
      setAttachExistingErr('Vui lòng tích xác nhận quyền sử dụng hợp pháp giọng mẫu này.');
      return;
    }

    setIsAttachingExistingEmo(true);
    try {
      const fd = new FormData();
      fd.append('target_profile_name', resolvedExistingTargetChar);
      fd.append('base_emotion', existingBaseEmotion);
      fd.append('tag_label', resolvedExistingTagLabel.trim());
      fd.append('slot_mode', existingSlotMode);
      fd.append('auto_trim_golden', existingAutoTrim && !optSummary ? 'true' : 'false');
      fd.append('clean_bgm', 'false');
      if (newProfileTranscript?.trim()) {
        fd.append('ref_transcript', newProfileTranscript.trim());
      }
      fd.append('voice_consent', 'true');
      fd.append('file', file);

      const res = await apiFetch('/api/profiles/attach-emotion-file', {
        method: 'POST',
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || 'Không thể gắn file âm thanh vào cảm xúc nhân vật.');
      }

      const saved = data.saved || {};
      setFile(null);
      setSampleReport(null);
      setRawBackupFile(null);
      setOptSummary(null);
      setNewProfileTranscript('');
      setVoiceConsent?.(false);
      setExistingTagEdited(false);
      setIsCreatingProfile(false);
      await onProfilesMutated?.(saved.profile_name || resolvedExistingTargetChar);
      if (saved.profile_name) {
        setSelectedProfile(saved.profile_name);
        setSelectedEmotion(saved.emotion_key || 'normal');
      }
    } catch (err) {
      setAttachExistingErr(err.message || 'Lỗi khi gắn file cảm xúc vào nhân vật.');
    } finally {
      setIsAttachingExistingEmo(false);
    }
  };

  useEffect(() => {
    const anyPopupOpen =
      isCreatingProfile || showTranscriptEditor || showManageDrawer;
    if (!anyPopupOpen) return undefined;
    const onKeyDown = (ev) => {
      if (ev.key === 'Escape') {
        if (showTranscriptEditor) setShowTranscriptEditor(false);
        else if (showManageDrawer) setShowManageDrawer(false);
        else if (isCreatingProfile) setIsCreatingProfile(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isCreatingProfile, showTranscriptEditor, showManageDrawer, setIsCreatingProfile]);

  return (
    <div className="studio-card" style={{ padding: '0.86rem 1.02rem' }}>
      <div className="section-header" style={{ marginBottom: '0.52rem', gap: '0.4rem', flexWrap: 'nowrap' }}>
        <div className="section-title" style={{ minWidth: 0 }}>
          <span className="step-badge">01</span>
          <ChaoIcon
            name="voice-library"
            width={17}
            style={{ color: 'var(--cs-primary-ink)', flexShrink: 0 }}
            decorative
          />
          <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            Chọn Giọng & Sắc Thái
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.34rem', marginLeft: 'auto', flexShrink: 0 }}>
          {profileKeys.length > 5 && (
            <div style={{ position: 'relative', width: '132px' }}>
              <Search
                size={12}
                style={{
                  position: 'absolute',
                  left: '0.56rem',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--cs-text-subtle)',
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
                placeholder="Tìm nhanh..."
                className="control-input"
                style={{
                  minHeight: '31px',
                  height: '31px',
                  borderRadius: '9px',
                  fontSize: '0.75rem',
                  paddingLeft: '1.72rem',
                  paddingRight: searchTerm ? '1.6rem' : '0.52rem',
                }}
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  aria-label="Xóa từ khóa tìm kiếm"
                  style={{
                    position: 'absolute',
                    right: '0.38rem',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--cs-text-subtle)',
                    cursor: 'pointer',
                    display: 'flex',
                  }}
                  title="Xóa tìm kiếm"
                >
                  <X size={12} />
                </button>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => setIsCreatingProfile(true)}
            className="btn-secondary"
            style={{
              minHeight: '31px',
              padding: '0.24rem 0.62rem',
              fontSize: '0.75rem',
              fontWeight: 700,
              borderColor: 'color-mix(in srgb, var(--cs-primary) 52%, var(--cs-border))',
              background: 'var(--cs-primary-soft)',
              color: 'var(--cs-primary-ink)',
            }}
            title="Mở cửa sổ Thêm Giọng Mới, Thu Micro, Pha Giọng hoặc Gắn File Cảm Xúc (không đẩy giao diện)"
          >
            <Plus size={14} />
            <span>Thêm Giọng</span>
          </button>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.52rem' }}>
        {/* Hàng lọc nhóm nằm gọn trên 1 dòng duy nhất, không bị rớt ô tìm kiếm lẻ loi */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.26rem', alignItems: 'center' }}>
          {favCountInLibrary > 0 && (
            <button
              type="button"
              onClick={() => {
                const nextCat = activeCategory === 'favorites' ? 'all' : 'favorites';
                setActiveCategory(nextCat);
                if (nextCat === 'favorites') {
                  const favPool = profileKeys.filter((k) => favoriteVoices.includes(k));
                  if (favPool.length > 0 && !favPool.includes(selectedProfile)) {
                    setSelectedProfile(favPool[0]);
                    setSelectedEmotion('normal');
                    syncManageFields(favPool[0]);
                  }
                }
              }}
              className="tag-pill"
              style={{
                fontSize: '0.69rem',
                padding: '0.14rem 0.46rem',
                background: activeCategory === 'favorites' ? 'var(--cs-warning-surface)' : 'var(--cs-well-bg)',
                borderColor:
                  activeCategory === 'favorites'
                    ? 'color-mix(in srgb, var(--cs-warning) 55%, var(--cs-border))'
                    : 'var(--cs-border)',
                color: activeCategory === 'favorites' ? 'var(--cs-warning)' : 'var(--cs-text-muted)',
                fontWeight: activeCategory === 'favorites' ? 700 : 600,
              }}
            >
              ★ ({favCountInLibrary})
            </button>
          )}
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
                  padding: '0.14rem 0.46rem',
                  background: isAct ? 'var(--cs-primary-soft)' : 'var(--cs-well-bg)',
                  borderColor: isAct ? 'var(--cs-primary)' : 'var(--cs-border)',
                  color: isAct ? 'var(--cs-primary-ink)' : 'var(--cs-text-muted)',
                  fontWeight: isAct ? 700 : 500,
                }}
              >
                {cat.label}
                {count > 0 ? ` (${count})` : ''}
              </button>
            );
          })}
        </div>

        <div className="responsive-2col" style={{ gap: '0.6rem' }}>
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.35rem', marginBottom: '0.28rem' }}>
              <label className="field-label" style={{ marginBottom: 0 }}>
                Nhân vật ({filteredProfileKeys.length})
              </label>
              {licenseInfo?.allowed_voices_mode === 'selected' && (
                <span
                  style={{
                    fontSize: '0.68rem',
                    color: 'var(--cs-primary-ink)',
                    fontWeight: 700,
                  }}
                  title="Danh sách giọng đã được mở theo phạm vi phân quyền của License Key hiện tại"
                >
                  Theo Key ({profileKeys.length})
                </span>
              )}
            </div>
            <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center' }}>
              <select
                value={filteredProfileKeys.includes(selectedProfile) ? selectedProfile : (filteredProfileKeys[0] || '')}
                onChange={(e) => {
                  const nextProf = e.target.value;
                  setSelectedProfile(nextProf);
                  setSelectedEmotion('normal');
                  syncManageFields(nextProf);
                }}
                className="control-select"
                style={{ flex: 1, minWidth: 0, minHeight: '38px' }}
              >
                {filteredProfileKeys.length === 0 ? (
                  <option value="">
                    {profileKeys.length === 0
                      ? connected
                        ? '(Chưa có nhân vật)'
                        : '(Đang tải kho giọng...)'
                      : '(Không khớp bộ lọc)'}
                  </option>
                ) : (
                  filteredProfileKeys.map((p) => (
                    <option key={p} value={p}>
                      {favoriteVoices.includes(p) ? `★ ${p}` : p}
                    </option>
                  ))
                )}
              </select>

              {selectedProfile && (
                <button
                  type="button"
                  onClick={() => setFavoriteVoices(toggleFavoriteVoice(selectedProfile))}
                  className="btn-secondary"
                  style={{
                    minHeight: '38px',
                    padding: '0 0.52rem',
                    flexShrink: 0,
                    borderColor: isCurrentFavorite
                      ? 'color-mix(in srgb, var(--cs-warning) 55%, var(--cs-border))'
                      : undefined,
                    background: isCurrentFavorite ? 'var(--cs-warning-surface)' : undefined,
                    color: isCurrentFavorite ? 'var(--cs-warning)' : 'var(--cs-text-muted)',
                  }}
                  title={
                    isCurrentFavorite
                      ? `Bỏ ghim "${selectedProfile}" khỏi giọng Yêu thích`
                      : `Ghim "${selectedProfile}" lên đầu danh sách Yêu thích`
                  }
                  aria-label="Ghim giọng yêu thích"
                >
                  <Star size={14} fill={isCurrentFavorite ? 'currentColor' : 'none'} />
                </button>
              )}
            </div>
          </div>

          <div>
            <label className="field-label" style={{ marginBottom: '0.28rem' }}>
              Sắc thái diễn xuất
            </label>
            <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'stretch' }}>
              <select
                value={selectedEmotion}
                onChange={(e) => {
                  const nextEmo = e.target.value;
                  setSelectedEmotion(nextEmo);
                  setConfirmDeleteScope('');
                }}
                className="control-select"
                style={{ flex: 1, minWidth: 0, minHeight: '38px' }}
                disabled={!selectedProfile}
              >
                {buildProfileEmotionOptions(profiles[selectedProfile]).map((em) => (
                  <option key={em.id} value={em.id}>
                    {em.label} {em.hasDedicatedFile ? '✓' : '(Giữ giọng gốc)'}
                  </option>
                ))}
              </select>

              {selectedProfile && (
                <button
                  type="button"
                  onClick={() => {
                    setEmotionForgerStartMode('direct_file');
                    setShowEmotionForgerModal(true);
                  }}
                  className="btn-secondary"
                  style={{
                    minHeight: '38px',
                    padding: '0 0.52rem',
                    flexShrink: 0,
                    borderColor: 'color-mix(in srgb, var(--cs-primary) 45%, var(--cs-border))',
                    color: 'var(--cs-primary-ink)',
                    fontSize: '0.72rem',
                    fontWeight: 650,
                  }}
                  title={`Thêm trực tiếp file .WAV / .MP3 cảm xúc có sẵn vào "${selectedProfile}" mà không cần tạo lại`}
                >
                  <FileAudio size={13} />
                  <span>+ File</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Thông báo 1 lần duy nhất khi Key có cấp giọng mới trên bản .EXE cũ */}
        {profileKeys.length > 0 && !isMissingNoticeHidden && missingKeyVoices.length > 0 && connected && (
          <div
            style={{
              padding: '0.48rem 0.7rem',
              borderRadius: '10px',
              background: 'var(--cs-warning-surface)',
              border: '1px solid color-mix(in srgb, var(--cs-warning) 38%, var(--cs-border))',
              fontSize: '0.73rem',
              color: 'var(--cs-warning)',
              lineHeight: 1.44,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.5rem',
            }}
          >
            <div style={{ flex: 1, minWidth: 0 }}>
              Key hiện tại có thêm <strong>{missingKeyVoices.length} giọng</strong> ({missingKeyVoices.join(', ')}) chưa có trong gói cài này.
            </div>
            <button
              type="button"
              onClick={() => persistNoticeAckToDisk(missingNoticeId, true)}
              className="tag-pill"
              style={{
                flexShrink: 0,
                fontSize: '0.68rem',
                padding: '0.14rem 0.44rem',
                borderColor: 'color-mix(in srgb, var(--cs-warning) 45%, var(--cs-border))',
                background: 'var(--cs-card-bg)',
                color: 'var(--cs-text)',
                fontWeight: 650,
              }}
            >
              <span>Đã hiểu</span>
              <X size={11} />
            </button>
          </div>
        )}

        {/* Bộ lọc không khớp */}
        {profileKeys.length > 0 && filteredProfileKeys.length === 0 && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.5rem',
              padding: '0.45rem 0.7rem',
              borderRadius: '10px',
              background: 'var(--cs-well-bg)',
              border: '1px solid var(--cs-border)',
              fontSize: '0.75rem',
              color: 'var(--cs-text-muted)',
            }}
          >
            <span>Không tìm thấy giọng khớp từ khóa hoặc nhóm đã chọn.</span>
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                setActiveCategory('all');
              }}
              className="btn-secondary"
              style={{ fontSize: '0.72rem', minHeight: '28px', padding: '0.18rem 0.55rem' }}
            >
              Xóa bộ lọc
            </button>
          </div>
        )}

        {/* Kho giọng trống */}
        {profileKeys.length === 0 && connected && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.65rem',
              padding: '0.55rem 0.75rem',
              borderRadius: '10px',
              background: 'var(--cs-well-bg)',
              border: '1px solid var(--cs-border)',
              fontSize: '0.76rem',
              color: 'var(--cs-text-muted)',
            }}
          >
            <span>Kho giọng hiện đang trống. Hãy thêm mẫu giọng (.WAV/.MP3) hoặc thu Micro.</span>
            <button
              type="button"
              onClick={() => setIsCreatingProfile(true)}
              className="btn-secondary"
              style={{ flexShrink: 0, minHeight: '30px', fontSize: '0.74rem', color: 'var(--cs-primary-ink)' }}
            >
              <UploadCloud size={13} />
              <span>+ Thêm giọng</span>
            </button>
          </div>
        )}

        {/* Thanh thao tác nhanh — tất cả các nút đều mở Cửa sổ nổi (Popup) 0px đẩy giao diện */}
        {selectedProfile && filteredProfileKeys.length > 0 && (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
              gap: '0.36rem',
            }}
          >
            <button
              type="button"
              onClick={onInspectReference}
              disabled={isLoadingRef}
              className="btn-secondary"
              style={{ justifyContent: 'center', minWidth: 0, minHeight: '34px', padding: '0.3rem 0.48rem', fontSize: '0.75rem' }}
              title="Nghe thử và xem biểu đồ sóng âm của giọng mẫu gốc bên cột phải"
            >
              {isLoadingRef ? <Loader2 size={13} className="loader" /> : <Eye size={13} />}
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                Nghe mẫu
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setEmotionForgerStartMode('ai_forge');
                setShowEmotionForgerModal(true);
              }}
              className="btn-secondary"
              style={{
                justifyContent: 'center',
                minWidth: 0,
                minHeight: '34px',
                padding: '0.3rem 0.48rem',
                fontSize: '0.75rem',
                borderColor: 'color-mix(in srgb, var(--cs-primary) 48%, var(--cs-border))',
                background: 'var(--cs-primary-soft)',
                color: 'var(--cs-primary-ink)',
                fontWeight: 650,
              }}
              title="Tạo 3 phương án sắc thái cảm xúc hoặc gắn trực tiếp file .WAV/.MP3 cảm xúc vào nhân vật (cửa sổ nổi)"
            >
              <Sparkles size={13} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                + Cảm xúc
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setShowTranscriptEditor(true);
                loadTranscriptForCurrent(selectedProfile, selectedEmotion);
              }}
              className="btn-secondary"
              style={{
                justifyContent: 'center',
                minWidth: 0,
                minHeight: '34px',
                padding: '0.3rem 0.48rem',
                fontSize: '0.75rem',
                borderColor: hasSavedTranscript
                  ? 'color-mix(in srgb, var(--cs-success) 42%, var(--cs-border))'
                  : undefined,
                color: hasSavedTranscript ? 'var(--cs-success)' : undefined,
              }}
              title="Mở cửa sổ xem & chuẩn hóa lời thoại của mẫu giọng gốc (giúp AI clone giống mẫu tối đa)"
            >
              <FileText size={13} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {hasSavedTranscript ? 'Lời mẫu ✓' : 'Lời mẫu'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                syncManageFields(selectedProfile);
                setShowManageDrawer(true);
              }}
              className="btn-secondary"
              style={{
                justifyContent: 'center',
                minWidth: 0,
                minHeight: '34px',
                padding: '0.3rem 0.48rem',
                fontSize: '0.75rem',
              }}
              title="Mở cửa sổ đổi tên nhân vật, gắn nhóm phân loại hoặc xóa giọng"
            >
              <Settings2 size={13} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                Quản lý
              </span>
            </button>
          </div>
        )}
      </div>

      {/* =====================================================================
          POPUP 1: CỬA SỔ NỔI LỜI THOẠI MẪU GỐC (0px đẩy lệch giao diện)
          ===================================================================== */}
      {selectedProfile &&
        showTranscriptEditor &&
        createPortal(
          <div
            className="cs-modal-backdrop centered"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowTranscriptEditor(false);
            }}
          >
            <div className="cs-popup-card" role="dialog" aria-modal="true">
              <div className="cs-popup-header">
                <div>
                  <div className="cs-popup-title">
                    <FileText size={17} style={{ color: 'var(--cs-primary-ink)' }} />
                    <span>Lời thoại chuẩn của mẫu &ldquo;{selectedProfile}&rdquo;</span>
                    <span className="readonly-badge" style={{ fontSize: '0.64rem' }}>
                      {isCustomTranscript ? 'Đã chuẩn hóa' : 'AI tự nhận diện'}
                    </span>
                  </div>
                  <p className="cs-popup-sub">
                    Sắc thái: <strong>{getProfileEmotionLabel(profiles[selectedProfile], selectedEmotion)}</strong> • Khớp đúng chữ và dấu câu giúp AI bám sát giọng gốc tối đa.
                  </p>
                </div>
                <button
                  type="button"
                  className="cs-popup-close"
                  onClick={() => setShowTranscriptEditor(false)}
                  aria-label="Đóng cửa sổ"
                >
                  <X size={16} />
                </button>
              </div>

              {isLoadingTranscript ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', padding: '0.5rem 0' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.8rem', color: 'var(--cs-primary-ink)' }}>
                    <Loader2 size={15} className="loader" />
                    <span>ChaoStudio AI đang nhận diện lời thoại từ file mẫu...</span>
                  </div>
                  <div className="skeleton-shimmer" style={{ height: '72px' }} />
                </div>
              ) : (
                <>
                  <textarea
                    className="control-textarea"
                    rows={3}
                    style={{ minHeight: '88px', fontSize: '0.85rem', padding: '0.6rem 0.78rem' }}
                    placeholder="Nhập chính xác nội dung câu nói trong file mẫu (để trống nếu muốn hệ thống tự động nhận diện theo thời lượng thực)..."
                    value={refTranscript}
                    onChange={(e) => setRefTranscript(e.target.value)}
                  />
                  {transcriptError && (
                    <div style={{ fontSize: '0.76rem', color: 'var(--cs-error)' }}>{transcriptError}</div>
                  )}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '0.74rem', color: 'var(--cs-text-muted)' }}>
                      Mẹo: Nếu file mẫu dài trên 18 giây, bạn có thể để trống để AI tự khớp đúng đoạn mẫu vàng.
                    </span>
                    <div style={{ display: 'flex', gap: '0.45rem' }}>
                      <button
                        type="button"
                        onClick={() => setShowTranscriptEditor(false)}
                        className="btn-secondary"
                      >
                        Đóng
                      </button>
                      <button
                        type="button"
                        onClick={handleSaveTranscript}
                        disabled={isSavingTranscript}
                        className="btn-generate"
                        style={{ width: 'auto', minHeight: '38px', padding: '0 1rem', fontSize: '0.82rem' }}
                      >
                        {isSavingTranscript ? (
                          <Loader2 size={14} className="loader" />
                        ) : transcriptSavedDone ? (
                          <Check size={14} />
                        ) : (
                          <Save size={14} />
                        )}
                        <span>{transcriptSavedDone ? 'Đã lưu lời mẫu!' : 'Lưu lời mẫu'}</span>
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>,
          document.body
        )}

      {/* =====================================================================
          POPUP 2: CỬA SỔ NỔI QUẢN LÝ NHÂN VẬT (0px đẩy lệch giao diện)
          ===================================================================== */}
      {selectedProfile &&
        showManageDrawer &&
        createPortal(
          <div
            className="cs-modal-backdrop centered"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowManageDrawer(false);
            }}
          >
            <div className="cs-popup-card" role="dialog" aria-modal="true">
              <div className="cs-popup-header">
                <div>
                  <div className="cs-popup-title">
                    <Settings2 size={17} style={{ color: 'var(--cs-primary-ink)' }} />
                    <span>Quản lý hồ sơ &ldquo;{selectedProfile}&rdquo;</span>
                  </div>
                  <p className="cs-popup-sub">
                    Đổi tên hiển thị, phân nhóm bộ lọc hoặc dọn dẹp các sắc thái không còn sử dụng.
                  </p>
                </div>
                <button
                  type="button"
                  className="cs-popup-close"
                  onClick={() => setShowManageDrawer(false)}
                  aria-label="Đóng cửa sổ"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="responsive-2col" style={{ gap: '0.65rem' }}>
                <div>
                  <label className="field-label">Đổi tên nhân vật</label>
                  <input
                    type="text"
                    value={renameInput}
                    onChange={(e) => setRenameInput(e.target.value)}
                    className="control-input"
                  />
                </div>
                <div>
                  <label className="field-label">Phân nhóm thẻ</label>
                  <select
                    value={categoryInput}
                    onChange={(e) => setCategoryInput(e.target.value)}
                    className="control-select"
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

              {manageFeedback && (
                <div style={{ fontSize: '0.78rem', color: 'var(--cs-success)', fontWeight: 700 }}>
                  {manageFeedback}
                </div>
              )}
              {manageError && (
                <div style={{ fontSize: '0.78rem', color: 'var(--cs-error)' }}>{manageError}</div>
              )}

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '0.5rem',
                  paddingTop: '0.35rem',
                  borderTop: '1px solid var(--cs-border)',
                }}
              >
                {!confirmDeleteScope ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                    {emotionCountForSelected > 1 && profiles[selectedProfile]?.emotions?.[selectedEmotion] && (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteScope('emotion')}
                        disabled={isMutatingProfile}
                        className="btn-secondary"
                        style={{
                          minHeight: '34px',
                          fontSize: '0.74rem',
                          borderColor: 'color-mix(in srgb, var(--cs-error) 38%, var(--cs-border))',
                          color: 'var(--cs-error)',
                        }}
                      >
                        <Trash2 size={13} />
                        <span>
                          Xóa sắc thái &ldquo;{getProfileEmotionLabel(profiles[selectedProfile], selectedEmotion)}&rdquo;
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setConfirmDeleteScope('profile')}
                      disabled={isMutatingProfile || profileKeys.length <= 1}
                      className="btn-secondary"
                      style={{
                        minHeight: '34px',
                        fontSize: '0.74rem',
                        borderColor: 'color-mix(in srgb, var(--cs-error) 38%, var(--cs-border))',
                        color: 'var(--cs-error)',
                      }}
                      title={profileKeys.length <= 1 ? 'Cần giữ ít nhất 1 nhân vật trong kho' : 'Xóa toàn bộ nhân vật này'}
                    >
                      <Trash2 size={13} />
                      <span>Xóa nhân vật</span>
                    </button>
                  </div>
                ) : (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.42rem', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '0.75rem', color: 'var(--cs-error)', fontWeight: 700 }}>
                      {confirmDeleteScope === 'emotion'
                        ? `Xóa riêng mẫu "${getProfileEmotionLabel(profiles[selectedProfile], selectedEmotion)}"?`
                        : `Xóa vĩnh viễn "${selectedProfile}"?`}
                    </span>
                    <button
                      type="button"
                      onClick={handleConfirmDelete}
                      disabled={isMutatingProfile}
                      className="btn-secondary"
                      style={{
                        minHeight: '32px',
                        fontSize: '0.74rem',
                        background: 'var(--cs-error-surface)',
                        borderColor: 'var(--cs-error)',
                        color: 'var(--cs-error)',
                      }}
                    >
                      {isMutatingProfile ? <Loader2 size={12} className="loader" /> : <span>Chắc chắn xóa</span>}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteScope('')}
                      className="btn-secondary"
                      style={{ minHeight: '32px', fontSize: '0.74rem' }}
                    >
                      Hủy
                    </button>
                  </div>
                )}

                <div style={{ display: 'flex', gap: '0.45rem' }}>
                  <button
                    type="button"
                    onClick={() => setShowManageDrawer(false)}
                    className="btn-secondary"
                  >
                    Đóng
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveProfileMeta}
                    disabled={isMutatingProfile}
                    className="btn-generate"
                    style={{ width: 'auto', minHeight: '38px', padding: '0 1rem', fontSize: '0.82rem' }}
                  >
                    {isMutatingProfile ? <Loader2 size={14} className="loader" /> : <Save size={14} />}
                    <span>Lưu hồ sơ</span>
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* =====================================================================
          POPUP 3: CỬA SỔ NỔI + THÊM GIỌNG MỚI / THU MICRO / PHA GIỌNG / GẮN FILE
          ===================================================================== */}
      {isCreatingProfile &&
        createPortal(
          <div
            className="cs-modal-backdrop centered"
            onClick={(e) => {
              if (e.target === e.currentTarget) setIsCreatingProfile(false);
            }}
          >
            <div className="cs-popup-card wide" role="dialog" aria-modal="true">
              <div className="cs-popup-header">
                <div>
                  <div className="cs-popup-title">
                    <ChaoIcon name="voice-add" width={19} style={{ color: 'var(--cs-primary-ink)' }} decorative />
                    <span>Thêm Giọng Mới & Gắn File Cảm Xúc</span>
                  </div>
                  <p className="cs-popup-sub">
                    Tải mẫu âm thanh rõ tiếng (4–10 giây, không nhạc nền), thu Micro trực tiếp hoặc pha trộn màu giọng mới vào Kho Giọng.
                  </p>
                </div>
                <button
                  type="button"
                  className="cs-popup-close"
                  onClick={() => setIsCreatingProfile(false)}
                  aria-label="Đóng cửa sổ Thêm Giọng"
                >
                  <X size={16} />
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.68rem' }}>
                {profileKeys.length > 0 && (
                  <div>
                    <label className="field-label">Mục tiêu lưu mẫu âm thanh</label>
                    <div
                      className="segmented-tabs"
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                        width: '100%',
                      }}
                    >
                      <button
                        type="button"
                        className={`segmented-btn ${addTargetMode === 'new_character' ? 'active' : ''}`}
                        onClick={() => {
                          setAddTargetMode('new_character');
                          setAttachExistingErr('');
                        }}
                      >
                        <UploadCloud size={13} />
                        <span>Tạo nhân vật mới</span>
                      </button>
                      <button
                        type="button"
                        className={`segmented-btn ${addTargetMode === 'existing_emotion' ? 'active' : ''}`}
                        onClick={() => {
                          setAddTargetMode('existing_emotion');
                          if (addSourceMode === 'blend') setAddSourceMode('upload');
                          setAttachExistingErr('');
                        }}
                      >
                        <FileAudio size={13} />
                        <span>Gắn cảm xúc vào nhân vật có sẵn</span>
                      </button>
                    </div>
                  </div>
                )}

                <div>
                  <label className="field-label">
                    {addTargetMode === 'existing_emotion'
                      ? 'Nguồn file âm thanh cảm xúc (.WAV / .MP3)'
                      : 'Phương thức tạo giọng mới'}
                  </label>
                  <div
                    className="segmented-tabs"
                    style={{
                      display: 'grid',
                      gridTemplateColumns:
                        addTargetMode !== 'existing_emotion' && profileKeys.length >= 2
                          ? 'repeat(3, minmax(0, 1fr))'
                          : 'repeat(2, minmax(0, 1fr))',
                      width: '100%',
                    }}
                  >
                    <button
                      type="button"
                      className={`segmented-btn ${addSourceMode === 'upload' ? 'active' : ''}`}
                      onClick={() => {
                        setAddSourceMode('upload');
                        setFile(null);
                        setSampleReport(null);
                      }}
                    >
                      <UploadCloud size={13} />
                      <span>Tải file (.WAV/.MP3)</span>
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
                      <Mic size={13} />
                      <span>Thu Micro</span>
                    </button>
                    {addTargetMode !== 'existing_emotion' && profileKeys.length >= 2 && (
                      <button
                        type="button"
                        disabled={isBlendLocked}
                        className={`segmented-btn ${addSourceMode === 'blend' ? 'active' : ''}`}
                        onClick={() => {
                          if (isBlendLocked) return;
                          setAddSourceMode('blend');
                          setFile(null);
                          setSampleReport(null);
                          setBlendErr('');
                        }}
                        title={
                          isBlendLocked
                            ? 'Tính năng Pha Giọng thuộc Gói VIP — liên hệ Admin để nâng cấp mở khóa'
                            : 'Trộn màu âm của 2 nhân vật để tạo ra giọng mới độc quyền'
                        }
                      >
                        <Sparkles size={13} />
                        <span>{isBlendLocked ? 'Pha giọng (VIP)' : 'Pha giọng'}</span>
                      </button>
                    )}
                  </div>
                </div>

                {addTargetMode === 'existing_emotion' && profileKeys.length > 0 ? (
                  <div className="sub-drawer" style={{ display: 'flex', flexDirection: 'column', gap: '0.52rem' }}>
                    <div className="responsive-2col" style={{ gap: '0.55rem' }}>
                      <div>
                        <label className="field-label">Chọn nhân vật có sẵn</label>
                        <select
                          value={resolvedExistingTargetChar}
                          onChange={(e) => {
                            setTargetExistingChar(e.target.value);
                            setExistingTagEdited(false);
                          }}
                          className="control-select"
                          style={{ background: 'var(--cs-card-bg)' }}
                        >
                          {profileKeys.map((p) => (
                            <option key={p} value={p}>
                              {p} ({Object.keys(profiles[p]?.emotions || {}).length} sắc thái)
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="field-label">Nhóm cảm xúc gốc</label>
                        <select
                          value={existingBaseEmotion}
                          onChange={(e) => {
                            setExistingBaseEmotion(e.target.value);
                            setExistingTagEdited(false);
                          }}
                          className="control-select"
                          style={{ background: 'var(--cs-card-bg)' }}
                        >
                          {EMOTION_OPTIONS.map((em) => (
                            <option key={em.id} value={em.id}>
                              {em.shortLabel || em.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="responsive-2col" style={{ gap: '0.55rem' }}>
                      <div>
                        <label className="field-label">Tên Tag cảm xúc hiển thị</label>
                        <input
                          type="text"
                          placeholder="VD: Nhẹ nhàng, Nhẹ nhàng 2..."
                          value={resolvedExistingTagLabel}
                          onChange={(e) => {
                            setExistingCustomTag(e.target.value);
                            setExistingTagEdited(true);
                          }}
                          className="control-input"
                          style={{ background: 'var(--cs-card-bg)' }}
                        />
                      </div>
                      <div>
                        <label className="field-label">Khi trùng tên Tag đã có</label>
                        <select
                          value={existingSlotMode}
                          onChange={(e) => setExistingSlotMode(e.target.value)}
                          className="control-select"
                          style={{ background: 'var(--cs-card-bg)' }}
                        >
                          <option value="auto_new">Tự thêm số mới (VD: Nhẹ nhàng 2)</option>
                          <option value="overwrite">Ghi đè mẫu cảm xúc cùng tên</option>
                        </select>
                      </div>
                    </div>

                    <label
                      className="toggle-row"
                      style={{
                        justifyContent: 'flex-start',
                        gap: '0.45rem',
                        padding: '0.42rem 0.6rem',
                        background: 'var(--cs-card-bg)',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={existingAutoTrim}
                        onChange={(e) => setExistingAutoTrim(e.target.checked)}
                        style={{ width: '15px', height: '15px', accentColor: 'var(--cs-primary)', flexShrink: 0 }}
                      />
                      <span style={{ fontSize: '0.73rem', color: 'var(--cs-text-muted)', lineHeight: 1.4 }}>
                        Tự cắt đoạn Mẫu Vàng 8–10s rõ nhất nếu file dài trên 12 giây (giữ nguyên 100% giọng gốc, không render lại)
                      </span>
                    </label>
                  </div>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr 1fr', gap: '0.55rem' }}>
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
                      <label className="field-label">Nhóm phân loại</label>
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
                )}

                {addSourceMode === 'blend' ? (
                  <div className="sub-drawer" style={{ display: 'flex', flexDirection: 'column', gap: '0.62rem' }}>
                    <div style={{ fontSize: '0.76rem', color: 'var(--cs-text-muted)', lineHeight: 1.48 }}>
                      Pha màu âm sắc Formant của 2 nhân vật kèm chỉnh độ Trầm/Thanh để tạo <strong>giọng thương hiệu độc quyền 100% không đụng hàng</strong>:
                    </div>

                    <div className="responsive-2col" style={{ gap: '0.52rem' }}>
                      <div>
                        <label className="field-label">Giọng thành phần A ({Math.round((1 - blendRatioB) * 100)}%)</label>
                        <select
                          value={resolvedBlendA}
                          onChange={(e) => setBlendVoiceA(e.target.value)}
                          className="control-select"
                          style={{ background: 'var(--cs-card-bg)' }}
                        >
                          {profileKeys.map((k) => (
                            <option key={k} value={k}>
                              {k}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="field-label">Giọng thành phần B ({Math.round(blendRatioB * 100)}%)</label>
                        <select
                          value={resolvedBlendB}
                          onChange={(e) => setBlendVoiceB(e.target.value)}
                          className="control-select"
                          style={{ background: 'var(--cs-card-bg)' }}
                        >
                          {profileKeys.map((k) => (
                            <option key={k} value={k}>
                              {k}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="responsive-2col" style={{ gap: '0.65rem' }}>
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.74rem', marginBottom: '0.22rem' }}>
                          <span style={{ color: 'var(--cs-text-muted)', fontWeight: 600 }}>Tỷ lệ pha A ⇄ B</span>
                          <span className="mono" style={{ color: 'var(--cs-primary-ink)', fontWeight: 700 }}>
                            {Math.round((1 - blendRatioB) * 100)}% / {Math.round(blendRatioB * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min="0.10"
                          max="0.90"
                          step="0.05"
                          value={blendRatioB}
                          onChange={(e) => setBlendRatioB(parseFloat(e.target.value))}
                        />
                      </div>

                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.74rem', marginBottom: '0.22rem' }}>
                          <span style={{ color: 'var(--cs-text-muted)', fontWeight: 600 }}>Độ Trầm / Thanh</span>
                          <span className="mono" style={{ color: 'var(--cs-primary-ink)', fontWeight: 700 }}>
                            {blendPitchSemi > 0 ? `+${blendPitchSemi.toFixed(1)}` : blendPitchSemi.toFixed(1)} st
                          </span>
                        </div>
                        <input
                          type="range"
                          min="-3.0"
                          max="3.0"
                          step="0.5"
                          value={blendPitchSemi}
                          onChange={(e) => setBlendPitchSemi(parseFloat(e.target.value))}
                        />
                      </div>
                    </div>

                    <div>
                      <label className="field-label">Câu thoại nghe thử giọng mới</label>
                      <input
                        type="text"
                        value={blendTestText}
                        onChange={(e) => setBlendTestText(e.target.value)}
                        className="control-input"
                        style={{ fontSize: '0.8rem', background: 'var(--cs-card-bg)' }}
                      />
                    </div>

                    {blendPreviewUrl && <OceanAudioPlayer src={blendPreviewUrl} compact autoPlay />}

                    {blendErr && (
                      <div style={{ fontSize: '0.75rem', color: 'var(--cs-error)', fontWeight: 600 }}>
                        {blendErr}
                      </div>
                    )}

                    <div style={{ display: 'flex', gap: '0.48rem', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        onClick={handlePreviewBlendedVoice}
                        disabled={isBlendingPreview || isSavingBlend}
                        className="btn-secondary"
                        style={{ flex: '1 1 135px', borderColor: 'var(--cs-primary)', color: 'var(--cs-primary-ink)' }}
                      >
                        {isBlendingPreview ? <Loader2 size={14} className="loader" /> : <Headphones size={14} />}
                        <span>{isBlendingPreview ? 'Đang đúc thử...' : 'Nghe thử giọng pha'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleSaveBlendedVoice}
                        disabled={isSavingBlend || isBlendingPreview || !newProfileName.trim()}
                        className="btn-generate"
                        style={{ flex: '1.3 1 170px', minHeight: '40px', fontSize: '0.82rem' }}
                        title={!newProfileName.trim() ? 'Nhập Tên nhân vật ở ô trên cùng để lưu' : undefined}
                      >
                        {isSavingBlend ? <Loader2 size={14} className="loader" /> : <Save size={14} />}
                        <span>Lưu Giọng Pha Vào Kho</span>
                      </button>
                    </div>
                  </div>
                ) : addSourceMode === 'upload' ? (
                  <>
                    <div
                      className={`upload-dropzone ${file ? 'active' : ''}`}
                      onClick={() => fileInputRef.current?.click()}
                      style={{ padding: '0.78rem' }}
                    >
                      <img
                        src={chaoAsset(`illustrations/upload-audio-${theme}.svg`)}
                        alt=""
                        width="58"
                        height="44"
                        style={{ objectFit: 'contain' }}
                      />
                      <span style={{ fontSize: '0.82rem', fontWeight: 600, color: file ? 'var(--cs-primary-ink)' : 'var(--cs-text-muted)' }}>
                        {file ? file.name : 'Chọn file mẫu (.wav, .mp3 — khuyên dùng 4–10s rõ tiếng, không nhạc nền)'}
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

                {file && isEvaluatingSample && (
                  <div className="skeleton-shimmer" style={{ height: '54px' }} />
                )}

                {file && !isEvaluatingSample && sampleReport && (
                  <div
                    className="sub-drawer"
                    style={{
                      padding: '0.62rem 0.78rem',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.36rem',
                      borderColor:
                        sampleReport.score >= 85
                          ? 'var(--cs-success)'
                          : sampleReport.score >= 68
                            ? 'var(--cs-primary)'
                            : 'var(--cs-warning)',
                      background:
                        sampleReport.score >= 85
                          ? 'var(--cs-success-surface)'
                          : sampleReport.score >= 68
                            ? 'var(--cs-primary-soft)'
                            : 'var(--cs-warning-surface)',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.35rem',
                          fontSize: '0.77rem',
                          fontWeight: 700,
                          color:
                            sampleReport.score >= 85
                              ? 'var(--cs-success)'
                              : sampleReport.score >= 68
                                ? 'var(--cs-primary-ink)'
                                : 'var(--cs-warning)',
                        }}
                      >
                        {sampleReport.score >= 68 ? <ShieldCheck size={14} /> : <AlertTriangle size={14} />}
                        <span>
                          Điểm mẫu giọng: {sampleReport.score}/100 • {sampleReport.tier_label}
                        </span>
                      </span>
                      <span className="mono" style={{ fontSize: '0.7rem', color: 'var(--cs-text-muted)' }}>
                        Thoại: {sampleReport.speech_sec}s • Sạch: {sampleReport.snr_db}dB
                        {sampleReport.f0_hz > 0 ? ` • ${Math.round(sampleReport.f0_hz)}Hz` : ''}
                      </span>
                    </div>

                    <div className="job-progress-track" style={{ height: '6px' }}>
                      <div
                        style={{
                          height: '100%',
                          width: `${sampleReport.score}%`,
                          background:
                            sampleReport.score >= 85
                              ? 'var(--cs-success)'
                              : sampleReport.score >= 68
                                ? 'var(--cs-primary)'
                                : 'var(--cs-warning)',
                        }}
                      />
                    </div>

                    {sampleReport.warnings?.length > 0 ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.18rem' }}>
                        {sampleReport.warnings.map((w, idx) => (
                          <span key={idx} style={{ fontSize: '0.72rem', color: 'var(--cs-warning)', lineHeight: 1.4 }}>
                            • {w}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span style={{ fontSize: '0.72rem', color: 'var(--cs-text-muted)', lineHeight: 1.4 }}>
                        {sampleReport.recommendation}
                      </span>
                    )}

                    <div
                      style={{
                        marginTop: '0.25rem',
                        paddingTop: '0.42rem',
                        borderTop: '1px dashed var(--cs-border-control)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.38rem',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.35rem', flexWrap: 'wrap' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.32rem', flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            onClick={() => handleOptimizeGoldenSample(false, false)}
                            disabled={isOptimizingSample}
                            className="btn-secondary"
                            style={{
                              minHeight: '28px',
                              padding: '0.18rem 0.56rem',
                              fontSize: '0.72rem',
                              borderColor: 'var(--cs-primary)',
                              color: 'var(--cs-primary-ink)',
                              background: 'var(--cs-card-bg)',
                            }}
                          >
                            {isOptimizingSample ? <Loader2 size={12} className="loader" /> : <Scissors size={12} />}
                            <span>Tự cắt Mẫu Vàng 6–10s</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleOptimizeGoldenSample(false, true)}
                            disabled={isOptimizingSample}
                            className="btn-secondary"
                            style={{
                              minHeight: '28px',
                              padding: '0.18rem 0.54rem',
                              fontSize: '0.71rem',
                              borderColor: sampleReport.snr_db < 22 ? 'var(--cs-warning)' : undefined,
                              color: sampleReport.snr_db < 22 ? 'var(--cs-warning)' : 'var(--cs-primary-ink)',
                              background: 'var(--cs-card-bg)',
                            }}
                          >
                            <Sparkles size={11} />
                            <span>Lọc tạp âm & Tối ưu</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setShowManualTrim((v) => !v)}
                            className="btn-secondary"
                            style={{
                              minHeight: '28px',
                              padding: '0.18rem 0.48rem',
                              fontSize: '0.71rem',
                              background: 'var(--cs-card-bg)',
                            }}
                          >
                            <span>{showManualTrim ? 'Ẩn cắt tay' : 'Cắt giây'}</span>
                          </button>

                          {rawBackupFile && (
                            <button
                              type="button"
                              onClick={handleRestoreOriginalSample}
                              className="btn-secondary"
                              style={{
                                minHeight: '28px',
                                padding: '0.18rem 0.48rem',
                                fontSize: '0.71rem',
                                background: 'var(--cs-card-bg)',
                              }}
                            >
                              <RotateCcw size={11} />
                              <span>Hoàn tác gốc</span>
                            </button>
                          )}
                        </div>

                        {optSummary && (
                          <span className="mono" style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--cs-success)' }}>
                            Đã lọc {optSummary.startSec}s→{optSummary.endSec}s ({optSummary.beforeScore}→{optSummary.afterScore}đ)
                          </span>
                        )}
                      </div>

                      {showManualTrim && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                          <span style={{ fontSize: '0.71rem', color: 'var(--cs-text-muted)' }}>Từ (s):</span>
                          <input
                            type="number"
                            step="0.2"
                            min="0"
                            value={trimStartInput}
                            onChange={(e) => setTrimStartInput(e.target.value)}
                            className="control-input mono"
                            style={{ width: '64px', minHeight: '28px', padding: '0.15rem 0.4rem', fontSize: '0.74rem', background: 'var(--cs-card-bg)' }}
                          />
                          <span style={{ fontSize: '0.71rem', color: 'var(--cs-text-muted)' }}>Đến (s):</span>
                          <input
                            type="number"
                            step="0.2"
                            min="0.5"
                            value={trimEndInput}
                            onChange={(e) => setTrimEndInput(e.target.value)}
                            className="control-input mono"
                            style={{ width: '64px', minHeight: '28px', padding: '0.15rem 0.4rem', fontSize: '0.74rem', background: 'var(--cs-card-bg)' }}
                          />
                          <button
                            type="button"
                            onClick={() => handleOptimizeGoldenSample(true)}
                            disabled={isOptimizingSample}
                            className="btn-secondary"
                            style={{ minHeight: '28px', padding: '0.16rem 0.52rem', fontSize: '0.71rem', background: 'var(--cs-card-bg)' }}
                          >
                            Áp dụng cắt
                          </button>
                        </div>
                      )}

                      {optSummary?.previewUrl && <OceanAudioPlayer src={optSummary.previewUrl} compact />}

                      {optErr && (
                        <span style={{ fontSize: '0.71rem', color: 'var(--cs-error)', fontWeight: 600 }}>{optErr}</span>
                      )}
                    </div>
                  </div>
                )}

                {addSourceMode !== 'blend' && (
                  <>
                    <div>
                      <label className="field-label">
                        Lời thoại trong file mẫu (Khuyên nhập nếu mẫu ngắn 4–12s — giúp giống mẫu nhất)
                      </label>
                      <input
                        type="text"
                        placeholder="Để trống nếu muốn ChaoStudio AI tự nhận diện khớp thời lượng thực..."
                        value={newProfileTranscript}
                        onChange={(e) => setNewProfileTranscript(e.target.value)}
                        className="control-input"
                        style={{ fontSize: '0.83rem' }}
                      />
                    </div>

                    <label
                      className="toggle-row"
                      style={{
                        justifyContent: 'flex-start',
                        alignItems: 'flex-start',
                        gap: '0.55rem',
                        padding: '0.55rem 0.72rem',
                        background: voiceConsent ? 'var(--cs-success-surface)' : 'var(--cs-well-bg)',
                        borderColor: voiceConsent ? 'var(--cs-success)' : 'var(--cs-border-control)',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(voiceConsent)}
                        onChange={(e) => setVoiceConsent?.(e.target.checked)}
                        style={{ width: '16px', height: '16px', accentColor: 'var(--cs-success)', flexShrink: 0, marginTop: '2px' }}
                      />
                      <span style={{ fontSize: '0.75rem', color: 'var(--cs-text-muted)', lineHeight: 1.45 }}>
                        Tôi xác nhận có quyền sử dụng hợp pháp giọng mẫu này (theo Nghị định 13/2023/NĐ-CP) và chịu trách nhiệm trước pháp luật.
                      </span>
                    </label>

                    {attachExistingErr && addTargetMode === 'existing_emotion' && (
                      <div style={{ fontSize: '0.75rem', color: 'var(--cs-error)', fontWeight: 600 }}>
                        {attachExistingErr}
                      </div>
                    )}

                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        onClick={() => setIsCreatingProfile(false)}
                        className="btn-secondary"
                      >
                        Đóng
                      </button>
                      <button
                        type="button"
                        onClick={
                          addTargetMode === 'existing_emotion' && profileKeys.length > 0
                            ? handleAttachEmotionToExistingCharacter
                            : onSaveNewProfile
                        }
                        disabled={
                          !file ||
                          isSavingSample ||
                          isAttachingExistingEmo ||
                          !voiceConsent ||
                          (addTargetMode !== 'existing_emotion' && !newProfileName.trim())
                        }
                        className="btn-generate"
                        style={{ width: 'auto', minHeight: '42px', padding: '0 1.25rem', fontSize: '0.84rem' }}
                        title={
                          !file
                            ? 'Vui lòng chọn file âm thanh mẫu hoặc thu Micro'
                            : !voiceConsent
                              ? 'Vui lòng tích xác nhận quyền sử dụng giọng mẫu ở trên'
                              : undefined
                        }
                      >
                        {isSavingSample || isAttachingExistingEmo ? (
                          <Loader2 size={15} className="loader" />
                        ) : (
                          <Save size={15} />
                        )}
                        <span>
                          {addTargetMode === 'existing_emotion' && profileKeys.length > 0
                            ? `Gắn file cảm xúc "${resolvedExistingTagLabel || 'Mới'}" vào "${resolvedExistingTargetChar}"`
                            : `Lưu vào Kho Giọng "${newProfileName.trim() || 'Mới'}"`}
                        </span>
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* =====================================================================
          POPUP 4: THIẾT KẾ BIẾN THỂ CẢM XÚC & GẮN FILE .WAV/.MP3
          ===================================================================== */}
      {showEmotionForgerModal &&
        createPortal(
          <EmotionVariantForger
            key={emotionForgerStartMode}
            isModal
            profiles={profiles}
            initialProfile={selectedProfile}
            initialWorkMode={emotionForgerStartMode}
            onClose={() => setShowEmotionForgerModal(false)}
            onVariantSaved={async (saved) => {
              await onProfilesMutated?.();
              if (saved?.profile_name) {
                setSelectedProfile(saved.profile_name);
                setSelectedEmotion(saved.emotion_key || 'normal');
              }
            }}
          />,
          document.body
        )}
    </div>
  );
}
