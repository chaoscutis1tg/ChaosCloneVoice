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
  Download,
  DownloadCloud,
  Waves,
  Headphones,
  Radio,
  Trash2,
  Check,
} from 'lucide-react';

import { apiFetch, decodeMetricsHeader } from '../services/api';
import { analyzeAudioBlobForCharts } from '../utils/audioMetrics';
import StudioHeader from '../components/StudioHeader';
import VoiceSelector from '../components/VoiceSelector';
import TuningPanel from '../components/TuningPanel';
import AudioVisualizer from '../components/AudioVisualizer';
import AcousticMetricsGrid from '../components/AcousticMetricsGrid';
import BatchResultCard from '../components/BatchResultCard';

const LAST_JOB_STORAGE_KEY = 'chaos_active_job_id';

export default function VoiceStudio() {
  // Cấu hình thiết bị & chế độ kịch bản
  const [renderDevice, setRenderDevice] = useState('auto');
  const [isBatch, setIsBatch] = useState(false);

  // Hồ sơ nhân vật
  const [profiles, setProfiles] = useState({});
  const [selectedProfile, setSelectedProfile] = useState('');
  const [selectedEmotion, setSelectedEmotion] = useState('normal');

  // Tạo mới hồ sơ nhân vật
  const [isCreatingProfile, setIsCreatingProfile] = useState(false);
  const [newProfileName, setNewProfileName] = useState('');
  const [newProfileEmotion, setNewProfileEmotion] = useState('normal');
  const [file, setFile] = useState(null);
  const [isSavingSample, setIsSavingSample] = useState(false);

  // Tham số tinh chỉnh giọng & khử nhiễu
  const [speed, setSpeed] = useState(1.0);
  const [temperature, setTemperature] = useState(0.45);
  const [denoise, setDenoise] = useState(true);

  // Kịch bản & Tiến trình chạy ngầm bền vững
  const [text, setText] = useState('');
  const [currentJob, setCurrentJob] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Dữ liệu hiển thị trên Trạm Giám Sát Âm Học cột phải
  const [activeTab, setActiveTab] = useState('cloned'); // 'cloned' | 'reference'
  const [clonedInspect, setClonedInspect] = useState(null);
  const [referenceInspect, setReferenceInspect] = useState(null);
  const [isLoadingRef, setIsLoadingRef] = useState(false);
  const [batchItemsView, setBatchItemsView] = useState([]);
  const [playProgress, setPlayProgress] = useState(0);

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

      // Khôi phục lại nội dung kịch bản & cấu hình nếu người dùng vừa mở lại trang
      if (!restoredFormOnceRef.current && job.params) {
        restoredFormOnceRef.current = true;
        if (job.params.raw_text) setText(job.params.raw_text);
        setIsBatch(Boolean(job.params.is_batch));
        if (job.params.sample_name) setSelectedProfile(job.params.sample_name);
        if (job.params.emotion) setSelectedEmotion(job.params.emotion);
        if (typeof job.params.speed === 'number') setSpeed(job.params.speed);
        if (typeof job.params.temperature === 'number') setTemperature(job.params.temperature);
        if (typeof job.params.denoise === 'boolean') setDenoise(job.params.denoise);
        if (job.params.render_device) setRenderDevice(job.params.render_device);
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
                autoPlay: userInitiatedJobIdRef.current === job.job_id,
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
    [loadItemAnalysisOnce]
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

  // Lưu nhân vật mới
  const handleSaveNewProfile = async () => {
    if (!file || !newProfileName.trim()) {
      alert('Vui lòng chọn file ghi âm và nhập tên nhân vật!');
      return;
    }
    setIsSavingSample(true);
    const formData = new FormData();
    formData.append('name', newProfileName.trim());
    formData.append('emotion', newProfileEmotion);
    formData.append('file', file);

    try {
      const res = await apiFetch('/api/profiles', { method: 'POST', body: formData });
      if (res.ok) {
        await fetchProfiles();
        setSelectedProfile(newProfileName.trim());
        setSelectedEmotion(newProfileEmotion);
        setIsCreatingProfile(false);
        setFile(null);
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
    formData.append('denoise', denoise ? 'true' : 'false');
    formData.append('render_device', renderDevice);

    if (isCreatingProfile && file) {
      formData.append('file', file);
      formData.append('emotion', newProfileEmotion);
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

  const isJobRunning = Boolean(activeJobId) || isSubmitting;
  const currentDisplay = activeTab === 'reference' ? referenceInspect : clonedInspect;
  const scriptLinesCount = text.split('\n').filter((l) => l.trim().length > 0).length;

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
        {/* ==================== CỘT TRÁI: ĐIỀU KHIỂN & KỊCH BẢN ==================== */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.95rem' }}>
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
            file={file}
            setFile={setFile}
            isSavingSample={isSavingSample}
            onSaveNewProfile={handleSaveNewProfile}
            onInspectReference={handleInspectReference}
            isLoadingRef={isLoadingRef}
            connected={serverStatus.connected}
          />

          <TuningPanel
            renderDevice={renderDevice}
            setRenderDevice={setRenderDevice}
            speed={speed}
            setSpeed={setSpeed}
            temperature={temperature}
            setTemperature={setTemperature}
            denoise={denoise}
            setDenoise={setDenoise}
          />

          {/* Khối Nhập Kịch Bản & Khởi Chạy Ngầm */}
          <div className="studio-card">
            <div className="section-header">
              <div className="section-title">
                {isBatch ? (
                  <LayoutList key="bt" size={16} color="#38bdf8" />
                ) : (
                  <Mic key="mc" size={16} color="#38bdf8" />
                )}
                <span>3. Kịch bản Lồng tiếng</span>
              </div>

              <div className="segmented-tabs">
                <button
                  type="button"
                  className={`segmented-btn ${!isBatch ? 'active' : ''}`}
                  onClick={() => setIsBatch(false)}
                >
                  Câu đơn
                </button>
                <button
                  type="button"
                  className={`segmented-btn ${isBatch ? 'active' : ''}`}
                  onClick={() => setIsBatch(true)}
                >
                  Hàng loạt ({scriptLinesCount})
                </button>
              </div>
            </div>

            <textarea
              className="control-textarea"
              placeholder={
                isBatch
                  ? 'Nhập mỗi câu thoại trên 1 dòng...\nTiến trình chạy ngầm trên máy chủ cho tới khi hoàn tất 100%.'
                  : 'Nhập nội dung lời thoại Tiếng Việt cần nhân vật thể hiện...'
              }
              value={text}
              onChange={(e) => setText(e.target.value)}
              style={{ height: isBatch ? '142px' : '114px' }}
            />

            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                fontSize: '0.73rem',
                color: 'var(--text-muted)',
                marginTop: '0.42rem',
                marginBottom: '0.75rem',
              }}
            >
              <span>{text.length} ký tự</span>
              <span>
                {isBatch ? `${scriptLinesCount} câu thoại` : 'Chạy ngầm bền vững — Thoát trang không mất kết quả'}
              </span>
            </div>

            {isJobRunning && currentJob && (
              <div className="job-progress-banner" style={{ marginBottom: '0.75rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.77rem' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', color: '#bae6fd', fontWeight: 600 }}>
                    <Radio size={13} color="#38bdf8" />
                    <span>
                      {currentJob.total_items > 1
                        ? `Đang tạo câu ${currentJob.current_index || 1}/${currentJob.total_items}`
                        : `Đang tổng hợp giọng "${currentJob.voice_label}"...`}
                    </span>
                  </span>
                  <span className="mono" style={{ color: '#7dd3fc', fontSize: '0.74rem' }}>
                    {currentJob.completed_items}/{currentJob.total_items} xong
                  </span>
                </div>
                <div className="job-progress-track">
                  <div className="job-progress-fill" style={{ width: `${Math.max(8, progressPercent)}%` }} />
                </div>
                <span style={{ fontSize: '0.71rem', color: 'var(--text-muted)' }}>
                  Tiến trình đang chạy độc lập trên máy chủ — dù bạn chuyển trang hay đóng trình duyệt vẫn không bị dừng.
                </span>
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '0.6rem' }}>
              <button
                type="button"
                onClick={handleClearVoiceCache}
                disabled={isClearingCache || isJobRunning}
                className="btn-secondary"
                style={{
                  height: '44px',
                  padding: '0 0.9rem',
                  borderRadius: '10px',
                  borderColor: cacheClearedDone ? 'rgba(16, 185, 129, 0.48)' : 'rgba(56, 189, 248, 0.28)',
                  color: cacheClearedDone ? '#6ee7b7' : '#bae6fd',
                }}
                title="Làm sạch bộ nhớ đệm giọng nói trước khi tạo câu mới để không lẫn âm cũ"
              >
                {isClearingCache ? (
                  <Loader2 key="cspin" size={16} className="loader" />
                ) : cacheClearedDone ? (
                  <Check key="cok" size={16} color="#10b981" />
                ) : (
                  <Trash2 key="cdel" size={16} color="#38bdf8" />
                )}
                <span>{cacheClearedDone ? 'Đã sạch Cache' : 'Xóa Cache'}</span>
              </button>

              <button
                type="button"
                className="btn-generate"
                onClick={handleGenerate}
                disabled={
                  isJobRunning ||
                  !text.trim() ||
                  (!isCreatingProfile && !selectedProfile) ||
                  (isCreatingProfile && !file)
                }
              >
                {isJobRunning ? (
                  <Loader2 key="spin" size={18} className="loader" />
                ) : (
                  <PlayCircle key="go" size={18} />
                )}
                <span>
                  {isJobRunning
                    ? currentJob?.total_items > 1
                      ? `Đang xử lý ngầm (${currentJob.completed_items}/${currentJob.total_items})...`
                      : 'Đang tổng hợp giọng AI trên máy chủ...'
                    : isBatch
                      ? 'Bắt đầu Kết xuất Hàng Loạt'
                      : 'Tạo Giọng Thoại AI'}
                </span>
              </button>
            </div>
          </div>
        </div>

        {/* ==================== CỘT PHẢI: BIỂU ĐỒ SÓNG/PHỔ & THÔNG SỐ ==================== */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.95rem' }}>
          <div className="studio-card">
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '0.6rem',
                marginBottom: '0.9rem',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <Waves size={17} color="#38bdf8" />
                <span style={{ fontWeight: 600, fontSize: '0.9rem' }}>
                  Trạm Giám Sát Sóng Âm, Phổ Tần Số & Thông Số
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
                  <span>Giọng Mẫu Tham Chiếu</span>
                </button>
              </div>
            </div>

            {currentDisplay ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                <div
                  style={{
                    background: 'rgba(8, 15, 26, 0.80)',
                    border: '1px solid var(--border-light)',
                    borderRadius: '11px',
                    padding: '0.75rem 0.95rem',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.55rem',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem' }}>
                    <span style={{ fontSize: '0.83rem', fontWeight: 600, color: '#e0f2fe' }}>
                      {currentDisplay.label}
                    </span>
                    <a
                      href={currentDisplay.url}
                      download={`${(currentDisplay.label || 'ChaosVoice').replace(/[^a-z0-9]/gi, '_')}.wav`}
                      className="btn-secondary"
                      style={{ padding: '0.28rem 0.72rem', fontSize: '0.75rem' }}
                    >
                      <Download size={13} />
                      <span>Tải WAV chuẩn</span>
                    </a>
                  </div>

                  <audio
                    key={currentDisplay.url}
                    controls
                    autoPlay={Boolean(currentDisplay.autoPlay)}
                    src={currentDisplay.url}
                    onTimeUpdate={(e) => {
                      const el = e.currentTarget;
                      if (el.duration > 0) {
                        setPlayProgress(el.currentTime / el.duration);
                      }
                    }}
                    onEnded={() => setPlayProgress(0)}
                  />
                </div>

                <AudioVisualizer
                  analysisData={currentDisplay.analysis}
                  playProgress={playProgress}
                />

                <AcousticMetricsGrid metrics={currentDisplay.analysis?.metrics} />
              </div>
            ) : (
              <div
                style={{
                  minHeight: '465px',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  textAlign: 'center',
                  padding: '2rem',
                  borderRadius: '11px',
                  border: '1px dashed rgba(125, 211, 252, 0.22)',
                  background: 'rgba(8, 15, 26, 0.50)',
                  gap: '0.7rem',
                }}
              >
                {isJobRunning ? (
                  <>
                    <Loader2 size={40} color="#38bdf8" className="loader" />
                    <h3 style={{ fontSize: '0.98rem', fontWeight: 600, color: '#e0f2fe' }}>
                      Máy chủ đang tổng hợp giọng nói AI...
                    </h3>
                    <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', maxWidth: '410px', lineHeight: 1.55 }}>
                      Kết quả âm thanh cùng biểu đồ Dạng sóng và Phổ tần số sẽ tự động hiển thị ngay khi hoàn tất (kể cả khi bạn rời trang rồi quay lại).
                    </p>
                  </>
                ) : (
                  <>
                    <Waves size={42} color="rgba(56, 189, 248, 0.55)" />
                    <h3 style={{ fontSize: '0.98rem', fontWeight: 600, color: '#e2e8f0' }}>
                      Chưa có tín hiệu âm thanh hiển thị
                    </h3>
                    <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', maxWidth: '410px', lineHeight: 1.55 }}>
                      Hãy nhập kịch bản và nhấn <strong>Tạo Giọng Thoại AI</strong> ở cột bên trái, hoặc nhấn{' '}
                      <strong>Xem Sóng âm & Phổ mẫu</strong> để kiểm tra trực quan tín hiệu gốc.
                    </p>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Danh sách Kết quả Hàng loạt (hiển thị cả tiến độ từng dòng trực tiếp từ Job) */}
          {(isBatch || currentJob?.mode === 'batch') && batchItemsView.length > 0 && (
            <div className="studio-card">
              <div className="section-header">
                <div className="section-title">
                  <LayoutList size={16} color="#38bdf8" />
                  <span>
                    Tiến trình & Kết quả Hàng Loạt ({batchItemsView.filter((x) => x.status === 'completed').length}/
                    {batchItemsView.length} câu)
                  </span>
                </div>

                {currentJob?.job_id && batchItemsView.some((x) => x.status === 'completed') && (
                  <a
                    href={`/api/jobs/${currentJob.job_id}/zip`}
                    className="btn-secondary"
                    style={{
                      background: 'rgba(14, 165, 233, 0.20)',
                      borderColor: 'rgba(56, 189, 248, 0.45)',
                      color: '#f0f9ff',
                    }}
                  >
                    <DownloadCloud size={14} />
                    <span>Tải tất cả (ZIP)</span>
                  </a>
                )}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                {batchItemsView.map((item, idx) => (
                  <BatchResultCard
                    key={idx}
                    index={idx}
                    item={item}
                    isSelected={activeTab === 'cloned' && clonedInspect?.sourceKey === item.sourceKey}
                    onSelectInspect={(chosen) => {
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
        </div>
      </div>
    </div>
  );
}
