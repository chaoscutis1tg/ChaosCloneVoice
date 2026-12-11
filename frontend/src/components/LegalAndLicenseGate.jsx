/**
 * ============================================================================
 * MODULE: components/LegalAndLicenseGate.jsx
 * Cổng Kích Hoạt, Gia Hạn Key & Modal Pháp Lý Bắt Buộc Cuộn 100% (Pastel Fox v2)
 * ============================================================================
 */

import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ShieldCheck,
  ShieldAlert,
  KeyRound,
  Copy,
  Check,
  Scale,
  Loader2,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Lock,
  LogOut,
  X,
  Award,
  Cpu,
  ClipboardPaste,
  Headset,
  RefreshCw,
  Monitor,
  Globe,
  ArrowDownCircle,
} from 'lucide-react';
import { ChaoMascot } from './brand';
import { apiFetch, buildBrowserLegalAckKey, copyTextSafe } from '../services/api';
import { useChaoTheme } from '../utils/theme';

export function LegalContractContent({ showEndMarker = false }) {
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '0.8rem',
        fontSize: '0.81rem',
        color: 'var(--cs-text)',
        lineHeight: 1.62,
      }}
    >
      <div>
        <strong style={{ color: 'var(--cs-primary-ink)', display: 'block', marginBottom: '0.2rem' }}>
          Điều 1. Bản chất Phần mềm Xử lý Cục bộ (Offline 100%) & Không Can thiệp Dữ liệu
        </strong>
        <p style={{ color: 'var(--cs-text-muted)' }}>
          Phần mềm <strong>ChaoStudio</strong> vận hành độc lập 100% trên thiết bị phần cứng cục bộ (hoặc mạng nội bộ LAN riêng) do Bên sử dụng tự quản lý. Nhà phát triển phần mềm và Bên cung cấp Mã Bản Quyền (Admin / Đơn vị phân phối) không vận hành máy chủ lưu trữ đám mây trung gian, hoàn toàn <strong>không thu thập, không lưu trữ, không kiểm duyệt trước và không can thiệp</strong> vào bất kỳ tệp giọng mẫu, văn bản kịch bản hay sản phẩm âm thanh nào do Bên sử dụng khởi tạo.
        </p>
      </div>

      <div>
        <strong style={{ color: 'var(--cs-primary-ink)', display: 'block', marginBottom: '0.2rem' }}>
          Điều 2. Bảo vệ Dữ liệu Sinh trắc học Giọng nói & Các Hành vi Bị Nghiêm cấm
        </strong>
        <p style={{ color: 'var(--cs-text-muted)' }}>
          Theo <strong>Nghị định 13/2023/NĐ-CP</strong> về Bảo vệ dữ liệu cá nhân, <strong>Điều 32 & Điều 38 Bộ luật Dân sự</strong>, <strong>Luật Sở hữu trí tuệ</strong> và <strong>Luật An ninh mạng Việt Nam</strong>, giọng nói của cá nhân là dữ liệu sinh trắc học được pháp luật bảo hộ nghiêm ngặt. Bên sử dụng cam kết chỉ sử dụng bộ giọng tổng hợp miễn bản quyền có sẵn hoặc giọng mẫu thuộc quyền sở hữu hợp pháp / đã có sự đồng ý rõ ràng của chủ sở hữu giọng nói.
        </p>
        <p style={{ marginTop: '0.28rem', color: 'var(--cs-text-muted)' }}>
          <strong style={{ color: 'var(--cs-error)' }}>Nghiêm cấm tuyệt đối:</strong> Sử dụng phần mềm để giả mạo giọng nói của lãnh đạo, cơ quan Đảng và Nhà nước, lực lượng vũ trang, ngân hàng, tổ chức tài chính hoặc bất kỳ cá nhân/tổ chức nào nhằm mục đích lừa đảo, chiếm đoạt tài sản, tống tiền, giả mạo chứng cứ, vu khống, bôi nhọ danh dự, xâm phạm đời tư hoặc phát tán thông tin sai sự thật.
        </p>
      </div>

      <div>
        <strong style={{ color: 'var(--cs-success)', display: 'block', marginBottom: '0.2rem' }}>
          Điều 3. Tuyên bố Miễn trừ Toàn diện Trách nhiệm cho Nhà Cung cấp & Nhà Phát triển
        </strong>
        <p style={{ color: 'var(--cs-text-muted)' }}>
          Phần mềm được cung cấp dưới dạng công cụ kỹ thuật phục vụ sản xuất và sáng tạo nội dung hợp pháp (<em>&ldquo;Nguyên trạng / As-Is&rdquo;</em>). Trong phạm vi tối đa được pháp luật cho phép, <strong>Nhà phát triển phần mềm và Bên cung cấp / phân phối Mã Bản Quyền được miễn trừ hoàn toàn mọi trách nhiệm dân sự, hình sự, hành chính cũng như mọi khiếu nại liên đới</strong> phát sinh từ:
        </p>
        <ul
          style={{
            paddingLeft: '1.2rem',
            marginTop: '0.25rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.2rem',
            color: 'var(--cs-text-muted)',
          }}
        >
          <li>Nguồn gốc và tính hợp pháp của tệp giọng mẫu đầu vào do Bên sử dụng tự thu âm hoặc tải lên hệ thống;</li>
          <li>Nội dung văn bản kịch bản, lời thoại và mục đích sử dụng, cắt ghép hoặc phát tán tệp âm thanh đầu ra;</li>
          <li>Mọi hành vi sử dụng của các thành viên, nhân sự hoặc thiết bị khác truy cập vào hệ thống thông qua mạng nội bộ (LAN) của Bên sử dụng.</li>
        </ul>
      </div>

      <div>
        <strong style={{ color: 'var(--cs-primary-ink)', display: 'block', marginBottom: '0.2rem' }}>
          Điều 4. Trách nhiệm Pháp lý Độc lập & Nghĩa vụ Tự Bồi thường của Người Sử dụng
        </strong>
        <p style={{ color: 'var(--cs-text-muted)' }}>
          Tổ chức, doanh nghiệp hoặc cá nhân kích hoạt và sử dụng phần mềm chịu <strong>100% trách nhiệm pháp lý độc lập trước pháp luật</strong> và trước các cơ quan có thẩm quyền đối với toàn bộ hoạt động sản xuất, lưu trữ, xuất bản và phân phối âm thanh tạo ra từ phần mềm (mọi tệp xuất ra đều gắn siêu dữ liệu nhận diện nguồn gốc AI <code>Generated by ChaoStudio AI</code>).
        </p>
        <p style={{ marginTop: '0.28rem', color: 'var(--cs-text-muted)' }}>
          Trường hợp hành vi sử dụng phần mềm của Bên sử dụng xâm phạm quyền và lợi ích hợp pháp của bên thứ ba hoặc vi phạm quy định pháp luật, Bên sử dụng có nghĩa vụ <strong>tự chịu toàn bộ chi phí pháp lý, tự giải quyết tranh chấp và bồi thường 100% thiệt hại phát sinh</strong>, đảm bảo giữ cho Nhà phát triển và Bên cung cấp bản quyền hoàn toàn không bị phương hại.
        </p>
      </div>

      <div>
        <strong style={{ color: 'var(--cs-primary-ink)', display: 'block', marginBottom: '0.2rem' }}>
          Điều 5. Quy định Quản lý Mã Bản Quyền (License Key) & Hiệu lực Thời hạn
        </strong>
        <p style={{ color: 'var(--cs-text-muted)' }}>
          Mã Bản Quyền được cấp gắn cố định với Mã Thiết Bị phần cứng (<code>HWID</code>) và tách biệt độc lập giữa hai dòng sản phẩm: Bản Ứng Dụng 1 Máy (<code>CHAO1-APP</code>) và Bản Web Mạng LAN (<code>CHAO1-WEB</code>), không được sử dụng chéo giữa hai phiên bản. Khi hết thời hạn sử dụng hoặc khi đã thay thế sang Mã Bản Quyền mới, Mã Bản Quyền cũ tự động chấm dứt hiệu lực vĩnh viễn và không thể kích hoạt lại.
        </p>
      </div>

      {showEndMarker && (
        <div
          style={{
            marginTop: '0.25rem',
            padding: '0.55rem 0.7rem',
            borderRadius: '9px',
            background: 'var(--cs-success-surface)',
            border: '1px dashed color-mix(in srgb, var(--cs-success) 42%, var(--cs-border))',
            textAlign: 'center',
            fontSize: '0.73rem',
            fontWeight: 700,
            color: 'var(--cs-success)',
          }}
        >
          — KẾT THÚC VĂN BẢN ĐIỀU KHOẢN DỊCH VỤ & MIỄN TRỪ TRÁCH NHIỆM (PHIÊN BẢN 2026.2) —
        </div>
      )}
    </div>
  );
}

export function LegalTermsScrollModal({ license, legal, onAccepted }) {
  const scrollBoxRef = useRef(null);
  const [scrollPct, setScrollPct] = useState(0);
  const [hasScrolledToEnd, setHasScrolledToEnd] = useState(false);
  const [agreedCheckbox, setAgreedCheckbox] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errMsg, setErrMsg] = useState('');

  const evaluateScrollPosition = () => {
    const el = scrollBoxRef.current;
    if (!el) return;
    const maxScroll = el.scrollHeight - el.clientHeight;
    if (maxScroll <= 10) {
      setScrollPct(100);
      setHasScrolledToEnd(true);
      return;
    }
    const pct = Math.min(100, Math.max(0, Math.round((el.scrollTop / maxScroll) * 100)));
    setScrollPct((prev) => Math.max(prev, pct));
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 14) {
      setScrollPct(100);
      setHasScrolledToEnd(true);
    }
  };

  const handleNudgeScrollDown = () => {
    const el = scrollBoxRef.current;
    if (!el) return;
    el.scrollBy({ top: Math.max(160, Math.floor(el.clientHeight * 0.75)), behavior: 'smooth' });
  };

  const handleConfirmAccept = async () => {
    if (!hasScrolledToEnd || !agreedCheckbox || submitting) return;
    setSubmitting(true);
    setErrMsg('');
    try {
      const res = await apiFetch('/api/legal/accept', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accepted_by: license?.customer_name || 'Người sử dụng hợp pháp',
          scrolled_to_end: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || 'Không thể lưu xác nhận Điều khoản Pháp lý.');
      }
      try {
        const ackKey = buildBrowserLegalAckKey(license, data.legal || legal);
        localStorage.setItem(ackKey, '1');
      } catch {
        // ignore storage restriction
      }
      window.dispatchEvent(new CustomEvent('chaostudio-license-updated'));
      await onAccepted?.();
      window.dispatchEvent(new CustomEvent('chaostudio-license-updated'));
    } catch (err) {
      setErrMsg(err.message || 'Lỗi kết nối máy chủ khi xác nhận điều khoản.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="cs-modal-backdrop centered"
      style={{ zIndex: 160 }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="cs-legal-modal-title"
    >
      <div
        className="license-card"
        style={{
          maxWidth: '680px',
          width: '100%',
          maxHeight: '92vh',
          overflowY: 'auto',
          gap: '0.85rem',
          padding: '1.35rem 1.5rem',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.8rem', minWidth: 0, flex: '1 1 260px' }}>
            <div className="license-emblem unlocked" style={{ flexShrink: 0 }}>
              <Scale size={22} />
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <h2 id="cs-legal-modal-title" style={{ fontSize: '1.08rem', fontWeight: 700, color: 'var(--cs-text)' }}>
                  Điều Khoản Dịch Vụ & Pháp Lý Miễn Trừ Trách Nhiệm
                </h2>
                <span
                  className="tag-pill"
                  style={{
                    cursor: 'default',
                    background: hasScrolledToEnd ? 'var(--cs-success-surface)' : 'var(--cs-warning-surface)',
                    borderColor: hasScrolledToEnd
                      ? 'color-mix(in srgb, var(--cs-success) 45%, var(--cs-border))'
                      : 'color-mix(in srgb, var(--cs-warning) 45%, var(--cs-border))',
                    color: hasScrolledToEnd ? 'var(--cs-success)' : 'var(--cs-warning)',
                  }}
                >
                  {hasScrolledToEnd ? '✓ Đã đọc hết 100%' : `Đã cuộn đọc: ${scrollPct}%`}
                </span>
              </div>
              <p style={{ fontSize: '0.78rem', color: 'var(--cs-text-muted)', marginTop: '0.2rem', lineHeight: 1.45 }}>
                License Key hợp lệ ({license?.plan_label || 'Thương mại'} • {license?.customer_name || 'Thiết bị đã xác thực'}). Vui lòng kéo đọc hết toàn bộ điều khoản xuống cuối khung bên dưới để mở khóa xác nhận.
              </p>
            </div>
          </div>
        </div>

        {/* Thanh tiến độ đọc */}
        {license?.allowed_voices_mode === 'selected' && Array.isArray(license?.allowed_voices) && (
          <div
            style={{
              padding: '0.62rem 0.85rem',
              borderRadius: '10px',
              background: 'var(--cs-success-surface)',
              border: '1px solid color-mix(in srgb, var(--cs-success) 38%, var(--cs-border))',
              fontSize: '0.76rem',
              color: 'var(--cs-text)',
              lineHeight: 1.48,
            }}
          >
            <strong style={{ color: 'var(--cs-success)' }}>
              ✓ Giọng bản quyền đi kèm Key ({license.allowed_voices.length} giọng):
            </strong>{' '}
            {license.allowed_voices.length > 0
              ? license.allowed_voices.join(', ')
              : 'Chỉ sử dụng giọng riêng do bạn tự thêm trên máy'}
          </div>
        )}
        <div className="job-progress-track" style={{ height: '6px' }}>
          <div
            style={{
              height: '100%',
              width: `${hasScrolledToEnd ? 100 : scrollPct}%`,
              transition: 'width 120ms ease-out',
              background: hasScrolledToEnd ? 'var(--cs-success)' : 'var(--cs-primary)',
            }}
          />
        </div>

        {/* Khung nội dung Điều khoản bắt buộc kéo xuống hết */}
        <div
          ref={scrollBoxRef}
          onScroll={evaluateScrollPosition}
          style={{
            maxHeight: '260px',
            overflowY: 'auto',
            padding: '0.95rem 1.05rem',
            borderRadius: '12px',
            background: 'var(--cs-well-bg)',
            border: `1px solid ${
              hasScrolledToEnd
                ? 'color-mix(in srgb, var(--cs-success) 45%, var(--cs-border))'
                : 'var(--cs-border-control)'
            }`,
          }}
        >
          <LegalContractContent showEndMarker />
        </div>

        {!hasScrolledToEnd && (
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '0.5rem',
              flexWrap: 'wrap',
              padding: '0.5rem 0.8rem',
              borderRadius: '10px',
              background: 'var(--cs-warning-surface)',
              border: '1px solid color-mix(in srgb, var(--cs-warning) 38%, var(--cs-border))',
              fontSize: '0.76rem',
              color: 'var(--cs-warning)',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontWeight: 550 }}>
              <ArrowDownCircle size={15} style={{ flexShrink: 0 }} />
              <span>Hãy kéo thanh cuộn xuống hết dòng cuối cùng của văn bản để mở ô tích đồng ý.</span>
            </span>
            <button
              type="button"
              onClick={handleNudgeScrollDown}
              className="tag-pill"
              style={{
                background: 'var(--cs-card-bg)',
                borderColor: 'color-mix(in srgb, var(--cs-warning) 45%, var(--cs-border))',
                color: 'var(--cs-warning)',
              }}
            >
              Cuộn đọc tiếp &darr;
            </button>
          </div>
        )}

        {/* Ô tích xác nhận (Tuyệt đối không bao giờ tự tick sẵn) */}
        <label
          className={`license-consent-box ${agreedCheckbox ? 'checked' : ''}`}
          style={{
            opacity: hasScrolledToEnd ? 1 : 0.55,
            cursor: hasScrolledToEnd ? 'pointer' : 'not-allowed',
          }}
        >
          <input
            type="checkbox"
            disabled={!hasScrolledToEnd}
            checked={agreedCheckbox}
            onChange={(e) => {
              if (!hasScrolledToEnd) return;
              setAgreedCheckbox(e.target.checked);
            }}
            style={{
              width: '17px',
              height: '17px',
              marginTop: '2px',
              accentColor: 'var(--cs-success)',
              flexShrink: 0,
              cursor: hasScrolledToEnd ? 'pointer' : 'not-allowed',
            }}
          />
          <span style={{ fontSize: '0.8rem', color: 'var(--cs-text)', lineHeight: 1.5 }}>
            <strong>Tôi đã đọc toàn bộ nội dung từ đầu đến cuối</strong>, hiểu rõ và hoàn toàn đồng ý với{' '}
            <strong>Điều khoản Dịch vụ, Quy định Pháp luật & Tuyên bố Miễn trừ Trách nhiệm</strong> cho Nhà cung cấp và Nhà phát triển.
          </span>
        </label>

        {errMsg && <div className="license-alert-error">{errMsg}</div>}

        <button
          type="button"
          onClick={handleConfirmAccept}
          disabled={!hasScrolledToEnd || !agreedCheckbox || submitting}
          className="btn-generate"
        >
          {submitting ? (
            <Loader2 size={17} className="loader" />
          ) : hasScrolledToEnd && agreedCheckbox ? (
            <ShieldCheck size={17} />
          ) : (
            <Lock size={16} />
          )}
          <span>
            {submitting
              ? 'Đang ghi nhận xác nhận pháp lý...'
              : !hasScrolledToEnd
                ? 'Vui lòng kéo xuống hết điều khoản ở trên (100%)'
                : !agreedCheckbox
                  ? 'Tích vào ô Tôi đã đọc & đồng ý ở trên để tiếp tục'
                  : 'Tôi Đồng Ý Và Xác Nhận'}
          </span>
        </button>
      </div>
    </div>
  );
}

function LegalTermsDrawer() {
  return (
    <div
      style={{
        padding: '0.85rem 0.95rem',
        borderRadius: '11px',
        background: 'var(--cs-card-bg)',
        border: '1px solid var(--cs-border)',
        maxHeight: '220px',
        overflowY: 'auto',
      }}
    >
      <LegalContractContent />
    </div>
  );
}

function AdminContactCard({ vendorContact, isExpired }) {
  const [copiedPhone, setCopiedPhone] = useState(false);
  const adminName = vendorContact?.admin_name || 'Admin ChaoStudio';
  const phoneZalo = vendorContact?.phone_zalo || '';
  const contactLink = vendorContact?.contact_link || '';
  const hasCustomContact = Boolean(phoneZalo || contactLink);

  const handleCopyPhone = async () => {
    if (!phoneZalo) return;
    const ok = await copyTextSafe(phoneZalo);
    if (ok) {
      setCopiedPhone(true);
      setTimeout(() => setCopiedPhone(false), 2000);
    }
  };

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '0.42rem',
        padding: '0.75rem 0.92rem',
        borderRadius: '12px',
        background: 'var(--cs-primary-soft)',
        border: '1px solid color-mix(in srgb, var(--cs-primary) 35%, var(--cs-border))',
        fontSize: '0.78rem',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.45rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.42rem', color: 'var(--cs-primary-ink)', fontWeight: 700 }}>
          <Headset size={15} style={{ flexShrink: 0 }} />
          <span>
            {isExpired ? `Liên hệ ${adminName} để nhận Key gia hạn mới:` : `Liên hệ cấp Mã Bản Quyền (${adminName}):`}
          </span>
        </div>

        {phoneZalo && (
          <button
            type="button"
            onClick={handleCopyPhone}
            className="tag-pill"
            style={{ background: 'var(--cs-card-bg)' }}
          >
            {copiedPhone ? <Check size={12} /> : <Copy size={12} />}
            <span>{copiedPhone ? 'Đã chép SĐT/Zalo' : `SĐT / Zalo: ${phoneZalo}`}</span>
          </button>
        )}
      </div>

      {hasCustomContact ? (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', color: 'var(--cs-text-muted)', lineHeight: 1.48 }}>
          {contactLink && (
            <span>
              Kênh hỗ trợ:{' '}
              {contactLink.startsWith('http') ? (
                <a
                  href={contactLink}
                  target="_blank"
                  rel="noreferrer"
                  style={{ color: 'var(--cs-primary-ink)', textDecoration: 'underline', fontWeight: 600 }}
                >
                  {contactLink}
                </a>
              ) : (
                <strong style={{ color: 'var(--cs-text)' }}>{contactLink}</strong>
              )}
            </span>
          )}
          {vendorContact?.support_note && (
            <span style={{ color: 'var(--cs-text-subtle)', fontSize: '0.74rem' }}>{vendorContact.support_note}</span>
          )}
        </div>
      ) : (
        <span style={{ color: 'var(--cs-text-muted)', fontSize: '0.76rem', lineHeight: 1.48 }}>
          Gửi <strong>Mã Thiết Bị</strong> ở Bước 1 cho Admin để nhận Key mới. Chỉ cần dán Key mới vào Bước 2 là mở khóa sử dụng tiếp ngay.
        </span>
      )}
    </div>
  );
}

export default function LegalAndLicenseGate({
  license,
  legal,
  vendorContact,
  inlineLock = false,
  openModal = false,
  onCloseModal,
  onStateUpdated,
}) {
  const { theme } = useChaoTheme();
  const [licenseInput, setLicenseInput] = useState('');
  const [showTermsDetail, setShowTermsDetail] = useState(false);
  const [showRenewBox, setShowRenewBox] = useState(false);

  const [activating, setActivating] = useState(false);
  const [deactivating, setDeactivating] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [copiedHwid, setCopiedHwid] = useState(false);

  const isUnlocked = Boolean(license?.valid && legal?.accepted);
  const isExpired = Boolean(license && !license.valid && (license.state === 'expired' || license.state === 'revoked'));

  if (!inlineLock && !openModal) {
    return null;
  }

  if (license?.valid && !legal?.accepted) {
    return (
      <LegalTermsScrollModal
        key={license?.key_fingerprint || 'legal'}
        license={license}
        legal={legal}
        onAccepted={onStateUpdated}
      />
    );
  }

  const requiredPrefix =
    license?.required_key_prefix ||
    (license?.required_scope === 'single_pc' || license?.scope === 'single_pc' ? 'CHAO1-APP' : 'CHAO1-WEB');
  const isAppEdition = requiredPrefix === 'CHAO1-APP';
  const expectedEditionLabel = isAppEdition ? 'Bản Ứng Dụng 1 Máy' : 'Bản Web Mạng LAN';
  const otherPrefix = isAppEdition ? 'CHAO1-WEB' : 'CHAO1-APP';
  const otherEditionLabel = isAppEdition ? 'Bản Web Mạng LAN' : 'Bản Ứng Dụng 1 Máy';

  const trimmedKey = licenseInput.replace(/\s+/g, '');
  const hasKeyText = trimmedKey.length > 0;
  const keyParts = trimmedKey.split('.');
  const hasKnownPrefix =
    trimmedKey.startsWith('CHAO1-APP.') ||
    trimmedKey.startsWith('CHAO1-WEB.') ||
    trimmedKey.startsWith('CHAO1.');
  const isWrongEditionPrefix =
    (isAppEdition && trimmedKey.startsWith('CHAO1-WEB.')) ||
    (!isAppEdition && trimmedKey.startsWith('CHAO1-APP.'));
  const isKeyFormatValid =
    hasKnownPrefix && keyParts.length === 3 && keyParts[1].length > 4 && keyParts[2].length > 10;
  const isMalformedKey = hasKeyText && (!hasKnownPrefix || keyParts.length !== 3);
  const canSubmitActivation = !activating && isKeyFormatValid;

  const hasHardInvalidAlert =
    license &&
    !license.valid &&
    (license.state === 'invalid' ||
      license.state === 'wrong_edition' ||
      license.state === 'clock_tamper' ||
      license.state === 'revoked') &&
    Boolean(license.reason);
  const topAlertMessage = errorMsg || (hasHardInvalidAlert ? license.reason : '');

  const handleCopyHwid = async () => {
    if (!license?.hwid) return;
    const ok = await copyTextSafe(license.hwid);
    if (ok) {
      setCopiedHwid(true);
      setTimeout(() => setCopiedHwid(false), 2400);
    }
  };

  const handlePasteFromClipboard = async () => {
    if (!navigator.clipboard?.readText) return;
    try {
      const clip = await navigator.clipboard.readText();
      if (clip && clip.trim()) {
        setLicenseInput(clip.trim());
        setErrorMsg('');
      }
    } catch {
      // Người dùng có thể nhấn Ctrl+V
    }
  };

  const handleActivateLicense = async () => {
    if (!trimmedKey || activating) return;
    setActivating(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await apiFetch('/api/license/activate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          license_key: trimmedKey,
          accept_legal: false,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || 'Mã Bản Quyền không hợp lệ hoặc đã hết hạn sử dụng.');
      }
      setLicenseInput('');
      setShowRenewBox(false);
      if (openModal) {
        onCloseModal?.();
      }
      window.dispatchEvent(new CustomEvent('chaostudio-license-updated'));
      await onStateUpdated?.();
    } catch (err) {
      setErrorMsg(err.message || 'Không thể kích hoạt Mã Bản Quyền.');
    } finally {
      setActivating(false);
    }
  };

  const handleDeactivateLicense = async () => {
    if (deactivating) return;
    setDeactivating(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await apiFetch('/api/license/deactivate', { method: 'POST' });
      if (!res.ok) throw new Error('Không thể gỡ mã bản quyền hiện tại.');
      setLicenseInput('');
      window.dispatchEvent(new CustomEvent('chaostudio-license-updated'));
      await onStateUpdated?.();
      onCloseModal?.();
    } catch (err) {
      setErrorMsg(err.message || 'Lỗi khi gỡ mã bản quyền.');
    } finally {
      setDeactivating(false);
    }
  };

  const mascotState = activating
    ? 'loading'
    : topAlertMessage || isExpired
      ? 'error'
      : isKeyFormatValid
        ? 'success'
        : 'welcome';

  const cardElement = (
    <div
      className={`license-card ${isUnlocked ? 'unlocked' : ''}`}
      style={{
        maxHeight: inlineLock ? 'none' : '90vh',
        overflowY: inlineLock ? 'visible' : 'auto',
      }}
    >
      {/* PHẦN ĐẦU THẺ */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.8rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
          <div className={`license-emblem ${isUnlocked ? 'unlocked' : ''}`}>
            {isUnlocked ? (
              <ShieldCheck size={23} />
            ) : isExpired ? (
              <RefreshCw size={21} style={{ color: 'var(--cs-warning)' }} />
            ) : (
              <Lock size={21} />
            )}
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <h2 style={{ fontSize: '1.15rem', fontWeight: 700, color: 'var(--cs-text)', letterSpacing: '-0.01em' }}>
                {isUnlocked
                  ? 'Bản Quyền Thiết Bị ChaoStudio'
                  : isExpired
                    ? 'Bản Quyền Đã Hết Hạn — Nhập Key Mới'
                    : 'Kích Hoạt Bản Quyền ChaoStudio'}
              </h2>
              <span
                className="tag-pill"
                style={{
                  cursor: 'default',
                  ...(isUnlocked
                    ? {
                        color: 'var(--cs-success)',
                        borderColor: 'color-mix(in srgb, var(--cs-success) 42%, var(--cs-border))',
                        background: 'var(--cs-success-surface)',
                      }
                    : isExpired
                      ? {
                          color: 'var(--cs-error)',
                          borderColor: 'color-mix(in srgb, var(--cs-error) 42%, var(--cs-border))',
                          background: 'var(--cs-error-surface)',
                        }
                      : {
                          color: 'var(--cs-warning)',
                          borderColor: 'color-mix(in srgb, var(--cs-warning) 42%, var(--cs-border))',
                          background: 'var(--cs-warning-surface)',
                        }),
                }}
              >
                {isUnlocked ? 'Đã mở khóa' : isExpired ? 'Key đã hết hạn' : 'Đang khóa'}
              </span>
            </div>
            <p style={{ fontSize: '0.8rem', color: 'var(--cs-text-muted)', marginTop: '0.2rem', lineHeight: 1.48 }}>
              {isUnlocked
                ? 'Thiết bị đã được xác thực bản quyền và hoàn tất cam kết pháp lý.'
                : isExpired
                  ? 'Key cũ đã hết thời hạn và không thể tiếp tục sử dụng. Vui lòng nhập Key mới do Admin cấp.'
                  : 'Nhập Mã Bản Quyền hợp lệ để tiếp tục sang bước xác nhận Điều khoản Dịch vụ & Pháp lý.'}
            </p>
          </div>
        </div>

        {openModal && (
          <button
            type="button"
            onClick={onCloseModal}
            className="btn-secondary"
            style={{ padding: '0.35rem 0.52rem', minHeight: '36px' }}
            aria-label="Đóng cửa sổ bản quyền"
            title="Đóng cửa sổ"
          >
            <X size={16} />
          </button>
        )}
      </div>

      {/* TRƯỜNG HỢP 1: ĐÃ MỞ KHÓA */}
      {isUnlocked ? (
        <>
          <div className="hwid-terminal-box">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', minWidth: 0, flexWrap: 'wrap' }}>
              <Cpu size={17} style={{ color: 'var(--cs-primary-ink)', flexShrink: 0 }} />
              <span style={{ fontSize: '0.79rem', color: 'var(--cs-text-muted)', fontWeight: 600 }}>
                Mã Thiết Bị:
              </span>
              <code
                style={{
                  fontSize: '0.98rem',
                  fontWeight: 700,
                  color: 'var(--cs-primary-ink)',
                  letterSpacing: '0.04em',
                  whiteSpace: 'nowrap',
                }}
              >
                {license?.hwid || '—'}
              </code>
            </div>

            <button type="button" onClick={handleCopyHwid} className="btn-secondary" style={{ flexShrink: 0 }}>
              {copiedHwid ? <Check size={14} style={{ color: 'var(--cs-success)' }} /> : <Copy size={14} />}
              <span>{copiedHwid ? 'Đã chép Mã máy' : 'Sao chép Mã máy'}</span>
            </button>
          </div>

          <div className="responsive-2col" style={{ gap: '0.75rem' }}>
            <div className="metric-tile" style={{ padding: '0.85rem 0.95rem', gap: '0.32rem' }}>
              <span className="metric-label">Gói & Phạm Vi Bản Quyền</span>
              <span
                style={{
                  fontSize: '0.98rem',
                  fontWeight: 700,
                  color: license?.expiring_soon ? 'var(--cs-warning)' : 'var(--cs-success)',
                  lineHeight: 1.35,
                  wordBreak: 'break-word',
                }}
              >
                {license?.plan_label || 'Đã kích hoạt'}
              </span>
              <span style={{ fontSize: '0.76rem', color: 'var(--cs-text-muted)', lineHeight: 1.4 }}>
                {license?.days_remaining < 0
                  ? 'Hiệu lực vĩnh viễn theo máy'
                  : `Còn ${license?.days_remaining ?? 0} ngày (đến ${license?.expires_date_vn || ''})`}
              </span>
              {license?.scope_label && (
                <div style={{ marginTop: '0.2rem' }}>
                  <span className="tag-pill" style={{ cursor: 'default' }}>
                    {license.scope === 'single_pc' ? <Monitor size={11} /> : <Globe size={11} />}
                    <span>{license.scope_label}</span>
                  </span>
                </div>
              )}
            </div>

            <div className="metric-tile" style={{ padding: '0.85rem 0.95rem', gap: '0.32rem' }}>
              <span className="metric-label">Đơn vị / Khách hàng đăng ký</span>
              <span
                style={{
                  fontSize: '0.96rem',
                  fontWeight: 700,
                  color: 'var(--cs-text)',
                  lineHeight: 1.38,
                  wordBreak: 'break-word',
                }}
              >
                {license?.customer_name || 'Khách hàng ChaoStudio'}
              </span>
              <span style={{ fontSize: '0.76rem', color: 'var(--cs-success)', fontWeight: 600, lineHeight: 1.4 }}>
                Điều khoản & Miễn trừ TN: Đã xác nhận ✓
              </span>
              <span style={{ fontSize: '0.73rem', color: 'var(--cs-text-subtle)', lineHeight: 1.35 }}>
                Key cũ tự động thu hồi khi thay mới
              </span>
            </div>
          </div>

          {license?.allowed_voices_mode === 'selected' && Array.isArray(license?.allowed_voices) && (
            <div
              className="sub-drawer"
              style={{
                padding: '0.68rem 0.88rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.38rem',
              }}
            >
              <span style={{ fontSize: '0.77rem', fontWeight: 700, color: 'var(--cs-text)' }}>
                Giọng mẫu đi kèm License Key hiện tại ({license.allowed_voices.length} giọng):
              </span>
              {license.allowed_voices.length > 0 ? (
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: '0.32rem',
                    maxHeight: '96px',
                    overflowY: 'auto',
                  }}
                >
                  {license.allowed_voices.map((vName) => (
                    <span
                      key={vName}
                      className="tag-pill"
                      style={{
                        cursor: 'default',
                        fontSize: '0.72rem',
                        background: 'var(--cs-success-surface)',
                        borderColor: 'color-mix(in srgb, var(--cs-success) 42%, var(--cs-border))',
                        color: 'var(--cs-success)',
                      }}
                    >
                      ✓ {vName}
                    </span>
                  ))}
                </div>
              ) : (
                <span style={{ fontSize: '0.75rem', color: 'var(--cs-text-muted)' }}>
                  Key này không đính kèm giọng mẫu sẵn (vẫn giữ 100% giọng riêng bạn tự thêm trên máy).
                </span>
              )}
            </div>
          )}

          {license?.expiring_soon && <AdminContactCard vendorContact={vendorContact} isExpired />}

          {successMsg && <div style={{ fontSize: '0.8rem', color: 'var(--cs-success)', fontWeight: 600 }}>{successMsg}</div>}

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.45rem' }}>
              <button
                type="button"
                onClick={() => {
                  setShowRenewBox((v) => !v);
                  setErrorMsg('');
                }}
                className="btn-secondary"
              >
                <KeyRound size={14} />
                <span>{showRenewBox ? 'Đóng ô gia hạn Key' : 'Nhập Key mới / Gia hạn thêm'}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowTermsDetail((v) => !v)}
                className="btn-secondary"
              >
                <Scale size={14} />
                <span>{showTermsDetail ? 'Ẩn điều khoản' : 'Xem Điều khoản & Miễn trừ TN'}</span>
              </button>
            </div>

            {showRenewBox && (
              <div className="sub-drawer" style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                <label className="field-label" style={{ marginBottom: 0 }}>
                  Dán Mã Bản Quyền ({requiredPrefix}) mới từ Admin vào đây (Key cũ sẽ tự động bị thu hồi):
                </label>
                <textarea
                  rows={2}
                  data-no-vn-ime="true"
                  spellCheck={false}
                  value={licenseInput}
                  onChange={(e) => {
                    setLicenseInput(e.target.value);
                    setErrorMsg('');
                  }}
                  placeholder={`${requiredPrefix}.eyJoIjoiQ1Mt...`}
                  className="control-textarea mono"
                  style={{ minHeight: '68px', fontSize: '0.8rem', resize: 'none' }}
                />
                {isWrongEditionPrefix && (
                  <div style={{ fontSize: '0.76rem', color: 'var(--cs-error)' }}>
                    ⚠ Mã bạn vừa dán thuộc <strong>{otherEditionLabel} ({otherPrefix})</strong>, không dùng được cho <strong>{expectedEditionLabel}</strong>. Vui lòng nhập mã bắt đầu bằng <code>{requiredPrefix}.</code>
                  </div>
                )}
                {isMalformedKey && (
                  <div style={{ fontSize: '0.76rem', color: 'var(--cs-warning)' }}>
                    ⚠ Định dạng chưa đúng: Mã của {expectedEditionLabel} bắt đầu bằng <code>{requiredPrefix}.</code>
                  </div>
                )}
                {errorMsg && <div style={{ fontSize: '0.77rem', color: 'var(--cs-error)' }}>{errorMsg}</div>}
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    onClick={handleActivateLicense}
                    disabled={activating || !isKeyFormatValid}
                    className="btn-generate"
                    style={{ width: 'auto', minHeight: '40px', padding: '0 1.2rem', fontSize: '0.84rem' }}
                  >
                    {activating ? <Loader2 size={15} className="loader" /> : <ShieldCheck size={15} />}
                    <span>Xác thực Key mới & Xem Điều khoản</span>
                  </button>
                </div>
              </div>
            )}

            {showTermsDetail && <LegalTermsDrawer />}
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '0.5rem',
              paddingTop: '0.75rem',
              borderTop: '1px solid var(--cs-border)',
            }}
          >
            {license?.is_seller_machine ? (
              <Link
                to="/seller"
                onClick={() => onCloseModal?.()}
                className="btn-secondary"
                style={{ color: 'var(--cs-primary-ink)' }}
              >
                <Award size={14} />
                <span>Mở trang Phát hành & Cấp Key</span>
              </Link>
            ) : (
              <span style={{ fontSize: '0.75rem', color: 'var(--cs-text-subtle)' }}>
                Bản quyền gắn cố định theo Mã Thiết Bị
              </span>
            )}

            <button
              type="button"
              onClick={handleDeactivateLicense}
              disabled={deactivating}
              className="btn-secondary"
              style={{
                color: 'var(--cs-error)',
                borderColor: 'color-mix(in srgb, var(--cs-error) 35%, var(--cs-border))',
              }}
              title="Gỡ và thu hồi License Key hiện tại, đưa phần mềm về màn hình Khóa"
            >
              <LogOut size={14} />
              <span>{deactivating ? 'Đang gỡ...' : 'Gỡ Key & Khóa phần mềm'}</span>
            </button>
          </div>
        </>
      ) : (
        /* TRƯỜNG HỢP 2: MÀN HÌNH KHÓA BẮT BUỘC NHẬP KEY */
        <>
          {license?.state === 'expired' && !errorMsg && (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '0.38rem',
                padding: '0.82rem 0.95rem',
                borderRadius: '12px',
                background: 'var(--cs-error-surface)',
                border: '1px solid color-mix(in srgb, var(--cs-error) 42%, var(--cs-border))',
                fontSize: '0.79rem',
                lineHeight: 1.52,
                color: 'var(--cs-text)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700, color: 'var(--cs-error)' }}>
                <AlertTriangle size={16} style={{ flexShrink: 0 }} />
                <span>
                  {license.previous_plan_label || 'Mã Bản Quyền'} của &ldquo;{license.customer_name || 'Thiết bị này'}&rdquo; đã hết hạn ({license.expires_date_vn})
                </span>
              </div>
              <span style={{ color: 'var(--cs-text-muted)', fontSize: '0.77rem' }}>
                <strong>Key cũ đã hết hiệu lực và không thể sử dụng lại.</strong> Toàn bộ <strong>giọng mẫu riêng do bạn tạo/tải lên trên máy</strong>, Từ điển phát âm và Lịch sử bản thu vẫn được giữ nguyên 100% — khi dán <strong>License Key mới</strong> từ Admin, phần mềm tự động mở khóa đúng các giọng theo quyền của Key mới.
              </span>
            </div>
          )}

          {!inlineLock && (
            <div className="license-steps-bar">
              <div className={`license-step-chip ${copiedHwid ? 'done' : 'current'}`}>
                {copiedHwid ? <Check size={12} /> : <span>1.</span>}
                <span>Gửi Mã máy cho Admin</span>
              </div>
              <div className={`license-step-chip ${isKeyFormatValid ? 'done' : hasKeyText ? 'current' : ''}`}>
                {isKeyFormatValid ? <Check size={12} /> : <span>2.</span>}
                <span>{isExpired ? 'Nhập Key mới' : 'Dán License Key'}</span>
              </div>
              <div className="license-step-chip">
                <span>3.</span>
                <span>Đọc & Xác nhận Điều khoản</span>
              </div>
            </div>
          )}

          {topAlertMessage && (
            <div className="license-alert-error">
              <AlertTriangle size={17} style={{ flexShrink: 0, marginTop: '2px' }} />
              <div>
                <strong style={{ display: 'block', fontSize: '0.82rem', marginBottom: '0.12rem' }}>
                  Không thể kích hoạt Mã Bản Quyền
                </strong>
                <span>{topAlertMessage}</span>
              </div>
            </div>
          )}

          {/* BƯỚC 1: MÃ THIẾT BỊ + THÔNG TIN LIÊN HỆ ADMIN */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.48rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--cs-text)' }}>
                Bước 1 — Mã Thiết Bị của máy tính này
              </span>
              <span style={{ fontSize: '0.73rem', color: 'var(--cs-text-subtle)' }}>
                Cố định theo phần cứng máy
              </span>
            </div>

            <div className="hwid-terminal-box">
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', minWidth: 0 }}>
                <Cpu size={18} style={{ color: 'var(--cs-primary-ink)', flexShrink: 0 }} />
                <code
                  style={{
                    fontSize: '0.98rem',
                    fontWeight: 700,
                    color: 'var(--cs-primary-ink)',
                    letterSpacing: '0.04em',
                    wordBreak: 'break-all',
                  }}
                >
                  {license?.hwid || 'Đang đọc...'}
                </code>
              </div>

              <button type="button" onClick={handleCopyHwid} className="btn-secondary" style={{ flexShrink: 0 }}>
                {copiedHwid ? <Check size={14} style={{ color: 'var(--cs-success)' }} /> : <Copy size={14} />}
                <span>{copiedHwid ? 'Đã chép Mã máy!' : 'Sao chép Mã máy'}</span>
              </button>
            </div>

            <AdminContactCard vendorContact={vendorContact} isExpired={isExpired} />
          </div>

          {/* BƯỚC 2: Ô DÁN LICENSE KEY */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.42rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                <label className="field-label" style={{ margin: 0, color: 'var(--cs-text)', fontWeight: 700 }}>
                  {isExpired
                    ? 'Bước 2 — Nhập License Key mới do Admin cấp'
                    : 'Bước 2 — Nhập Mã Bản Quyền (License Key)'}
                </label>
                <span className="tag-pill" style={{ cursor: 'default' }}>
                  {isAppEdition ? <Monitor size={11} /> : <Globe size={11} />}
                  <span>Chỉ nhận Key {requiredPrefix} ({expectedEditionLabel})</span>
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.38rem' }}>
                {hasKeyText && (
                  <button
                    type="button"
                    onClick={() => {
                      setLicenseInput('');
                      setErrorMsg('');
                    }}
                    className="tag-pill"
                  >
                    Xóa
                  </button>
                )}
                <button
                  type="button"
                  onClick={handlePasteFromClipboard}
                  className="tag-pill"
                  title="Dán nhanh License Key đã copy trong bộ nhớ tạm"
                >
                  <ClipboardPaste size={11} />
                  <span>Dán nhanh</span>
                </button>
              </div>
            </div>

            <textarea
              rows={3}
              data-no-vn-ime="true"
              spellCheck={false}
              value={licenseInput}
              onChange={(e) => {
                setLicenseInput(e.target.value);
                if (errorMsg) setErrorMsg('');
              }}
              placeholder={`Dán mã kích hoạt ${expectedEditionLabel} bắt đầu bằng ${requiredPrefix}...`}
              className="control-textarea mono"
              style={{
                minHeight: '78px',
                maxHeight: '98px',
                resize: 'none',
                fontSize: '0.8rem',
                lineHeight: 1.5,
                borderColor: isWrongEditionPrefix
                  ? 'var(--cs-error)'
                  : isMalformedKey
                    ? 'var(--cs-warning)'
                    : isKeyFormatValid
                      ? 'var(--cs-success)'
                      : undefined,
              }}
            />

            {isWrongEditionPrefix && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.38rem', fontSize: '0.75rem', color: 'var(--cs-error)' }}>
                <AlertTriangle size={14} style={{ flexShrink: 0 }} />
                <span>
                  Mã vừa dán là Key của <strong>{otherEditionLabel} ({otherPrefix})</strong>, không dùng được cho <strong>{expectedEditionLabel}</strong>. Hãy nhập Key bắt đầu bằng <code>{requiredPrefix}.</code>
                </span>
              </div>
            )}

            {isMalformedKey && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.38rem', fontSize: '0.75rem', color: 'var(--cs-warning)' }}>
                <AlertTriangle size={14} style={{ flexShrink: 0 }} />
                <span>
                  Định dạng mã chưa đúng: License Key của {expectedEditionLabel} luôn bắt đầu bằng <code>{requiredPrefix}.</code>
                </span>
              </div>
            )}
          </div>

          <div className="license-warning-callout">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.42rem', fontSize: '0.78rem', fontWeight: 700 }}>
                <ShieldAlert size={15} style={{ flexShrink: 0 }} />
                <span>Bước 3 — Đọc & Xác nhận Điều khoản Pháp lý</span>
              </div>

              <button
                type="button"
                onClick={() => setShowTermsDetail((v) => !v)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--cs-primary-ink)',
                  fontSize: '0.74rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.2rem',
                }}
              >
                <span>{showTermsDetail ? 'Thu gọn' : 'Xem trước điều khoản'}</span>
                {showTermsDetail ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
              </button>
            </div>

            <p style={{ fontSize: '0.76rem', color: 'var(--cs-text-muted)', lineHeight: 1.5 }}>
              Ngay sau khi xác thực License Key thành công, hệ thống sẽ mở <strong>Hộp thoại Điều khoản Dịch vụ & Tuyên bố Miễn trừ Trách nhiệm</strong> — người dùng kéo đọc hết 100% nội dung và tự tích xác nhận trước khi vào phòng thu.
            </p>

            {showTermsDetail && <LegalTermsDrawer />}
          </div>

          <button
            type="button"
            onClick={handleActivateLicense}
            disabled={!canSubmitActivation}
            className="btn-generate"
          >
            {activating ? (
              <Loader2 size={17} className="loader" />
            ) : canSubmitActivation ? (
              <KeyRound size={17} />
            ) : (
              <Lock size={16} />
            )}
            <span>
              {activating
                ? 'Đang kiểm tra Mã Bản Quyền...'
                : !hasKeyText
                  ? isExpired
                    ? 'Nhập License Key mới để Mở khóa'
                    : 'Nhập License Key để Tiếp tục'
                  : !isKeyFormatValid
                    ? `License Key chưa đúng định dạng ${requiredPrefix}...`
                    : isExpired
                      ? 'Xác Thực Key Mới & Xem Điều Khoản'
                      : 'Xác Thực License Key & Xem Điều Khoản'}
            </span>
          </button>

          {license?.is_seller_machine && (
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '0.5rem',
                paddingTop: '0.68rem',
                borderTop: '1px dashed var(--cs-border)',
                fontSize: '0.77rem',
                color: 'var(--cs-text-muted)',
              }}
            >
              <span>Máy Chủ sở hữu (Bản Quản Trị):</span>
              <Link to="/seller" onClick={() => onCloseModal?.()} className="tag-pill">
                <Award size={12} />
                <span>Tự tạo License Key mở khóa &rarr;</span>
              </Link>
            </div>
          )}
        </>
      )}
    </div>
  );

  if (inlineLock) {
    return (
      <div className="license-hero-wrap">
        <div className="cs-license-split">
          <aside className="cs-license-mascot-aside">
            <span className="tag-pill" style={{ cursor: 'default' }}>
              {isAppEdition ? <Monitor size={12} /> : <Globe size={12} />}
              <span>{expectedEditionLabel}</span>
            </span>

            <ChaoMascot
              state={mascotState}
              theme={theme}
              width={186}
              height={186}
              loading="eager"
              className={!activating && mascotState === 'welcome' ? 'cs-mascot-float' : ''}
            />

            <div>
              <h3 style={{ fontSize: '1.22rem', fontWeight: 700, color: 'var(--cs-text)', marginBottom: '0.3rem' }}>
                {isExpired ? 'Gia hạn ChaoStudio' : 'Chào mừng đến ChaoStudio'}
              </h3>
              <p style={{ fontSize: '0.8rem', color: 'var(--cs-text-muted)', lineHeight: 1.55 }}>
                Phòng thu tạo thoại & nhân bản giọng nói Tiếng Việt giàu cảm xúc.
              </p>
            </div>

            <div className="cs-license-step-list">
              <div className="cs-license-step-row">
                <span className="cs-license-step-num">{copiedHwid ? '✓' : '1'}</span>
                <span>Gửi Mã máy cho Admin</span>
              </div>
              <div className="cs-license-step-row">
                <span className="cs-license-step-num">{isKeyFormatValid ? '✓' : '2'}</span>
                <span>{isExpired ? 'Dán Key gia hạn mới' : 'Dán License Key'}</span>
              </div>
              <div className="cs-license-step-row">
                <span className="cs-license-step-num">3</span>
                <span>Đọc & Xác nhận Điều khoản</span>
              </div>
            </div>
          </aside>

          {cardElement}
        </div>
      </div>
    );
  }

  return (
    <div
      className="cs-modal-backdrop centered"
      style={{ zIndex: 130 }}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onCloseModal?.();
        }
      }}
    >
      {cardElement}
    </div>
  );
}
