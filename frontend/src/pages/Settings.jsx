/**
 * ============================================================================
 * MODULE: pages/Settings.jsx
 * Cài Đặt Hệ Thống, Mạng Nội Bộ LAN, Từ Điển Phát Âm & Mặc Định (Pastel Fox v2)
 * ============================================================================
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Wifi,
  RefreshCw,
  Copy,
  Check,
  Trash2,
  Cpu,
  ShieldCheck,
  AlertTriangle,
  Save,
  RotateCcw,
  ExternalLink,
  HardDrive,
  Server,
  BookOpen,
  Plus,
  KeyRound,
  Monitor,
  ArrowUpCircle,
  Download,
  Upload,
  Archive,
  Loader2,
  ShieldAlert,
  Filter,
  Code2,
  FileText,
} from 'lucide-react';
import { ChaoIcon } from '../components/brand';
import { chaoAsset } from '../components/brand/assetPaths';
import ChaoAiSettingsCard from '../components/ChaoAiSettingsCard';
import {
  apiFetch,
  buildApiUrl,
  copyTextSafe,
  DEFAULT_STUDIO_PREFS,
  loadStudioPreferences,
  PAUSE_SCALE_OPTIONS,
  PLATFORM_LUFS_OPTIONS,
  resolveDisplayBuildVersion,
  saveStudioPreferences,
  VOICE_FX_OPTIONS,
} from '../services/api';
import { useChaoTheme } from '../utils/theme';

export default function Settings() {
  const { theme, setTheme } = useChaoTheme();
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [copiedText, setCopiedText] = useState('');
  const [clearingCache, setClearingCache] = useState(false);
  const [cacheDone, setCacheDone] = useState(false);
  const [creatingShortcut, setCreatingShortcut] = useState(false);
  const [shortcutDone, setShortcutDone] = useState(false);
  const [noticeMsg, setNoticeMsg] = useState('');
  const [previewEdition, setPreviewEdition] = useState(() => window.__chaos_preview_edition || '');
  const [updateSummary, setUpdateSummary] = useState(null);
  const [checkingVer, setCheckingVer] = useState(false);

  const [prefs, setPrefs] = useState(() => loadStudioPreferences());
  const [prefsSaved, setPrefsSaved] = useState(false);

  const [dictEntries, setDictEntries] = useState([]);
  const [dictLoading, setDictLoading] = useState(true);
  const [dictSaving, setDictSaving] = useState(false);
  const [dictSavedDone, setDictSavedDone] = useState(false);
  const [newTerm, setNewTerm] = useState('');
  const [newPron, setNewPron] = useState('');
  const [newNote, setNewNote] = useState('');
  const [restoringBackup, setRestoringBackup] = useState(false);
  const [backupFeedback, setBackupFeedback] = useState('');
  const backupFileInputRef = useRef(null);

  const [filterCfg, setFilterCfg] = useState({
    anti_scam_enabled: true,
    anti_scam_locked_by_key: false,
    safe_word_mode: 'warn_suggest',
    groups: {
      tiktok_youtube: true,
      violence_blood: true,
      gambling_finance: true,
      custom: true,
    },
    rules: [],
    group_labels: {},
  });
  const [filterLoading, setFilterLoading] = useState(true);
  const [filterSaving, setFilterSaving] = useState(false);
  const [filterSavedDone, setFilterSavedDone] = useState(false);
  const [newRuleGroup, setNewRuleGroup] = useState('custom');
  const [newRuleTerm, setNewRuleTerm] = useState('');
  const [newRuleRep, setNewRuleRep] = useState('');

  const [botSnippetLang, setBotSnippetLang] = useState('python');
  const [showApiMdPreview, setShowApiMdPreview] = useState(false);
  const [apiMdContent, setApiMdContent] = useState('');
  const [loadingApiMd, setLoadingApiMd] = useState(false);
  const [botMonitor, setBotMonitor] = useState(null);
  const [showBotLogs, setShowBotLogs] = useState(false);
  const [updatingBotCfg, setUpdatingBotCfg] = useState(false);
  const [clearingBotCache, setClearingBotCache] = useState(false);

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
      try {
        const mRes = await apiFetch('/api/system/bot-monitor');
        if (active && mRes.ok) {
          const mData = await mRes.json();
          setBotMonitor(mData);
        }
      } catch {
        // ignore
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
    const loadContentFilters = async () => {
      try {
        const res = await apiFetch('/api/content-filters');
        if (active && res.ok) {
          const cf = await res.json();
          setFilterCfg((prev) => ({ ...prev, ...cf }));
        }
      } catch {
        // ignore
      } finally {
        if (active) setFilterLoading(false);
      }
    };
    loadContentFilters();
    const loadUpdateState = async () => {
      try {
        const res = await apiFetch('/api/system/update/check');
        if (active && res.ok) {
          const uData = await res.json();
          setUpdateSummary(uData);
        }
      } catch {
        // ignore offline
      }
    };
    loadUpdateState();
    const timer = setInterval(poll, 3500);
    const onPreviewChange = (ev) => setPreviewEdition(ev.detail || '');
    const onUpdateBroadcast = (ev) => {
      if (ev?.detail) setUpdateSummary(ev.detail);
    };
    window.addEventListener('chaostudio-preview-changed', onPreviewChange);
    window.addEventListener('chaostudio-update-info', onUpdateBroadcast);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener('chaostudio-preview-changed', onPreviewChange);
      window.removeEventListener('chaostudio-update-info', onUpdateBroadcast);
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
    setNoticeMsg('');
    try {
      const res = await apiFetch('/api/desktop/shortcut', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Không thể tạo biểu tượng Desktop.');
      setShortcutDone(true);
      setTimeout(() => setShortcutDone(false), 3000);
    } catch (err) {
      setNoticeMsg(err.message || 'Chỉ có thể tạo biểu tượng Desktop trên máy cài đặt chính.');
    } finally {
      setCreatingShortcut(false);
    }
  };

  const handleClearCache = async () => {
    if (clearingCache) return;
    setClearingCache(true);
    setNoticeMsg('');
    try {
      const res = await apiFetch('/api/cache/clear', { method: 'POST' });
      if (res.ok) {
        setCacheDone(true);
        setTimeout(() => setCacheDone(false), 2500);
        await reloadStatus();
      }
    } catch {
      setNoticeMsg('Chưa kết nối được máy chủ ChaoStudio.');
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
    setNoticeMsg('');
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
      setNoticeMsg('Không thể lưu Từ điển phát âm. Vui lòng kiểm tra kết nối máy chủ.');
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

  const persistContentFilters = async (patchPayload) => {
    setFilterSaving(true);
    setNoticeMsg('');
    try {
      const res = await apiFetch('/api/content-filters', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patchPayload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Lưu cấu hình bộ lọc thất bại');
      setFilterCfg((prev) => ({ ...prev, ...data }));
      setFilterSavedDone(true);
      setTimeout(() => setFilterSavedDone(false), 2200);
    } catch (err) {
      setNoticeMsg(err.message || 'Không thể lưu cấu hình Bộ lọc nội dung.');
    } finally {
      setFilterSaving(false);
    }
  };

  const handleAddFilterRule = async () => {
    const term = newRuleTerm.trim();
    const rep = newRuleGroup === 'anti_scam' ? '' : newRuleRep.trim();
    if (!term || (newRuleGroup !== 'anti_scam' && !rep)) return;
    const existing = Array.isArray(filterCfg.rules) ? filterCfg.rules : [];
    const others = existing.filter(
      (r) => !(r.group === newRuleGroup && String(r.term || '').toLowerCase() === term.toLowerCase())
    );
    const nextRules = [
      { term, replacement: rep, group: newRuleGroup, enabled: true },
      ...others,
    ];
    setNewRuleTerm('');
    setNewRuleRep('');
    await persistContentFilters({ rules: nextRules });
  };

  const handleToggleFilterRule = async (idx) => {
    const existing = Array.isArray(filterCfg.rules) ? filterCfg.rules : [];
    const nextRules = existing.map((r, i) => (i === idx ? { ...r, enabled: !r.enabled } : r));
    await persistContentFilters({ rules: nextRules });
  };

  const handleDeleteFilterRule = async (idx) => {
    const existing = Array.isArray(filterCfg.rules) ? filterCfg.rules : [];
    const nextRules = existing.filter((_, i) => i !== idx);
    await persistContentFilters({ rules: nextRules });
  };

  const handleResetContentFilters = async () => {
    setFilterSaving(true);
    try {
      const res = await apiFetch('/api/content-filters/reset', { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        setFilterCfg((prev) => ({ ...prev, ...data }));
        setFilterSavedDone(true);
        setTimeout(() => setFilterSavedDone(false), 2200);
      }
    } finally {
      setFilterSaving(false);
    }
  };

  const handleRestoreBackupZip = async (e) => {
    const chosen = e.target.files?.[0];
    e.target.value = '';
    if (!chosen || restoringBackup) return;
    setRestoringBackup(true);
    setBackupFeedback('');
    setNoticeMsg('');
    try {
      const fd = new FormData();
      fd.append('file', chosen);
      const res = await apiFetch('/api/system/backup/restore', {
        method: 'POST',
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || 'Không thể khôi phục từ tệp sao lưu này.');
      }
      setBackupFeedback(
        `Đã khôi phục thành công ${data.restored_voices || 0} giọng riêng và ${data.restored_dict_entries || 0} mục từ điển phát âm!`
      );
      window.dispatchEvent(new CustomEvent('chaostudio-license-updated'));
      try {
        const dRes = await apiFetch('/api/pronunciation-dict');
        if (dRes.ok) {
          const dData = await dRes.json();
          setDictEntries(Array.isArray(dData.entries) ? dData.entries : []);
        }
        const cfRes = await apiFetch('/api/content-filters');
        if (cfRes.ok) {
          const cfData = await cfRes.json();
          setFilterCfg((prev) => ({ ...prev, ...cfData }));
        }
      } catch {
        // ignore
      }
      await reloadStatus();
    } catch (err) {
      setNoticeMsg(err.message || 'Lỗi khi khôi phục tệp sao lưu.');
    } finally {
      setRestoringBackup(false);
    }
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
  const dictStepNum = isDesktopSinglePc ? 2 : 4;
  const prefsStepNum = isDesktopSinglePc ? 4 : 6;

  const resolvedLanOrigin =
    status?.lan_urls?.[0] ||
    (typeof window !== 'undefined' ? window.location.origin : 'http://192.168.1.100:5173');
  const botApiBaseUrl = `${resolvedLanOrigin.replace(/\/$/, '')}/api/v1`;

  const botCodeSnippets = {
    python: `import requests

# Tạo giọng nhanh 1 lệnh cho Bot Telegram / AI Agent / Tool Python
resp = requests.post(
    "${botApiBaseUrl}/tts",
    json={
        "text": "Xin chào! Đây là giọng nói tự động từ ChaoStudio Bot API.",
        "voice": "Thanh Lương",
        "emotion": "normal",
        "format": "mp3",
    },
    timeout=120,
)
resp.raise_for_status()
with open("bot_voice.mp3", "wb") as f:
    f.write(resp.content)
print("Đã lưu bot_voice.mp3, thời lượng:", resp.headers.get("X-Duration-Sec"), "s")`,
    js: `import fs from "node:fs/promises";

// Gọi trực tiếp từ Bot Discord / Zalo / Node.js Backend
const res = await fetch("${botApiBaseUrl}/tts", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    text: "Xin chào từ hệ thống Bot tự động ChaoStudio!",
    voice: "Thanh Lương",
    emotion: "normal",
    format: "mp3",
  }),
});
const buf = Buffer.from(await res.arrayBuffer());
await fs.writeFile("bot_voice.mp3", buf);`,
    curl: `curl -X POST "${botApiBaseUrl}/tts" ^
  -H "Content-Type: application/json" ^
  -d "{\\"text\\": \\"Xin chào từ ChaoStudio Bot API!\\", \\"voice\\": \\"Thanh Lương\\", \\"format\\": \\"mp3\\"}" ^
  --output bot_voice.mp3`,
    n8n: `// Cấu hình Node HTTP Request trong n8n / Make.com:
// Method: POST | URL: ${botApiBaseUrl}/jobs
{
  "text": "[Thanh Lương]: Câu mở đầu tự động.\\n[Thanh Lương | vui vẻ]: Đã khớp sẵn phụ đề TikTok!",
  "mode": "auto",
  "voice": "Thanh Lương",
  "wait": true
}`,
  };

  const handleToggleApiMdPreview = async () => {
    if (showApiMdPreview) {
      setShowApiMdPreview(false);
      return;
    }
    setShowApiMdPreview(true);
    if (apiMdContent) return;
    setLoadingApiMd(true);
    try {
      const res = await apiFetch('/api/v1/docs.md');
      if (res.ok) {
        setApiMdContent(await res.text());
      } else {
        setApiMdContent('Không thể tải xem trước tài liệu. Vui lòng bấm nút "Tải API_INTEGRATION.md".');
      }
    } catch {
      setApiMdContent('Chưa kết nối được máy chủ để đọc tài liệu API_INTEGRATION.md.');
    } finally {
      setLoadingApiMd(false);
    }
  };
  const deviceLabel = status
    ? status.hardware_accelerated || status.acceleration_mode === 'gpu'
      ? `Card đồ họa rời: ${status.hardware_name || 'Đã bật tăng tốc'}`
      : `Vi xử lý tiêu chuẩn ${status.hardware_name ? `(${status.hardware_name})` : '(Tương thích mọi máy)'}`
    : 'Đang kiểm tra phần cứng...';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
      {/* Đầu trang Cài đặt */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: '0.8rem' }}>
        <div>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.45rem',
              fontSize: '0.7rem',
              fontWeight: 700,
              letterSpacing: '0.1em',
              textTransform: 'uppercase',
              color: 'var(--cs-primary-ink)',
              marginBottom: '0.25rem',
            }}
          >
            <span style={{ width: 14, height: 1.5, background: 'currentColor', display: 'inline-block' }} />
            <span>Hệ Thống & Tùy Chỉnh</span>
          </div>
          <h1 style={{ fontSize: 'clamp(1.25rem, 2.2vw, 1.6rem)', fontWeight: 750, color: 'var(--cs-text)' }}>
            {isDesktopSinglePc ? 'Cài Đặt Ứng Dụng ChaoStudio' : 'Cài Đặt Hệ Thống & Mạng Nội Bộ'}
          </h1>
          <p style={{ fontSize: '0.84rem', color: 'var(--cs-text-muted)', marginTop: '0.18rem' }}>
            {isDesktopSinglePc
              ? 'Quản lý hiệu năng phần cứng, giao diện Sáng/Tối, từ điển phát âm và thiết lập mặc định'
              : 'Quản lý kết nối mạng LAN nhiều máy, giao diện Sáng/Tối, từ điển phát âm chung và thiết lập mặc định'}
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.48rem', flexWrap: 'wrap' }}>
          {showDesktopShortcutBtn && (
            <button
              type="button"
              onClick={handleCreateDesktopShortcut}
              disabled={creatingShortcut}
              className="btn-secondary"
              style={{
                borderColor: shortcutDone ? 'var(--cs-success)' : undefined,
                color: shortcutDone ? 'var(--cs-success)' : undefined,
              }}
              title="Tạo biểu tượng ứng dụng ChaoStudio ra ngoài màn hình chính Windows"
            >
              {shortcutDone ? <Check size={14} /> : <Monitor size={14} />}
              <span>{shortcutDone ? 'Đã tạo Icon Desktop!' : 'Đưa Icon ra Desktop'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent('chaostudio-open-license'))}
            className="btn-secondary"
          >
            <KeyRound size={14} />
            <span>Thông tin License</span>
          </button>

          <button
            type="button"
            onClick={handleClearCache}
            disabled={clearingCache || !isOnline}
            className="btn-secondary"
            style={{
              borderColor: cacheDone ? 'var(--cs-success)' : undefined,
              color: cacheDone ? 'var(--cs-success)' : undefined,
            }}
          >
            {clearingCache ? (
              <RefreshCw size={14} className="loader" />
            ) : cacheDone ? (
              <Check size={14} />
            ) : (
              <Trash2 size={14} />
            )}
            <span>{cacheDone ? 'Đã dọn bộ nhớ tạm!' : 'Dọn bộ nhớ tạm'}</span>
          </button>

          <button type="button" onClick={reloadStatus} className="btn-secondary">
            <RefreshCw size={14} className={loading ? 'loader' : ''} />
            <span>Làm mới</span>
          </button>
        </div>
      </div>

      {noticeMsg && (
        <div className="license-alert-error">
          <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
          <span>{noticeMsg}</span>
        </div>
      )}

      {!loading && !isOnline && (
        <div className="license-warning-callout" style={{ flexDirection: 'row', alignItems: 'flex-start', gap: '0.75rem' }}>
          <AlertTriangle size={20} style={{ flexShrink: 0, marginTop: '2px' }} />
          <div>
            <strong style={{ display: 'block', fontSize: '0.9rem', marginBottom: '0.2rem' }}>
              Máy chủ ChaoStudio hiện đang tạm tắt
            </strong>
            <span style={{ fontSize: '0.82rem', color: 'var(--cs-text-muted)' }}>
              Bạn hãy mở lại ứng dụng hoặc file <strong>start.bat</strong> trong thư mục cài đặt phần mềm để kết nối lại.
            </span>
          </div>
        </div>
      )}

      {/* TRUNG TÂM ĐẠO DIỄN CÁO CHAO AI (GOOGLE API & BỘ NÃO CỤC BỘ OFFLINE) */}
      {isOnline && (
        <ChaoAiSettingsCard
          isDesktopSinglePc={isDesktopSinglePc}
          isLockedByLicense={Boolean(
            status?.license?.features && status.license.features.ai_director === false
          )}
        />
      )}

      {/* BỐ CỤC 2 CỘT GỌN THOÁNG CHUẨN KIT V2 */}
      <div className="studio-grid">
        {/* CỘT TRÁI: TRẠNG THÁI, GIAO DIỆN, MẠNG LAN & TỪ ĐIỂN PHÁT ÂM */}
        <div className="studio-left-panel">
          {/* KHỐI 1: TRẠNG THÁI HỆ THỐNG, PHẦN CỨNG & CHẾ ĐỘ GIAO DIỆN */}
          <div className="studio-card">
            <div className="section-header">
              <div className="section-title">
                <Cpu size={17} style={{ color: 'var(--cs-primary-ink)' }} />
                <span>1. Trạng thái Hoạt động & Giao diện</span>
              </div>
              <span className="readonly-badge" style={{ textTransform: 'none' }}>
                {isDesktopSinglePc ? 'Bản Ứng Dụng • 1 Máy' : 'Bản Web • Mạng LAN'}
              </span>
            </div>

            <div className="metrics-grid" style={{ marginBottom: '0.9rem' }}>
              <div className="metric-tile">
                <span className="metric-label">Trạng thái Phòng Thu</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', marginTop: '0.1rem' }}>
                  <span
                    className="status-beacon"
                    style={{
                      background: isModelReady ? 'var(--cs-success)' : isOnline ? 'var(--cs-warning)' : 'var(--cs-error)',
                    }}
                  />
                  <span
                    className="metric-value"
                    style={{
                      fontFamily: 'inherit',
                      fontSize: '0.9rem',
                      color: isModelReady ? 'var(--cs-success)' : isOnline ? 'var(--cs-warning)' : 'var(--cs-error)',
                    }}
                  >
                    {isModelReady ? 'Sẵn sàng' : isOnline ? 'Đang khởi động...' : 'Tạm ngắt'}
                  </span>
                </div>
                <span className="metric-sub">
                  {status?.active_job ? 'Đang xử lý tạo giọng' : 'Xử lý cục bộ an toàn 100%'}
                </span>
              </div>

              <div className="metric-tile">
                <span className="metric-label">Tăng tốc Phần cứng</span>
                <span className="metric-value" style={{ fontFamily: 'inherit', fontSize: '0.9rem', color: 'var(--cs-primary-ink)' }}>
                  {isOnline ? (status.hardware_accelerated ? 'Đồ họa Rời' : 'Tiêu chuẩn') : '—'}
                </span>
                <span className="metric-sub" style={{ whiteSpace: 'normal', lineHeight: 1.38 }} title={deviceLabel}>
                  {deviceLabel}
                </span>
              </div>

              <div className="metric-tile">
                <span className="metric-label">Kho Giọng Nhân vật</span>
                <span className="metric-value" style={{ fontFamily: 'inherit', fontSize: '0.92rem' }}>
                  {isOnline ? `${status.total_profiles ?? 0} giọng` : '—'}
                </span>
                <span className="metric-sub">
                  {isOnline ? `Bộ đệm: ${status.cached_prompts || 0} giọng` : 'Tự động tối ưu'}
                </span>
              </div>
            </div>

            {/* Chọn giao diện Sáng / Tối */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '0.75rem',
                padding: '0.75rem 0.9rem',
                borderRadius: '12px',
                background: 'var(--cs-well-bg)',
                border: '1px solid var(--cs-border)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                <img
                  src={chaoAsset(`illustrations/local-processing-${theme}.svg`)}
                  alt=""
                  width="48"
                  height="36"
                  style={{ objectFit: 'contain' }}
                />
                <div>
                  <strong style={{ display: 'block', fontSize: '0.84rem', color: 'var(--cs-text)' }}>
                    Tông màu Giao diện ChaoStudio
                  </strong>
                  <span style={{ fontSize: '0.75rem', color: 'var(--cs-text-muted)' }}>
                    Trắng Ngọc Trai dịu mắt hoặc Xanh Navy phòng thu tối
                  </span>
                </div>
              </div>

              <div className="segmented-tabs">
                <button
                  type="button"
                  className={`segmented-btn ${theme === 'light' ? 'active' : ''}`}
                  onClick={() => setTheme('light')}
                >
                  <ChaoIcon name="sun" width={15} decorative />
                  <span>Sáng dịu mắt</span>
                </button>
                <button
                  type="button"
                  className={`segmented-btn ${theme === 'dark' ? 'active' : ''}`}
                  onClick={() => setTheme('dark')}
                >
                  <ChaoIcon name="moon" width={15} decorative />
                  <span>Tối Navy</span>
                </button>
              </div>
            </div>

            {/* Phiên bản & Tự động cập nhật 1 chạm từ GitHub Releases */}
            <div
              style={{
                marginTop: '0.68rem',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '0.7rem',
                padding: '0.72rem 0.9rem',
                borderRadius: '12px',
                background: updateSummary?.update_available ? 'var(--cs-success-surface)' : 'var(--cs-well-bg)',
                border: `1px solid ${
                  updateSummary?.update_available
                    ? 'color-mix(in srgb, var(--cs-success) 42%, var(--cs-border))'
                    : 'var(--cs-border)'
                }`,
              }}
            >
              <div style={{ minWidth: 0 }}>
                <strong style={{ display: 'block', fontSize: '0.84rem', color: 'var(--cs-text)' }}>
                  Phiên bản & Cập nhật Tự động (
                  {resolveDisplayBuildVersion(updateSummary, status?.build_version, 'v3.5.0')}
                  )
                </strong>
                <span style={{ fontSize: '0.75rem', color: updateSummary?.update_available ? 'var(--cs-success)' : 'var(--cs-text-muted)' }}>
                  {updateSummary?.update_available
                    ? `Đã có bản Production mới ${updateSummary.latest_version} — Cập nhật 1 chạm giữ nguyên Key & dữ liệu`
                    : updateSummary?.offline
                      ? 'Đang chạy Offline ổn định (kết nối mạng khi muốn kiểm tra bản mới)'
                      : 'Tự động tải bản mới từ GitHub Releases, không cần cài lại 0–100%'}
                </span>
              </div>

              <button
                type="button"
                onClick={async () => {
                  setCheckingVer(true);
                  const shouldAuto = Boolean(
                    updateSummary?.update_available && updateSummary?.can_trigger_update
                  );
                  window.dispatchEvent(
                    new CustomEvent('chaostudio-open-updater', {
                      detail: { forceCheck: !shouldAuto, autoStart: shouldAuto },
                    })
                  );
                  setTimeout(() => setCheckingVer(false), 600);
                }}
                className={updateSummary?.update_available ? 'btn-generate' : 'btn-secondary'}
                style={
                  updateSummary?.update_available
                    ? { width: 'auto', minHeight: '38px', padding: '0 1rem', fontSize: '0.8rem' }
                    : { borderColor: 'var(--cs-primary)', color: 'var(--cs-primary-ink)' }
                }
              >
                <ArrowUpCircle size={15} className={checkingVer ? 'loader' : ''} />
                <span>
                  {updateSummary?.update_available
                    ? `Cập nhật ngay (${updateSummary.latest_version})`
                    : 'Kiểm tra bản cập nhật'}
                </span>
              </button>
            </div>
          </div>

          {/* KHỐI 2: MẠNG NỘI BỘ LAN (CHỈ HIỆN TRÊN BẢN WEB MẠNG LAN) */}
          {!isDesktopSinglePc && (
            <div className="studio-card">
              <div className="section-header">
                <div className="section-title">
                  <Wifi size={17} style={{ color: 'var(--cs-primary-ink)' }} />
                  <span>2. Mở Phòng Thu qua Mạng nội bộ (LAN)</span>
                </div>
                {status?.firewall?.multi_subnet && (
                  <span className="readonly-badge" style={{ textTransform: 'none', color: 'var(--cs-success)' }}>
                    <ShieldCheck size={11} />
                    <span>Đã mở LAN</span>
                  </span>
                )}
              </div>

              {loading ? (
                <div className="skeleton-shimmer" style={{ height: '54px' }} />
              ) : isOnline && status?.lan_urls?.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.68rem' }}>
                  <p style={{ fontSize: '0.82rem', color: 'var(--cs-text-muted)', lineHeight: 1.5 }}>
                    Sao chép đường dẫn dưới đây rồi mở trên <strong>máy tính khác, máy tính bảng hoặc điện thoại</strong> cùng mạng văn phòng:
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
                        padding: '0.72rem 0.95rem',
                        borderRadius: '12px',
                        background: 'var(--cs-primary-soft)',
                        border: '1px solid color-mix(in srgb, var(--cs-primary) 38%, var(--cs-border))',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', minWidth: 0 }}>
                        <Server size={18} style={{ color: 'var(--cs-primary-ink)', flexShrink: 0 }} />
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.1rem', minWidth: 0 }}>
                          <span style={{ fontSize: '0.73rem', color: 'var(--cs-text-muted)' }}>{item.adapter}</span>
                          <code style={{ color: 'var(--cs-primary-ink)', fontSize: '0.92rem', fontWeight: 700, wordBreak: 'break-all' }}>
                            {item.url}
                          </code>
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.42rem', flexWrap: 'wrap', minWidth: 0 }}>
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noreferrer"
                          className="btn-secondary"
                          title="Mở kiểm tra trên tab mới"
                        >
                          <ExternalLink size={13} />
                          <span>Mở thử</span>
                        </a>
                        <button
                          type="button"
                          onClick={() => handleCopy(item.url, item.url)}
                          className="btn-generate"
                          style={{ width: 'auto', minHeight: '36px', padding: '0 0.82rem', fontSize: '0.78rem' }}
                        >
                          {copiedText === item.url ? <Check size={14} /> : <Copy size={14} />}
                          <span>{copiedText === item.url ? 'Đã chép!' : 'Chép Link'}</span>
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
                    padding: '0.78rem 0.95rem',
                    borderRadius: '11px',
                    background: 'var(--cs-well-bg)',
                    border: '1px dashed var(--cs-border-control)',
                    color: 'var(--cs-text-muted)',
                    fontSize: '0.82rem',
                  }}
                >
                  <HardDrive size={16} style={{ color: 'var(--cs-primary-ink)', flexShrink: 0 }} />
                  <span>
                    Đường dẫn chia sẻ mạng nội bộ sẽ hiển thị khi máy chủ kích hoạt gói <strong>Bản Web Mạng LAN</strong>.
                  </span>
                </div>
              )}
            </div>
          )}

          {/* KHỐI TỪ ĐIỂN PHÁT ÂM RIÊNG */}
          <div className="studio-card">
            <div className="section-header">
              <div className="section-title">
                <BookOpen size={17} style={{ color: 'var(--cs-primary-ink)' }} />
                <span>{dictStepNum}. Từ Điển Phát Âm Riêng ({dictEntries.length} từ)</span>
              </div>
              {dictSavedDone && (
                <span className="readonly-badge" style={{ textTransform: 'none', color: 'var(--cs-success)' }}>
                  <Check size={11} />
                  <span>Đã lưu</span>
                </span>
              )}
            </div>

            <p style={{ fontSize: '0.81rem', color: 'var(--cs-text-muted)', lineHeight: 1.5, marginBottom: '0.78rem' }}>
              Dạy phần mềm cách đọc chuẩn cho <strong>tên riêng nước ngoài, danh xưng nhân vật hoặc từ viết tắt</strong>:
            </p>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
                gap: '0.55rem',
                alignItems: 'end',
                marginBottom: '0.8rem',
              }}
            >
              <div>
                <label className="field-label">Từ trong kịch bản</label>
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
                />
              </div>

              <div>
                <label className="field-label">Cách đọc Tiếng Việt</label>
                <input
                  type="text"
                  placeholder="VD: en pi xi..."
                  value={newPron}
                  onChange={(e) => setNewPron(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleAddDictEntry();
                  }}
                  className="control-input"
                />
              </div>

              <div>
                <label className="field-label">Ghi chú (Tùy chọn)</label>
                <input
                  type="text"
                  placeholder="VD: Thuật ngữ"
                  value={newNote}
                  onChange={(e) => setNewNote(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleAddDictEntry();
                  }}
                  className="control-input"
                />
              </div>

              <button
                type="button"
                onClick={handleAddDictEntry}
                disabled={dictSaving || !newTerm.trim() || !newPron.trim()}
                className="btn-generate"
                style={{ minHeight: '41px', fontSize: '0.83rem' }}
              >
                <Plus size={15} />
                <span>Thêm từ</span>
              </button>
            </div>

            {dictLoading ? (
              <div className="skeleton-shimmer" style={{ height: '72px' }} />
            ) : dictEntries.length === 0 ? (
              <div style={{ fontSize: '0.8rem', color: 'var(--cs-text-muted)', padding: '0.5rem 0' }}>
                Chưa có từ điển riêng nào. Bạn có thể thêm từ mới ở khung phía trên.
              </div>
            ) : (
              <div className="cs-scroll-stack" style={{ gap: '0.48rem', maxHeight: '340px' }}>
                {dictEntries.map((entry, idx) => (
                  <div
                    key={`${entry.term}-${idx}`}
                    style={{
                      flexShrink: 0,
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: '0.5rem',
                      padding: '0.52rem 0.78rem',
                      borderRadius: '10px',
                      background: entry.enabled ? 'var(--cs-primary-soft)' : 'var(--cs-well-bg)',
                      border: `1px solid ${
                        entry.enabled
                          ? 'color-mix(in srgb, var(--cs-primary) 35%, var(--cs-border))'
                          : 'var(--cs-border)'
                      }`,
                      opacity: entry.enabled ? 1 : 0.68,
                    }}
                  >
                    <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', flex: '1 1 200px', minWidth: 0, flexWrap: 'wrap', wordBreak: 'break-word' }}>
                      <input
                        type="checkbox"
                        checked={Boolean(entry.enabled)}
                        onChange={() => handleToggleDictEntry(idx)}
                        style={{ width: '15px', height: '15px', accentColor: 'var(--cs-primary)', flexShrink: 0 }}
                      />
                      <code style={{ color: 'var(--cs-primary-ink)', fontWeight: 700, fontSize: '0.84rem' }}>
                        {entry.term}
                      </code>
                      <span style={{ color: 'var(--cs-text-subtle)', fontSize: '0.78rem' }}>&rarr;</span>
                      <span style={{ color: 'var(--cs-text)', fontWeight: 600, fontSize: '0.84rem' }}>
                        &ldquo;{entry.pronunciation}&rdquo;
                      </span>
                      {entry.note && (
                        <span style={{ color: 'var(--cs-text-muted)', fontSize: '0.75rem' }}>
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
                        padding: '0.24rem 0.48rem',
                        minHeight: '30px',
                        color: 'var(--cs-error)',
                        borderColor: 'color-mix(in srgb, var(--cs-error) 35%, var(--cs-border))',
                      }}
                      aria-label="Xóa từ"
                      title="Xóa từ này"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
          {/* KHỐI CÀI ĐẶT BỘ LỌC TỪ NHẠY CẢM & CHẾ ĐỘ CHỐNG LỪA ĐẢO */}
          <div className="studio-card">
            <div className="section-header">
              <div className="section-title">
                <Filter size={17} style={{ color: 'var(--cs-primary-ink)' }} />
                <span>{dictStepNum + 1}. Bộ Lọc Từ Nhạy Cảm & Chống Lừa Đảo</span>
              </div>
              {filterSavedDone && (
                <span className="readonly-badge" style={{ textTransform: 'none', color: 'var(--cs-success)' }}>
                  <Check size={11} />
                  <span>Đã lưu bộ lọc</span>
                </span>
              )}
            </div>

            {filterLoading ? (
              <div className="skeleton-shimmer" style={{ height: '90px' }} />
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.72rem' }}>
                {/* Công tắc Chế độ Lọc Lừa Đảo / Giả Mạo */}
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '0.6rem',
                    padding: '0.68rem 0.85rem',
                    borderRadius: '11px',
                    background: filterCfg.anti_scam_enabled ? 'var(--cs-success-surface)' : 'var(--cs-warning-surface)',
                    border: `1px solid ${
                      filterCfg.anti_scam_enabled
                        ? 'color-mix(in srgb, var(--cs-success) 42%, var(--cs-border))'
                        : 'color-mix(in srgb, var(--cs-warning) 42%, var(--cs-border))'
                    }`,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.55rem', flex: '1 1 230px', minWidth: 0 }}>
                    <ShieldAlert
                      size={18}
                      style={{
                        color: filterCfg.anti_scam_enabled ? 'var(--cs-success)' : 'var(--cs-warning)',
                        flexShrink: 0,
                        marginTop: '2px',
                      }}
                    />
                    <div style={{ minWidth: 0 }}>
                      <strong style={{ display: 'block', fontSize: '0.83rem', color: 'var(--cs-text)' }}>
                        Chế độ Lọc Lừa Đảo & Giả Mạo ({filterCfg.anti_scam_enabled ? 'ĐANG BẬT' : 'ĐANG TẮT'})
                      </strong>
                      <span style={{ fontSize: '0.74rem', color: 'var(--cs-text-muted)', lineHeight: 1.45, display: 'block' }}>
                        {filterCfg.anti_scam_locked_by_key
                          ? 'Đã được khóa BẬT bắt buộc theo chính sách an toàn của License Key hiện tại.'
                          : 'Tự động chặn tạo giọng khi kịch bản giả danh Công an, Tòa án, Ngân hàng ép chuyển tiền / đọc mã OTP. (Có thể tạm tắt khi lồng tiếng phim hình sự).'}
                      </span>
                    </div>
                  </div>

                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.42rem', cursor: filterCfg.anti_scam_locked_by_key ? 'not-allowed' : 'pointer', fontSize: '0.78rem', fontWeight: 700 }}>
                    <input
                      type="checkbox"
                      checked={Boolean(filterCfg.anti_scam_enabled)}
                      disabled={Boolean(filterCfg.anti_scam_locked_by_key) || filterSaving}
                      onChange={(e) =>
                        persistContentFilters({ anti_scam_enabled: e.target.checked })
                      }
                      style={{ width: '17px', height: '17px', accentColor: 'var(--cs-success)' }}
                    />
                    <span>{filterCfg.anti_scam_locked_by_key ? 'Khóa Bật' : filterCfg.anti_scam_enabled ? 'Bật chặn' : 'Tạm tắt'}</span>
                  </label>
                </div>

                {/* Chế độ xử lý Từ Nhạy Cảm Nền Tảng */}
                <div>
                  <label className="field-label">Cách xử lý Từ nhạy cảm nền tảng (TikTok / YouTube / Facebook)</label>
                  <select
                    value={filterCfg.safe_word_mode || 'warn_suggest'}
                    disabled={filterSaving}
                    onChange={(e) => persistContentFilters({ safe_word_mode: e.target.value })}
                    className="control-select"
                  >
                    <option value="warn_suggest">
                      Cảnh báo & Gợi ý sửa 1 chạm khi bấm &ldquo;Quét Từ Nhạy Cảm&rdquo; (Khuyên dùng)
                    </option>
                    <option value="auto_replace">
                      Tự động đổi sang từ nói giảm an toàn ngay khi bấm Tạo Giọng
                    </option>
                  </select>
                </div>

                {/* Bật / Tắt từng nhóm bộ lọc */}
                <div className="responsive-2col" style={{ gap: '0.45rem' }}>
                  {[
                    { key: 'tiktok_youtube', label: 'TikTok / YouTube / FB' },
                    { key: 'violence_blood', label: 'Bạo lực & Máu me' },
                    { key: 'gambling_finance', label: 'Cờ bạc & Cá độ' },
                    { key: 'custom', label: 'Từ nhạy cảm tự thêm' },
                  ].map((grp) => (
                    <label key={grp.key} className="toggle-row" style={{ padding: '0.46rem 0.68rem', fontSize: '0.78rem' }}>
                      <span>{grp.label}</span>
                      <input
                        type="checkbox"
                        checked={Boolean(filterCfg.groups?.[grp.key] ?? true)}
                        disabled={filterSaving}
                        onChange={(e) =>
                          persistContentFilters({
                            groups: { ...(filterCfg.groups || {}), [grp.key]: e.target.checked },
                          })
                        }
                        style={{ width: '15px', height: '15px', accentColor: 'var(--cs-primary)' }}
                      />
                    </label>
                  ))}
                </div>

                {/* Thêm từ lọc / từ nói giảm mới */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(125px, 1fr))',
                    gap: '0.48rem',
                    alignItems: 'end',
                  }}
                >
                  <div>
                    <label className="field-label">Loại bộ lọc</label>
                    <select
                      value={newRuleGroup}
                      onChange={(e) => setNewRuleGroup(e.target.value)}
                      className="control-select"
                    >
                      <option value="custom">Từ riêng tự thêm</option>
                      <option value="tiktok_youtube">TikTok / YouTube</option>
                      <option value="violence_blood">Bạo lực / Máu me</option>
                      <option value="gambling_finance">Cờ bạc / Cá độ</option>
                      <option value="anti_scam">Cụm từ Lừa đảo (Chặn)</option>
                    </select>
                  </div>

                  <div>
                    <label className="field-label">Từ / Cụm từ cần lọc</label>
                    <input
                      type="text"
                      value={newRuleTerm}
                      onChange={(e) => setNewRuleTerm(e.target.value)}
                      placeholder={newRuleGroup === 'anti_scam' ? 'VD: đọc mã otp...' : 'VD: tự sát...'}
                      className="control-input"
                    />
                  </div>

                  {newRuleGroup !== 'anti_scam' && (
                    <div>
                      <label className="field-label">Từ nói giảm thay thế</label>
                      <input
                        type="text"
                        value={newRuleRep}
                        onChange={(e) => setNewRuleRep(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleAddFilterRule();
                        }}
                        placeholder="VD: tự vẫn..."
                        className="control-input"
                      />
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={handleAddFilterRule}
                    disabled={
                      filterSaving ||
                      !newRuleTerm.trim() ||
                      (newRuleGroup !== 'anti_scam' && !newRuleRep.trim())
                    }
                    className="btn-generate"
                    style={{ minHeight: '40px', fontSize: '0.8rem' }}
                  >
                    <Plus size={14} />
                    <span>Thêm vào bộ lọc</span>
                  </button>
                </div>

                {/* Danh sách luật lọc hiện có */}
                <div className="cs-scroll-stack" style={{ gap: '0.42rem', maxHeight: '320px' }}>
                  {(filterCfg.rules || []).map((rule, rIdx) => {
                    const isScamRule = rule.group === 'anti_scam';
                    return (
                      <div
                        key={`${rule.group}-${rule.term}-${rIdx}`}
                        style={{
                          flexShrink: 0,
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          flexWrap: 'wrap',
                          gap: '0.45rem',
                          padding: '0.42rem 0.68rem',
                          borderRadius: '9px',
                          background: rule.enabled ? 'var(--cs-well-bg)' : 'var(--cs-card-bg)',
                          border: '1px solid var(--cs-border)',
                          opacity: rule.enabled ? 1 : 0.62,
                        }}
                      >
                        <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', cursor: 'pointer', flex: '1 1 200px', minWidth: 0, flexWrap: 'wrap', wordBreak: 'break-word', fontSize: '0.79rem' }}>
                          <input
                            type="checkbox"
                            checked={Boolean(rule.enabled)}
                            onChange={() => handleToggleFilterRule(rIdx)}
                            style={{ width: '14px', height: '14px', accentColor: 'var(--cs-primary)' }}
                          />
                          <strong style={{ color: isScamRule ? 'var(--cs-error)' : 'var(--cs-text)' }}>
                            {rule.term}
                          </strong>
                          {isScamRule ? (
                            <span className="readonly-badge" style={{ fontSize: '0.64rem', color: 'var(--cs-error)' }}>
                              CHẶN LỪA ĐẢO
                            </span>
                          ) : (
                            <>
                              <span style={{ color: 'var(--cs-text-subtle)' }}>&rarr;</span>
                              <span style={{ color: 'var(--cs-success)', fontWeight: 700 }}>
                                &ldquo;{rule.replacement}&rdquo;
                              </span>
                            </>
                          )}
                        </label>

                        <button
                          type="button"
                          onClick={() => handleDeleteFilterRule(rIdx)}
                          disabled={filterSaving}
                          className="btn-secondary"
                          style={{ padding: '0.2rem 0.42rem', minHeight: '28px', color: 'var(--cs-error)' }}
                          title="Xóa từ lọc này"
                        >
                          <Trash2 size={11} />
                        </button>
                      </div>
                    );
                  })}
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    onClick={handleResetContentFilters}
                    disabled={filterSaving}
                    className="btn-secondary"
                    style={{ fontSize: '0.75rem', minHeight: '34px' }}
                  >
                    <RotateCcw size={13} />
                    <span>Khôi phục danh sách lọc mặc định</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* CỘT PHẢI: TÍCH HỢP BOT API (BẢN WEB LAN) & THIẾT LẬP MẶC ĐỊNH */}
        <div className="studio-right-panel">
          {!isDesktopSinglePc && (
            <div className="studio-card">
              <div className="section-header">
                <div className="section-title">
                  <Code2 size={17} style={{ color: 'var(--cs-primary-ink)' }} />
                  <span>3. Tích Hợp Bot & Tự Động Hóa REST API (/api/v1)</span>
                </div>
                <span
                  className="readonly-badge"
                  style={{
                    textTransform: 'none',
                    color: botMonitor?.config?.lan_token_enabled ? 'var(--cs-primary-ink)' : 'var(--cs-success)',
                  }}
                >
                  <ShieldCheck size={11} />
                  <span>{botMonitor?.config?.lan_token_enabled ? 'Bảo vệ LAN Token' : 'Gọi tự do trong LAN'}</span>
                </span>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.72rem' }}>
                <p style={{ fontSize: '0.8rem', color: 'var(--cs-text-muted)', lineHeight: 1.52 }}>
                  Cho phép <strong>Bot Telegram, Discord, AI Agent, n8n, Make, Python/Node.js</strong> trong mạng LAN gọi thẳng vào máy chủ tạo giọng & phụ đề <code>.SRT</code> (tích hợp sẵn bộ nhớ đệm câu lặp phản hồi tức thì &amp; Webhook).
                </p>

                {/* Bảng theo dõi hoạt động Bot API & Bộ nhớ đệm thời gian thực */}
                {botMonitor && (
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.52rem',
                      padding: '0.62rem 0.78rem',
                      borderRadius: '11px',
                      background: 'var(--cs-well-bg)',
                      border: '1px solid var(--cs-border)',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.45rem' }}>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.65rem', fontSize: '0.75rem' }}>
                        <span>
                          Hôm nay: <strong className="mono">{botMonitor.today_calls}</strong> lượt
                        </span>
                        <span>
                          Trả từ Đệm: <strong className="mono" style={{ color: 'var(--cs-success)' }}>{botMonitor.cache_hits}</strong>
                        </span>
                        <span>
                          Đang xử lý:{' '}
                          <strong className="mono" style={{ color: 'var(--cs-primary-ink)' }}>
                            {botMonitor.waiting_inferences}/{botMonitor.max_waiters}
                          </strong>
                        </span>
                        <span>
                          Đệm lưu: <strong className="mono">{botMonitor.cached_items}</strong> câu ({botMonitor.cached_size_mb} MB)
                        </span>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          onClick={() => setShowBotLogs((v) => !v)}
                          className="tag-pill"
                          style={{ fontSize: '0.71rem', background: 'var(--cs-card-bg)' }}
                        >
                          {showBotLogs ? 'Ẩn nhật ký' : `Nhật ký (${botMonitor.recent_logs?.length || 0})`}
                        </button>

                        {botMonitor.can_edit_config && botMonitor.cached_items > 0 && (
                          <button
                            type="button"
                            disabled={clearingBotCache}
                            onClick={async () => {
                              setClearingBotCache(true);
                              try {
                                const r = await apiFetch('/api/system/bot-cache/clear', { method: 'POST' });
                                const d = await r.json().catch(() => ({}));
                                if (r.ok && d.monitor) setBotMonitor(d.monitor);
                              } finally {
                                setClearingBotCache(false);
                              }
                            }}
                            className="tag-pill"
                            style={{ fontSize: '0.71rem', background: 'var(--cs-card-bg)' }}
                          >
                            {clearingBotCache ? 'Đang xóa...' : 'Xóa đệm Bot'}
                          </button>
                        )}
                      </div>
                    </div>

                    {showBotLogs && (
                      <div
                        className="cs-scroll-stack"
                        style={{
                          maxHeight: '165px',
                          gap: '0.28rem',
                          paddingTop: '0.35rem',
                          borderTop: '1px dashed var(--cs-border)',
                        }}
                      >
                        {(botMonitor.recent_logs || []).length === 0 ? (
                          <span style={{ fontSize: '0.73rem', color: 'var(--cs-text-muted)' }}>
                            Chưa có lượt gọi Bot API nào trong phiên chạy này.
                          </span>
                        ) : (
                          botMonitor.recent_logs.map((lg) => (
                            <div
                              key={lg.id}
                              className="mono"
                              style={{
                                fontSize: '0.7rem',
                                display: 'flex',
                                justifyContent: 'space-between',
                                gap: '0.45rem',
                                flexWrap: 'wrap',
                                padding: '0.24rem 0.45rem',
                                borderRadius: '6px',
                                background: 'var(--cs-card-bg)',
                              }}
                            >
                              <span>
                                [{lg.time_vn}] {lg.client_ip} • {lg.endpoint}
                                {lg.voice ? ` (${lg.voice})` : ''}
                              </span>
                              <span style={{ color: lg.status === 'ok' ? 'var(--cs-success)' : 'var(--cs-error)' }}>
                                {lg.cached ? 'CACHE ' : ''}
                                {lg.latency_ms}ms
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    )}

                    {/* Tùy chọn bật Mã khóa nội bộ (LAN Access Token) cho Wi-Fi dùng chung */}
                    <div
                      style={{
                        paddingTop: '0.38rem',
                        borderTop: '1px dashed var(--cs-border)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.4rem',
                      }}
                    >
                      <label
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: '0.5rem',
                          fontSize: '0.75rem',
                          cursor: botMonitor.can_edit_config ? 'pointer' : 'not-allowed',
                        }}
                      >
                        <span style={{ color: 'var(--cs-text)' }}>
                          Yêu cầu Mã khóa nội bộ (<code>X-LAN-Token</code>) khi chạy Wi-Fi dùng chung
                        </span>
                        <input
                          type="checkbox"
                          checked={Boolean(botMonitor.config?.lan_token_enabled)}
                          disabled={!botMonitor.can_edit_config || updatingBotCfg}
                          onChange={async (e) => {
                            setUpdatingBotCfg(true);
                            try {
                              const r = await apiFetch('/api/system/bot-config', {
                                method: 'PUT',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ lan_token_enabled: e.target.checked }),
                              });
                              const d = await r.json().catch(() => ({}));
                              if (r.ok && d.monitor) setBotMonitor(d.monitor);
                            } finally {
                              setUpdatingBotCfg(false);
                            }
                          }}
                          style={{ width: '15px', height: '15px', accentColor: 'var(--cs-primary)' }}
                        />
                      </label>

                      {botMonitor.config?.lan_token_enabled && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                          <code
                            style={{
                              flex: '1 1 180px',
                              padding: '0.32rem 0.55rem',
                              borderRadius: '7px',
                              background: 'var(--cs-card-bg)',
                              border: '1px solid var(--cs-border)',
                              fontSize: '0.73rem',
                              wordBreak: 'break-all',
                            }}
                          >
                            {botMonitor.config.lan_access_token}
                          </code>
                          {botMonitor.can_edit_config && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleCopy(botMonitor.config.lan_access_token, 'lan_tok')}
                                className="btn-secondary"
                                style={{ minHeight: '28px', padding: '0.16rem 0.5rem', fontSize: '0.71rem' }}
                              >
                                {copiedText === 'lan_tok' ? 'Đã chép' : 'Chép mã'}
                              </button>
                              <button
                                type="button"
                                disabled={updatingBotCfg}
                                onClick={async () => {
                                  setUpdatingBotCfg(true);
                                  try {
                                    const r = await apiFetch('/api/system/bot-config', {
                                      method: 'PUT',
                                      headers: { 'Content-Type': 'application/json' },
                                      body: JSON.stringify({ regenerate_token: true }),
                                    });
                                    const d = await r.json().catch(() => ({}));
                                    if (r.ok && d.monitor) setBotMonitor(d.monitor);
                                  } finally {
                                    setUpdatingBotCfg(false);
                                  }
                                }}
                                className="btn-secondary"
                                style={{ minHeight: '28px', padding: '0.16rem 0.5rem', fontSize: '0.71rem' }}
                              >
                                Đổi mã
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Hộp Base URL */}
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '0.55rem',
                    padding: '0.66rem 0.85rem',
                    borderRadius: '11px',
                    background: 'var(--cs-primary-soft)',
                    border: '1px solid color-mix(in srgb, var(--cs-primary) 38%, var(--cs-border))',
                  }}
                >
                  <div style={{ minWidth: 0, flex: '1 1 200px' }}>
                    <span style={{ display: 'block', fontSize: '0.71rem', color: 'var(--cs-text-muted)' }}>
                      Địa chỉ gốc Bot API (Cổng cố định 5173)
                    </span>
                    <code style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--cs-primary-ink)', wordBreak: 'break-all' }}>
                      {botApiBaseUrl}
                    </code>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleCopy(botApiBaseUrl, 'bot_base_url')}
                    className="btn-generate"
                    style={{ width: 'auto', minHeight: '34px', padding: '0 0.78rem', fontSize: '0.76rem' }}
                  >
                    {copiedText === 'bot_base_url' ? <Check size={13} /> : <Copy size={13} />}
                    <span>{copiedText === 'bot_base_url' ? 'Đã chép!' : 'Chép API URL'}</span>
                  </button>
                </div>

                {/* Các nhóm Endpoint chính */}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.34rem' }}>
                  {[
                    { ep: 'POST /api/v1/tts', desc: 'Tạo giọng 1 lệnh (.MP3/.WAV/Base64)' },
                    { ep: 'POST /api/v1/jobs', desc: 'Hàng loạt / Đa vai / .SRT (n8n)' },
                    { ep: 'GET /api/v1/voices', desc: 'Danh sách giọng mở khóa' },
                    { ep: 'POST /api/v1/transcribe', desc: 'Tách lời & Đổi giọng' },
                  ].map((item) => (
                    <span
                      key={item.ep}
                      className="tag-pill"
                      style={{ cursor: 'default', fontSize: '0.7rem', padding: '0.18rem 0.5rem' }}
                      title={item.desc}
                    >
                      <strong className="mono" style={{ color: 'var(--cs-primary-ink)' }}>{item.ep}</strong>
                      <span style={{ color: 'var(--cs-text-muted)' }}>• {item.desc}</span>
                    </span>
                  ))}
                </div>

                {/* Nút Tải & Xem file API_INTEGRATION.md */}
                <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.45rem' }}>
                  <a
                    href={buildApiUrl('/api/v1/docs.md?download=true')}
                    download="API_INTEGRATION.md"
                    className="btn-secondary"
                    style={{ borderColor: 'var(--cs-primary)', color: 'var(--cs-primary-ink)', fontSize: '0.76rem', minHeight: '34px' }}
                    title="Tải file tài liệu API_INTEGRATION.md đã điền sẵn IP LAN thực tế của máy chủ này"
                  >
                    <Download size={13} />
                    <span>Tải API_INTEGRATION.md</span>
                  </a>

                  <button
                    type="button"
                    onClick={handleToggleApiMdPreview}
                    className="btn-secondary"
                    style={{ fontSize: '0.76rem', minHeight: '34px' }}
                  >
                    <FileText size={13} />
                    <span>{showApiMdPreview ? 'Thu gọn tài liệu .MD' : 'Xem tài liệu .MD'}</span>
                  </button>

                  <a
                    href={buildApiUrl('/api/v1/health')}
                    target="_blank"
                    rel="noreferrer"
                    className="btn-secondary"
                    style={{ fontSize: '0.76rem', minHeight: '34px' }}
                    title="Kiểm tra phản hồi JSON thực tế của cổng /api/v1/health"
                  >
                    <ExternalLink size={13} />
                    <span>Test /health</span>
                  </a>
                </div>

                {showApiMdPreview && (
                  <div
                    className="sub-drawer"
                    style={{
                      maxHeight: '260px',
                      overflowY: 'auto',
                      padding: '0.68rem 0.82rem',
                      fontSize: '0.73rem',
                      fontFamily: 'var(--font-mono)',
                      whiteSpace: 'pre-wrap',
                      wordBreak: 'break-word',
                      lineHeight: 1.52,
                      color: 'var(--cs-text)',
                    }}
                  >
                    {loadingApiMd ? 'Đang tải nội dung API_INTEGRATION.md...' : apiMdContent}
                  </div>
                )}

                {/* Khung chuyển Tab & Copy Code Mẫu */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.42rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem' }}>
                    <div className="segmented-tabs">
                      {[
                        { id: 'python', label: 'Python (Bot)' },
                        { id: 'js', label: 'Node.js' },
                        { id: 'curl', label: 'cURL' },
                        { id: 'n8n', label: 'n8n / Make' },
                      ].map((tb) => (
                        <button
                          key={tb.id}
                          type="button"
                          onClick={() => setBotSnippetLang(tb.id)}
                          className={`segmented-btn ${botSnippetLang === tb.id ? 'active' : ''}`}
                          style={{ fontSize: '0.72rem', minHeight: '28px', padding: '0.18rem 0.52rem' }}
                        >
                          {tb.label}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => handleCopy(botCodeSnippets[botSnippetLang], `bot_code_${botSnippetLang}`)}
                      className="btn-secondary"
                      style={{ minHeight: '29px', padding: '0.18rem 0.56rem', fontSize: '0.72rem' }}
                    >
                      {copiedText === `bot_code_${botSnippetLang}` ? <Check size={12} /> : <Copy size={12} />}
                      <span>{copiedText === `bot_code_${botSnippetLang}` ? 'Đã chép code!' : 'Chép code mẫu'}</span>
                    </button>
                  </div>

                  <pre
                    className="mono"
                    style={{
                      margin: 0,
                      padding: '0.68rem 0.82rem',
                      borderRadius: '10px',
                      background: 'var(--cs-well-bg)',
                      border: '1px solid var(--cs-border)',
                      fontSize: '0.72rem',
                      lineHeight: 1.5,
                      color: 'var(--cs-text)',
                      overflowX: 'auto',
                      maxWidth: '100%',
                    }}
                  >
                    <code>{botCodeSnippets[botSnippetLang]}</code>
                  </pre>
                </div>
              </div>
            </div>
          )}

          <div className="studio-card">
            <div className="section-header">
              <div className="section-title">
                <ChaoIcon name="sliders" width={18} style={{ color: 'var(--cs-primary-ink)' }} decorative />
                <span>{prefsStepNum}. Thiết lập Mặc định khi mở Phòng Thu</span>
              </div>
              {prefsSaved && (
                <span className="readonly-badge" style={{ textTransform: 'none', color: 'var(--cs-success)' }}>
                  <Check size={11} />
                  <span>Đã áp dụng</span>
                </span>
              )}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              <div>
                <label className="field-label">Chế độ chất lượng giọng mặc định</label>
                <select
                  className="control-select"
                  value={prefs.defaultPreset}
                  onChange={(e) => setPrefs((p) => ({ ...p, defaultPreset: e.target.value }))}
                >
                  <option value="similarity">Giống mẫu gốc nhất (100% nguyên bản • Mặc định)</option>
                  <option value="natural">Diễn cảm linh hoạt (Ngữ điệu & nhịp thở tự nhiên)</option>
                  <option value="studio">Phòng thu Pro (Độ nét & chi tiết cao)</option>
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

              <div className="responsive-2col" style={{ gap: '0.65rem' }}>
                <div>
                  <label className="field-label">Chuẩn âm lượng nền tảng mặc định</label>
                  <select
                    className="control-select"
                    value={prefs.normalizeLufs === false ? 'off' : String(prefs.targetLufs ?? -16)}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (v === 'off') {
                        setPrefs((p) => ({ ...p, normalizeLufs: false }));
                      } else {
                        setPrefs((p) => ({ ...p, normalizeLufs: true, targetLufs: Number(v) }));
                      }
                    }}
                  >
                    {PLATFORM_LUFS_OPTIONS.map((opt) => (
                      <option key={opt.value} value={String(opt.value)}>
                        {opt.label}
                      </option>
                    ))}
                    <option value="off">Giữ biên độ thô (Tắt cân bằng LUFS)</option>
                  </select>
                </div>

                <div>
                  <label className="field-label">Nhịp nghỉ dấu câu mặc định</label>
                  <select
                    className="control-select"
                    value={String(prefs.pauseScale ?? 1.0)}
                    onChange={(e) => setPrefs((p) => ({ ...p, pauseScale: parseFloat(e.target.value) }))}
                  >
                    {PAUSE_SCALE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={String(opt.value)}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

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
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', marginBottom: '0.3rem' }}>
                  <span style={{ color: 'var(--cs-text-muted)', fontWeight: 600 }}>Tốc độ đọc mặc định</span>
                  <span className="mono" style={{ color: 'var(--cs-primary-ink)', fontWeight: 700 }}>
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

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                <label className="toggle-row">
                  <span>Cân bằng âm lượng đồng đều chuẩn YouTube / TikTok</span>
                  <input
                    type="checkbox"
                    checked={prefs.normalizeLufs ?? true}
                    onChange={(e) => setPrefs((p) => ({ ...p, normalizeLufs: e.target.checked }))}
                    style={{ width: '16px', height: '16px', accentColor: 'var(--cs-primary)', flexShrink: 0 }}
                  />
                </label>

                <label className="toggle-row">
                  <span>Tự động phát ngay khi tạo xong câu đơn</span>
                  <input
                    type="checkbox"
                    checked={prefs.autoPlaySingle}
                    onChange={(e) => setPrefs((p) => ({ ...p, autoPlaySingle: e.target.checked }))}
                    style={{ width: '16px', height: '16px', accentColor: 'var(--cs-primary)', flexShrink: 0 }}
                  />
                </label>

                <label className="toggle-row">
                  <span>Tự động đọc chuẩn Số, Ngày tháng, Tiền tệ & % Tiếng Việt</span>
                  <input
                    type="checkbox"
                    checked={prefs.normalizeNumbers}
                    onChange={(e) => setPrefs((p) => ({ ...p, normalizeNumbers: e.target.checked }))}
                    style={{ width: '16px', height: '16px', accentColor: 'var(--cs-primary)', flexShrink: 0 }}
                  />
                </label>

                <label className="toggle-row">
                  <span>Tự động cân bằng độ ấm theo màu giọng mẫu gốc</span>
                  <input
                    type="checkbox"
                    checked={prefs.timbreMatch}
                    onChange={(e) => setPrefs((p) => ({ ...p, timbreMatch: e.target.checked }))}
                    style={{ width: '16px', height: '16px', accentColor: 'var(--cs-primary)', flexShrink: 0 }}
                  />
                </label>

                <label className="toggle-row">
                  <span>Tự động lọc tạp âm nền phòng thu thông minh</span>
                  <input
                    type="checkbox"
                    checked={prefs.denoise}
                    onChange={(e) => setPrefs((p) => ({ ...p, denoise: e.target.checked }))}
                    style={{ width: '16px', height: '16px', accentColor: 'var(--cs-primary)', flexShrink: 0 }}
                  />
                </label>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <label className="toggle-row" style={{ flex: 1 }}>
                    <span>Giữ màu giọng đồng nhất xuyên suốt</span>
                    <input
                      type="checkbox"
                      checked={prefs.seedLocked}
                      onChange={(e) => setPrefs((p) => ({ ...p, seedLocked: e.target.checked }))}
                      style={{ width: '16px', height: '16px', accentColor: 'var(--cs-primary)' }}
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
                    style={{ width: '92px', textAlign: 'center' }}
                    title="Mã số cố định màu giọng đọc"
                  />
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', flexWrap: 'wrap', gap: '0.6rem', paddingTop: '0.35rem' }}>
                <button
                  type="button"
                  onClick={handleResetPrefs}
                  className="btn-secondary"
                >
                  <RotateCcw size={14} />
                  <span>Khôi phục mặc định</span>
                </button>

                <button
                  type="button"
                  onClick={handleSavePrefs}
                  className="btn-generate"
                  style={{ width: 'auto', minHeight: '42px', padding: '0 1.35rem', fontSize: '0.86rem' }}
                >
                  {prefsSaved ? <Check size={15} /> : <Save size={15} />}
                  <span>{prefsSaved ? 'Đã lưu Thiết lập!' : 'Lưu Thiết Lập Mặc Định'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* KHỐI SAO LƯU & KHÔI PHỤC KHO GIỌNG RIÊNG & TỪ ĐIỂN (.ZIP) */}
          <div className="studio-card">
            <div className="section-header">
              <div className="section-title">
                <Archive size={17} style={{ color: 'var(--cs-primary-ink)' }} />
                <span>{prefsStepNum + 1}. Sao Lưu & Khôi Phục Dữ Liệu Riêng (.ZIP)</span>
              </div>
              <span className="readonly-badge" style={{ textTransform: 'none' }}>
                An toàn 100%
              </span>
            </div>

            <p style={{ fontSize: '0.81rem', color: 'var(--cs-text-muted)', lineHeight: 1.52, marginBottom: '0.8rem' }}>
              Đóng gói toàn bộ <strong>Giọng mẫu riêng do bạn tự thu/tải lên</strong> (kèm lời mẫu, phân nhóm) và <strong>Từ điển phát âm riêng</strong> thành 1 tệp <code>.ZIP</code> để lưu dự phòng hoặc chuyển nhanh sang máy tính mới.
            </p>

            <input
              ref={backupFileInputRef}
              type="file"
              accept=".zip,application/zip"
              style={{ display: 'none' }}
              onChange={handleRestoreBackupZip}
            />

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap' }}>
              <a
                href={buildApiUrl('/api/system/backup/export')}
                className="btn-secondary"
                style={{
                  borderColor: 'var(--cs-primary)',
                  color: 'var(--cs-primary-ink)',
                }}
                title="Tải tệp .ZIP sao lưu kho giọng riêng & từ điển phát âm"
              >
                <Download size={15} />
                <span>Tải Bản Sao Lưu (.ZIP)</span>
              </a>

              <button
                type="button"
                onClick={() => backupFileInputRef.current?.click()}
                disabled={restoringBackup || !isOnline}
                className="btn-secondary"
                title="Chọn tệp .ZIP đã sao lưu để khôi phục giọng riêng & từ điển phát âm"
              >
                {restoringBackup ? <Loader2 size={15} className="loader" /> : <Upload size={15} />}
                <span>{restoringBackup ? 'Đang khôi phục...' : 'Khôi Phục Từ File (.ZIP)'}</span>
              </button>
            </div>

            {backupFeedback && (
              <div
                style={{
                  marginTop: '0.68rem',
                  padding: '0.52rem 0.75rem',
                  borderRadius: '10px',
                  background: 'var(--cs-success-surface)',
                  border: '1px solid color-mix(in srgb, var(--cs-success) 42%, var(--cs-border))',
                  color: 'var(--cs-success)',
                  fontSize: '0.78rem',
                  fontWeight: 600,
                }}
              >
                ✓ {backupFeedback}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
