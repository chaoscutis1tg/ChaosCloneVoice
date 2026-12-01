/**
 * ============================================================================
 * MODULE: pages/Settings.jsx (Trang Cài Đặt Hệ Thống, Mạng Nội Bộ & Cấu Hình Chung)
 * ĐÂY LÀ MODULE GÌ:
 *   Trung tâm quản lý hệ thống thân thiện cho người sử dụng (không dùng thuật ngữ kỹ thuật rối rắm):
 *   1. Bảng Tổng quan Trạng thái: Kiểm tra trực tiếp Máy chủ, Card đồ họa (GPU/CPU),
 *      Kho nhân vật, Bộ nhớ đệm giọng nói (Cache) và tự động kết nối lại mỗi 3 giây.
 *   2. Chia sẻ Mạng Nội Bộ (LAN / Wi-Fi / Đa dải mạng): Sao chép 1 chạm đường dẫn để
 *      máy tính, iPad hoặc điện thoại khác cùng truy cập sử dụng ngay.
 *   3. Cấu Hình Chung Mặc Định: Thiết lập sẵn chất lượng giọng, tốc độ đọc, tự động phát,
 *      tự động đọc số Tiếng Việt và lọc nhiễu mặc định mỗi khi mở Phòng Thu.
 * ============================================================================
 */

import { useCallback, useEffect, useState } from 'react';
import {
  Settings2,
  Wifi,
  RefreshCw,
  Copy,
  Check,
  Trash2,
  Cpu,
  ShieldCheck,
  AlertTriangle,
  Sliders,
  Save,
  RotateCcw,
  ExternalLink,
  HardDrive,
  Server,
} from 'lucide-react';
import {
  apiFetch,
  copyTextSafe,
  DEFAULT_STUDIO_PREFS,
  loadStudioPreferences,
  saveStudioPreferences,
} from '../services/api';

export default function Settings() {
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [copiedUrl, setCopiedUrl] = useState('');
  const [clearingCache, setClearingCache] = useState(false);
  const [cacheDone, setCacheDone] = useState(false);

  // Cấu hình chung mặc định của Phòng Thu
  const [prefs, setPrefs] = useState(() => loadStudioPreferences());
  const [prefsSaved, setPrefsSaved] = useState(false);

  const fetchStatusData = useCallback(async () => {
    try {
      const res = await apiFetch('/api/status');
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  }, []);

  const reloadStatus = useCallback(async () => {
    setLoading(true);
    const data = await fetchStatusData();
    setStatus(data);
    setLoading(false);
  }, [fetchStatusData]);

  // Tự động kiểm tra và tự kết nối lại mỗi 3.5 giây nếu máy chủ vừa được bật lên
  useEffect(() => {
    let active = true;
    const poll = async () => {
      const data = await fetchStatusData();
      if (active) {
        setStatus(data);
        setLoading(false);
      }
    };
    poll();
    const timer = setInterval(poll, 3500);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [fetchStatusData]);

  const handleCopy = async (url) => {
    const ok = await copyTextSafe(url);
    if (ok) {
      setCopiedUrl(url);
      setTimeout(() => setCopiedUrl(''), 2200);
    }
  };

  const handleClearCache = async () => {
    if (clearingCache) return;
    setClearingCache(true);
    try {
      const res = await apiFetch('/api/cache/clear', { method: 'POST' });
      if (res.ok) {
        setCacheDone(true);
        setTimeout(() => setCacheDone(false), 2500);
        await reloadStatus();
      }
    } catch {
      alert('Chưa kết nối được máy chủ. Vui lòng kiểm tra cửa sổ start.bat!');
    } finally {
      setClearingCache(false);
    }
  };

  const handleSavePrefs = () => {
    const saved = saveStudioPreferences(prefs);
    setPrefs(saved);
    setPrefsSaved(true);
    setTimeout(() => setPrefsSaved(false), 2400);
  };

  const handleResetPrefs = () => {
    const reset = saveStudioPreferences(DEFAULT_STUDIO_PREFS);
    setPrefs(reset);
    setPrefsSaved(true);
    setTimeout(() => setPrefsSaved(false), 2400);
  };

  const isOnline = Boolean(status);
  const isModelReady = Boolean(status?.ready);
  const deviceLabel = status
    ? status.cuda_available || String(status.active_device || '').startsWith('cuda')
      ? `GPU Rời: ${status.gpu_name || 'NVIDIA CUDA'}`
      : `Vi xử lý CPU ${status.gpu_name ? `(Chưa bật GPU ${status.gpu_name})` : '(Chế độ tương thích)'}`
    : 'Đang kiểm tra phần cứng...';

  return (
    <div style={{ maxWidth: '940px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1.05rem' }}>
      {/* Tiêu đề trang */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
          <div className="brand-badge" style={{ width: '36px', height: '36px' }}>
            <Settings2 size={19} />
          </div>
          <div>
            <h1 style={{ fontSize: 'clamp(1.12rem, 2.2vw, 1.3rem)', fontWeight: 700, color: '#f0f9ff' }}>
              Cài Đặt Hệ Thống & Cấu Hình Chung
            </h1>
            <p style={{ fontSize: '0.81rem', color: 'var(--text-muted)', marginTop: '0.1rem' }}>
              Kiểm tra phần cứng, lấy đường dẫn chia sẻ mạng nội bộ và thiết lập mặc định cho Phòng Thu
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={handleClearCache}
            disabled={clearingCache || !isOnline}
            className="btn-secondary"
            style={{
              height: '36px',
              borderColor: cacheDone ? 'rgba(16, 185, 129, 0.48)' : 'rgba(56, 189, 248, 0.30)',
              color: cacheDone ? '#6ee7b7' : '#bae6fd',
            }}
          >
            {clearingCache ? (
              <RefreshCw size={14} className="loader" />
            ) : cacheDone ? (
              <Check size={14} color="#10b981" />
            ) : (
              <Trash2 size={14} color="#38bdf8" />
            )}
            <span>{cacheDone ? 'Đã dọn sạch Cache!' : 'Dọn sạch Cache Giọng'}</span>
          </button>

          <button type="button" onClick={reloadStatus} className="btn-secondary" style={{ height: '36px' }}>
            <RefreshCw size={14} className={loading ? 'loader' : ''} />
            <span>Kiểm tra lại</span>
          </button>
        </div>
      </div>

      {/* Cảnh báo thân thiện nếu người dùng tắt cửa sổ start.bat */}
      {!loading && !isOnline && (
        <div
          className="studio-card"
          style={{
            borderColor: 'rgba(245, 158, 11, 0.42)',
            background: 'linear-gradient(135deg, rgba(245, 158, 11, 0.11), rgba(15, 25, 39, 0.92))',
            display: 'flex',
            alignItems: 'flex-start',
            gap: '0.75rem',
          }}
        >
          <AlertTriangle size={20} color="#fbbf24" style={{ flexShrink: 0, marginTop: '2px' }} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.28rem' }}>
            <strong style={{ color: '#fde68a', fontSize: '0.9rem' }}>
              Máy chủ phần mềm hiện đang tạm tắt (chưa mở cửa sổ start.bat)
            </strong>
            <span style={{ fontSize: '0.81rem', color: '#cbd5e1', lineHeight: 1.5 }}>
              Bạn hãy nhấp đúp mở file <strong>start.bat</strong> trong thư mục cài đặt <code>ChaosCloneVoice</code>.
              Trang này đang tự động dò mỗi 3 giây và sẽ chuyển sang trạng thái <strong>Sẵn sàng</strong> ngay khi máy chủ bật lên!
            </span>
          </div>
        </div>
      )}

      {/* KHỐI 1: TỔNG QUAN TRẠNG THÁI PHẦN CỨNG & HỆ THỐNG */}
      <div className="studio-card">
        <div className="section-header">
          <div className="section-title">
            <Cpu size={16} color="#2dd4bf" />
            <span>1. Trạng thái Phần cứng & Động cơ Giọng nói AI</span>
          </div>
        </div>

        <div className="metrics-grid">
          <div className="metric-tile">
            <span className="metric-label">Trạng thái Hoạt động</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', marginTop: '0.1rem' }}>
              <span
                className="status-beacon"
                style={{
                  background: isModelReady ? '#10b981' : isOnline ? '#f59e0b' : '#f87171',
                }}
              />
              <span
                className="metric-value"
                style={{
                  fontSize: '0.88rem',
                  color: isModelReady ? '#6ee7b7' : isOnline ? '#fde68a' : '#fca5a5',
                }}
              >
                {isModelReady
                  ? 'Sẵn sàng hoạt động'
                  : isOnline
                    ? 'Đang nạp mô hình AI...'
                    : 'Đang chờ bật start.bat'}
              </span>
            </div>
            <span className="metric-sub">
              {status?.active_job ? 'Đang có tiến trình tạo giọng chạy ngầm' : 'Chế độ chạy ngầm bền vững: Bật'}
            </span>
          </div>

          <div className="metric-tile">
            <span className="metric-label">Bộ xử lý Âm thanh (GPU / CPU)</span>
            <span className="metric-value" style={{ fontSize: '0.86rem', color: '#7dd3fc', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {isOnline ? (status.cuda_available ? 'Tăng tốc GPU CUDA' : 'Chế độ CPU') : '—'}
            </span>
            <span className="metric-sub" title={deviceLabel}>
              {deviceLabel}
            </span>
          </div>

          <div className="metric-tile">
            <span className="metric-label">Kho Nhân vật & Bộ nhớ đệm</span>
            <span className="metric-value" style={{ fontSize: '0.88rem', color: '#e0f2fe' }}>
              {isOnline ? `${status.total_profiles ?? 0} nhân vật` : '—'}
            </span>
            <span className="metric-sub">
              {isOnline ? `Đang lưu đệm nhanh: ${status.cached_prompts || 0} mẫu giọng` : 'Tự động trích xuất giọng mẫu'}
            </span>
          </div>
        </div>
      </div>

      {/* KHỐI 2: CHIA SẺ SỬ DỤNG QUA MẠNG NỘI BỘ (LAN / WI-FI / ĐA DẢI MẠNG) */}
      <div className="studio-card">
        <div className="section-header">
          <div className="section-title">
            <Wifi size={16} color="#38bdf8" />
            <span>2. Chia sẻ cho Máy tính & Điện thoại khác cùng dùng (Mạng nội bộ)</span>
          </div>
          {status?.firewall?.multi_subnet && (
            <span className="readonly-badge" style={{ color: '#6ee7b7', borderColor: 'rgba(16, 185, 129, 0.35)', background: 'rgba(16, 185, 129, 0.10)' }}>
              <ShieldCheck size={11} />
              <span>Đã mở Đa Dải Mạng</span>
            </span>
          )}
        </div>

        {loading ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
            <div className="skeleton-shimmer" style={{ height: '54px' }} />
          </div>
        ) : isOnline && status?.lan_urls?.length > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.68rem' }}>
            <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
              Sao chép đường dẫn dưới đây rồi mở trên trình duyệt của <strong>máy tính khác, máy tính bảng hoặc điện thoại</strong> trong mạng nội bộ để dùng chung ngay mà không cần cài đặt thêm:
            </p>

            {(status.lan_interfaces?.length
              ? status.lan_interfaces
              : status.lan_urls.map((u) => ({ adapter: 'Mạng nội bộ chính', url: u }))
            ).map((item) => (
              <div
                key={item.url}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '0.65rem',
                  padding: '0.68rem 0.95rem',
                  borderRadius: '10px',
                  background: 'rgba(14, 165, 233, 0.09)',
                  border: '1px solid rgba(56, 189, 248, 0.30)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', minWidth: 0 }}>
                  <Server size={18} color="#38bdf8" style={{ flexShrink: 0 }} />
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.12rem', minWidth: 0 }}>
                    <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{item.adapter}</span>
                    <code style={{ color: '#e0f2fe', fontSize: '0.92rem', fontWeight: 600, wordBreak: 'break-all' }}>
                      {item.url}
                    </code>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexShrink: 0 }}>
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noreferrer"
                    className="btn-secondary"
                    style={{ height: '34px' }}
                    title="Mở kiểm tra trên tab mới"
                  >
                    <ExternalLink size={13} />
                    <span>Mở thử</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => handleCopy(item.url)}
                    className="btn-secondary"
                    style={{
                      height: '34px',
                      background: copiedUrl === item.url ? 'rgba(16, 185, 129, 0.22)' : '#0284c7',
                      borderColor: copiedUrl === item.url ? 'rgba(16, 185, 129, 0.5)' : '#0ea5e9',
                      color: '#ffffff',
                    }}
                  >
                    {copiedUrl === item.url ? <Check key="ok" size={13} /> : <Copy key="cp" size={13} />}
                    <span>{copiedUrl === item.url ? 'Đã sao chép!' : 'Sao chép Link'}</span>
                  </button>
                </div>
              </div>
            ))}

            {status.firewall && !status.firewall.multi_subnet && (
              <div className="sub-drawer" style={{ borderColor: 'rgba(245, 158, 11, 0.35)', color: '#fde68a', fontSize: '0.78rem' }}>
                {status.firewall.detail}
              </div>
            )}
          </div>
        ) : (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.6rem',
              padding: '0.75rem 0.9rem',
              borderRadius: '10px',
              background: 'rgba(8, 15, 26, 0.65)',
              border: '1px dashed rgba(148, 163, 184, 0.25)',
              color: 'var(--text-muted)',
              fontSize: '0.82rem',
            }}
          >
            <HardDrive size={16} color="#38bdf8" style={{ flexShrink: 0 }} />
            <span>
              Danh sách địa chỉ IP mạng nội bộ sẽ tự động hiển thị ngay khi máy chủ <strong>start.bat</strong> hoạt động.
            </span>
          </div>
        )}
      </div>

      {/* KHỐI 3: CẤU HÌNH CHUNG MẶC ĐỊNH CHO PHÒNG THU */}
      <div className="studio-card">
        <div className="section-header">
          <div className="section-title">
            <Sliders size={16} color="#2dd4bf" />
            <span>3. Cấu hình Chung mặc định cho Phòng Thu Giọng AI</span>
          </div>
          {prefsSaved && (
            <span className="readonly-badge" style={{ color: '#6ee7b7', borderColor: 'rgba(16, 185, 129, 0.4)', background: 'rgba(16, 185, 129, 0.12)' }}>
              <Check size={11} />
              <span>Đã áp dụng</span>
            </span>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          <div className="responsive-2col">
            <div>
              <label className="field-label">Chế độ chất lượng giọng mặc định</label>
              <select
                className="control-select"
                value={prefs.defaultPreset}
                onChange={(e) => setPrefs((p) => ({ ...p, defaultPreset: e.target.value }))}
              >
                <option value="natural">Tự nhiên — Chống giọng Robot (Khuyên dùng)</option>
                <option value="similarity">Bám sát mẫu — Giống giọng gốc nhất (44 bước)</option>
                <option value="studio">Studio Nét cao — Chi tiết & mượt sâu (56 bước)</option>
              </select>
            </div>

            <div>
              <label className="field-label">Phần cứng xử lý ưu tiên mặc định</label>
              <select
                className="control-select"
                value={prefs.defaultDevice}
                onChange={(e) => setPrefs((p) => ({ ...p, defaultDevice: e.target.value }))}
              >
                <option value="auto">Tự động (Ưu tiên Card rời GPU NVIDIA nếu có)</option>
                <option value="gpu">Luôn dùng Card rời GPU NVIDIA (Tốc độ cao)</option>
                <option value="cpu">Chạy bằng CPU (Tiết kiệm bộ nhớ Card hình)</option>
              </select>
            </div>
          </div>

          <div className="responsive-2col">
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.76rem', marginBottom: '0.3rem' }}>
                <span style={{ color: 'var(--text-muted)' }}>Tốc độ đọc mặc định khi mở Phòng Thu</span>
                <span className="mono" style={{ color: '#e0f2fe', fontWeight: 600 }}>
                  {Number(prefs.defaultSpeed).toFixed(2)}x
                </span>
              </div>
              <input
                type="range"
                min="0.7"
                max="1.4"
                step="0.05"
                value={prefs.defaultSpeed}
                onChange={(e) => setPrefs((p) => ({ ...p, defaultSpeed: parseFloat(e.target.value) }))}
              />
            </div>

            <div>
              <label className="field-label">Mã khóa ổn định màu giọng mặc định (Seed)</label>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                <label className="toggle-row" style={{ flex: 1, height: '38px', padding: '0 0.7rem' }}>
                  <span style={{ color: '#e2e8f0', fontSize: '0.79rem' }}>Giữ giọng ổn định xuyên suốt</span>
                  <input
                    type="checkbox"
                    checked={prefs.seedLocked}
                    onChange={(e) => setPrefs((p) => ({ ...p, seedLocked: e.target.checked }))}
                    style={{ width: '15px', height: '15px', accentColor: '#0ea5e9' }}
                  />
                </label>
                <input
                  type="number"
                  min={1}
                  max={99999}
                  disabled={!prefs.seedLocked}
                  value={prefs.defaultSeed}
                  onChange={(e) =>
                    setPrefs((p) => ({
                      ...p,
                      defaultSeed: Math.max(1, Math.min(99999, parseInt(e.target.value || '42', 10))),
                    }))
                  }
                  className="control-input mono"
                  style={{ width: '92px', height: '38px', textAlign: 'center' }}
                  title="Mã số cố định hạt giống giọng đọc"
                />
              </div>
            </div>
          </div>

          <div className="responsive-2col" style={{ gap: '0.6rem' }}>
            <label className="toggle-row">
              <span style={{ color: '#e2e8f0' }}>Tự động phát âm thanh ngay khi tạo xong câu đơn</span>
              <input
                type="checkbox"
                checked={prefs.autoPlaySingle}
                onChange={(e) => setPrefs((p) => ({ ...p, autoPlaySingle: e.target.checked }))}
                style={{ width: '15px', height: '15px', accentColor: '#0ea5e9', flexShrink: 0 }}
              />
            </label>

            <label className="toggle-row">
              <span style={{ color: '#e2e8f0' }}>Tự động đọc chuẩn Số, Ngày tháng, Tiền tệ & % Tiếng Việt</span>
              <input
                type="checkbox"
                checked={prefs.normalizeNumbers}
                onChange={(e) => setPrefs((p) => ({ ...p, normalizeNumbers: e.target.checked }))}
                style={{ width: '15px', height: '15px', accentColor: '#0ea5e9', flexShrink: 0 }}
              />
            </label>

            <label className="toggle-row">
              <span style={{ color: '#e2e8f0' }}>Tự động khớp độ ấm màu âm với mẫu gốc (Chống giọng kim loại)</span>
              <input
                type="checkbox"
                checked={prefs.timbreMatch}
                onChange={(e) => setPrefs((p) => ({ ...p, timbreMatch: e.target.checked }))}
                style={{ width: '15px', height: '15px', accentColor: '#0ea5e9', flexShrink: 0 }}
              />
            </label>

            <label className="toggle-row">
              <span style={{ color: '#e2e8f0' }}>Tự động lọc nhiễu nền thông minh & bảo toàn âm trầm 55Hz</span>
              <input
                type="checkbox"
                checked={prefs.denoise}
                onChange={(e) => setPrefs((p) => ({ ...p, denoise: e.target.checked }))}
                style={{ width: '15px', height: '15px', accentColor: '#0ea5e9', flexShrink: 0 }}
              />
            </label>
          </div>

          {/* Hàng nút lưu cấu hình căn phải gọn đẹp */}
          <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', flexWrap: 'wrap', gap: '0.6rem', paddingTop: '0.2rem' }}>
            <button
              type="button"
              onClick={handleResetPrefs}
              className="btn-secondary"
              style={{ height: '38px', padding: '0 0.95rem' }}
            >
              <RotateCcw size={14} />
              <span>Khôi phục chuẩn gốc</span>
            </button>

            <button
              type="button"
              onClick={handleSavePrefs}
              className="btn-generate"
              style={{ width: 'auto', height: '38px', padding: '0 1.35rem', fontSize: '0.84rem' }}
            >
              {prefsSaved ? <Check size={15} /> : <Save size={15} />}
              <span>{prefsSaved ? 'Đã lưu Cấu hình Chung!' : 'Lưu Cấu Hình Chung'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
