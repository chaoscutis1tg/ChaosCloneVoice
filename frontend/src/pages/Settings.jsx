/**
 * ============================================================================
 * MODULE: pages/Settings.jsx (Trang Quản trị Hệ thống, Cache Giọng & Mạng LAN)
 * ĐÂY LÀ MODULE GÌ:
 *   Cung cấp bảng điều khiển hệ thống tập trung:
 *   - Hiển thị danh sách đường dẫn mạng LAN để các máy cùng Wi-Fi/Switch kết nối vào.
 *   - Hiển thị trạng thái phần cứng (CPU / GPU NVIDIA) và dung lượng bộ nhớ đệm giọng.
 *   - Cho phép xóa bộ nhớ đệm đặc trưng giọng (`samples/.prompt_cache/`) khi thay file mẫu.
 *
 * HƯỚNG PHÁT TRIỂN TIẾP:
 *   - Thêm tính năng Sao lưu / Khôi phục trọn gói thư mục nhân vật (`samples/`) ra file ZIP.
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
            <div style={{ maxWidth: '880px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                  <Settings2 size={24} color="var(--primary-hover)" />
                  <div>
                    <h1 style={{ fontSize: '1.35rem', fontWeight: 700 }}>Cấu hình Hệ thống & Mạng LAN</h1>
                    <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                      Quản lý kết nối nội bộ, thiết bị tính toán và bộ nhớ đệm đặc trưng giọng nói
                    </p>
                  </div>
                </div>

                  <button type="button" onClick={reloadStatus} className="btn-secondary">
                    <RefreshCw size={14} className={loading ? 'loader' : ''} />
                    <span>Làm mới trạng thái</span>
                  </button>
              </div>

                        {/* Khối Kết nối Mạng LAN */}
                        <div className="studio-card">
                          <div className="section-header">
                            <div className="section-title">
                              <Wifi size={17} color="#22d3ee" />
                              <span>Địa chỉ Truy cập qua Mạng LAN (Wi-Fi / Ethernet nội bộ)</span>
                            </div>
                          </div>

                          {status?.lan_urls?.length > 0 ? (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                              <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
                                Mở địa chỉ dưới đây trên trình duyệt của máy tính hoặc điện thoại khác cùng mạng LAN. Bản Production đã gộp chung Web UI và API trên cùng 1 cổng nên không lo lỗi lệch cổng:
                              </p>
                              {status.lan_urls.map((url) => (
                                <div
                                  key={url}
                                  style={{
                                    display: 'flex',
                                    justifyContent: 'space-between',
                                    alignItems: 'center',
                                    padding: '0.65rem 0.95rem',
                                    borderRadius: '10px',
                                    background: 'rgba(139, 92, 246, 0.10)',
                                    border: '1px solid rgba(139, 92, 246, 0.30)',
                                  }}
                                >
                                  <code style={{ color: '#e9d5ff', fontSize: '0.92rem' }}>{url}</code>
                                  <button
                                    type="button"
                                    onClick={() => handleCopy(url)}
                                    className="btn-secondary"
                                    style={{ background: 'var(--primary)', borderColor: 'var(--primary)', color: '#fff' }}
                                  >
                                    {copiedUrl === url ? <Check key="ok" size={13} /> : <Copy key="cp" size={13} />}
                                    <span>{copiedUrl === url ? 'Đã chép' : 'Sao chép'}</span>
                                  </button>
                                </div>
            ))}
                        </div>
                        ) : (
                        <p style={{ fontSize: '0.85rem', color: '#fda4af' }}>
                          {loading ? 'Đang dò danh sách địa chỉ IP mạng LAN...' : 'Chưa kết nối được máy chủ để lấy địa chỉ LAN.'}
                        </p>
        )}
                    </div>

                      {/* Khối Phần cứng & Cache */}
                      <div className="studio-card">
                        <div className="section-header">
                          <div className="section-title">
                            <Cpu size={17} color="#a78bfa" />
                            <span>Động cơ AI & Bộ nhớ đệm Giọng mẫu</span>
                          </div>
                        </div>

                        <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '0.75rem', alignItems: 'center', marginBottom: '1rem' }}>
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
                            style={{ height: '40px', color: '#fda4af', borderColor: 'rgba(244, 63, 94, 0.35)' }}
                          >
                            <Trash2 size={14} />
                            <span>Xóa Cache Giọng</span>
                          </button>
                        </div>

                          <div>
                            <label className="field-label">Máy chủ API tùy chỉnh (Nâng cao — mặc định để trống để tự động cùng cổng)</label>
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
                                style={{ padding: '0 1.2rem', background: 'rgba(139, 92, 246, 0.22)', color: '#fff' }}
                              >
                                Lưu
                              </button>
                            </div>
                          </div>
                        </div>
                    </div>
                    );
}
