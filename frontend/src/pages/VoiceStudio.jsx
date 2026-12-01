import { useState, useRef, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  UploadCloud,
  Mic,
  Loader2,
  PlayCircle,
  Settings2,
  LayoutList,
  Cpu,
  DownloadCloud,
  Save,
  FolderOpen,
  Sliders,
  Wifi,
  Copy,
  Check,
  Sparkles,
  AlertTriangle,
} from 'lucide-react';
import JSZip from 'jszip';
import { saveAs } from 'file-saver';
import { apiFetch } from '../utils/api';

const EMOTIONS = [
  { id: 'normal', label: 'Bình thường' },
  { id: 'happy', label: 'Vui vẻ' },
  { id: 'angry', label: 'Tức giận' },
  { id: 'sad', label: 'Buồn bã' },
  { id: 'surprised', label: 'Ngạc nhiên' },
];

export default function VoiceStudio() {
  const [renderDevice, setRenderDevice] = useState('auto');
  const [isBatch, setIsBatch] = useState(false);

  const [profiles, setProfiles] = useState({});
  const [selectedProfile, setSelectedProfile] = useState('');
  const [selectedEmotion, setSelectedEmotion] = useState('normal');

  const [isCreatingProfile, setIsCreatingProfile] = useState(false);
  const [newProfileName, setNewProfileName] = useState('');
  const [newProfileEmotion, setNewProfileEmotion] = useState('normal');
  const [file, setFile] = useState(null);
  const [isSavingSample, setIsSavingSample] = useState(false);

  // Tuning Parameters
  const [speed, setSpeed] = useState(1.0);
  const [temperature, setTemperature] = useState(0.45);
  const [denoise, setDenoise] = useState(true);

  const [text, setText] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [singleResult, setSingleResult] = useState(null);
  const [batchResults, setBatchResults] = useState([]);
  const [currentBatchIndex, setCurrentBatchIndex] = useState(0);
  const fileInputRef = useRef(null);

  // Backend & LAN connection status
  const [serverStatus, setServerStatus] = useState({
    connected: false,
    ready: false,
    loading: true,
    active_device: '',
    lan_urls: [],
    gpu_warning: '',
  });
  const [copiedLan, setCopiedLan] = useState(false);

  const fetchProfiles = useCallback(async () => {
    try {
      const res = await apiFetch('/api/profiles');
      if (!res.ok) return false;
      const data = await res.json();
      if (data.profiles) {
        setProfiles(data.profiles);
        const profileKeys = Object.keys(data.profiles);
        setSelectedProfile((prev) => (prev && data.profiles[prev] ? prev : profileKeys[0] || ''));
        return true;
      }
    } catch (e) {
      console.error('Failed to fetch profiles:', e);
    }
    return false;
  }, []);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await apiFetch('/api/status');
      if (!res.ok) throw new Error('Status check failed');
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

    const syncBackend = async () => {
      const [isReady, hasProfiles] = await Promise.all([fetchStatus(), fetchProfiles()]);
      if (!cancelled && (!isReady || !hasProfiles)) {
        timerId = setTimeout(syncBackend, 3500);
      }
    };

    syncBackend();
    return () => {
      cancelled = true;
      if (timerId) clearTimeout(timerId);
    };
  }, [fetchProfiles, fetchStatus]);

  const copyLanUrl = async (url) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLan(true);
      setTimeout(() => setCopiedLan(false), 2000);
    } catch {
      window.prompt('Sao chép địa chỉ LAN:', url);
    }
  };

  const handleFileChange = (e) => {
    if (e.target.files && e.target.files[0]) {
      setFile(e.target.files[0]);
    }
  };

  const saveNewProfile = async () => {
    if (!file || !newProfileName.trim()) return alert('Vui lòng tải file và nhập tên nhân vật!');
    setIsSavingSample(true);
    const formData = new FormData();
    formData.append('name', newProfileName.trim());
    formData.append('emotion', newProfileEmotion);
    formData.append('file', file);
    try {
      const res = await apiFetch('/api/profiles', { method: 'POST', body: formData });
      if (res.ok) {
        alert('Đã chuẩn hóa âm thanh và lưu cảm xúc nhân vật vào Kho Tổng!');
        await fetchProfiles();
        setSelectedProfile(newProfileName.trim());
        setSelectedEmotion(newProfileEmotion);
        setIsCreatingProfile(false);
        setFile(null);
      } else {
        const err = await res.json().catch(() => ({}));
        alert('Lỗi khi lưu nhân vật: ' + (err.detail || err.error || res.statusText));
      }
    } catch {
      alert('Không thể kết nối tới Backend để lưu nhân vật.');
    } finally {
      setIsSavingSample(false);
    }
  };

  const downloadZip = async () => {
    if (batchResults.length === 0) return;
    const zip = new JSZip();

    for (let i = 0; i < batchResults.length; i++) {
      const item = batchResults[i];
      if (item.success && item.url) {
        const res = await fetch(item.url);
        const blob = await res.blob();
        let safeName = item.line.replace(/[^a-z0-9]/gi, '_').toLowerCase().substring(0, 30);
        if (!safeName) safeName = `audio_${i + 1}`;
        zip.file(`${i + 1}_${safeName}.wav`, blob);
      }
    }

    const content = await zip.generateAsync({ type: 'blob' });
    saveAs(content, 'DubAIVoices_Batch.zip');
  };

  const callCloneApi = async (sentence) => {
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
      return { error: errData.detail || errData.error || 'Lỗi hệ thống từ Backend' };
    }
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const errJson = await res.json().catch(() => ({}));
      return { error: errJson.detail || errJson.error || 'Lỗi tạo giọng nói' };
    }
    const blob = await res.blob();
    return { url: URL.createObjectURL(blob) };
  };

  const generateVoice = async () => {
    if (!text.trim() || (!isCreatingProfile && !selectedProfile) || (isCreatingProfile && !file)) return;
    setIsGenerating(true);

    try {
      if (!isBatch) {
        if (singleResult) URL.revokeObjectURL(singleResult);
        setSingleResult(null);
        const result = await callCloneApi(text);
        if (result.error) {
          throw new Error(result.error);
        }
        setSingleResult(result.url);
      } else {
        batchResults.forEach((r) => {
          if (r.url) URL.revokeObjectURL(r.url);
        });
        setBatchResults([]);
        const lines = text
          .split('\n')
          .map((l) => l.trim())
          .filter((l) => l.length > 0);
        const results = [];

        for (let i = 0; i < lines.length; i++) {
          setCurrentBatchIndex(i + 1);
          try {
            const result = await callCloneApi(lines[i]);
            if (result.error) throw new Error(result.error);
            results.push({ line: lines[i], url: result.url, success: true });
          } catch (e) {
            results.push({ line: lines[i], url: null, success: false, error: e.message });
          }
          setBatchResults([...results]);
        }
      }
    } catch (error) {
      console.error(error);
      alert('Lỗi: ' + (error.message || 'Không thể kết nối Backend AI. Hãy chắc chắn start.bat đang chạy!'));
    } finally {
      setIsGenerating(false);
      setCurrentBatchIndex(0);
    }
  };

  const primaryLanUrl = serverStatus.lan_urls[0] || '';

  return (
    <motion.div
      className="glass-panel"
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5 }}
      style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <h1 className="title-gradient">Chaos Studio</h1>
          <p className="subtitle" style={{ marginBottom: 0 }}>Thu âm, Tinh chỉnh và Lồng tiếng AI tức thì</p>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '0.45rem' }}>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.5rem',
              padding: '0.4rem 0.8rem',
              borderRadius: '999px',
              fontSize: '0.8rem',
              background: serverStatus.ready
                ? 'rgba(16, 185, 129, 0.14)'
                : serverStatus.connected
                  ? 'rgba(245, 158, 11, 0.15)'
                  : 'rgba(244, 63, 94, 0.15)',
              border: `1px solid ${
                serverStatus.ready
                  ? 'rgba(16, 185, 129, 0.4)'
                  : serverStatus.connected
                    ? 'rgba(245, 158, 11, 0.4)'
                    : 'rgba(244, 63, 94, 0.4)'
              }`,
              color: serverStatus.ready ? '#6ee7b7' : serverStatus.connected ? '#fcd34d' : '#fda4af',
            }}
          >
            <span
              style={{
                width: '8px',
                height: '8px',
                borderRadius: '50%',
                background: serverStatus.ready ? '#10b981' : serverStatus.connected ? '#f59e0b' : '#f43f5e',
              }}
            />
            <span>
              {serverStatus.ready
                ? `AI Sẵn sàng (${serverStatus.active_device.toUpperCase()})`
                : serverStatus.connected
                  ? 'Đang nạp mô hình OmniVoice...'
                  : 'Đang chờ kết nối Backend...'}
            </span>
          </div>

          {primaryLanUrl && (
            <button
              type="button"
              onClick={() => copyLanUrl(primaryLanUrl)}
              title="Nhấn để sao chép đường dẫn truy cập mạng LAN"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem',
                padding: '0.35rem 0.75rem',
                borderRadius: '999px',
                fontSize: '0.78rem',
                background: 'rgba(139, 92, 246, 0.15)',
                border: '1px solid rgba(139, 92, 246, 0.35)',
                color: '#ddd6fe',
                cursor: 'pointer',
              }}
            >
              <Wifi size={13} />
              <span>LAN: {primaryLanUrl}</span>
              {copiedLan ? <Check key="copied" size={13} color="#6ee7b7" /> : <Copy key="copy" size={13} />}
            </button>
          )}
        </div>
      </div>

      {serverStatus.gpu_warning && (
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: '0.6rem',
            padding: '0.75rem 1rem',
            borderRadius: '10px',
            background: 'rgba(245, 158, 11, 0.12)',
            border: '1px solid rgba(245, 158, 11, 0.35)',
            fontSize: '0.85rem',
            color: '#fde68a',
          }}
        >
          <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
          <span>{serverStatus.gpu_warning}</span>
        </div>
      )}

      {/* Render Device Selection */}
      <div className="input-group" style={{ marginBottom: 0 }}>
        <label className="input-label">
          <Cpu size={18} />
          <span>Thiết bị Render (Render Device)</span>
        </label>
        <select
          value={renderDevice}
          onChange={(e) => setRenderDevice(e.target.value)}
          className="textarea-custom"
          style={{ height: '50px', minHeight: 'auto', color: 'white' }}
        >
          <option value="auto" style={{ color: 'black' }}>Tự động (Khuyên dùng - Ưu tiên GPU nếu có)</option>
          <option value="cpu" style={{ color: 'black' }}>CPU (Chậm hơn, dành cho máy không có Card rời)</option>
          <option value="gpu" style={{ color: 'black' }}>GPU (Nhanh, cần Card đồ họa NVIDIA rời)</option>
        </select>
      </div>

      {/* Voice Library Section */}
      <div className="input-group" style={{ marginBottom: 0 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
          <label className="input-label" style={{ marginBottom: 0 }}>
            {isCreatingProfile ? <UploadCloud key="upload-icon" size={18} /> : <FolderOpen key="folder-icon" size={18} />}
            <span>Hồ sơ Nhân vật (Voice Profiles)</span>
          </label>
          <div style={{ background: 'rgba(0,0,0,0.3)', padding: '5px', borderRadius: '8px', display: 'flex', gap: '10px' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: '5px', cursor: 'pointer', fontSize: '0.85rem' }}>
              <input type="radio" checked={!isCreatingProfile} onChange={() => setIsCreatingProfile(false)} /> Từ Thư Viện
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: '5px', cursor: 'pointer', fontSize: '0.85rem' }}>
              <input type="radio" checked={isCreatingProfile} onChange={() => setIsCreatingProfile(true)} /> Tạo Mới / Upload
            </label>
          </div>
        </div>

        {!isCreatingProfile ? (
          <div style={{ display: 'flex', gap: '1rem' }}>
            <select
              value={selectedProfile}
              onChange={(e) => {
                setSelectedProfile(e.target.value);
                setSelectedEmotion('normal');
              }}
              className="textarea-custom"
              style={{ height: '50px', minHeight: 'auto', flex: 1 }}
            >
              {Object.keys(profiles).length === 0 ? (
                <option style={{ color: 'black' }} value="">
                  {serverStatus.connected ? '(Chưa có nhân vật nào)' : '(Đang tải danh sách nhân vật...)'}
                </option>
              ) : (
                Object.keys(profiles).map((p) => (
                  <option style={{ color: 'black' }} key={p} value={p}>
                    {p}
                  </option>
                ))
              )}
            </select>

            <select
              value={selectedEmotion}
              onChange={(e) => setSelectedEmotion(e.target.value)}
              className="textarea-custom"
              style={{ height: '50px', minHeight: 'auto', flex: 1 }}
              disabled={!selectedProfile}
            >
              {EMOTIONS.map((e) => {
                const hasEmotionFile = profiles[selectedProfile]?.emotions?.[e.id];
                return (
                  <option style={{ color: 'black' }} key={e.id} value={e.id}>
                    {e.label} {hasEmotionFile ? '(Có mẫu riêng)' : '(Dùng mẫu mặc định)'}
                  </option>
                );
              })}
            </select>
          </div>
        ) : (
          <div style={{ background: 'rgba(0,0,0,0.2)', padding: '1rem', borderRadius: '12px', border: '1px solid var(--border-light)' }}>
            <div style={{ display: 'flex', gap: '1rem', marginBottom: '1rem' }}>
              <input
                type="text"
                placeholder="Tên nhân vật (VD: Chaos)"
                value={newProfileName}
                onChange={(e) => setNewProfileName(e.target.value)}
                className="textarea-custom"
                style={{ height: '40px', minHeight: 'auto', padding: '0.5rem', flex: 1 }}
              />
              <select
                value={newProfileEmotion}
                onChange={(e) => setNewProfileEmotion(e.target.value)}
                className="textarea-custom"
                style={{ height: '40px', minHeight: 'auto', padding: '0.5rem', flex: 1 }}
              >
                {EMOTIONS.map((e) => (
                  <option style={{ color: 'black' }} key={e.id} value={e.id}>
                    {e.label}
                  </option>
                ))}
              </select>
            </div>

            <div
              className={`upload-area ${file ? 'active' : ''}`}
              onClick={() => fileInputRef.current.click()}
              style={{ padding: '1rem' }}
            >
              <UploadCloud className="upload-icon" style={{ marginBottom: 0 }} />
              <p style={{ fontSize: '0.9rem' }}>
                {file ? file.name : 'Nhấn để tải file ghi âm mẫu (khuyên dùng đoạn nói sạch 4–10 giây, .wav/.mp3)'}
              </p>
            </div>
            <input type="file" accept="audio/*" ref={fileInputRef} style={{ display: 'none' }} onChange={handleFileChange} />

            {file && (
              <button
                onClick={saveNewProfile}
                disabled={isSavingSample}
                style={{
                  marginTop: '1rem',
                  width: '100%',
                  padding: '0.8rem',
                  display: 'flex',
                  justifyContent: 'center',
                  alignItems: 'center',
                  gap: '0.4rem',
                  border: 'none',
                  borderRadius: '6px',
                  background: 'var(--primary)',
                  color: 'white',
                  cursor: 'pointer',
                  fontWeight: 'bold',
                }}
              >
                {isSavingSample ? <Loader2 key="loader" className="loader" size={16} /> : <Save key="save" size={16} />}
                <span>Lưu Vào Hồ Sơ "{newProfileName || 'Mới'}"</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Voice Tuning Parameters */}
      <div className="input-group" style={{ marginBottom: 0 }}>
        <label className="input-label" style={{ color: 'var(--accent)' }}>
          <Sliders size={18} />
          <span>Tinh chỉnh Giọng nói & Khử tạp âm (Voice Tuning)</span>
        </label>
        <div style={{ background: 'rgba(0,0,0,0.2)', padding: '1.5rem', borderRadius: '12px', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          {/* Speed Slider */}
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: '0.5rem' }}>
              <span>Tốc độ đọc (Speed): {speed.toFixed(2)}x</span>
              <span>{speed > 1.02 ? 'Nhanh' : speed < 0.98 ? 'Chậm' : 'Bình thường'}</span>
            </div>
            <input
              type="range"
              min="0.6"
              max="1.6"
              step="0.05"
              value={speed}
              onChange={(e) => setSpeed(parseFloat(e.target.value))}
            />
          </div>

          {/* Temperature / Stability Slider */}
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: '0.5rem' }}>
              <span>Độ biến thiên ngữ điệu (Temperature): {temperature.toFixed(2)}</span>
              <span>
                {temperature <= 0.35
                  ? 'Rất ổn định / Sạch tạp âm'
                  : temperature <= 0.65
                    ? 'Cân bằng (Khuyên dùng)'
                    : 'Biểu cảm mạnh'}
              </span>
            </div>
            <input
              type="range"
              min="0.1"
              max="1.0"
              step="0.05"
              value={temperature}
              onChange={(e) => setTemperature(parseFloat(e.target.value))}
            />
          </div>

          {/* Denoise Toggle */}
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.75rem',
              paddingTop: '0.5rem',
              borderTop: '1px solid rgba(255,255,255,0.08)',
              cursor: 'pointer',
              fontSize: '0.88rem',
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-main)' }}>
              <Sparkles size={16} color="var(--primary-hover)" />
              <span>Lọc nhiễu nền mẫu giọng & Khử tạp âm thông minh (AI + DSP Denoise)</span>
            </span>
            <input type="checkbox" checked={denoise} onChange={(e) => setDenoise(e.target.checked)} />
          </label>
        </div>
      </div>

      {/* Script Input */}
      <div className="input-group" style={{ marginBottom: 0 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
          <label className="input-label" style={{ marginBottom: 0 }}>
            {isBatch ? <LayoutList key="batch-icon" size={18} /> : <Mic key="mic-icon" size={18} />}
            <span>Kịch bản lồng tiếng</span>
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', fontSize: '0.9rem', color: 'var(--text-muted)' }}>
            <input type="checkbox" checked={isBatch} onChange={(e) => setIsBatch(e.target.checked)} />
            <span>Chế độ hàng loạt (Mỗi dòng 1 câu)</span>
          </label>
        </div>
        <textarea
          className="textarea-custom"
          placeholder={
            isBatch
              ? 'Nhập kịch bản ở đây.\nMỗi câu một dòng.\nHệ thống sẽ xuất ra nhiều file.'
              : 'Nhập câu thoại bạn muốn nhân vật nói ở đây...'
          }
          value={text}
          onChange={(e) => setText(e.target.value)}
          style={{ height: isBatch ? '200px' : '120px' }}
        />
      </div>

      {/* Generate Button */}
      <motion.button
        className="btn-primary"
        onClick={generateVoice}
        disabled={isGenerating || !text.trim() || (!isCreatingProfile && !selectedProfile) || (isCreatingProfile && !file)}
        whileTap={{ scale: 0.98 }}
      >
        {isGenerating ? <Loader2 key="loader" className="loader" size={20} /> : <PlayCircle key="play" size={20} />}
        <span>
          {isGenerating
            ? `Đang tổng hợp AI... ${isBatch ? `(Câu ${currentBatchIndex}/${text.split('\n').filter((l) => l.trim()).length})` : ''}`
            : isBatch
              ? 'Chạy lồng tiếng Hàng Loạt'
              : 'Bắt đầu Lồng tiếng'}
        </span>
      </motion.button>

      {/* Results Rendering */}
      <AnimatePresence>
        {!isBatch && singleResult && (
          <motion.div
            className="audio-result-container"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
          >
            <label className="input-label" style={{ marginBottom: '1rem', color: 'var(--primary-hover)' }}>
              <Settings2 size={18} />
              <span>Kết quả Lồng tiếng:</span>
            </label>
            <audio controls src={singleResult} autoPlay />
          </motion.div>
        )}

        {isBatch && batchResults.length > 0 && (
          <motion.div
            className="audio-result-container"
            style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label className="input-label" style={{ color: 'var(--primary-hover)', margin: 0 }}>
                <LayoutList size={18} />
                <span>Kết quả Hàng Loạt:</span>
              </label>
              <button
                onClick={downloadZip}
                style={{
                  padding: '0.4rem 1rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  border: 'none',
                  borderRadius: '6px',
                  background: 'var(--primary)',
                  color: 'white',
                  cursor: 'pointer',
                  fontWeight: 'bold',
                }}
              >
                <DownloadCloud size={16} />
                <span>Tải xuống tất cả (ZIP)</span>
              </button>
            </div>
            {batchResults.map((r, i) => (
              <div key={i} style={{ background: 'rgba(0,0,0,0.2)', padding: '1rem', borderRadius: '8px' }}>
                <p style={{ fontSize: '0.9rem', marginBottom: '0.5rem', color: 'rgba(255,255,255,0.9)' }}>
                  {i + 1}. "{r.line}"
                </p>
                {r.success ? (
                  <audio controls src={r.url} style={{ height: '30px', width: '100%' }} />
                ) : (
                  <p style={{ color: '#ff6b6b', margin: 0 }}>❌ {r.error || 'Bị lỗi khi tạo'}</p>
                )}
              </div>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
