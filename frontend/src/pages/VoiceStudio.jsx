/**
 * ============================================================================
 * MODULE: pages/VoiceStudio.jsx (Trang Chính Phòng Thu & Phân Tích Giọng AI 2 Cột)
 * ĐÂY LÀ MODULE GÌ:
 *   Điều phối toàn bộ quy trình làm việc chính của người dùng trên bố cục 2 cột:
 *   - Cột Trái: Chọn/Tạo nhân vật (`VoiceSelector`), Tinh chỉnh thông số (`TuningPanel`)
 *     và Nhập kịch bản đơn lẻ hoặc hàng loạt.
 *   - Cột Phải: Trạm hiển thị kết quả âm thanh, Biểu đồ Dạng sóng & Phổ tần số chỉ xem
 *     (`AudioVisualizer`), Bảng thông số kỹ thuật (`AcousticMetricsGrid`) và Danh sách
 *     kết quả hàng loạt (`BatchResultCard`).
 *
 * HƯỚNG PHÁT TRIỂN TIẾP:
 *   - Lưu lịch sử các lần tạo thoại gần nhất vào IndexedDB để nghe lại khi F5 trình duyệt.
 *   - Bổ sung xuất phụ đề `.srt` tự động căn khớp mốc thời gian từng câu khi chạy Hàng loạt.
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
  Sparkles,
} from 'lucide-react';
import JSZip from 'jszip';
import { saveAs } from 'file-saver';

import { apiFetch, decodeMetricsHeader } from '../services/api';
import { analyzeAudioBlobForCharts } from '../utils/audioMetrics';
import StudioHeader from '../components/StudioHeader';
import VoiceSelector from '../components/VoiceSelector';
import TuningPanel from '../components/TuningPanel';
import AudioVisualizer from '../components/AudioVisualizer';
import AcousticMetricsGrid from '../components/AcousticMetricsGrid';
import BatchResultCard from '../components/BatchResultCard';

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

  // Kịch bản & Trạng thái kết xuất
  const [text, setText] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [currentBatchIndex, setCurrentBatchIndex] = useState(0);

  // Dữ liệu âm thanh & phân tích Sóng/Phổ cho màn hình quan sát cột phải
  // activeTab: 'cloned' (Giọng AI vừa tạo) | 'reference' (Giọng mẫu tham chiếu)
  const [activeTab, setActiveTab] = useState('cloned');
  const [clonedInspect, setClonedInspect] = useState(null); // { url, label, analysis }
  const [referenceInspect, setReferenceInspect] = useState(null); // { url, label, analysis }
  const [isLoadingRef, setIsLoadingRef] = useState(false);
  const [batchResults, setBatchResults] = useState([]);
  const [playProgress, setPlayProgress] = useState(0);

  const mainAudioRef = useRef(null);

  // Trạng thái máy chủ Backend & Mạng LAN
  const [serverStatus, setServerStatus] = useState({
    connected: false,
    ready: false,
    loading: true,
    active_device: '',
    lan_urls: [],
    gpu_warning: '',
  });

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
      // Đợi chu kỳ tự động kết nối lại
    }
    return false;
  }, []);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await apiFetch('/api/status');
      if (!res.ok) throw new Error('Status failed');
      const data = await res.json();
      setServerStatus({
        connected: true,
        ready: Boolean(data.ready),
        loading: Boolean(data.loading),
        active_device: data.active_device || 'cpu',
        lan_urls: Array.isArray(data.lan_urls) ? data.lan_urls : [],
        gpu_warning: data.gpu_warning || '',
      });
      return Boolean(data.ready);
    } catch {
      setServerStatus((prev) => ({ ...prev, connected: false, ready: false }));
      return false;
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    let timerId = null;

        const syncAll = async () => {
          const [ready, loaded] = await Promise.all([fetchStatus(), fetchProfiles()]);
          if (!cancelled && (!ready || !loaded)) {
            timerId = setTimeout(syncAll, 3000);
          }
        };

        syncAll();
        return () => {
          cancelled = true;
          if (timerId) clearTimeout(timerId);
        };
      }, [fetchProfiles, fetchStatus]);

    // Nạp và phân tích Sóng/Phổ của Giọng Mẫu Tham Chiếu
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

        // Lưu nhân vật mới vào kho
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

          // Gọi API tạo 1 câu thoại và giải mã Sóng/Phổ/Thông số âm học
          const synthesizeSentence = async (sentence) => {
            const formData = new FormData();
            formData.append('text', sentence);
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

            const res = await apiFetch('/api/clone', { method: 'POST', body: formData });
            if (!res.ok) {
              const errData = await res.json().catch(() => ({}));
              throw new Error(errData.detail || errData.error || 'Lỗi tổng hợp từ Backend');
            }

            const serverMetrics = decodeMetricsHeader(res);
            const blob = await res.blob();
            const analysis = await analyzeAudioBlobForCharts(blob, serverMetrics);
            const url = URL.createObjectURL(blob);
            return { url, blob, analysis };
          };

            const handleGenerate = async () => {
              if (!text.trim() || (!isCreatingProfile && !selectedProfile) || (isCreatingProfile && !file)) return;
              setIsGenerating(true);
              setPlayProgress(0);

              const voiceLabel = isCreatingProfile ? newProfileName || 'Mẫu tải lên' : selectedProfile;

              try {
                if (!isBatch) {
                  const { url, analysis } = await synthesizeSentence(text);
                  setClonedInspect((prev) => {
                    if (prev?.url && !batchResults.some((b) => b.url === prev.url)) {
                      URL.revokeObjectURL(prev.url);
                    }
                    return {
                      url,
                      label: `Giọng Clone: ${voiceLabel}`,
                      textLine: text.trim(),
                      analysis,
                    };
                  });
                  setActiveTab('cloned');
                } else {
                  batchResults.forEach((r) => {
                    if (r.url) URL.revokeObjectURL(r.url);
                  });
                  setBatchResults([]);

                  const lines = text
                    .split('\n')
                    .map((l) => l.trim())
                    .filter((l) => l.length > 0);
                  const acc = [];

                  for (let i = 0; i < lines.length; i++) {
                    setCurrentBatchIndex(i + 1);
                    try {
                      const { url, analysis } = await synthesizeSentence(lines[i]);
                      const item = {
                        line: lines[i],
                        url,
                        analysis,
                        label: `Câu #${i + 1} • ${voiceLabel}`,
                        success: true,
                      };
                      acc.push(item);
                      // Tự động chiếu câu đầu tiên (hoặc câu mới nhất) lên đồ thị phân tích
                      setClonedInspect({
                        url,
                        label: item.label,
                        textLine: lines[i],
                        analysis,
                      });
                      setActiveTab('cloned');
                    } catch (e) {
                      acc.push({ line: lines[i], url: null, success: false, error: e.message });
                    }
                    setBatchResults([...acc]);
                  }
                }
              } catch (err) {
                alert('Lỗi tạo giọng: ' + (err.message || 'Vui lòng kiểm tra cửa sổ start.bat!'));
              } finally {
                setIsGenerating(false);
                setCurrentBatchIndex(0);
              }
            };

            const handleDownloadBatchZip = async () => {
              if (batchResults.length === 0) return;
              const zip = new JSZip();

              for (let i = 0; i < batchResults.length; i++) {
                const item = batchResults[i];
                if (item.success && item.url) {
                  const res = await fetch(item.url);
                  const blob = await res.blob();
                  let safeName = item.line.replace(/[^a-z0-9]/gi, '_').toLowerCase().substring(0, 30);
                  if (!safeName) safeName = `cau_${i + 1}`;
                  zip.file(`${String(i + 1).padStart(2, '0')}_${safeName}.wav`, blob);
                }
              }
              const content = await zip.generateAsync({ type: 'blob' });
              saveAs(content, `ChaosStudio_Batch_${selectedProfile || 'Voice'}.zip`);
            };

            const currentDisplay = activeTab === 'reference' ? referenceInspect : clonedInspect;
            const scriptLinesCount = text.split('\n').filter((l) => l.trim().length > 0).length;

            return (
                  <div>
                    <StudioHeader serverStatus={serverStatus} />

      <div className="studio-grid">
                          {/* ==================== CỘT TRÁI: CẤU HÌNH & KỊCH BẢN ==================== */}
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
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

                            {/* Khối Nhập Kịch Bản */}
                            <div className="studio-card">
                              <div className="section-header">
                                <div className="section-title">
                                  {isBatch ? (
                                    <LayoutList key="bt" size={17} color="var(--accent)" />
                                  ) : (
                                    <Mic key="mc" size={17} color="var(--accent)" />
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
                                    ? 'Nhập mỗi câu thoại trên 1 dòng...\nHệ thống sẽ tự động lồng tiếng lần lượt từng câu và đóng gói ZIP.'
                                    : 'Nhập nội dung lời thoại Tiếng Việt cần nhân vật thể hiện...'
                                }
                                value={text}
                                onChange={(e) => setText(e.target.value)}
                                style={{ height: isBatch ? '165px' : '130px' }}
                              />

                              <div
                                style={{
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  fontSize: '0.74rem',
                                  color: 'var(--text-muted)',
                                  marginTop: '0.5rem',
                                  marginBottom: '0.9rem',
                                }}
            >
                            <span>{text.length} ký tự</span>
                            <span>{isBatch ? `${scriptLinesCount} câu thoại` : 'Tự động chuẩn hóa ngắt câu Tiếng Việt'}</span>
                          </div>

                            <button
                              type="button"
                              className="btn-generate"
                              onClick={handleGenerate}
                              disabled={
                                isGenerating ||
                                !text.trim() ||
                                (!isCreatingProfile && !selectedProfile) ||
                                (isCreatingProfile && !file)
                              }
                            >
                              {isGenerating ? (
                                <Loader2 key="spin" size={19} className="loader" />
                              ) : (
                                <PlayCircle key="go" size={19} />
                              )}
                              <span>
                                {isGenerating
                                  ? isBatch
                                    ? `Đang kết xuất câu ${currentBatchIndex}/${scriptLinesCount}...`
                                    : 'Đang tổng hợp & phân tích phổ giọng AI...'
                                  : isBatch
                                    ? 'Kết xuất Hàng Loạt'
                                    : 'Tạo Giọng Thoại AI'}
                              </span>
                            </button>
                          </div>
                        </div>

                                {/* ==================== CỘT PHẢI: BIỂU ĐỒ SÓNG/PHỔ & THÔNG SỐ ==================== */ }
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
                                  <div className="studio-card">
                                    <div
                                      style={{
                                        display: 'flex',
                                        justifyContent: 'space-between',
                                        alignItems: 'center',
                                        flexWrap: 'wrap',
                                        gap: '0.75rem',
                                        marginBottom: '1rem',
                                      }}
                                    >
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                      <Waves size={18} color="#22d3ee" />
                                      <span style={{ fontWeight: 600, fontSize: '0.95rem' }}>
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
                                          <Sparkles size={13} />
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
                                      <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                                        {/* Thanh Trình phát + Nút tải file */}
                                        <div
                                          style={{
                                            background: 'rgba(8, 11, 20, 0.72)',
                                            border: '1px solid var(--border-light)',
                                            borderRadius: '12px',
                                            padding: '0.85rem 1rem',
                                            display: 'flex',
                                            flexDirection: 'column',
                                            gap: '0.6rem',
                                          }}
                                        >
                                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem' }}>
                                            <span style={{ fontSize: '0.84rem', fontWeight: 600, color: '#e2e8f0' }}>
                                              {currentDisplay.label}
                                            </span>
                                            <a
                                              href={currentDisplay.url}
                                              download={`${(currentDisplay.label || 'ChaosVoice').replace(/[^a-z0-9]/gi, '_')}.wav`}
                                              className="btn-secondary"
                                              style={{ padding: '0.3rem 0.75rem', fontSize: '0.76rem' }}
                                            >
                                              <Download size={13} />
                                              <span>Tải WAV chuẩn</span>
                                            </a>
                                          </div>

                  <audio
                    ref={mainAudioRef}
                    key={currentDisplay.url}
                    controls
                    autoPlay={activeTab === 'cloned' && !isBatch}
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

                                        {/* Biểu đồ Dạng sóng (Waveform) + Phổ Tần số (FFT / Spectrogram) CHỈ XEM */}
                                        <AudioVisualizer
                                          analysisData={currentDisplay.analysis}
                                          playProgress={playProgress}
                                        />

                                        {/* Bảng Đầy đủ Thông số Kỹ thuật Âm học */}
                                        <AcousticMetricsGrid metrics={currentDisplay.analysis?.metrics} />
                                      </div>
                                    ) : (
              <div
                style={{
                  minHeight: '420px',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  textAlign: 'center',
                  padding: '2rem',
                  borderRadius: '12px',
                  border: '1px dashed rgba(148, 163, 184, 0.18)',
                  background: 'rgba(8, 10, 18, 0.45)',
                  gap: '0.75rem',
                }}
              >
                <Waves size={44} color="rgba(139, 92, 246, 0.55)" />
                <h3 style={{ fontSize: '1rem', fontWeight: 600, color: '#e2e8f0' }}>
                  Chưa có tín hiệu âm thanh hiển thị
                </h3>
                <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)', maxWidth: '420px', lineHeight: 1.55 }}>
                  Hãy nhập kịch bản và nhấn <strong>Tạo Giọng Thoại AI</strong> ở cột bên trái, hoặc nhấn{' '}
                  <strong>Xem Sóng âm, Phổ & Thông số của Giọng Mẫu</strong> để kiểm tra trực quan tín hiệu gốc.
                </p>
              </div>
            )}
                                </div>

                            {/* Danh sách Kết quả Hàng loạt (nếu đang ở chế độ Batch) */}
                            {isBatch && batchResults.length > 0 && (
                              <div className="studio-card">
                                <div className="section-header">
                                  <div className="section-title">
                                    <LayoutList size={17} color="#a78bfa" />
                                    <span>Danh sách Kết quả Hàng Loạt ({batchResults.length} câu)</span>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={handleDownloadBatchZip}
                                    className="btn-secondary"
                                    style={{
                                      background: 'rgba(139, 92, 246, 0.2)',
                                      borderColor: 'rgba(139, 92, 246, 0.45)',
                                      color: '#fff',
                                    }}
                                  >
                                    <DownloadCloud size={14} />
                                    <span>Tải tất cả (ZIP)</span>
                                  </button>
                                </div>

                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                                      {batchResults.map((item, idx) => (
                                        <BatchResultCard
                                          key={idx}
                                          index={idx}
                                          item={item}
                                          isSelected={activeTab === 'cloned' && clonedInspect?.url === item.url}
                                          onSelectInspect={(chosen) => {
                                            setClonedInspect({
                                              url: chosen.url,
                                              label: chosen.label,
                                              textLine: chosen.line,
                                              analysis: chosen.analysis,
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
