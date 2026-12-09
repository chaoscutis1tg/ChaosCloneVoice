/**
 * ============================================================================
 * MODULE: pages/Settings.jsx (Cài Đặt Hệ Thống, Mạng Nội Bộ & Tùy Chọn Phòng Thu)
 * ĐÂY LÀ MODULE GÌ:
 *   Trang Cài đặt Hệ thống sạch gọn, dễ hiểu dành cho người dùng ChaoStudio:
 *   1. Trạng thái Hệ thống & Phần cứng (kèm lối tắt xem License trên Header).
 *   2. Chia sẻ sử dụng chung qua Mạng nội bộ (LAN / Wi-Fi).
 *   3. Từ điển Phát âm riêng dùng chung toàn phòng thu.
 *   4. Tùy chọn mặc định khi mở Phòng Thu Giọng AI.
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
  BookOpen,
  Plus,
  KeyRound,
  Monitor,
} from 'lucide-react';
import {
  apiFetch,
  copyTextSafe,
  DEFAULT_STUDIO_PREFS,
  loadStudioPreferences,
  saveStudioPreferences,
  VOICE_FX_OPTIONS,
} from '../services/api';

export default function Settings() {
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [copiedText, setCopiedText] = useState('');
  const [clearingCache, setClearingCache] = useState(false);
  const [cacheDone, setCacheDone] = useState(false);
  const [creatingShortcut, setCreatingShortcut] = useState(false);
  const [shortcutDone, setShortcutDone] = useState(false);
  const [previewEdition, setPreviewEdition] = useState(() => window.__chaos_preview_edition || '');

  // Tùy chọn mặc định của Phòng Thu
  const [prefs, setPrefs] = useState(() => loadStudioPreferences());
  const [prefsSaved, setPrefsSaved] = useState(false);

  // Từ điển phát âm riêng dùng chung toàn mạng nội bộ
  const [dictEntries, setDictEntries] = useState([]);
  const [dictLoading, setDictLoading] = useState(true);
  const [dictSaving, setDictSaving] = useState(false);
  const [dictSavedDone, setDictSavedDone] = useState(false);
  const [newTerm, setNewTerm] = useState('');
  const [newPron, setNewPron] = useState('');
  const [newNote, setNewNote] = useState('');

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

  useEffect(() => {
    let active = true;
    const poll = async () => {
      const data = await fetchStatusData();
      if (active) {
        setStatus(data);
        setLoading(false);
      }
    };
    const loadDict = async () => {
      try {
        const res = await apiFetch('/api/pronunciation-dict');
        if (active && res.ok) {
          const data = await res.json();
          setDictEntries(Array.isArray(data.entries) ? data.entries : []);
        }
      } catch {
        // ignore
      } finally {
        if (active) setDictLoading(false);
      }
    };
    poll();
    loadDict();
    const timer = setInterval(poll, 3500);
    const onPreviewChange = (ev) => setPreviewEdition(ev.detail || '');
    window.addEventListener('chaostudio-preview-changed', onPreviewChange);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener('chaostudio-preview-changed', onPreviewChange);
    };
  }, [fetchStatusData]);

  const handleCopy = async (val, tag) => {
    const ok = await copyTextSafe(val);
    if (ok) {
      setCopiedText(tag || val);
      setTimeout(() => setCopiedText(''), 2200);
    }
  };

  const handleCreateDesktopShortcut = async () => {
    if (creatingShortcut) return;
    setCreatingShortcut(true);
    try {
      const res = await apiFetch('/api/desktop/shortcut', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Không thể tạo biểu tượng Desktop.');
      setShortcutDone(true);
      setTimeout(() => setShortcutDone(false), 3000);
    } catch (err) {
      alert(err.message || 'Chỉ có thể tạo biểu tượng Desktop trên máy cài đặt chính.');
    } finally {
      setCreatingShortcut(false);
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

  const persistPronunciationEntries = async (nextList) => {
    setDictSaving(true);
    try {
      const res = await apiFetch('/api/pronunciation-dict', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entries: nextList }),
      });
      if (!res.ok) throw new Error('Lưu từ điển thất bại');
      const data = await res.json();
      setDictEntries(Array.isArray(data.entries) ? data.entries : nextList);
      setDictSavedDone(true);
      setTimeout(() => setDictSavedDone(false), 2400);
    } catch {
      alert('Không thể lưu Từ điển phát âm. Hãy kiểm tra kết nối máy chủ start.bat!');
    } finally {
      setDictSaving(false);
    }
  };

  const handleAddDictEntry = async () => {
    const t = newTerm.trim();
    const p = newPron.trim();
    if (!t || !p) return;
    const filtered = dictEntries.filter((e) => e.term.toLowerCase() !== t.toLowerCase());
    const nextList = [
      { term: t, pronunciation: p, enabled: true, note: newNote.trim() },
      ...filtered,
    ];
    setDictEntries(nextList);
    setNewTerm('');
    setNewPron('');
    setNewNote('');
    await persistPronunciationEntries(nextList);
  };

  const handleToggleDictEntry = async (idx) => {
    const nextList = dictEntries.map((item, i) =>
      i === idx ? { ...item, enabled: !item.enabled } : item
    );
    setDictEntries(nextList);
    await persistPronunciationEntries(nextList);
  };

  const handleRemoveDictEntry = async (idx) => {
    const nextList = dictEntries.filter((_, i) => i !== idx);
    setDictEntries(nextList);
    await persistPronunciationEntries(nextList);
  };

  const isOnline = Boolean(status);
  const isModelReady = Boolean(status?.ready);
  const isDesktopSinglePc =
    previewEdition === 'desktop'
      ? true
      : previewEdition === 'web_lan'
        ? false
        : Boolean(status && (!status.lan_allowed || status.deployment_mode === 'desktop'));

  const showDesktopShortcutBtn = Boolean(
    status?.has_desktop_app && previewEdition !== 'web_lan' && (isDesktopSinglePc || status?.edition === 'publisher')
  );
  const dictStepNum = isDesktopSinglePc ? 2 : 3;
  const prefsStepNum = isDesktopSinglePc ? 3 : 4;
  const deviceLabel = status
    ? status.hardware_accelerated || status.acceleration_mode === 'gpu'
      ? `Card đồ họa rời: ${status.hardware_name || 'Đã bật tăng tốc'}`
      : `Vi xử lý tiêu chuẩn ${status.hardware_name ? `(${status.hardware_name})` : '(Tương thích mọi máy)'}`
    : 'Đang kiểm tra phần cứng...';

  return (
    <div style={{ maxWidth: '920px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1.05rem' }}>
      {/* Tiêu đề trang */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
          <div className="brand-badge" style={{ width: '36px', height: '36px' }}>
            <Settings2 size={19} />
          </div>
          <div>
            <h1 style={{ fontSize: 'clamp(1.12rem, 2.2vw, 1.28rem)', fontWeight: 700, color: '#f0f9ff' }}>
              {isDesktopSinglePc ? 'Cài Đặt Ứng Dụng ChaoStudio' : 'Cài Đặt Hệ Thống & Mạng Nội Bộ'}
            </h1>
            <p style={{ fontSize: '0.81rem', color: 'var(--text-muted)', marginTop: '0.1rem' }}>
              {isDesktopSinglePc
                ? 'Quản lý hiệu năng phần cứng, từ điển phát âm riêng và thiết lập mặc định trên máy tính này'
                : 'Quản lý kết nối chia sẻ mạng LAN nhiều máy, từ điển phát âm chung và thiết lập mặc định'}
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          {showDesktopShortcutBtn && (
            <button
              type="button"
              onClick={handleCreateDesktopShortcut}
              disabled={creatingShortcut}
              className="btn-secondary"
              style={{
                height: '36px',
                borderColor: shortcutDone ? 'rgba(16, 185, 129, 0.48)' : 'rgba(45, 212, 191, 0.35)',
                color: shortcutDone ? '#6ee7b7' : '#99f6e4',
              }}
              title="Tạo biểu tượng ứng dụng ChaoStudio ra ngoài màn hình chính Windows"
            >
              {shortcutDone ? <Check size={14} color="#10b981" /> : <Monitor size={14} color="#2dd4bf" />}
              <span>{shortcutDone ? 'Đã tạo Icon ra Desktop!' : 'Đưa Icon App ra Desktop'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent('chaostudio-open-license'))}
            className="btn-secondary"
            style={{ height: '36px' }}
          >
            <KeyRound size={14} color="#2dd4bf" />
            <span>Thông tin License</span>
          </button>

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
            <span>{cacheDone ? 'Đã dọn bộ nhớ tạm!' : 'Dọn bộ nhớ tạm'}</span>
          </button>

          <button type="button" onClick={reloadStatus} className="btn-secondary" style={{ height: '36px' }}>
            <RefreshCw size={14} className={loading ? 'loader' : ''} />
            <span>Làm mới</span>
          </button>
        </div>
      </div>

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
              Máy chủ ChaoStudio hiện đang tạm tắt (chưa mở cửa sổ start.bat)
            </strong>
            <span style={{ fontSize: '0.81rem', color: '#cbd5e1', lineHeight: 1.5 }}>
              Bạn hãy nhấp đúp mở file <strong>start.bat</strong> trong thư mục cài đặt phần mềm. Hệ thống sẽ tự động kết nối lại ngay khi bật lên.
            </span>
          </div>
        </div>
      )}

      {/* KHỐI 1: TỔNG QUAN TRẠNG THÁI HỆ THỐNG & PHẦN CỨNG */}
      <div className="studio-card">
        <div className="section-header" style={{ flexWrap: 'wrap' }}>
          <div className="section-title">
            <Cpu size={16} color="#2dd4bf" />
            <span>1. Trạng thái Hoạt động & Phần cứng</span>
          </div>
          <span
            className="readonly-badge"
            style={{
              color: isDesktopSinglePc ? '#99f6e4' : '#7dd3fc',
              borderColor: isDesktopSinglePc ? 'rgba(45, 212, 191, 0.36)' : 'rgba(56, 189, 248, 0.36)',
            }}
          >
            {isDesktopSinglePc ? 'Chế độ Ứng dụng • Chỉ 1 Máy' : 'Chế độ Web • Hỗ trợ Mạng LAN'}
          </span>
        </div>

        <div className="metrics-grid">
          <div className="metric-tile">
            <span className="metric-label">Trạng thái Phòng Thu</span>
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
                  fontFamily: 'inherit',
                  fontSize: '0.9rem',
                  color: isModelReady ? '#6ee7b7' : isOnline ? '#fde68a' : '#fca5a5',
                }}
              >
                {isModelReady
                  ? 'Sẵn sàng hoạt động'
                  : isOnline
                    ? 'Đang khởi động hệ thống...'
                    : 'Đang chờ bật start.bat'}
              </span>
            </div>
            <span className="metric-sub">
              {status?.active_job ? 'Đang xử lý tạo giọng chạy ngầm' : 'Hỗ trợ xử lý chạy ngầm ổn định'}
            </span>
          </div>

          <div className="metric-tile">
            <span className="metric-label">Tăng tốc Phần cứng</span>
            <span className="metric-value" style={{ fontFamily: 'inherit', fontSize: '0.9rem', color: '#7dd3fc' }}>
              {isOnline ? (status.hardware_accelerated ? 'Tăng tốc Đồ họa Rời' : 'Chế độ Tiêu chuẩn') : '—'}
            </span>
            <span className="metric-sub" style={{ whiteSpace: 'normal', lineHeight: 1.38 }} title={deviceLabel}>
              {deviceLabel}
            </span>
          </div>

          <div className="metric-tile">
            <span className="metric-label">Kho Giọng Nhân vật</span>
            <span className="metric-value" style={{ fontFamily: 'inherit', fontSize: '0.92rem', color: '#e0f2fe' }}>
              {isOnline ? `${status.total_profiles ?? 0} nhân vật` : '—'}
            </span>
            <span className="metric-sub">
              {isOnline ? `Bộ nhớ đệm sẵn sàng: ${status.cached_prompts || 0} giọng` : 'Tự động tối ưu tốc độ tạo giọng'}
            </span>
          </div>
        </div>
      </div>

      {/* KHỐI 2: CHIA SẺ SỬ DỤNG QUA MẠNG NỘI BỘ (CHỈ HIỂN THỊ Ở BẢN WEB MẠNG LAN, ẨN HOÀN TOÀN Ở BẢN APP 1 MÁY) */}
      {!isDesktopSinglePc && (
      <div className="studio-card">
        <div className="section-header">
          <div className="section-title">
            <Wifi size={16} color="#38bdf8" />
            <span>2. Mở Phòng Thu trên Máy tính & Điện thoại khác cùng Mạng nội bộ (LAN)</span>
          </div>
          {status?.firewall?.multi_subnet && (
            <span className="readonly-badge" style={{ color: '#6ee7b7', borderColor: 'rgba(16, 185, 129, 0.35)', background: 'rgba(16, 185, 129, 0.10)' }}>
              <ShieldCheck size={11} />
              <span>Đã mở kết nối mạng nội bộ</span>
            </span>
          )}
        </div>

        {loading ? (
          <div className="skeleton-shimmer" style={{ height: '54px' }} />
        ) : isOnline && status?.lan_urls?.length > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.68rem' }}>
            <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
              Sao chép đường dẫn dưới đây rồi dán vào trình duyệt trên <strong>máy tính khác, máy tính bảng hoặc điện thoại</strong> trong cùng văn phòng để sử dụng chung Kho Giọng ngay mà không cần cài thêm:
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
                    onClick={() => handleCopy(item.url, item.url)}
                    className="btn-secondary"
                    style={{
                      height: '34px',
                      background: copiedText === item.url ? 'rgba(16, 185, 129, 0.22)' : '#0284c7',
                      borderColor: copiedText === item.url ? 'rgba(16, 185, 129, 0.5)' : '#0ea5e9',
                      color: '#ffffff',
                    }}
                  >
                    {copiedText === item.url ? <Check key="ok" size={13} /> : <Copy key="cp" size={13} />}
                    <span>{copiedText === item.url ? 'Đã sao chép!' : 'Sao chép Link'}</span>
                  </button>
                </div>
              </div>
            ))}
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
              {isOnline ? (
                <>
                  Đường dẫn chia sẻ mạng nội bộ sẽ tự động hiển thị khi kích hoạt License Key gói{' '}
                  <strong>Bản Web Mạng LAN</strong> trên máy chủ này.
                </>
              ) : (
                <>
                  Đường dẫn chia sẻ mạng nội bộ sẽ tự động hiển thị ngay khi máy chủ{' '}
                  <strong>start.bat</strong> hoạt động.
                </>
              )}
            </span>
          </div>
        )}
      </div>
      )}

      {/* KHỐI TỪ ĐIỂN PHÁT ÂM RIÊNG */}
      <div className="studio-card">
        <div className="section-header" style={{ flexWrap: 'wrap' }}>
          <div className="section-title">
            <BookOpen size={16} color="#38bdf8" />
            <span>{dictStepNum}. Từ Điển Phát Âm Riêng ({dictEntries.length} từ)</span>
          </div>
          {dictSavedDone && (
            <span className="readonly-badge" style={{ color: '#6ee7b7', borderColor: 'rgba(16, 185, 129, 0.4)', background: 'rgba(16, 185, 129, 0.12)' }}>
              <Check size={11} />
              <span>Đã lưu thành công</span>
            </span>
          )}
        </div>

        <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.48, marginBottom: '0.75rem' }}>
          Dạy phần mềm cách đọc chuẩn cho <strong>tên riêng nước ngoài, danh xưng nhân vật hoặc từ viết tắt</strong> để giọng đọc luôn phát âm thống nhất:
        </p>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(110px, 1fr) minmax(130px, 1.2fr) minmax(110px, 1fr) auto',
            gap: '0.5rem',
            alignItems: 'end',
            marginBottom: '0.75rem',
          }}
        >
          <div>
            <label className="field-label">Từ viết trong kịch bản</label>
            <input
              type="text"
              data-no-vn-ime="true"
              placeholder="VD: NPC, Sasuke..."
              value={newTerm}
              onChange={(e) => setNewTerm(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleAddDictEntry();
              }}
              className="control-input"
              style={{ height: '36px', fontSize: '0.81rem' }}
            />
          </div>

          <div>
            <label className="field-label">Cách đọc Tiếng Việt</label>
            <input
              type="text"
              placeholder="VD: en pi xi, sa su kê..."
              value={newPron}
              onChange={(e) => setNewPron(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleAddDictEntry();
              }}
              className="control-input"
              style={{ height: '36px', fontSize: '0.81rem' }}
            />
          </div>

          <div>
            <label className="field-label">Ghi chú (Tùy chọn)</label>
            <input
              type="text"
              placeholder="VD: Tên nhân vật"
              value={newNote}
              onChange={(e) => setNewNote(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleAddDictEntry();
              }}
              className="control-input"
              style={{ height: '36px', fontSize: '0.81rem' }}
            />
          </div>

          <button
            type="button"
            onClick={handleAddDictEntry}
            disabled={dictSaving || !newTerm.trim() || !newPron.trim()}
            className="btn-secondary"
            style={{
              height: '36px',
              padding: '0 0.85rem',
              background: 'rgba(14, 165, 233, 0.22)',
              borderColor: 'rgba(56, 189, 248, 0.48)',
              color: '#f0f9ff',
            }}
          >
            <Plus size={14} />
            <span>Thêm từ</span>
          </button>
        </div>

        {dictLoading ? (
          <div className="skeleton-shimmer" style={{ height: '72px' }} />
        ) : dictEntries.length === 0 ? (
          <div style={{ fontSize: '0.79rem', color: 'var(--text-muted)', padding: '0.6rem 0' }}>
            Chưa có từ điển riêng nào. Bạn có thể thêm từ mới ở khung phía trên.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.42rem', maxHeight: '260px', overflowY: 'auto' }}>
            {dictEntries.map((entry, idx) => (
              <div
                key={`${entry.term}-${idx}`}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '0.5rem',
                  padding: '0.48rem 0.72rem',
                  borderRadius: '8px',
                  background: entry.enabled ? 'rgba(14, 165, 233, 0.08)' : 'rgba(8, 15, 26, 0.55)',
                  border: `1px solid ${entry.enabled ? 'rgba(56, 189, 248, 0.26)' : 'rgba(148, 163, 184, 0.14)'}`,
                  opacity: entry.enabled ? 1 : 0.68,
                }}
              >
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', cursor: 'pointer', flex: 1, minWidth: '200px' }}>
                  <input
                    type="checkbox"
                    checked={Boolean(entry.enabled)}
                    onChange={() => handleToggleDictEntry(idx)}
                    style={{ width: '15px', height: '15px', accentColor: '#0ea5e9', flexShrink: 0 }}
                  />
                  <code style={{ color: '#7dd3fc', fontWeight: 700, fontSize: '0.83rem' }}>
                    {entry.term}
                  </code>
                  <span style={{ color: 'var(--text-muted)', fontSize: '0.78rem' }}>&rarr;</span>
                  <span style={{ color: '#e0f2fe', fontWeight: 600, fontSize: '0.83rem' }}>
                    "{entry.pronunciation}"
                  </span>
                  {entry.note && (
                    <span style={{ color: 'var(--text-muted)', fontSize: '0.73rem' }}>
                      ({entry.note})
                    </span>
                  )}
                </label>

                <button
                  type="button"
                  onClick={() => handleRemoveDictEntry(idx)}
                  disabled={dictSaving}
                  className="btn-secondary"
                  style={{
                    padding: '0.2rem 0.45rem',
                    fontSize: '0.7rem',
                    color: '#fca5a5',
                    borderColor: 'rgba(248, 113, 113, 0.25)',
                  }}
                  title="Xóa từ này"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* KHỐI TÙY CHỌN MẶC ĐỊNH CHO PHÒNG THU */}
      <div className="studio-card">
        <div className="section-header">
          <div className="section-title">
            <Sliders size={16} color="#2dd4bf" />
            <span>{prefsStepNum}. Thiết lập Mặc định khi mở Phòng Thu</span>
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
                <option value="natural">Tự nhiên — Mượt mà & Tự nhiên nhất (Khuyên dùng)</option>
                <option value="similarity">Bám sát mẫu — Giống giọng gốc nhất</option>
                <option value="studio">Phòng thu Pro — Độ nét & chi tiết cao</option>
              </select>
            </div>

            <div>
              <label className="field-label">Không gian âm thanh mặc định</label>
              <select
                className="control-select"
                value={prefs.defaultVoiceFx || 'clean'}
                onChange={(e) => setPrefs((p) => ({ ...p, defaultVoiceFx: e.target.value }))}
              >
                {VOICE_FX_OPTIONS.map((fx) => (
                  <option key={fx.id} value={fx.id}>
                    {fx.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="responsive-2col">
            <div>
              <label className="field-label">Chế độ tăng tốc phần cứng ưu tiên</label>
              <select
                className="control-select"
                value={prefs.defaultDevice}
                onChange={(e) => setPrefs((p) => ({ ...p, defaultDevice: e.target.value }))}
              >
                <option value="auto">Tự động tối ưu theo thiết bị</option>
                <option value="gpu">Ưu tiên Card đồ họa rời (Tốc độ cao)</option>
                <option value="cpu">Vi xử lý tiêu chuẩn (Tiết kiệm bộ nhớ)</option>
              </select>
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.76rem', marginBottom: '0.3rem' }}>
                <span style={{ color: 'var(--text-muted)' }}>Tốc độ đọc mặc định</span>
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
          </div>

          <div className="responsive-2col" style={{ gap: '0.6rem' }}>
            <label className="toggle-row">
              <span style={{ color: '#e2e8f0' }}>Cân bằng âm lượng đồng đều chuẩn YouTube / TikTok</span>
              <input
                type="checkbox"
                checked={prefs.normalizeLufs ?? true}
                onChange={(e) => setPrefs((p) => ({ ...p, normalizeLufs: e.target.checked }))}
                style={{ width: '15px', height: '15px', accentColor: '#0ea5e9', flexShrink: 0 }}
              />
            </label>

            <label className="toggle-row">
              <span style={{ color: '#e2e8f0' }}>Tự động phát ngay khi tạo xong câu đơn</span>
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
              <span style={{ color: '#e2e8f0' }}>Tự động cân bằng độ ấm theo màu giọng mẫu gốc</span>
              <input
                type="checkbox"
                checked={prefs.timbreMatch}
                onChange={(e) => setPrefs((p) => ({ ...p, timbreMatch: e.target.checked }))}
                style={{ width: '15px', height: '15px', accentColor: '#0ea5e9', flexShrink: 0 }}
              />
            </label>

            <label className="toggle-row">
              <span style={{ color: '#e2e8f0' }}>Tự động lọc tạp âm nền phòng thu thông minh</span>
              <input
                type="checkbox"
                checked={prefs.denoise}
                onChange={(e) => setPrefs((p) => ({ ...p, denoise: e.target.checked }))}
                style={{ width: '15px', height: '15px', accentColor: '#0ea5e9', flexShrink: 0 }}
              />
            </label>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <label className="toggle-row" style={{ flex: 1 }}>
                <span style={{ color: '#e2e8f0' }}>Giữ màu giọng đồng nhất xuyên suốt</span>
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
                style={{ width: '86px', height: '38px', textAlign: 'center' }}
                title="Mã số cố định màu giọng đọc"
              />
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', flexWrap: 'wrap', gap: '0.6rem', paddingTop: '0.2rem' }}>
            <button
              type="button"
              onClick={handleResetPrefs}
              className="btn-secondary"
              style={{ height: '38px', padding: '0 0.95rem' }}
            >
              <RotateCcw size={14} />
              <span>Khôi phục mặc định</span>
            </button>

            <button
              type="button"
              onClick={handleSavePrefs}
              className="btn-generate"
              style={{ width: 'auto', height: '38px', padding: '0 1.35rem', fontSize: '0.84rem' }}
            >
              {prefsSaved ? <Check size={15} /> : <Save size={15} />}
              <span>{prefsSaved ? 'Đã lưu Thiết lập!' : 'Lưu Thiết Lập Mặc Định'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
