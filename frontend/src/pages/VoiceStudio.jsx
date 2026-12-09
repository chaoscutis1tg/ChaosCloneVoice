/**
 * ============================================================================
 * MODULE: pages/VoiceStudio.jsx (Phòng Thu Giọng AI, Hội Thoại Đa Vai & Lịch Sử)
 * ĐÂY LÀ MODULE GÌ:
 *   Trang làm việc trung tâm chuyên sâu 100% cho Sao chép & Sản xuất Giọng Thoại AI:
 *   1. 3 Chế độ Kịch bản: `Gộp 1 file` | `Tách dòng` | `Hội thoại Đa Vai` (chèn nhanh
 *      `[Tên Nhân Vật | Cảm xúc]: Lời thoại`, tự động ghép 1 file Master hội thoại hoàn chỉnh
 *      kèm xuất phụ đề `.SRT` chuẩn mili-giây).
 *   2. Hỗ trợ tải song song cả `.WAV` (16-bit PCM phòng thu) lẫn `.MP3` gọn nhẹ và `.ZIP`
 *      đầy đủ (Master + SRT + từng câu thoại).
 *   3. Ngăn Lịch sử 20 Bản thu lưu bền vững trên máy chủ — mở lại Sóng âm & Phổ FFT tức thì.
 * ============================================================================
 */

import { useState, useRef, useEffect, useCallback } from 'react';
import {
  Mic,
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
  Radio,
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
} from 'lucide-react';

import {
  apiFetch,
  buildApiUrl,
  decodeMetricsHeader,
  EMOTION_OPTIONS,
  loadStudioPreferences,
} from '../services/api';
import { analyzeAudioBlobForCharts } from '../utils/audioMetrics';
import { loadSavedVnImeMode, saveVnImeMode } from '../utils/vietnameseIme';
import StudioHeader from '../components/StudioHeader';
import VoiceSelector from '../components/VoiceSelector';
import TuningPanel from '../components/TuningPanel';
import AudioVisualizer from '../components/AudioVisualizer';
import AcousticMetricsGrid from '../components/AcousticMetricsGrid';
import BatchResultCard from '../components/BatchResultCard';
import OceanAudioPlayer from '../components/OceanAudioPlayer';
import JobHistoryDrawer from '../components/JobHistoryDrawer';

const LAST_JOB_STORAGE_KEY = 'chaos_active_job_id';
const MAX_ANALYZED_BLOB_CACHE = 48;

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
  natural: { temperature: 0.42, guidanceScale: 2.15, numSteps: 0, classTemperature: 0.04 },
  similarity: { temperature: 0.30, guidanceScale: 2.65, numSteps: 44, classTemperature: 0.00 },
  studio: { temperature: 0.36, guidanceScale: 2.35, numSteps: 56, classTemperature: 0.02 },
};

export default function VoiceStudio() {
  const initialPrefs = loadStudioPreferences();
  const basePresetCfg = PRESET_CONFIG_MAP[initialPrefs.defaultPreset] || PRESET_CONFIG_MAP.natural;

  // Cấu hình thiết bị, Bộ gõ Tiếng Việt tích hợp ('telex' | 'vni' | 'off') & 4 chế độ kịch bản
  const [renderDevice, setRenderDevice] = useState(initialPrefs.defaultDevice || 'auto');
  const [scriptMode, setScriptMode] = useState('single');
  const [vnImeMode, setVnImeMode] = useState(() => loadSavedVnImeMode());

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

  // Tham số tinh chỉnh giọng, Preset chống Robot, -16 LUFS & Voice FX
  const [presetId, setPresetId] = useState(initialPrefs.defaultPreset || 'natural');
  const [speed, setSpeed] = useState(initialPrefs.defaultSpeed ?? 1.0);
  const [temperature, setTemperature] = useState(basePresetCfg.temperature);
  const [guidanceScale, setGuidanceScale] = useState(basePresetCfg.guidanceScale);
  const [numSteps, setNumSteps] = useState(basePresetCfg.numSteps);
  const [classTemperature, setClassTemperature] = useState(basePresetCfg.classTemperature);
  const [timbreMatch, setTimbreMatch] = useState(initialPrefs.timbreMatch ?? true);
  const [normalizeNumbers, setNormalizeNumbers] = useState(initialPrefs.normalizeNumbers ?? true);
  const [normalizeLufs, setNormalizeLufs] = useState(initialPrefs.normalizeLufs ?? true);
  const [voiceFx, setVoiceFx] = useState(initialPrefs.defaultVoiceFx || 'clean');
  const [denoise, setDenoise] = useState(initialPrefs.denoise ?? true);
  const [seedLocked, setSeedLocked] = useState(initialPrefs.seedLocked ?? true);
  const [seedValue, setSeedValue] = useState(initialPrefs.defaultSeed ?? 42);
  const autoPlaySingleRef = useRef(initialPrefs.autoPlaySingle ?? true);

  // Kịch bản & Tiến trình chạy ngầm bền vững
  const [text, setText] = useState('');
  const scriptTextareaRef = useRef(null);
  const scriptFileInputRef = useRef(null);
  const transcribeAudioInputRef = useRef(null);
  const [showAudioTranscriber, setShowAudioTranscriber] = useState(false);
  const [transcribeFormat, setTranscribeFormat] = useState('lines'); // 'lines' | 'srt' | 'merged'
  const [isTranscribingAudio, setIsTranscribingAudio] = useState(false);
  const [transcribeError, setTranscribeError] = useState('');
  const [transcribedResult, setTranscribedResult] = useState(null);
  const [currentJob, setCurrentJob] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [isSplittingStory, setIsSplittingStory] = useState(false);

  // Ngăn Lịch sử 20 phiên tạo giọng
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [jobsHistory, setJobsHistory] = useState([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);

  // Dữ liệu hiển thị trên Trạm Giám Sát Âm Học cột phải
  const [activeTab, setActiveTab] = useState('cloned'); // 'cloned' | 'reference'
  const [clonedInspect, setClonedInspect] = useState(null);
  const [masterInspect, setMasterInspect] = useState(null);
  const [referenceInspect, setReferenceInspect] = useState(null);
  const [isLoadingRef, setIsLoadingRef] = useState(false);
  const [batchItemsView, setBatchItemsView] = useState([]);
  const [playProgress, setPlayProgress] = useState(0);
  const [chartsCollapsed, setChartsCollapsed] = useState(false);
  const [autoPlayBatchIdx, setAutoPlayBatchIdx] = useState(-1);
  const [playSeqTick, setPlaySeqTick] = useState(0);

  const analyzedCacheRef = useRef(new Map());
  const referenceInspectUrlRef = useRef('');
  const userInitiatedJobIdRef = useRef(null);
  const restoredFormOnceRef = useRef(false);

  // Giải phóng toàn bộ Blob URL âm thanh khi rời trang để không rò rỉ RAM trình duyệt
  useEffect(() => {
    const cacheMap = analyzedCacheRef.current;
    return () => {
      cacheMap.forEach((entryPromise) => {
        Promise.resolve(entryPromise)
          .then((val) => {
            if (val?.blobUrl) URL.revokeObjectURL(val.blobUrl);
          })
          .catch(() => {});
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
  });
  const [isRetryingEngine, setIsRetryingEngine] = useState(false);
  const [isClearingCache, setIsClearingCache] = useState(false);
  const [cacheClearedDone, setCacheClearedDone] = useState(false);

  const profileKeys = Object.keys(profiles);
  const activeRoleSpeaker =
    roleSpeaker && profiles[roleSpeaker] ? roleSpeaker : selectedProfile || profileKeys[0] || '';

  // Tải & phân tích Sóng/Phổ 1 lần duy nhất cho mỗi đường dẫn âm thanh kết quả (có giới hạn LRU chống rò rỉ Blob URL)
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
      const evictedPromise = cache.get(oldestKey);
      cache.delete(oldestKey);
      Promise.resolve(evictedPromise)
        .then((val) => {
          if (val?.blobUrl) URL.revokeObjectURL(val.blobUrl);
        })
        .catch(() => {});
    }

    cache.set(audioUrl, promise);
    try {
      return await promise;
    } catch (err) {
      cache.delete(audioUrl);
      throw err;
    }
  }, []);

  const restoreParamsOnce = useCallback((params) => {
    if (!params) return;
    if (params.raw_text) setText(params.raw_text);
    if (params.script_mode && ['single', 'batch', 'dialogue', 'srt'].includes(params.script_mode)) {
      setScriptMode(params.script_mode);
    } else {
      setScriptMode(params.is_batch ? 'batch' : 'single');
    }
    if (params.sample_name) setSelectedProfile(params.sample_name);
    if (params.emotion) setSelectedEmotion(params.emotion);
    if (typeof params.speed === 'number') setSpeed(params.speed);
    if (typeof params.temperature === 'number') setTemperature(params.temperature);
    if (typeof params.guidance_scale === 'number') setGuidanceScale(params.guidance_scale);
    if (typeof params.num_steps === 'number') setNumSteps(params.num_steps);
    if (typeof params.class_temperature === 'number') setClassTemperature(params.class_temperature);
    if (typeof params.timbre_match === 'boolean') setTimbreMatch(params.timbre_match);
    if (typeof params.normalize_numbers === 'boolean') setNormalizeNumbers(params.normalize_numbers);
    if (typeof params.normalize_lufs === 'boolean') setNormalizeLufs(params.normalize_lufs);
    if (params.voice_fx) setVoiceFx(params.voice_fx);
    if (typeof params.dialogue_gap_sec === 'number') setDialogueGapSec(params.dialogue_gap_sec);
    if (typeof params.denoise === 'boolean') setDenoise(params.denoise);
    if (typeof params.seed === 'number') {
      setSeedLocked(params.seed > 0);
      if (params.seed > 0) setSeedValue(params.seed);
    }
    if (params.preset_id) setPresetId(params.preset_id);
    if (params.render_device) setRenderDevice(params.render_device);
  }, []);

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
        restoreParamsOnce(job.params);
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
            // Sẽ thử lại ở chu kỳ kế tiếp nếu mạng LAN chập chờn
          }
        }
      } else {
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
                return { ...it, url: it.audio_url, label: itemTitle };
              }
            }
            return { ...it, url: null, label: itemTitle };
          })
        );

        setBatchItemsView(enriched);

        // Giải mã file Master ghép toàn bộ nếu phiên đã hoàn tất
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
      });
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
            alert('Lỗi tạo giọng: ' + job.error);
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
      alert('Lỗi xem giọng mẫu: ' + err.message);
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
    setTimbreMatch(preset.timbreMatch);
    setNormalizeNumbers(preset.normalizeNumbers);
    setDenoise(preset.denoise);
  };

  const handleSaveNewProfile = async () => {
    if (!file || !newProfileName.trim()) {
      alert('Vui lòng chọn file ghi âm (hoặc thu Micro) và nhập tên nhân vật!');
      return;
    }
    if (!voiceConsent) {
      alert('Vui lòng tích xác nhận bạn có quyền sử dụng hợp pháp giọng mẫu này trước khi lưu!');
      return;
    }
    setIsSavingSample(true);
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
        alert('Lỗi lưu nhân vật: ' + (err.detail || res.statusText));
      }
    } catch {
      alert('Không thể kết nối máy chủ để lưu nhân vật.');
    } finally {
      setIsSavingSample(false);
    }
  };

  const handleClearVoiceCache = async () => {
    if (isClearingCache) return;
    setIsClearingCache(true);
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
      alert('Lỗi khi xóa Cache: ' + err.message);
    } finally {
      setIsClearingCache(false);
    }
  };

  const handleInsertActingTag = (tagStr) => {
    const el = scriptTextareaRef.current;
    if (!el) {
      setText((prev) => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}${tagStr} `);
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

    setText(nextText);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(nextCursor, nextCursor);
    });
  };

  // Chèn nhanh 1 dòng Vai Thoại `[Tên Nhân Vật | Cảm xúc]: ` cho chế độ Hội thoại Đa Vai
  const handleInsertDialogueRole = () => {
    if (!activeRoleSpeaker) return;
    const emoObj = EMOTION_OPTIONS.find((e) => e.id === roleEmotion);
    const emoSuffix =
      roleEmotion && roleEmotion !== 'normal' && emoObj
        ? ` | ${emoObj.shortLabel.toLowerCase()}`
        : '';
    const prefix = `[${activeRoleSpeaker}${emoSuffix}]: `;

    const el = scriptTextareaRef.current;
    if (!el) {
      setText((prev) => `${prev}${prev && !prev.endsWith('\n') ? '\n' : ''}${prefix}`);
      return;
    }
    const start = el.selectionStart ?? text.length;
    const before = text.slice(0, start);
    const after = text.slice(el.selectionEnd ?? start);
    const needNewline = before.length > 0 && !before.endsWith('\n');
    const inserted = `${needNewline ? '\n' : ''}${prefix}`;
    const nextText = before + inserted + after;
    const nextCursor = before.length + inserted.length;

    setText(nextText);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(nextCursor, nextCursor);
    });
  };

  const handleFillSampleDialogue = () => {
    const sp1 = selectedProfile || profileKeys[0] || 'Nhân vật 1';
    const sp2 = profileKeys.find((k) => k !== sp1) || sp1;
    const sampleScript = `[${sp1}]: Hôm nay sóng yên biển lặng, chúng ta cùng bắt đầu câu chuyện nhé.\n[${sp2} | vui vẻ]: Tuyệt vời quá, âm lượng hai vai đã được cân bằng đồng đều chuẩn phòng thu!`;
    setScriptMode('dialogue');
    setText(sampleScript);
    requestAnimationFrame(() => {
      scriptTextareaRef.current?.focus();
    });
  };

  // Áp dụng kết quả bóc băng theo định dạng người dùng chọn (Từng dòng / Khớp .SRT CapCut / Gộp đoạn)
  const applyTranscriptFormat = useCallback((resultObj, fmt) => {
    if (!resultObj) return;
    if (fmt === 'srt') {
      setText(resultObj.srt_text || '');
      setScriptMode('srt');
    } else if (fmt === 'merged') {
      setText(resultObj.merged_text || '');
      setScriptMode('single');
    } else {
      setText(resultObj.lines_text || '');
      setScriptMode((resultObj.segment_count || 0) > 1 ? 'batch' : 'single');
    }
  }, []);

  const handleSelectTranscribeFormat = (nextFmt) => {
    setTranscribeFormat(nextFmt);
    if (transcribedResult) {
      applyTranscriptFormat(transcribedResult, nextFmt);
    }
  };

  // Tách lời thoại Tiếng Việt từng dòng hoặc kèm mốc giây .SRT từ file âm thanh/video có sẵn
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

  // Nhập trực tiếp file kịch bản `.SRT` (phụ đề video) hoặc `.TXT` (truyện / lời bình)
  const handleImportScriptFile = async (e) => {
    const chosen = e.target.files?.[0];
    e.target.value = '';
    if (!chosen) return;
    try {
      const content = (await chosen.text()).replace(/^\uFEFF/, '');
      if (!content.trim()) return;
      const isSrt =
        chosen.name.toLowerCase().endsWith('.srt') ||
        /\d{1,2}:\d{2}:\d{2}[,.]\d{1,3}\s*-->\s*\d{1,2}:\d{2}:\d{2}[,.]\d{1,3}/.test(content);
      setText(content);
      if (isSrt) {
        setScriptMode('srt');
      } else if (/^\s*\[[^[\]]+\]\s*[:：]/m.test(content)) {
        setScriptMode('dialogue');
      } else if (content.split(/\r?\n/).filter((l) => l.trim()).length > 1) {
        setScriptMode('batch');
      }
    } catch {
      alert('Không thể đọc nội dung tệp văn bản vừa chọn.');
    }
  };

  // Tự động chia kịch bản / chương truyện dài hàng nghìn chữ thành các đoạn ngắn vừa hơi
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
          setText(joined);
          const hasRoles = /^\s*\[[^[\]]+\]\s*[:：]/m.test(joined);
          setScriptMode(hasRoles ? 'dialogue' : 'batch');
        }
      }
    } catch {
      // ignore
    } finally {
      setIsSplittingStory(false);
    }
  };

  // Dừng / Hủy tức thì tiến trình đang chạy (giữ nguyên toàn bộ các câu đã tạo xong)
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
    formData.append('voice_fx', voiceFx);
    formData.append('dialogue_gap_sec', String(dialogueGapSec));
    formData.append('denoise', denoise ? 'true' : 'false');
    formData.append('seed', String(seedLocked ? seedValue : 0));
    formData.append('preset_id', presetId);
    formData.append('render_device', renderDevice);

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
      alert('Lỗi: ' + (err.message || 'Vui lòng kiểm tra cửa sổ máy chủ start.bat!'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRetrySingleItem = async (itemIndex) => {
    if (!currentJob?.job_id || isJobRunning) return;
    try {
      for (const k of Array.from(analyzedCacheRef.current.keys())) {
        if (k.includes(`/items/${itemIndex}/audio`) || k.includes('/master-audio')) {
          analyzedCacheRef.current.delete(k);
        }
      }
      const res = await apiFetch(`/api/jobs/${currentJob.job_id}/items/${itemIndex}/retry`, {
        method: 'POST',
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Không thể tạo lại câu này');
      }
      const { job } = await res.json();
      await hydrateFromJob(job);
    } catch (err) {
      alert('Lỗi tạo lại câu: ' + err.message);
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
      alert(err.message || 'Không thể mở lại phiên bản thu');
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
      alert(err.message || 'Lỗi xóa bản thu');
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
        {/* ==================== CỘT TRÁI (STICKY 1 TẦM MẮT): GIỌNG -> KỊCH BẢN -> TINH CHỈNH ==================== */}
        <div className="studio-left-panel">
          {/* BƯỚC 1: Chọn Giọng, Quản lý Kho Giọng & Thu Micro */}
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

          {/* BƯỚC 2: Soạn Kịch Bản (Gộp 1 file / Tách dòng / Hội thoại Đa Vai / Khớp Phụ đề .SRT) */}
          <div className={`studio-card ${isJobRunning ? 'generating-glow' : ''}`} style={{ padding: '0.98rem 1.1rem' }}>
            <div className="section-header" style={{ marginBottom: '0.58rem', flexWrap: 'wrap' }}>
              <div className="section-title">
                <span className="step-badge">2</span>
                {scriptMode === 'srt' ? (
                  <Film key="sr" size={15} color="#2dd4bf" />
                ) : scriptMode === 'dialogue' ? (
                  <Users key="dg" size={15} color="#2dd4bf" />
                ) : scriptMode === 'batch' ? (
                  <LayoutList key="bt" size={15} color="#38bdf8" />
                ) : (
                  <Mic key="mc" size={15} color="#38bdf8" />
                )}
                <span>Kịch bản & Tạo Giọng</span>
              </div>

              <div className="segmented-tabs">
                <button
                  type="button"
                  className={`segmented-btn ${scriptMode === 'single' ? 'active' : ''}`}
                  onClick={() => setScriptMode('single')}
                  title="Đọc toàn bộ nội dung thành 1 file âm thanh (tự động chia nhịp nếu truyện dài)"
                >
                  Gộp 1 file
                </button>
                <button
                  type="button"
                  className={`segmented-btn ${scriptMode === 'batch' ? 'active' : ''}`}
                  onClick={() => setScriptMode('batch')}
                  title="Mỗi dòng xuống hàng sẽ xuất ra 1 file âm thanh riêng biệt"
                >
                  Tách dòng
                </button>
                <button
                  type="button"
                  className={`segmented-btn ${scriptMode === 'dialogue' ? 'active' : ''}`}
                  onClick={() => setScriptMode('dialogue')}
                  title="Nhiều nhân vật đối thoại với nhau + tự ghép 1 file Master + xuất phụ đề .SRT"
                >
                  Đa Vai
                </button>
                <button
                  type="button"
                  className={`segmented-btn ${scriptMode === 'srt' ? 'active' : ''}`}
                  onClick={() => setScriptMode('srt')}
                  title="Nhập phụ đề .SRT để tự căn tốc độ đọc & ghép Master khớp đúng khung hình video"
                >
                  Khớp .SRT
                </button>
              </div>
            </div>

            {/* Thanh công cụ Tách lời từ Audio, Nhập file .SRT / .TXT & Tự tách đoạn truyện dài */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem', marginBottom: '0.52rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.38rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => setShowAudioTranscriber((v) => !v)}
                  disabled={isJobRunning}
                  className="btn-secondary"
                  style={{
                    padding: '0.26rem 0.64rem',
                    fontSize: '0.73rem',
                    background: showAudioTranscriber ? 'rgba(45, 212, 191, 0.18)' : 'rgba(14, 165, 233, 0.14)',
                    borderColor: showAudioTranscriber ? 'rgba(45, 212, 191, 0.55)' : 'rgba(56, 189, 248, 0.38)',
                    color: showAudioTranscriber ? '#99f6e4' : '#e0f2fe',
                  }}
                  title="Tách lời thoại từng dòng hoặc kèm mốc thời gian .SRT từ file âm thanh/video CapCut để đổi sang giọng mới"
                >
                  {isTranscribingAudio ? (
                    <Loader2 size={12} className="loader" color="#2dd4bf" />
                  ) : (
                    <Headphones size={12} color="#2dd4bf" />
                  )}
                  <span>{isTranscribingAudio ? 'Đang tách lời...' : 'Tách lời từ Audio'}</span>
                </button>

                <input
                  ref={transcribeAudioInputRef}
                  type="file"
                  accept=".wav,.mp3,.m4a,.ogg,.flac,.aac,.wma,.mp4,.mov,.mkv,.webm,audio/*,video/*"
                  style={{ display: 'none' }}
                  onChange={handleTranscribeAudioFile}
                />

                <button
                  type="button"
                  onClick={() => scriptFileInputRef.current?.click()}
                  disabled={isJobRunning}
                  className="btn-secondary"
                  style={{ padding: '0.26rem 0.62rem', fontSize: '0.73rem' }}
                  title="Tải file phụ đề .SRT (lồng tiếng khớp video) hoặc file văn bản .TXT"
                >
                  <Upload size={12} color="#38bdf8" />
                  <span>Nhập file .SRT / .TXT</span>
                </button>

                <input
                  ref={scriptFileInputRef}
                  type="file"
                  accept=".srt,.txt,.vtt"
                  style={{ display: 'none' }}
                  onChange={handleImportScriptFile}
                />

                {scriptMode !== 'srt' && text.length > 260 && (
                  <button
                    type="button"
                    onClick={handleAutoSplitLongStory}
                    disabled={isSplittingStory || isJobRunning}
                    className="btn-secondary"
                    style={{
                      padding: '0.26rem 0.62rem',
                      fontSize: '0.73rem',
                      borderColor: 'rgba(45, 212, 191, 0.38)',
                      color: '#99f6e4',
                    }}
                    title="Tự động ngắt kịch bản/chương truyện dài thành từng đoạn vừa hơi tự nhiên"
                  >
                    {isSplittingStory ? <Loader2 size={12} className="loader" /> : <Scissors size={12} color="#2dd4bf" />}
                    <span>Tự tách đoạn truyện dài</span>
                  </button>
                )}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.38rem', flexWrap: 'wrap' }}>
                {/* Bộ gõ Tiếng Việt tích hợp trực tiếp trong App (Telex / VNI / Tắt — phím tắt Alt + Z) */}
                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.28rem',
                    padding: '0.16rem 0.46rem',
                    borderRadius: '999px',
                    background:
                      vnImeMode !== 'off' ? 'rgba(16, 185, 129, 0.12)' : 'rgba(15, 23, 42, 0.72)',
                    border:
                      vnImeMode !== 'off'
                        ? '1px solid rgba(52, 211, 153, 0.42)'
                        : '1px solid rgba(148, 163, 184, 0.24)',
                  }}
                  title="Bộ gõ Tiếng Việt tích hợp sẵn trong ứng dụng (tự động chống xung đột với UniKey ngoài • Nhấn Alt + Z để đổi nhanh)"
                >
                  <Keyboard size={12} color={vnImeMode !== 'off' ? '#34d399' : '#94a3b8'} />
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
                      color: vnImeMode !== 'off' ? '#a7f3d0' : '#94a3b8',
                      fontSize: '0.71rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                      padding: 0,
                    }}
                  >
                    <option value="telex" style={{ background: '#09111b', color: '#e2e8f0' }}>
                      Gõ TV: Telex
                    </option>
                    <option value="vni" style={{ background: '#09111b', color: '#e2e8f0' }}>
                      Gõ TV: VNI
                    </option>
                    <option value="off" style={{ background: '#09111b', color: '#94a3b8' }}>
                      Gõ TV: Tắt
                    </option>
                  </select>
                </div>

                {scriptMode === 'srt' && srtCueCount > 0 && (
                  <span className="readonly-badge" style={{ textTransform: 'none', color: '#5eead4', borderColor: 'rgba(45, 212, 191, 0.4)' }}>
                    <Film size={11} />
                    <span>{srtCueCount} mốc phụ đề khớp Video</span>
                  </span>
                )}
              </div>
            </div>

            {/* Ngăn Tách Lời Thoại Từ File Âm Thanh / Video CapCut Để Đổi Giọng Mới */}
            {showAudioTranscriber && (
              <div
                className="sub-drawer"
                style={{
                  marginBottom: '0.58rem',
                  padding: '0.68rem 0.78rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.5rem',
                  borderColor: 'rgba(45, 212, 191, 0.34)',
                  background: 'rgba(7, 16, 29, 0.88)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '0.76rem', fontWeight: 600, color: '#99f6e4', display: 'inline-flex', alignItems: 'center', gap: '0.36rem' }}>
                    <Headphones size={13} color="#2dd4bf" />
                    <span>Bóc băng File Audio / Video sang Kịch bản để đổi giọng khác</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowAudioTranscriber(false)}
                    className="tag-pill"
                    style={{ padding: '0.12rem 0.38rem' }}
                    title="Thu gọn bảng tách lời"
                  >
                    <X size={12} />
                  </button>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.45rem', flexWrap: 'wrap' }}>
                  <div className="segmented-tabs" style={{ flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className={`segmented-btn ${transcribeFormat === 'lines' ? 'active' : ''}`}
                      onClick={() => handleSelectTranscribeFormat('lines')}
                      title="Xuất từng câu thoại ra từng dòng riêng biệt để sửa chữ và tạo lại hàng loạt"
                    >
                      Từng dòng thoại
                    </button>
                    <button
                      type="button"
                      className={`segmented-btn ${transcribeFormat === 'srt' ? 'active' : ''}`}
                      onClick={() => handleSelectTranscribeFormat('srt')}
                      title="Giữ nguyên mốc giây từng câu của file cũ — Tạo ra file Master khớp đúng timeline CapCut"
                    >
                      Khớp giây CapCut (.SRT)
                    </button>
                    <button
                      type="button"
                      className={`segmented-btn ${transcribeFormat === 'merged' ? 'active' : ''}`}
                      onClick={() => handleSelectTranscribeFormat('merged')}
                      title="Gộp toàn bộ lời nói thành 1 đoạn văn liền mạch"
                    >
                      Gộp 1 đoạn
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => transcribeAudioInputRef.current?.click()}
                    disabled={isTranscribingAudio || isJobRunning}
                    className="btn-secondary"
                    style={{
                      padding: '0.34rem 0.72rem',
                      fontSize: '0.74rem',
                      background: 'rgba(14, 165, 233, 0.22)',
                      borderColor: 'rgba(56, 189, 248, 0.5)',
                      color: '#f0f9ff',
                    }}
                  >
                    {isTranscribingAudio ? (
                      <>
                        <Loader2 size={13} className="loader" color="#38bdf8" />
                        <span>Đang nhận diện từng câu...</span>
                      </>
                    ) : (
                      <>
                        <Upload size={13} color="#38bdf8" />
                        <span>{transcribedResult ? 'Chọn file Audio khác' : 'Chọn file Audio / Video (.MP3, .WAV, .MP4...)'}</span>
                      </>
                    )}
                  </button>
                </div>

                {transcribedResult && !isTranscribingAudio && (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '0.45rem',
                      flexWrap: 'wrap',
                      padding: '0.38rem 0.58rem',
                      borderRadius: '7px',
                      background: 'rgba(16, 185, 129, 0.10)',
                      border: '1px solid rgba(52, 211, 153, 0.28)',
                      fontSize: '0.72rem',
                      color: '#a7f3d0',
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.32rem', minWidth: 0 }}>
                      <Check size={13} color="#34d399" style={{ flexShrink: 0 }} />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        Đã tách <strong>{transcribedResult.segment_count} câu thoại</strong> ({transcribedResult.duration_sec}s) từ{' '}
                        <em>{transcribedResult.source_filename}</em> — Sửa chữ nếu cần rồi chọn giọng mới ở Bước 1 & bấm Tạo Giọng!
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={handleDownloadExtractedSrt}
                      className="tag-pill"
                      style={{ fontSize: '0.68rem', padding: '0.14rem 0.48rem', whiteSpace: 'nowrap' }}
                      title="Lưu file phụ đề .SRT vừa tách về máy"
                    >
                      <Download size={11} color="#2dd4bf" style={{ marginRight: '3px', verticalAlign: 'middle' }} />
                      Lưu .SRT
                    </button>
                  </div>
                )}

                {transcribeError && (
                  <div style={{ fontSize: '0.73rem', color: '#fca5a5', lineHeight: 1.4 }}>
                    {transcribeError}
                  </div>
                )}
              </div>
            )}

            {/* Gợi ý thông minh khi người dùng dán nội dung .SRT hoặc nhiều dòng vào tab Gộp 1 file */}
            {scriptMode === 'single' && srtCueCount > 0 && (
              <div className="smart-mode-hint" onClick={() => setScriptMode('srt')}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.38rem' }}>
                  <Film size={13} color="#2dd4bf" style={{ flexShrink: 0 }} />
                  <span>Phát hiện <strong>{srtCueCount} mốc phụ đề .SRT</strong> — Chuyển sang chế độ Lồng tiếng Khớp Video?</span>
                </span>
                <span style={{ fontWeight: 600, color: '#5eead4', whiteSpace: 'nowrap' }}>Bật ngay &rarr;</span>
              </div>
            )}

            {scriptMode === 'single' && srtCueCount === 0 && scriptLinesCount > 1 && (
              <div
                className="smart-mode-hint"
                onClick={() => setScriptMode(hasDialogueSyntaxInText ? 'dialogue' : 'batch')}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.38rem' }}>
                  <Sparkles size={13} color="#2dd4bf" style={{ flexShrink: 0 }} />
                  <span>
                    {hasDialogueSyntaxInText ? (
                      <>Phát hiện kịch bản <strong>[Nhân vật]:</strong> — Chuyển sang <strong>Hội thoại Đa Vai</strong>?</>
                    ) : (
                      <>Phát hiện <strong>{scriptLinesCount} dòng</strong> — Chuyển sang tách {scriptLinesCount} file + phụ đề SRT?</>
                    )}
                  </span>
                </span>
                <span style={{ fontWeight: 600, color: '#5eead4', whiteSpace: 'nowrap' }}>Bật ngay &rarr;</span>
              </div>
            )}

            {/* Thanh Chèn Vai Thoại 1 Chạm khi bật chế độ Hội thoại Đa Nhân Vật */}
            {scriptMode === 'dialogue' && (
              <div className="role-inserter-bar">
                <select
                  value={activeRoleSpeaker}
                  onChange={(e) => setRoleSpeaker(e.target.value)}
                  className="control-select"
                  style={{ flex: '1 1 125px', height: '31px', fontSize: '0.76rem', padding: '0 0.5rem' }}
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
                  style={{ flex: '0 1 118px', height: '31px', fontSize: '0.76rem', padding: '0 0.45rem' }}
                  title="Chọn cảm xúc cho dòng thoại này"
                >
                  {EMOTION_OPTIONS.map((em) => (
                    <option key={em.id} value={em.id}>
                      {em.shortLabel}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={handleInsertDialogueRole}
                  className="btn-secondary"
                  style={{
                    height: '31px',
                    padding: '0 0.65rem',
                    fontSize: '0.74rem',
                    background: 'rgba(14, 165, 233, 0.22)',
                    borderColor: 'rgba(56, 189, 248, 0.48)',
                    color: '#f0f9ff',
                  }}
                  title="Chèn [Tên Nhân Vật | Cảm xúc]: vào đầu dòng kịch bản"
                >
                  <UserPlus size={13} color="#2dd4bf" />
                  <span>+ Chèn vai</span>
                </button>

                {!text.trim() && profileKeys.length > 0 && (
                  <button
                    type="button"
                    onClick={handleFillSampleDialogue}
                    className="tag-pill"
                    style={{ height: '31px', fontSize: '0.71rem' }}
                    title="Điền thử 2 dòng đối thoại mẫu từ kho giọng của bạn"
                  >
                    Mẫu thử
                  </button>
                )}
              </div>
            )}

            {/* Thanh bấm chèn nhanh hiệu ứng Cảm xúc / Sụt sịt / Ngắt nghỉ vào vị trí con trỏ */}
            <div className="acting-toolbar">
              {ACTING_TAGS.map((item) => (
                <button
                  key={item.tag}
                  type="button"
                  className={`acting-chip ${item.isPause ? 'pause-chip' : ''}`}
                  onClick={() => handleInsertActingTag(item.tag)}
                  title={item.tip}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <textarea
              ref={scriptTextareaRef}
              className="control-textarea"
              placeholder={
                scriptMode === 'srt'
                  ? 'Bấm "Nhập file .SRT / .TXT" ở trên hoặc dán nội dung phụ đề .SRT vào đây:\n1\n00:00:01,200 --> 00:00:04,000\nXin chào mọi người, hôm nay chúng ta cùng khám phá câu chuyện mới.\n\n2\n00:00:05,500 --> 00:00:08,200\nHệ thống sẽ tự căn tốc độ đọc & đặt đúng mốc giây của Video gốc!'
                  : scriptMode === 'dialogue'
                    ? 'Ví dụ kịch bản Hội thoại Đa Nhân Vật:\n[Lạc Long Quân | tức giận]: Quân giặc đâu, mau lui bước!\n[Âu Cơ | buồn trầm]: [thở dài] Thiếp xin nghe theo lời chàng...\n(Mỗi dòng tự đổi giọng nhân vật, tự ghép 1 file Master & xuất phụ đề .SRT)'
                    : scriptMode === 'batch'
                      ? 'Nhập mỗi câu thoại trên 1 dòng (xuất từng câu riêng + file Master tổng + phụ đề .SRT)...\nMẹo: Nhấn Ctrl + Enter để kết xuất ngay.'
                      : 'Nhập lời thoại hoặc dán cả chương truyện dài...\nMẹo: Truyện dài trên 360 ký tự sẽ tự động được chia đoạn an toàn & ghép Master hoàn chỉnh.'
              }
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                  e.preventDefault();
                  handleGenerate();
                }
              }}
              style={{ height: scriptMode !== 'single' ? '142px' : '110px' }}
            />

            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '0.4rem',
                fontSize: '0.72rem',
                color: 'var(--text-muted)',
                marginTop: '0.38rem',
                marginBottom: '0.68rem',
              }}
            >
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.6rem' }}>
                <span>
                  {text.length} ký tự {scriptMode !== 'single' ? `• ${scriptLinesCount} câu` : ''}
                </span>
                {text.length > 0 && !isJobRunning && (
                  <button
                    type="button"
                    onClick={() => setText('')}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: '#7dd3fc',
                      fontSize: '0.71rem',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.2rem',
                    }}
                  >
                    <X size={11} />
                    <span>Xóa chữ</span>
                  </button>
                )}
              </div>

              {scriptMode !== 'single' ? (
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.32rem' }}>
                  <span>Nghỉ giữa các câu:</span>
                  <select
                    value={dialogueGapSec}
                    onChange={(e) => setDialogueGapSec(parseFloat(e.target.value))}
                    style={{
                      background: 'rgba(8, 15, 26, 0.85)',
                      border: '1px solid rgba(56, 189, 248, 0.25)',
                      borderRadius: '5px',
                      color: '#e0f2fe',
                      fontSize: '0.7rem',
                      padding: '1px 4px',
                    }}
                  >
                    <option value={0.22}>Nhanh (0.22s)</option>
                    <option value={0.38}>Tự nhiên (0.38s)</option>
                    <option value={0.60}>Thong thả (0.6s)</option>
                    <option value={0.90}>Chậm sâu (0.9s)</option>
                  </select>
                </label>
              ) : (
                <span>
                  Phím tắt: <strong style={{ color: '#cbd5e1' }}>Ctrl + Enter</strong>
                </span>
              )}
            </div>

            {isJobRunning && currentJob && (
              <div className="job-progress-banner" style={{ marginBottom: '0.68rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', fontSize: '0.76rem' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', color: '#bae6fd', fontWeight: 600, minWidth: 0 }}>
                    <span className="mini-eq" style={{ color: '#38bdf8' }} aria-hidden="true">
                      <span />
                      <span />
                      <span />
                      <span />
                    </span>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {isCancelling
                        ? 'Đang dừng an toàn & lưu câu đã xong...'
                        : currentJob.total_items > 1
                          ? `Đang tạo câu ${currentJob.current_index || 1}/${currentJob.total_items}`
                          : `Đang tổng hợp "${currentJob.voice_label}"...`}
                    </span>
                  </span>
                  <span className="mono" style={{ color: '#7dd3fc', fontSize: '0.73rem', flexShrink: 0 }}>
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
                    height: '43px',
                    padding: '0 0.9rem',
                    justifyContent: 'center',
                    borderRadius: '10px',
                    background: 'rgba(239, 68, 68, 0.18)',
                    borderColor: 'rgba(248, 113, 113, 0.55)',
                    color: '#fecaca',
                  }}
                  title="Dừng ngay tiến trình đang chạy (vẫn giữ lại toàn bộ các câu đã tạo xong)"
                >
                  {isCancelling ? (
                    <Loader2 size={15} className="loader" />
                  ) : (
                    <StopCircle size={15} color="#f87171" />
                  )}
                  <span>{isCancelling ? 'Đang dừng...' : 'Dừng tạo'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleClearVoiceCache}
                  disabled={isClearingCache || isJobRunning}
                  className="btn-secondary"
                  style={{
                    height: '43px',
                    padding: '0 0.85rem',
                    justifyContent: 'center',
                    borderRadius: '10px',
                    borderColor: cacheClearedDone ? 'rgba(16, 185, 129, 0.48)' : 'rgba(56, 189, 248, 0.28)',
                    color: cacheClearedDone ? '#6ee7b7' : '#bae6fd',
                  }}
                  title="Làm sạch bộ nhớ đệm giọng nói trước khi tạo câu mới để không lẫn âm cũ"
                >
                  {isClearingCache ? (
                    <Loader2 key="cspin" size={15} className="loader" />
                  ) : cacheClearedDone ? (
                    <Check key="cok" size={15} color="#10b981" />
                  ) : (
                    <Trash2 key="cdel" size={15} color="#38bdf8" />
                  )}
                  <span>{cacheClearedDone ? 'Đã sạch' : 'Làm mới đệm'}</span>
                </button>
              )}

              <button
                type="button"
                className={`btn-generate ${isJobRunning ? 'is-generating' : ''}`}
                style={{ height: '43px' }}
                onClick={handleGenerate}
                disabled={
                  isJobRunning ||
                  !text.trim() ||
                  (!['dialogue', 'srt'].includes(scriptMode) && !isCreatingProfile && !selectedProfile) ||
                  (isCreatingProfile && (!file || !voiceConsent))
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
                  <PlayCircle key="go" size={18} />
                )}
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {isJobRunning
                    ? currentJob?.total_items > 1
                      ? `Đang xử lý (${currentJob.completed_items}/${currentJob.total_items})...`
                      : 'Đang tổng hợp sóng âm AI...'
                    : isCreatingProfile && file && !voiceConsent
                      ? 'Tích ô cam kết giọng mẫu ở Bước 1 để Tạo Giọng'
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

          {/* BƯỚC 3: Chế độ Chất lượng, Không gian giọng, -16 LUFS & Tinh chỉnh */}
          <TuningPanel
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
            voiceFx={voiceFx}
            setVoiceFx={setVoiceFx}
            denoise={denoise}
            setDenoise={setDenoise}
            seedLocked={seedLocked}
            setSeedLocked={setSeedLocked}
            seedValue={seedValue}
            setSeedValue={setSeedValue}
          />
        </div>

        {/* ==================== CỘT PHẢI: MASTER & DANH SÁCH CÂU -> BIỂU ĐỒ SÓNG/PHỔ ==================== */}
        <div className="studio-right-panel">
          {showBatchSection && (
            <div className={`studio-card ${isJobRunning ? 'generating-glow' : ''}`}>
              <div className="section-header" style={{ flexWrap: 'wrap', gap: '0.55rem' }}>
                <div className="section-title">
                  {isSrtJob ? (
                    <Film size={16} color="#2dd4bf" />
                  ) : isDialogueJob ? (
                    <Users size={16} color="#2dd4bf" />
                  ) : (
                    <LayoutList size={16} color="#38bdf8" />
                  )}
                  <span>
                    {isSrtJob
                      ? 'Bàn Dựng Lồng Tiếng Khớp Phụ Đề .SRT'
                      : isDialogueJob
                        ? 'Bàn Dựng Hội Thoại Đa Nhân Vật'
                        : 'Danh Sách Kết Quả Hàng Loạt'}{' '}
                    ({completedBatchCount}/{batchItemsView.length} câu
                    {currentJob?.status === 'cancelled' ? ' • Đã dừng' : ''})
                  </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem' }}>
                  {completedBatchCount > 1 && (
                    <button
                      type="button"
                      onClick={startOrStopBatchAutoPlay}
                      className="btn-secondary"
                      style={{
                        borderColor: autoPlayBatchIdx >= 0 ? 'rgba(45, 212, 191, 0.55)' : undefined,
                        color: autoPlayBatchIdx >= 0 ? '#5eead4' : '#e0f2fe',
                      }}
                      title="Phát lần lượt từng câu và tự chuyển biểu đồ Phổ theo từng câu"
                    >
                      {autoPlayBatchIdx >= 0 ? (
                        <>
                          <Square size={12} color="#2dd4bf" />
                          <span>Dừng duyệt</span>
                        </>
                      ) : (
                        <>
                          <Play size={12} color="#38bdf8" />
                          <span>Duyệt từng câu</span>
                        </>
                      )}
                    </button>
                  )}

                  {currentJob?.job_id && completedBatchCount > 0 && (
                    <>
                      <a
                        href={buildApiUrl(`/api/jobs/${currentJob.job_id}/srt`)}
                        className="btn-secondary"
                        style={{
                          borderColor: 'rgba(45, 212, 191, 0.42)',
                          color: '#99f6e4',
                        }}
                        title="Tải file phụ đề chuẩn .SRT khớp thời gian thực cho Premiere / CapCut"
                      >
                        <FileText size={13} color="#2dd4bf" />
                        <span>Phụ đề .SRT</span>
                      </a>

                      <a
                        href={buildApiUrl(`/api/jobs/${currentJob.job_id}/zip?format=wav`)}
                        className="btn-secondary"
                        style={{
                          background: 'rgba(14, 165, 233, 0.22)',
                          borderColor: 'rgba(56, 189, 248, 0.48)',
                          color: '#f0f9ff',
                        }}
                        title="Tải gói ZIP gồm File Master + Phụ đề .SRT + Toàn bộ file .WAV"
                      >
                        <DownloadCloud size={14} />
                        <span>ZIP (WAV)</span>
                      </a>

                      <a
                        href={buildApiUrl(`/api/jobs/${currentJob.job_id}/zip?format=mp3`)}
                        className="btn-secondary"
                        title="Tải gói ZIP gọn nhẹ gồm File Master .MP3 + Phụ đề .SRT + Toàn bộ file .MP3"
                      >
                        <DownloadCloud size={14} color="#2dd4bf" />
                        <span>ZIP (MP3)</span>
                      </a>
                    </>
                  )}
                </div>
              </div>

              {/* TRÌNH PHÁT FILE MASTER GHÉP TOÀN BỘ HỘI THOẠI */}
              {currentJob?.job_id && currentJob?.master_audio_url && completedBatchCount > 0 && (
                <div className="master-dialogue-banner">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.45rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', minWidth: 0 }}>
                      <span
                        className="readonly-badge"
                        style={{
                          background: 'rgba(45, 212, 191, 0.16)',
                          borderColor: 'rgba(45, 212, 191, 0.45)',
                          color: '#5eead4',
                        }}
                      >
                        MASTER FULL
                      </span>
                      <strong style={{ fontSize: '0.82rem', color: '#f0f9ff' }}>
                        File Ghép Hoàn Chỉnh ({currentJob.master_metrics?.duration_sec || 0}s
                        {typeof currentJob.master_metrics?.lufs_integrated === 'number'
                          ? ` • ${currentJob.master_metrics.lufs_integrated} LUFS`
                          : ''})
                      </strong>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                      {masterInspect && (
                        <button
                          type="button"
                          onClick={() => {
                            setAutoPlayBatchIdx(-1);
                            setClonedInspect(masterInspect);
                            setPlayProgress(0);
                            setActiveTab('cloned');
                          }}
                          className="btn-secondary"
                          style={{
                            padding: '0.22rem 0.55rem',
                            fontSize: '0.71rem',
                            borderColor:
                              clonedInspect?.sourceKey === masterInspect.sourceKey
                                ? 'rgba(45, 212, 191, 0.55)'
                                : undefined,
                            color:
                              clonedInspect?.sourceKey === masterInspect.sourceKey
                                ? '#5eead4'
                                : undefined,
                          }}
                        >
                          <BarChart2 size={12} color="#2dd4bf" />
                          <span>Phổ Master</span>
                        </button>
                      )}

                      <a
                        href={buildApiUrl(
                          `/api/jobs/${currentJob.job_id}/master-audio?format=wav&download=true`
                        )}
                        className="btn-secondary"
                        style={{ padding: '0.22rem 0.55rem', fontSize: '0.71rem' }}
                        title="Tải 1 file Master .WAV ghép toàn bộ hội thoại"
                      >
                        <Download size={12} />
                        <span>Master WAV</span>
                      </a>

                      <a
                        href={buildApiUrl(
                          `/api/jobs/${currentJob.job_id}/master-audio?format=mp3&download=true`
                        )}
                        className="btn-secondary"
                        style={{ padding: '0.22rem 0.55rem', fontSize: '0.71rem' }}
                        title="Tải 1 file Master .MP3 ghép toàn bộ hội thoại"
                      >
                        <Download size={12} color="#2dd4bf" />
                        <span>Master MP3</span>
                      </a>
                    </div>
                  </div>

                  <OceanAudioPlayer
                    src={masterInspect?.url || buildApiUrl(currentJob.master_audio_url)}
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

              <div className="batch-scroll-list">
                {batchItemsView.map((item, idx) => (
                  <BatchResultCard
                    key={idx}
                    jobId={currentJob?.job_id}
                    index={idx}
                    item={item}
                    showSpeakerBadge={Boolean(isDialogueJob)}
                    isSelected={activeTab === 'cloned' && clonedInspect?.sourceKey === item.sourceKey}
                    playTrigger={autoPlayBatchIdx === idx ? playSeqTick : 0}
                    isJobBusy={isJobRunning}
                    onRetrySingle={handleRetrySingleItem}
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
                    }}
                  />
                ))}
              </div>
            </div>
          )}

          {/* 2. Trạm Phát Chi Tiết & Giám Sát Sóng Âm, Phổ Tần Số, Thông Số Kỹ Thuật */}
          <div className={`studio-card ${(isJobRunning && activeTab === 'cloned' && !showBatchSection) || isLoadingRef ? 'generating-glow' : ''}`}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '0.6rem',
                marginBottom: chartsCollapsed && currentDisplay ? '0.4rem' : '0.85rem',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', minWidth: 0 }}>
                <Waves size={17} color="#38bdf8" style={{ flexShrink: 0 }} />
                <span style={{ fontWeight: 600, fontSize: '0.9rem' }}>
                  {showBatchSection
                    ? 'Phân Tích Sóng Âm & Phổ Tần Số Bản Đang Chọn'
                    : 'Trình Phát Kết Quả & Phân Tích Sóng Âm, Phổ Tần Số'}
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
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

                {currentDisplay && (
                  <button
                    type="button"
                    onClick={() => setChartsCollapsed((v) => !v)}
                    className="btn-secondary"
                    style={{ padding: '0.32rem 0.58rem', fontSize: '0.73rem' }}
                    title="Thu gọn hoặc mở rộng phần đồ thị Sóng & Phổ bên dưới"
                  >
                    {chartsCollapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
                    <span>{chartsCollapsed ? 'Mở đồ thị' : 'Thu gọn'}</span>
                  </button>
                )}
              </div>
            </div>

            {isJobRunning && activeTab === 'cloned' && currentDisplay && !showBatchSection && (
              <div
                className="job-progress-banner"
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: '0.8rem',
                  padding: '0.52rem 0.85rem',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.78rem', color: '#e0f2fe', fontWeight: 600 }}>
                  <span className="mini-eq" style={{ color: '#2dd4bf' }} aria-hidden="true">
                    <span />
                    <span />
                    <span />
                    <span />
                  </span>
                  <span>Đang kết xuất bản thu AI mới trên máy chủ...</span>
                </span>
                <span className="mono" style={{ fontSize: '0.74rem', color: '#7dd3fc' }}>
                  {Math.max(10, progressPercent)}%
                </span>
              </div>
            )}

            {activeTab === 'reference' && isLoadingRef ? (
              <div className="fade-in-result" style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                <div className="skeleton-shimmer" style={{ height: '72px' }} />
                <div className="skeleton-shimmer" style={{ height: '160px' }} />
                <div className="skeleton-shimmer" style={{ height: '180px' }} />
              </div>
            ) : currentDisplay ? (
              <div key={currentDisplay.url} className="fade-in-result" style={{ display: 'flex', flexDirection: 'column', gap: '0.82rem' }}>
                {(!showBatchSection || activeTab === 'reference') && (
                  <div
                    style={{
                      background: 'rgba(8, 15, 26, 0.82)',
                      border: '1px solid var(--border-light)',
                      borderRadius: '11px',
                      padding: '0.72rem 0.9rem',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.55rem',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.6rem' }}>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <span style={{ fontSize: '0.84rem', fontWeight: 600, color: '#e0f2fe', display: 'block' }}>
                          {currentDisplay.label}
                        </span>
                        {currentDisplay.textLine && (
                          <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)', display: 'block', marginTop: '0.12rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            "{currentDisplay.textLine}"
                          </span>
                        )}
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.38rem', flexWrap: 'wrap' }}>
                        <a
                          href={
                            activeTab === 'cloned' && currentDisplay.jobId
                              ? buildApiUrl(`/api/jobs/${currentDisplay.jobId}/items/0/audio?format=wav&download=true`)
                              : currentDisplay.url
                          }
                          download={`${(currentDisplay.label || 'ChaoStudio').replace(/[^a-z0-9]/gi, '_')}.wav`}
                          className="btn-secondary"
                          style={{
                            padding: '0.32rem 0.72rem',
                            fontSize: '0.75rem',
                            background: 'rgba(14, 165, 233, 0.18)',
                            borderColor: 'rgba(56, 189, 248, 0.42)',
                            color: '#f0f9ff',
                          }}
                        >
                          <Download size={13} />
                          <span>Tải WAV</span>
                        </a>

                        {activeTab === 'cloned' && currentDisplay.jobId && (
                          <>
                            <a
                              href={buildApiUrl(
                                `/api/jobs/${currentDisplay.jobId}/items/0/audio?format=mp3&download=true`
                              )}
                              className="btn-secondary"
                              style={{ padding: '0.32rem 0.72rem', fontSize: '0.75rem' }}
                              title="Tải định dạng .MP3 gọn nhẹ gửi Zalo/Web"
                            >
                              <Download size={13} color="#2dd4bf" />
                              <span>Tải MP3</span>
                            </a>

                            <a
                              href={buildApiUrl(`/api/jobs/${currentDisplay.jobId}/srt`)}
                              className="btn-secondary"
                              style={{ padding: '0.32rem 0.62rem', fontSize: '0.75rem' }}
                              title="Tải phụ đề .SRT"
                            >
                              <FileText size={13} color="#7dd3fc" />
                              <span>.SRT</span>
                            </a>
                          </>
                        )}
                      </div>
                    </div>

                    <OceanAudioPlayer
                      src={currentDisplay.url}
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
                      padding: '0.45rem 0.75rem',
                      borderRadius: '8px',
                      background: 'rgba(14, 165, 233, 0.08)',
                      border: '1px solid rgba(56, 189, 248, 0.22)',
                      fontSize: '0.78rem',
                    }}
                  >
                    <span style={{ color: '#bae6fd', fontWeight: 600 }}>{currentDisplay.label}:</span>
                    <span style={{ color: 'var(--text-secondary)', flex: 1, minWidth: '160px' }}>
                      "{currentDisplay.textLine}"
                    </span>
                  </div>
                )}

                {!chartsCollapsed && (
                  <>
                    <AudioVisualizer
                      analysisData={currentDisplay.analysis}
                      playProgress={playProgress}
                    />

                    <AcousticMetricsGrid metrics={currentDisplay.analysis?.metrics} />
                  </>
                )}
              </div>
            ) : (
              <div
                style={{
                  minHeight: showBatchSection ? '260px' : '430px',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  textAlign: 'center',
                  padding: '1.75rem 1.25rem',
                  borderRadius: '11px',
                  border: '1px dashed rgba(125, 211, 252, 0.24)',
                  background: 'rgba(8, 15, 26, 0.52)',
                  gap: '0.75rem',
                }}
              >
                {isJobRunning ? (
                  <div className="synth-stage">
                    <div className="sonar-orb">
                      <Radio size={28} color="#7dd3fc" />
                    </div>

                    <div className="synth-wave-bars" aria-hidden="true">
                      {Array.from({ length: 12 }).map((_, i) => (
                        <span key={i} className="synth-wave-bar" />
                      ))}
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', alignItems: 'center' }}>
                      <h3 style={{ fontSize: '1rem', fontWeight: 600, color: '#e0f2fe' }}>
                        Đang tổng hợp sóng âm & sắc thái giọng AI...
                      </h3>
                      <p style={{ fontSize: '0.81rem', color: 'var(--text-muted)', maxWidth: '410px', lineHeight: 1.55 }}>
                        Biểu đồ Dạng sóng, Phổ FFT, Độ lớn -16 LUFS và phụ đề .SRT sẽ sẵn sàng ngay khi hoàn tất.
                      </p>
                    </div>
                  </div>
                ) : (
                  <>
                    <Waves size={42} color="rgba(56, 189, 248, 0.55)" />
                    <h3 style={{ fontSize: '0.98rem', fontWeight: 600, color: '#e2e8f0' }}>
                      Sẵn sàng thu âm, lồng tiếng đa vai & phân tích giọng nói AI
                    </h3>
                    <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', maxWidth: '435px', lineHeight: 1.55 }}>
                      Nhập kịch bản đơn hoặc bật tab <strong>Đa Vai</strong> ở Bước 2 để dựng hội thoại nhiều nhân vật kèm phụ đề <strong>.SRT</strong>, hoặc mở <strong>Lịch sử</strong> góc trên để nghe lại 20 bản thu gần nhất.
                    </p>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
