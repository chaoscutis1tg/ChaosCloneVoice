/**
 * ============================================================================
 * MODULE: pages/VoiceStudio.jsx (Phòng Thu Giọng AI 2 Cột & Đồng Bộ Tiến Trình Ngầm)
 * ĐÂY LÀ MODULE GÌ:
 *   Trang làm việc trung tâm của ứng dụng với 2 tính năng cốt lõi:
 *   1. Chạy ngầm bền vững (`/api/jobs`): Khi người dùng bấm tạo giọng rồi chuyển tab,
 *      tải lại trang (F5) hoặc tắt hẳn trình duyệt, máy chủ vẫn tiếp tục tạo cho tới
 *      khi xong 100%. Ngay khi mở lại trang, toàn bộ tiến trình và biểu đồ Sóng/Phổ
 *      của kết quả được tự động khôi phục nguyên vẹn.
 *   2. Bố cục 2 cột ổn định tông Xanh Biển Nhẹ, hiển thị trực quan Sóng âm, Phổ FFT,
 *      Ảnh phổ nhiệt và trọn bộ thông số kỹ thuật âm học.
 * ============================================================================
 */

import { useState, useRef, useEffect, useCallback } from 'react';
import {
  Mic,
  LayoutList,
  Loader2,
  PlayCircle,
  Play,
  Square,
  Download,
  DownloadCloud,
  Waves,
  Headphones,
  Radio,
  Trash2,
  Check,
  ChevronDown,
  ChevronUp,
  Sparkles,
  X,
} from 'lucide-react';

import { apiFetch, buildApiUrl, decodeMetricsHeader, loadStudioPreferences } from '../services/api';
import { analyzeAudioBlobForCharts } from '../utils/audioMetrics';
import StudioHeader from '../components/StudioHeader';
import VoiceSelector from '../components/VoiceSelector';
import TuningPanel from '../components/TuningPanel';
import AudioVisualizer from '../components/AudioVisualizer';
import AcousticMetricsGrid from '../components/AcousticMetricsGrid';
import BatchResultCard from '../components/BatchResultCard';
import OceanAudioPlayer from '../components/OceanAudioPlayer';

const LAST_JOB_STORAGE_KEY = 'chaos_active_job_id';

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
  natural: { temperature: 0.42, guidanceScale: 2.15, numSteps: 0, classTemperature: 0.08 },
  similarity: { temperature: 0.30, guidanceScale: 2.65, numSteps: 44, classTemperature: 0.05 },
  studio: { temperature: 0.36, guidanceScale: 2.35, numSteps: 56, classTemperature: 0.07 },
};

export default function VoiceStudio() {
  const initialPrefs = loadStudioPreferences();
  const basePresetCfg = PRESET_CONFIG_MAP[initialPrefs.defaultPreset] || PRESET_CONFIG_MAP.natural;

  // Cấu hình thiết bị & chế độ kịch bản (khởi tạo từ Cấu hình chung)
  const [renderDevice, setRenderDevice] = useState(initialPrefs.defaultDevice || 'auto');
  const [isBatch, setIsBatch] = useState(false);

  // Hồ sơ nhân vật
  const [profiles, setProfiles] = useState({});
  const [selectedProfile, setSelectedProfile] = useState('');
  const [selectedEmotion, setSelectedEmotion] = useState('normal');

  // Tạo mới hồ sơ nhân vật
  const [isCreatingProfile, setIsCreatingProfile] = useState(false);
  const [newProfileName, setNewProfileName] = useState('');
  const [newProfileEmotion, setNewProfileEmotion] = useState('normal');
  const [newProfileTranscript, setNewProfileTranscript] = useState('');
  const [file, setFile] = useState(null);
  const [isSavingSample, setIsSavingSample] = useState(false);

  // Tham số tinh chỉnh giọng, Preset chống Robot & khớp màu âm mẫu
  const [presetId, setPresetId] = useState(initialPrefs.defaultPreset || 'natural');
  const [speed, setSpeed] = useState(initialPrefs.defaultSpeed ?? 1.0);
  const [temperature, setTemperature] = useState(basePresetCfg.temperature);
  const [guidanceScale, setGuidanceScale] = useState(basePresetCfg.guidanceScale);
  const [numSteps, setNumSteps] = useState(basePresetCfg.numSteps);
  const [classTemperature, setClassTemperature] = useState(basePresetCfg.classTemperature);
  const [timbreMatch, setTimbreMatch] = useState(initialPrefs.timbreMatch ?? true);
  const [normalizeNumbers, setNormalizeNumbers] = useState(initialPrefs.normalizeNumbers ?? true);
  const [denoise, setDenoise] = useState(initialPrefs.denoise ?? true);
  const [seedLocked, setSeedLocked] = useState(initialPrefs.seedLocked ?? true);
  const [seedValue, setSeedValue] = useState(initialPrefs.defaultSeed ?? 42);
  const autoPlaySingleRef = useRef(initialPrefs.autoPlaySingle ?? true);

  // Kịch bản & Tiến trình chạy ngầm bền vững
  const [text, setText] = useState('');
  const scriptTextareaRef = useRef(null);
  const [currentJob, setCurrentJob] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Dữ liệu hiển thị trên Trạm Giám Sát Âm Học cột phải
  const [activeTab, setActiveTab] = useState('cloned'); // 'cloned' | 'reference'
  const [clonedInspect, setClonedInspect] = useState(null);
  const [referenceInspect, setReferenceInspect] = useState(null);
  const [isLoadingRef, setIsLoadingRef] = useState(false);
  const [batchItemsView, setBatchItemsView] = useState([]);
  const [playProgress, setPlayProgress] = useState(0);
  const [chartsCollapsed, setChartsCollapsed] = useState(false);
  const [autoPlayBatchIdx, setAutoPlayBatchIdx] = useState(-1);
  const [playSeqTick, setPlaySeqTick] = useState(0);

  // Bộ nhớ đệm tránh tải/giải mã lại các file WAV đã phân tích trong phiên
  const analyzedCacheRef = useRef(new Map());
  const userInitiatedJobIdRef = useRef(null);
  const restoredFormOnceRef = useRef(false);

  const [serverStatus, setServerStatus] = useState({
    connected: false,
    ready: false,
    loading: true,
    active_device: '',
    lan_urls: [],
    gpu_warning: '',
    cached_prompts: 0,
  });
  const [isClearingCache, setIsClearingCache] = useState(false);
  const [cacheClearedDone, setCacheClearedDone] = useState(false);

  // Tải & phân tích Sóng/Phổ 1 lần duy nhất cho mỗi đường dẫn âm thanh kết quả
  const loadItemAnalysisOnce = useCallback(async (audioUrl, fallbackMetrics) => {
    if (!audioUrl) return null;
    if (analyzedCacheRef.current.has(audioUrl)) {
      return analyzedCacheRef.current.get(audioUrl);
    }

    const promise = (async () => {
      const res = await apiFetch(audioUrl);
      if (!res.ok) throw new Error('Không tải được file âm thanh kết quả');
      const hdrMetrics = decodeMetricsHeader(res) || fallbackMetrics;
      const blob = await res.blob();
      const analysis = await analyzeAudioBlobForCharts(blob, hdrMetrics);
      return { blobUrl: URL.createObjectURL(blob), analysis };
    })();

    analyzedCacheRef.current.set(audioUrl, promise);
    try {
      return await promise;
    } catch (err) {
      analyzedCacheRef.current.delete(audioUrl);
      throw err;
    }
  }, []);

  // Hàm khôi phục tham số biểu mẫu lần đầu mở trang (tách riêng giúp React Compiler tối ưu hóa)
  const restoreParamsOnce = useCallback((params) => {
    if (!params) return;
    if (params.raw_text) setText(params.raw_text);
    setIsBatch(Boolean(params.is_batch));
    if (params.sample_name) setSelectedProfile(params.sample_name);
    if (params.emotion) setSelectedEmotion(params.emotion);
    if (typeof params.speed === 'number') setSpeed(params.speed);
    if (typeof params.temperature === 'number') setTemperature(params.temperature);
    if (typeof params.guidance_scale === 'number') setGuidanceScale(params.guidance_scale);
    if (typeof params.num_steps === 'number') setNumSteps(params.num_steps);
    if (typeof params.class_temperature === 'number') setClassTemperature(params.class_temperature);
    if (typeof params.timbre_match === 'boolean') setTimbreMatch(params.timbre_match);
    if (typeof params.normalize_numbers === 'boolean') setNormalizeNumbers(params.normalize_numbers);
    if (typeof params.denoise === 'boolean') setDenoise(params.denoise);
    if (typeof params.seed === 'number') {
      setSeedLocked(params.seed > 0);
      if (params.seed > 0) setSeedValue(params.seed);
    }
    if (params.preset_id) setPresetId(params.preset_id);
    if (params.render_device) setRenderDevice(params.render_device);
  }, []);

  // Đồng bộ dữ liệu từ một Job của Backend lên Giao diện (cho cả đang chạy & đã xong)
  const hydrateFromJob = useCallback(
    async (job) => {
      if (!job) return;
      setCurrentJob(job);
      try {
        localStorage.setItem(LAST_JOB_STORAGE_KEY, job.job_id);
      } catch {
        // ignore
      }

      if (!restoredFormOnceRef.current && job.params) {
        restoredFormOnceRef.current = true;
        restoreParamsOnce(job.params);
      }

      const voiceLabel = job.voice_label || job.params?.sample_name || 'Giọng AI';

      if (job.mode === 'single') {
        const firstItem = job.items?.[0];
        if (firstItem?.status === 'completed' && firstItem.audio_url) {
          try {
            const decoded = await loadItemAnalysisOnce(firstItem.audio_url, firstItem.metrics);
            if (decoded) {
              setClonedInspect({
                url: decoded.blobUrl,
                sourceKey: firstItem.audio_url,
                label: `Giọng Clone: ${voiceLabel}`,
                textLine: firstItem.line,
                analysis: decoded.analysis,
                autoPlay: Boolean(autoPlaySingleRef.current && userInitiatedJobIdRef.current === job.job_id),
              });
              setActiveTab('cloned');
            }
          } catch {
            // Sẽ thử lại ở chu kỳ kế tiếp nếu mạng LAN chập chờn
          }
        }
      } else {
        // Chế độ Hàng loạt (Batch): Giải mã các câu đã hoàn thành và giữ trạng thái câu đang chạy
        const enriched = await Promise.all(
          (job.items || []).map(async (it) => {
            if (it.status === 'completed' && it.audio_url) {
              try {
                const decoded = await loadItemAnalysisOnce(it.audio_url, it.metrics);
                return {
                  ...it,
                  url: decoded.blobUrl,
                  sourceKey: it.audio_url,
                  analysis: decoded.analysis,
                  label: `Câu #${it.index + 1} • ${voiceLabel}`,
                };
              } catch {
                return { ...it, url: it.audio_url, label: `Câu #${it.index + 1} • ${voiceLabel}` };
              }
            }
            return { ...it, url: null, label: `Câu #${it.index + 1} • ${voiceLabel}` };
          })
        );

        setBatchItemsView(enriched);

        // Nếu chưa có câu nào đang chiếu trên đồ thị lớn, tự động chiếu câu hoàn tất mới nhất
        const completedOnes = enriched.filter((x) => x.status === 'completed' && x.analysis);
        if (completedOnes.length > 0) {
          const newest = completedOnes[completedOnes.length - 1];
          setClonedInspect((prev) => {
            if (prev && prev.jobId === job.job_id && !userInitiatedJobIdRef.current) {
              return prev;
            }
            return {
              jobId: job.job_id,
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
      setActiveTab,
      setCurrentJob,
      setBatchItemsView,
    ]
  );

  // Khởi tạo: Đồng bộ Hồ sơ nhân vật, Trạng thái máy chủ & Khôi phục Job chạy ngầm gần nhất
  const fetchProfiles = useCallback(async () => {
    try {
      const res = await apiFetch('/api/profiles');
      if (!res.ok) return false;
      const data = await res.json();
      if (data.profiles) {
        setProfiles(data.profiles);
        const keys = Object.keys(data.profiles);
        setSelectedProfile((prev) => (prev && data.profiles[prev] ? prev : keys[0] || ''));
        return true;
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
        active_device: data.active_device || 'cpu',
        lan_urls: Array.isArray(data.lan_urls) ? data.lan_urls : [],
        gpu_warning: data.gpu_warning || '',
        cached_prompts: data.cached_prompts || 0,
      });
      return Boolean(data.ready);
    } catch {
      setServerStatus((prev) => ({ ...prev, connected: false, ready: false }));
      return false;
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    let retryTimer = null;

    const initStudio = async () => {
      const [ready, hasProfiles] = await Promise.all([fetchStatus(), fetchProfiles()]);

      // Khôi phục tiến trình đang chạy ngầm hoặc vừa hoàn tất khi người dùng quay lại trang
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
  }, [fetchProfiles, fetchStatus, hydrateFromJob]);

  // Vòng lặp theo dõi (Polling) khi có Job đang chạy ngầm trên máy chủ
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
          if (job.status === 'failed' && job.error) {
            alert('Lỗi tạo giọng: ' + job.error);
          }
        }
      } catch {
        // Giữ nguyên trạng thái đợi mạng hồi phục, server vẫn đang chạy ngầm
      }
    };

    const intervalId = setInterval(pollJob, 1200);
    return () => {
      stopped = true;
      clearInterval(intervalId);
    };
  }, [activeJobId, hydrateFromJob]);

  // Xem Sóng âm & Phổ của Giọng Mẫu Tham Chiếu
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

      setReferenceInspect((prev) => {
        if (prev?.url) URL.revokeObjectURL(prev.url);
        return {
          url: URL.createObjectURL(blob),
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

  // Áp dụng nhanh 1 trong 3 Chế độ Preset thông minh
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

  // Lưu nhân vật mới kèm lời mẫu gốc (nếu có)
  const handleSaveNewProfile = async () => {
    if (!file || !newProfileName.trim()) {
      alert('Vui lòng chọn file ghi âm và nhập tên nhân vật!');
      return;
    }
    setIsSavingSample(true);
    const formData = new FormData();
    formData.append('name', newProfileName.trim());
    formData.append('emotion', newProfileEmotion);
    if (newProfileTranscript.trim()) {
      formData.append('ref_transcript', newProfileTranscript.trim());
    }
    formData.append('file', file);

    try {
      const res = await apiFetch('/api/profiles', { method: 'POST', body: formData });
      if (res.ok) {
        await fetchProfiles();
        setSelectedProfile(newProfileName.trim());
        setSelectedEmotion(newProfileEmotion);
        setIsCreatingProfile(false);
        setFile(null);
        setNewProfileTranscript('');
        alert('Đã chuẩn hóa WAV 24kHz và lưu nhân vật vào Kho Giọng!');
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

  // Xóa sạch toàn bộ Cache đặc trưng giọng (RAM/Đĩa/GPU) & kết quả âm thanh cũ tránh lẫn âm
  const handleClearVoiceCache = async () => {
    if (isClearingCache) return;
    setIsClearingCache(true);
    try {
      const res = await apiFetch('/api/cache/clear', { method: 'POST' });
      if (!res.ok) throw new Error('Không thể xóa cache trên máy chủ');

      // Giải phóng toàn bộ Blob âm thanh cũ trên trình duyệt
      if (clonedInspect?.url) URL.revokeObjectURL(clonedInspect.url);
      batchItemsView.forEach((it) => {
        if (it?.url && it.url.startsWith('blob:')) URL.revokeObjectURL(it.url);
      });
      analyzedCacheRef.current.clear();

      if (!activeJobId) {
        setCurrentJob(null);
        setClonedInspect(null);
        setBatchItemsView([]);
        setPlayProgress(0);
        try {
          localStorage.removeItem(LAST_JOB_STORAGE_KEY);
        } catch {
          // ignore
        }
      }

      await fetchStatus();
      setCacheClearedDone(true);
      setTimeout(() => setCacheClearedDone(false), 2500);
    } catch (err) {
      alert('Lỗi khi xóa Cache: ' + err.message);
    } finally {
      setIsClearingCache(false);
    }
  };

  // Chèn nhanh thẻ diễn xuất / ngắt nghỉ vào đúng vị trí con trỏ trong ô kịch bản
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

  // Gửi yêu cầu Tạo Giọng Chạy Ngầm Bền Vững (`POST /api/jobs`)
  const handleGenerate = async () => {
    if (!text.trim() || (!isCreatingProfile && !selectedProfile) || (isCreatingProfile && !file)) return;
    setIsSubmitting(true);
    setPlayProgress(0);
    restoredFormOnceRef.current = true;

    const formData = new FormData();
    formData.append('text', text);
    formData.append('is_batch', isBatch ? 'true' : 'false');
    formData.append('speed', String(speed));
    formData.append('temperature', String(temperature));
    formData.append('guidance_scale', String(guidanceScale));
    formData.append('num_steps', String(numSteps));
    formData.append('class_temperature', String(classTemperature));
    formData.append('timbre_match', timbreMatch ? 'true' : 'false');
    formData.append('normalize_numbers', normalizeNumbers ? 'true' : 'false');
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
    } else {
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
      if (isBatch) {
        setBatchItemsView(job.items || []);
      }
      setActiveTab('cloned');
      await hydrateFromJob(job);
    } catch (err) {
      alert('Lỗi: ' + (err.message || 'Vui lòng kiểm tra cửa sổ máy chủ start.bat!'));
    } finally {
      setIsSubmitting(false);
    }
  };

  // Tạo lại riêng 1 câu lẻ trong danh sách Hàng loạt mà giữ nguyên các câu còn lại
  const handleRetrySingleItem = async (itemIndex) => {
    if (!currentJob?.job_id || isJobRunning) return;
    try {
      // Xóa cache giải mã cũ của câu này để tải lại WAV mới sau khi tạo xong
      for (const k of Array.from(analyzedCacheRef.current.keys())) {
        if (k.includes(`/items/${itemIndex}/audio`)) {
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

  // Nghe duyệt liền mạch toàn bộ các câu đã hoàn tất trong Hàng loạt (1 -> N)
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
  const showBatchSection = (isBatch || currentJob?.mode === 'batch') && batchItemsView.length > 0;
  const completedBatchCount = batchItemsView.filter((x) => x.status === 'completed').length;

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
      />

      <div className="studio-grid">
        {/* ==================== CỘT TRÁI (STICKY 1 TẦM MẮT): GIỌNG -> KỊCH BẢN -> TINH CHỈNH ==================== */}
        <div className="studio-left-panel">
          {/* BƯỚC 1: Chọn Giọng & Sắc Thái */}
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
            newProfileTranscript={newProfileTranscript}
            setNewProfileTranscript={setNewProfileTranscript}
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
            connected={serverStatus.connected}
          />

          {/* BƯỚC 2: Soạn Kịch Bản & Bấm Tạo Ngay (Đặt ngay trung tâm tầm mắt, không cần cuộn) */}
          <div className={`studio-card ${isJobRunning ? 'generating-glow' : ''}`} style={{ padding: '0.98rem 1.1rem' }}>
            <div className="section-header" style={{ marginBottom: '0.65rem' }}>
              <div className="section-title">
                <span className="step-badge">2</span>
                {isBatch ? (
                  <LayoutList key="bt" size={15} color="#38bdf8" />
                ) : (
                  <Mic key="mc" size={15} color="#38bdf8" />
                )}
                <span>Kịch bản & Tạo Giọng</span>
              </div>

              <div className="segmented-tabs">
                <button
                  type="button"
                  className={`segmented-btn ${!isBatch ? 'active' : ''}`}
                  onClick={() => setIsBatch(false)}
                  title="Đọc toàn bộ nội dung thành 1 file âm thanh duy nhất"
                >
                  Gộp 1 file
                </button>
                <button
                  type="button"
                  className={`segmented-btn ${isBatch ? 'active' : ''}`}
                  onClick={() => setIsBatch(true)}
                  title="Mỗi dòng xuống hàng sẽ xuất ra 1 file âm thanh riêng biệt"
                >
                  Tách dòng ({scriptLinesCount})
                </button>
              </div>
            </div>

            {/* Gợi ý thông minh khi người dùng nhập nhiều dòng mà đang để chế độ Gộp 1 file */}
            {!isBatch && scriptLinesCount > 1 && (
              <div
                className="smart-mode-hint"
                onClick={() => setIsBatch(true)}
                title="Nhấn để chuyển sang chế độ xuất từng dòng thành từng file riêng"
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.38rem' }}>
                  <Sparkles size={13} color="#2dd4bf" style={{ flexShrink: 0 }} />
                  <span>Phát hiện <strong>{scriptLinesCount} dòng</strong> — Chuyển sang xuất {scriptLinesCount} file riêng?</span>
                </span>
                <span style={{ fontWeight: 600, color: '#5eead4', whiteSpace: 'nowrap' }}>Bật ngay &rarr;</span>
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
                isBatch
                  ? 'Nhập mỗi câu thoại trên 1 dòng (mỗi dòng sẽ xuất thành 1 file WAV riêng)...\nMẹo: Nhấn Ctrl + Enter để bắt đầu kết xuất ngay.'
                  : 'Nhập lời thoại Tiếng Việt cần nhân vật thể hiện...\nMẹo: Bấm các nút phía trên để chèn [sụt sịt], [nghẹn giọng], [thở dài], [nghỉ 0.5s] hoặc nhấn Ctrl + Enter để tạo ngay.'
              }
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                  e.preventDefault();
                  handleGenerate();
                }
              }}
              style={{ height: isBatch ? '132px' : '108px' }}
            />

            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                fontSize: '0.72rem',
                color: 'var(--text-muted)',
                marginTop: '0.38rem',
                marginBottom: '0.68rem',
              }}
            >
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.6rem' }}>
                <span>
                  {text.length} ký tự {isBatch ? `• ${scriptLinesCount} file` : ''}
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
              <span>Phím tắt: <strong style={{ color: '#cbd5e1' }}>Ctrl + Enter</strong></span>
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
                      {currentJob.total_items > 1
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
                <span>{cacheClearedDone ? 'Đã sạch' : 'Xóa Cache'}</span>
              </button>

              <button
                type="button"
                className={`btn-generate ${isJobRunning ? 'is-generating' : ''}`}
                style={{ height: '43px' }}
                onClick={handleGenerate}
                disabled={
                  isJobRunning ||
                  !text.trim() ||
                  (!isCreatingProfile && !selectedProfile) ||
                  (isCreatingProfile && !file)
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
                    : isBatch
                      ? `Kết xuất ${scriptLinesCount || ''} Câu Hàng Loạt`
                      : 'Tạo Giọng Thoại AI'}
                </span>
              </button>
            </div>
          </div>

          {/* BƯỚC 3: Chế độ Chất lượng & Tinh chỉnh Âm học */}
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
            denoise={denoise}
            setDenoise={setDenoise}
            seedLocked={seedLocked}
            setSeedLocked={setSeedLocked}
            seedValue={seedValue}
            setSeedValue={setSeedValue}
          />
        </div>

        {/* ==================== CỘT PHẢI: KẾT QUẢ LÊN ĐẦU -> BIỂU ĐỒ SÓNG/PHỔ ĐỒNG BỘ ==================== */}
        <div className="studio-right-panel">
          {/* 1. Khi dùng Chế độ Tách Dòng (Hàng loạt): Đưa Danh sách Kết quả & Nghe Duyệt LÊN ĐẦU TIÊN! */}
          {showBatchSection && (
            <div className={`studio-card ${isJobRunning ? 'generating-glow' : ''}`}>
              <div className="section-header" style={{ flexWrap: 'wrap', gap: '0.55rem' }}>
                <div className="section-title">
                  <LayoutList size={16} color="#38bdf8" />
                  <span>
                    Danh sách Kết quả & Tiến trình ({completedBatchCount}/{batchItemsView.length} câu)
                  </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.45rem' }}>
                  {completedBatchCount > 1 && (
                    <button
                      type="button"
                      onClick={startOrStopBatchAutoPlay}
                      className="btn-secondary"
                      style={{
                        borderColor: autoPlayBatchIdx >= 0 ? 'rgba(45, 212, 191, 0.55)' : undefined,
                        color: autoPlayBatchIdx >= 0 ? '#5eead4' : '#e0f2fe',
                      }}
                      title="Tự động phát lần lượt từ câu đầu tiên đến câu cuối cùng và đồng bộ biểu đồ Phổ"
                    >
                      {autoPlayBatchIdx >= 0 ? (
                        <>
                          <Square size={12} color="#2dd4bf" />
                          <span>Dừng nghe duyệt</span>
                        </>
                      ) : (
                        <>
                          <Play size={12} color="#38bdf8" />
                          <span>Nghe duyệt liền mạch</span>
                        </>
                      )}
                    </button>
                  )}

                  {currentJob?.job_id && completedBatchCount > 0 && (
                    <a
                      href={buildApiUrl(`/api/jobs/${currentJob.job_id}/zip`)}
                      className="btn-secondary"
                      style={{
                        background: 'rgba(14, 165, 233, 0.22)',
                        borderColor: 'rgba(56, 189, 248, 0.48)',
                        color: '#f0f9ff',
                      }}
                    >
                      <DownloadCloud size={14} />
                      <span>Tải tất cả (ZIP)</span>
                    </a>
                  )}
                </div>
              </div>

              <div className="batch-scroll-list">
                {batchItemsView.map((item, idx) => (
                  <BatchResultCard
                    key={idx}
                    index={idx}
                    item={item}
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
                    ? 'Phân Tích Sóng Âm & Phổ Của Câu Đang Chọn'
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

            {/* Thanh báo hiệu trực quan khi đang tạo câu mới trong lúc vẫn giữ biểu đồ câu trước */}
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
                {/* Trình phát âm thanh chính chuẩn Dark Ocean (Ẩn bớt ở tab Clone khi đang dùng danh sách Batch phía trên để không trùng 2 thanh Play) */}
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
                      <a
                        href={currentDisplay.url}
                        download={`${(currentDisplay.label || 'ChaosVoice').replace(/[^a-z0-9]/gi, '_')}.wav`}
                        className="btn-secondary"
                        style={{
                          padding: '0.32rem 0.78rem',
                          fontSize: '0.76rem',
                          background: 'rgba(14, 165, 233, 0.18)',
                          borderColor: 'rgba(56, 189, 248, 0.42)',
                          color: '#f0f9ff',
                        }}
                      >
                        <Download size={13} />
                        <span>Tải WAV chuẩn</span>
                      </a>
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
                        Biểu đồ Dạng sóng, Phổ FFT và kết quả âm thanh sẽ hiển thị tự động ngay khi câu đầu tiên hoàn tất.
                      </p>
                    </div>
                  </div>
                ) : (
                  <>
                    <Waves size={42} color="rgba(56, 189, 248, 0.55)" />
                    <h3 style={{ fontSize: '0.98rem', fontWeight: 600, color: '#e2e8f0' }}>
                      Sẵn sàng thu âm & phân tích giọng nói AI
                    </h3>
                    <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', maxWidth: '420px', lineHeight: 1.55 }}>
                      Nhập kịch bản ở <strong>Bước 2</strong> bên trái rồi nhấn <strong>Tạo Giọng Thoại AI</strong> (hoặc <strong>Ctrl + Enter</strong>), hay bấm <strong>Xem Sóng & Phổ mẫu</strong> ở Bước 1 để kiểm tra giọng gốc.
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
