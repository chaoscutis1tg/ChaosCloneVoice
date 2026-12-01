/**
 * ============================================================================
 * MODULE: pages/Settings.jsx (Trang Quản trị Hệ thống, Cache Giọng & Mạng LAN)
 * ĐÂY LÀ MODULE GÌ:
 *   Cung cấp bảng điều khiển hệ thống tập trung theo tông Xanh Biển Nhẹ ổn định:
 *   - Hiển thị danh sách đường dẫn mạng LAN để các máy cùng Wi-Fi/Switch kết nối vào.
 *   - Hiển thị trạng thái phần cứng (CPU / GPU NVIDIA) và dung lượng bộ nhớ đệm giọng.
 * ============================================================================
 */

import { useEffect, useState } from 'react';
import { Settings2, Wifi, RefreshCw, Copy, Check, Trash2, Cpu } from 'lucide-react';
import { apiFetch, getCustomApiBase, setCustomApiBase } from '../services/api';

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

  const reloadStatus = async () => {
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
      window.prompt('Sao chép đường dẫn mạng LAN:', url);
    }
  };

  const handleClearCache = async () => {
    setClearingCache(true);
    try {
      const res = await apiFetch('/api/cache/clear', { method: 'POST' });
      if (res.ok) {
        alert('Đã dọn sạch bộ nhớ đệm giọng mẫu! Hệ thống sẽ trích xuất lại mẫu ở lần tạo kế tiếp.');
        await reloadStatus();
      }
    } catch {
      alert('Không thể kết nối máy chủ.');
    } finally {
      setClearingCache(false);
    }
  };

  const handleSaveApiBase = () => {
    setCustomApiBase(apiBaseInput);
    reloadStatus();
    alert(
      apiBaseInput.trim()
        ? `Đã lưu địa chỉ máy chủ tùy chỉnh: ${apiBaseInput.trim()}`
        : 'Đã đặt lại chế độ Tự động cùng cổng Production (Khuyên dùng).'
    );
  };

  return (
    <div style={{ maxWidth: '860px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
          <Settings2 size={22} color="#38bdf8" />
          <div>
            <h1 style={{ fontSize: '1.25rem', fontWeight: 700, color: '#f0f9ff' }}>Cấu hình Hệ thống & Mạng LAN</h1>
            <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
              Quản lý kết nối nội bộ, thiết bị tính toán và bộ nhớ đệm đặc trưng giọng nói
            </p>
          </div>
        </div>

        <button type="button" onClick={reloadStatus} className="btn-secondary">
          <RefreshCw size={14} className={loading ? 'loader' : ''} />
          <span>Làm mới trạng thái</span>
        </button>
      </div>

      <div className="studio-card">
        <div className="section-header">
          <div className="section-title">
            <Wifi size={16} color="#38bdf8" />
            <span>Địa chỉ Truy cập qua Mạng LAN (Wi-Fi / Ethernet nội bộ)</span>
          </div>
        </div>

        {status?.lan_urls?.length > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
            <p style={{ fontSize: '0.83rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
              Mở địa chỉ dưới đây trên trình duyệt của máy tính hoặc điện thoại khác cùng mạng LAN. Bản Production phục vụ chung Web UI và API trên 1 cổng duy nhất:
            </p>
            {status.lan_urls.map((url) => (
              <div
                key={url}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '0.6rem 0.9rem',
                  borderRadius: '10px',
                  background: 'rgba(14, 165, 233, 0.09)',
                  border: '1px solid rgba(56, 189, 248, 0.28)',
                }}
              >
                <code style={{ color: '#bae6fd', fontSize: '0.9rem' }}>{url}</code>
                <button
                  type="button"
                  onClick={() => handleCopy(url)}
                  className="btn-secondary"
                  style={{ background: '#0284c7', borderColor: '#0ea5e9', color: '#fff' }}
                >
                  {copiedUrl === url ? <Check key="ok" size={13} /> : <Copy key="cp" size={13} />}
                  <span>{copiedUrl === url ? 'Đã chép' : 'Sao chép'}</span>
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p style={{ fontSize: '0.84rem', color: '#fca5a5' }}>
            {loading ? 'Đang dò danh sách địa chỉ IP mạng LAN...' : 'Chưa kết nối được máy chủ để lấy địa chỉ LAN.'}
          </p>
        )}
      </div>

      <div className="studio-card">
        <div className="section-header">
          <div className="section-title">
            <Cpu size={16} color="#2dd4bf" />
            <span>Động cơ AI & Bộ nhớ đệm Giọng mẫu</span>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '0.7rem', alignItems: 'center', marginBottom: '0.9rem' }}>
          <input
            type="text"
            className="control-input"
            readOnly
            value={
              status
                ? `OmniVoice • Thiết bị: ${(status.active_device || 'cpu').toUpperCase()} ${status.gpu_name ? `(${status.gpu_name})` : ''} • Đã cache: ${status.cached_prompts || 0} giọng`
                : 'Đang kiểm tra trạng thái mô hình...'
            }
          />
          <button
            type="button"
            onClick={handleClearCache}
            disabled={clearingCache || !status}
            className="btn-secondary"
            style={{ height: '38px', color: '#fca5a5', borderColor: 'rgba(248, 113, 113, 0.35)' }}
          >
            <Trash2 size={14} />
            <span>Xóa Cache Giọng</span>
          </button>
        </div>

        <div>
          <label className="field-label">Máy chủ API tùy chỉnh (Mặc định để trống để tự động cùng cổng)</label>
          <div style={{ display: 'flex', gap: '0.65rem' }}>
            <input
              type="text"
              className="control-input"
              placeholder="Mặc định để trống (Khuyên dùng)"
              value={apiBaseInput}
              onChange={(e) => setApiBaseInput(e.target.value)}
            />
            <button
              type="button"
              onClick={handleSaveApiBase}
              className="btn-secondary"
              style={{ padding: '0 1.2rem', background: 'rgba(14, 165, 233, 0.20)', borderColor: 'rgba(56, 189, 248, 0.40)', color: '#f0f9ff' }}
            >
              Lưu
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
