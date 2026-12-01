import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Settings2, Wifi, RefreshCw, Copy, Check, Trash2 } from 'lucide-react';
import { apiFetch, getCustomApiBase, setCustomApiBase } from '../utils/api';

export default function Settings() {
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [copiedUrl, setCopiedUrl] = useState('');
  const [clearingCache, setClearingCache] = useState(false);
  const [apiBaseInput, setApiBaseInput] = useState(() => getCustomApiBase());

  const fetchStatusData = async () => {
    try {
      const res = await apiFetch('/api/status');
      return res.ok ? await res.json() : null;
    } catch {
      return null;
    }
  };

  const loadStatus = async () => {
    setLoading(true);
    const data = await fetchStatusData();
    setStatus(data);
    setLoading(false);
  };

  useEffect(() => {
    let active = true;
    fetchStatusData().then((data) => {
      if (active) {
        setStatus(data);
        setLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const handleCopy = async (url) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(url);
      setTimeout(() => setCopiedUrl(''), 2000);
    } catch {
      window.prompt('Sao chép đường dẫn LAN:', url);
    }
  };

  const handleClearCache = async () => {
    setClearingCache(true);
    try {
      const res = await apiFetch('/api/cache/clear', { method: 'POST' });
      if (res.ok) {
        alert('Đã xóa bộ nhớ đệm giọng mẫu! Hệ thống sẽ phân tích lại file mẫu ở lần tạo tiếp theo.');
        await loadStatus();
      }
    } catch {
      alert('Không thể kết nối Backend.');
    } finally {
      setClearingCache(false);
    }
  };

  const handleSaveApiBase = () => {
    setCustomApiBase(apiBaseInput);
    loadStatus();
    alert(
      apiBaseInput.trim()
        ? `Đã đặt máy chủ Backend tùy chỉnh: ${apiBaseInput.trim()}`
        : 'Đã đặt về chế độ Tự động qua Proxy mạng LAN (Khuyên dùng).'
    );
  };

  return (
    <motion.div
      className="glass-panel"
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5 }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '2rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
          <Settings2 size={32} color="var(--primary)" />
          <h1 className="title-gradient" style={{ margin: 0 }}>Cấu hình Hệ thống & Mạng LAN</h1>
        </div>
        <button
          type="button"
          onClick={loadStatus}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.4rem',
            padding: '0.5rem 0.9rem',
            borderRadius: '8px',
            border: '1px solid var(--border-light)',
            background: 'rgba(255,255,255,0.06)',
            color: 'white',
            cursor: 'pointer',
          }}
        >
          <RefreshCw size={15} className={loading ? 'loader' : ''} />
          <span>Làm mới</span>
        </button>
      </div>

      {/* LAN Access Card */}
      <div className="input-group">
        <label className="input-label">
          <Wifi size={18} color="var(--primary-hover)" />
          <span>Kết nối qua mạng LAN (Dùng cho các máy khác cùng Wi-Fi / Switch)</span>
        </label>
        <div style={{ background: 'rgba(0,0,0,0.25)', padding: '1.25rem', borderRadius: '12px', border: '1px solid var(--border-light)', display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
          {status?.lan_urls?.length > 0 ? (
            <>
              <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)' }}>
                Mở một trong các địa chỉ dưới đây trên trình duyệt của máy tính hoặc điện thoại cùng mạng LAN (toàn bộ API đã được định tuyến qua cùng cổng 5173):
              </p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                {status.lan_urls.map((url) => (
                  <div
                    key={url}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '0.65rem 1rem',
                      borderRadius: '8px',
                      background: 'rgba(139, 92, 246, 0.12)',
                      border: '1px solid rgba(139, 92, 246, 0.3)',
                    }}
                  >
                    <code style={{ color: '#e9d5ff', fontSize: '0.95rem' }}>{url}</code>
                    <button
                      type="button"
                      onClick={() => handleCopy(url)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.35rem',
                        padding: '0.35rem 0.75rem',
                        borderRadius: '6px',
                        border: 'none',
                        background: 'var(--primary)',
                        color: 'white',
                        cursor: 'pointer',
                        fontSize: '0.82rem',
                      }}
                    >
                      {copiedUrl === url ? <Check key="ok" size={14} /> : <Copy key="cp" size={14} />}
                      <span>{copiedUrl === url ? 'Đã chép' : 'Sao chép'}</span>
                    </button>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <p style={{ fontSize: '0.9rem', color: '#fda4af' }}>
              {loading ? 'Đang kiểm tra địa chỉ mạng LAN...' : 'Chưa kết nối được Backend để lấy danh sách IP mạng LAN.'}
            </p>
          )}
          <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
            Mẹo: Nếu đổi mạng Wi-Fi mới và bị Windows Firewall chặn kết nối từ máy khác, hãy chạy file <code>fix_lan_firewall.bat</code> bằng quyền Administrator.
          </p>
        </div>
      </div>

      {/* Model & Prompt Cache */}
      <div className="input-group">
        <label className="input-label">Mô hình & Bộ nhớ đệm Giọng mẫu</label>
        <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
          <input
            type="text"
            className="textarea-custom"
            style={{ height: '50px', minHeight: 'auto', flex: 1 }}
            value={`OmniVoice (${status ? `Thiết bị: ${status.active_device?.toUpperCase()} • Đã cache ${status.cached_prompts || 0} giọng` : 'Chưa kết nối'})`}
            readOnly
          />
          <button
            type="button"
            onClick={handleClearCache}
            disabled={clearingCache || !status}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.45rem',
              padding: '0 1.2rem',
              height: '50px',
              borderRadius: '12px',
              border: '1px solid var(--border-light)',
              background: 'rgba(244, 63, 94, 0.15)',
              color: '#fda4af',
              cursor: 'pointer',
              fontWeight: 600,
            }}
          >
            <Trash2 size={16} />
            <span>Làm mới Cache Giọng</span>
          </button>
        </div>
      </div>

      <div className="input-group">
        <label className="input-label">Thư mục lưu trữ mẫu giọng</label>
        <input type="text" className="textarea-custom" style={{ height: '50px', minHeight: 'auto' }} value="./samples" readOnly />
      </div>

      <div className="input-group" style={{ marginBottom: 0 }}>
        <label className="input-label">Máy chủ Backend tùy chỉnh (Để trống = Tự động qua Proxy LAN)</label>
        <div style={{ display: 'flex', gap: '0.75rem' }}>
          <input
            type="text"
            className="textarea-custom"
            style={{ height: '50px', minHeight: 'auto', flex: 1 }}
            placeholder="Mặc định để trống (Khuyên dùng) hoặc nhập VD: http://192.168.1.200:8000"
            value={apiBaseInput}
            onChange={(e) => setApiBaseInput(e.target.value)}
          />
          <button
            type="button"
            onClick={handleSaveApiBase}
            style={{
              padding: '0 1.25rem',
              height: '50px',
              borderRadius: '12px',
              border: 'none',
              background: 'var(--primary)',
              color: 'white',
              cursor: 'pointer',
              fontWeight: 600,
            }}
          >
            Lưu
          </button>
        </div>
      </div>
    </motion.div>
  );
}
