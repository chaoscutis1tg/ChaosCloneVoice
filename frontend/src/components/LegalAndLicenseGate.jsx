/**
 * ============================================================================
 * MODULE: components/LegalAndLicenseGate.jsx (Cổng Kích Hoạt, Hết Hạn Key & Modal Pháp Lý)
 * ĐÂY LÀ MODULE GÌ:
 *   Quản lý trọn vẹn chu trình Bản quyền & Bảo vệ Pháp lý thực tế của ChaoStudio:
 *   1. Kích hoạt mới & Gia hạn (`unactivated` / `expired` / `revoked`):
 *      - Khi hết hạn Key: Lập tức khóa tính năng, báo rõ Key cũ đã hết hạn không dùng lại được,
 *        bảo toàn 100% dữ liệu và yêu cầu nhập Key mới từ Admin.
 *      - Khi dán lại Key cũ đã hết hạn hoặc đã bị thay thế: Báo lỗi rõ "Mã Bản Quyền đã hết hạn /
 *        không còn hiệu lực".
 *   2. Modal Điều Khoản Dịch Vụ & Pháp Lý Miễn Trừ Trách Nhiệm (`LegalTermsScrollModal`):
 *      - Tự động bật lên MỖI LẦN kích hoạt/gia hạn Key thành công (trên cả Bản Web LAN và Bản App 1 Máy)
 *        và trên mỗi trình duyệt máy trạm mạng LAN khi truy cập lần đầu.
 *      - BẮT BUỘC người dùng phải kéo thanh cuộn đọc hết 100% xuống cuối văn bản rồi mới mở khóa
 *        ô tích đồng ý (không bao giờ tự tick sẵn) và nút "Tôi Đồng Ý Và Xác Nhận".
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
import { apiFetch, buildBrowserLegalAckKey, copyTextSafe } from '../services/api';

export function LegalContractContent({ showEndMarker = false }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.78rem', fontSize: '0.78rem', color: '#cbd5e1', lineHeight: 1.58 }}>
      <div>
        <strong style={{ color: '#7dd3fc', display: 'block', marginBottom: '0.18rem' }}>
          Điều 1. Bản chất Phần mềm Xử lý Cục bộ (Offline 100%) & Không Can thiệp Dữ liệu
        </strong>
        <p>
          Phần mềm <strong>ChaoStudio</strong> vận hành độc lập 100% trên thiết bị phần cứng cục bộ (hoặc mạng nội bộ LAN riêng) do Bên sử dụng tự quản lý. Nhà phát triển phần mềm và Bên cung cấp Mã Bản Quyền (Admin / Đơn vị phân phối) không vận hành máy chủ lưu trữ đám mây trung gian, hoàn toàn <strong>không thu thập, không lưu trữ, không kiểm duyệt trước và không can thiệp</strong> vào bất kỳ tệp giọng mẫu, văn bản kịch bản hay sản phẩm âm thanh nào do Bên sử dụng khởi tạo.
        </p>
      </div>

      <div>
        <strong style={{ color: '#7dd3fc', display: 'block', marginBottom: '0.18rem' }}>
          Điều 2. Bảo vệ Dữ liệu Sinh trắc học Giọng nói & Các Hành vi Bị Nghiêm cấm
        </strong>
        <p>
          Theo <strong>Nghị định 13/2023/NĐ-CP</strong> về Bảo vệ dữ liệu cá nhân, <strong>Điều 32 & Điều 38 Bộ luật Dân sự</strong>, <strong>Luật Sở hữu trí tuệ</strong> và <strong>Luật An ninh mạng Việt Nam</strong>, giọng nói của cá nhân là dữ liệu sinh trắc học được pháp luật bảo hộ nghiêm ngặt. Bên sử dụng cam kết chỉ sử dụng bộ giọng tổng hợp miễn bản quyền có sẵn hoặc giọng mẫu thuộc quyền sở hữu hợp pháp / đã có sự đồng ý rõ ràng của chủ sở hữu giọng nói.
        </p>
        <p style={{ marginTop: '0.28rem' }}>
          <strong>Nghiêm cấm tuyệt đối:</strong> Sử dụng phần mềm để giả mạo giọng nói của lãnh đạo, cơ quan Đảng và Nhà nước, lực lượng vũ trang, ngân hàng, tổ chức tài chính hoặc bất kỳ cá nhân/tổ chức nào nhằm mục đích lừa đảo, chiếm đoạt tài sản, tống tiền, giả mạo chứng cứ, vu khống, bôi nhọ danh dự, xâm phạm đời tư hoặc phát tán thông tin sai sự thật.
        </p>
      </div>

      <div>
        <strong style={{ color: '#5eead4', display: 'block', marginBottom: '0.18rem' }}>
          Điều 3. Tuyên bố Miễn trừ Toàn diện Trách nhiệm cho Nhà Cung cấp & Nhà Phát triển
        </strong>
        <p>
          Phần mềm được cung cấp dưới dạng công cụ kỹ thuật phục vụ sản xuất và sáng tạo nội dung hợp pháp (<em>&ldquo;Nguyên trạng / As-Is&rdquo;</em>). Trong phạm vi tối đa được pháp luật cho phép, <strong>Nhà phát triển phần mềm và Bên cung cấp / phân phối Mã Bản Quyền được miễn trừ hoàn toàn mọi trách nhiệm dân sự, hình sự, hành chính cũng như mọi khiếu nại liên đới</strong> phát sinh từ:
        </p>
        <ul style={{ paddingLeft: '1.15rem', marginTop: '0.25rem', display: 'flex', flexDirection: 'column', gap: '0.18rem' }}>
          <li>Nguồn gốc và tính hợp pháp của tệp giọng mẫu đầu vào do Bên sử dụng tự thu âm hoặc tải lên hệ thống;</li>
          <li>Nội dung văn bản kịch bản, lời thoại và mục đích sử dụng, cắt ghép hoặc phát tán tệp âm thanh đầu ra;</li>
          <li>Mọi hành vi sử dụng của các thành viên, nhân sự hoặc thiết bị khác truy cập vào hệ thống thông qua mạng nội bộ (LAN) của Bên sử dụng.</li>
        </ul>
      </div>

      <div>
        <strong style={{ color: '#7dd3fc', display: 'block', marginBottom: '0.18rem' }}>
          Điều 4. Trách nhiệm Pháp lý Độc lập & Nghĩa vụ Tự Bồi thường của Người Sử dụng
        </strong>
        <p>
          Tổ chức, doanh nghiệp hoặc cá nhân kích hoạt và sử dụng phần mềm chịu <strong>100% trách nhiệm pháp lý độc lập trước pháp luật</strong> và trước các cơ quan có thẩm quyền đối với toàn bộ hoạt động sản xuất, lưu trữ, xuất bản và phân phối âm thanh tạo ra từ phần mềm (mọi tệp xuất ra đều gắn siêu dữ liệu nhận diện nguồn gốc AI <code>Generated by ChaoStudio AI</code>).
        </p>
        <p style={{ marginTop: '0.28rem' }}>
          Trường hợp hành vi sử dụng phần mềm của Bên sử dụng xâm phạm quyền và lợi ích hợp pháp của bên thứ ba hoặc vi phạm quy định pháp luật, Bên sử dụng có nghĩa vụ <strong>tự chịu toàn bộ chi phí pháp lý, tự giải quyết tranh chấp và bồi thường 100% thiệt hại phát sinh</strong>, đảm bảo giữ cho Nhà phát triển và Bên cung cấp bản quyền hoàn toàn không bị phương hại.
        </p>
      </div>

      <div>
        <strong style={{ color: '#7dd3fc', display: 'block', marginBottom: '0.18rem' }}>
          Điều 5. Quy định Quản lý Mã Bản Quyền (License Key) & Hiệu lực Thời hạn
        </strong>
        <p>
          Mã Bản Quyền được cấp gắn cố định với Mã Thiết Bị phần cứng (<code>HWID</code>) và tách biệt độc lập giữa hai dòng sản phẩm: Bản Ứng Dụng 1 Máy (<code>CHAO1-APP</code>) và Bản Web Mạng LAN (<code>CHAO1-WEB</code>), không được sử dụng chéo giữa hai phiên bản. Khi hết thời hạn sử dụng hoặc khi đã thay thế sang Mã Bản Quyền mới, Mã Bản Quyền cũ tự động chấm dứt hiệu lực vĩnh viễn và không thể kích hoạt lại.
        </p>
      </div>

      {showEndMarker && (
        <div
          style={{
            marginTop: '0.25rem',
            padding: '0.5rem 0.65rem',
            borderRadius: '8px',
            background: 'rgba(16, 185, 129, 0.09)',
            border: '1px dashed rgba(52, 211, 153, 0.35)',
            textAlign: 'center',
            fontSize: '0.72rem',
            fontWeight: 600,
            color: '#6ee7b7',
          }}
        >
          — KẾT THÚC VĂN BẢN ĐIỀU KHOẢN DỊCH VỤ & MIỄN TRỪ TRÁCH NHIỆM (PHIÊN BẢN 2026.2) —
        </div>
      )}
    </div>
  );
}

/**
 * Modal Pháp lý Bắt buộc sau mỗi lần nhập Key thành công (và lần đầu trên trình duyệt máy trạm Web LAN):
 * Người dùng PHẢI kéo thanh cuộn xuống hết 100% văn bản mới mở khóa ô tích & nút "Tôi Đồng Ý Và Xác Nhận".
 */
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
    } catch (err) {
      setErrMsg(err.message || 'Lỗi kết nối máy chủ khi xác nhận điều khoản.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="history-backdrop"
      style={{
        justifyContent: 'center',
        alignItems: 'center',
        padding: '0.9rem',
        zIndex: 160,
        background: 'rgba(3, 8, 17, 0.86)',
        backdropFilter: 'blur(8px)',
      }}
    >
      <div
        className="license-card"
        style={{
          maxWidth: '670px',
          width: '100%',
          maxHeight: '92vh',
          overflowY: 'auto',
          gap: '0.82rem',
          padding: '1.25rem 1.4rem',
        }}
      >
        {/* Tiêu đề Modal Pháp lý */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0, flex: 1 }}>
            <div className="license-emblem unlocked" style={{ flexShrink: 0 }}>
              <Scale size={22} />
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                <h2 style={{ fontSize: '1.08rem', fontWeight: 700, color: '#f0f9ff' }}>
                  Điều Khoản Dịch Vụ & Pháp Lý Miễn Trừ Trách Nhiệm
                </h2>
                <span
                  className="brand-version"
                  style={{
                    color: hasScrolledToEnd ? '#6ee7b7' : '#fde68a',
                    borderColor: hasScrolledToEnd ? 'rgba(52, 211, 153, 0.45)' : 'rgba(245, 158, 11, 0.42)',
                    background: hasScrolledToEnd ? 'rgba(16, 185, 129, 0.14)' : 'rgba(245, 158, 11, 0.14)',
                  }}
                >
                  {hasScrolledToEnd ? '✓ Đã đọc hết 100%' : `Đã cuộn đọc: ${scrollPct}%`}
                </span>
              </div>
              <p style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '0.18rem', lineHeight: 1.45 }}>
                License Key hợp lệ ({license?.plan_label || 'Thương mại'} • {license?.customer_name || 'Thiết bị đã xác thực'}). Vui lòng kéo đọc hết toàn bộ điều khoản xuống cuối khung bên dưới để mở khóa xác nhận.
              </p>
            </div>
          </div>
        </div>

        {/* Thanh tiến độ đọc trực quan */}
        <div
          style={{
            height: '5px',
            borderRadius: '999px',
            background: 'rgba(15, 28, 46, 0.95)',
            overflow: 'hidden',
            border: '1px solid rgba(56, 189, 248, 0.18)',
          }}
        >
          <div
            style={{
              height: '100%',
              width: `${hasScrolledToEnd ? 100 : scrollPct}%`,
              transition: 'width 120ms ease-out',
              background: hasScrolledToEnd
                ? 'linear-gradient(90deg, #0ea5e9, #10b981, #2dd4bf)'
                : 'linear-gradient(90deg, #0284c7, #38bdf8)',
            }}
          />
        </div>

        {/* Khung nội dung Điều khoản Dịch vụ & Miễn trừ trách nhiệm bắt buộc kéo xuống hết */}
        <div
          ref={scrollBoxRef}
          onScroll={evaluateScrollPosition}
          style={{
            maxHeight: '250px',
            overflowY: 'auto',
            padding: '0.9rem 1rem',
            borderRadius: '11px',
            background: 'rgba(5, 11, 20, 0.96)',
            border: `1px solid ${hasScrolledToEnd ? 'rgba(52, 211, 153, 0.36)' : 'rgba(56, 189, 248, 0.28)'}`,
          }}
        >
          <LegalContractContent showEndMarker />
        </div>

        {/* Nhắc nhở khi người dùng chưa kéo hết xuống cuối */}
        {!hasScrolledToEnd && (
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '0.5rem',
              flexWrap: 'wrap',
              padding: '0.46rem 0.75rem',
              borderRadius: '9px',
              background: 'rgba(245, 158, 11, 0.11)',
              border: '1px solid rgba(251, 191, 36, 0.34)',
              fontSize: '0.74rem',
              color: '#fde68a',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.38rem' }}>
              <ArrowDownCircle size={15} color="#fbbf24" style={{ flexShrink: 0 }} />
              <span>Hãy kéo thanh cuộn xuống hết dòng cuối cùng của văn bản để mở ô tích đồng ý.</span>
            </span>
            <button
              type="button"
              onClick={handleNudgeScrollDown}
              className="tag-pill"
              style={{
                fontSize: '0.7rem',
                padding: '0.16rem 0.58rem',
                color: '#fef3c7',
                borderColor: 'rgba(251, 191, 36, 0.45)',
                background: 'rgba(245, 158, 11, 0.18)',
              }}
            >
              Cuộn đọc tiếp &darr;
            </button>
          </div>
        )}

        {/* Ô tích xác nhận (Chỉ cho phép tích SAU KHI đã kéo xuống hết 100%, tuyệt đối không tự tick sẵn) */}
        <label
          className={`license-consent-box ${agreedCheckbox ? 'checked' : ''}`}
          style={{
            opacity: hasScrolledToEnd ? 1 : 0.48,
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
              width: '16px',
              height: '16px',
              marginTop: '2px',
              accentColor: '#10b981',
              flexShrink: 0,
              cursor: hasScrolledToEnd ? 'pointer' : 'not-allowed',
            }}
          />
          <span style={{ fontSize: '0.78rem', color: agreedCheckbox ? '#ecfdf5' : '#cbd5e1', lineHeight: 1.48 }}>
            <strong>Tôi đã đọc toàn bộ nội dung từ đầu đến cuối</strong>, hiểu rõ và hoàn toàn đồng ý với <strong>Điều khoản Dịch vụ, Quy định Pháp luật & Tuyên bố Miễn trừ Trách nhiệm</strong> cho Nhà cung cấp và Nhà phát triển.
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
        padding: '0.82rem 0.92rem',
        borderRadius: '10px',
        background: 'rgba(5, 11, 20, 0.94)',
        border: '1px solid rgba(56, 189, 248, 0.20)',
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
        padding: '0.72rem 0.9rem',
        borderRadius: '11px',
        background: 'rgba(14, 165, 233, 0.08)',
        border: '1px solid rgba(56, 189, 248, 0.28)',
        fontSize: '0.76rem',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.45rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.42rem', color: '#7dd3fc', fontWeight: 600 }}>
          <Headset size={15} color="#38bdf8" style={{ flexShrink: 0 }} />
          <span>
            {isExpired ? `Liên hệ ${adminName} để nhận Key gia hạn mới:` : `Liên hệ cấp Mã Bản Quyền (${adminName}):`}
          </span>
        </div>

        {phoneZalo && (
          <button
            type="button"
            onClick={handleCopyPhone}
            className="tag-pill"
            style={{
              fontSize: '0.7rem',
              padding: '0.14rem 0.55rem',
              color: '#e0f2fe',
              borderColor: 'rgba(56, 189, 248, 0.4)',
              background: 'rgba(14, 165, 233, 0.16)',
            }}
          >
            {copiedPhone ? <Check size={11} color="#34d399" /> : <Copy size={11} />}
            <span>{copiedPhone ? 'Đã chép SĐT/Zalo' : `SĐT / Zalo: ${phoneZalo}`}</span>
          </button>
        )}
      </div>

      {hasCustomContact ? (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', color: '#cbd5e1', lineHeight: 1.45 }}>
          {contactLink && (
            <span>
              Kênh hỗ trợ:{' '}
              {contactLink.startsWith('http') ? (
                <a
                  href={contactLink}
                  target="_blank"
                  rel="noreferrer"
                  style={{ color: '#5eead4', textDecoration: 'underline' }}
                >
                  {contactLink}
                </a>
              ) : (
                <strong style={{ color: '#e0f2fe' }}>{contactLink}</strong>
              )}
            </span>
          )}
          {vendorContact?.support_note && (
            <span style={{ color: 'var(--text-muted)', fontSize: '0.73rem' }}>{vendorContact.support_note}</span>
          )}
        </div>
      ) : (
        <span style={{ color: '#cbd5e1', fontSize: '0.74rem', lineHeight: 1.45 }}>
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

  // Nếu Key đã hợp lệ nhưng đang chờ xác nhận Modal Pháp lý bắt buộc cuộn 100%, hiển thị trực tiếp Modal đó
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

  const trimmedKey = licenseInput.trim();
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
      // Nếu trình duyệt chặn đọc clipboard tự động thì người dùng nhấn Ctrl+V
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
              <RefreshCw size={21} color="#fbbf24" />
            ) : (
              <Lock size={21} />
            )}
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <h2 style={{ fontSize: '1.14rem', fontWeight: 700, color: '#f0f9ff', letterSpacing: '-0.01em' }}>
                {isUnlocked
                  ? 'Bản Quyền Thiết Bị ChaoStudio'
                  : isExpired
                    ? 'Bản Quyền Đã Hết Hạn — Yêu Cầu Nhập Key Mới'
                    : 'Kích Hoạt Bản Quyền ChaoStudio'}
              </h2>
              <span
                className="brand-version"
                style={
                  isUnlocked
                    ? {
                        color: '#6ee7b7',
                        borderColor: 'rgba(52, 211, 153, 0.4)',
                        background: 'rgba(16, 185, 129, 0.12)',
                      }
                    : isExpired
                      ? {
                          color: '#fca5a5',
                          borderColor: 'rgba(248, 113, 113, 0.42)',
                          background: 'rgba(239, 68, 68, 0.14)',
                        }
                      : {
                          color: '#fde68a',
                          borderColor: 'rgba(245, 158, 11, 0.38)',
                          background: 'rgba(245, 158, 11, 0.12)',
                        }
                }
              >
                {isUnlocked ? 'Đã mở khóa' : isExpired ? 'Key đã hết hạn' : 'Đang khóa'}
              </span>
            </div>
            <p style={{ fontSize: '0.79rem', color: 'var(--text-muted)', marginTop: '0.18rem', lineHeight: 1.45 }}>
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
            style={{ padding: '0.32rem 0.5rem', borderRadius: '8px' }}
            title="Đóng cửa sổ"
          >
            <X size={15} />
          </button>
        )}
      </div>

      {/* TRƯỜNG HỢP 1: ĐÃ MỞ KHÓA -> POPUP QUẢN LÝ LICENSE TRÊN HEADER */}
      {isUnlocked ? (
        <>
          <div className="hwid-terminal-box" style={{ padding: '0.68rem 0.95rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', minWidth: 0, flexWrap: 'wrap' }}>
              <Cpu size={17} color="#38bdf8" style={{ flexShrink: 0 }} />
              <span style={{ fontSize: '0.77rem', color: 'var(--text-muted)', fontWeight: 500 }}>
                Mã Thiết Bị:
              </span>
              <code
                style={{
                  fontSize: '0.98rem',
                  fontWeight: 700,
                  color: '#7dd3fc',
                  letterSpacing: '0.04em',
                  whiteSpace: 'nowrap',
                }}
              >
                {license?.hwid || '—'}
              </code>
            </div>

            <button
              type="button"
              onClick={handleCopyHwid}
              className="btn-secondary"
              style={{
                height: '33px',
                padding: '0 0.8rem',
                flexShrink: 0,
                background: copiedHwid ? 'rgba(16, 185, 129, 0.22)' : 'rgba(14, 165, 233, 0.18)',
                borderColor: copiedHwid ? 'rgba(52, 211, 153, 0.52)' : 'rgba(56, 189, 248, 0.42)',
                color: '#f0f9ff',
                fontWeight: 600,
              }}
            >
              {copiedHwid ? <Check size={13} color="#34d399" /> : <Copy size={13} color="#7dd3fc" />}
              <span>{copiedHwid ? 'Đã chép Mã máy' : 'Sao chép Mã máy'}</span>
            </button>
          </div>

          <div className="responsive-2col" style={{ gap: '0.75rem' }}>
            <div
              className="metric-tile"
              style={{
                padding: '0.82rem 0.95rem',
                gap: '0.32rem',
                background: 'rgba(8, 17, 29, 0.85)',
                borderColor: 'rgba(52, 211, 153, 0.24)',
              }}
            >
              <span className="metric-label">Gói & Phạm Vi Bản Quyền</span>
              <span
                style={{
                  fontSize: '0.98rem',
                  fontWeight: 700,
                  color: license?.expiring_soon ? '#fde68a' : '#6ee7b7',
                  lineHeight: 1.35,
                  wordBreak: 'break-word',
                }}
              >
                {license?.plan_label || 'Đã kích hoạt'}
              </span>
              <span style={{ fontSize: '0.75rem', color: '#cbd5e1', lineHeight: 1.4 }}>
                {license?.days_remaining < 0
                  ? 'Hiệu lực vĩnh viễn theo máy'
                  : `Còn ${license?.days_remaining ?? 0} ngày (đến ${license?.expires_date_vn || ''})`}
              </span>
              {license?.scope_label && (
                <div style={{ marginTop: '0.15rem' }}>
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.3rem',
                      fontSize: '0.7rem',
                      fontWeight: 600,
                      padding: '0.15rem 0.52rem',
                      borderRadius: '999px',
                      color: license.scope === 'single_pc' ? '#99f6e4' : '#bae6fd',
                      background:
                        license.scope === 'single_pc'
                          ? 'rgba(45, 212, 191, 0.12)'
                          : 'rgba(14, 165, 233, 0.14)',
                      border: `1px solid ${
                        license.scope === 'single_pc'
                          ? 'rgba(45, 212, 191, 0.34)'
                          : 'rgba(56, 189, 248, 0.34)'
                      }`,
                    }}
                  >
                    {license.scope === 'single_pc' ? <Monitor size={11} /> : <Globe size={11} />}
                    <span>{license.scope_label}</span>
                  </span>
                </div>
              )}
            </div>

            <div
              className="metric-tile"
              style={{
                padding: '0.82rem 0.95rem',
                gap: '0.32rem',
                background: 'rgba(8, 17, 29, 0.85)',
                borderColor: 'rgba(56, 189, 248, 0.22)',
              }}
            >
              <span className="metric-label">Đơn vị / Khách hàng đăng ký</span>
              <span
                style={{
                  fontSize: '0.94rem',
                  fontWeight: 700,
                  color: '#f0f9ff',
                  lineHeight: 1.38,
                  wordBreak: 'break-word',
                }}
              >
                {license?.customer_name || 'Khách hàng ChaoStudio'}
              </span>
              <span style={{ fontSize: '0.75rem', color: '#6ee7b7', lineHeight: 1.4 }}>
                Điều khoản & Miễn trừ TN: Đã xác nhận ✓
              </span>
              <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', lineHeight: 1.35 }}>
                Key cũ tự động thu hồi khi thay mới
              </span>
            </div>
          </div>

          {license?.expiring_soon && (
            <AdminContactCard vendorContact={vendorContact} isExpired />
          )}

          {successMsg && <div style={{ fontSize: '0.78rem', color: '#6ee7b7' }}>{successMsg}</div>}

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.52rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.45rem' }}>
              <button
                type="button"
                onClick={() => {
                  setShowRenewBox((v) => !v);
                  setErrorMsg('');
                }}
                className="btn-secondary"
                style={{ fontSize: '0.76rem' }}
              >
                <KeyRound size={13} color="#38bdf8" />
                <span>{showRenewBox ? 'Đóng ô gia hạn Key' : 'Nhập Key mới / Gia hạn thêm'}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowTermsDetail((v) => !v)}
                className="btn-secondary"
                style={{ fontSize: '0.76rem' }}
              >
                <Scale size={13} color="#7dd3fc" />
                <span>{showTermsDetail ? 'Ẩn điều khoản' : 'Xem Điều khoản & Miễn trừ TN'}</span>
              </button>
            </div>

            {showRenewBox && (
              <div className="sub-drawer" style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                <label className="field-label">
                  Dán Mã Bản Quyền ({requiredPrefix}) mới từ Admin vào đây (Key cũ sẽ tự động bị thu hồi):
                </label>
                <textarea
                  rows={2}
                  value={licenseInput}
                  onChange={(e) => {
                    setLicenseInput(e.target.value);
                    setErrorMsg('');
                  }}
                  placeholder={`${requiredPrefix}.eyJoIjoiQ1Mt...`}
                  className="control-textarea mono"
                  style={{ minHeight: '66px', fontSize: '0.78rem', resize: 'none' }}
                />
                {isWrongEditionPrefix && (
                  <div style={{ fontSize: '0.74rem', color: '#fca5a5' }}>
                    ⚠ Mã bạn vừa dán thuộc <strong>{otherEditionLabel} ({otherPrefix})</strong>, không dùng được cho <strong>{expectedEditionLabel}</strong>. Vui lòng nhập mã bắt đầu bằng <code>{requiredPrefix}.</code>
                  </div>
                )}
                {isMalformedKey && (
                  <div style={{ fontSize: '0.74rem', color: '#fcd34d' }}>
                    ⚠ Định dạng chưa đúng: Mã của {expectedEditionLabel} bắt đầu bằng <code>{requiredPrefix}.</code>
                  </div>
                )}
                {errorMsg && <div style={{ fontSize: '0.75rem', color: '#fca5a5' }}>{errorMsg}</div>}
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    onClick={handleActivateLicense}
                    disabled={activating || !isKeyFormatValid}
                    className="btn-generate"
                    style={{ width: 'auto', height: '36px', padding: '0 1.15rem', fontSize: '0.81rem' }}
                  >
                    {activating ? <Loader2 size={14} className="loader" /> : <ShieldCheck size={14} />}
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
              paddingTop: '0.7rem',
              borderTop: '1px solid rgba(148, 163, 184, 0.15)',
            }}
          >
            {license?.is_seller_machine ? (
              <Link
                to="/seller"
                onClick={() => onCloseModal?.()}
                className="btn-secondary"
                style={{
                  fontSize: '0.75rem',
                  borderColor: 'rgba(45, 212, 191, 0.42)',
                  color: '#5eead4',
                }}
              >
                <Award size={13} />
                <span>Mở trang Phát hành & Cấp Key</span>
              </Link>
            ) : (
              <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                Bản quyền gắn cố định theo Mã Thiết Bị
              </span>
            )}

            <button
              type="button"
              onClick={handleDeactivateLicense}
              disabled={deactivating}
              className="btn-secondary"
              style={{
                fontSize: '0.75rem',
                color: '#fca5a5',
                borderColor: 'rgba(248, 113, 113, 0.32)',
              }}
              title="Gỡ và thu hồi License Key hiện tại, đưa phần mềm về màn hình Khóa"
            >
              <LogOut size={13} />
              <span>{deactivating ? 'Đang gỡ...' : 'Gỡ Key & Khóa phần mềm'}</span>
            </button>
          </div>
        </>
      ) : (
        /* TRƯỜNG HỢP 2: MÀN HÌNH KHÓA BẮT BUỘC NHẬP KEY MỚI (CHƯA KÍCH HOẠT HOẶC KEY CŨ ĐÃ HẾT HẠN) */
        <>
          {/* Khung cảnh báo nổi bật khi Key cũ ĐÃ HẾT HẠN */}
          {license?.state === 'expired' && !errorMsg && (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '0.36rem',
                padding: '0.8rem 0.95rem',
                borderRadius: '11px',
                background: 'linear-gradient(135deg, rgba(239, 68, 68, 0.16), rgba(245, 158, 11, 0.12))',
                border: '1px solid rgba(248, 113, 113, 0.48)',
                fontSize: '0.77rem',
                lineHeight: 1.5,
                color: '#fef3c7',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700, color: '#fca5a5' }}>
                <AlertTriangle size={16} color="#f87171" style={{ flexShrink: 0 }} />
                <span>
                  {license.previous_plan_label || 'Mã Bản Quyền'} của &ldquo;{license.customer_name || 'Thiết bị này'}&rdquo; đã hết hạn ({license.expires_date_vn})
                </span>
              </div>
              <span style={{ color: '#e2e8f0', fontSize: '0.75rem' }}>
                <strong>Key cũ đã hết hiệu lực và không thể sử dụng lại.</strong> Toàn bộ <strong>giọng mẫu riêng do bạn tạo/tải lên trên máy</strong>, Từ điển phát âm và Lịch sử bản thu vẫn được giữ nguyên 100% — khi dán <strong>License Key mới</strong> từ Admin, phần mềm sẽ giữ nguyên toàn bộ giọng của bạn đồng thời tự động mở khóa đúng các giọng theo quyền của Key mới.
              </span>
            </div>
          )}

          {/* Thanh tiến trình 3 bước rõ ràng */}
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

          {/* Hộp báo lỗi đỏ khi nhập phải Key đã hết hạn, Key cũ đã thu hồi, sai máy hoặc sai chữ ký */}
          {topAlertMessage && (
            <div className="license-alert-error">
              <AlertTriangle size={17} color="#f87171" style={{ flexShrink: 0, marginTop: '1px' }} />
              <div>
                <strong style={{ display: 'block', color: '#fca5a5', fontSize: '0.8rem', marginBottom: '0.1rem' }}>
                  Không thể kích hoạt Mã Bản Quyền
                </strong>
                <span>{topAlertMessage}</span>
              </div>
            </div>
          )}

          {/* BƯỚC 1: MÃ THIẾT BỊ + THÔNG TIN LIÊN HỆ ADMIN */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
              <span style={{ fontSize: '0.76rem', fontWeight: 600, color: '#cbd5e1' }}>
                Bước 1 — Mã Thiết Bị của máy tính này
              </span>
              <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                Cố định theo phần cứng máy
              </span>
            </div>

            <div className="hwid-terminal-box">
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', minWidth: 0 }}>
                <Cpu size={17} color="#38bdf8" style={{ flexShrink: 0 }} />
                <code
                  style={{
                    fontSize: '1.06rem',
                    fontWeight: 700,
                    color: '#7dd3fc',
                    letterSpacing: '0.05em',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {license?.hwid || 'Đang đọc...'}
                </code>
              </div>

              <button
                type="button"
                onClick={handleCopyHwid}
                className="btn-secondary"
                style={{
                  height: '34px',
                  padding: '0 0.82rem',
                  flexShrink: 0,
                  background: copiedHwid ? 'rgba(16, 185, 129, 0.22)' : 'rgba(14, 165, 233, 0.20)',
                  borderColor: copiedHwid ? 'rgba(52, 211, 153, 0.55)' : 'rgba(56, 189, 248, 0.45)',
                  color: '#f0f9ff',
                  fontWeight: 600,
                }}
              >
                {copiedHwid ? <Check size={14} color="#34d399" /> : <Copy size={14} color="#7dd3fc" />}
                <span>{copiedHwid ? 'Đã chép Mã máy!' : 'Sao chép Mã máy'}</span>
              </button>
            </div>

            <AdminContactCard vendorContact={vendorContact} isExpired={isExpired} />
          </div>

          {/* BƯỚC 2: Ô DÁN LICENSE KEY MỚI */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.38rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                <label className="field-label" style={{ margin: 0, color: '#cbd5e1', fontWeight: 600 }}>
                  {isExpired
                    ? 'Bước 2 — Nhập License Key mới do Admin cấp'
                    : 'Bước 2 — Nhập Mã Bản Quyền (License Key)'}
                </label>
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.28rem',
                    fontSize: '0.68rem',
                    fontWeight: 700,
                    padding: '0.12rem 0.5rem',
                    borderRadius: '999px',
                    color: isAppEdition ? '#5eead4' : '#7dd3fc',
                    background: isAppEdition ? 'rgba(45, 212, 191, 0.12)' : 'rgba(14, 165, 233, 0.14)',
                    border: `1px solid ${isAppEdition ? 'rgba(45, 212, 191, 0.36)' : 'rgba(56, 189, 248, 0.36)'}`,
                  }}
                >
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
                    style={{ fontSize: '0.68rem', padding: '0.12rem 0.45rem' }}
                  >
                    Xóa
                  </button>
                )}
                <button
                  type="button"
                  onClick={handlePasteFromClipboard}
                  className="tag-pill"
                  style={{
                    fontSize: '0.69rem',
                    padding: '0.14rem 0.52rem',
                    color: '#7dd3fc',
                    borderColor: 'rgba(56, 189, 248, 0.35)',
                    background: 'rgba(14, 165, 233, 0.12)',
                  }}
                  title="Dán nhanh License Key đã copy trong bộ nhớ tạm"
                >
                  <ClipboardPaste size={11} />
                  <span>Dán nhanh</span>
                </button>
              </div>
            </div>

            <textarea
              rows={3}
              value={licenseInput}
              onChange={(e) => {
                setLicenseInput(e.target.value);
                if (errorMsg) setErrorMsg('');
              }}
              placeholder={`Dán mã kích hoạt ${expectedEditionLabel} bắt đầu bằng ${requiredPrefix}...`}
              className="control-textarea mono"
              style={{
                minHeight: '72px',
                maxHeight: '92px',
                resize: 'none',
                fontSize: '0.78rem',
                lineHeight: 1.48,
                background: 'rgba(6, 12, 22, 0.90)',
                borderColor: isWrongEditionPrefix
                  ? 'rgba(248, 113, 113, 0.65)'
                  : isMalformedKey
                    ? 'rgba(245, 158, 11, 0.55)'
                    : isKeyFormatValid
                      ? 'rgba(52, 211, 153, 0.48)'
                      : undefined,
              }}
            />

            {isWrongEditionPrefix && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.38rem',
                  fontSize: '0.73rem',
                  color: '#fca5a5',
                }}
              >
                <AlertTriangle size={13} style={{ flexShrink: 0 }} />
                <span>
                  Mã vừa dán là Key của <strong>{otherEditionLabel} ({otherPrefix})</strong>, không dùng được cho <strong>{expectedEditionLabel}</strong>. Hãy nhập Key bắt đầu bằng <code>{requiredPrefix}.</code>
                </span>
              </div>
            )}

            {isMalformedKey && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.38rem',
                  fontSize: '0.73rem',
                  color: '#fcd34d',
                }}
              >
                <AlertTriangle size={13} style={{ flexShrink: 0 }} />
                <span>
                  Định dạng mã chưa đúng: License Key của {expectedEditionLabel} luôn bắt đầu bằng <code>{requiredPrefix}.</code>
                </span>
              </div>
            )}
          </div>

          {/* Tóm tắt lưu ý pháp lý trước khi bấm Kích hoạt (Sau khi Key hợp lệ sẽ bật Modal bắt buộc kéo đọc 100%) */}
          <div className="license-warning-callout">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.42rem', color: '#fde68a', fontSize: '0.76rem', fontWeight: 600 }}>
                <ShieldAlert size={15} color="#fbbf24" style={{ flexShrink: 0 }} />
                <span>Quy trình Xác nhận Điều khoản & Miễn trừ Trách nhiệm</span>
              </div>

              <button
                type="button"
                onClick={() => setShowTermsDetail((v) => !v)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: '#7dd3fc',
                  fontSize: '0.72rem',
                  fontWeight: 500,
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

            <p style={{ fontSize: '0.74rem', color: '#cbd5e1', lineHeight: 1.48 }}>
              Ngay sau khi xác thực License Key thành công, hệ thống sẽ hiển thị <strong>Hộp thoại Điều khoản Dịch vụ & Tuyên bố Miễn trừ Trách nhiệm</strong> — người dùng cần kéo đọc hết 100% nội dung và xác nhận đồng ý trước khi vào phòng thu.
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
                paddingTop: '0.65rem',
                borderTop: '1px dashed rgba(45, 212, 191, 0.24)',
                fontSize: '0.75rem',
                color: 'var(--text-muted)',
              }}
            >
              <span>Máy Chủ sở hữu (Bản Quản Trị):</span>
              <Link
                to="/seller"
                onClick={() => onCloseModal?.()}
                className="tag-pill"
                style={{
                  color: '#5eead4',
                  borderColor: 'rgba(45, 212, 191, 0.45)',
                  background: 'rgba(45, 212, 191, 0.11)',
                  textDecoration: 'none',
                  fontWeight: 600,
                  padding: '0.2rem 0.65rem',
                }}
              >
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
    return <div className="license-hero-wrap">{cardElement}</div>;
  }

  return (
    <div
      className="history-backdrop"
      style={{
        justifyContent: 'center',
        alignItems: 'center',
        padding: '1rem',
        zIndex: 130,
      }}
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
