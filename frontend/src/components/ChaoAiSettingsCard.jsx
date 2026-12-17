/**
 * ============================================================================
 * MODULE: components/ChaoAiSettingsCard.jsx
 * Trung Tâm Cấu Hình "Đạo Diễn Cáo Chao AI" (Google API & Bộ Não Cục Bộ Offline)
 *   - Cho phép chọn linh hoạt giữa Google API (hỗ trợ Giọng Diễn Xuất Điện Ảnh)
 *     và Bộ não Cục bộ Offline (tải 1 chạm theo yêu cầu, không làm nặng bộ cài gốc).
 *   - Hỗ trợ chia sẻ tập trung an toàn cho Bản Web Mạng LAN (ẩn mã API Key máy chủ).
 * ============================================================================
 */

import { useState, useEffect, useCallback } from 'react';
import {
  Sparkles,
  KeyRound,
  Download,
  Trash2,
  Check,
  Loader2,
  ExternalLink,
  AlertTriangle,
  ShieldCheck,
  HardDrive,
  Globe,
  HelpCircle,
  XCircle,
  RefreshCw,
} from 'lucide-react';
import { ChaoMascot } from './brand';
import {
  apiFetch,
  loadClientTempGeminiKey,
  saveClientTempGeminiKey,
} from '../services/api';
import { useChaoTheme } from '../utils/theme';

const PROVIDER_MODES = [
  {
    id: 'auto',
    title: 'Tự động Thông minh (Khuyên dùng)',
    sub: 'Ưu tiên Đám mây Google, tự chuyển sang Offline khi mất mạng',
  },
  {
    id: 'google_api',
    title: 'Đám mây Google (API Key)',
    sub: 'Tốc độ cực nhanh, tốn 0 MB RAM & mở khóa Giọng Điện Ảnh',
  },
  {
    id: 'local_llm',
    title: 'Bộ não Cục bộ (100% Offline)',
    sub: 'Chạy độc lập hoàn toàn trên máy tính không cần Internet',
  },
];

export default function ChaoAiSettingsCard({ isDesktopSinglePc = false, isLockedByLicense = false }) {
  const { theme } = useChaoTheme();
  const [aiStatus, setAiStatus] = useState(null);
  const [loading, setLoading] = useState(true);

  const [apiKeyInput, setApiKeyInput] = useState('');
  const [clientTempInput, setClientTempInput] = useState(() => loadClientTempGeminiKey());
  const [savingCfg, setSavingCfg] = useState(false);
  const [testingKey, setTestingKey] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [showKeyGuide, setShowKeyGuide] = useState(false);
  const [deletingTier, setDeletingTier] = useState('');
  const [discoveringModels, setDiscoveringModels] = useState(false);

  const fetchAiStatus = useCallback(async () => {
    try {
      const res = await apiFetch('/api/ai-director/status');
      if (!res.ok) return null;
      const data = await res.json();
      setAiStatus(data);
      return data;
    } catch {
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const initLoad = async () => {
      try {
        const res = await apiFetch('/api/ai-director/status');
        if (res.ok) {
          const data = await res.json();
          if (active) setAiStatus(data);
        }
      } catch {
        // ignore
      } finally {
        if (active) setLoading(false);
      }
    };
    initLoad();
    return () => {
      active = false;
    };
  }, []);

  // Tự động cuộn mượt tới thẻ này nếu người dùng bấm từ nút "Cài đặt AI" trong Phòng thu
  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.hash === '#chao-ai-director') {
      const el = document.getElementById('chao-ai-director');
      if (el) {
        setTimeout(() => el.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120);
      }
    }
  }, []);

  // Tự động cập nhật thanh tiến độ khi đang tải Bộ não Cục bộ Offline
  useEffect(() => {
    if (!aiStatus?.download?.active) return undefined;
    const timer = setInterval(() => {
      fetchAiStatus();
    }, 1200);
    return () => clearInterval(timer);
  }, [aiStatus?.download?.active, fetchAiStatus]);

  const handleUpdateServerConfig = async (patch, successText = '') => {
    if (savingCfg) return;
    setSavingCfg(true);
    setErrorMsg('');
    setFeedbackMsg('');
    try {
      const res = await apiFetch('/api/ai-director/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Không thể lưu cấu hình Đạo diễn AI.');
      setAiStatus(data);
      if (successText) setFeedbackMsg(successText);
    } catch (err) {
      setErrorMsg(err.message || 'Lỗi lưu cấu hình AI.');
    } finally {
      setSavingCfg(false);
    }
  };

  const handleSaveServerApiKey = async () => {
    const clean = apiKeyInput.trim();
    if (!clean) {
      setErrorMsg('Vui lòng dán Khóa Google API (bắt đầu bằng AIza...) vào ô nhập.');
      return;
    }
    await handleUpdateServerConfig(
      { gemini_api_key: clean },
      'Đã lưu bảo mật Khóa Google API trên hệ thống!'
    );
    setApiKeyInput('');
  };

  const handleClearServerApiKey = async () => {
    await handleUpdateServerConfig({ gemini_api_key: '' }, 'Đã gỡ Khóa Google API khỏi máy chủ.');
  };

  const handleSaveClientTempKey = async () => {
    const clean = saveClientTempGeminiKey(clientTempInput);
    setFeedbackMsg(
      clean
        ? 'Đã lưu Khóa cá nhân tạm thời cho phiên trình duyệt này!'
        : 'Đã xóa Khóa cá nhân tạm thời.'
    );
    setErrorMsg('');
    await fetchAiStatus();
  };

  const handleTestConnection = async () => {
    if (testingKey) return;
    setTestingKey(true);
    setErrorMsg('');
    setFeedbackMsg('');
    try {
      const candidate = aiStatus?.can_edit_server_config ? apiKeyInput.trim() : clientTempInput.trim();
      if (!aiStatus?.can_edit_server_config && clientTempInput.trim()) {
        saveClientTempGeminiKey(clientTempInput.trim());
      }
      const res = await apiFetch('/api/ai-director/test-key', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ api_key: candidate }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Kiểm tra kết nối thất bại.');
      setFeedbackMsg(data.message || 'Kết nối Google API thành công!');
      if (data.status) setAiStatus(data.status);
      else await fetchAiStatus();
    } catch (err) {
      setErrorMsg(err.message || 'Không thể kết nối với Khóa API này.');
    } finally {
      setTestingKey(false);
    }
  };

  const handleDiscoverModels = async () => {
    if (discoveringModels) return;
    setDiscoveringModels(true);
    setErrorMsg('');
    setFeedbackMsg('');
    try {
      const candidate = aiStatus?.can_edit_server_config ? apiKeyInput.trim() : clientTempInput.trim();
      const res = await apiFetch('/api/ai-director/discover-models', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ api_key: candidate }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Không thể quét danh sách mô hình từ Khóa API.');
      if (data.status) setAiStatus(data.status);
      else await fetchAiStatus();
      const cnt = (data.text_models?.length || 0) + (data.tts_models?.length || 0);
      setFeedbackMsg(
        `Đã quét trực tiếp từ tài khoản Google: tìm thấy ${cnt} mô hình khả dụng (Khuyên dùng: ${data.best_text_model})!`
      );
    } catch (err) {
      setErrorMsg(err.message || 'Không thể quét danh sách mô hình.');
    } finally {
      setDiscoveringModels(false);
    }
  };

  const handleStartDownloadLocalTier = async (tierId) => {
    setErrorMsg('');
    setFeedbackMsg('');
    try {
      const res = await apiFetch('/api/ai-director/local-model/download', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tier: tierId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Không thể bắt đầu tải gói Offline.');
      await fetchAiStatus();
    } catch (err) {
      setErrorMsg(err.message || 'Lỗi khi bắt đầu tải Bộ não Cục bộ.');
    }
  };

  const handleCancelDownload = async () => {
    try {
      await apiFetch('/api/ai-director/local-model/cancel', { method: 'POST' });
      await fetchAiStatus();
    } catch {
      // ignore
    }
  };

  const handleDeleteLocalTier = async (tierId) => {
    if (deletingTier) return;
    setDeletingTier(tierId);
    setErrorMsg('');
    try {
      const res = await apiFetch(`/api/ai-director/local-model/${encodeURIComponent(tierId)}`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Không thể gỡ gói dữ liệu này.');
      if (data.status) setAiStatus(data.status);
      else await fetchAiStatus();
      setFeedbackMsg('Đã gỡ dữ liệu Bộ não Cục bộ để giải phóng ổ đĩa.');
    } catch (err) {
      setErrorMsg(err.message || 'Lỗi khi gỡ gói dữ liệu.');
    } finally {
      setDeletingTier('');
    }
  };

  const isReady = Boolean(aiStatus?.ready);
  const canEditServer = Boolean(aiStatus?.can_edit_server_config);
  const dl = aiStatus?.download || {};
  const mascotPose = dl.active ? 'loading' : isReady ? 'hero' : 'thinking';

  return (
    <div id="chao-ai-director" className="studio-card" style={{ position: 'relative' }}>
      <div
        className="section-header"
        style={{ flexWrap: 'wrap', gap: '0.65rem', marginBottom: '0.85rem' }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.7rem' }}>
          <div
            style={{
              width: 52,
              height: 52,
              borderRadius: '14px',
              background: 'var(--cs-primary-soft)',
              border: '1.5px solid color-mix(in srgb, var(--cs-primary) 45%, var(--cs-border))',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <ChaoMascot state={mascotPose} theme={theme} width={46} height={46} />
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '1rem', fontWeight: 800, color: 'var(--cs-text)' }}>
                Đạo Diễn Cáo Chao AI & Giọng Cảm Xúc Điện Ảnh
              </span>
              <span
                className="readonly-badge"
                style={{
                  textTransform: 'none',
                  background: isReady ? 'var(--cs-success-surface)' : 'var(--cs-well-bg)',
                  color: isReady ? 'var(--cs-success)' : 'var(--cs-text-muted)',
                  borderColor: isReady
                    ? 'color-mix(in srgb, var(--cs-success) 42%, var(--cs-border))'
                    : 'var(--cs-border)',
                }}
              >
                {loading
                  ? 'Đang kiểm tra...'
                  : aiStatus?.active_brain === 'google_api'
                    ? 'Sẵn sàng • Đám mây Google'
                    : aiStatus?.active_brain === 'local_llm'
                      ? 'Sẵn sàng • Cục bộ Offline'
                      : 'Chưa kết nối trí tuệ AI'}
              </span>
            </div>
            <p style={{ fontSize: '0.79rem', color: 'var(--cs-text-muted)', marginTop: '0.16rem' }}>
              Chọn dùng <strong>Google API</strong> (có thêm Giọng Diễn Xuất Điện Ảnh & Đúc Mẫu Cảm Xúc Thật) hoặc tải{' '}
              <strong>Bộ não Cục bộ Offline</strong> để làm việc hoàn toàn không cần mạng.
            </p>
          </div>
        </div>
      </div>

      {isLockedByLicense && (
        <div className="license-warning-callout" style={{ marginBottom: '0.85rem' }}>
          <AlertTriangle size={16} />
          <span style={{ fontSize: '0.8rem' }}>
            Mã Bản Quyền hiện tại thuộc Gói Cơ Bản (đang khóa tính năng Đạo diễn Cáo Chao AI). Vui lòng liên hệ Admin để nâng cấp mở khóa.
          </span>
        </div>
      )}

      {errorMsg && (
        <div className="license-alert-error" style={{ marginBottom: '0.8rem' }}>
          <AlertTriangle size={15} />
          <span>{errorMsg}</span>
        </div>
      )}

      {feedbackMsg && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            padding: '0.55rem 0.75rem',
            marginBottom: '0.8rem',
            borderRadius: '10px',
            background: 'var(--cs-success-surface)',
            border: '1px solid color-mix(in srgb, var(--cs-success) 42%, var(--cs-border))',
            fontSize: '0.8rem',
            color: 'var(--cs-text)',
          }}
        >
          <Check size={15} style={{ color: 'var(--cs-success)', flexShrink: 0 }} />
          <span>{feedbackMsg}</span>
        </div>
      )}

      {/* BƯỚC CHỌN CHẾ ĐỘ ƯU TIÊN */}
      <div style={{ marginBottom: '0.9rem' }}>
        <span className="control-label" style={{ marginBottom: '0.4rem', display: 'block' }}>
          Chế độ vận hành trí tuệ của Đạo Diễn Cáo Chao
        </span>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '0.5rem' }}>
          {PROVIDER_MODES.map((pm) => {
            const active = (aiStatus?.preferred_provider || 'auto') === pm.id;
            return (
              <button
                key={pm.id}
                type="button"
                disabled={isLockedByLicense || savingCfg || !canEditServer}
                onClick={() => handleUpdateServerConfig({ preferred_provider: pm.id })}
                style={{
                  textAlign: 'left',
                  padding: '0.62rem 0.75rem',
                  borderRadius: '12px',
                  cursor: !canEditServer || isLockedByLicense ? 'default' : 'pointer',
                  background: active
                    ? 'color-mix(in srgb, var(--cs-primary-soft) 80%, var(--cs-card-bg))'
                    : 'var(--cs-well-bg)',
                  border: `1.5px solid ${active ? 'var(--cs-primary)' : 'var(--cs-border)'}`,
                  transition: 'all 0.15s ease',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.4rem' }}>
                  <strong style={{ fontSize: '0.81rem', color: active ? 'var(--cs-primary-ink)' : 'var(--cs-text)' }}>
                    {pm.title}
                  </strong>
                  {active && <Check size={14} style={{ color: 'var(--cs-primary-ink)', flexShrink: 0 }} />}
                </div>
                <div style={{ fontSize: '0.73rem', color: 'var(--cs-text-muted)', marginTop: '0.18rem', lineHeight: 1.4 }}>
                  {pm.sub}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* HAI CỘT SONG SONG: (1) GOOGLE API CLOUD & (2) BỘ NÃO CỤC BỘ OFFLINE */}
      <div className="responsive-2col" style={{ gap: '0.85rem', alignItems: 'stretch' }}>
        {/* CỘT 1: KẾT NỐI ĐÁM MÂY GOOGLE API */}
        <div
          style={{
            padding: '0.8rem',
            borderRadius: '12px',
            background: 'var(--cs-well-bg)',
            border: '1px solid var(--cs-border)',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.58rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.4rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.42rem' }}>
              <Globe size={16} style={{ color: 'var(--cs-primary-ink)' }} />
              <strong style={{ fontSize: '0.86rem', color: 'var(--cs-text)' }}>
                Nguồn 1: Google API (Đám mây & Giọng Điện Ảnh)
              </strong>
            </div>

            <button
              type="button"
              onClick={() => setShowKeyGuide((v) => !v)}
              className="tag-pill"
              style={{ fontSize: '0.7rem', padding: '0.14rem 0.48rem', background: 'var(--cs-card-bg)' }}
            >
              <HelpCircle size={11} />
              <span>Cách lấy Key miễn phí (1 phút)</span>
            </button>
          </div>

          {showKeyGuide && (
            <div
              style={{
                padding: '0.58rem 0.68rem',
                borderRadius: '10px',
                background: 'var(--cs-card-bg)',
                border: '1px solid color-mix(in srgb, var(--cs-primary) 35%, var(--cs-border))',
                fontSize: '0.75rem',
                lineHeight: 1.55,
                color: 'var(--cs-text)',
              }}
            >
              <div><strong>Bước 1:</strong> Mở trang cấp Khóa chính thức của Google AI Studio:</div>
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noreferrer"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.28rem',
                  color: 'var(--cs-primary-ink)',
                  fontWeight: 700,
                  margin: '0.2rem 0',
                }}
              >
                <span>https://aistudio.google.com/apikey</span>
                <ExternalLink size={12} />
              </a>
              <div><strong>Bước 2:</strong> Đăng nhập Gmail &rarr; bấm nút <strong>Create API key</strong>.</div>
              <div><strong>Bước 3:</strong> Sao chép mã bắt đầu bằng <code>AIza...</code> dán vào ô bên dưới và bấm Lưu!</div>
            </div>
          )}

          {canEditServer ? (
            <>
              {aiStatus?.has_server_api_key && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '0.5rem',
                    padding: '0.45rem 0.6rem',
                    borderRadius: '9px',
                    background: 'var(--cs-card-bg)',
                    border: '1px solid color-mix(in srgb, var(--cs-success) 40%, var(--cs-border))',
                    fontSize: '0.76rem',
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                    <ShieldCheck size={14} style={{ color: 'var(--cs-success)' }} />
                    <span>
                      Đã lưu Khóa bảo mật: <code className="mono">{aiStatus.masked_server_api_key}</code>
                    </span>
                  </span>
                  <button
                    type="button"
                    disabled={savingCfg || isLockedByLicense}
                    onClick={handleClearServerApiKey}
                    className="btn-secondary"
                    style={{ minHeight: '26px', padding: '0.1rem 0.48rem', fontSize: '0.7rem' }}
                  >
                    <Trash2 size={11} />
                    <span>Gỡ Khóa</span>
                  </button>
                </div>
              )}

              <div style={{ display: 'flex', gap: '0.38rem', flexWrap: 'wrap' }}>
                <input
                  type="password"
                  className="control-input"
                  disabled={isLockedByLicense}
                  value={apiKeyInput}
                  onChange={(e) => setApiKeyInput(e.target.value)}
                  placeholder={
                    aiStatus?.has_server_api_key
                      ? 'Nhập Khóa mới nếu muốn thay đổi (AIza...)'
                      : 'Dán Khóa Google API của bạn vào đây (AIza...)'
                  }
                  style={{ flex: '1 1 190px', minHeight: '36px', background: 'var(--cs-card-bg)' }}
                />
                <button
                  type="button"
                  disabled={isLockedByLicense || savingCfg || !apiKeyInput.trim()}
                  onClick={handleSaveServerApiKey}
                  className="btn-generate"
                  style={{ width: 'auto', minHeight: '36px', padding: '0 0.8rem', fontSize: '0.77rem' }}
                >
                  {savingCfg ? <Loader2 size={13} className="loader" /> : <KeyRound size={13} />}
                  <span>Lưu Khóa</span>
                </button>
                <button
                  type="button"
                  disabled={isLockedByLicense || testingKey || (!apiKeyInput.trim() && !aiStatus?.has_server_api_key)}
                  onClick={handleTestConnection}
                  className="btn-secondary"
                  style={{ minHeight: '36px', padding: '0 0.7rem', fontSize: '0.76rem', background: 'var(--cs-card-bg)' }}
                >
                  {testingKey ? <Loader2 size={13} className="loader" /> : <Sparkles size={13} />}
                  <span>Kiểm tra</span>
                </button>
              </div>

              {/* Bộ chọn Mô hình Đám mây (Tự động cập nhật danh sách thực tế từ tài khoản Google API Key) */}
              <div
                style={{
                  padding: '0.58rem 0.65rem',
                  borderRadius: '10px',
                  background: 'var(--cs-card-bg)',
                  border: '1px solid var(--cs-border)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.48rem',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.35rem' }}>
                  <span style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--cs-text)' }}>
                    Lựa chọn Mô hình Google AI ({aiStatus?.has_discovered_models ? 'Đã đồng bộ theo Key' : 'Mặc định thông minh'})
                  </span>
                  <button
                    type="button"
                    disabled={
                      isLockedByLicense ||
                      discoveringModels ||
                      (!apiKeyInput.trim() && !aiStatus?.has_server_api_key)
                    }
                    onClick={handleDiscoverModels}
                    className="tag-pill"
                    style={{ fontSize: '0.69rem', padding: '0.12rem 0.48rem', background: 'var(--cs-well-bg)' }}
                    title="Quét danh sách toàn bộ Model thực tế đang mở trên tài khoản Google của bạn"
                  >
                    <RefreshCw size={11} className={discoveringModels ? 'loader' : ''} />
                    <span>{discoveringModels ? 'Đang quét...' : 'Quét Model từ Key'}</span>
                  </button>
                </div>

                <div>
                  <label className="control-label" style={{ fontSize: '0.71rem', marginBottom: '0.18rem', display: 'block' }}>
                    1. Mô hình Đạo diễn Kịch bản & Đề xuất
                    {aiStatus?.resolved_text_model ? (
                      <span style={{ color: 'var(--cs-success)', fontWeight: 700, marginLeft: 6 }}>
                        • Đang kích hoạt: {aiStatus.resolved_text_model}
                      </span>
                    ) : null}
                  </label>
                  <select
                    className="control-select"
                    disabled={isLockedByLicense || savingCfg}
                    value={aiStatus?.gemini_text_model || 'auto'}
                    onChange={(e) =>
                      handleUpdateServerConfig(
                        { gemini_text_model: e.target.value },
                        `Đã đổi mô hình Đạo diễn sang: ${e.target.value === 'auto' ? 'Tự động tối ưu' : e.target.value}`
                      )
                    }
                    style={{ minHeight: '34px', fontSize: '0.76rem', background: 'var(--cs-well-bg)' }}
                  >
                    {(aiStatus?.text_model_options || []).map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="control-label" style={{ fontSize: '0.71rem', marginBottom: '0.18rem', display: 'block' }}>
                    2. Mô hình Giọng Diễn Xuất Điện Ảnh (Audio TTS)
                    {aiStatus?.resolved_tts_model ? (
                      <span style={{ color: 'var(--cs-primary-ink)', fontWeight: 700, marginLeft: 6 }}>
                        • Đang kích hoạt: {aiStatus.resolved_tts_model}
                      </span>
                    ) : null}
                  </label>
                  <select
                    className="control-select"
                    disabled={isLockedByLicense || savingCfg}
                    value={aiStatus?.gemini_tts_model || 'auto'}
                    onChange={(e) =>
                      handleUpdateServerConfig(
                        { gemini_tts_model: e.target.value },
                        `Đã đổi mô hình Giọng Điện Ảnh sang: ${e.target.value === 'auto' ? 'Tự động mới nhất' : e.target.value}`
                      )
                    }
                    style={{ minHeight: '34px', fontSize: '0.76rem', background: 'var(--cs-well-bg)' }}
                  >
                    {(aiStatus?.tts_model_options || []).map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.42rem',
                  fontSize: '0.75rem',
                  color: 'var(--cs-text)',
                  cursor: 'pointer',
                  marginTop: '0.1rem',
                }}
              >
                <input
                  type="checkbox"
                  disabled={isLockedByLicense || savingCfg}
                  checked={Boolean(aiStatus?.cinematic_acting_enabled)}
                  onChange={(e) =>
                    handleUpdateServerConfig({ cinematic_acting_enabled: e.target.checked })
                  }
                />
                <span>Mặc định bật sẵn <strong>Diễn xuất Điện ảnh</strong> khi mở Phòng thu</span>
              </label>

              {!isDesktopSinglePc && (
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.42rem',
                    fontSize: '0.74rem',
                    color: 'var(--cs-text-muted)',
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    disabled={isLockedByLicense || savingCfg}
                    checked={Boolean(aiStatus?.allow_lan_client_key ?? true)}
                    onChange={(e) =>
                      handleUpdateServerConfig({ allow_lan_client_key: e.target.checked })
                    }
                  />
                  <span>
                    Mạng LAN: Cho phép nhân viên nhập Khóa tạm trên trình duyệt riêng khi Máy chủ chưa nhập Khóa
                  </span>
                </label>
              )}
            </>
          ) : (
            /* Giao diện dành cho Máy trạm truy cập từ xa trong Mạng LAN */
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {aiStatus?.has_server_api_key ? (
                <div
                  style={{
                    padding: '0.58rem 0.68rem',
                    borderRadius: '10px',
                    background: 'var(--cs-success-surface)',
                    border: '1px solid color-mix(in srgb, var(--cs-success) 40%, var(--cs-border))',
                    fontSize: '0.77rem',
                    color: 'var(--cs-text)',
                  }}
                >
                  <ShieldCheck size={15} style={{ color: 'var(--cs-success)', verticalAlign: 'text-bottom', marginRight: 6 }} />
                  <strong>Máy chủ Phòng thu đã kết nối sẵn Google API!</strong> Toàn bộ máy trạm trong mạng LAN được dùng chung ngay (mã Khóa được bảo mật ẩn trên máy chủ).
                </div>
              ) : aiStatus?.allow_lan_client_key ? (
                <>
                  <span style={{ fontSize: '0.75rem', color: 'var(--cs-text-muted)' }}>
                    Máy chủ hiện chưa lưu Khóa dùng chung. Bạn có thể nhập Khóa Google API cá nhân tạm thời (chỉ lưu riêng trên trình duyệt máy bạn):
                  </span>
                  <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                    <input
                      type="password"
                      className="control-input"
                      value={clientTempInput}
                      onChange={(e) => setClientTempInput(e.target.value)}
                      placeholder="Nhập Khóa cá nhân tạm thời (AIza...)"
                      style={{ flex: '1 1 180px', minHeight: '35px', background: 'var(--cs-card-bg)' }}
                    />
                    <button
                      type="button"
                      onClick={handleSaveClientTempKey}
                      className="btn-generate"
                      style={{ width: 'auto', minHeight: '35px', padding: '0 0.75rem', fontSize: '0.76rem' }}
                    >
                      <span>Lưu tạm</span>
                    </button>
                    <button
                      type="button"
                      disabled={testingKey || !clientTempInput.trim()}
                      onClick={handleTestConnection}
                      className="btn-secondary"
                      style={{ minHeight: '35px', padding: '0 0.65rem', fontSize: '0.75rem', background: 'var(--cs-card-bg)' }}
                    >
                      <span>Kiểm tra</span>
                    </button>
                  </div>
                </>
              ) : (
                <div style={{ fontSize: '0.76rem', color: 'var(--cs-text-muted)' }}>
                  Quản trị viên Phòng thu đang khóa nhập Khóa rời trên máy trạm. Vui lòng liên hệ Quản trị viên cấu hình trên Máy chủ chính.
                </div>
              )}
            </div>
          )}
        </div>

        {/* CỘT 2: BỘ NÃO ĐẠO DIỄN CỤC BỘ OFFLINE (ON-DEMAND DOWNLOAD) */}
        <div
          style={{
            padding: '0.8rem',
            borderRadius: '12px',
            background: 'var(--cs-well-bg)',
            border: '1px solid var(--cs-border)',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.55rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.42rem' }}>
            <HardDrive size={16} style={{ color: 'var(--cs-primary-ink)' }} />
            <strong style={{ fontSize: '0.86rem', color: 'var(--cs-text)' }}>
              Nguồn 2: Bộ Não Cục Bộ Offline (Tải theo yêu cầu)
            </strong>
          </div>

          <span style={{ fontSize: '0.74rem', color: 'var(--cs-text-muted)', lineHeight: 1.45 }}>
            Tải 1 lần duy nhất về ổ đĩa để Đạo Diễn Cáo Chao biên tập kịch bản, phân vai và thêm cảm xúc ngay cả khi <strong>rút dây mạng 100%</strong> (tự động nhường VRAM thông minh cho máy yếu).
          </span>

          {dl.active && (
            <div
              style={{
                padding: '0.55rem 0.68rem',
                borderRadius: '10px',
                background: 'var(--cs-card-bg)',
                border: '1px solid var(--cs-primary)',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.35rem',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.75rem' }}>
                <span style={{ fontWeight: 700, color: 'var(--cs-primary-ink)' }}>{dl.stage}</span>
                <span className="mono" style={{ fontWeight: 700 }}>{dl.progress_pct || 0}%</span>
              </div>
              <div
                style={{
                  height: '7px',
                  borderRadius: '999px',
                  background: 'var(--cs-well-bg)',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    width: `${Math.min(100, Math.max(3, Number(dl.progress_pct) || 3))}%`,
                    height: '100%',
                    background: 'linear-gradient(90deg, #0ea5e9, #14b8a6)',
                    transition: 'width 0.35s ease',
                  }}
                />
              </div>
              {canEditServer && (
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    onClick={handleCancelDownload}
                    className="btn-secondary"
                    style={{ minHeight: '25px', padding: '0.1rem 0.5rem', fontSize: '0.7rem' }}
                  >
                    <XCircle size={11} />
                    <span>Dừng tải</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {dl.error && !dl.active && (
            <div className="license-alert-error" style={{ fontSize: '0.74rem', padding: '0.45rem 0.6rem' }}>
              <AlertTriangle size={14} />
              <span>{dl.error}</span>
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
            {(aiStatus?.local_tiers || []).map((tier) => {
              const isSelected = aiStatus?.local_tier === tier.id;
              const isDownloadingThis = dl.active && dl.tier === tier.id;
              return (
                <div
                  key={tier.id}
                  style={{
                    padding: '0.55rem 0.68rem',
                    borderRadius: '10px',
                    background: 'var(--cs-card-bg)',
                    border: `1px solid ${
                      tier.installed && isSelected ? 'var(--cs-primary)' : 'var(--cs-border)'
                    }`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '0.5rem',
                  }}
                >
                  <div style={{ flex: '1 1 210px', minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.38rem', flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: '0.79rem', color: 'var(--cs-text)' }}>
                        {tier.short_label}
                      </strong>
                      {tier.installed && (
                        <span
                          style={{
                            fontSize: '0.67rem',
                            fontWeight: 700,
                            padding: '0.08rem 0.4rem',
                            borderRadius: '999px',
                            background: 'var(--cs-success-surface)',
                            color: 'var(--cs-success)',
                          }}
                        >
                          Đã cài ({tier.installed_mb} MB)
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--cs-text-muted)', marginTop: '0.12rem' }}>
                      {tier.description}
                    </div>
                  </div>

                  {canEditServer && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.32rem' }}>
                      {tier.installed ? (
                        <>
                          {!isSelected ? (
                            <button
                              type="button"
                              disabled={savingCfg || isLockedByLicense}
                              onClick={() =>
                                handleUpdateServerConfig(
                                  { local_tier: tier.id },
                                  `Đã chọn ${tier.short_label} làm Bộ não Offline mặc định.`
                                )
                              }
                              className="btn-secondary"
                              style={{ minHeight: '29px', padding: '0.15rem 0.55rem', fontSize: '0.72rem' }}
                            >
                              <span>Chọn dùng</span>
                            </button>
                          ) : (
                            <span
                              style={{
                                fontSize: '0.71rem',
                                fontWeight: 700,
                                color: 'var(--cs-primary-ink)',
                                padding: '0 0.35rem',
                              }}
                            >
                              ✓ Đang dùng
                            </span>
                          )}

                          <button
                            type="button"
                            disabled={deletingTier === tier.id}
                            onClick={() => handleDeleteLocalTier(tier.id)}
                            className="btn-secondary"
                            style={{ minHeight: '29px', padding: '0.15rem 0.45rem', fontSize: '0.71rem' }}
                            title="Xóa gói này khỏi ổ cứng để thu hồi dung lượng"
                          >
                            {deletingTier === tier.id ? (
                              <Loader2 size={12} className="loader" />
                            ) : (
                              <Trash2 size={12} />
                            )}
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          disabled={Boolean(dl.active) || isLockedByLicense}
                          onClick={() => handleStartDownloadLocalTier(tier.id)}
                          className="btn-secondary"
                          style={{
                            minHeight: '30px',
                            padding: '0.18rem 0.62rem',
                            fontSize: '0.73rem',
                            borderColor: 'var(--cs-primary)',
                            color: 'var(--cs-primary-ink)',
                          }}
                        >
                          {isDownloadingThis ? (
                            <Loader2 size={12} className="loader" />
                          ) : (
                            <Download size={12} />
                          )}
                          <span>{isDownloadingThis ? 'Đang tải...' : 'Tải về máy'}</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
