/**
 * ============================================================================
 * MODULE: pages/SellerAdmin.jsx
 * Trung Tâm Phát Hành 2 Phiên Bản & Cấp License Key (Pastel Fox v2)
 * Chỉ hiển thị trên máy Chủ sở hữu (ẩn 100% trên bản giao khách)
 * ============================================================================
 */

import { useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import {
  KeyRound,
  Copy,
  Check,
  PackageCheck,
  Loader2,
  ShieldCheck,
  ArrowLeft,
  Headset,
  Save,
  Monitor,
  Globe,
  FolderCheck,
  Users,
  Download,
  RefreshCw,
  Trash2,
  Plus,
  Search,
  X,
  ArrowLeftRight,
  ShieldAlert,
  Award,
  MessageSquare,
  BellRing,
  DollarSign,
} from 'lucide-react';
import { ChaoIcon } from '../components/brand';
import { apiFetch, buildApiUrl, copyTextSafe, PREMIUM_FEATURES_LIST } from '../services/api';

const EVERGREEN_RELEASE_URL = 'https://github.com/chaoscutis1tg/ChaosCloneVoice/releases/latest';

function formatVnd(amount) {
  const n = Math.max(0, Math.round(Number(amount) || 0));
  return `${n.toLocaleString('vi-VN')} đ`;
}

function buildZaloHandoverText(rec, vendorInfo) {
  const isWeb = rec.scope === 'lan_server';
  const zipName = isWeb ? 'ChaoStudioWebsite.zip' : 'ChaoStudioApplication.zip';
  const exeName = isWeb ? 'ChaoStudio_WebLAN.exe' : 'ChaoStudio.exe';
  const tierName = rec.tier === 'basic' ? 'Gói Cơ Bản' : 'Gói VIP (Mở full tính năng)';
  const voicesCount = rec.voice_count ?? rec.allowed_voices?.length ?? 0;
  const expText =
    rec.expires_date_vn ||
    (rec.expires_at && rec.expires_at > 0
      ? new Date(rec.expires_at * 1000).toLocaleString('vi-VN')
      : 'Vĩnh viễn');
  const supportLine = [vendorInfo?.admin_name, vendorInfo?.phone_zalo].filter(Boolean).join(' • ');

  return [
    `🎉 BÀN GIAO BẢN QUYỀN CHAOSTUDIO CHÍNH THỨC`,
    `• Khách hàng: ${rec.customer_name || 'Quý khách'}`,
    `• Phiên bản: ${isWeb ? 'Bản Web Phòng Thu (Mạng LAN)' : 'Bản Ứng Dụng Cá Nhân (1 Máy)'}`,
    `• Hạng gói: ${rec.plan_label || 'Thương mại'} • ${tierName}`,
    `• Thời hạn: ${expText}`,
    `• Mã thiết bị (HWID): ${rec.hwid}`,
    `• Kho giọng mở khóa kèm Key: ${voicesCount} giọng mẫu bản quyền`,
    ``,
    `📥 1. Link tải bộ cài chính thức mới nhất:`,
    `${EVERGREEN_RELEASE_URL}`,
    `(Tải file ${zipName} -> Giải nén -> Bấm mở ${exeName})`,
    ``,
    `🔑 2. Mã Bản Quyền (License Key) kích hoạt của bạn:`,
    `${rec.license_key}`,
    ``,
    `✅ 3. Hướng dẫn kích hoạt (chỉ 30 giây):`,
    `Mở phần mềm -> Dán Mã Bản Quyền ở trên -> Kéo đọc hết Điều khoản xuống cuối trang & bấm Đồng ý là sử dụng ngay 100% Offline!`,
    supportLine ? `📞 Hỗ trợ kỹ thuật & gia hạn: ${supportLine}` : '',
  ]
    .filter((ln, idx, arr) => ln !== '' || arr[idx - 1] !== '')
    .join('\n');
}

function buildZaloRenewalReminderText(cust, vendorInfo) {
  const supportLine = [vendorInfo?.admin_name, vendorInfo?.phone_zalo].filter(Boolean).join(' - ');
  const statusPhrase =
    cust.status === 'expired'
      ? `đã hết hạn vào ngày ${cust.expires_date_vn}`
      : `sắp hết hạn vào ngày ${cust.expires_date_vn} (${cust.status_label})`;
  return [
    `🔔 THÔNG BÁO GIA HẠN BẢN QUYỀN CHAOSTUDIO`,
    `Chào ${cust.customer_name || 'anh/chị'}, gói bản quyền ChaoStudio (${cust.plan_label}) trên thiết bị ${cust.hwid} của mình ${statusPhrase}.`,
    `Khi gia hạn Key mới, toàn bộ giọng riêng anh/chị đã tạo trên máy cùng ${cust.voice_count || 0} giọng mẫu đang dùng sẽ được giữ nguyên 100%, chỉ cần dán Key mới là dùng tiếp ngay không cần cài lại.`,
    supportLine
      ? `Anh/chị nhắn lại giúp ${supportLine} để bên mình cấp Key gia hạn ưu đãi ngay nhé!`
      : `Anh/chị nhắn lại để bên mình cấp Key gia hạn ưu đãi ngay nhé!`,
  ].join('\n');
}

function downloadLicenseCertificatePng(rec, vendorInfo) {
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 680;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Nền Gradient Ocean Navy sang trọng
  const bgGrad = ctx.createLinearGradient(0, 0, 1200, 680);
  bgGrad.addColorStop(0, '#0B1D2E');
  bgGrad.addColorStop(0.55, '#12314C');
  bgGrad.addColorStop(1, '#0D253B');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, 1200, 680);

  // Họa tiết ánh sáng mềm góc phải
  const glow = ctx.createRadialGradient(980, 130, 30, 980, 130, 360);
  glow.addColorStop(0, 'rgba(142, 202, 230, 0.22)');
  glow.addColorStop(1, 'rgba(142, 202, 230, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 1200, 680);

  // Khung viền đôi chứng nhận
  ctx.strokeStyle = 'rgba(142, 202, 230, 0.45)';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(28, 28, 1144, 624);
  ctx.strokeStyle = 'rgba(168, 230, 207, 0.22)';
  ctx.lineWidth = 1;
  ctx.strokeRect(40, 40, 1120, 600);

  // Tiêu đề thương hiệu
  ctx.fillStyle = '#A8E6CF';
  ctx.font = '700 18px "Segoe UI", Arial, sans-serif';
  ctx.fillText('CHAOSTUDIO AI VOICE PRODUCTION • OFFICIAL COMMERCIAL LICENSE', 76, 92);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 40px "Segoe UI", Arial, sans-serif';
  ctx.fillText('THẺ CHỨNG NHẬN BẢN QUYỀN PHẦN MỀM', 76, 146);

  // Huy hiệu trạng thái góc phải
  const isVip = (rec.tier || 'vip') !== 'basic';
  ctx.fillStyle = isVip ? 'rgba(168, 230, 207, 0.16)' : 'rgba(142, 202, 230, 0.16)';
  ctx.strokeStyle = isVip ? '#A8E6CF' : '#8ECAE6';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.roundRect(855, 76, 268, 64, 14);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = isVip ? '#A8E6CF' : '#8ECAE6';
  ctx.font = '800 20px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(isVip ? '★ HẠNG VIP FULL' : '● GÓI CƠ BẢN', 989, 106);
  ctx.font = '600 13px "Segoe UI", Arial, sans-serif';
  ctx.fillStyle = '#D7ECF7';
  ctx.fillText(rec.key_prefix || (rec.scope === 'lan_server' ? 'CHAO1-WEB (LAN)' : 'CHAO1-APP (1 PC)'), 989, 128);
  ctx.textAlign = 'left';

  // Đường kẻ phân cách
  ctx.strokeStyle = 'rgba(142, 202, 230, 0.25)';
  ctx.beginPath();
  ctx.moveTo(76, 176);
  ctx.lineTo(1124, 176);
  ctx.stroke();

  // Thông tin khách hàng sở hữu
  ctx.fillStyle = '#8ECAE6';
  ctx.font = '600 16px "Segoe UI", Arial, sans-serif';
  ctx.fillText('ĐƠN VỊ / KHÁCH HÀNG SỞ HỮU BẢN QUYỀN:', 76, 222);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 34px "Segoe UI", Arial, sans-serif';
  ctx.fillText((rec.customer_name || 'Khách hàng ChaoStudio').slice(0, 46), 76, 268);

  // Lưới 2x3 thông số chứng nhận
  const expDisplay =
    rec.expires_date_vn ||
    (rec.expires_at && rec.expires_at > 0
      ? new Date(rec.expires_at * 1000).toLocaleString('vi-VN')
      : 'Vĩnh viễn (Trọn đời)');
  const issDisplay =
    rec.issued_date_vn ||
    (rec.issued_at
      ? new Date(rec.issued_at * 1000).toLocaleString('vi-VN')
      : new Date().toLocaleString('vi-VN'));
  const voiceCnt = rec.voice_count ?? rec.allowed_voices?.length ?? 0;

  const fields = [
    ['MÃ THIẾT BỊ ĐĂNG KÝ (HWID)', rec.hwid || 'ANY'],
    ['PHIÊN BẢN CẤP PHÉP', rec.scope === 'lan_server' ? 'Bản Web Phòng Thu (Mạng LAN)' : 'Bản Ứng Dụng Cá Nhân (1 Máy)'],
    ['GÓI THỜI HẠN', rec.plan_label || 'Thương mại'],
    ['THỜI HẠN HIỆU LỰC', expDisplay],
    ['KHO GIỌNG MỞ KHÓA', `${voiceCnt} giọng mẫu bản quyền + 100% giọng riêng`],
    ['NGÀY CẤP CHỨNG NHẬN', issDisplay],
  ];

  fields.forEach(([label, val], idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const x = col === 0 ? 76 : 620;
    const y = 326 + row * 82;

    ctx.fillStyle = 'rgba(255, 255, 255, 0.045)';
    ctx.beginPath();
    ctx.roundRect(x, y - 26, 504, 66, 10);
    ctx.fill();

    ctx.fillStyle = '#8ECAE6';
    ctx.font = '700 12px "Segoe UI", Arial, sans-serif';
    ctx.fillText(label, x + 18, y - 4);

    ctx.fillStyle = '#F4FAFF';
    ctx.font = '700 19px "Segoe UI", Consolas, monospace';
    ctx.fillText(String(val || '').slice(0, 40), x + 18, y + 24);
  });

  // Chân trang xác thực chữ ký RSA-2048 & Nhà phát hành
  ctx.strokeStyle = 'rgba(142, 202, 230, 0.22)';
  ctx.beginPath();
  ctx.moveTo(76, 568);
  ctx.lineTo(1124, 568);
  ctx.stroke();

  const keyTail = (rec.license_key || '').slice(-22);
  ctx.fillStyle = '#9BBCD1';
  ctx.font = '600 14px "Segoe UI", Arial, sans-serif';
  ctx.fillText(
    `Nhà phát hành: ${vendorInfo?.admin_name || 'Admin ChaoStudio'}${vendorInfo?.phone_zalo ? ` • Zalo/SĐT: ${vendorInfo.phone_zalo}` : ''}`,
    76,
    602
  );
  ctx.fillStyle = '#6F95AE';
  ctx.font = '500 13px Consolas, monospace';
  ctx.fillText(`Chữ ký số RSA-2048 SHA-256 đã xác thực • Mã định danh Key: ...${keyTail}`, 76, 626);

  ctx.fillStyle = '#A8E6CF';
  ctx.font = '800 16px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('✓ VERIFIED RSA-2048', 1124, 612);

  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safeHwid = String(rec.hwid || 'Client').replace(/[^A-Z0-9-]/gi, '_');
    a.download = `ChungNhan_ChaoStudio_${safeHwid}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }, 'image/png');
}

export default function SellerAdmin({ licenseInfo, onLicenseUpdated }) {
  const navigate = useNavigate();
  const [myHwid, setMyHwid] = useState(licenseInfo?.hwid || '');
  const [serverDeploymentMode, setServerDeploymentMode] = useState('web_lan');
  const [allVoices, setAllVoices] = useState([]);
  const [royaltyFreeVoices, setRoyaltyFreeVoices] = useState([]);

  const [buyerHwid, setBuyerHwid] = useState('');
  const [buyerName, setBuyerName] = useState('');
  const [buyerContact, setBuyerContact] = useState('');
  const [buyerNote, setBuyerNote] = useState('');
  const [buyerScope, setBuyerScope] = useState('single_pc');
  const [buyerPlan, setBuyerPlan] = useState('lifetime');
  const [buyerTier, setBuyerTier] = useState('vip'); // 'vip' | 'basic'
  const [buyerFeatures, setBuyerFeatures] = useState([]);
  const [pricingDefaults, setPricingDefaults] = useState({
    single_pc: { demo: 0, days_3: 79000, trial: 149000, monthly: 299000, yearly: 1990000, lifetime: 3990000, custom: 299000 },
    lan_server: { demo: 0, days_3: 159000, trial: 299000, monthly: 599000, yearly: 3990000, lifetime: 7990000, custom: 599000 },
  });
  const [buyerPriceVnd, setBuyerPriceVnd] = useState(3990000);
  const [priceManuallyEdited, setPriceManuallyEdited] = useState(false);
  const [customDays, setCustomDays] = useState(90);
  const [demoMaxChars, setDemoMaxChars] = useState(250);
  const [demoMaxRenders, setDemoMaxRenders] = useState(15);
  const [forceAntiScam, setForceAntiScam] = useState(false);
  const [keyAllowedVoices, setKeyAllowedVoices] = useState([]);
  const [voiceCombos, setVoiceCombos] = useState([]);
  const [showNewComboInput, setShowNewComboInput] = useState(false);
  const [newComboName, setNewComboName] = useState('');
  const [savingCombo, setSavingCombo] = useState(false);

  const [customersData, setCustomersData] = useState({
    customers: [],
    summary: { total: 0, active: 0, expiring_soon: 0, expired: 0 },
  });
  const [crmSearch, setCrmSearch] = useState('');
  const [crmFilter, setCrmFilter] = useState('all'); // 'all' | 'expiring_soon' | 'expired'
  const [copiedRowId, setCopiedRowId] = useState('');
  const [copiedZaloId, setCopiedZaloId] = useState('');
  const [copiedRemindId, setCopiedRemindId] = useState('');
  const [copiedIssuedZalo, setCopiedIssuedZalo] = useState(false);
  const [editingPriceCustId, setEditingPriceCustId] = useState('');
  const [editingPriceInput, setEditingPriceInput] = useState('0');
  const [prefilledNotice, setPrefilledNotice] = useState('');
  const [transferringCustomerId, setTransferringCustomerId] = useState('');
  const [transferNewHwid, setTransferNewHwid] = useState('');
  const [transferReason, setTransferReason] = useState('Cài lại Windows / Đổi máy');
  const [transferBusy, setTransferBusy] = useState(false);
  const [issuingKey, setIssuingKey] = useState(false);
  const [issuedResult, setIssuedResult] = useState(null);
  const [productionAutoSynced, setProductionAutoSynced] = useState(false);
  const [issueErr, setIssueErr] = useState('');
  const [copiedKey, setCopiedKey] = useState(false);
  const [activatingThisPc, setActivatingThisPc] = useState(false);

  const [adminName, setAdminName] = useState('Admin ChaoStudio');
  const [phoneZalo, setPhoneZalo] = useState('');
  const [contactLink, setContactLink] = useState('');
  const [savingContact, setSavingContact] = useState(false);
  const [contactSaved, setContactSaved] = useState(false);

  const [prodPackages, setProdPackages] = useState(null);
  const [exportingMode, setExportingMode] = useState('');
  const [exportMsg, setExportMsg] = useState('');
  const [exportErr, setExportErr] = useState('');

  useEffect(() => {
    let active = true;
    const loadSellerData = async () => {
      try {
        const res = await apiFetch('/api/seller/info');
        if (!res.ok) return;
        const data = await res.json();
        if (active) {
          if (data.hwid) setMyHwid(data.hwid);
          if (data.deployment_mode) setServerDeploymentMode(data.deployment_mode);
          const voicesList = Array.isArray(data.voices) ? data.voices : [];
          const rfList = Array.isArray(data.royalty_free_voices) ? data.royalty_free_voices : [];
          setAllVoices(voicesList);
          setRoyaltyFreeVoices(rfList);
          const defaultVoices = rfList.length > 0 ? rfList : voicesList.slice(0, 5);
          setKeyAllowedVoices((prev) => (prev.length > 0 ? prev : defaultVoices));
          if (data.vendor_contact) {
            setAdminName(data.vendor_contact.admin_name || 'Admin ChaoStudio');
            setPhoneZalo(data.vendor_contact.phone_zalo || '');
            setContactLink(data.vendor_contact.contact_link || '');
          }
          if (data.production_packages) {
            setProdPackages(data.production_packages);
          }
          if (Array.isArray(data.voice_combos)) {
            setVoiceCombos(data.voice_combos);
          }
          if (data.customers_data) {
            setCustomersData(data.customers_data);
          }
          if (data.pricing_defaults) {
            setPricingDefaults(data.pricing_defaults);
          }
        }
      } catch {
        // ignore
      }
    };
    loadSellerData();
    return () => {
      active = false;
    };
  }, []);

  const suggestedPriceVnd = (() => {
    if (buyerPlan === 'demo') return 0;
    const scTable = pricingDefaults?.[buyerScope] || pricingDefaults?.single_pc || {};
    const base = Number(scTable[buyerPlan] ?? scTable.monthly ?? 0);
    return buyerTier === 'basic' && base > 0
      ? Math.round((base * 0.7) / 1000) * 1000
      : base;
  })();
  const effectiveBuyerPriceVnd =
    buyerPlan === 'demo' ? 0 : priceManuallyEdited ? buyerPriceVnd : suggestedPriceVnd;

  if (licenseInfo && !licenseInfo.is_seller_machine) {
    return <Navigate to="/" replace />;
  }

  const toggleKeyAllowedVoice = (vName) => {
    setKeyAllowedVoices((prev) =>
      prev.includes(vName) ? prev.filter((x) => x !== vName) : [...prev, vName]
    );
  };

  const handleIssueKey = async () => {
    if (!buyerHwid.trim() || issuingKey) return;
    setIssuingKey(true);
    setIssueErr('');
    setProductionAutoSynced(false);
    try {
      const payload = {
        target_hwid: buyerHwid.trim(),
        customer_name: buyerName.trim() || 'Khách hàng ChaoStudio',
        customer_contact: buyerContact.trim(),
        customer_note: buyerNote.trim(),
        plan: buyerPlan,
        scope: buyerScope,
        tier: buyerTier,
        allowed_features: buyerTier === 'vip' ? null : buyerFeatures,
        price_vnd: Math.max(0, Math.round(Number(effectiveBuyerPriceVnd) || 0)),
        allowed_voices: keyAllowedVoices,
        force_anti_scam: Boolean(forceAntiScam),
      };
      if (buyerPlan === 'custom') {
        payload.duration_days = Math.max(1, Math.min(3650, Number(customDays) || 30));
      } else if (buyerPlan === 'demo') {
        payload.max_chars_per_job = Math.max(40, Math.min(10000, Number(demoMaxChars) || 250));
        payload.max_renders = Math.max(1, Math.min(1000, Number(demoMaxRenders) || 15));
      }
      const res = await apiFetch('/api/license/issue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Không thể tạo Mã Bản Quyền.');
      setIssuedResult(data.issued);
      setPrefilledNotice('');
      if (data.customers_data) {
        setCustomersData(data.customers_data);
      }
      if (data.production_packages) {
        setProdPackages(data.production_packages);
      }
      if (data.production_auto_synced) {
        setProductionAutoSynced(true);
      }
    } catch (err) {
      setIssueErr(err.message || 'Lỗi khi tạo Mã Bản Quyền.');
    } finally {
      setIssuingKey(false);
    }
  };

  const handleCopyKey = async () => {
    if (!issuedResult?.license_key) return;
    const ok = await copyTextSafe(issuedResult.license_key);
    if (ok) {
      setCopiedKey(true);
      setTimeout(() => setCopiedKey(false), 2200);
    }
  };

  const handleActivateDirectlyOnThisMachine = async () => {
    if (!issuedResult?.license_key || activatingThisPc) return;
    setActivatingThisPc(true);
    setIssueErr('');
    try {
      const res = await apiFetch('/api/license/activate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          license_key: issuedResult.license_key,
          accept_legal: false,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Key này không dành cho Mã máy hiện tại.');
      window.dispatchEvent(new CustomEvent('chaostudio-license-updated'));
      await onLicenseUpdated?.();
      navigate('/');
    } catch (err) {
      setIssueErr(err.message || 'Không thể kích hoạt cho máy này.');
    } finally {
      setActivatingThisPc(false);
    }
  };

  const handleSaveVendorContact = async () => {
    if (savingContact) return;
    setSavingContact(true);
    try {
      const res = await apiFetch('/api/seller/contact', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          admin_name: adminName.trim() || 'Admin ChaoStudio',
          phone_zalo: phoneZalo.trim(),
          contact_link: contactLink.trim(),
        }),
      });
      if (res.ok) {
        setContactSaved(true);
        setTimeout(() => setContactSaved(false), 2500);
        window.dispatchEvent(new CustomEvent('chaostudio-license-updated'));
      }
    } finally {
      setSavingContact(false);
    }
  };

  const handleExportPackageByMode = async (pkgMode) => {
    if (exportingMode) return;
    setExportingMode(pkgMode);
    setExportErr('');
    setExportMsg('');
    try {
      await apiFetch('/api/seller/contact', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          admin_name: adminName.trim() || 'Admin ChaoStudio',
          phone_zalo: phoneZalo.trim(),
          contact_link: contactLink.trim(),
        }),
      });

      const res = await apiFetch('/api/license/prepare-package', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          demo_profiles: royaltyFreeVoices,
          package_mode: pkgMode,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || 'Không thể đóng gói bộ cài thương mại.');
      }

      if (data.production_packages) {
        setProdPackages(data.production_packages);
      }

      const dlUrl = buildApiUrl(data.download_url);
      const a = document.createElement('a');
      a.href = dlUrl;
      a.download = data.filename || 'ChaoStudio_Release.zip';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);

      const folderNote =
        pkgMode === 'desktop'
          ? 'production/Ban_Ung_Dung_1_May/'
          : 'production/Ban_Web_Mang_LAN/';
      setExportMsg(
        `Đã lưu vào "${folderNote}${data.filename}" và tải về máy (nhúng mã hóa đủ ${allVoices.length} giọng chờ mở khóa theo Key)!`
      );
    } catch (err) {
      setExportErr(err.message || 'Lỗi khi xuất bộ cài giao khách.');
    } finally {
      setExportingMode('');
    }
  };

  const handleBuildBothToProductionFolder = async () => {
    if (exportingMode) return;
    setExportingMode('both');
    setExportErr('');
    setExportMsg('');
    try {
      await apiFetch('/api/seller/contact', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          admin_name: adminName.trim() || 'Admin ChaoStudio',
          phone_zalo: phoneZalo.trim(),
          contact_link: contactLink.trim(),
        }),
      });

      const res = await apiFetch('/api/license/build-production', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          demo_profiles: royaltyFreeVoices,
          package_mode: 'both',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || 'Không thể đóng gói vào thư mục production.');
      }
      if (data.production_packages) {
        setProdPackages(data.production_packages);
      }
      setExportMsg(
        `Đã cập nhật đồng thời ChaoStudioApplication.zip và ChaoStudioWebsite.zip vào "production/" (nhúng mã hóa đủ ${allVoices.length} giọng)!`
      );
    } catch (err) {
      setExportErr(err.message || 'Lỗi khi lưu vào thư mục production.');
    } finally {
      setExportingMode('');
    }
  };

  const isIssuedForCurrentPc =
    issuedResult && (issuedResult.hwid === myHwid || issuedResult.hwid === 'ANY');
  const currentRunningScope = serverDeploymentMode === 'desktop' ? 'single_pc' : 'lan_server';
  const canActivateDirectlyHere = Boolean(
    isIssuedForCurrentPc && issuedResult?.scope === currentRunningScope
  );

  const handleSaveNewCombo = async () => {
    const clean = newComboName.trim();
    if (!clean || keyAllowedVoices.length === 0 || savingCombo) return;
    setSavingCombo(true);
    setIssueErr('');
    try {
      const res = await apiFetch('/api/seller/combos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: clean, voices: keyAllowedVoices }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Không thể lưu Combo giọng.');
      if (Array.isArray(data.voice_combos)) {
        setVoiceCombos(data.voice_combos);
      }
      setNewComboName('');
      setShowNewComboInput(false);
    } catch (err) {
      setIssueErr(err.message || 'Lỗi lưu Combo giọng.');
    } finally {
      setSavingCombo(false);
    }
  };

  const handleDeleteCombo = async (comboId) => {
    try {
      const res = await apiFetch(`/api/seller/combos/${encodeURIComponent(comboId)}`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(data.voice_combos)) {
        setVoiceCombos(data.voice_combos);
      }
    } catch {
      // ignore
    }
  };

  const handlePrefillCustomerForRenewal = (cust) => {
    setBuyerHwid(cust.hwid || '');
    setBuyerName(cust.customer_name || '');
    setBuyerContact(cust.customer_contact || '');
    setBuyerNote(cust.customer_note || '');
    setBuyerScope(cust.scope === 'lan_server' ? 'lan_server' : 'single_pc');
    const knownPlans = ['lifetime', 'yearly', 'monthly', 'trial', 'days_3', 'demo', 'custom'];
    setBuyerPlan(knownPlans.includes(cust.plan) ? cust.plan : 'monthly');
    setBuyerTier(cust.tier === 'basic' ? 'basic' : 'vip');
    setBuyerFeatures(Array.isArray(cust.allowed_features) ? cust.allowed_features : []);
    setPriceManuallyEdited(false);
    if (cust.plan === 'custom' && cust.duration_days > 0) {
      setCustomDays(cust.duration_days);
    }
    if (cust.max_chars_per_job > 0) setDemoMaxChars(cust.max_chars_per_job);
    if (cust.max_renders > 0) setDemoMaxRenders(cust.max_renders);
    setForceAntiScam(Boolean(cust.force_anti_scam));
    const validSet = new Set(allVoices);
    const restoredVoices = (cust.allowed_voices || []).filter((v) => validSet.has(v));
    setKeyAllowedVoices(restoredVoices);
    setPrefilledNotice(
      `Đã nạp hồ sơ "${cust.customer_name}" (${cust.hwid} • ${restoredVoices.length} giọng cũ). Chọn gói gia hạn hoặc tích thêm giọng rồi bấm Tạo License Key!`
    );
    const scroller = document.querySelector('.cs-workspace-scroll');
    if (scroller) {
      scroller.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleDeleteCustomerRecord = async (customerId) => {
    try {
      const res = await apiFetch(`/api/seller/customers/${encodeURIComponent(customerId)}`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.customers_data) {
        setCustomersData(data.customers_data);
      }
    } catch {
      // ignore
    }
  };

  const handleCopyCustomerRowKey = async (cust) => {
    if (!cust?.license_key) return;
    const ok = await copyTextSafe(cust.license_key);
    if (ok) {
      setCopiedRowId(cust.id);
      setTimeout(() => setCopiedRowId(''), 2000);
    }
  };

  const handleCopyZaloHandover = async (rec, isIssuedBox = false) => {
    const msg = buildZaloHandoverText(rec, { admin_name: adminName, phone_zalo: phoneZalo });
    const ok = await copyTextSafe(msg);
    if (ok) {
      if (isIssuedBox) {
        setCopiedIssuedZalo(true);
        setTimeout(() => setCopiedIssuedZalo(false), 2200);
      } else {
        setCopiedZaloId(rec.id);
        setTimeout(() => setCopiedZaloId(''), 2200);
      }
    }
  };

  const handleCopyZaloReminder = async (cust) => {
    const msg = buildZaloRenewalReminderText(cust, { admin_name: adminName, phone_zalo: phoneZalo });
    const ok = await copyTextSafe(msg);
    if (ok) {
      setCopiedRemindId(cust.id);
      setTimeout(() => setCopiedRemindId(''), 2200);
    }
  };

  const handleSaveCustomerOrderPrice = async (custId) => {
    try {
      const res = await apiFetch(`/api/seller/customers/${encodeURIComponent(custId)}/price`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ price_vnd: Math.max(0, Math.round(Number(editingPriceInput) || 0)) }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.customers_data) {
        setCustomersData(data.customers_data);
      }
      setEditingPriceCustId('');
    } catch {
      setEditingPriceCustId('');
    }
  };

  const handleConfirmTransferHwid = async (custId) => {
    if (!transferNewHwid.trim() || transferBusy) return;
    setTransferBusy(true);
    setIssueErr('');
    try {
      const res = await apiFetch(`/api/seller/customers/${encodeURIComponent(custId)}/transfer-hwid`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          new_hwid: transferNewHwid.trim(),
          reason: transferReason.trim() || 'Đổi thiết bị',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Không thể chuyển Mã máy cho khách hàng.');
      if (data.customers_data) {
        setCustomersData(data.customers_data);
      }
      if (data.issued) {
        setIssuedResult(data.issued);
      }
      setTransferringCustomerId('');
      setTransferNewHwid('');
      const scroller = document.querySelector('.cs-workspace-scroll');
      if (scroller) scroller.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setIssueErr(err.message || 'Lỗi khi chuyển Mã máy (HWID).');
    } finally {
      setTransferBusy(false);
    }
  };

  const filteredCustomers = (customersData?.customers || []).filter((c) => {
    if (crmFilter === 'expiring_soon' && c.status !== 'expiring_soon') return false;
    if (crmFilter === 'expired' && c.status !== 'expired') return false;
    const q = crmSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      (c.customer_name || '').toLowerCase().includes(q) ||
      (c.customer_contact || '').toLowerCase().includes(q) ||
      (c.hwid || '').toLowerCase().includes(q) ||
      (c.customer_note || '').toLowerCase().includes(q)
    );
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem', minWidth: 0 }}>
      {/* Đầu trang Quản trị */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: '0.65rem' }}>
        <div style={{ minWidth: 0 }}>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.45rem',
              fontSize: '0.68rem',
              fontWeight: 700,
              letterSpacing: '0.1em',
              textTransform: 'uppercase',
              color: 'var(--cs-primary-ink)',
              marginBottom: '0.18rem',
            }}
          >
            <span style={{ width: 14, height: 1.5, background: 'currentColor', display: 'inline-block' }} />
            <span>Bản Quản Trị • Chủ Sở Hữu</span>
          </div>
          <h1 style={{ fontSize: 'clamp(1.18rem, 2vw, 1.45rem)', fontWeight: 750, color: 'var(--cs-text)', lineHeight: 1.25 }}>
            Trung Tâm Phát Hành 2 Phiên Bản & Cấp License Key
          </h1>
          <p style={{ fontSize: '0.8rem', color: 'var(--cs-text-muted)', marginTop: '0.14rem' }}>
            Ký tạo License Key phân quyền từng giọng và xuất riêng Bản Ứng Dụng (1 Máy) & Bản Web (Mạng LAN)
          </p>
        </div>

        <button
          type="button"
          onClick={() => navigate('/')}
          className="btn-secondary"
        >
          <ArrowLeft size={14} />
          <span>Quay về Phòng thu</span>
        </button>
      </div>

      {/* BỐ CỤC 2 CỘT CHUẨN KIT V2: CỘT TRÁI CẤP KEY, CỘT PHẢI LIÊN HỆ & XUẤT BỘ CÀI */}
      <div className="studio-grid">
        {/* CỘT TRÁI: MỤC 1 — TẠO MỚI HOẶC GIA HẠN LICENSE KEY + CHỌN GIỌNG TRỰC TIẾP */}
        <div className="studio-left-panel">
          <div className="studio-card">
            <div className="section-header">
              <div className="section-title">
                <ChaoIcon name="key" width={18} style={{ color: 'var(--cs-primary-ink)' }} decorative />
                <span>1. Tạo Mới hoặc Gia Hạn License Key</span>
              </div>
              <span className="readonly-badge">ADMIN KEYGEN</span>
            </div>

            {prefilledNotice && (
              <div
                style={{
                  marginBottom: '0.72rem',
                  padding: '0.52rem 0.72rem',
                  borderRadius: '10px',
                  background: 'var(--cs-primary-soft)',
                  border: '1px solid color-mix(in srgb, var(--cs-primary) 42%, var(--cs-border))',
                  fontSize: '0.76rem',
                  color: 'var(--cs-primary-ink)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '0.5rem',
                }}
              >
                <span>↻ {prefilledNotice}</span>
                <button
                  type="button"
                  onClick={() => setPrefilledNotice('')}
                  style={{ background: 'transparent', border: 'none', color: 'inherit', cursor: 'pointer', display: 'flex' }}
                  aria-label="Đóng thông báo nạp khách"
                >
                  <X size={13} />
                </button>
              </div>
            )}

            <div className="responsive-2col" style={{ gap: '0.75rem', marginBottom: '0.75rem' }}>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.36rem' }}>
                  <label className="field-label" style={{ marginBottom: 0 }}>
                    Mã Thiết Bị khách gửi
                  </label>
                  {myHwid && (
                    <button
                      type="button"
                      onClick={() => {
                        setBuyerHwid(myHwid);
                        if (!buyerName.trim()) setBuyerName('Chủ sở hữu ChaoStudio');
                        setBuyerScope(serverDeploymentMode === 'desktop' ? 'single_pc' : 'lan_server');
                      }}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        color: 'var(--cs-primary-ink)',
                        fontSize: '0.74rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      + Điền mã máy này
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  data-no-vn-ime="true"
                  placeholder="VD: CS-8A4F-29D1-E7C0"
                  value={buyerHwid}
                  onChange={(e) => setBuyerHwid(e.target.value)}
                  className="control-input mono"
                />
              </div>

              <div>
                <label className="field-label">Tên Khách hàng / Đơn vị đăng ký</label>
                <input
                  type="text"
                  placeholder="VD: Studio Truyền thông Minh Anh"
                  value={buyerName}
                  onChange={(e) => setBuyerName(e.target.value)}
                  className="control-input"
                />
              </div>
            </div>

            <div className="responsive-2col" style={{ gap: '0.7rem', marginBottom: '0.72rem' }}>
              <div>
                <label className="field-label">SĐT / Zalo khách (Lưu sổ theo dõi)</label>
                <input
                  type="text"
                  data-no-vn-ime="true"
                  placeholder="VD: 0988.123.456 (Tùy chọn)"
                  value={buyerContact}
                  onChange={(e) => setBuyerContact(e.target.value)}
                  className="control-input"
                />
              </div>

              <div>
                <label className="field-label">Ghi chú đơn hàng (Tùy chọn)</label>
                <input
                  type="text"
                  placeholder="VD: Đã thanh toán gói Review Phim"
                  value={buyerNote}
                  onChange={(e) => setBuyerNote(e.target.value)}
                  className="control-input"
                />
              </div>
            </div>

            <div className="responsive-2col" style={{ gap: '0.7rem', marginBottom: '0.72rem' }}>
              <div style={{ minWidth: 0 }}>
                <label className="field-label">Loại phiên bản cấp cho khách</label>
                <select
                  value={buyerScope}
                  onChange={(e) => {
                    setPriceManuallyEdited(false);
                    setBuyerScope(e.target.value);
                  }}
                  className="control-select"
                >
                  <option value="single_pc">Bản App 1 Máy (CHAO1-APP)</option>
                  <option value="lan_server">Bản Web LAN (CHAO1-WEB)</option>
                </select>
              </div>

              <div style={{ display: 'flex', gap: '0.45rem', minWidth: 0 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <label className="field-label">Thời hạn bản quyền</label>
                  <select
                    value={buyerPlan}
                    onChange={(e) => {
                      setPriceManuallyEdited(false);
                      setBuyerPlan(e.target.value);
                    }}
                    className="control-select"
                  >
                    <option value="lifetime">Vĩnh viễn (Trọn đời)</option>
                    <option value="yearly">Gói 1 Năm (365 ngày)</option>
                    <option value="monthly">Gói 1 Tháng (30 ngày)</option>
                    <option value="trial">Gói Dùng thử (7 ngày)</option>
                    <option value="days_3">Gói 3 Ngày (72 giờ)</option>
                    <option value="demo">Key Demo Chốt Khách (24h • Giới hạn lượt)</option>
                    <option value="custom">Tùy chỉnh số ngày...</option>
                  </select>
                </div>

                {buyerPlan === 'custom' && (
                  <div style={{ width: '84px', flexShrink: 0 }}>
                    <label className="field-label">Số ngày</label>
                    <input
                      type="number"
                      min={1}
                      max={3650}
                      value={customDays}
                      onChange={(e) => setCustomDays(Math.max(1, Math.min(3650, parseInt(e.target.value || '30', 10))))}
                      className="control-input mono"
                      style={{ textAlign: 'center', padding: '0.5rem 0.4rem' }}
                    />
                  </div>
                )}
              </div>
            </div>

            {/* PHÂN TẦNG HẠNG GÓI (VIP FULL TÍNH NĂNG VS CƠ BẢN) & GIÁ ĐƠN HÀNG GỢI Ý */}
            <div className="responsive-2col" style={{ gap: '0.7rem', marginBottom: '0.72rem' }}>
              <div style={{ minWidth: 0 }}>
                <label className="field-label">Phân hạng tính năng Key</label>
                <div className="segmented-tabs" style={{ width: '100%', display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
                  <button
                    type="button"
                    className={`segmented-btn ${buyerTier === 'vip' ? 'active' : ''}`}
                    onClick={() => {
                      setPriceManuallyEdited(false);
                      setBuyerTier('vip');
                    }}
                  >
                    ★ Gói VIP (Full)
                  </button>
                  <button
                    type="button"
                    className={`segmented-btn ${buyerTier === 'basic' ? 'active' : ''}`}
                    onClick={() => {
                      setPriceManuallyEdited(false);
                      setBuyerTier('basic');
                    }}
                  >
                    Gói Cơ Bản
                  </button>
                </div>
              </div>

              <div style={{ minWidth: 0 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.32rem' }}>
                  <label className="field-label" style={{ marginBottom: 0 }}>
                    Giá thu đơn này (VNĐ)
                  </label>
                  <span className="mono" style={{ fontSize: '0.71rem', color: 'var(--cs-success)', fontWeight: 700 }}>
                    {formatVnd(effectiveBuyerPriceVnd)}
                  </span>
                </div>
                <input
                  type="number"
                  min={0}
                  step={10000}
                  disabled={buyerPlan === 'demo'}
                  value={effectiveBuyerPriceVnd}
                  onChange={(e) => {
                    setPriceManuallyEdited(true);
                    setBuyerPriceVnd(Math.max(0, parseInt(e.target.value || '0', 10)));
                  }}
                  className="control-input mono"
                />
              </div>
            </div>

            {buyerTier === 'basic' && (
              <div
                className="sub-drawer"
                style={{
                  marginBottom: '0.72rem',
                  padding: '0.55rem 0.72rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.4rem',
                }}
              >
                <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--cs-primary-ink)' }}>
                  Gói Cơ Bản mặc định mở Clone Tiếng Việt 1 giọng + Xuất WAV/MP3/SRT. Tích ô bên dưới nếu muốn tặng thêm tính năng VIP:
                </span>
                <div className="responsive-2col" style={{ gap: '0.38rem' }}>
                  {PREMIUM_FEATURES_LIST.map((ft) => {
                    const checked = buyerFeatures.includes(ft.id);
                    return (
                      <label
                        key={ft.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.42rem',
                          fontSize: '0.73rem',
                          color: checked ? 'var(--cs-success)' : 'var(--cs-text-muted)',
                          fontWeight: checked ? 700 : 500,
                          cursor: 'pointer',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            const next = e.target.checked
                              ? [...buyerFeatures, ft.id]
                              : buyerFeatures.filter((x) => x !== ft.id);
                            setBuyerFeatures(next);
                          }}
                          style={{ width: '14px', height: '14px', accentColor: 'var(--cs-success)', flexShrink: 0 }}
                        />
                        <span>{ft.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            {buyerPlan === 'demo' && (
              <div
                className="responsive-2col"
                style={{
                  gap: '0.65rem',
                  marginBottom: '0.72rem',
                  padding: '0.58rem 0.72rem',
                  borderRadius: '10px',
                  background: 'var(--cs-primary-soft)',
                  border: '1px solid color-mix(in srgb, var(--cs-primary) 38%, var(--cs-border))',
                }}
              >
                <div>
                  <label className="field-label">Giới hạn ký tự tối đa / lần tạo</label>
                  <input
                    type="number"
                    min={40}
                    max={10000}
                    value={demoMaxChars}
                    onChange={(e) => setDemoMaxChars(Math.max(40, Math.min(10000, parseInt(e.target.value || '250', 10))))}
                    className="control-input mono"
                  />
                </div>
                <div>
                  <label className="field-label">Tổng số lượt tạo thử (trong 24 giờ)</label>
                  <input
                    type="number"
                    min={1}
                    max={1000}
                    value={demoMaxRenders}
                    onChange={(e) => setDemoMaxRenders(Math.max(1, Math.min(1000, parseInt(e.target.value || '15', 10))))}
                    className="control-input mono"
                  />
                </div>
              </div>
            )}

            <label
              className="toggle-row"
              style={{
                marginBottom: '0.75rem',
                padding: '0.48rem 0.72rem',
                fontSize: '0.77rem',
                background: forceAntiScam ? 'var(--cs-success-surface)' : 'var(--cs-well-bg)',
                borderColor: forceAntiScam
                  ? 'color-mix(in srgb, var(--cs-success) 45%, var(--cs-border))'
                  : 'var(--cs-border)',
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.42rem' }}>
                <ShieldAlert size={14} style={{ color: forceAntiScam ? 'var(--cs-success)' : 'var(--cs-primary-ink)' }} />
                <span>Khóa bắt buộc BẬT chế độ &ldquo;Lọc Lừa Đảo / Giả Mạo&rdquo; trên Key này</span>
              </span>
              <input
                type="checkbox"
                checked={forceAntiScam}
                onChange={(e) => setForceAntiScam(e.target.checked)}
                style={{ width: '16px', height: '16px', accentColor: 'var(--cs-success)', flexShrink: 0 }}
              />
            </label>

            {/* BẢNG CHỌN GIỌNG DUY NHẤT NGAY TRONG MỤC 1 */}
            {allVoices.length > 0 && (
              <div
                className="sub-drawer"
                style={{
                  marginBottom: '0.9rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.55rem',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.45rem' }}>
                  <span style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--cs-text)' }}>
                    Chọn các Giọng mẫu mở khóa cho Key này ({keyAllowedVoices.length}/{allVoices.length} giọng):
                  </span>
                  <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={() => setShowNewComboInput((v) => !v)}
                      className="tag-pill"
                      style={{
                        background: showNewComboInput ? 'var(--cs-primary-soft)' : 'var(--cs-card-bg)',
                        borderColor: showNewComboInput ? 'var(--cs-primary)' : undefined,
                        color: 'var(--cs-primary-ink)',
                        fontWeight: 700,
                      }}
                      title="Lưu danh sách giọng đang tích thành Gói Combo bán hàng 1 chạm"
                    >
                      <Plus size={12} />
                      <span>Lưu Combo mới</span>
                    </button>
                    {keyAllowedVoices.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setKeyAllowedVoices([])}
                        className="tag-pill"
                        style={{ background: 'var(--cs-card-bg)' }}
                      >
                        Bỏ chọn (0)
                      </button>
                    )}
                  </div>
                </div>

                {/* THANH COMBO GIỌNG BÁN HÀNG 1 CHẠM */}
                {voiceCombos.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.32rem', alignItems: 'center' }}>
                    <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--cs-text-muted)', marginRight: '0.15rem' }}>
                      Combo nhanh:
                    </span>
                    {voiceCombos.map((cb) => {
                      const cbVoices = Array.isArray(cb.voices) ? cb.voices : [];
                      const isExactMatch =
                        cbVoices.length === keyAllowedVoices.length &&
                        cbVoices.every((v) => keyAllowedVoices.includes(v));
                      return (
                        <span
                          key={cb.id}
                          style={{ display: 'inline-flex', alignItems: 'center', gap: '0.12rem' }}
                        >
                          <button
                            type="button"
                            onClick={() => setKeyAllowedVoices(cbVoices)}
                            className="tag-pill"
                            style={{
                              fontSize: '0.72rem',
                              padding: '0.2rem 0.54rem',
                              background: isExactMatch ? 'var(--cs-primary-soft)' : 'var(--cs-card-bg)',
                              borderColor: isExactMatch ? 'var(--cs-primary)' : 'var(--cs-border)',
                              color: isExactMatch ? 'var(--cs-primary-ink)' : 'var(--cs-text)',
                              fontWeight: isExactMatch ? 700 : 600,
                            }}
                            title={`Áp dụng nhanh ${cb.name} (${cbVoices.length} giọng)`}
                          >
                            {cb.name} ({cbVoices.length})
                          </button>
                          {!cb.builtin && (
                            <button
                              type="button"
                              onClick={() => handleDeleteCombo(cb.id)}
                              className="tag-pill"
                              style={{
                                padding: '0.18rem 0.34rem',
                                fontSize: '0.7rem',
                                color: 'var(--cs-error)',
                                background: 'var(--cs-card-bg)',
                              }}
                              title={`Xóa Combo "${cb.name}"`}
                            >
                              <X size={11} />
                            </button>
                          )}
                        </span>
                      );
                    })}
                  </div>
                )}

                {showNewComboInput && (
                  <div
                    style={{
                      display: 'flex',
                      gap: '0.45rem',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      padding: '0.45rem 0.58rem',
                      borderRadius: '9px',
                      background: 'var(--cs-card-bg)',
                      border: '1px solid var(--cs-border-control)',
                    }}
                  >
                    <input
                      type="text"
                      value={newComboName}
                      onChange={(e) => setNewComboName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleSaveNewCombo();
                      }}
                      placeholder={`Đặt tên Combo cho ${keyAllowedVoices.length} giọng đang tích (VD: Combo Kênh Phim VIP)...`}
                      className="control-input"
                      style={{ flex: '1 1 200px', minHeight: '34px', fontSize: '0.78rem' }}
                    />
                    <button
                      type="button"
                      onClick={handleSaveNewCombo}
                      disabled={savingCombo || !newComboName.trim() || keyAllowedVoices.length === 0}
                      className="btn-secondary"
                      style={{ minHeight: '34px', fontSize: '0.76rem', borderColor: 'var(--cs-primary)', color: 'var(--cs-primary-ink)' }}
                    >
                      {savingCombo ? <Loader2 size={13} className="loader" /> : <Save size={13} />}
                      <span>Lưu Combo</span>
                    </button>
                  </div>
                )}

                <span style={{ fontSize: '0.75rem', color: 'var(--cs-text-muted)', lineHeight: 1.48 }}>
                  Tích xanh giọng nào bên dưới rồi bấm <strong>Tạo License Key</strong>, khách chạy bộ cài <code>production/</code> và nhập mã Key sẽ tự động mở khóa kèm đúng <strong>{keyAllowedVoices.length} giọng</strong> đã tích (vẫn giữ nguyên 100% giọng riêng khách tự thêm):
                </span>

                {keyAllowedVoices.length === 0 && (
                  <div
                    style={{
                      padding: '0.52rem 0.72rem',
                      borderRadius: '9px',
                      background: 'var(--cs-warning-surface)',
                      border: '1px solid color-mix(in srgb, var(--cs-warning) 42%, var(--cs-border))',
                      fontSize: '0.75rem',
                      color: 'var(--cs-warning)',
                      lineHeight: 1.45,
                    }}
                  >
                    ⚠ Bạn đang bỏ trống <strong>0 giọng mẫu</strong> — khách nhập Key này sẽ không có giọng mẫu đi kèm (chỉ giữ giọng khách tự tải lên). Hãy tích chọn các giọng muốn gửi kèm Key!
                  </div>
                )}

                {prodPackages && Array.isArray(prodPackages.missing_voices) && prodPackages.missing_voices.length > 0 && (
                  <div
                    style={{
                      padding: '0.52rem 0.72rem',
                      borderRadius: '9px',
                      background: 'var(--cs-primary-soft)',
                      border: '1px solid color-mix(in srgb, var(--cs-primary) 42%, var(--cs-border))',
                      fontSize: '0.74rem',
                      color: 'var(--cs-primary-ink)',
                      lineHeight: 1.45,
                    }}
                  >
                    ↻ Phát hiện <strong>{prodPackages.missing_voices.length} giọng mới</strong> vừa thêm vào Kho Giọng: khi bạn bấm <strong>Tạo License Key</strong>, hệ thống sẽ tự động cập nhật luôn cả 2 gói <code>production/</code> để đảm bảo bản xuất ra kèm đủ 100% giọng đã tích.
                  </div>
                )}

                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: '0.36rem',
                    maxHeight: '220px',
                    overflowY: 'auto',
                    padding: '0.6rem',
                    borderRadius: '10px',
                    background: 'var(--cs-card-bg)',
                    border: '1px solid var(--cs-border)',
                  }}
                >
                  {allVoices.map((vName) => {
                    const picked = keyAllowedVoices.includes(vName);
                    return (
                      <button
                        key={vName}
                        type="button"
                        onClick={() => toggleKeyAllowedVoice(vName)}
                        className="tag-pill"
                        style={{
                          fontSize: '0.74rem',
                          background: picked ? 'var(--cs-success-surface)' : 'var(--cs-well-bg)',
                          borderColor: picked
                            ? 'color-mix(in srgb, var(--cs-success) 55%, var(--cs-border))'
                            : 'var(--cs-border)',
                          color: picked ? 'var(--cs-success)' : 'var(--cs-text-muted)',
                          fontWeight: picked ? 700 : 500,
                        }}
                      >
                        {picked ? '✓ ' : '+ '}
                        {vName}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={handleIssueKey}
              disabled={issuingKey || !buyerHwid.trim()}
              className="btn-generate"
            >
              {issuingKey ? <Loader2 size={17} className="loader" /> : <KeyRound size={17} />}
              <span>Tạo License Key ({keyAllowedVoices.length} giọng)</span>
            </button>

            {issueErr && (
              <div className="license-alert-error" style={{ marginTop: '0.75rem' }}>
                {issueErr}
              </div>
            )}

            {issuedResult && (
              <div
                className="sub-drawer"
                style={{
                  marginTop: '0.9rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.6rem',
                  background: 'var(--cs-success-surface)',
                  borderColor: 'color-mix(in srgb, var(--cs-success) 42%, var(--cs-border))',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                    <span className="readonly-badge">
                      {issuedResult.key_prefix || (issuedResult.scope === 'single_pc' ? 'CHAO1-APP' : 'CHAO1-WEB')}
                    </span>
                    <strong style={{ fontSize: '0.82rem', color: 'var(--cs-success)' }}>
                      {issuedResult.customer_name} • {issuedResult.plan_label} ({issuedResult.hwid})
                    </strong>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.42rem', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={handleCopyKey}
                      className="btn-secondary"
                      style={{ borderColor: 'var(--cs-primary)', color: 'var(--cs-primary-ink)' }}
                    >
                      {copiedKey ? <Check size={14} style={{ color: 'var(--cs-success)' }} /> : <Copy size={14} />}
                      <span>{copiedKey ? 'Đã chép Key!' : 'Chép Key'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleCopyZaloHandover(issuedResult, true)}
                      className="btn-secondary"
                      style={{ borderColor: 'var(--cs-primary)', color: 'var(--cs-primary-ink)' }}
                      title="Sao chép trọn bộ tin nhắn bàn giao Zalo gồm Link tải + Mã Key + 3 bước kích hoạt"
                    >
                      {copiedIssuedZalo ? <Check size={14} style={{ color: 'var(--cs-success)' }} /> : <MessageSquare size={14} />}
                      <span>{copiedIssuedZalo ? 'Đã chép tin Zalo!' : 'Tin Bàn Giao Zalo'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        downloadLicenseCertificatePng(issuedResult, {
                          admin_name: adminName,
                          phone_zalo: phoneZalo,
                        })
                      }
                      className="btn-secondary"
                      title="Tải ảnh Thẻ Chứng Nhận Bản Quyền Chính Thức (.PNG) gửi kèm cho khách"
                    >
                      <Award size={14} />
                      <span>Thẻ Bản Quyền (.PNG)</span>
                    </button>

                    {canActivateDirectlyHere && (
                      <button
                        type="button"
                        onClick={handleActivateDirectlyOnThisMachine}
                        disabled={activatingThisPc}
                        className="btn-secondary"
                        style={{ borderColor: 'var(--cs-success)', color: 'var(--cs-success)' }}
                      >
                        {activatingThisPc ? <Loader2 size={14} className="loader" /> : <ShieldCheck size={14} />}
                        <span>Kích hoạt luôn cho máy này</span>
                      </button>
                    )}
                  </div>
                </div>

                <div
                  style={{
                    fontSize: '0.75rem',
                    color: 'var(--cs-text-muted)',
                    lineHeight: 1.5,
                    maxHeight: '110px',
                    overflowY: 'auto',
                    paddingRight: '0.25rem',
                  }}
                >
                  <strong style={{ color: 'var(--cs-text)' }}>
                    Giọng đi kèm Key khi khách nhập ({issuedResult.allowed_voices?.length || 0} giọng):
                  </strong>{' '}
                  {(issuedResult.allowed_voices || []).length > 0
                    ? (issuedResult.allowed_voices || []).join(', ')
                    : 'Chỉ giữ giọng riêng của khách'}
                </div>

                {productionAutoSynced && (
                  <div style={{ fontSize: '0.73rem', color: 'var(--cs-success)', fontWeight: 600 }}>
                    ✓ Đã tự động cập nhật lại cả 2 gói .ZIP trong thư mục production/ để nhúng đủ các giọng mới vừa tích!
                  </div>
                )}

                <code
                  style={{
                    display: 'block',
                    maxHeight: '76px',
                    overflowY: 'auto',
                    padding: '0.55rem 0.72rem',
                    borderRadius: '10px',
                    background: 'var(--cs-card-bg)',
                    border: '1px solid var(--cs-border-control)',
                    color: 'var(--cs-text)',
                    fontSize: '0.74rem',
                    wordBreak: 'break-all',
                    lineHeight: 1.46,
                  }}
                >
                  {issuedResult.license_key}
                </code>
              </div>
            )}
          </div>
        </div>

        {/* CỘT PHẢI: MỤC 2 LIÊN HỆ ADMIN & MỤC 3 XUẤT 2 BỘ CÀI .ZIP */}
        <div className="studio-right-panel">
          <div className="studio-card">
            <div className="section-header">
              <div className="section-title">
                <Headset size={17} style={{ color: 'var(--cs-primary-ink)' }} />
                <span>2. Thông Tin Liên Hệ Admin</span>
              </div>
              {contactSaved && (
                <span className="readonly-badge" style={{ textTransform: 'none', color: 'var(--cs-success)' }}>
                  <Check size={11} />
                  <span>Đã lưu</span>
                </span>
              )}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem', marginBottom: '0.78rem' }}>
              <div>
                <label className="field-label">Tên Admin / Đơn vị cung cấp</label>
                <input
                  type="text"
                  placeholder="VD: Admin ChaoStudio"
                  value={adminName}
                  onChange={(e) => setAdminName(e.target.value)}
                  className="control-input"
                />
              </div>

              <div className="responsive-2col">
                <div>
                  <label className="field-label">Số điện thoại / Zalo nhận cấp Key</label>
                  <input
                    type="text"
                    data-no-vn-ime="true"
                    placeholder="VD: 0912.345.678"
                    value={phoneZalo}
                    onChange={(e) => setPhoneZalo(e.target.value)}
                    className="control-input"
                  />
                </div>

                <div>
                  <label className="field-label">Website / Facebook / Email</label>
                  <input
                    type="text"
                    data-no-vn-ime="true"
                    placeholder="VD: contact@chaostudio.vn"
                    value={contactLink}
                    onChange={(e) => setContactLink(e.target.value)}
                    className="control-input"
                  />
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="button"
                onClick={handleSaveVendorContact}
                disabled={savingContact}
                className="btn-secondary"
                style={{ borderColor: 'var(--cs-primary)', color: 'var(--cs-primary-ink)' }}
              >
                {savingContact ? <Loader2 size={14} className="loader" /> : <Save size={14} />}
                <span>Lưu Thông Tin Liên Hệ Admin</span>
              </button>
            </div>
          </div>

          {/* MỤC 3: XUẤT 2 BỘ CÀI PHÁT HÀNH GIAO KHÁCH */}
          <div className="studio-card">
            <div className="section-header">
              <div className="section-title">
                <PackageCheck size={17} style={{ color: 'var(--cs-primary-ink)' }} />
                <span>3. Xuất Bộ Cài Phát Hành Giao Khách (.ZIP)</span>
              </div>
              <span className="readonly-badge" style={{ color: 'var(--cs-success)' }}>
                256-BIT ({allVoices.length} GIỌNG)
              </span>
            </div>

            <div
              style={{
                marginBottom: '0.85rem',
                padding: '0.72rem 0.9rem',
                borderRadius: '11px',
                background: 'var(--cs-success-surface)',
                border: '1px solid color-mix(in srgb, var(--cs-success) 38%, var(--cs-border))',
                fontSize: '0.77rem',
                color: 'var(--cs-text)',
                lineHeight: 1.52,
              }}
            >
              ✓ Toàn bộ <strong>{allVoices.length}/{allVoices.length} giọng mẫu</strong> được nhúng ẩn mã hóa 256-bit trực tiếp vào <strong>1 file <code>.EXE</code> duy nhất</strong> (không lộ mã nguồn hay file <code>.wav</code>). Khách chỉ tải 1 lần, về sau mở thêm giọng chỉ cần gửi mã Key mới từ <strong>Mục 1</strong>.
            </div>

            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '0.65rem',
                padding: '0.75rem 0.95rem',
                marginBottom: '0.85rem',
                borderRadius: '12px',
                background: 'var(--cs-primary-soft)',
                border: '1px solid color-mix(in srgb, var(--cs-primary) 38%, var(--cs-border))',
              }}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.16rem' }}>
                <span style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--cs-primary-ink)', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                  <FolderCheck size={16} />
                  <span>Lưu trực tiếp vào thư mục <code>production/</code></span>
                </span>
                <span style={{ fontSize: '0.74rem', color: 'var(--cs-text-muted)' }}>
                  Cập nhật đồng thời cả <code>ChaoStudioApplication.zip</code> & <code>ChaoStudioWebsite.zip</code>
                </span>
              </div>

              <button
                type="button"
                onClick={handleBuildBothToProductionFolder}
                disabled={Boolean(exportingMode)}
                className="btn-generate"
                style={{ width: 'auto', minHeight: '40px', padding: '0 1.1rem', fontSize: '0.81rem' }}
              >
                {exportingMode === 'both' ? <Loader2 size={15} className="loader" /> : <FolderCheck size={15} />}
                <span>
                  {exportingMode === 'both' ? 'Đang đóng gói...' : 'Cập Nhật Cả 2 Bản production/'}
                </span>
              </button>
            </div>

            <div className="cs-auto-fit-cards">
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '0.6rem',
                  padding: '0.82rem 0.88rem',
                  borderRadius: '13px',
                  background: 'var(--cs-well-bg)',
                  border: '1px solid var(--cs-border)',
                  minWidth: 0,
                }}
              >
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.42rem', fontWeight: 700, color: 'var(--cs-text)', fontSize: '0.86rem' }}>
                    <Monitor size={15} style={{ color: 'var(--cs-primary-ink)', flexShrink: 0 }} />
                    <span>Bản Ứng Dụng (1 Máy)</span>
                  </div>
                  <p style={{ fontSize: '0.74rem', color: 'var(--cs-text-muted)', lineHeight: 1.46, marginTop: '0.28rem' }}>
                    1 file <code>ChaoStudio.exe</code> duy nhất. Tự cài đặt 0–100% lần đầu rồi mở thẳng App. Khóa cứng 1 máy.
                  </p>
                  {prodPackages?.desktop?.exists && (
                    <p style={{ fontSize: '0.71rem', color: 'var(--cs-success)', fontWeight: 600, marginTop: '0.26rem' }}>
                      ✓ Sẵn sàng: {prodPackages.desktop.size_kb} KB ({prodPackages.desktop.embedded_voice_count ?? allVoices.length}/{allVoices.length} giọng)
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => handleExportPackageByMode('desktop')}
                  disabled={Boolean(exportingMode)}
                  className="btn-secondary"
                  style={{ width: '100%', borderColor: 'var(--cs-primary)', color: 'var(--cs-primary-ink)' }}
                  title="Đóng gói & tải về ChaoStudioApplication.zip"
                >
                  {exportingMode === 'desktop' ? (
                    <Loader2 size={14} className="loader" style={{ flexShrink: 0 }} />
                  ) : (
                    <Monitor size={14} style={{ flexShrink: 0 }} />
                  )}
                  <span>
                    {exportingMode === 'desktop' ? 'Đang xuất...' : 'Tải Bản App (.ZIP)'}
                  </span>
                </button>
              </div>

              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '0.6rem',
                  padding: '0.82rem 0.88rem',
                  borderRadius: '13px',
                  background: 'var(--cs-well-bg)',
                  border: '1px solid var(--cs-border)',
                  minWidth: 0,
                }}
              >
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.42rem', fontWeight: 700, color: 'var(--cs-text)', fontSize: '0.86rem' }}>
                    <Globe size={15} style={{ color: 'var(--cs-primary-ink)', flexShrink: 0 }} />
                    <span>Bản Web (Mạng LAN)</span>
                  </div>
                  <p style={{ fontSize: '0.74rem', color: 'var(--cs-text-muted)', lineHeight: 1.46, marginTop: '0.28rem' }}>
                    Gồm <code>ChaoStudio_WebLAN.exe</code> (chạy System Tray 24/7) + tài liệu <code>API_INTEGRATION.md</code> cho nhiều máy LAN & tích hợp Bot API.
                  </p>
                  {prodPackages?.web_lan?.exists && (
                    <p style={{ fontSize: '0.71rem', color: 'var(--cs-success)', fontWeight: 600, marginTop: '0.26rem' }}>
                      ✓ Sẵn sàng: {prodPackages.web_lan.size_kb} KB ({prodPackages.web_lan.embedded_voice_count ?? allVoices.length}/{allVoices.length} giọng)
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => handleExportPackageByMode('web_lan')}
                  disabled={Boolean(exportingMode)}
                  className="btn-secondary"
                  style={{ width: '100%', borderColor: 'var(--cs-primary)', color: 'var(--cs-primary-ink)' }}
                  title="Đóng gói & tải về ChaoStudioWebsite.zip"
                >
                  {exportingMode === 'web_lan' ? (
                    <Loader2 size={14} className="loader" style={{ flexShrink: 0 }} />
                  ) : (
                    <Globe size={14} style={{ flexShrink: 0 }} />
                  )}
                  <span>
                    {exportingMode === 'web_lan' ? 'Đang xuất...' : 'Tải Bản Web LAN (.ZIP)'}
                  </span>
                </button>
              </div>
            </div>

            {exportMsg && (
              <div style={{ marginTop: '0.7rem', fontSize: '0.79rem', color: 'var(--cs-success)', fontWeight: 600 }}>
                {exportMsg}
              </div>
            )}
            {exportErr && (
              <div className="license-alert-error" style={{ marginTop: '0.7rem' }}>
                {exportErr}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* MỤC 4: SỔ QUẢN LÝ KHÁCH HÀNG & GIA HẠN 1 CHẠM (CHỈ LƯU RIÊNG TRÊN MÁY ADMIN) */}
      <div className="studio-card" style={{ minWidth: 0 }}>
        <div className="section-header" style={{ flexWrap: 'wrap', gap: '0.6rem' }}>
          <div className="section-title">
            <Users size={17} style={{ color: 'var(--cs-primary-ink)' }} />
            <span>4. Sổ Quản Lý Khách Hàng & Gia Hạn 1 Chạm ({customersData?.summary?.total || 0} khách)</span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => setCrmFilter('all')}
              className="tag-pill"
              style={{
                fontSize: '0.73rem',
                background: crmFilter === 'all' ? 'var(--cs-primary-soft)' : 'var(--cs-well-bg)',
                borderColor: crmFilter === 'all' ? 'var(--cs-primary)' : 'var(--cs-border)',
                color: crmFilter === 'all' ? 'var(--cs-primary-ink)' : 'var(--cs-text-muted)',
                fontWeight: crmFilter === 'all' ? 700 : 600,
              }}
            >
              Tất cả ({customersData?.summary?.total || 0})
            </button>

            <button
              type="button"
              onClick={() => setCrmFilter('expiring_soon')}
              className="tag-pill"
              style={{
                fontSize: '0.73rem',
                background: crmFilter === 'expiring_soon' ? 'var(--cs-warning-surface)' : 'var(--cs-well-bg)',
                borderColor:
                  crmFilter === 'expiring_soon'
                    ? 'color-mix(in srgb, var(--cs-warning) 55%, var(--cs-border))'
                    : 'var(--cs-border)',
                color: 'var(--cs-warning)',
                fontWeight: crmFilter === 'expiring_soon' ? 700 : 600,
              }}
            >
              Sắp hết hạn ≤ 3 ngày ({customersData?.summary?.expiring_soon || 0})
            </button>

            <button
              type="button"
              onClick={() => setCrmFilter('expired')}
              className="tag-pill"
              style={{
                fontSize: '0.73rem',
                background: crmFilter === 'expired' ? 'var(--cs-error-surface, var(--cs-well-bg))' : 'var(--cs-well-bg)',
                borderColor:
                  crmFilter === 'expired'
                    ? 'color-mix(in srgb, var(--cs-error) 55%, var(--cs-border))'
                    : 'var(--cs-border)',
                color: 'var(--cs-error)',
                fontWeight: crmFilter === 'expired' ? 700 : 600,
              }}
            >
              Đã hết hạn ({customersData?.summary?.expired || 0})
            </button>

            {(customersData?.summary?.total || 0) > 0 && (
              <a
                href={buildApiUrl('/api/seller/customers/export-csv')}
                className="btn-secondary"
                style={{ minHeight: '34px', padding: '0 0.75rem', fontSize: '0.75rem', borderColor: 'var(--cs-primary)', color: 'var(--cs-primary-ink)' }}
                title="Tải file .CSV chuẩn tiếng Việt mở trực tiếp bằng Microsoft Excel"
              >
                <Download size={13} />
                <span>Xuất Excel (.CSV)</span>
              </a>
            )}
          </div>
        </div>

        {(customersData?.summary?.total || 0) === 0 ? (
          <div
            style={{
              padding: '0.9rem 1rem',
              borderRadius: '11px',
              background: 'var(--cs-well-bg)',
              border: '1px dashed var(--cs-border-control)',
              fontSize: '0.8rem',
              color: 'var(--cs-text-muted)',
            }}
          >
            Mỗi khi bạn tạo License Key ở <strong>Mục 1</strong>, thông tin khách hàng, hạn dùng và danh sách giọng đã cấp sẽ tự động lưu tại đây (chỉ lưu riêng trên máy Quản trị của bạn, không bao giờ đi kèm file <code>.EXE</code> giao khách).
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
            {/* BẢNG THỐNG KÊ DOANH THU & TÌNH TRẠNG BẢN QUYỀN KHÁCH HÀNG */}
            <div className="cs-auto-fit-cards" style={{ gap: '0.55rem' }}>
              <div className="sub-drawer" style={{ padding: '0.55rem 0.75rem', background: 'var(--cs-success-surface)', borderColor: 'color-mix(in srgb, var(--cs-success) 40%, var(--cs-border))' }}>
                <span style={{ fontSize: '0.71rem', color: 'var(--cs-text-muted)', fontWeight: 600, display: 'block' }}>
                  Doanh thu tháng {customersData?.summary?.current_month_label || ''}
                </span>
                <strong className="mono" style={{ fontSize: '1.02rem', color: 'var(--cs-success)' }}>
                  {formatVnd(customersData?.summary?.month_revenue_vnd || 0)}
                </strong>
              </div>

              <div className="sub-drawer" style={{ padding: '0.55rem 0.75rem', background: 'var(--cs-primary-soft)', borderColor: 'color-mix(in srgb, var(--cs-primary) 40%, var(--cs-border))' }}>
                <span style={{ fontSize: '0.71rem', color: 'var(--cs-text-muted)', fontWeight: 600, display: 'block' }}>
                  Tổng doanh thu tích lũy ({customersData?.summary?.paid_orders_count || 0} đơn)
                </span>
                <strong className="mono" style={{ fontSize: '1.02rem', color: 'var(--cs-primary-ink)' }}>
                  {formatVnd(customersData?.summary?.total_revenue_vnd || 0)}
                </strong>
              </div>

              <div className="sub-drawer" style={{ padding: '0.55rem 0.75rem' }}>
                <span style={{ fontSize: '0.71rem', color: 'var(--cs-text-muted)', fontWeight: 600, display: 'block' }}>
                  Khách đang hoạt động
                </span>
                <strong className="mono" style={{ fontSize: '1.02rem', color: 'var(--cs-text)' }}>
                  {customersData?.summary?.active || 0} / {customersData?.summary?.total || 0} máy
                </strong>
              </div>
            </div>

            <div style={{ position: 'relative', maxWidth: '420px' }}>
              <Search
                size={14}
                style={{
                  position: 'absolute',
                  left: '0.75rem',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--cs-text-subtle)',
                  pointerEvents: 'none',
                }}
              />
              <input
                type="text"
                value={crmSearch}
                onChange={(e) => setCrmSearch(e.target.value)}
                placeholder="Tìm tên khách, SĐT/Zalo, Mã máy HWID hoặc ghi chú..."
                className="control-input"
                style={{ minHeight: '36px', fontSize: '0.8rem', paddingLeft: '2.1rem' }}
              />
            </div>

            <div className="cs-scroll-stack" style={{ gap: '0.55rem', maxHeight: '520px' }}>
              {filteredCustomers.length === 0 ? (
                <div style={{ fontSize: '0.79rem', color: 'var(--cs-text-muted)', padding: '0.45rem 0' }}>
                  Không có khách hàng nào khớp bộ lọc hiện tại.
                </div>
              ) : (
                filteredCustomers.map((cust) => {
                  const stColor =
                    cust.status === 'expired'
                      ? 'var(--cs-error)'
                      : cust.status === 'expiring_soon'
                        ? 'var(--cs-warning)'
                        : 'var(--cs-success)';
                  return (
                    <div
                      key={cust.id}
                      style={{
                        flexShrink: 0,
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '0.6rem',
                        padding: '0.65rem 0.85rem',
                        borderRadius: '11px',
                        background: 'var(--cs-well-bg)',
                        border: '1px solid var(--cs-border)',
                      }}
                    >
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', minWidth: 0, flex: '1 1 280px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                          <strong style={{ fontSize: '0.85rem', color: 'var(--cs-text)' }}>
                            {cust.customer_name}
                          </strong>
                          {cust.customer_contact && (
                            <span style={{ fontSize: '0.76rem', color: 'var(--cs-primary-ink)', fontWeight: 600 }}>
                              • {cust.customer_contact}
                            </span>
                          )}
                          <span
                            className="readonly-badge"
                            style={{ textTransform: 'none', color: stColor, fontSize: '0.7rem' }}
                          >
                            {cust.status_label}
                          </span>
                          <span className="readonly-badge" style={{ fontSize: '0.68rem' }}>
                            {cust.key_prefix || (cust.scope === 'lan_server' ? 'CHAO1-WEB' : 'CHAO1-APP')}
                          </span>
                          <span
                            className="readonly-badge"
                            style={{
                              fontSize: '0.67rem',
                              textTransform: 'none',
                              color: cust.tier === 'basic' ? 'var(--cs-text-muted)' : 'var(--cs-primary-ink)',
                            }}
                          >
                            {cust.tier === 'basic' ? 'Cơ Bản' : '★ VIP'}
                          </span>
                        </div>

                        <div
                          style={{
                            fontSize: '0.74rem',
                            color: 'var(--cs-text-muted)',
                            display: 'flex',
                            flexWrap: 'wrap',
                            gap: '0.55rem',
                          }}
                        >
                          <span className="mono">HWID: {cust.hwid}</span>
                          <span>Gói: {cust.plan_label}</span>
                          <span>Hết hạn: {cust.expires_date_vn}</span>
                          <span className="mono" style={{ color: 'var(--cs-success)', fontWeight: 700 }}>
                            Thu: {formatVnd(cust.price_vnd || 0)}
                            {cust.cumulative_revenue_vnd > (cust.price_vnd || 0)
                              ? ` (Tổng ${formatVnd(cust.cumulative_revenue_vnd)})`
                              : ''}
                          </span>
                          <span title={(cust.allowed_voices || []).join(', ')}>
                            Mở khóa: <strong>{cust.voice_count} giọng</strong>
                          </span>
                          {cust.max_renders > 0 && (
                            <span style={{ color: 'var(--cs-primary-ink)', fontWeight: 600 }}>
                              Demo: ≤{cust.max_chars_per_job} ký tự • {cust.max_renders} lượt
                            </span>
                          )}
                          {cust.force_anti_scam && (
                            <span style={{ color: 'var(--cs-success)', fontWeight: 600 }}>
                              • Khóa chống lừa đảo
                            </span>
                          )}
                          {cust.issue_count > 1 && <span>(Cấp lần {cust.issue_count})</span>}
                          {(cust.hwid_transfer_count || 0) > 0 && (
                            <span
                              style={{ color: 'var(--cs-warning)', fontWeight: 700 }}
                              title={(cust.transfer_history || [])
                                .map((h) => `${h.transferred_at_vn}: ${h.old_hwid} -> ${h.new_hwid} (${h.reason})`)
                                .join('\n')}
                            >
                              • Đã đổi máy {cust.hwid_transfer_count} lần
                            </span>
                          )}
                        </div>

                        {cust.customer_note && (
                          <span style={{ fontSize: '0.73rem', color: 'var(--cs-text-subtle)' }}>
                            Ghi chú: {cust.customer_note}
                          </span>
                        )}
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.34rem', flexWrap: 'wrap', minWidth: 0 }}>
                        {cust.status !== 'expired' && (
                          <button
                            type="button"
                            onClick={() => {
                              if (transferringCustomerId === cust.id) {
                                setTransferringCustomerId('');
                              } else {
                                setTransferringCustomerId(cust.id);
                                setTransferNewHwid('');
                              }
                            }}
                            className="btn-secondary"
                            style={{ minHeight: '30px', padding: '0 0.52rem', fontSize: '0.72rem' }}
                            title="Chuyển Key sang Mã máy mới khi khách nâng cấp PC (giữ nguyên thời hạn còn lại & ghi lịch sử đổi máy)"
                          >
                            <ArrowLeftRight size={11} />
                            <span>Đổi máy</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => handlePrefillCustomerForRenewal(cust)}
                          className="btn-secondary"
                          style={{
                            minHeight: '30px',
                            padding: '0 0.58rem',
                            fontSize: '0.72rem',
                            borderColor: 'var(--cs-primary)',
                            color: 'var(--cs-primary-ink)',
                          }}
                          title="Đẩy Mã máy, Tên khách và đúng bộ giọng cũ lên Mục 1 để gia hạn hoặc tích thêm giọng mới"
                        >
                          <RefreshCw size={11} />
                          <span>Gia hạn / Đổi giọng</span>
                        </button>

                        {cust.license_key && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleCopyCustomerRowKey(cust)}
                              className="btn-secondary"
                              style={{ minHeight: '30px', padding: '0 0.52rem', fontSize: '0.72rem' }}
                              title="Sao chép lại Mã Key gần nhất của khách này"
                            >
                              {copiedRowId === cust.id ? (
                                <Check size={11} style={{ color: 'var(--cs-success)' }} />
                              ) : (
                                <Copy size={11} />
                              )}
                              <span>{copiedRowId === cust.id ? 'Đã chép' : 'Key'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleCopyZaloHandover(cust, false)}
                              className="btn-secondary"
                              style={{ minHeight: '30px', padding: '0 0.52rem', fontSize: '0.72rem' }}
                              title="Sao chép tin nhắn bàn giao Zalo đầy đủ (Link tải + Key + Hướng dẫn)"
                            >
                              {copiedZaloId === cust.id ? (
                                <Check size={11} style={{ color: 'var(--cs-success)' }} />
                              ) : (
                                <MessageSquare size={11} />
                              )}
                              <span>{copiedZaloId === cust.id ? 'Đã chép' : 'Tin Zalo'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                downloadLicenseCertificatePng(cust, {
                                  admin_name: adminName,
                                  phone_zalo: phoneZalo,
                                })
                              }
                              className="btn-secondary"
                              style={{ minHeight: '30px', padding: '0 0.48rem', fontSize: '0.72rem' }}
                              title="Tải Thẻ Chứng Nhận Bản Quyền (.PNG) cho khách này"
                            >
                              <Award size={11} />
                              <span>Thẻ .PNG</span>
                            </button>
                          </>
                        )}

                        {(cust.status === 'expiring_soon' || cust.status === 'expired') && (
                          <button
                            type="button"
                            onClick={() => handleCopyZaloReminder(cust)}
                            className="btn-secondary"
                            style={{
                              minHeight: '30px',
                              padding: '0 0.52rem',
                              fontSize: '0.72rem',
                              borderColor: 'var(--cs-warning)',
                              color: 'var(--cs-warning)',
                            }}
                            title="Sao chép lời nhắc gia hạn lịch sự để gửi Zalo cho khách"
                          >
                            {copiedRemindId === cust.id ? <Check size={11} /> : <BellRing size={11} />}
                            <span>{copiedRemindId === cust.id ? 'Đã chép nhắc' : 'Nhắc gia hạn'}</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            if (editingPriceCustId === cust.id) {
                              setEditingPriceCustId('');
                            } else {
                              setEditingPriceCustId(cust.id);
                              setEditingPriceInput(String(cust.price_vnd || 0));
                            }
                          }}
                          className="btn-secondary"
                          style={{ minHeight: '30px', padding: '0 0.46rem', fontSize: '0.72rem' }}
                          title="Chỉnh lại giá thực thu của đơn hàng này"
                        >
                          <DollarSign size={11} />
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDeleteCustomerRecord(cust.id)}
                          className="btn-secondary"
                          style={{
                            minHeight: '32px',
                            padding: '0 0.45rem',
                            color: 'var(--cs-error)',
                            borderColor: 'color-mix(in srgb, var(--cs-error) 35%, var(--cs-border))',
                          }}
                          title="Xóa bản ghi này khỏi sổ khách hàng"
                          aria-label="Xóa khách hàng"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>

                      {editingPriceCustId === cust.id && (
                        <div
                          style={{
                            width: '100%',
                            marginTop: '0.28rem',
                            padding: '0.45rem 0.65rem',
                            borderRadius: '9px',
                            background: 'var(--cs-card-bg)',
                            border: '1px solid var(--cs-border-control)',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.45rem',
                            flexWrap: 'wrap',
                          }}
                        >
                          <span style={{ fontSize: '0.74rem', fontWeight: 600, color: 'var(--cs-text-muted)' }}>
                            Cập nhật giá thu thực tế (VNĐ):
                          </span>
                          <input
                            type="number"
                            min={0}
                            step={10000}
                            value={editingPriceInput}
                            onChange={(e) => setEditingPriceInput(e.target.value)}
                            className="control-input mono"
                            style={{ width: '150px', minHeight: '32px', fontSize: '0.77rem' }}
                          />
                          <button
                            type="button"
                            onClick={() => handleSaveCustomerOrderPrice(cust.id)}
                            className="btn-generate"
                            style={{ width: 'auto', minHeight: '32px', padding: '0 0.75rem', fontSize: '0.75rem' }}
                          >
                            <Check size={12} />
                            <span>Lưu giá</span>
                          </button>
                        </div>
                      )}

                      {transferringCustomerId === cust.id && (
                        <div
                          style={{
                            width: '100%',
                            marginTop: '0.3rem',
                            padding: '0.52rem 0.68rem',
                            borderRadius: '9px',
                            background: 'var(--cs-card-bg)',
                            border: '1px solid var(--cs-border-control)',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.45rem',
                            flexWrap: 'wrap',
                          }}
                        >
                          <input
                            type="text"
                            data-no-vn-ime="true"
                            value={transferNewHwid}
                            onChange={(e) => setTransferNewHwid(e.target.value)}
                            placeholder="Nhập Mã máy HWID mới khách gửi (VD: CS-9F1A-22C3-88B0)..."
                            className="control-input mono"
                            style={{ flex: '1.4 1 210px', minHeight: '34px', fontSize: '0.77rem' }}
                          />
                          <input
                            type="text"
                            value={transferReason}
                            onChange={(e) => setTransferReason(e.target.value)}
                            placeholder="Lý do đổi máy..."
                            className="control-input"
                            style={{ flex: '1 1 150px', minHeight: '34px', fontSize: '0.77rem' }}
                          />
                          <button
                            type="button"
                            onClick={() => handleConfirmTransferHwid(cust.id)}
                            disabled={transferBusy || !transferNewHwid.trim()}
                            className="btn-generate"
                            style={{ width: 'auto', minHeight: '34px', padding: '0 0.85rem', fontSize: '0.76rem' }}
                          >
                            {transferBusy ? <Loader2 size={13} className="loader" /> : <Check size={13} />}
                            <span>Cấp Key Máy Mới</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
