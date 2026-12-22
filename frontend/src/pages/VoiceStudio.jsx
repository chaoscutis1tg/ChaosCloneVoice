/**
 * ============================================================================
 * MODULE: pages/VoiceStudio.jsx
 * Phòng Thu Giọng AI 3 Bước Tinh Gọn (Pastel Fox v2):
 *   01 Chọn Giọng & Sắc Thái -> 02 Kịch Bản & Tạo Giọng -> 03 Bản Nghe & Kết Quả
 *   (Thu gọn thông minh các công cụ nâng cao: Tách lời Audio, Tinh chỉnh sâu, Phổ FFT)
 * ============================================================================
 */

import { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  LayoutList,
  Users,
  UserPlus,
  Loader2,
  PlayCircle,
  Play,
  Square,
  Download,
  DownloadCloud,
  FileText,
  BarChart2,
  Waves,
  Headphones,
  Trash2,
  Check,
  ChevronDown,
  ChevronUp,
  Sparkles,
  X,
  Upload,
  Scissors,
  Film,
  StopCircle,
  Keyboard,
  Save,
  FolderOpen,
  ShieldAlert,
  Globe,
  Layers,
  Plus,
  Eye,
  RotateCcw,
  RotateCw,
  Target,
  Sliders,
} from 'lucide-react';

import { ChaoMascot, ChaoIcon } from '../components/brand';
import { chaoAsset } from '../components/brand/assetPaths';
import {
  apiFetch,
  buildApiUrl,
  decodeMetricsHeader,
  buildProfileEmotionOptions,
  LANGUAGE_OPTIONS,
  loadStudioPreferences,
} from '../services/api';
import { analyzeAudioBlobForCharts } from '../utils/audioMetrics';
import { loadSavedVnImeMode, saveVnImeMode } from '../utils/vietnameseIme';
import { useScriptUndoHistory } from '../utils/useScriptUndoHistory';
import { useChaoTheme } from '../utils/theme';
import StudioHeader from '../components/StudioHeader';
import VoiceSelector from '../components/VoiceSelector';
import TuningPanel from '../components/TuningPanel';
import AudioVisualizer from '../components/AudioVisualizer';
import AcousticMetricsGrid from '../components/AcousticMetricsGrid';
import BatchResultCard from '../components/BatchResultCard';
import OceanAudioPlayer from '../components/OceanAudioPlayer';
import JobHistoryDrawer from '../components/JobHistoryDrawer';
import ChaoDirectorBar from '../components/ChaoDirectorBar';

const LAST_JOB_STORAGE_KEY = 'chaos_active_job_id';
const MAX_ANALYZED_BLOB_CACHE = 160;

const ACTING_TAGS = [
  { tag: '[sụt sịt]', label: '+ Sụt sịt', tip: 'Chèn tiếng sụt sịt mũi nhẹ khớp màu âm mẫu', isPause: false },
  { tag: '[nghẹn giọng]', label: '+ Nghẹn giọng', tip: 'Rung giọng nghẹn ngào như đang nén khóc ở vế kế tiếp', isPause: false },
  { tag: '[thở dài]', label: '+ Thở dài', tip: 'AI thở dài tự nhiên bằng chính giọng nhân vật', isPause: false },
  { tag: '[cười]', label: '+ Bật cười', tip: 'AI bật cười tự nhiên bằng chính giọng nhân vật', isPause: false },
  { tag: '[hừ giọng]', label: '+ Hừ giọng', tip: 'Tiếng hừ / gằn giọng khi tức giận hoặc khó chịu', isPause: false },
  { tag: '[ngạc nhiên]', label: '+ Ngạc nhiên', tip: 'Tiếng cảm thán thảng thốt bằng giọng nhân vật', isPause: false },
  { tag: '[nghỉ 0.5s]', label: '⏱ Nghỉ 0.5s', tip: 'Ngắt nghỉ chính xác 0.5 giây không bị AI cắt mất', isPause: true },
  { tag: '[nghỉ 1s]', label: '⏱ Nghỉ 1s', tip: 'Ngắt nghỉ sâu 1.0 giây chuyển đoạn cảm xúc', isPause: true },
];

const PRESET_CONFIG_MAP = {
  similarity: { temperature: 0.30, guidanceScale: 2.50, numSteps: 0, classTemperature: 0.00, timbreMatch: false },
  natural: { temperature: 0.42, guidanceScale: 2.15, numSteps: 0, classTemperature: 0.04, timbreMatch: true },
  studio: { temperature: 0.32, guidanceScale: 2.45, numSteps: 52, classTemperature: 0.00, timbreMatch: false },
};

export default function VoiceStudio() {
  const { theme } = useChaoTheme();
  const initialPrefs = loadStudioPreferences();
  const basePresetCfg = PRESET_CONFIG_MAP[initialPrefs.defaultPreset] || PRESET_CONFIG_MAP.similarity;

  const [renderDevice, setRenderDevice] = useState(initialPrefs.defaultDevice || 'auto');
  const {
    scriptTextareaRef,
    text,
    scriptMode,
    setScriptMode,
    canUndo,
    canRedo,
    commitScriptChange,
    handleTextareaChange,
    hydrateInitialScript,
    recordSelection,
    undoScript,
    redoScript,
  } = useScriptUndoHistory('', 'single');
  const [language, setLanguage] = useState('vi');
  const [vnImeMode, setVnImeMode] = useState(() => loadSavedVnImeMode());
  const [studioNotice, setStudioNotice] = useState('');
  const [studioSuccessNotice, setStudioSuccessNotice] = useState('');

  useEffect(() => {
    const onImeChanged = (ev) => {
      if (ev?.detail) setVnImeMode(ev.detail);
    };
    window.addEventListener('chaostudio-vn-ime-changed', onImeChanged);
    return () => window.removeEventListener('chaostudio-vn-ime-changed', onImeChanged);
  }, []);

  // Hồ sơ nhân vật
  const [profiles, setProfiles] = useState({});
  const [selectedProfile, setSelectedProfile] = useState('');
  const [selectedEmotion, setSelectedEmotion] = useState('normal');

  // Thanh chèn vai nhanh cho chế độ Hội thoại Đa Nhân Vật
  const [roleSpeaker, setRoleSpeaker] = useState('');
  const [roleEmotion, setRoleEmotion] = useState('normal');
  const [dialogueGapSec, setDialogueGapSec] = useState(0.38);

  // Tạo mới hồ sơ nhân vật (Tải file / Thu Micro)
  const [isCreatingProfile, setIsCreatingProfile] = useState(false);
  const [newProfileName, setNewProfileName] = useState('');
  const [newProfileEmotion, setNewProfileEmotion] = useState('normal');
  const [newProfileCategory, setNewProfileCategory] = useState('');
  const [newProfileTranscript, setNewProfileTranscript] = useState('');
  const [voiceConsent, setVoiceConsent] = useState(false);
  const [file, setFile] = useState(null);
  const [isSavingSample, setIsSavingSample] = useState(false);

  // Tham số tinh chỉnh giọng (Mặc định: Giống mẫu gốc nhất — 100% nguyên bản âm sắc & nhịp thở)
  const [presetId, setPresetId] = useState(initialPrefs.defaultPreset || 'similarity');
  const [speed, setSpeed] = useState(initialPrefs.defaultSpeed ?? 1.0);
  const [temperature, setTemperature] = useState(basePresetCfg.temperature);
  const [guidanceScale, setGuidanceScale] = useState(basePresetCfg.guidanceScale);
  const [numSteps, setNumSteps] = useState(basePresetCfg.numSteps);
  const [classTemperature, setClassTemperature] = useState(basePresetCfg.classTemperature);
  const [timbreMatch, setTimbreMatch] = useState(initialPrefs.timbreMatch ?? basePresetCfg.timbreMatch ?? false);
  const [normalizeNumbers, setNormalizeNumbers] = useState(initialPrefs.normalizeNumbers ?? true);
  const [normalizeLufs, setNormalizeLufs] = useState(initialPrefs.normalizeLufs ?? true);
  const [targetLufs, setTargetLufs] = useState(initialPrefs.targetLufs ?? -16);
  const [pauseScale, setPauseScale] = useState(initialPrefs.pauseScale ?? 1.0);
  const [voiceFx, setVoiceFx] = useState(initialPrefs.defaultVoiceFx || 'clean');
  const [denoise, setDenoise] = useState(initialPrefs.denoise ?? true);
  const [seedLocked, setSeedLocked] = useState(initialPrefs.seedLocked ?? true);
  const [seedValue, setSeedValue] = useState(initialPrefs.defaultSeed ?? 42);
  const autoPlaySingleRef = useRef(initialPrefs.autoPlaySingle ?? true);

  // Kịch bản & Tiến trình
  const scriptFileInputRef = useRef(null);
  const transcribeAudioInputRef = useRef(null);
  const [showAudioTranscriber, setShowAudioTranscriber] = useState(false);
  const [transcribeFormat, setTranscribeFormat] = useState('lines');
  const [isolateTranscribeVocals, setIsolateTranscribeVocals] = useState(false);
  const [isTranscribingAudio, setIsTranscribingAudio] = useState(false);
  const [transcribeError, setTranscribeError] = useState('');
  const [transcribedResult, setTranscribedResult] = useState(null);
  const [showDraftsDrawer, setShowDraftsDrawer] = useState(false);
  const [draftsList, setDraftsList] = useState([]);
  const [draftTitleInput, setDraftTitleInput] = useState('');
  const [savingDraft, setSavingDraft] = useState(false);
  const [scanReport, setScanReport] = useState(null);
  const [isScanningText, setIsScanningText] = useState(false);
  const [spokenPreview, setSpokenPreview] = useState(null);
  const [isPreviewingSpoken, setIsPreviewingSpoken] = useState(false);
  const [isResumingJob, setIsResumingJob] = useState(false);
  const [singleTakesSession, setSingleTakesSession] = useState(null);
  const [isGeneratingSingleTakes, setIsGeneratingSingleTakes] = useState(false);
  const [applyingSingleTakeIdx, setApplyingSingleTakeIdx] = useState(-1);
  const [currentJob, setCurrentJob] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [isSplittingStory, setIsSplittingStory] = useState(false);
  const [isAutoCasting, setIsAutoCasting] = useState(false);

  // Hàng đợi Đa Tập (Multi-Episode Render Queue) & Các cửa sổ nổi (Popup 0px đẩy lệch bố cục)
  const [showEpisodeDrawer, setShowEpisodeDrawer] = useState(false);
  const [showAdvancedToolsMenu, setShowAdvancedToolsMenu] = useState(false);
  const [showActingTagsModal, setShowActingTagsModal] = useState(false);
  const [showTuningModal, setShowTuningModal] = useState(false);
  const advToolsMenuRef = useRef(null);
  const [episodeInputs, setEpisodeInputs] = useState([
    { title: 'Tập 1', text: '' },
    { title: 'Tập 2', text: '' },
  ]);
  const [episodeBatch, setEpisodeBatch] = useState(null);
  const [isStartingEpisodes, setIsStartingEpisodes] = useState(false);

  // Ngăn Lịch sử 20 phiên tạo giọng
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [jobsHistory, setJobsHistory] = useState([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);

  // Xuất thẳng ra Ổ cứng / Server NAS (\\IP_NAS\Share hoặc Z:\) ngoài Sandbox trình duyệt
  const [isLocalExportHost, setIsLocalExportHost] = useState(false);
  const [showNasExporter, setShowNasExporter] = useState(false);
  const [nasTargetDir, setNasTargetDir] = useState('');
  const [nasAudioFormat, setNasAudioFormat] = useState('wav');
  const [isPickingNasFolder, setIsPickingNasFolder] = useState(false);
  const [isSavingToNas, setIsSavingToNas] = useState(false);
  const [nasSaveResult, setNasSaveResult] = useState(null);
  const [nasSaveError, setNasSaveError] = useState('');

  // Dữ liệu hiển thị trên Trạm Kết quả & Phân tích cột phải
  // Mặc định thu gọn đồ thị Phổ FFT (chartsCollapsed = true) để giao diện gọn thoáng; bấm 1 chạm mở ngay
  const [activeTab, setActiveTab] = useState('cloned');
  const [clonedInspect, setClonedInspect] = useState(null);
  const [masterInspect, setMasterInspect] = useState(null);
  const [referenceInspect, setReferenceInspect] = useState(null);
  const [isLoadingRef, setIsLoadingRef] = useState(false);
  const [batchItemsView, setBatchItemsView] = useState([]);
  const [playProgress, setPlayProgress] = useState(0);
  const [chartsCollapsed, setChartsCollapsed] = useState(true);
  const [autoPlayBatchIdx, setAutoPlayBatchIdx] = useState(-1);
  const [playSeqTick, setPlaySeqTick] = useState(0);

  const analyzedCacheRef = useRef(new Map());
  const profilesRef = useRef({});
  const referenceInspectUrlRef = useRef('');
  const userInitiatedJobIdRef = useRef(null);
  const restoredFormOnceRef = useRef(false);
  const cinematicInitSyncedRef = useRef(false);

  useEffect(() => {
    const cacheMap = analyzedCacheRef.current;
    return () => {
      cacheMap.forEach((entryPromise) => {
        Promise.resolve(entryPromise)
          .then((val) => {
            if (val?.blobUrl) URL.revokeObjectURL(val.blobUrl);
          })
          .catch(() => { });
      });
      cacheMap.clear();
      if (referenceInspectUrlRef.current) {
        URL.revokeObjectURL(referenceInspectUrlRef.current);
        referenceInspectUrlRef.current = '';
      }
    };
  }, []);

  const [serverStatus, setServerStatus] = useState({
    connected: false,
    ready: false,
    loading: true,
    init_stage: '',
    error: '',
    license: null,
    acceleration_mode: 'cpu',
    lan_allowed: true,
    deployment_mode: 'web_lan',
    lan_urls: [],
    hardware_notice: '',
    cached_prompts: 0,
    ai_director: null,
  });
  const [cinematicActing, setCinematicActing] = useState(false);
  const [isRetryingEngine, setIsRetryingEngine] = useState(false);
  const [isClearingCache, setIsClearingCache] = useState(false);
  const [cacheClearedDone, setCacheClearedDone] = useState(false);

  const profileKeys = Object.keys(profiles);
  const activeRoleSpeaker =
    roleSpeaker && profiles[roleSpeaker] ? roleSpeaker : selectedProfile || profileKeys[0] || '';

  const loadItemAnalysisOnce = useCallback(async (audioUrl, fallbackMetrics) => {
    if (!audioUrl) return null;
    const cache = analyzedCacheRef.current;
    if (cache.has(audioUrl)) {
      const hit = cache.get(audioUrl);
      cache.delete(audioUrl);
      cache.set(audioUrl, hit);
      return hit;
    }

    const promise = (async () => {
      const res = await apiFetch(audioUrl);
      if (!res.ok) throw new Error('Không tải được file âm thanh kết quả');
      const hdrMetrics = decodeMetricsHeader(res) || fallbackMetrics;
      const blob = await res.blob();
      const analysis = await analyzeAudioBlobForCharts(blob, hdrMetrics);
      return { blobUrl: URL.createObjectURL(blob), analysis };
    })();

    if (cache.size >= MAX_ANALYZED_BLOB_CACHE) {
      const oldestKey = cache.keys().next().value;
      cache.delete(oldestKey);
    }

    cache.set(audioUrl, promise);
    try {
      return await promise;
    } catch (err) {
      cache.delete(audioUrl);
      throw err;
    }
  }, []);

  const restoreParamsOnce = useCallback(
    (params, restoreAcousticPreset = false) => {
      if (!params) return;
      const resolvedMode =
        params.script_mode && ['single', 'batch', 'dialogue', 'srt'].includes(params.script_mode)
          ? params.script_mode
          : params.is_batch
            ? 'batch'
            : 'single';
      if (restoreAcousticPreset) {
        commitScriptChange(params.raw_text || '', resolvedMode);
      } else if (params.raw_text) {
        hydrateInitialScript(params.raw_text, resolvedMode);
      } else {
        setScriptMode(resolvedMode);
      }
      if (params.sample_name) {
        const permittedMap = profilesRef.current;
        if (
          !permittedMap ||
          Object.keys(permittedMap).length === 0 ||
          Object.prototype.hasOwnProperty.call(permittedMap, params.sample_name)
        ) {
          setSelectedProfile(params.sample_name);
        }
      }
      if (params.emotion) setSelectedEmotion(params.emotion);
      if (typeof params.speed === 'number') setSpeed(params.speed);
      if (typeof params.normalize_numbers === 'boolean') setNormalizeNumbers(params.normalize_numbers);
      if (typeof params.normalize_lufs === 'boolean') setNormalizeLufs(params.normalize_lufs);
      if (typeof params.target_lufs === 'number') setTargetLufs(params.target_lufs);
      if (typeof params.pause_scale === 'number') setPauseScale(params.pause_scale);
      if (typeof params.dialogue_gap_sec === 'number') setDialogueGapSec(params.dialogue_gap_sec);
      if (params.language && ['vi', 'en', 'zh', 'ja'].includes(params.language)) {
        setLanguage(params.language);
      }
      // Chỉ khôi phục chế độ chất lượng cũ khi người dùng chủ động bấm mở lại 1 bản thu từ Ngăn Lịch sử;
      // khi vừa mở Phòng thu, luôn giữ mặc định 'Giống mẫu gốc nhất' theo Cấu hình ưu tiên hiện tại!
      if (restoreAcousticPreset) {
        if (typeof params.temperature === 'number') setTemperature(params.temperature);
        if (typeof params.guidance_scale === 'number') setGuidanceScale(params.guidance_scale);
        if (typeof params.num_steps === 'number') setNumSteps(params.num_steps);
        if (typeof params.class_temperature === 'number') setClassTemperature(params.class_temperature);
        if (typeof params.timbre_match === 'boolean') setTimbreMatch(params.timbre_match);
        if (params.voice_fx) setVoiceFx(params.voice_fx);
        if (typeof params.denoise === 'boolean') setDenoise(params.denoise);
        if (typeof params.seed === 'number') {
          setSeedLocked(params.seed > 0);
          if (params.seed > 0) setSeedValue(params.seed);
        }
        if (params.preset_id) setPresetId(params.preset_id);
        if (params.render_device) setRenderDevice(params.render_device);
      }
    },
    [commitScriptChange, hydrateInitialScript, setScriptMode]
  );

  const fetchHistory = useCallback(async () => {
    setIsLoadingHistory(true);
    try {
      const res = await apiFetch('/api/jobs');
      if (res.ok) {
        const data = await res.json();
        setJobsHistory(Array.isArray(data.jobs) ? data.jobs : []);
      }
    } catch {
      // ignore
    } finally {
      setIsLoadingHistory(false);
    }
  }, []);

  // Mở nhanh ngăn Lịch sử khi người dùng bấm từ Sidebar bên trái
  useEffect(() => {
    const onOpenHistoryEvent = () => {
      setIsHistoryOpen(true);
      fetchHistory();
    };
    window.addEventListener('chaostudio-open-history', onOpenHistoryEvent);
    return () => window.removeEventListener('chaostudio-open-history', onOpenHistoryEvent);
  }, [fetchHistory]);

  const hydrateFromJob = useCallback(
    async (job, forceRestoreParams = false) => {
      if (!job) return;
      setCurrentJob(job);
      try {
        localStorage.setItem(LAST_JOB_STORAGE_KEY, job.job_id);
      } catch {
        // ignore
      }

      if ((forceRestoreParams || !restoredFormOnceRef.current) && job.params) {
        restoredFormOnceRef.current = true;
        restoreParamsOnce(job.params, Boolean(forceRestoreParams));
      }

      const voiceLabel = job.voice_label || job.params?.sample_name || 'Giọng AI';

      if (job.mode === 'single') {
        setBatchItemsView([]);
        setMasterInspect(null);
        const firstItem = job.items?.[0];
        if (firstItem?.status === 'completed' && firstItem.audio_url) {
          try {
            const decoded = await loadItemAnalysisOnce(firstItem.audio_url, firstItem.metrics);
            if (decoded) {
              setClonedInspect({
                jobId: job.job_id,
                itemIndex: 0,
                url: decoded.blobUrl,
                sourceKey: firstItem.audio_url,
                label: `Giọng Clone: ${firstItem.speaker_label || voiceLabel}`,
                textLine: firstItem.line,
                analysis: decoded.analysis,
                autoPlay: Boolean(
                  autoPlaySingleRef.current && userInitiatedJobIdRef.current === job.job_id
                ),
              });
              setActiveTab('cloned');
            }
          } catch {
            // Thử lại ở chu kỳ tiếp theo
          }
        }
      } else {
        // Hiển thị tức thì trình phát âm thanh của từng câu đã xong ngay cả trước khi giải mã biểu đồ sóng FFT
        const immediateItems = (job.items || []).map((it) => {
          const itemTitle = it.speaker_label
            ? `Câu #${it.index + 1} • ${it.speaker_label}`
            : `Câu #${it.index + 1} • ${voiceLabel}`;
          const directUrl = it.status === 'completed' && it.audio_url ? buildApiUrl(it.audio_url) : null;
          return {
            ...it,
            url: directUrl,
            sourceKey: it.audio_url || `${job.job_id}_${it.index}`,
            label: itemTitle,
          };
        });
        setBatchItemsView((prev) => (prev.length === 0 ? immediateItems : prev));

        const enriched = await Promise.all(
          (job.items || []).map(async (it) => {
            const itemTitle = it.speaker_label
              ? `Câu #${it.index + 1} • ${it.speaker_label}`
              : `Câu #${it.index + 1} • ${voiceLabel}`;
            if (it.status === 'completed' && it.audio_url) {
              try {
                const decoded = await loadItemAnalysisOnce(it.audio_url, it.metrics);
                return {
                  ...it,
                  url: decoded.blobUrl,
                  sourceKey: it.audio_url,
                  analysis: decoded.analysis,
                  label: itemTitle,
                };
              } catch {
                return {
                  ...it,
                  url: buildApiUrl(it.audio_url),
                  sourceKey: it.audio_url,
                  label: itemTitle,
                };
              }
            }
            return { ...it, url: null, sourceKey: `${job.job_id}_${it.index}`, label: itemTitle };
          })
        );

        setBatchItemsView(enriched);

        if (job.master_audio_url) {
          try {
            const masterDecoded = await loadItemAnalysisOnce(
              job.master_audio_url,
              job.master_metrics
            );
            if (masterDecoded) {
              setMasterInspect({
                jobId: job.job_id,
                url: masterDecoded.blobUrl,
                sourceKey: job.master_audio_url,
                label: `Master Toàn Bộ • ${voiceLabel}`,
                textLine: `Bản ghép hoàn chỉnh (${enriched.filter((x) => x.status === 'completed').length} câu thoại)`,
                analysis: masterDecoded.analysis,
                autoPlay: false,
              });
            }
          } catch {
            setMasterInspect(null);
          }
        } else {
          setMasterInspect(null);
        }

        const completedOnes = enriched.filter((x) => x.status === 'completed' && x.analysis);
        if (completedOnes.length > 0) {
          const newest = completedOnes[completedOnes.length - 1];
          setClonedInspect((prev) => {
            if (
              !forceRestoreParams &&
              prev &&
              prev.jobId === job.job_id &&
              !userInitiatedJobIdRef.current
            ) {
              return prev;
            }
            return {
              jobId: job.job_id,
              itemIndex: newest.index,
              url: newest.url,
              sourceKey: newest.sourceKey,
              label: newest.label,
              textLine: newest.line,
              analysis: newest.analysis,
              autoPlay: false,
            };
          });
        }
      }
    },
    [
      loadItemAnalysisOnce,
      restoreParamsOnce,
      setClonedInspect,
      setMasterInspect,
      setActiveTab,
      setCurrentJob,
      setBatchItemsView,
    ]
  );

  const fetchProfiles = useCallback(async (preferredSelectedName) => {
    try {
      const res = await apiFetch('/api/profiles');
      if (!res.ok) return false;
      const data = await res.json();
      if (data && typeof data.profiles === 'object' && data.profiles !== null) {
        profilesRef.current = data.profiles;
        setProfiles(data.profiles);
        const keys = Object.keys(data.profiles);
        if (preferredSelectedName && data.profiles[preferredSelectedName]) {
          setSelectedProfile(preferredSelectedName);
        } else {
          setSelectedProfile((prev) => (prev && data.profiles[prev] ? prev : keys[0] || ''));
        }
        return keys.length > 0;
      }
    } catch {
      // ignore
    }
    return false;
  }, []);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await apiFetch('/api/status');
      if (!res.ok) throw new Error('Status error');
      const data = await res.json();
      setServerStatus({
        connected: true,
        ready: Boolean(data.ready),
        loading: Boolean(data.loading),
        init_stage: data.init_stage || '',
        error: data.error || '',
        license: data.license || null,
        acceleration_mode: data.acceleration_mode || 'cpu',
        lan_allowed: data.lan_allowed !== false,
        deployment_mode: data.deployment_mode || 'web_lan',
        lan_urls: Array.isArray(data.lan_urls) ? data.lan_urls : [],
        hardware_notice: data.hardware_notice || '',
        cached_prompts: data.cached_prompts || 0,
        ai_director: data.ai_director || null,
      });
      if (data.ai_director && !cinematicInitSyncedRef.current) {
        cinematicInitSyncedRef.current = true;
        if (data.ai_director.cinematic_acting_enabled && data.ai_director.cinematic_voice_ready) {
          setCinematicActing(true);
        }
      }
      return Boolean(data.ready);
    } catch {
      setServerStatus((prev) => ({ ...prev, connected: false, ready: false }));
      return false;
    }
  }, []);

  const handleRetryEngine = useCallback(async () => {
    if (isRetryingEngine) return;
    setIsRetryingEngine(true);
    setServerStatus((prev) => ({
      ...prev,
      loading: true,
      error: '',
      init_stage: 'Đang nạp lại động cơ giọng nói AI...',
    }));
    try {
      await apiFetch('/api/engine/retry', { method: 'POST' });
      await Promise.all([fetchStatus(), fetchProfiles()]);
    } catch {
      // ignore
    } finally {
      setIsRetryingEngine(false);
    }
  }, [isRetryingEngine, fetchStatus, fetchProfiles]);

  useEffect(() => {
    const onLicenseChanged = () => {
      fetchStatus();
      fetchProfiles();
      fetchHistory();
    };
    window.addEventListener('chaostudio-license-updated', onLicenseChanged);
    return () => window.removeEventListener('chaostudio-license-updated', onLicenseChanged);
  }, [fetchStatus, fetchProfiles, fetchHistory]);

  useEffect(() => {
    let cancelled = false;
    let retryTimer = null;

    const initStudio = async () => {
      const [ready, hasProfiles] = await Promise.all([
        fetchStatus(),
        fetchProfiles(),
        fetchHistory(),
      ]);

      try {
        const expRes = await apiFetch('/api/system/export-folder');
        if (expRes.ok) {
          const expData = await expRes.json();
          if (!cancelled) {
            setIsLocalExportHost(Boolean(expData.is_local_host));
            if (expData.last_export_dir) {
              setNasTargetDir((prev) => prev || expData.last_export_dir);
            }
          }
        }
      } catch {
        // ignore
      }

      try {
        const jobRes = await apiFetch('/api/jobs/latest');
        if (jobRes.ok) {
          const { job } = await jobRes.json();
          if (!cancelled && job) {
            await hydrateFromJob(job);
          }
        }
      } catch {
        // ignore
      }

      if (!cancelled && (!ready || !hasProfiles)) {
        retryTimer = setTimeout(initStudio, 3000);
      }
    };

    initStudio();
    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, [fetchProfiles, fetchStatus, fetchHistory, hydrateFromJob]);

  const activeJobId =
    currentJob && (currentJob.status === 'queued' || currentJob.status === 'running')
      ? currentJob.job_id
      : null;

  useEffect(() => {
    if (!activeJobId) return;
    let stopped = false;

    const pollJob = async () => {
      try {
        const res = await apiFetch(`/api/jobs/${activeJobId}`);
        if (!res.ok) return;
        const { job } = await res.json();
        if (!stopped && job) {
          await hydrateFromJob(job);
          if (job.status === 'completed' || job.status === 'failed' || job.status === 'cancelled') {
            setIsCancelling(false);
            fetchHistory();
          }
          if (job.status === 'failed' && job.error) {
            setStudioNotice('Lỗi tạo giọng: ' + job.error);
          }
        }
      } catch {
        // Giữ nguyên trạng thái đợi mạng hồi phục
      }
    };

    const intervalId = setInterval(pollJob, 1200);
    return () => {
      stopped = true;
      clearInterval(intervalId);
    };
  }, [activeJobId, hydrateFromJob, fetchHistory]);

  const handleInspectReference = async () => {
    if (!selectedProfile) return;
    setIsLoadingRef(true);
    setStudioNotice('');
    try {
      const qs = new URLSearchParams({
        sample_name: selectedProfile,
        emotion: selectedEmotion,
        cleaned: 'true',
      });
      const res = await apiFetch(`/api/reference-audio?${qs.toString()}`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Không tải được giọng mẫu');
      }
      const serverMetrics = decodeMetricsHeader(res);
      const blob = await res.blob();
      const analysis = await analyzeAudioBlobForCharts(blob, serverMetrics);

      const nextRefUrl = URL.createObjectURL(blob);
      setReferenceInspect((prev) => {
        if (prev?.url) URL.revokeObjectURL(prev.url);
        referenceInspectUrlRef.current = nextRefUrl;
        return {
          url: nextRefUrl,
          label: `Giọng Mẫu: ${selectedProfile} (${selectedEmotion})`,
          analysis,
          autoPlay: false,
        };
      });
      setPlayProgress(0);
      setActiveTab('reference');
    } catch (err) {
      setStudioNotice('Lỗi xem giọng mẫu: ' + err.message);
    } finally {
      setIsLoadingRef(false);
    }
  };

  const handleApplyPreset = (preset) => {
    setPresetId(preset.id);
    setTemperature(preset.temperature);
    setGuidanceScale(preset.guidanceScale);
    setNumSteps(preset.numSteps);
    setClassTemperature(preset.classTemperature);
    setTimbreMatch(Boolean(preset.timbreMatch));
    setNormalizeNumbers(preset.normalizeNumbers);
    setDenoise(preset.denoise);
  };

  const handleSelectQuickCloneMode = (modeKey) => {
    if (modeKey === 'natural') {
      setPresetId('natural');
      setTemperature(0.42);
      setGuidanceScale(2.15);
      setNumSteps(0);
      setClassTemperature(0.04);
      setTimbreMatch(true);
    } else {
      setPresetId('similarity');
      setTemperature(0.30);
      setGuidanceScale(2.50);
      setNumSteps(0);
      setClassTemperature(0.00);
      setTimbreMatch(false);
      setVoiceFx('clean');
    }
  };

  useEffect(() => {
    if (!showAdvancedToolsMenu) return undefined;
    const onPointerDown = (ev) => {
      if (advToolsMenuRef.current && !advToolsMenuRef.current.contains(ev.target)) {
        setShowAdvancedToolsMenu(false);
      }
    };
    const onEsc = (ev) => {
      if (ev.key === 'Escape') setShowAdvancedToolsMenu(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onEsc);
    };
  }, [showAdvancedToolsMenu]);

  useEffect(() => {
    const anyModal =
      showActingTagsModal ||
      showAudioTranscriber ||
      showDraftsDrawer ||
      showEpisodeDrawer ||
      isPreviewingSpoken ||
      Boolean(spokenPreview) ||
      isScanningText ||
      Boolean(scanReport) ||
      showNasExporter ||
      Boolean(singleTakesSession);
    if (!anyModal) return undefined;
    const onKey = (ev) => {
      if (ev.key !== 'Escape') return;
      if (showActingTagsModal) setShowActingTagsModal(false);
      else if (isPreviewingSpoken || spokenPreview) {
        setIsPreviewingSpoken(false);
        setSpokenPreview(null);
      } else if (isScanningText || scanReport) {
        setIsScanningText(false);
        setScanReport(null);
      }
      else if (showAudioTranscriber) setShowAudioTranscriber(false);
      else if (showDraftsDrawer) setShowDraftsDrawer(false);
      else if (showEpisodeDrawer) setShowEpisodeDrawer(false);
      else if (showNasExporter) setShowNasExporter(false);
      else if (singleTakesSession) setSingleTakesSession(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    showActingTagsModal,
    showAudioTranscriber,
    showDraftsDrawer,
    showEpisodeDrawer,
    isPreviewingSpoken,
    spokenPreview,
    isScanningText,
    scanReport,
    showNasExporter,
    singleTakesSession,
  ]);

  const handleSaveNewProfile = async () => {
    if (!file || !newProfileName.trim()) {
      setStudioNotice('Vui lòng chọn file ghi âm (hoặc thu Micro) và nhập tên nhân vật.');
      return;
    }
    if (!voiceConsent) {
      setStudioNotice('Vui lòng tích xác nhận bạn có quyền sử dụng hợp pháp giọng mẫu này trước khi lưu.');
      return;
    }
    setIsSavingSample(true);
    setStudioNotice('');
    const formData = new FormData();
    formData.append('name', newProfileName.trim());
    formData.append('emotion', newProfileEmotion);
    formData.append('voice_consent', 'true');
    if (newProfileCategory) {
      formData.append('category', newProfileCategory);
    }
    if (newProfileTranscript.trim()) {
      formData.append('ref_transcript', newProfileTranscript.trim());
    }
    formData.append('file', file);

    try {
      const res = await apiFetch('/api/profiles', { method: 'POST', body: formData });
      if (res.ok) {
        const savedName = newProfileName.trim();
        await fetchProfiles(savedName);
        setSelectedEmotion(newProfileEmotion);
        setIsCreatingProfile(false);
        setFile(null);
        setNewProfileName('');
        setNewProfileTranscript('');
        setVoiceConsent(false);
        fetchStatus();
      } else {
        const err = await res.json().catch(() => ({}));
        setStudioNotice('Lỗi lưu nhân vật: ' + (err.detail || res.statusText));
      }
    } catch {
      setStudioNotice('Không thể kết nối máy chủ để lưu nhân vật.');
    } finally {
      setIsSavingSample(false);
    }
  };

  const handleClearVoiceCache = async () => {
    if (isClearingCache) return;
    setIsClearingCache(true);
    setStudioNotice('');
    try {
      const res = await apiFetch('/api/cache/clear', { method: 'POST' });
      if (!res.ok) throw new Error('Không thể xóa cache trên máy chủ');

      if (clonedInspect?.url) URL.revokeObjectURL(clonedInspect.url);
      if (masterInspect?.url) URL.revokeObjectURL(masterInspect.url);
      batchItemsView.forEach((it) => {
        if (it?.url && it.url.startsWith('blob:')) URL.revokeObjectURL(it.url);
      });
      analyzedCacheRef.current.clear();

      if (!activeJobId) {
        setCurrentJob(null);
        setClonedInspect(null);
        setMasterInspect(null);
        setBatchItemsView([]);
        setJobsHistory([]);
        setPlayProgress(0);
        try {
          localStorage.removeItem(LAST_JOB_STORAGE_KEY);
        } catch {
          // ignore
        }
      }

      await Promise.all([fetchStatus(), fetchHistory()]);
      setCacheClearedDone(true);
      setTimeout(() => setCacheClearedDone(false), 2500);
    } catch (err) {
      setStudioNotice('Lỗi khi xóa bộ đệm: ' + err.message);
    } finally {
      setIsClearingCache(false);
    }
  };

  const handleInsertActingTag = (tagStr) => {
    const el = scriptTextareaRef.current;
    if (!el) {
      commitScriptChange((prev) => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}${tagStr} `);
      return;
    }
    const start = el.selectionStart ?? text.length;
    const end = el.selectionEnd ?? text.length;
    const before = text.slice(0, start);
    const after = text.slice(end);
    const needLeadSpace = before.length > 0 && !/\s$/.test(before);
    const needTrailSpace = after.length === 0 || !/^\s/.test(after);
    const inserted = `${needLeadSpace ? ' ' : ''}${tagStr}${needTrailSpace ? ' ' : ''}`;
    const nextText = before + inserted + after;
    const nextCursor = before.length + inserted.length;

    commitScriptChange(nextText, undefined, nextCursor);
  };

  const handleInsertDialogueRole = () => {
    if (!activeRoleSpeaker) return;
    const roleOptions = buildProfileEmotionOptions(profiles[activeRoleSpeaker]);
    const emoObj = roleOptions.find((e) => e.id === roleEmotion);
    const emoSuffix =
      roleEmotion && roleEmotion !== 'normal' && emoObj
        ? ` | ${emoObj.shortLabel}`
        : '';
    const prefix = `[${activeRoleSpeaker}${emoSuffix}]: `;

    const el = scriptTextareaRef.current;
    if (!el) {
      commitScriptChange((prev) => `${prev}${prev && !prev.endsWith('\n') ? '\n' : ''}${prefix}`);
      return;
    }
    const start = el.selectionStart ?? text.length;
    const before = text.slice(0, start);
    const after = text.slice(el.selectionEnd ?? start);
    const needNewline = before.length > 0 && !before.endsWith('\n');
    const inserted = `${needNewline ? '\n' : ''}${prefix}`;
    const nextText = before + inserted + after;
    const nextCursor = before.length + inserted.length;

    commitScriptChange(nextText, undefined, nextCursor);
  };

  const handleFillSampleDialogue = () => {
    const sp1 = selectedProfile || profileKeys[0] || 'Nhân vật 1';
    const sp2 = profileKeys.find((k) => k !== sp1) || sp1;
    const sampleScript = `[${sp1}]: Hôm nay sóng yên biển lặng, chúng ta cùng bắt đầu câu chuyện nhé.\n[${sp2} | vui vẻ]: Tuyệt vời quá, âm lượng hai vai đã được cân bằng đồng đều chuẩn phòng thu!`;
    commitScriptChange(sampleScript, 'dialogue', sampleScript.length);
  };

  const applyTranscriptFormat = useCallback(
    (resultObj, fmt) => {
      if (!resultObj) return;
      if (fmt === 'srt') {
        commitScriptChange(resultObj.srt_text || '', 'srt');
      } else if (fmt === 'merged') {
        commitScriptChange(resultObj.merged_text || '', 'single');
      } else {
        commitScriptChange(
          resultObj.lines_text || '',
          (resultObj.segment_count || 0) > 1 ? 'batch' : 'single'
        );
      }
    },
    [commitScriptChange]
  );

  const handleSelectTranscribeFormat = (nextFmt) => {
    setTranscribeFormat(nextFmt);
    if (transcribedResult) {
      applyTranscriptFormat(transcribedResult, nextFmt);
    }
  };

  const handleTranscribeAudioFile = async (e) => {
    const chosen = e.target.files?.[0];
    e.target.value = '';
    if (!chosen || isTranscribingAudio) return;

    setShowAudioTranscriber(true);
    setIsTranscribingAudio(true);
    setTranscribeError('');

    try {
      const formData = new FormData();
      formData.append('file', chosen);
      formData.append('pause_split_sec', '0.32');
      formData.append('isolate_vocals', isolateTranscribeVocals ? 'true' : 'false');

      const res = await apiFetch('/api/audio/transcribe', {
        method: 'POST',
        body: formData,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Không thể tách lời từ tệp âm thanh vừa chọn.');
      }
      const data = await res.json();
      setTranscribedResult(data);
      applyTranscriptFormat(data, transcribeFormat);
    } catch (err) {
      setTranscribeError(err.message || 'Lỗi khi nhận diện lời thoại từ tệp âm thanh.');
    } finally {
      setIsTranscribingAudio(false);
    }
  };

  const handlePickNasExportFolder = async () => {
    if (isPickingNasFolder) return;
    setIsPickingNasFolder(true);
    setNasSaveError('');
    try {
      const res = await apiFetch('/api/system/pick-export-folder', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Không thể mở hộp thoại chọn thư mục.');
      if (data.selected_dir) {
        setNasTargetDir(data.selected_dir);
        setNasSaveResult(null);
      }
    } catch (err) {
      setNasSaveError(err.message || 'Không thể mở cửa sổ chọn thư mục mạng / NAS.');
    } finally {
      setIsPickingNasFolder(false);
    }
  };

  const handleSaveDirectlyToNasFolder = async (targetJobId) => {
    const jid = targetJobId || currentJob?.job_id;
    const cleanDir = (nasTargetDir || '').trim();
    if (!jid) return;
    if (!cleanDir) {
      setNasSaveError('Vui lòng nhập hoặc bấm "Chọn..." tới thư mục ổ cứng / Server NAS (VD: \\\\192.168.1.100\\Share\\Voice).');
      return;
    }
    setIsSavingToNas(true);
    setNasSaveError('');
    setNasSaveResult(null);
    try {
      const res = await apiFetch(`/api/jobs/${encodeURIComponent(jid)}/export-to-folder`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          target_dir: cleanDir,
          audio_format: nasAudioFormat,
          include_master: true,
          include_items: true,
          include_srt: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Không thể ghi tệp vào thư mục mạng / NAS đã chọn.');
      setNasSaveResult(data);
    } catch (err) {
      setNasSaveError(err.message || 'Lỗi khi lưu tệp lên Server NAS.');
    } finally {
      setIsSavingToNas(false);
    }
  };

  const handleDownloadExtractedSrt = () => {
    if (!transcribedResult?.srt_text) return;
    const blob = new Blob([transcribedResult.srt_text], { type: 'text/plain;charset=utf-8' });
    const dlUrl = URL.createObjectURL(blob);
    const baseName = (transcribedResult.source_filename || 'tach_loi')
      .replace(/\.[^.]+$/, '')
      .replace(/[^a-zA-Z0-9_-]/g, '_');
    const a = document.createElement('a');
    a.href = dlUrl;
    a.download = `ChaoStudio_${baseName || 'PhuDe'}.srt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(dlUrl), 1000);
  };

  const handleImportScriptFile = async (e) => {
    const chosen = e.target.files?.[0];
    e.target.value = '';
    if (!chosen) return;
    setStudioNotice('');
    try {
      const fd = new FormData();
      fd.append('file', chosen);
      const res = await apiFetch('/api/text/import-document', {
        method: 'POST',
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || 'Không thể đọc tệp kịch bản vừa chọn.');
      }
      if (data.script_text) {
        commitScriptChange(data.script_text, data.suggested_mode || undefined);
        setScanReport(null);
      }
    } catch (err) {
      setStudioNotice(err.message || 'Không thể đọc nội dung tệp kịch bản vừa chọn.');
    }
  };

  const handleOpenDraftsModal = async () => {
    setShowDraftsDrawer(true);
    try {
      const res = await apiFetch('/api/drafts');
      if (res.ok) {
        const data = await res.json();
        setDraftsList(Array.isArray(data.drafts) ? data.drafts : []);
      }
    } catch {
      // ignore
    }
  };

  const handleSaveCurrentDraft = async () => {
    if (!text.trim() || savingDraft) return;
    setSavingDraft(true);
    try {
      const res = await apiFetch('/api/drafts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: draftTitleInput.trim(),
          script_text: text,
          script_mode: scriptMode,
          selected_profile: selectedProfile,
          selected_emotion: selectedEmotion,
          speed,
          voice_fx: voiceFx,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Lưu nháp thất bại');
      setDraftsList(Array.isArray(data.drafts) ? data.drafts : []);
      setDraftTitleInput('');
    } catch (err) {
      setStudioNotice(err.message || 'Không thể lưu bản nháp.');
    } finally {
      setSavingDraft(false);
    }
  };

  const handleLoadSavedDraft = (draft) => {
    if (!draft) return;
    commitScriptChange(draft.script_text || '', draft.script_mode || undefined);
    if (draft.selected_profile && profiles[draft.selected_profile]) {
      setSelectedProfile(draft.selected_profile);
    }
    if (draft.selected_emotion) setSelectedEmotion(draft.selected_emotion);
    if (typeof draft.speed === 'number') setSpeed(draft.speed);
    if (draft.voice_fx) setVoiceFx(draft.voice_fx);
    setShowDraftsDrawer(false);
    setScanReport(null);
  };

  const handleDeleteSavedDraft = async (draftId) => {
    try {
      const res = await apiFetch(`/api/drafts/${encodeURIComponent(draftId)}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(data.drafts)) {
        setDraftsList(data.drafts);
      }
    } catch {
      // ignore
    }
  };

  const handleScanScriptSafety = async () => {
    if (!text.trim() || isScanningText) return;
    setIsScanningText(true);
    setStudioNotice('');
    try {
      const res = await apiFetch('/api/content-filters/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Không thể quét nội dung kịch bản.');
      setScanReport(data);
    } catch (err) {
      setStudioNotice(err.message || 'Lỗi khi quét từ nhạy cảm.');
    } finally {
      setIsScanningText(false);
    }
  };

  const handlePreviewSpokenScript = async () => {
    if (!text.trim() || isPreviewingSpoken) return;
    setIsPreviewingSpoken(true);
    setStudioNotice('');
    try {
      const res = await apiFetch('/api/text/preview-spoken', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text,
          language,
          normalize_numbers: normalizeNumbers,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Không thể xem trước văn bản đọc.');
      setSpokenPreview(data);
    } catch (err) {
      setStudioNotice(err.message || 'Lỗi khi tạo bản xem trước văn bản đọc.');
    } finally {
      setIsPreviewingSpoken(false);
    }
  };

  const handleResumeIncompleteJob = async (onlyFailed = false) => {
    if (!currentJob?.job_id || isResumingJob || isJobRunning) return;
    setIsResumingJob(true);
    setStudioNotice('');
    try {
      const res = await apiFetch(`/api/jobs/${currentJob.job_id}/resume`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ only_failed: Boolean(onlyFailed) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Không thể tiếp tục tiến trình này.');
      if (data.job) {
        userInitiatedJobIdRef.current = data.job.job_id;
        setCurrentJob(data.job);
      }
    } catch (err) {
      setStudioNotice(err.message || 'Lỗi khi tiếp tục tiến trình.');
    } finally {
      setIsResumingJob(false);
    }
  };

  const handleGenerateSingleThreeTakes = async () => {
    const targetTxt = (currentDisplay?.textLine || text || '').trim();
    const sp = selectedProfile || profileKeys[0] || '';
    if (!targetTxt || !sp || isGeneratingSingleTakes || isJobRunning) return;
    setIsGeneratingSingleTakes(true);
    setStudioNotice('');
    try {
      const res = await apiFetch('/api/takes/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: targetTxt,
          sample_name: sp,
          emotion: selectedEmotion || 'normal',
          speed,
          voice_fx: voiceFx,
          language,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Không thể tạo 3 biến thể diễn xuất.');
      setSingleTakesSession(data);
    } catch (err) {
      setStudioNotice(err.message || 'Lỗi khi tạo 3 biến thể.');
    } finally {
      setIsGeneratingSingleTakes(false);
    }
  };

  const handleApplySingleTake = async (takeIdx) => {
    if (!currentDisplay?.jobId || !singleTakesSession?.session_id || applyingSingleTakeIdx >= 0) return;
    setApplyingSingleTakeIdx(takeIdx);
    try {
      for (const k of Array.from(analyzedCacheRef.current.keys())) {
        if (k.includes(currentDisplay.jobId)) {
          analyzedCacheRef.current.delete(k);
        }
      }
      const targetItemIdx = typeof currentDisplay.itemIndex === 'number' ? currentDisplay.itemIndex : 0;
      const res = await apiFetch(`/api/jobs/${currentDisplay.jobId}/items/${targetItemIdx}/apply-take`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          session_id: singleTakesSession.session_id,
          take_index: takeIdx,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Không thể áp dụng biến thể đã chọn.');
      setSingleTakesSession(null);
      if (data.job) {
        await hydrateFromJob(data.job);
      }
    } catch (err) {
      setStudioNotice(err.message || 'Lỗi áp dụng biến thể.');
    } finally {
      setApplyingSingleTakeIdx(-1);
    }
  };

  const handleBatchTakeApplied = async (updatedJob, itemIndex) => {
    for (const k of Array.from(analyzedCacheRef.current.keys())) {
      if (k.includes(`/items/${itemIndex}/audio`) || k.includes('/master-audio')) {
        analyzedCacheRef.current.delete(k);
      }
    }
    await hydrateFromJob(updatedJob);
  };

  const handleAutoSplitLongStory = async () => {
    if (!text.trim() || isSplittingStory) return;
    setIsSplittingStory(true);
    try {
      const res = await apiFetch('/api/text/split-story', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, max_chars: 240 }),
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.chunks) && data.chunks.length > 0) {
          const joined = data.chunks.join('\n');
          const hasRoles = /^\s*\[[^[\]]+\]\s*[:：]/m.test(joined);
          commitScriptChange(joined, hasRoles ? 'dialogue' : 'batch');
        }
      }
    } catch {
      // ignore
    } finally {
      setIsSplittingStory(false);
    }
  };

  const licFeatures = serverStatus.license?.features || null;
  const isAiDirectorLocked = Boolean(licFeatures && licFeatures.ai_director === false);
  const isMultilingualLocked = Boolean(licFeatures && licFeatures.multilingual === false);
  const isMultiSpeakerLocked = Boolean(licFeatures && licFeatures.multi_speaker === false);
  const isProExportLocked = Boolean(licFeatures && licFeatures.pro_export_queue === false);

  const handleAutoCastRawStory = async () => {
    if (!text.trim() || isAutoCasting || isJobRunning) return;
    if (isMultiSpeakerLocked) {
      setStudioNotice('Tính năng Chia Vai Tự Động & Hội Thoại Đa Vai thuộc Gói VIP. Liên hệ Admin để mở khóa Gói VIP.');
      return;
    }
    setIsAutoCasting(true);
    setStudioNotice('');
    setStudioSuccessNotice('');
    try {
      const res = await apiFetch('/api/script/auto-cast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text,
          default_narrator: selectedProfile || profileKeys[0] || '',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Không thể phân vai tự động từ kịch bản này.');
      if (data.dialogue_text) {
        commitScriptChange(data.dialogue_text, 'dialogue');
        const castPairs = Object.entries(data.cast_map || {})
          .slice(0, 4)
          .map(([ch, vo]) => (ch === vo ? vo : `${ch} → ${vo}`))
          .join(', ');
        setStudioSuccessNotice(
          `Đã tự động phân ${data.speaker_count || 1} vai (${castPairs || 'Dẫn chuyện'}) cho ${data.line_count || 1} câu thoại!`
        );
      }
    } catch (err) {
      setStudioNotice(err.message || 'Lỗi khi chia vai tự động.');
    } finally {
      setIsAutoCasting(false);
    }
  };

  const handleStartEpisodeQueue = async () => {
    const validEps = episodeInputs.filter((ep) => ep.text && ep.text.trim().length > 0);
    if (validEps.length === 0 || isStartingEpisodes) {
      setStudioNotice('Vui lòng nhập kịch bản cho ít nhất 1 tập trong Hàng đợi Đa Tập.');
      return;
    }
    if (isProExportLocked) {
      setStudioNotice('Tính năng Hàng Đợi Đa Tập thuộc Gói VIP. Vui lòng liên hệ Admin để nâng cấp.');
      return;
    }
    setIsStartingEpisodes(true);
    setStudioNotice('');
    try {
      const res = await apiFetch('/api/episodes/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          episodes: validEps.map((ep, idx) => ({
            title: ep.title?.trim() || `Tập ${idx + 1}`,
            text: ep.text,
            script_mode: /^\s*\[[^[\]]+\]\s*[:：]/m.test(ep.text)
              ? 'dialogue'
              : /\d{1,2}:\d{2}:\d{2}/.test(ep.text) && ep.text.includes('-->')
                ? 'srt'
                : 'batch',
          })),
          sample_name: selectedProfile || profileKeys[0] || null,
          emotion: selectedEmotion || 'normal',
          speed,
          language,
          voice_fx: voiceFx,
          dialogue_gap_sec: dialogueGapSec,
          preset_id: presetId,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Không thể khởi chạy Hàng đợi Đa Tập.');
      setEpisodeBatch(data);
    } catch (err) {
      setStudioNotice(err.message || 'Lỗi xếp hàng đa tập.');
    } finally {
      setIsStartingEpisodes(false);
    }
  };

  useEffect(() => {
    const gid = episodeBatch?.batch_group_id;
    if (!gid || episodeBatch?.status !== 'running') return;
    let stopped = false;
    const timer = setInterval(async () => {
      try {
        const res = await apiFetch(`/api/episodes/${encodeURIComponent(gid)}`);
        if (!res.ok) return;
        const data = await res.json();
        if (!stopped && data?.batch_group_id) {
          setEpisodeBatch(data);
          if (data.status !== 'running') {
            fetchHistory();
          }
        }
      } catch {
        // ignore
      }
    }, 1500);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [episodeBatch?.batch_group_id, episodeBatch?.status, fetchHistory]);

  const handleCancelRunningJob = async () => {
    if (!currentJob?.job_id || isCancelling) return;
    setIsCancelling(true);
    try {
      const res = await apiFetch(`/api/jobs/${currentJob.job_id}/cancel`, { method: 'POST' });
      if (res.ok) {
        const { job } = await res.json();
        await hydrateFromJob(job);
        fetchHistory();
      }
    } catch {
      // ignore
    } finally {
      if (!activeJobId) setIsCancelling(false);
    }
  };

  const handleGenerate = async () => {
    const isMultiLineMode = scriptMode === 'batch' || scriptMode === 'dialogue' || scriptMode === 'srt';
    if (
      !text.trim() ||
      (!['dialogue', 'srt'].includes(scriptMode) && !isCreatingProfile && !selectedProfile) ||
      (isCreatingProfile && (!file || !voiceConsent))
    ) {
      return;
    }

    setIsSubmitting(true);
    setStudioNotice('');
    setPlayProgress(0);
    setAutoPlayBatchIdx(-1);
    restoredFormOnceRef.current = true;

    const formData = new FormData();
    formData.append('text', text);
    formData.append('is_batch', isMultiLineMode ? 'true' : 'false');
    formData.append('script_mode', scriptMode);
    formData.append('speed', String(speed));
    formData.append('temperature', String(temperature));
    formData.append('guidance_scale', String(guidanceScale));
    formData.append('num_steps', String(numSteps));
    formData.append('class_temperature', String(classTemperature));
    formData.append('timbre_match', timbreMatch ? 'true' : 'false');
    formData.append('normalize_numbers', normalizeNumbers ? 'true' : 'false');
    formData.append('normalize_lufs', normalizeLufs ? 'true' : 'false');
    formData.append('target_lufs', String(targetLufs));
    formData.append('pause_scale', String(pauseScale));
    formData.append('voice_fx', voiceFx);
    formData.append('dialogue_gap_sec', String(dialogueGapSec));
    formData.append('denoise', denoise ? 'true' : 'false');
    formData.append('seed', String(seedLocked ? seedValue : 0));
    formData.append('preset_id', presetId);
    formData.append('render_device', renderDevice);
    formData.append('language', language);
    formData.append(
      'cinematic_acting',
      cinematicActing && serverStatus.ai_director?.cinematic_voice_ready && !isAiDirectorLocked ? 'true' : 'false'
    );

    if (isCreatingProfile && file) {
      formData.append('file', file);
      formData.append('emotion', newProfileEmotion);
      if (newProfileTranscript.trim()) {
        formData.append('custom_ref_text', newProfileTranscript.trim());
      }
    } else if (selectedProfile) {
      formData.append('sample_name', selectedProfile);
      formData.append('emotion', selectedEmotion);
    }

    try {
      const res = await apiFetch('/api/jobs', { method: 'POST', body: formData });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.detail || 'Không thể khởi tạo tiến trình tạo giọng');
      }
      const { job } = await res.json();
      userInitiatedJobIdRef.current = job.job_id;
      if (job.mode !== 'single') {
        setBatchItemsView(job.items || []);
      }
      setActiveTab('cloned');
      await hydrateFromJob(job);
      fetchHistory();
    } catch (err) {
      setStudioNotice(err.message || 'Không thể kết nối máy chủ tạo giọng.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRetrySingleItem = async (itemIndex, edits = null) => {
    if (!currentJob?.job_id || isJobRunning) return;
    setStudioNotice('');
    try {
      for (const k of Array.from(analyzedCacheRef.current.keys())) {
        if (k.includes(`/items/${itemIndex}/audio`) || k.includes('/master-audio')) {
          analyzedCacheRef.current.delete(k);
        }
      }
      const fetchOpts = { method: 'POST' };
      if (edits && typeof edits === 'object') {
        fetchOpts.headers = { 'Content-Type': 'application/json' };
        fetchOpts.body = JSON.stringify(edits);
      }
      const res = await apiFetch(`/api/jobs/${currentJob.job_id}/items/${itemIndex}/retry`, fetchOpts);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Không thể tạo lại câu này');
      }
      const { job } = await res.json();
      await hydrateFromJob(job);
    } catch (err) {
      setStudioNotice('Lỗi tạo lại câu: ' + err.message);
    }
  };

  const handleOpenHistoryDrawer = () => {
    setIsHistoryOpen(true);
    fetchHistory();
  };

  const handleSelectHistoryJob = async (jobId) => {
    try {
      const res = await apiFetch(`/api/jobs/${jobId}`);
      if (!res.ok) throw new Error('Không tìm thấy bản thu trong lịch sử');
      const { job } = await res.json();
      userInitiatedJobIdRef.current = null;
      await hydrateFromJob(job, true);
      setActiveTab('cloned');
      setIsHistoryOpen(false);
    } catch (err) {
      setStudioNotice(err.message || 'Không thể mở lại phiên bản thu');
    }
  };

  const handleDeleteHistoryJob = async (jobId) => {
    try {
      const res = await apiFetch(`/api/jobs/${jobId}`, { method: 'DELETE' });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Không thể xóa bản thu');
      }
      setJobsHistory((prev) => prev.filter((x) => x.job_id !== jobId));
      if (currentJob?.job_id === jobId) {
        setCurrentJob(null);
        setClonedInspect(null);
        setMasterInspect(null);
        setBatchItemsView([]);
      }
    } catch (err) {
      setStudioNotice(err.message || 'Lỗi xóa bản thu');
    }
  };

  const startOrStopBatchAutoPlay = () => {
    if (autoPlayBatchIdx >= 0) {
      setAutoPlayBatchIdx(-1);
      window.dispatchEvent(new CustomEvent('chaos-exclusive-play', { detail: 'stop-all' }));
      return;
    }
    const firstReadyIdx = batchItemsView.findIndex((it) => it.status === 'completed' && it.url);
    if (firstReadyIdx >= 0) {
      const target = batchItemsView[firstReadyIdx];
      setClonedInspect({
        jobId: currentJob?.job_id,
        itemIndex: target.index,
        url: target.url,
        sourceKey: target.sourceKey,
        label: target.label,
        textLine: target.line,
        analysis: target.analysis,
        autoPlay: false,
      });
      setPlayProgress(0);
      setActiveTab('cloned');
      setAutoPlayBatchIdx(firstReadyIdx);
      setPlaySeqTick((n) => n + 1);
    }
  };

  const handleBatchItemEnded = (finishedIdx) => {
    if (autoPlayBatchIdx !== finishedIdx) return;
    const nextReadyIdx = batchItemsView.findIndex(
      (it, idx) => idx > finishedIdx && it.status === 'completed' && it.url
    );
    if (nextReadyIdx >= 0) {
      const nextItem = batchItemsView[nextReadyIdx];
      setClonedInspect({
        jobId: currentJob?.job_id,
        itemIndex: nextItem.index,
        url: nextItem.url,
        sourceKey: nextItem.sourceKey,
        label: nextItem.label,
        textLine: nextItem.line,
        analysis: nextItem.analysis,
        autoPlay: false,
      });
      setPlayProgress(0);
      setActiveTab('cloned');
      setAutoPlayBatchIdx(nextReadyIdx);
      setPlaySeqTick((n) => n + 1);
    } else {
      setAutoPlayBatchIdx(-1);
    }
  };

  const isJobRunning = Boolean(activeJobId) || isSubmitting;
  const currentDisplay = activeTab === 'reference' ? referenceInspect : clonedInspect;

  // Bắt cả thao tác chuột phải -> Undo / Redo (`historyUndo` / `historyRedo`) trên ô kịch bản chính
  useEffect(() => {
    const el = scriptTextareaRef.current;
    if (!el) return undefined;
    const onNativeBeforeInput = (ev) => {
      if (ev.inputType === 'historyUndo') {
        ev.preventDefault();
        undoScript();
      } else if (ev.inputType === 'historyRedo') {
        ev.preventDefault();
        redoScript();
      }
    };
    el.addEventListener('beforeinput', onNativeBeforeInput);
    return () => el.removeEventListener('beforeinput', onNativeBeforeInput);
  }, [scriptTextareaRef, undoScript, redoScript]);

  // Phím tắt Phòng thu chuyên nghiệp: Ctrl+Z / Ctrl+Y (Hoàn tác / Làm lại), Space (Nghe/Tạm dừng), Alt + ↑/↓ (Chuyển câu), Ctrl + S (Lưu nháp)
  useEffect(() => {
    const onStudioHotkeys = (ev) => {
      const tg = ev.target;
      const tag = (tg?.tagName || '').toUpperCase();
      const isTypingField =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        Boolean(tg?.isContentEditable);
      const isOtherTypingField = isTypingField && tg !== scriptTextareaRef.current;

      // Ctrl + Z (Hoàn tác) & Ctrl + Y / Ctrl + Shift + Z (Làm lại) cho Kịch bản Phòng thu ngay cả khi con trỏ nằm ngoài ô nhập
      if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && !isOtherTypingField && !isJobRunning) {
        const keyLow = (ev.key || '').toLowerCase();
        if (keyLow === 'z' && !ev.shiftKey) {
          ev.preventDefault();
          undoScript();
          return;
        }
        if (keyLow === 'y' || (keyLow === 'z' && ev.shiftKey)) {
          ev.preventDefault();
          redoScript();
          return;
        }
      }

      if ((ev.ctrlKey || ev.metaKey) && (ev.key === 's' || ev.key === 'S')) {
        if (text.trim()) {
          ev.preventDefault();
          handleSaveCurrentDraft();
          setStudioSuccessNotice('Đã lưu nhanh kịch bản vào Kho Bản Nháp (Ctrl + S).');
        }
        return;
      }

      if (ev.altKey && (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') && batchItemsView.length > 1) {
        const readyItems = batchItemsView
          .map((it, idx) => ({ it, idx }))
          .filter((x) => x.it.status === 'completed' && x.it.url);
        if (readyItems.length > 0) {
          ev.preventDefault();
          const curPos = readyItems.findIndex((x) => x.it.sourceKey === clonedInspect?.sourceKey);
          const delta = ev.key === 'ArrowDown' ? 1 : -1;
          const nextPos =
            curPos < 0
              ? 0
              : (curPos + delta + readyItems.length) % readyItems.length;
          const picked = readyItems[nextPos];
          setClonedInspect({
            jobId: currentJob?.job_id,
            itemIndex: picked.it.index,
            url: picked.it.url,
            sourceKey: picked.it.sourceKey,
            label: picked.it.label,
            textLine: picked.it.line,
            analysis: picked.it.analysis,
            autoPlay: false,
          });
          setActiveTab('cloned');
          setAutoPlayBatchIdx(picked.idx);
          setPlaySeqTick((n) => n + 1);
        }
        return;
      }

      if (ev.code === 'Space' && !isTypingField && tag !== 'BUTTON' && tag !== 'A') {
        const allAudios = Array.from(document.querySelectorAll('.ocean-player audio'));
        const playingAudio = allAudios.find((a) => !a.paused);
        if (playingAudio) {
          ev.preventDefault();
          playingAudio.pause();
          return;
        }
        const preferredBtn =
          document.querySelector('.batch-item-card.selected .ocean-player button') ||
          document.querySelector('.ocean-player button');
        if (preferredBtn) {
          ev.preventDefault();
          preferredBtn.click();
        }
      }
    };
    window.addEventListener('keydown', onStudioHotkeys);
    return () => window.removeEventListener('keydown', onStudioHotkeys);
  });
  const scriptLinesCount = text.split('\n').filter((l) => l.trim().length > 0).length;
  const srtCueCount = (text.match(/\d{1,2}:\d{2}:\d{2}[,.]\d{1,3}\s*-->\s*\d{1,2}:\d{2}:\d{2}[,.]\d{1,3}/g) || []).length;
  const hasDialogueSyntaxInText = /^\s*\[[^[\]]+\]\s*[:：]/m.test(text);

  const showBatchSection =
    (scriptMode !== 'single' || (currentJob && currentJob.mode !== 'single')) &&
    batchItemsView.length > 0;
  const completedBatchCount = batchItemsView.filter((x) => x.status === 'completed').length;
  const isDialogueJob =
    scriptMode === 'dialogue' ||
    currentJob?.mode === 'dialogue' ||
    (currentJob?.speakers && currentJob.speakers.length > 1);
  const isSrtJob = scriptMode === 'srt' || currentJob?.mode === 'srt';

  const progressPercent =
    currentJob && currentJob.total_items > 0
      ? Math.min(
        100,
        Math.round(
          ((currentJob.completed_items + (currentJob.status === 'running' ? 0.35 : 0)) /
            currentJob.total_items) *
          100
        )
      )
      : 0;

  return (
    <div>
      <StudioHeader
        serverStatus={serverStatus}
        onClearAllCache={handleClearVoiceCache}
        isClearingCache={isClearingCache}
        cacheClearedDone={cacheClearedDone}
        onOpenHistory={handleOpenHistoryDrawer}
        historyCount={jobsHistory.length}
        onRetryEngine={handleRetryEngine}
        isRetryingEngine={isRetryingEngine}
      />

      {studioNotice && (
        <div
          className="license-alert-error"
          style={{ marginBottom: '1rem', alignItems: 'center', justifyContent: 'space-between' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
            <ChaoMascot state="error" theme={theme} width={44} height={44} decorative />
            <div>
              <strong style={{ display: 'block', fontSize: '0.82rem' }}>Thông báo Phòng thu</strong>
              <span>{studioNotice}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setStudioNotice('')}
            className="btn-secondary"
            style={{ padding: '0.28rem 0.52rem', minHeight: '32px' }}
            aria-label="Đóng thông báo"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {studioSuccessNotice && (
        <div
          className="sub-drawer"
          style={{
            marginBottom: '0.85rem',
            padding: '0.52rem 0.8rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.6rem',
            background: 'var(--cs-success-surface)',
            borderColor: 'color-mix(in srgb, var(--cs-success) 45%, var(--cs-border))',
            fontSize: '0.78rem',
            color: 'var(--cs-success)',
            fontWeight: 650,
          }}
        >
          <span>✓ {studioSuccessNotice}</span>
          <button
            type="button"
            onClick={() => setStudioSuccessNotice('')}
            className="tag-pill"
            style={{ padding: '0.12rem 0.38rem', background: 'var(--cs-card-bg)' }}
          >
            <X size={12} />
          </button>
        </div>
      )}

      <JobHistoryDrawer
        isOpen={isHistoryOpen}
        onClose={() => setIsHistoryOpen(false)}
        jobs={jobsHistory}
        isLoading={isLoadingHistory}
        currentJobId={currentJob?.job_id}
        onRefresh={fetchHistory}
        onOpenJob={handleSelectHistoryJob}
        onDeleteJob={handleDeleteHistoryJob}
      />

      <div className="studio-grid">
        {/* ==================== CỘT TRÁI: 01 CHỌN GIỌNG -> 02 KỊCH BẢN -> NGĂN TINH CHỈNH ==================== */}
        <div className="studio-left-panel">
          <VoiceSelector
            profiles={profiles}
            selectedProfile={selectedProfile}
            setSelectedProfile={setSelectedProfile}
            selectedEmotion={selectedEmotion}
            setSelectedEmotion={setSelectedEmotion}
            isCreatingProfile={isCreatingProfile}
            setIsCreatingProfile={setIsCreatingProfile}
            newProfileName={newProfileName}
            setNewProfileName={setNewProfileName}
            newProfileEmotion={newProfileEmotion}
            setNewProfileEmotion={setNewProfileEmotion}
            newProfileCategory={newProfileCategory}
            setNewProfileCategory={setNewProfileCategory}
            newProfileTranscript={newProfileTranscript}
            setNewProfileTranscript={setNewProfileTranscript}
            voiceConsent={voiceConsent}
            setVoiceConsent={setVoiceConsent}
            file={file}
            setFile={setFile}
            isSavingSample={isSavingSample}
            onSaveNewProfile={handleSaveNewProfile}
            onInspectReference={handleInspectReference}
            isLoadingRef={isLoadingRef}
            onTranscriptSaved={() => {
              fetchProfiles();
              fetchStatus();
            }}
            onProfilesMutated={async (nextName) => {
              await fetchProfiles(nextName);
              fetchStatus();
            }}
            connected={serverStatus.connected}
            licenseInfo={serverStatus.license}
          />

          {/* BƯỚC 02: KỊCH BẢN & TẠO GIỌNG */}
          <div className={`studio-card ${isJobRunning ? 'generating-glow' : ''}`}>
            <div className="section-header" style={{ marginBottom: '0.7rem', flexWrap: 'wrap' }}>
              <div className="section-title">
                <span className="step-badge">02</span>
                <ChaoIcon
                  name={
                    scriptMode === 'srt'
                      ? 'subtitles'
                      : scriptMode === 'dialogue'
                        ? 'multi-speaker'
                        : scriptMode === 'batch'
                          ? 'split'
                          : 'script'
                  }
                  width={18}
                  style={{ color: 'var(--cs-primary-ink)' }}
                  decorative
                />
                <span>Kịch bản & Tạo Giọng</span>
              </div>

              <div className="segmented-tabs" style={{ flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className={`segmented-btn ${scriptMode === 'single' ? 'active' : ''}`}
                  onClick={() => setScriptMode('single')}
                  title="Đọc toàn bộ nội dung thành 1 file âm thanh"
                >
                  Gộp 1 file
                </button>
                <button
                  type="button"
                  className={`segmented-btn ${scriptMode === 'batch' ? 'active' : ''}`}
                  onClick={() => setScriptMode('batch')}
                  title="Mỗi dòng xuống hàng xuất ra 1 file riêng + file Master + phụ đề .SRT"
                >
                  Tách dòng
                </button>
                <button
                  type="button"
                  className={`segmented-btn ${scriptMode === 'dialogue' ? 'active' : ''}`}
                  onClick={() => {
                    if (isMultiSpeakerLocked) {
                      setStudioNotice('Chế độ Hội thoại Đa Vai thuộc Gói VIP. Vui lòng liên hệ Admin để mở khóa.');
                      return;
                    }
                    setScriptMode('dialogue');
                  }}
                  title="Nhiều nhân vật đối thoại với nhau + tự ghép 1 file Master + phụ đề .SRT"
                >
                  {isMultiSpeakerLocked ? 'Đa Vai (VIP)' : 'Đa Vai'}
                </button>
                <button
                  type="button"
                  className={`segmented-btn ${scriptMode === 'srt' ? 'active' : ''}`}
                  onClick={() => setScriptMode('srt')}
                  title="Nhập phụ đề .SRT để tự căn tốc độ đọc khớp đúng khung hình video"
                >
                  Khớp .SRT
                </button>
              </div>
            </div>

            {/* Hàng 1: Chế độ chất lượng giọng (Trái) & Tinh chỉnh thông số âm thanh (Phải) */}
            <div className="cs-clone-mode-bar" style={{ marginBottom: '0.44rem' }}>
              <div className="cs-mode-switch" role="group" aria-label="Chế độ nhân bản giọng nói">
                <button
                  type="button"
                  className={`cs-mode-switch-btn ${presetId !== 'natural' ? 'active' : ''}`}
                  onClick={() => handleSelectQuickCloneMode('similarity')}
                  title="Giữ nguyên bản 100% âm sắc, thanh điệu & nhịp thở của giọng mẫu gốc (0% bẻ màu âm hay chèn tiếng lấy hơi nhân tạo)"
                >
                  <Target size={13} />
                  <span>Giống mẫu gốc nhất</span>
                </button>
                <button
                  type="button"
                  className={`cs-mode-switch-btn ${presetId === 'natural' ? 'active' : ''}`}
                  onClick={() => handleSelectQuickCloneMode('natural')}
                  title="Tăng độ biến thiên ngữ điệu tự nhiên và chèn nhịp lấy hơi nhẹ giữa các câu thuyết minh dài"
                >
                  <Sparkles size={13} />
                  <span>Diễn cảm linh hoạt</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => setShowTuningModal(true)}
                className="btn-secondary"
                style={{
                  minHeight: '32px',
                  padding: '0.2rem 0.62rem',
                  fontSize: '0.73rem',
                  fontWeight: 650,
                  background: 'var(--cs-well-bg)',
                  borderColor: 'var(--cs-border-control)',
                }}
                title="Mở cửa sổ Tinh chỉnh Tốc độ đọc, Không gian âm thanh, Chuẩn LUFS & Thông số nâng cao"
              >
                <Sliders size={13} style={{ color: 'var(--cs-primary-ink)' }} />
                <span>
                  Tinh chỉnh ({speed.toFixed(2)}x • {normalizeLufs ? `${targetLufs} LUFS` : 'Thô'})
                </span>
              </button>
            </div>

            {/* Hàng 2: Thanh biên tập kịch bản gọn 1 dòng (Trái: Nhập File, Thẻ diễn xuất, Công cụ | Phải: Ngôn ngữ & Bộ gõ) */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '0.3rem',
                flexWrap: 'wrap',
                marginBottom: '0.48rem',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.26rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => scriptFileInputRef.current?.click()}
                  disabled={isJobRunning}
                  className="btn-secondary"
                  style={{ padding: '0.16rem 0.46rem', minHeight: '29px', fontSize: '0.71rem' }}
                  title="Tải kịch bản từ Word (.DOCX), Excel (.XLSX/.CSV), phụ đề .SRT hoặc .TXT"
                >
                  <ChaoIcon name="text-import" width={13} decorative />
                  <span>Nhập File</span>
                </button>

                <input
                  ref={scriptFileInputRef}
                  type="file"
                  accept=".docx,.xlsx,.csv,.tsv,.srt,.txt,.vtt"
                  style={{ display: 'none' }}
                  onChange={handleImportScriptFile}
                />

                <input
                  ref={transcribeAudioInputRef}
                  type="file"
                  accept=".wav,.mp3,.m4a,.ogg,.flac,.aac,.wma,.mp4,.mov,.mkv,.webm,audio/*,video/*"
                  style={{ display: 'none' }}
                  onChange={handleTranscribeAudioFile}
                />

                <div className="cs-dropdown-wrap" ref={advToolsMenuRef}>
                  <button
                    type="button"
                    onClick={() => setShowAdvancedToolsMenu((v) => !v)}
                    disabled={isJobRunning}
                    className="btn-secondary"
                    aria-expanded={showAdvancedToolsMenu}
                    aria-label="Công cụ nâng cao"
                    style={{
                      padding: '0.16rem 0.48rem',
                      minHeight: '29px',
                      fontSize: '0.71rem',
                      borderColor: showAdvancedToolsMenu ? 'var(--cs-primary)' : undefined,
                      background: showAdvancedToolsMenu ? 'var(--cs-primary-soft)' : undefined,
                      color: showAdvancedToolsMenu ? 'var(--cs-primary-ink)' : undefined,
                    }}
                    title="Mở các tiện ích biên tập nâng cao trong cửa sổ nổi (không đẩy giao diện)"
                  >
                    <span>Công cụ</span>
                    <ChevronDown size={12} />
                  </button>

                  {showAdvancedToolsMenu && (
                    <div className="cs-dropdown-menu" role="menu">
                      <button
                        type="button"
                        className="cs-dropdown-item"
                        onClick={() => {
                          setShowAdvancedToolsMenu(false);
                          setShowActingTagsModal(true);
                        }}
                      >
                        <Sparkles size={14} style={{ color: 'var(--cs-primary-ink)', flexShrink: 0 }} />
                        <span>Chèn thẻ diễn xuất & Ngắt nhịp</span>
                      </button>

                      <button
                        type="button"
                        className="cs-dropdown-item"
                        onClick={() => {
                          setShowAdvancedToolsMenu(false);
                          setShowAudioTranscriber(true);
                        }}
                      >
                        <ChaoIcon name="audio-import" width={15} decorative />
                        <span>Tách lời từ Audio / Video</span>
                      </button>

                      <button
                        type="button"
                        className="cs-dropdown-item"
                        onClick={() => {
                          setShowAdvancedToolsMenu(false);
                          handleOpenDraftsModal();
                        }}
                      >
                        <FolderOpen size={14} style={{ color: 'var(--cs-primary-ink)', flexShrink: 0 }} />
                        <span>Kho Bản nháp dự án</span>
                      </button>

                      <button
                        type="button"
                        className="cs-dropdown-item"
                        onClick={() => {
                          setShowAdvancedToolsMenu(false);
                          if (isProExportLocked) {
                            setStudioNotice('Tính năng Hàng Đợi Đa Tập thuộc Gói VIP. Liên hệ Admin để nâng cấp.');
                            return;
                          }
                          setShowEpisodeDrawer(true);
                        }}
                      >
                        <Layers size={14} style={{ color: 'var(--cs-primary-ink)', flexShrink: 0 }} />
                        <span>{isProExportLocked ? 'Hàng đợi Đa tập (VIP)' : 'Hàng đợi Đa tập (2–15 tập)'}</span>
                      </button>

                      <div className="cs-dropdown-divider" />

                      <button
                        type="button"
                        className="cs-dropdown-item"
                        disabled={!text.trim() || scriptMode === 'srt' || isAutoCasting}
                        onClick={() => {
                          setShowAdvancedToolsMenu(false);
                          handleAutoCastRawStory();
                        }}
                      >
                        <Users size={14} style={{ color: 'var(--cs-primary-ink)', flexShrink: 0 }} />
                        <span>Chia vai hội thoại tự động</span>
                      </button>

                      <button
                        type="button"
                        className="cs-dropdown-item"
                        disabled={!text.trim() || scriptMode === 'srt' || text.length <= 260 || isSplittingStory}
                        onClick={() => {
                          setShowAdvancedToolsMenu(false);
                          handleAutoSplitLongStory();
                        }}
                      >
                        <Scissors size={14} style={{ color: 'var(--cs-primary-ink)', flexShrink: 0 }} />
                        <span>Chia đoạn kịch bản dài</span>
                      </button>

                      <button
                        type="button"
                        className="cs-dropdown-item"
                        disabled={!text.trim() || isPreviewingSpoken}
                        onClick={() => {
                          setShowAdvancedToolsMenu(false);
                          handlePreviewSpokenScript();
                        }}
                      >
                        <Eye size={14} style={{ color: 'var(--cs-primary-ink)', flexShrink: 0 }} />
                        <span>Xem trước cách đọc số & viết tắt</span>
                      </button>

                      <button
                        type="button"
                        className="cs-dropdown-item"
                        disabled={!text.trim() || isScanningText}
                        onClick={() => {
                          setShowAdvancedToolsMenu(false);
                          handleScanScriptSafety();
                        }}
                      >
                        <ShieldAlert size={14} style={{ color: 'var(--cs-primary-ink)', flexShrink: 0 }} />
                        <span>Quét từ nhạy cảm nền tảng</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.32rem', marginLeft: 'auto' }}>
                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.24rem',
                    padding: '0.16rem 0.46rem',
                    borderRadius: '999px',
                    background: language !== 'vi' ? 'var(--cs-primary-soft)' : 'var(--cs-well-bg)',
                    border: `1px solid ${language !== 'vi' ? 'var(--cs-primary)' : 'var(--cs-border)'}`,
                  }}
                  title="Chọn ngôn ngữ đầu ra (vẫn giữ nguyên 100% màu âm sắc giọng nhân vật đang chọn)"
                >
                  <Globe
                    size={12}
                    style={{ color: language !== 'vi' ? 'var(--cs-primary-ink)' : 'var(--cs-text-subtle)' }}
                  />
                  <select
                    value={language}
                    onChange={(e) => {
                      const nextLang = e.target.value;
                      if (nextLang !== 'vi' && isMultilingualLocked) {
                        setStudioNotice('Tính năng Clone Đa Ngôn Ngữ (Anh / Trung / Nhật) thuộc Gói VIP. Liên hệ Admin để nâng cấp.');
                        return;
                      }
                      setLanguage(nextLang);
                    }}
                    aria-label="Ngôn ngữ đọc đầu ra"
                    style={{
                      background: 'transparent',
                      border: 'none',
                      outline: 'none',
                      color: language !== 'vi' ? 'var(--cs-primary-ink)' : 'var(--cs-text-muted)',
                      fontSize: '0.71rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      padding: 0,
                    }}
                  >
                    {LANGUAGE_OPTIONS.map((lg) => (
                      <option key={lg.id} value={lg.id}>
                        {lg.shortLabel}{lg.id !== 'vi' && isMultilingualLocked ? ' (VIP)' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                {language === 'vi' ? (
                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.24rem',
                      padding: '0.16rem 0.46rem',
                      borderRadius: '999px',
                      background: vnImeMode !== 'off' ? 'var(--cs-success-surface)' : 'var(--cs-well-bg)',
                      border: `1px solid ${
                        vnImeMode !== 'off'
                          ? 'color-mix(in srgb, var(--cs-success) 40%, var(--cs-border))'
                          : 'var(--cs-border)'
                      }`,
                    }}
                    title="Bộ gõ Tiếng Việt tích hợp sẵn (Alt + Z để đổi nhanh)"
                  >
                    <Keyboard
                      size={12}
                      style={{ color: vnImeMode !== 'off' ? 'var(--cs-success)' : 'var(--cs-text-subtle)' }}
                    />
                    <select
                      value={vnImeMode}
                      onChange={(e) => {
                        const next = saveVnImeMode(e.target.value);
                        setVnImeMode(next);
                        scriptTextareaRef.current?.focus();
                      }}
                      aria-label="Chế độ bộ gõ Tiếng Việt"
                      style={{
                        background: 'transparent',
                        border: 'none',
                        outline: 'none',
                        color: vnImeMode !== 'off' ? 'var(--cs-success)' : 'var(--cs-text-muted)',
                        fontSize: '0.71rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                        padding: 0,
                      }}
                    >
                      <option value="telex">TV: Telex</option>
                      <option value="vni">TV: VNI</option>
                      <option value="off">TV: Tắt</option>
                    </select>
                  </div>
                ) : (
                  <span
                    className="readonly-badge"
                    style={{ textTransform: 'none', fontSize: '0.69rem' }}
                    title="Đã tự động tạm nhường bộ gõ Telex Tiếng Việt để gõ chuẩn ngôn ngữ quốc tế"
                  >
                    <Keyboard size={11} />
                    <span>Gõ Quốc tế</span>
                  </span>
                )}

                {scriptMode === 'srt' && srtCueCount > 0 && (
                  <span className="readonly-badge" style={{ textTransform: 'none' }}>
                    <Film size={11} />
                    <span>{srtCueCount} mốc .SRT</span>
                  </span>
                )}
              </div>
            </div>

            {/* Gợi ý thông minh khi dán .SRT hoặc nhiều dòng vào tab Gộp 1 file */}
            {scriptMode === 'single' && srtCueCount > 0 && (
              <div className="smart-mode-hint" onClick={() => setScriptMode('srt')}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                  <Film size={14} style={{ flexShrink: 0 }} />
                  <span>Phát hiện <strong>{srtCueCount} mốc phụ đề .SRT</strong> — Chuyển sang chế độ Khớp Video?</span>
                </span>
                <span style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>Bật ngay &rarr;</span>
              </div>
            )}

            {scriptMode === 'single' && srtCueCount === 0 && scriptLinesCount > 1 && (
              <div
                className="smart-mode-hint"
                onClick={() => setScriptMode(hasDialogueSyntaxInText ? 'dialogue' : 'batch')}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                  <Sparkles size={14} style={{ flexShrink: 0 }} />
                  <span>
                    {hasDialogueSyntaxInText ? (
                      <>Phát hiện kịch bản <strong>[Nhân vật]:</strong> — Chuyển sang <strong>Hội thoại Đa Vai</strong>?</>
                    ) : (
                      <>Phát hiện <strong>{scriptLinesCount} dòng</strong> — Chuyển sang tách {scriptLinesCount} file + phụ đề SRT?</>
                    )}
                  </span>
                </span>
                <span style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>Bật ngay &rarr;</span>
              </div>
            )}

            {/* Thanh Chèn Vai Thoại 1 Chạm khi ở chế độ Đa Vai */}
            {scriptMode === 'dialogue' && (
              <div className="role-inserter-bar">
                <img
                  src={chaoAsset(`illustrations/multi-voice-conversation-${theme}.svg`)}
                  alt=""
                  width="34"
                  height="26"
                  style={{ objectFit: 'contain', flexShrink: 0 }}
                />
                <select
                  value={activeRoleSpeaker}
                  onChange={(e) => setRoleSpeaker(e.target.value)}
                  className="control-select"
                  style={{ flex: '1 1 130px', minHeight: '34px', fontSize: '0.79rem', padding: '0 0.55rem', background: 'var(--cs-card-bg)' }}
                  title="Chọn nhân vật cho dòng thoại tiếp theo"
                >
                  {profileKeys.map((p) => (
                    <option key={p} value={p}>
                      Vai: {p}
                    </option>
                  ))}
                </select>

                <select
                  value={roleEmotion}
                  onChange={(e) => setRoleEmotion(e.target.value)}
                  className="control-select"
                  style={{ flex: '0 1 142px', minHeight: '34px', fontSize: '0.79rem', padding: '0 0.5rem', background: 'var(--cs-card-bg)' }}
                  title="Chọn cảm xúc (bao gồm cả Tag cảm xúc riêng đã lưu) cho dòng thoại này"
                >
                  {buildProfileEmotionOptions(profiles[activeRoleSpeaker]).map((em) => (
                    <option key={em.id} value={em.id}>
                      {em.shortLabel}{em.hasDedicatedFile && em.id !== 'normal' ? ' ✓' : ''}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={handleInsertDialogueRole}
                  className="btn-secondary"
                  style={{ minHeight: '34px', padding: '0 0.72rem', fontSize: '0.77rem', color: 'var(--cs-primary-ink)' }}
                  title="Chèn [Tên Nhân Vật | Cảm xúc]: vào đầu dòng kịch bản"
                >
                  <UserPlus size={13} />
                  <span>+ Chèn vai</span>
                </button>

                {!text.trim() && profileKeys.length > 0 && (
                  <button
                    type="button"
                    onClick={handleFillSampleDialogue}
                    className="tag-pill"
                    style={{ minHeight: '34px', background: 'var(--cs-card-bg)' }}
                    title="Điền thử 2 dòng đối thoại mẫu từ kho giọng của bạn"
                  >
                    Mẫu thử
                  </button>
                )}
              </div>
            )}

            {/* Chỉ dẫn trực quan nhẹ cho chế độ Khớp .SRT khi ô trống */}
            {scriptMode === 'srt' && !text.trim() && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.65rem',
                  padding: '0.45rem 0.68rem',
                  marginBottom: '0.5rem',
                  borderRadius: '10px',
                  background: 'var(--cs-primary-soft)',
                  border: '1px solid color-mix(in srgb, var(--cs-primary) 35%, var(--cs-border))',
                  fontSize: '0.76rem',
                  color: 'var(--cs-text-muted)',
                }}
              >
                <img
                  src={chaoAsset(`illustrations/srt-subtitles-${theme}.svg`)}
                  alt=""
                  width="38"
                  height="28"
                  style={{ objectFit: 'contain', flexShrink: 0 }}
                />
                <span>
                  Bấm <strong>Nhập File</strong> ở trên hoặc dán trực tiếp nội dung phụ đề có mốc thời gian <code>00:00:01,000 --&gt; 00:00:04,000</code>.
                </span>
              </div>
            )}

            {/* Thanh Đạo Diễn Cáo Chao AI (Google API & Cục bộ Offline) */}
            <ChaoDirectorBar
              text={text}
              setText={commitScriptChange}
              scriptMode={scriptMode}
              setScriptMode={setScriptMode}
              onCommitScript={commitScriptChange}
              selectedProfile={selectedProfile}
              selectedEmotion={selectedEmotion}
              language={language}
              profiles={profiles}
              aiDirectorStatus={serverStatus.ai_director}
              cinematicActing={cinematicActing}
              setCinematicActing={setCinematicActing}
              isLockedByLicense={isAiDirectorLocked}
              disabled={isJobRunning}
              onNotice={(msg) => setStudioNotice(msg)}
              onSuccessNotice={(msg) => setStudioSuccessNotice(msg)}
              onProfilesReload={() => {
                fetchProfiles(selectedProfile);
                fetchStatus();
              }}
            />

            <textarea
              ref={scriptTextareaRef}
              className="control-textarea cs-script-textarea"
              data-no-vn-ime={language !== 'vi' ? 'true' : undefined}
              placeholder={
                scriptMode === 'srt'
                  ? '1\n00:00:01,200 --> 00:00:04,000\nXin chào mọi người, hôm nay chúng ta cùng khám phá câu chuyện mới.\n\n2\n00:00:05,500 --> 00:00:08,200\nHệ thống tự căn tốc độ đọc khớp đúng từng mốc giây của Video!'
                  : scriptMode === 'dialogue'
                    ? 'Ví dụ Hội thoại Đa Nhân Vật:\n[Thanh Lương]: Hôm nay trời đẹp quá, chúng ta bắt đầu thu nhé.\n[Mai Anh - Podcast (Nữ Bắc) | vui vẻ]: Sẵn sàng rồi, âm thanh rất trong và ấm!'
                    : scriptMode === 'batch'
                      ? 'Nhập mỗi câu thoại trên 1 dòng riêng biệt (xuất từng câu + file Master tổng + phụ đề .SRT)...'
                      : 'Nhập lời thoại hoặc dán cả chương truyện vào đây...\nMẹo: Nhấn Ctrl + Z để hoàn tác • Ctrl + Enter để tạo giọng ngay.'
              }
              value={text}
              onChange={handleTextareaChange}
              onSelect={recordSelection}
              onKeyUp={recordSelection}
              onMouseUp={recordSelection}
              onFocus={recordSelection}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && !e.altKey) {
                  const kLow = (e.key || '').toLowerCase();
                  if (kLow === 'z' && !e.shiftKey) {
                    e.preventDefault();
                    e.stopPropagation();
                    undoScript();
                    return;
                  }
                  if (kLow === 'y' || (kLow === 'z' && e.shiftKey)) {
                    e.preventDefault();
                    e.stopPropagation();
                    redoScript();
                    return;
                  }
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleGenerate();
                  }
                }
              }}
              style={{ fontSize: '0.94rem' }}
            />

            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '0.45rem',
                fontSize: '0.74rem',
                color: 'var(--cs-text-muted)',
                marginTop: '0.38rem',
                marginBottom: '0.58rem',
              }}
            >
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap' }}>
                <span className="mono">
                  {text.length} ký tự {scriptMode !== 'single' ? `• ${scriptLinesCount} câu` : ''}
                </span>

                <button
                  type="button"
                  disabled={!canUndo || isJobRunning}
                  onClick={() => undoScript()}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    padding: 0,
                    color: canUndo && !isJobRunning ? 'var(--cs-primary-ink)' : 'var(--cs-text-subtle)',
                    opacity: canUndo && !isJobRunning ? 1 : 0.45,
                    fontSize: '0.73rem',
                    fontWeight: 600,
                    cursor: canUndo && !isJobRunning ? 'pointer' : 'default',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.18rem',
                  }}
                  title="Hoàn tác thao tác kịch bản vừa rồi (Ctrl + Z)"
                >
                  <RotateCcw size={12} />
                  <span>Hoàn tác</span>
                </button>

                {canRedo && (
                  <button
                    type="button"
                    disabled={isJobRunning}
                    onClick={() => redoScript()}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      padding: 0,
                      color: !isJobRunning ? 'var(--cs-primary-ink)' : 'var(--cs-text-subtle)',
                      fontSize: '0.73rem',
                      fontWeight: 600,
                      cursor: !isJobRunning ? 'pointer' : 'default',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.18rem',
                    }}
                    title="Làm lại thao tác vừa hoàn tác (Ctrl + Y / Ctrl + Shift + Z)"
                  >
                    <RotateCw size={12} />
                    <span>Làm lại</span>
                  </button>
                )}

                {text.length > 0 && !isJobRunning && (
                  <button
                    type="button"
                    onClick={() => commitScriptChange('')}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      padding: 0,
                      color: 'var(--cs-primary-ink)',
                      fontSize: '0.73rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.16rem',
                    }}
                    title="Xóa toàn bộ kịch bản (có thể nhấn Ctrl + Z để khôi phục lại ngay)"
                  >
                    <X size={12} />
                    <span>Xóa chữ</span>
                  </button>
                )}
              </div>

              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
                {scriptMode !== 'single' ? (
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.32rem' }}>
                    <span>Nghỉ câu:</span>
                    <select
                      value={dialogueGapSec}
                      onChange={(e) => setDialogueGapSec(parseFloat(e.target.value))}
                      style={{
                        background: 'var(--cs-well-bg)',
                        border: '1px solid var(--cs-border-control)',
                        borderRadius: '6px',
                        color: 'var(--cs-text)',
                        fontSize: '0.72rem',
                        fontWeight: 600,
                        padding: '2px 5px',
                      }}
                    >
                      <option value={0.22}>0.22s</option>
                      <option value={0.38}>0.38s</option>
                      <option value={0.60}>0.60s</option>
                      <option value={0.90}>0.90s</option>
                    </select>
                  </label>
                ) : (
                  <span style={{ fontSize: '0.72rem' }}>
                    Phím tắt: <strong style={{ color: 'var(--cs-text)' }}>Ctrl + Z</strong> •{' '}
                    <strong style={{ color: 'var(--cs-text)' }}>Ctrl + Enter</strong>
                  </span>
                )}
              </div>
            </div>

            {isJobRunning && currentJob && (
              <div className="job-progress-banner" style={{ marginBottom: '0.68rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', fontSize: '0.79rem' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.48rem', color: 'var(--cs-primary-ink)', fontWeight: 700, minWidth: 0 }}>
                    <ChaoMascot state="loading" theme={theme} width={26} height={26} orbit={false} decorative />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {isCancelling
                        ? 'Đang dừng an toàn & lưu câu đã xong...'
                        : currentJob.total_items > 1
                          ? `Đang tạo câu ${currentJob.current_index || 1}/${currentJob.total_items}`
                          : `Đang tổng hợp "${currentJob.voice_label}"...`}
                    </span>
                  </span>
                  <span className="mono" style={{ color: 'var(--cs-primary-ink)', fontSize: '0.75rem', fontWeight: 700, flexShrink: 0 }}>
                    {currentJob.completed_items}/{currentJob.total_items} xong
                  </span>
                </div>
                <div className="job-progress-track">
                  <div className="job-progress-fill" style={{ width: `${Math.max(10, progressPercent)}%` }} />
                </div>
              </div>
            )}

            <div className="generate-action-row">
              {isJobRunning && currentJob?.job_id ? (
                <button
                  type="button"
                  onClick={handleCancelRunningJob}
                  disabled={isCancelling}
                  className="btn-secondary"
                  style={{
                    minHeight: '46px',
                    padding: '0 1rem',
                    borderRadius: '12px',
                    background: 'var(--cs-error-surface)',
                    borderColor: 'var(--cs-error)',
                    color: 'var(--cs-error)',
                    fontWeight: 700,
                  }}
                  title="Dừng ngay tiến trình đang chạy (giữ lại toàn bộ các câu đã tạo xong)"
                >
                  {isCancelling ? <Loader2 size={16} className="loader" /> : <StopCircle size={16} />}
                  <span>{isCancelling ? 'Đang dừng...' : 'Dừng tạo'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleClearVoiceCache}
                  disabled={isClearingCache || isJobRunning}
                  className="btn-secondary"
                  style={{
                    minHeight: '46px',
                    padding: '0 0.92rem',
                    borderRadius: '12px',
                    borderColor: cacheClearedDone ? 'var(--cs-success)' : undefined,
                    color: cacheClearedDone ? 'var(--cs-success)' : undefined,
                  }}
                  title="Làm sạch bộ nhớ đệm giọng nói trước khi tạo câu mới"
                >
                  {isClearingCache ? (
                    <Loader2 size={15} className="loader" />
                  ) : cacheClearedDone ? (
                    <Check size={15} />
                  ) : (
                    <Trash2 size={15} />
                  )}
                  <span>{cacheClearedDone ? 'Đã sạch' : 'Xóa đệm'}</span>
                </button>
              )}

              <button
                type="button"
                className={`btn-generate ${isJobRunning ? 'is-generating' : ''}`}
                style={{ minHeight: '46px' }}
                onClick={handleGenerate}
                disabled={
                  isJobRunning ||
                  !text.trim() ||
                  (!['dialogue', 'srt'].includes(scriptMode) && !selectedProfile)
                }
              >
                {isJobRunning ? (
                  <span className="mini-eq" aria-hidden="true">
                    <span />
                    <span />
                    <span />
                    <span />
                  </span>
                ) : (
                  <PlayCircle size={19} />
                )}
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {isJobRunning
                    ? currentJob?.total_items > 1
                      ? `Đang xử lý (${currentJob.completed_items}/${currentJob.total_items})...`
                      : 'Đang tổng hợp giọng AI...'
                    : scriptMode === 'srt'
                      ? `Lồng Tiếng Khớp .SRT (${srtCueCount || ''} câu)`
                      : scriptMode === 'dialogue'
                        ? `Kết xuất Hội Thoại (${scriptLinesCount || ''} câu)`
                        : scriptMode === 'batch'
                          ? `Kết xuất ${scriptLinesCount || ''} Câu Hàng Loạt`
                          : 'Tạo Giọng Thoại AI'}
                </span>
              </button>
            </div>
          </div>
        </div>

        {/* ==================== CỘT PHẢI: 03 BẢN NGHE & KẾT QUẢ + NGĂN PHỔ KỸ THUẬT ==================== */}
        <div className="studio-right-panel">
          {showBatchSection && (
            <div className={`studio-card ${isJobRunning ? 'generating-glow' : ''}`}>
              <div className="section-header" style={{ flexWrap: 'wrap', gap: '0.55rem' }}>
                <div className="section-title">
                  <span className="step-badge">03</span>
                  {isSrtJob ? (
                    <Film size={17} style={{ color: 'var(--cs-primary-ink)' }} />
                  ) : isDialogueJob ? (
                    <Users size={17} style={{ color: 'var(--cs-primary-ink)' }} />
                  ) : (
                    <LayoutList size={17} style={{ color: 'var(--cs-primary-ink)' }} />
                  )}
                  <span>
                    {isSrtJob
                      ? 'Bàn dựng .SRT'
                      : isDialogueJob
                        ? 'Bàn dựng Đa Vai'
                        : 'Kết quả hàng loạt'}{' '}
                    ({completedBatchCount}/{batchItemsView.length}
                    {currentJob?.status === 'cancelled' ? ' • Đã dừng' : ''})
                  </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.32rem', minWidth: 0 }}>
                  {!isJobRunning && currentJob?.job_id && (currentJob?.resumable_items_count > 0 || currentJob?.failed_items_count > 0) && (
                    <>
                      {currentJob.resumable_items_count > (currentJob.failed_items_count || 0) && (
                        <button
                          type="button"
                          onClick={() => handleResumeIncompleteJob(false)}
                          disabled={isResumingJob}
                          className="btn-generate"
                          style={{
                            width: 'auto',
                            minHeight: '29px',
                            padding: '0 0.65rem',
                            fontSize: '0.73rem',
                          }}
                          title="Tiếp tục tạo nốt các câu chưa hoàn tất (giữ nguyên toàn bộ câu đã xong)"
                        >
                          {isResumingJob ? <Loader2 size={12} className="loader" /> : <Play size={11} />}
                          <span>Tiếp tục ({currentJob.resumable_items_count} câu)</span>
                        </button>
                      )}

                      {currentJob.failed_items_count > 0 && (
                        <button
                          type="button"
                          onClick={() => handleResumeIncompleteJob(true)}
                          disabled={isResumingJob}
                          className="btn-secondary"
                          style={{
                            minHeight: '29px',
                            padding: '0.2rem 0.56rem',
                            fontSize: '0.72rem',
                            borderColor: 'var(--cs-warning)',
                            color: 'var(--cs-warning)',
                          }}
                          title="Chỉ tạo lại riêng những câu gặp lỗi trong phiên này"
                        >
                          {isResumingJob ? <Loader2 size={11} className="loader" /> : <RotateCcw size={11} />}
                          <span>Tạo lại {currentJob.failed_items_count} câu lỗi</span>
                        </button>
                      )}
                    </>
                  )}

                  {completedBatchCount > 1 && (
                    <button
                      type="button"
                      onClick={startOrStopBatchAutoPlay}
                      className="btn-secondary"
                      style={{
                        padding: '0.2rem 0.52rem',
                        minHeight: '29px',
                        fontSize: '0.72rem',
                        borderColor: autoPlayBatchIdx >= 0 ? 'var(--cs-primary)' : undefined,
                        color: autoPlayBatchIdx >= 0 ? 'var(--cs-primary-ink)' : undefined,
                      }}
                      title="Phát lần lượt từng câu"
                    >
                      {autoPlayBatchIdx >= 0 ? (
                        <>
                          <Square size={11} />
                          <span>Dừng</span>
                        </>
                      ) : (
                        <>
                          <Play size={11} />
                          <span>Nghe tiếp</span>
                        </>
                      )}
                    </button>
                  )}

                  {currentJob?.job_id && completedBatchCount > 0 && (
                    <>
                      <a
                        href={buildApiUrl(`/api/jobs/${currentJob.job_id}/srt`)}
                        className="btn-secondary"
                        style={{ padding: '0.2rem 0.5rem', minHeight: '29px', fontSize: '0.72rem' }}
                        title="Tải file phụ đề chuẩn .SRT từng câu cho Premiere / CapCut"
                      >
                        <FileText size={12} />
                        <span>.SRT</span>
                      </a>

                      <a
                        href={buildApiUrl(`/api/jobs/${currentJob.job_id}/srt?style=short`)}
                        className="btn-secondary"
                        style={{
                          padding: '0.2rem 0.5rem',
                          minHeight: '29px',
                          fontSize: '0.72rem',
                          color: 'var(--cs-primary-ink)',
                        }}
                        title="Tải phụ đề .SRT nhịp ngắn 3–5 chữ/dòng cho video dọc TikTok / Reels / Shorts"
                      >
                        <FileText size={12} />
                        <span>.SRT TikTok</span>
                      </a>

                      <a
                        href={buildApiUrl(`/api/jobs/${currentJob.job_id}/zip?format=wav`)}
                        className="btn-secondary"
                        style={{
                          padding: '0.2rem 0.52rem',
                          minHeight: '29px',
                          fontSize: '0.72rem',
                          borderColor: 'var(--cs-primary)',
                          color: 'var(--cs-primary-ink)',
                        }}
                        title="Tải gói ZIP gồm File Master + Phụ đề chuẩn & TikTok .SRT + Toàn bộ file .WAV"
                      >
                        <DownloadCloud size={12} />
                        <span>ZIP WAV</span>
                      </a>

                      {isDialogueJob && (
                        <a
                          href={buildApiUrl(`/api/jobs/${currentJob.job_id}/zip?format=wav&by_speaker=true`)}
                          className="btn-secondary"
                          style={{ padding: '0.2rem 0.52rem', minHeight: '29px', fontSize: '0.72rem' }}
                          title="Tải gói ZIP chia thư mục riêng từng Nhân vật cho Premiere / CapCut PC"
                        >
                          <Users size={12} />
                          <span>Tách vai</span>
                        </a>
                      )}

                      <a
                        href={buildApiUrl(`/api/jobs/${currentJob.job_id}/zip?format=mp3`)}
                        className="btn-secondary"
                        style={{ padding: '0.2rem 0.52rem', minHeight: '29px', fontSize: '0.72rem' }}
                        title="Tải gói ZIP gọn nhẹ gồm File Master .MP3 + Phụ đề .SRT + Toàn bộ file .MP3"
                      >
                        <DownloadCloud size={12} />
                        <span>ZIP MP3</span>
                      </a>

                      {isProExportLocked ? (
                        <button
                          type="button"
                          onClick={() =>
                            setStudioNotice('Tính năng Xuất Timeline Premiere/DaVinci (.XML) & Dự án CapCut PC thuộc Gói VIP.')
                          }
                          className="btn-secondary"
                          style={{ padding: '0.2rem 0.5rem', minHeight: '29px', fontSize: '0.71rem', opacity: 0.78 }}
                        >
                          <Film size={11} />
                          <span>Timeline (VIP)</span>
                        </button>
                      ) : (
                        <>
                          <a
                            href={buildApiUrl(`/api/jobs/${currentJob.job_id}/timeline?target=premiere`)}
                            className="btn-secondary"
                            style={{
                              padding: '0.2rem 0.5rem',
                              minHeight: '29px',
                              fontSize: '0.71rem',
                              color: 'var(--cs-primary-ink)',
                            }}
                            title="Xuất Timeline Đa Track .XML chuẩn FCP7 cho Premiere Pro & DaVinci Resolve (mỗi vai tự nằm trên 1 Audio Track riêng khớp mili-giây)"
                          >
                            <Film size={11} />
                            <span>Premiere .XML</span>
                          </a>

                          <a
                            href={buildApiUrl(`/api/jobs/${currentJob.job_id}/timeline?target=capcut`)}
                            className="btn-secondary"
                            style={{
                              padding: '0.2rem 0.5rem',
                              minHeight: '29px',
                              fontSize: '0.71rem',
                              color: 'var(--cs-primary-ink)',
                            }}
                            title="Xuất gói Dự án CapCut PC (draft_content.json) gồm các Track nhân vật + Phụ đề đặt sẵn đúng vị trí"
                          >
                            <Scissors size={11} />
                            <span>CapCut PC</span>
                          </a>
                        </>
                      )}

                      {isLocalExportHost && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowNasExporter((v) => !v);
                            setNasSaveError('');
                          }}
                          className="btn-secondary"
                          style={{
                            padding: '0.2rem 0.52rem',
                            minHeight: '29px',
                            fontSize: '0.71rem',
                            borderColor: showNasExporter ? 'var(--cs-primary)' : undefined,
                            background: showNasExporter ? 'var(--cs-primary-soft)' : undefined,
                            color: showNasExporter ? 'var(--cs-primary-ink)' : undefined,
                          }}
                          title="Ghi thẳng toàn bộ tệp âm thanh & phụ đề lên Server NAS (\\IP_NAS\Share) hoặc ổ đĩa mạng Z:\ không qua trình duyệt"
                        >
                          <FolderOpen size={11} />
                          <span>Lưu NAS / Thư mục</span>
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>

              {/* TRÌNH PHÁT FILE MASTER GHÉP TOÀN BỘ */}
              {currentJob?.job_id && currentJob?.master_audio_url && completedBatchCount > 0 && (
                <div className="master-dialogue-banner">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.42rem', minWidth: 0 }}>
                      <span className="readonly-badge" style={{ fontSize: '0.64rem' }}>MASTER</span>
                      <strong style={{ fontSize: '0.8rem', color: 'var(--cs-text)' }}>
                        Bản ghép tổng ({currentJob.master_metrics?.duration_sec || 0}s
                        {typeof currentJob.master_metrics?.lufs_integrated === 'number'
                          ? ` • ${currentJob.master_metrics.lufs_integrated} LUFS`
                          : ''})
                      </strong>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', flexWrap: 'wrap' }}>
                      {masterInspect && (
                        <button
                          type="button"
                          onClick={() => {
                            setAutoPlayBatchIdx(-1);
                            setClonedInspect(masterInspect);
                            setPlayProgress(0);
                            setActiveTab('cloned');
                            setChartsCollapsed(false);
                          }}
                          className="btn-secondary"
                          style={{
                            padding: '0.18rem 0.46rem',
                            minHeight: '27px',
                            fontSize: '0.7rem',
                            borderColor:
                              clonedInspect?.sourceKey === masterInspect.sourceKey
                                ? 'var(--cs-primary)'
                                : undefined,
                          }}
                        >
                          <BarChart2 size={11} />
                          <span>Phổ âm</span>
                        </button>
                      )}

                      <a
                        href={buildApiUrl(
                          `/api/jobs/${currentJob.job_id}/master-audio?format=wav&download=true`
                        )}
                        className="btn-secondary"
                        style={{ padding: '0.18rem 0.46rem', minHeight: '27px', fontSize: '0.7rem' }}
                      >
                        <Download size={11} />
                        <span>WAV</span>
                      </a>

                      <a
                        href={buildApiUrl(
                          `/api/jobs/${currentJob.job_id}/master-audio?format=mp3&download=true`
                        )}
                        className="btn-secondary"
                        style={{ padding: '0.18rem 0.46rem', minHeight: '27px', fontSize: '0.7rem' }}
                      >
                        <Download size={11} />
                        <span>MP3</span>
                      </a>
                    </div>
                  </div>

                  <OceanAudioPlayer
                    src={masterInspect?.url || buildApiUrl(currentJob.master_audio_url)}
                    fallbackSrc={buildApiUrl(currentJob.master_audio_url)}
                    compact
                    onPlayStart={() => {
                      setAutoPlayBatchIdx(-1);
                      if (masterInspect) {
                        setClonedInspect(masterInspect);
                        setActiveTab('cloned');
                      }
                    }}
                    onProgress={(ratio) => {
                      if (masterInspect && clonedInspect?.sourceKey === masterInspect.sourceKey) {
                        setPlayProgress(ratio);
                      }
                    }}
                  />
                </div>
              )}

              <div
                className="batch-scroll-list"
                style={
                  batchItemsView.length <= 3
                    ? { maxHeight: 'none', overflowY: 'visible', paddingRight: 0 }
                    : { maxHeight: '340px' }
                }
              >
                {batchItemsView.map((item, idx) => (
                  <BatchResultCard
                    key={idx}
                    jobId={currentJob?.job_id}
                    index={idx}
                    item={item}
                    availableSpeakers={profileKeys}
                    defaultSpeaker={selectedProfile}
                    language={language}
                    showSpeakerBadge={Boolean(isDialogueJob || item.has_speaker_tag)}
                    isSelected={activeTab === 'cloned' && clonedInspect?.sourceKey === item.sourceKey}
                    playTrigger={autoPlayBatchIdx === idx ? playSeqTick : 0}
                    isJobBusy={isJobRunning}
                    onRetrySingle={handleRetrySingleItem}
                    onTakeApplied={handleBatchTakeApplied}
                    onProgressUpdate={(ratio) => setPlayProgress(ratio)}
                    onAudioEnded={() => handleBatchItemEnded(idx)}
                    onSelectInspect={(chosen) => {
                      setAutoPlayBatchIdx(-1);
                      setClonedInspect({
                        jobId: currentJob?.job_id,
                        itemIndex: chosen.index,
                        url: chosen.url,
                        sourceKey: chosen.sourceKey,
                        label: chosen.label,
                        textLine: chosen.line,
                        analysis: chosen.analysis,
                        autoPlay: false,
                      });
                      setPlayProgress(0);
                      setActiveTab('cloned');
                      setChartsCollapsed(false);
                    }}
                  />
                ))}
              </div>
            </div>
          )}

          {/* BƯỚC 03: BẢN NGHE & KẾT QUẢ (KÈM LINH VẬT CÁO CHAO Ở TRẠNG THÁI CHỜ / LOADING XOAY 360°) */}
          <div className={`studio-card ${(isJobRunning && activeTab === 'cloned' && !showBatchSection) || isLoadingRef ? 'generating-glow' : ''}`}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '0.6rem',
                marginBottom: '0.85rem',
              }}
            >
              <div className="section-title">
                {!showBatchSection && <span className="step-badge">03</span>}
                <ChaoIcon name="headphones" width={18} style={{ color: 'var(--cs-primary-ink)' }} decorative />
                <span>
                  {showBatchSection ? 'Phân Tích Sóng Âm & Đối Chiếu Giọng Mẫu' : 'Bản nghe & Tải âm thanh'}
                </span>
              </div>

              <div className="segmented-tabs">
                <button
                  type="button"
                  className={`segmented-btn ${activeTab === 'cloned' ? 'active' : ''}`}
                  onClick={() => {
                    setPlayProgress(0);
                    setActiveTab('cloned');
                  }}
                >
                  <Waves size={13} />
                  <span>Giọng AI Clone</span>
                </button>
                <button
                  type="button"
                  className={`segmented-btn ${activeTab === 'reference' ? 'active' : ''}`}
                  onClick={() => {
                    setPlayProgress(0);
                    if (!referenceInspect && selectedProfile) {
                      handleInspectReference();
                    } else {
                      setActiveTab('reference');
                    }
                  }}
                >
                  <Headphones size={13} />
                  <span>Giọng Mẫu Gốc</span>
                </button>
              </div>
            </div>

            {activeTab === 'reference' && isLoadingRef ? (
              <div
                className="fade-in-result"
                style={{
                  borderRadius: '16px',
                  border: '1px dashed var(--cs-border-control)',
                  background: 'var(--cs-well-bg)',
                }}
              >
                <div className="synth-stage" style={{ minHeight: '230px' }}>
                  <ChaoMascot state="loading" theme={theme} width={96} height={96} loading="eager" />
                  <strong style={{ fontSize: '0.92rem', color: 'var(--cs-text)' }}>
                    Chao đang nạp mẫu giọng gốc...
                  </strong>
                </div>
              </div>
            ) : isJobRunning && activeTab === 'cloned' && !showBatchSection ? (
              <div
                className="fade-in-result"
                style={{
                  borderRadius: '16px',
                  border: '1px dashed var(--cs-border-control)',
                  background: 'var(--cs-well-bg)',
                }}
              >
                <div className="synth-stage" style={{ minHeight: '290px' }}>
                  <ChaoMascot
                    state="loading"
                    theme={theme}
                    width={128}
                    height={128}
                    loading="eager"
                  />

                  <div className="synth-wave-bars" aria-hidden="true">
                    {Array.from({ length: 12 }).map((_, i) => (
                      <span key={i} className="synth-wave-bar" />
                    ))}
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', alignItems: 'center' }}>
                    <h3 style={{ fontSize: '1.04rem', fontWeight: 700, color: 'var(--cs-text)' }}>
                      Chao đang tổng hợp giọng nói AI ({Math.max(10, progressPercent)}%)...
                    </h3>
                    <p style={{ fontSize: '0.81rem', color: 'var(--cs-text-muted)', maxWidth: '400px', lineHeight: 1.52 }}>
                      Âm thanh chuẩn phòng thu kèm phụ đề .SRT sẽ hiển thị ngay khi hoàn tất.
                    </p>
                  </div>
                </div>
              </div>
            ) : currentDisplay ? (
              <div key={currentDisplay.url} className="fade-in-result" style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                {(!showBatchSection || activeTab === 'reference') && (
                  <div
                    style={{
                      background: 'var(--cs-well-bg)',
                      border: '1px solid var(--cs-border)',
                      borderRadius: '14px',
                      padding: '0.9rem 1rem',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.68rem',
                    }}
                  >
                    {/* Tầng 1: Linh vật + Tên giọng & Toàn bộ lời thoại (100% chiều ngang, không bao giờ bị ép chữ) */}
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.68rem', minWidth: 0 }}>
                      <ChaoMascot
                        state={activeTab === 'reference' ? 'listening' : 'success'}
                        theme={theme}
                        width={44}
                        height={44}
                        decorative
                      />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <strong
                          style={{
                            fontSize: '0.9rem',
                            fontWeight: 700,
                            color: 'var(--cs-text)',
                            display: 'block',
                            lineHeight: 1.38,
                          }}
                        >
                          {currentDisplay.label}
                        </strong>
                        {currentDisplay.textLine && (
                          <p
                            style={{
                              fontSize: '0.82rem',
                              color: 'var(--cs-text-muted)',
                              margin: '0.18rem 0 0',
                              lineHeight: 1.5,
                              wordBreak: 'break-word',
                            }}
                          >
                            &ldquo;{currentDisplay.textLine}&rdquo;
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Tầng 2: Cụm nút Tải xuống (Trái) & Tiện ích phòng thu (Phải) cân đối trên 1 hàng gọn */}
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '0.28rem',
                        flexWrap: 'wrap',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.26rem', flexWrap: 'wrap' }}>
                        <a
                          href={
                            activeTab === 'cloned' && currentDisplay.jobId
                              ? buildApiUrl(
                                  typeof currentDisplay.itemIndex === 'number'
                                    ? `/api/jobs/${currentDisplay.jobId}/items/${currentDisplay.itemIndex}/audio?format=wav&download=true`
                                    : `/api/jobs/${currentDisplay.jobId}/master-audio?format=wav&download=true`
                                )
                              : currentDisplay.url
                          }
                          download={`${(currentDisplay.label || 'ChaoStudio').replace(/[^a-z0-9]/gi, '_')}.wav`}
                          className="btn-secondary"
                          style={{
                            padding: '0.18rem 0.44rem',
                            minHeight: '29px',
                            fontSize: '0.71rem',
                            borderColor: 'var(--cs-primary)',
                            color: 'var(--cs-primary-ink)',
                          }}
                        >
                          <Download size={12} />
                          <span>WAV</span>
                        </a>

                        {activeTab === 'cloned' && currentDisplay.jobId && (
                          <>
                            <a
                              href={buildApiUrl(
                                typeof currentDisplay.itemIndex === 'number'
                                  ? `/api/jobs/${currentDisplay.jobId}/items/${currentDisplay.itemIndex}/audio?format=mp3&download=true`
                                  : `/api/jobs/${currentDisplay.jobId}/master-audio?format=mp3&download=true`
                              )}
                              className="btn-secondary"
                              style={{ padding: '0.18rem 0.44rem', minHeight: '29px', fontSize: '0.71rem' }}
                              title="Tải định dạng .MP3 gọn nhẹ gửi Zalo/Web"
                            >
                              <Download size={12} />
                              <span>MP3</span>
                            </a>

                            <a
                              href={buildApiUrl(`/api/jobs/${currentDisplay.jobId}/srt`)}
                              className="btn-secondary"
                              style={{ padding: '0.18rem 0.42rem', minHeight: '29px', fontSize: '0.71rem' }}
                              title="Tải phụ đề .SRT chuẩn"
                            >
                              <FileText size={12} />
                              <span>.SRT</span>
                            </a>

                            <a
                              href={buildApiUrl(`/api/jobs/${currentDisplay.jobId}/srt?style=short`)}
                              className="btn-secondary"
                              style={{ padding: '0.18rem 0.42rem', minHeight: '29px', fontSize: '0.71rem' }}
                              title="Tải phụ đề .SRT nhịp ngắn 3–5 từ cho TikTok / Shorts"
                            >
                              <FileText size={12} />
                              <span>.SRT TikTok</span>
                            </a>
                          </>
                        )}
                      </div>

                      {activeTab === 'cloned' && currentDisplay.jobId && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.26rem', flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            onClick={handleGenerateSingleThreeTakes}
                            disabled={isGeneratingSingleTakes || isJobRunning}
                            className="btn-secondary"
                            style={{
                              padding: '0.18rem 0.44rem',
                              minHeight: '29px',
                              fontSize: '0.71rem',
                              color: 'var(--cs-primary-ink)',
                              borderColor: 'var(--cs-primary)',
                            }}
                            title="Đạo diễn chọn Take: Tạo 3 biến thể nhấn nhá tự nhiên khác nhau để chọn bản ưng nhất"
                          >
                            {isGeneratingSingleTakes ? <Loader2 size={12} className="loader" /> : <Sparkles size={12} />}
                            <span>3 Biến thể</span>
                          </button>

                          {isLocalExportHost && !showBatchSection && (
                            <button
                              type="button"
                              onClick={() => {
                                setShowNasExporter((v) => !v);
                                setNasSaveError('');
                              }}
                              className="btn-secondary"
                              style={{
                                padding: '0.18rem 0.44rem',
                                minHeight: '29px',
                                fontSize: '0.71rem',
                                borderColor: showNasExporter ? 'var(--cs-primary)' : undefined,
                                background: showNasExporter ? 'var(--cs-primary-soft)' : undefined,
                                color: showNasExporter ? 'var(--cs-primary-ink)' : undefined,
                              }}
                              title="Ghi thẳng âm thanh & phụ đề ra Server NAS (\\IP_NAS\Share) hoặc ổ mạng Z:\"
                            >
                              <FolderOpen size={12} />
                              <span>Lưu NAS</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    <OceanAudioPlayer
                      src={currentDisplay.url}
                      fallbackSrc={
                        activeTab === 'cloned' && currentDisplay.jobId
                          ? buildApiUrl(
                              typeof currentDisplay.itemIndex === 'number'
                                ? `/api/jobs/${currentDisplay.jobId}/items/${currentDisplay.itemIndex}/audio`
                                : `/api/jobs/${currentDisplay.jobId}/master-audio`
                            )
                          : ''
                      }
                      autoPlay={Boolean(currentDisplay.autoPlay)}
                      onProgress={(ratio) => setPlayProgress(ratio)}
                      onEnded={() => setPlayProgress(0)}
                    />
                  </div>
                )}

                {showBatchSection && activeTab === 'cloned' && (
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: '0.5rem',
                      padding: '0.52rem 0.8rem',
                      borderRadius: '10px',
                      background: 'var(--cs-primary-soft)',
                      border: '1px solid color-mix(in srgb, var(--cs-primary) 35%, var(--cs-border))',
                      fontSize: '0.8rem',
                    }}
                  >
                    <span style={{ color: 'var(--cs-primary-ink)', fontWeight: 700 }}>{currentDisplay.label}:</span>
                    <span style={{ color: 'var(--cs-text-muted)', flex: 1, minWidth: '160px' }}>
                      &ldquo;{currentDisplay.textLine}&rdquo;
                    </span>
                  </div>
                )}

                {/* NGĂN BẤM MỞ SÓNG ÂM, PHỔ TẦN SỐ FFT & CHỈ SỐ ÂM HỌC (Thu gọn mặc định để sạch mắt) */}
                <div
                  style={{
                    border: '1px solid var(--cs-border)',
                    borderRadius: '13px',
                    overflow: 'hidden',
                    background: 'var(--cs-card-bg)',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => setChartsCollapsed((v) => !v)}
                    className="cs-collapsible-trigger"
                    style={{ minHeight: '46px', padding: '0.65rem 0.95rem' }}
                    aria-expanded={!chartsCollapsed}
                  >
                    <div className="cs-collapsible-title" style={{ fontSize: '0.83rem' }}>
                      <ChaoIcon name="spectrum" width={17} style={{ color: 'var(--cs-primary-ink)' }} decorative />
                      <span>Biểu đồ Sóng âm, Phổ tần số FFT & Chỉ số kỹ thuật</span>
                    </div>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                      {currentDisplay.analysis?.metrics?.duration_sec && (
                        <span className="cs-collapsible-summary">
                          {currentDisplay.analysis.metrics.duration_sec}s
                          {currentDisplay.analysis.metrics.lufs_integrated
                            ? ` • ${currentDisplay.analysis.metrics.lufs_integrated} LUFS`
                            : ''}
                        </span>
                      )}
                      {chartsCollapsed ? (
                        <ChevronDown size={15} style={{ color: 'var(--cs-text-muted)' }} />
                      ) : (
                        <ChevronUp size={15} style={{ color: 'var(--cs-text-muted)' }} />
                      )}
                    </div>
                  </button>

                  {!chartsCollapsed && (
                    <div
                      style={{
                        padding: '0.85rem 0.95rem',
                        borderTop: '1px solid var(--cs-border)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.8rem',
                      }}
                    >
                      <AudioVisualizer
                        analysisData={currentDisplay.analysis}
                        playProgress={playProgress}
                      />
                      <AcousticMetricsGrid metrics={currentDisplay.analysis?.metrics} />
                    </div>
                  )}
                </div>
              </div>
            ) : (
              /* KHUNG TRỐNG HOẶC ĐANG TẠO GIỌNG: HIỂN THỊ CÁO CHAO ĐEO TAI NGHE / CÁO CUỘN ĐUÔI XOAY 360° */
              <div
                style={{
                  borderRadius: '16px',
                  border: '1px dashed var(--cs-border-control)',
                  background: 'var(--cs-well-bg)',
                }}
              >
                {isJobRunning ? (
                  <div className="synth-stage" style={{ minHeight: showBatchSection ? '210px' : '290px' }}>
                    <ChaoMascot
                      state="loading"
                      theme={theme}
                      width={128}
                      height={128}
                      loading="eager"
                    />

                    <div className="synth-wave-bars" aria-hidden="true">
                      {Array.from({ length: 12 }).map((_, i) => (
                        <span key={i} className="synth-wave-bar" />
                      ))}
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', alignItems: 'center' }}>
                      <h3 style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--cs-text)' }}>
                        Chao đang tổng hợp giọng nói AI...
                      </h3>
                      <p style={{ fontSize: '0.82rem', color: 'var(--cs-text-muted)', maxWidth: '400px', lineHeight: 1.55 }}>
                        Âm thanh chuẩn phòng thu 24kHz kèm phụ đề .SRT sẽ hiển thị ngay khi hoàn tất.
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="cs-mascot-empty-stage" style={{ minHeight: showBatchSection ? '195px' : '246px', padding: '1rem' }}>
                    <div className="cs-mascot-halo" style={{ width: '146px', height: '146px' }}>
                      <ChaoMascot
                        state="speaking"
                        theme={theme}
                        width={132}
                        height={132}
                        loading="eager"
                        className="cs-mascot-float"
                      />
                    </div>

                    <span className="tag-pill" style={{ cursor: 'default' }}>
                      <ChaoIcon name="waveform" width={14} decorative />
                      <span>Chao đã sẵn sàng</span>
                    </span>

                    <h3 style={{ fontSize: '1.12rem', fontWeight: 750, color: 'var(--cs-text)', letterSpacing: '-0.015em' }}>
                      Một chút ý tưởng. Thật nhiều cảm xúc.
                    </h3>
                    <p style={{ fontSize: '0.81rem', color: 'var(--cs-text-muted)', maxWidth: '400px', lineHeight: 1.54 }}>
                      Chọn nhân vật ở <strong>Bước 01</strong>, nhập lời thoại ở <strong>Bước 02</strong> rồi nhấn <strong>Tạo Giọng Thoại AI</strong>.
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Mẹo phòng thu gọn nhẹ khi chưa có bản thu */}
          {!currentDisplay && !showBatchSection && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.68rem',
                padding: '0.72rem 0.95rem',
                borderRadius: '14px',
                border: '1px solid var(--cs-border)',
                background: 'linear-gradient(120deg, var(--cs-primary-soft), var(--cs-card-bg))',
              }}
            >
              <div
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: 9,
                  display: 'grid',
                  placeItems: 'center',
                  background: 'var(--cs-card-bg)',
                  color: 'var(--cs-primary-ink)',
                  flexShrink: 0,
                }}
              >
                <ChaoIcon name="info" width={16} decorative />
              </div>
              <p style={{ fontSize: '0.77rem', color: 'var(--cs-text-muted)', lineHeight: 1.48, margin: 0 }}>
                <strong style={{ color: 'var(--cs-text)' }}>Mẹo:</strong> Chế độ <strong>Giống mẫu gốc nhất</strong> giữ nguyên bản 100% âm sắc & nhịp nhả chữ của người nói gốc. Mọi tiện ích phụ đều mở trong cửa sổ nổi gọn gàng.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* =====================================================================
          HỆ THỐNG CỬA SỔ NỔI (CENTERED OVERLAY POPUPS — 0PX ĐẨY LỆCH GIAO DIỆN)
          ===================================================================== */}

      {showTuningModal && (
        <TuningPanel
          isModal
          onClose={() => setShowTuningModal(false)}
          renderDevice={renderDevice}
          setRenderDevice={setRenderDevice}
          presetId={presetId}
          onApplyPreset={handleApplyPreset}
          onMarkCustomPreset={() => setPresetId('custom')}
          speed={speed}
          setSpeed={setSpeed}
          temperature={temperature}
          setTemperature={setTemperature}
          guidanceScale={guidanceScale}
          setGuidanceScale={setGuidanceScale}
          numSteps={numSteps}
          setNumSteps={setNumSteps}
          classTemperature={classTemperature}
          setClassTemperature={setClassTemperature}
          timbreMatch={timbreMatch}
          setTimbreMatch={setTimbreMatch}
          normalizeNumbers={normalizeNumbers}
          setNormalizeNumbers={setNormalizeNumbers}
          normalizeLufs={normalizeLufs}
          setNormalizeLufs={setNormalizeLufs}
          targetLufs={targetLufs}
          setTargetLufs={setTargetLufs}
          pauseScale={pauseScale}
          setPauseScale={setPauseScale}
          voiceFx={voiceFx}
          setVoiceFx={setVoiceFx}
          denoise={denoise}
          setDenoise={setDenoise}
          seedLocked={seedLocked}
          setSeedLocked={setSeedLocked}
          seedValue={seedValue}
          setSeedValue={setSeedValue}
        />
      )}

      {showActingTagsModal &&
        createPortal(
          <div
            className="cs-modal-backdrop centered"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowActingTagsModal(false);
            }}
          >
            <div className="cs-popup-card" role="dialog" aria-modal="true">
              <div className="cs-popup-header">
                <div>
                  <div className="cs-popup-title">
                    <Sparkles size={17} style={{ color: 'var(--cs-primary-ink)' }} />
                    <span>Chèn thẻ diễn xuất & Ngắt nhịp</span>
                  </div>
                  <p className="cs-popup-sub">
                    Nhấn vào thẻ để chèn ngay tại vị trí con trỏ trong ô kịch bản của bạn.
                  </p>
                </div>
                <button
                  type="button"
                  className="cs-popup-close"
                  onClick={() => setShowActingTagsModal(false)}
                  aria-label="Đóng bảng thẻ diễn xuất"
                >
                  <X size={16} />
                </button>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
                {ACTING_TAGS.map((item) => (
                  <button
                    key={item.tag}
                    type="button"
                    className={`acting-chip ${item.isPause ? 'pause-chip' : ''}`}
                    style={{ padding: '0.38rem 0.72rem', fontSize: '0.8rem' }}
                    onClick={() => {
                      handleInsertActingTag(item.tag);
                      setShowActingTagsModal(false);
                    }}
                    title={item.tip}
                  >
                    <span>{item.label}</span>
                  </button>
                ))}
              </div>

              <div style={{ fontSize: '0.75rem', color: 'var(--cs-text-muted)', lineHeight: 1.5 }}>
                Bạn cũng có thể tự gõ trực tiếp số giây nghỉ bất kỳ trong ngoặc vuông, ví dụ: <code>[nghỉ 0.8s]</code> hoặc <code>[nghỉ 1.5s]</code>.
              </div>
            </div>
          </div>,
          document.body
        )}

      {showAudioTranscriber &&
        createPortal(
          <div
            className="cs-modal-backdrop centered"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowAudioTranscriber(false);
            }}
          >
            <div className="cs-popup-card wide" role="dialog" aria-modal="true">
              <div className="cs-popup-header">
                <div>
                  <div className="cs-popup-title">
                    <ChaoIcon name="audio-import" width={18} decorative />
                    <span>Tách lời thoại từ File Audio / Video sang Kịch bản</span>
                  </div>
                  <p className="cs-popup-sub">
                    Tự động tách từng câu thoại hoặc xuất mốc thời gian <code>.SRT</code> khớp khung hình CapCut để lồng sang giọng mới.
                  </p>
                </div>
                <button
                  type="button"
                  className="cs-popup-close"
                  onClick={() => setShowAudioTranscriber(false)}
                  aria-label="Đóng cửa sổ tách lời"
                >
                  <X size={16} />
                </button>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
                <div className="segmented-tabs" style={{ flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className={`segmented-btn ${transcribeFormat === 'lines' ? 'active' : ''}`}
                    onClick={() => handleSelectTranscribeFormat('lines')}
                  >
                    Từng dòng thoại
                  </button>
                  <button
                    type="button"
                    className={`segmented-btn ${transcribeFormat === 'srt' ? 'active' : ''}`}
                    onClick={() => handleSelectTranscribeFormat('srt')}
                  >
                    Khớp giây CapCut (.SRT)
                  </button>
                  <button
                    type="button"
                    className={`segmented-btn ${transcribeFormat === 'merged' ? 'active' : ''}`}
                    onClick={() => handleSelectTranscribeFormat('merged')}
                  >
                    Gộp 1 đoạn
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => transcribeAudioInputRef.current?.click()}
                  disabled={isTranscribingAudio || isJobRunning}
                  className="btn-generate"
                  style={{ width: 'auto', minHeight: '38px', padding: '0 1rem', fontSize: '0.81rem' }}
                >
                  {isTranscribingAudio ? (
                    <>
                      <Loader2 size={14} className="loader" />
                      <span>Đang nhận diện từng câu...</span>
                    </>
                  ) : (
                    <>
                      <Upload size={14} />
                      <span>{transcribedResult ? 'Chọn file khác' : 'Chọn Audio / Video (.MP3, .WAV, .MP4...)'}</span>
                    </>
                  )}
                </button>
              </div>

              <label
                className="toggle-row"
                style={{ justifyContent: 'flex-start', gap: '0.5rem', fontSize: '0.77rem' }}
              >
                <input
                  type="checkbox"
                  checked={isolateTranscribeVocals}
                  onChange={(e) => setIsolateTranscribeVocals(e.target.checked)}
                  style={{ width: '15px', height: '15px', accentColor: 'var(--cs-primary)' }}
                />
                <span>Lọc giảm nhạc nền có sẵn trong video gốc để bóc chữ chuẩn hơn</span>
              </label>

              {transcribedResult && !isTranscribingAudio && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '0.5rem',
                    flexWrap: 'wrap',
                    padding: '0.55rem 0.78rem',
                    borderRadius: '10px',
                    background: 'var(--cs-success-surface)',
                    border: '1px solid color-mix(in srgb, var(--cs-success) 38%, var(--cs-border))',
                    fontSize: '0.78rem',
                    color: 'var(--cs-success)',
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                    <Check size={14} />
                    <span>
                      Đã điền <strong>{transcribedResult.segment_count} câu thoại</strong> ({transcribedResult.duration_sec}s) vào ô kịch bản!
                    </span>
                  </span>
                  <div style={{ display: 'flex', gap: '0.4rem' }}>
                    <button
                      type="button"
                      onClick={handleDownloadExtractedSrt}
                      className="btn-secondary"
                      style={{ minHeight: '30px', fontSize: '0.74rem' }}
                    >
                      <Download size={12} />
                      <span>Lưu .SRT</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowAudioTranscriber(false)}
                      className="btn-secondary"
                      style={{ minHeight: '30px', fontSize: '0.74rem' }}
                    >
                      Hoàn tất
                    </button>
                  </div>
                </div>
              )}

              {transcribeError && (
                <div style={{ fontSize: '0.78rem', color: 'var(--cs-error)' }}>{transcribeError}</div>
              )}
            </div>
          </div>,
          document.body
        )}

      {showDraftsDrawer &&
        createPortal(
          <div
            className="cs-modal-backdrop centered"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowDraftsDrawer(false);
            }}
          >
            <div className="cs-popup-card wide" role="dialog" aria-modal="true">
              <div className="cs-popup-header">
                <div>
                  <div className="cs-popup-title">
                    <FolderOpen size={17} style={{ color: 'var(--cs-primary-ink)' }} />
                    <span>Kho Bản Nháp Dự Án ({draftsList.length})</span>
                  </div>
                  <p className="cs-popup-sub">
                    Lưu nhanh kịch bản đang biên tập kèm nhân vật & cấu hình giọng để mở làm tiếp bất cứ lúc nào.
                  </p>
                </div>
                <button
                  type="button"
                  className="cs-popup-close"
                  onClick={() => setShowDraftsDrawer(false)}
                  aria-label="Đóng kho bản nháp"
                >
                  <X size={16} />
                </button>
              </div>

              <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                <input
                  type="text"
                  value={draftTitleInput}
                  onChange={(e) => setDraftTitleInput(e.target.value)}
                  placeholder="Đặt tên bản nháp (VD: Tập 5 Review Phim Cổ Trang)..."
                  className="control-input"
                  style={{ flex: '1 1 210px', minHeight: '38px', fontSize: '0.82rem' }}
                />
                <button
                  type="button"
                  onClick={handleSaveCurrentDraft}
                  disabled={savingDraft || !text.trim()}
                  className="btn-generate"
                  style={{ width: 'auto', minHeight: '38px', padding: '0 1rem', fontSize: '0.81rem' }}
                >
                  {savingDraft ? <Loader2 size={13} className="loader" /> : <Save size={13} />}
                  <span>Lưu nháp hiện tại</span>
                </button>
              </div>

              {draftsList.length === 0 ? (
                <div className="sub-drawer" style={{ fontSize: '0.78rem', color: 'var(--cs-text-muted)' }}>
                  Chưa có bản nháp nào được lưu. Nhập kịch bản ở ô chính rồi bấm &ldquo;Lưu nháp hiện tại&rdquo;.
                </div>
              ) : (
                <div className="cs-scroll-stack" style={{ gap: '0.45rem', maxHeight: '320px' }}>
                  {draftsList.map((dr) => (
                    <div
                      key={dr.id}
                      style={{
                        flexShrink: 0,
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '0.45rem',
                        padding: '0.52rem 0.72rem',
                        borderRadius: '10px',
                        background: 'var(--cs-well-bg)',
                        border: '1px solid var(--cs-border)',
                      }}
                    >
                      <div style={{ minWidth: 0, flex: '1 1 200px' }}>
                        <strong style={{ fontSize: '0.82rem', color: 'var(--cs-text)', display: 'block' }}>
                          {dr.title}
                        </strong>
                        <span style={{ fontSize: '0.72rem', color: 'var(--cs-text-muted)' }}>
                          {dr.line_count} dòng • {dr.char_count} ký tự • {dr.updated_date_vn}
                        </span>
                      </div>
                      <div style={{ display: 'flex', gap: '0.38rem' }}>
                        <button
                          type="button"
                          onClick={() => handleLoadSavedDraft(dr)}
                          className="btn-secondary"
                          style={{ minHeight: '32px', padding: '0 0.65rem', fontSize: '0.75rem', borderColor: 'var(--cs-primary)', color: 'var(--cs-primary-ink)' }}
                        >
                          Mở lại
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteSavedDraft(dr.id)}
                          className="btn-secondary"
                          style={{ minHeight: '32px', padding: '0 0.48rem', color: 'var(--cs-error)' }}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>,
          document.body
        )}

      {showEpisodeDrawer &&
        createPortal(
          <div
            className="cs-modal-backdrop centered"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowEpisodeDrawer(false);
            }}
          >
            <div className="cs-popup-card wide" role="dialog" aria-modal="true">
              <div className="cs-popup-header">
                <div>
                  <div className="cs-popup-title">
                    <Layers size={17} style={{ color: 'var(--cs-primary-ink)' }} />
                    <span>Hàng Đợi Kết Xuất Đa Tập ({episodeInputs.length} tập • Tự chạy nối tiếp)</span>
                  </div>
                  <p className="cs-popup-sub">
                    Xếp hàng từ 2 đến 15 tập kịch bản chạy tự động và gom tải về 1 gói <code>.ZIP</code> phân thư mục từng tập.
                  </p>
                </div>
                <button
                  type="button"
                  className="cs-popup-close"
                  onClick={() => setShowEpisodeDrawer(false)}
                  aria-label="Đóng hàng đợi đa tập"
                >
                  <X size={16} />
                </button>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.4rem', flexWrap: 'wrap' }}>
                {text.trim() && (
                  <button
                    type="button"
                    onClick={() =>
                      setEpisodeInputs((prev) =>
                        prev.map((ep, idx) => (idx === 0 ? { ...ep, text } : ep))
                      )
                    }
                    className="tag-pill"
                  >
                    Chép ô kịch bản chính → Tập 1
                  </button>
                )}
                {episodeInputs.length < 15 && (
                  <button
                    type="button"
                    onClick={() =>
                      setEpisodeInputs((prev) => [
                        ...prev,
                        { title: `Tập ${prev.length + 1}`, text: '' },
                      ])
                    }
                    className="tag-pill"
                    style={{ color: 'var(--cs-primary-ink)', fontWeight: 700 }}
                  >
                    <Plus size={12} />
                    <span>Thêm tập mới</span>
                  </button>
                )}
              </div>

              <div className="cs-scroll-stack" style={{ gap: '0.52rem', maxHeight: '360px' }}>
                {episodeInputs.map((ep, idx) => (
                  <div
                    key={idx}
                    style={{
                      flexShrink: 0,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.36rem',
                      padding: '0.58rem 0.72rem',
                      borderRadius: '10px',
                      background: 'var(--cs-well-bg)',
                      border: '1px solid var(--cs-border)',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem' }}>
                      <input
                        type="text"
                        value={ep.title}
                        onChange={(e) => {
                          const val = e.target.value;
                          setEpisodeInputs((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, title: val } : item))
                          );
                        }}
                        placeholder={`Tên Tập ${idx + 1}...`}
                        className="control-input"
                        style={{ minHeight: '30px', padding: '0.18rem 0.55rem', fontSize: '0.78rem', fontWeight: 700, maxWidth: '240px', background: 'var(--cs-card-bg)' }}
                      />
                      {episodeInputs.length > 2 && (
                        <button
                          type="button"
                          onClick={() =>
                            setEpisodeInputs((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="tag-pill"
                          style={{ padding: '0.14rem 0.4rem', color: 'var(--cs-error)' }}
                        >
                          <Trash2 size={12} />
                        </button>
                      )}
                    </div>
                    <textarea
                      rows={2}
                      value={ep.text}
                      onChange={(e) => {
                        const val = e.target.value;
                        setEpisodeInputs((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, text: val } : item))
                        );
                      }}
                      placeholder={`Dán nội dung ${ep.title || `Tập ${idx + 1}`} (hỗ trợ cả văn bản thường, [Vai]: thoại hoặc .SRT)...`}
                      className="control-textarea"
                      style={{ minHeight: '58px', fontSize: '0.8rem', background: 'var(--cs-card-bg)' }}
                    />
                  </div>
                ))}
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                <button
                  type="button"
                  onClick={handleStartEpisodeQueue}
                  disabled={isStartingEpisodes || episodeBatch?.status === 'running'}
                  className="btn-generate"
                  style={{ width: 'auto', minHeight: '40px', padding: '0 1.1rem', fontSize: '0.82rem' }}
                >
                  {isStartingEpisodes || episodeBatch?.status === 'running' ? (
                    <Loader2 size={14} className="loader" />
                  ) : (
                    <PlayCircle size={15} />
                  )}
                  <span>
                    {episodeBatch?.status === 'running'
                      ? `Đang chạy ${episodeBatch.completed_episodes}/${episodeBatch.total_episodes} tập...`
                      : 'Bắt đầu Chạy Hàng Đợi Đa Tập'}
                  </span>
                </button>

                {episodeBatch?.batch_group_id && episodeBatch?.completed_episodes > 0 && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.38rem', flexWrap: 'wrap' }}>
                    <a
                      href={buildApiUrl(`/api/episodes/${episodeBatch.batch_group_id}/zip?format=wav`)}
                      className="btn-secondary"
                      style={{ minHeight: '34px', fontSize: '0.75rem', borderColor: 'var(--cs-primary)', color: 'var(--cs-primary-ink)' }}
                    >
                      <DownloadCloud size={13} />
                      <span>Tải Trọn Bộ WAV (.ZIP)</span>
                    </a>
                    <a
                      href={buildApiUrl(`/api/episodes/${episodeBatch.batch_group_id}/zip?format=mp3`)}
                      className="btn-secondary"
                      style={{ minHeight: '34px', fontSize: '0.75rem' }}
                    >
                      <DownloadCloud size={13} />
                      <span>Trọn Bộ MP3</span>
                    </a>
                  </div>
                )}
              </div>

              {episodeBatch?.episodes?.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.36rem' }}>
                  {episodeBatch.episodes.map((ep) => (
                    <button
                      key={ep.job_id}
                      type="button"
                      onClick={() => {
                        setShowEpisodeDrawer(false);
                        handleSelectHistoryJob(ep.job_id);
                      }}
                      className="tag-pill"
                      style={{
                        fontSize: '0.73rem',
                        background: ep.status === 'completed' ? 'var(--cs-success-surface)' : 'var(--cs-well-bg)',
                        borderColor: ep.status === 'completed' ? 'var(--cs-success)' : 'var(--cs-border)',
                        color: ep.status === 'completed' ? 'var(--cs-success)' : 'var(--cs-text)',
                      }}
                    >
                      <span>
                        {ep.status === 'completed' ? '✓ ' : ep.status === 'running' ? '⏳ ' : '• '}
                        {ep.episode_title} ({ep.completed_items}/{ep.total_items})
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>,
          document.body
        )}

      {(isPreviewingSpoken || spokenPreview) &&
        createPortal(
          <div
            className="cs-modal-backdrop centered"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setIsPreviewingSpoken(false);
                setSpokenPreview(null);
              }
            }}
          >
            <div className="cs-popup-card wide" role="dialog" aria-modal="true">
              <div className="cs-popup-header">
                <div>
                  <div className="cs-popup-title">
                    <Eye size={17} style={{ color: 'var(--cs-primary-ink)' }} />
                    <span>
                      {spokenPreview
                        ? `Xem trước văn bản phát âm (${spokenPreview.total_lines} câu)`
                        : 'Đang phân tích cách đọc số & từ viết tắt...'}
                    </span>
                  </div>
                  <p className="cs-popup-sub">
                    {spokenPreview
                      ? `Đã tự động chuẩn hóa ${spokenPreview.changed_count} câu có chứa số, ngày tháng, tiền tệ, số La Mã hoặc từ viết tắt.`
                      : 'Hệ thống đang áp dụng Từ điển phát âm riêng và chuẩn hóa số Tiếng Việt.'}
                  </p>
                </div>
                <button
                  type="button"
                  className="cs-popup-close"
                  onClick={() => {
                    setIsPreviewingSpoken(false);
                    setSpokenPreview(null);
                  }}
                  aria-label="Đóng xem trước"
                >
                  <X size={16} />
                </button>
              </div>

              {!spokenPreview ? (
                <div className="sub-drawer" style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', fontSize: '0.82rem' }}>
                  <Loader2 size={15} className="loader" />
                  <span>Đang tạo bản xem trước phát âm...</span>
                </div>
              ) : (
                <div className="cs-scroll-stack" style={{ gap: '0.42rem', maxHeight: '360px' }}>
                  {(spokenPreview.lines || []).map((ln) => (
                    <div
                      key={ln.index}
                      style={{
                        padding: '0.5rem 0.72rem',
                        borderRadius: '9px',
                        background: 'var(--cs-well-bg)',
                        border: `1px solid ${ln.changed ? 'color-mix(in srgb, var(--cs-primary) 45%, var(--cs-border))' : 'var(--cs-border)'}`,
                        fontSize: '0.8rem',
                        lineHeight: 1.5,
                      }}
                    >
                      <span className="mono" style={{ color: 'var(--cs-text-subtle)', marginRight: '0.45rem' }}>
                        #{ln.index}
                      </span>
                      {ln.speaker && (
                        <strong style={{ color: 'var(--cs-primary-ink)', marginRight: '0.4rem' }}>
                          [{ln.speaker}]
                        </strong>
                      )}
                      <span style={{ color: 'var(--cs-text)' }}>{ln.spoken}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>,
          document.body
        )}

      {(isScanningText || scanReport) &&
        createPortal(
          <div
            className="cs-modal-backdrop centered"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setIsScanningText(false);
                setScanReport(null);
              }
            }}
          >
            <div className="cs-popup-card" role="dialog" aria-modal="true">
              <div className="cs-popup-header">
                <div>
                  <div className="cs-popup-title">
                    <ShieldAlert size={17} style={{ color: 'var(--cs-primary-ink)' }} />
                    <span>Kết quả Quét Từ Nhạy Cảm & An Toàn Nội Dung</span>
                  </div>
                </div>
                <button
                  type="button"
                  className="cs-popup-close"
                  onClick={() => {
                    setIsScanningText(false);
                    setScanReport(null);
                  }}
                  aria-label="Đóng kết quả quét"
                >
                  <X size={16} />
                </button>
              </div>

              {!scanReport ? (
                <div className="sub-drawer" style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', fontSize: '0.82rem' }}>
                  <Loader2 size={15} className="loader" />
                  <span>Đang đối chiếu bộ lọc từ nhạy cảm & chống lừa đảo...</span>
                </div>
              ) : (
                <>
                  <div
                    className="sub-drawer"
                    style={{
                      background: scanReport.anti_scam_blocked
                        ? 'var(--cs-error-surface)'
                        : scanReport.total_safe_word_hits > 0
                          ? 'var(--cs-warning-surface)'
                          : 'var(--cs-success-surface)',
                      borderColor: scanReport.anti_scam_blocked
                        ? 'var(--cs-error)'
                        : scanReport.total_safe_word_hits > 0
                          ? 'color-mix(in srgb, var(--cs-warning) 48%, var(--cs-border))'
                          : 'color-mix(in srgb, var(--cs-success) 45%, var(--cs-border))',
                      fontSize: '0.82rem',
                      fontWeight: 650,
                      color: scanReport.anti_scam_blocked
                        ? 'var(--cs-error)'
                        : scanReport.total_safe_word_hits > 0
                          ? 'var(--cs-warning)'
                          : 'var(--cs-success)',
                    }}
                  >
                    {scanReport.anti_scam_blocked
                      ? `⛔ Phát hiện dấu hiệu kịch bản Lừa đảo / Giả mạo (${scanReport.scam_matches.join(', ')})`
                      : scanReport.total_safe_word_hits > 0
                        ? `⚠ Phát hiện ${scanReport.total_safe_word_hits} từ nhạy cảm dễ bị bóp tương tác TikTok / YouTube / FB`
                        : '✓ Kịch bản an toàn! Không phát hiện từ nhạy cảm nền tảng hay dấu hiệu lừa đảo.'}
                  </div>

                  {scanReport.safe_word_matches?.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.36rem' }}>
                        {scanReport.safe_word_matches.map((m) => (
                          <span
                            key={`${m.group}-${m.term}`}
                            className="tag-pill"
                            style={{ cursor: 'default', background: 'var(--cs-well-bg)', fontSize: '0.75rem' }}
                          >
                            <strong style={{ color: 'var(--cs-warning)' }}>{m.term}</strong>
                            <span>&rarr;</span>
                            <strong style={{ color: 'var(--cs-success)' }}>{m.replacement}</strong>
                            <span>({m.count})</span>
                          </span>
                        ))}
                      </div>

                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.45rem' }}>
                        <button
                          type="button"
                          onClick={() => setScanReport(null)}
                          className="btn-secondary"
                        >
                          Giữ nguyên
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (scanReport.suggested_clean_text) {
                              commitScriptChange(scanReport.suggested_clean_text);
                            }
                            setScanReport(null);
                          }}
                          className="btn-generate"
                          style={{ width: 'auto', minHeight: '38px', padding: '0 1rem', fontSize: '0.8rem' }}
                        >
                          <Check size={14} />
                          <span>Đổi sang từ nói giảm an toàn</span>
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>,
          document.body
        )}

      {isLocalExportHost &&
        showNasExporter &&
        (currentJob?.job_id || currentDisplay?.jobId) &&
        createPortal(
          <div
            className="cs-modal-backdrop centered"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowNasExporter(false);
            }}
          >
            <div className="cs-popup-card" role="dialog" aria-modal="true">
              <div className="cs-popup-header">
                <div>
                  <div className="cs-popup-title">
                    <FolderOpen size={17} style={{ color: 'var(--cs-primary-ink)' }} />
                    <span>Lưu thẳng ra Server NAS hoặc Thư mục máy tính</span>
                  </div>
                  <p className="cs-popup-sub">
                    Ghi trực tiếp toàn bộ file âm thanh (WAV / MP3) kèm phụ đề <code>.SRT</code> vào ổ cứng hoặc đường dẫn mạng <code>\\IP_NAS\Share</code>.
                  </p>
                </div>
                <button
                  type="button"
                  className="cs-popup-close"
                  onClick={() => setShowNasExporter(false)}
                  aria-label="Đóng cửa sổ lưu NAS"
                >
                  <X size={16} />
                </button>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', alignItems: 'center' }}>
                <input
                  type="text"
                  value={nasTargetDir}
                  onChange={(e) => {
                    setNasTargetDir(e.target.value);
                    setNasSaveResult(null);
                  }}
                  placeholder="VD: \\192.168.1.100\TenShare\DuAn_Voice hoặc Z:\Voice hoặc D:\Voice"
                  className="control-input mono"
                  style={{ flex: '1 1 220px', minWidth: 0, fontSize: '0.78rem' }}
                />
                <button
                  type="button"
                  onClick={handlePickNasExportFolder}
                  disabled={isPickingNasFolder || isSavingToNas}
                  className="btn-secondary"
                >
                  {isPickingNasFolder ? <Loader2 size={14} className="loader" /> : <FolderOpen size={14} />}
                  <span>Chọn...</span>
                </button>
                <select
                  value={nasAudioFormat}
                  onChange={(e) => setNasAudioFormat(e.target.value)}
                  className="control-select"
                  style={{ width: '92px' }}
                >
                  <option value="wav">WAV</option>
                  <option value="mp3">MP3</option>
                </select>
              </div>

              {nasSaveResult && (
                <div style={{ fontSize: '0.78rem', color: 'var(--cs-success)', fontWeight: 650 }}>
                  ✓ Đã lưu thẳng {nasSaveResult.saved_count} tệp vào: <span className="mono">{nasSaveResult.saved_dir}</span>
                </div>
              )}

              {nasSaveError && (
                <div style={{ fontSize: '0.78rem', color: 'var(--cs-error)', whiteSpace: 'pre-line', lineHeight: 1.45 }}>
                  {nasSaveError}
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.45rem' }}>
                <button
                  type="button"
                  onClick={() => setShowNasExporter(false)}
                  className="btn-secondary"
                >
                  Đóng
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveDirectlyToNasFolder(currentDisplay?.jobId || currentJob?.job_id)}
                  disabled={isSavingToNas}
                  className="btn-generate"
                  style={{ width: 'auto', minHeight: '38px', padding: '0 1.1rem', fontSize: '0.82rem' }}
                >
                  {isSavingToNas ? <Loader2 size={14} className="loader" /> : <Save size={14} />}
                  <span>{isSavingToNas ? 'Đang ghi NAS...' : 'Lưu ngay'}</span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {singleTakesSession?.takes?.length > 0 &&
        createPortal(
          <div
            className="cs-modal-backdrop centered"
            onClick={(e) => {
              if (e.target === e.currentTarget) setSingleTakesSession(null);
            }}
          >
            <div className="cs-popup-card" role="dialog" aria-modal="true">
              <div className="cs-popup-header">
                <div>
                  <div className="cs-popup-title">
                    <Sparkles size={17} style={{ color: 'var(--cs-primary-ink)' }} />
                    <span>Đạo Diễn Chọn Take — Nghe & chốt biến thể ưng ý nhất</span>
                  </div>
                  <p className="cs-popup-sub">
                    3 phương án nhấn nhá tự nhiên khác nhau trên cùng câu thoại vừa tạo.
                  </p>
                </div>
                <button
                  type="button"
                  className="cs-popup-close"
                  onClick={() => setSingleTakesSession(null)}
                  aria-label="Đóng chọn Take"
                >
                  <X size={16} />
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                {singleTakesSession.takes.map((tk) => (
                  <div
                    key={tk.take_index}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: '0.5rem',
                      padding: '0.55rem 0.72rem',
                      borderRadius: '10px',
                      background: 'var(--cs-well-bg)',
                      border: '1px solid var(--cs-border)',
                    }}
                  >
                    <div style={{ flex: '1 1 240px', minWidth: 0 }}>
                      <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--cs-text)', marginBottom: '0.25rem' }}>
                        {tk.label} ({tk.duration_sec}s)
                      </div>
                      <OceanAudioPlayer src={buildApiUrl(tk.audio_url)} compact />
                    </div>
                    <button
                      type="button"
                      onClick={() => handleApplySingleTake(tk.take_index)}
                      disabled={applyingSingleTakeIdx >= 0}
                      className="btn-generate"
                      style={{ width: 'auto', minHeight: '36px', padding: '0 0.9rem', fontSize: '0.78rem' }}
                    >
                      {applyingSingleTakeIdx === tk.take_index ? <Loader2 size={13} className="loader" /> : <Check size={13} />}
                      <span>Chốt bản này</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
