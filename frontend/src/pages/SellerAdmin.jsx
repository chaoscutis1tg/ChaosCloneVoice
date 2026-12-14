/**
 * ============================================================================
 * MODULE: pages/SellerAdmin.jsx
 * Trang Quản lý Bản quyền & Phát hành (chỉ hiển thị trên máy Chủ sở hữu)
 * Bố cục 3 Tab thoáng gọn:
 *   1. Cấp & Gia hạn Key
 *   2. Sổ khách hàng & Doanh thu
 *   3. Xuất bộ cài & Liên hệ
 * ============================================================================
 */

import { useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import {
  Archive,
  ArrowLeft,
  ArrowLeftRight,
  Award,
  BellRing,
  Check,
  Copy,
  DollarSign,
  Download,
  Eye,
  FolderCheck,
  Globe,
  Headset,
  KeyRound,
  Loader2,
  MessageSquare,
  Monitor,
  PackageCheck,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import LicenseCertificateModal from '../components/LicenseCertificateModal';
import {
  buildCertificateSerial,
  formatDateTimeVnConsistent,
  normalizePlanDisplayName,
} from '../services/licenseCertificate';
import {
  apiFetch,
  buildApiUrl,
  copyTextSafe,
  PREMIUM_FEATURES_LIST,
  VOICE_CATEGORY_OPTIONS,
} from '../services/api';

const EVERGREEN_RELEASE_URL = 'https://github.com/chaoscutis1tg/ChaosCloneVoice/releases/latest';

function formatVnd(amount) {
  const n = Math.max(0, Math.round(Number(amount) || 0));
  return `${n.toLocaleString('vi-VN')} đ`;
}

function formatExpiryNatural(rec) {
  if (!rec) return 'Vĩnh viễn';
  if (Number(rec.expires_at) > 0) {
    const raw = rec.expires_date_vn && rec.expires_date_vn !== 'Vĩnh viễn' ? rec.expires_date_vn : '';
    return `Đến ${formatDateTimeVnConsistent(rec.expires_at, raw)}`;
  }
  return 'Vĩnh viễn';
}

/** Mẫu tin nhắn bàn giao tự nhiên như người thật nhắn Zalo (không emoji màu mè, không khẩu hiệu AI) */
function buildZaloHandoverText(rec, vendorInfo) {
  const isWeb = rec.scope === 'lan_server';
  const zipName = isWeb ? 'ChaoStudioWebsite.zip' : 'ChaoStudioApplication.zip';
  const exeName = isWeb ? 'ChaoStudio_WebLAN.exe' : 'ChaoStudio.exe';
  const editionText = isWeb ? 'Bản Web Mạng LAN' : 'Bản Ứng dụng 1 Máy';
  const planName = normalizePlanDisplayName(rec);
  const scopeFeature = rec.tier === 'basic' ? 'Gói Cơ bản' : 'Đầy đủ tính năng';
  const voicesCount = rec.voice_count ?? rec.allowed_voices?.length ?? 0;
  const extraEmoCnt = Number(rec.extra_emotion_count || 0);
  const voiceSummaryLine =
    extraEmoCnt > 0
      ? `${voicesCount} nhân vật (+${extraEmoCnt} sắc thái cảm xúc mở rộng)`
      : `${voicesCount} giọng chuẩn`;
  const expText = formatExpiryNatural(rec);
  const supportParts = [vendorInfo?.admin_name, vendorInfo?.phone_zalo].filter(Boolean);

  const lines = [
    `Thông tin kích hoạt phần mềm ChaoStudio`,
    `- Khách hàng: ${rec.customer_name || 'Quý khách'}`,
    `- Phiên bản: ${editionText}`,
    `- Gói đăng ký: ${planName} (${scopeFeature})`,
    `- Thời hạn: ${expText}`,
    `- Mã thiết bị: ${rec.hwid}`,
    `- Giọng mẫu đi kèm: ${voiceSummaryLine}`,
    ``,
    `1. Link tải bộ cài:`,
    `${EVERGREEN_RELEASE_URL}`,
    `(Bạn tải file ${zipName}, giải nén rồi mở ${exeName})`,
    ``,
    `2. Mã kích hoạt của bạn:`,
    `${rec.license_key}`,
    ``,
    `Khi mở phần mềm, bạn dán mã kích hoạt trên vào ô bản quyền, kéo đọc hết phần điều khoản rồi bấm xác nhận là dùng được ngay.`,
  ];

  if (supportParts.length > 0) {
    lines.push(`Cần hỗ trợ cài đặt hoặc sử dụng bạn nhắn mình nhé (${supportParts.join(' - ')}).`);
  }
  return lines.join('\n');
}

/** Mẫu tin nhắn nhắc gia hạn lịch sự, ngắn gọn, tự nhiên */
function buildZaloRenewalReminderText(cust, vendorInfo) {
  const planName = normalizePlanDisplayName(cust);
  const expDate =
    cust.expires_date_vn && cust.expires_date_vn !== 'Vĩnh viễn'
      ? cust.expires_date_vn
      : formatDateTimeVnConsistent(cust.expires_at);
  const statusPhrase =
    cust.status === 'expired'
      ? `đã hết hạn vào ngày ${expDate}`
      : `sắp hết hạn vào ngày ${expDate}`;
  const supportParts = [vendorInfo?.admin_name, vendorInfo?.phone_zalo].filter(Boolean);

  const lines = [
    `Chào ${cust.customer_name || 'bạn'}, mình nhắn thông báo gói ChaoStudio (${planName}) trên mã máy ${cust.hwid} của bạn ${statusPhrase}.`,
    `Nếu cần gia hạn để tiếp tục sử dụng, bạn nhắn lại mình cấp mã Key mới nhé. Khi nhập Key mới, các giọng bạn tự tạo trên máy và ${cust.voice_count || 0} giọng mẫu đang dùng vẫn giữ nguyên, không cần cài lại phần mềm.`,
  ];
  if (supportParts.length > 0) {
    lines.push(`Liên hệ hỗ trợ: ${supportParts.join(' - ')}.`);
  }
  return lines.join('\n');
}

export default function SellerAdmin({ licenseInfo, onLicenseUpdated }) {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState('issue'); // 'issue' | 'customers' | 'packages'

  const [myHwid, setMyHwid] = useState(licenseInfo?.hwid || '');
  const [serverDeploymentMode, setServerDeploymentMode] = useState('web_lan');
  const [allVoices, setAllVoices] = useState([]);
  const [voiceEmotionCounts, setVoiceEmotionCounts] = useState({});
  const [voiceCatalogDetails, setVoiceCatalogDetails] = useState({});
  const [royaltyFreeVoices, setRoyaltyFreeVoices] = useState([]);

  // Form cấp Key (Tab 1)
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

  // Kho giọng & sắc thái mở khóa theo Key
  const [keyAllowedVoices, setKeyAllowedVoices] = useState([]);
  const [keyVoiceEmotions, setKeyVoiceEmotions] = useState({});
  const [voiceSearch, setVoiceSearch] = useState('');
  const [voiceGroupFilter, setVoiceGroupFilter] = useState('all');
  const [voiceCombos, setVoiceCombos] = useState([]);
  const [showNewComboInput, setShowNewComboInput] = useState(false);
  const [newComboName, setNewComboName] = useState('');
  const [savingCombo, setSavingCombo] = useState(false);

  // Kết quả cấp Key
  const [issuingKey, setIssuingKey] = useState(false);
  const [issuedResult, setIssuedResult] = useState(null);
  const [productionAutoSynced, setProductionAutoSynced] = useState(false);
  const [issueErr, setIssueErr] = useState('');
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedIssuedZalo, setCopiedIssuedZalo] = useState(false);
  const [activatingThisPc, setActivatingThisPc] = useState(false);
  const [prefilledNotice, setPrefilledNotice] = useState('');

  // Sổ khách hàng & Doanh thu (Tab 2)
  const [customersData, setCustomersData] = useState({
    customers: [],
    summary: { total: 0, active: 0, expiring_soon: 0, expired: 0 },
  });
  const [crmSearch, setCrmSearch] = useState('');
  const [crmFilter, setCrmFilter] = useState('all'); // 'all' | 'active' | 'expiring_soon' | 'expired'
  const [copiedRowId, setCopiedRowId] = useState('');
  const [copiedZaloId, setCopiedZaloId] = useState('');
  const [copiedRemindId, setCopiedRemindId] = useState('');
  const [editingPriceCustId, setEditingPriceCustId] = useState('');
  const [editingPriceInput, setEditingPriceInput] = useState('0');
  const [editingProfileCustId, setEditingProfileCustId] = useState('');
  const [editCustName, setEditCustName] = useState('');
  const [editCustContact, setEditCustContact] = useState('');
  const [editCustNote, setEditCustNote] = useState('');
  const [savingCustProfile, setSavingCustProfile] = useState(false);
  const [transferringCustomerId, setTransferringCustomerId] = useState('');
  const [transferNewHwid, setTransferNewHwid] = useState('');
  const [transferReason, setTransferReason] = useState('Cài lại Windows / Đổi máy');
  const [transferBusy, setTransferBusy] = useState(false);
  const [crmErr, setCrmErr] = useState('');

  // Xuất bộ cài, Bảng giá, Sao lưu & Liên hệ (Tab 3)
  const [adminName, setAdminName] = useState('Admin ChaoStudio');
  const [phoneZalo, setPhoneZalo] = useState('');
  const [contactLink, setContactLink] = useState('');
  const [savingContact, setSavingContact] = useState(false);
  const [contactSaved, setContactSaved] = useState(false);
  const [pricingScopeTab, setPricingScopeTab] = useState('single_pc');
  const [savingPricing, setSavingPricing] = useState(false);
  const [pricingSaved, setPricingSaved] = useState(false);
  const backupFileInputRef = useRef(null);
  const [restoringBackup, setRestoringBackup] = useState(false);
  const [backupMsg, setBackupMsg] = useState('');
  const [backupErr, setBackupErr] = useState('');
  const [prodPackages, setProdPackages] = useState(null);
  const [exportingMode, setExportingMode] = useState('');
  const [exportMsg, setExportMsg] = useState('');
  const [exportErr, setExportErr] = useState('');

  // Modal Xem trước & Xuất Chứng nhận (.PNG)
  const [certificateRecord, setCertificateRecord] = useState(null);

  useEffect(() => {
    let active = true;
    const loadSellerData = async () => {
      try {
        const res = await apiFetch('/api/seller/info');
        if (!res.ok) return;
        const data = await res.json();
        if (!active) return;

        if (data.hwid) setMyHwid(data.hwid);
        if (data.deployment_mode) setServerDeploymentMode(data.deployment_mode);

        const voicesList = Array.isArray(data.voices) ? data.voices : [];
        const rfList = Array.isArray(data.royalty_free_voices) ? data.royalty_free_voices : [];
        const detailsMap =
          data.voice_catalog_details && typeof data.voice_catalog_details === 'object'
            ? data.voice_catalog_details
            : {};
        setAllVoices(voicesList);
        setVoiceCatalogDetails(detailsMap);
        if (data.voice_emotion_counts && typeof data.voice_emotion_counts === 'object') {
          setVoiceEmotionCounts(data.voice_emotion_counts);
        }
        setRoyaltyFreeVoices(rfList);
        const defaultVoices = rfList.length > 0 ? rfList : voicesList.slice(0, 5);
        setKeyAllowedVoices((prev) => (prev.length > 0 ? prev : defaultVoices));
        setKeyVoiceEmotions((prev) => {
          if (Object.keys(prev).length > 0) return prev;
          const initMap = {};
          for (const vn of defaultVoices) {
            const baseEk = detailsMap[vn]?.base_emotion || 'normal';
            initMap[vn] = [baseEk];
          }
          return initMap;
        });

        if (data.vendor_contact) {
          setAdminName(data.vendor_contact.admin_name || 'Admin ChaoStudio');
          setPhoneZalo(data.vendor_contact.phone_zalo || '');
          setContactLink(data.vendor_contact.contact_link || '');
        }
        if (data.production_packages) setProdPackages(data.production_packages);
        if (Array.isArray(data.voice_combos)) setVoiceCombos(data.voice_combos);
        if (data.customers_data) setCustomersData(data.customers_data);
        if (data.pricing_defaults) setPricingDefaults(data.pricing_defaults);
      } catch {
        // ignore
      }
    };
    loadSellerData();
    return () => {
      active = false;
    };
  }, []);

  if (licenseInfo && !licenseInfo.is_seller_machine) {
    return <Navigate to="/" replace />;
  }

  const suggestedPriceVnd = (() => {
    if (buyerPlan === 'demo') return 0;
    const scTable = pricingDefaults?.[buyerScope] || pricingDefaults?.single_pc || {};
    const base = Number(scTable[buyerPlan] ?? scTable.monthly ?? 0);
    return buyerTier === 'basic' && base > 0 ? Math.round((base * 0.7) / 1000) * 1000 : base;
  })();

  const effectiveBuyerPriceVnd =
    buyerPlan === 'demo' ? 0 : priceManuallyEdited ? buyerPriceVnd : suggestedPriceVnd;

  const vendorInfoObj = {
    admin_name: adminName.trim() || 'ChaoStudio',
    phone_zalo: phoneZalo.trim(),
    contact_link: contactLink.trim(),
  };

  const getBaseEmotionForVoice = (vName) => voiceCatalogDetails?.[vName]?.base_emotion || 'normal';

  const getVoiceEmotionItems = (vName) => {
    const items = voiceCatalogDetails?.[vName]?.emotions;
    if (Array.isArray(items) && items.length > 0) return items;
    return [{ id: 'normal', label: 'Bình thường', is_base: true }];
  };

  const getSelectedEmotionsForVoice = (vName) => {
    if (!keyAllowedVoices.includes(vName)) return [];
    const saved = keyVoiceEmotions[vName];
    if (Array.isArray(saved) && saved.length > 0) return saved;
    return [getBaseEmotionForVoice(vName)];
  };

  const applyVoiceSelectionPreset = (
    voicesArray,
    includeAllEmotions = false,
    explicitVoiceEmotions = null
  ) => {
    const validSet = new Set(allVoices);
    const cleanList = Array.from(new Set((voicesArray || []).filter((v) => validSet.has(v))));
    const nextEmoMap = {};
    for (const vn of cleanList) {
      const baseEk = getBaseEmotionForVoice(vn);
      const validEmoIds = new Set(getVoiceEmotionItems(vn).map((e) => e.id));
      if (
        explicitVoiceEmotions &&
        typeof explicitVoiceEmotions === 'object' &&
        Array.isArray(explicitVoiceEmotions[vn]) &&
        explicitVoiceEmotions[vn].length > 0
      ) {
        const filteredIds = explicitVoiceEmotions[vn].filter((ek) => validEmoIds.has(ek));
        nextEmoMap[vn] = filteredIds.length > 0 ? filteredIds : [baseEk];
      } else if (includeAllEmotions) {
        nextEmoMap[vn] = getVoiceEmotionItems(vn).map((e) => e.id);
      } else {
        // Mặc định: tích nhân vật chỉ mở giọng gốc Bình thường, KHÔNG tự mở các cảm xúc phụ
        nextEmoMap[vn] = [baseEk];
      }
    }
    setKeyAllowedVoices(cleanList);
    setKeyVoiceEmotions(nextEmoMap);
  };

  const toggleKeyAllowedVoice = (vName) => {
    const baseEk = getBaseEmotionForVoice(vName);
    if (keyAllowedVoices.includes(vName)) {
      setKeyAllowedVoices((prev) => prev.filter((x) => x !== vName));
      setKeyVoiceEmotions((prev) => {
        const next = { ...prev };
        delete next[vName];
        return next;
      });
    } else {
      setKeyAllowedVoices((prev) => [...prev, vName]);
      setKeyVoiceEmotions((prev) => ({
        ...prev,
        [vName]: [baseEk],
      }));
    }
  };

  const toggleSingleVoiceEmotion = (vName, emoId) => {
    const baseEk = getBaseEmotionForVoice(vName);
    const isPicked = keyAllowedVoices.includes(vName);
    if (!isPicked) {
      const initEmos = emoId === baseEk ? [baseEk] : [baseEk, emoId];
      setKeyAllowedVoices((prev) => [...prev, vName]);
      setKeyVoiceEmotions((prev) => ({ ...prev, [vName]: initEmos }));
      return;
    }

    const curEmos = getSelectedEmotionsForVoice(vName);
    if (curEmos.includes(emoId)) {
      const nextEmos = curEmos.filter((x) => x !== emoId);
      if (nextEmos.length === 0) {
        setKeyAllowedVoices((prev) => prev.filter((x) => x !== vName));
        setKeyVoiceEmotions((prev) => {
          const next = { ...prev };
          delete next[vName];
          return next;
        });
      } else {
        setKeyVoiceEmotions((prev) => ({ ...prev, [vName]: nextEmos }));
      }
    } else {
      setKeyVoiceEmotions((prev) => ({ ...prev, [vName]: [...curEmos, emoId] }));
    }
  };

  const setAllEmotionsOnSingleVoice = (vName, unlockAll) => {
    const baseEk = getBaseEmotionForVoice(vName);
    const nextEmos = unlockAll ? getVoiceEmotionItems(vName).map((e) => e.id) : [baseEk];
    if (!keyAllowedVoices.includes(vName)) {
      setKeyAllowedVoices((prev) => [...prev, vName]);
    }
    setKeyVoiceEmotions((prev) => ({ ...prev, [vName]: nextEmos }));
  };

  const buildPayloadVoiceEmotions = () => {
    const out = {};
    for (const vn of keyAllowedVoices) {
      out[vn] = getSelectedEmotionsForVoice(vn);
    }
    return out;
  };

  const selectedExtraEmotionCount = keyAllowedVoices.reduce((acc, vn) => {
    const baseEk = getBaseEmotionForVoice(vn);
    const pickedEmos = getSelectedEmotionsForVoice(vn);
    return acc + pickedEmos.filter((ek) => ek !== baseEk).length;
  }, 0);

  const totalCatalogExtraEmotions = allVoices.reduce((acc, vn) => {
    const cnt = getVoiceEmotionItems(vn).length;
    return acc + Math.max(0, cnt - 1);
  }, 0);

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
        allowed_voice_emotions: buildPayloadVoiceEmotions(),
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
      if (!res.ok) throw new Error(data.detail || 'Không thể tạo mã bản quyền.');
      setIssuedResult(data.issued);
      setPrefilledNotice('');
      if (data.customers_data) setCustomersData(data.customers_data);
      if (data.production_packages) setProdPackages(data.production_packages);
      if (data.production_auto_synced) setProductionAutoSynced(true);
    } catch (err) {
      setIssueErr(err.message || 'Lỗi khi tạo mã bản quyền.');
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
      if (!res.ok) throw new Error(data.detail || 'Key này không khớp với thiết bị hiện tại.');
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
      if (!res.ok) throw new Error(data.detail || 'Không thể đóng gói bộ cài.');

      if (data.production_packages) setProdPackages(data.production_packages);

      const dlUrl = buildApiUrl(data.download_url);
      const a = document.createElement('a');
      a.href = dlUrl;
      a.download = data.filename || 'ChaoStudio_Release.zip';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);

      const folderNote =
        pkgMode === 'desktop' ? 'production/Ban_Ung_Dung_1_May/' : 'production/Ban_Web_Mang_LAN/';
      setExportMsg(`Đã xuất "${folderNote}${data.filename}" (${allVoices.length} giọng mẫu).`);
    } catch (err) {
      setExportErr(err.message || 'Lỗi khi xuất bộ cài.');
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
      if (!res.ok) throw new Error(data.detail || 'Không thể cập nhật thư mục production.');

      if (data.production_packages) setProdPackages(data.production_packages);
      setExportMsg(
        `Đã đồng bộ ChaoStudioApplication.zip và ChaoStudioWebsite.zip vào thư mục production/ (${allVoices.length} giọng mẫu).`
      );
    } catch (err) {
      setExportErr(err.message || 'Lỗi khi lưu vào thư mục production.');
    } finally {
      setExportingMode('');
    }
  };

  const handleSaveNewCombo = async () => {
    const clean = newComboName.trim();
    if (!clean || keyAllowedVoices.length === 0 || savingCombo) return;
    setSavingCombo(true);
    setIssueErr('');
    try {
      const res = await apiFetch('/api/seller/combos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: clean,
          voices: keyAllowedVoices,
          voice_emotions: buildPayloadVoiceEmotions(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Không thể lưu nhóm giọng.');
      if (Array.isArray(data.voice_combos)) setVoiceCombos(data.voice_combos);
      setNewComboName('');
      setShowNewComboInput(false);
    } catch (err) {
      setIssueErr(err.message || 'Lỗi khi lưu nhóm giọng.');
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
      if (res.ok && Array.isArray(data.voice_combos)) setVoiceCombos(data.voice_combos);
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
    if (cust.plan === 'custom' && cust.duration_days > 0) setCustomDays(cust.duration_days);
    if (cust.max_chars_per_job > 0) setDemoMaxChars(cust.max_chars_per_job);
    if (cust.max_renders > 0) setDemoMaxRenders(cust.max_renders);
    setForceAntiScam(Boolean(cust.force_anti_scam));

    const validSet = new Set(allVoices);
    const restoredVoices = (cust.allowed_voices || []).filter((v) => validSet.has(v));
    const hasSavedGranular =
      Boolean(cust.emotion_granular) ||
      (cust.allowed_voice_emotions &&
        typeof cust.allowed_voice_emotions === 'object' &&
        Object.keys(cust.allowed_voice_emotions).length > 0);
    applyVoiceSelectionPreset(
      restoredVoices,
      false,
      hasSavedGranular ? cust.allowed_voice_emotions : null
    );
    const extraCnt = Number(cust.extra_emotion_count || 0);
    setPrefilledNotice(
      `Đang nạp hồ sơ khách "${cust.customer_name}" (${cust.hwid} • ${restoredVoices.length} nhân vật${extraCnt > 0 ? ` + ${extraCnt} cảm xúc phụ` : ''}). Kiểm tra lại thời hạn hoặc sắc thái rồi bấm Tạo mã kích hoạt.`
    );
    setActiveTab('issue');
    const scroller = document.querySelector('.cs-workspace-scroll');
    if (scroller) scroller.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDeleteCustomerRecord = async (customerId) => {
    try {
      const res = await apiFetch(`/api/seller/customers/${encodeURIComponent(customerId)}`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.customers_data) setCustomersData(data.customers_data);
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
    const msg = buildZaloHandoverText(rec, vendorInfoObj);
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
    const msg = buildZaloRenewalReminderText(cust, vendorInfoObj);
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
      if (res.ok && data.customers_data) setCustomersData(data.customers_data);
      setEditingPriceCustId('');
    } catch {
      setEditingPriceCustId('');
    }
  };

  const handleSaveCustomerProfile = async (custId) => {
    if (savingCustProfile) return;
    setSavingCustProfile(true);
    setCrmErr('');
    try {
      const res = await apiFetch(`/api/seller/customers/${encodeURIComponent(custId)}/profile`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customer_name: editCustName.trim() || 'Khách hàng ChaoStudio',
          customer_contact: editCustContact.trim(),
          customer_note: editCustNote.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Không thể lưu thông tin khách hàng.');
      if (data.customers_data) setCustomersData(data.customers_data);
      setEditingProfileCustId('');
    } catch (err) {
      setCrmErr(err.message || 'Lỗi khi cập nhật thông tin khách hàng.');
    } finally {
      setSavingCustProfile(false);
    }
  };

  const handleSavePricingTable = async () => {
    if (savingPricing) return;
    setSavingPricing(true);
    try {
      const res = await apiFetch('/api/seller/pricing', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          single_pc: pricingDefaults.single_pc,
          lan_server: pricingDefaults.lan_server,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.pricing_defaults) {
        setPricingDefaults(data.pricing_defaults);
        setPricingSaved(true);
        setTimeout(() => setPricingSaved(false), 2400);
      }
    } finally {
      setSavingPricing(false);
    }
  };

  const handleRestoreSellerBackupFile = async (e) => {
    const fileObj = e.target.files?.[0];
    e.target.value = '';
    if (!fileObj || restoringBackup) return;
    setRestoringBackup(true);
    setBackupErr('');
    setBackupMsg('');
    try {
      const textContent = await fileObj.text();
      const parsed = JSON.parse(textContent);
      const res = await apiFetch('/api/seller/backup/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ backup: parsed, merge: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Không thể khôi phục tệp sao lưu quản trị.');
      if (data.customers_data) setCustomersData(data.customers_data);
      if (data.pricing_defaults) setPricingDefaults(data.pricing_defaults);
      if (Array.isArray(data.voice_combos)) setVoiceCombos(data.voice_combos);
      if (data.vendor_contact) {
        setAdminName(data.vendor_contact.admin_name || 'Admin ChaoStudio');
        setPhoneZalo(data.vendor_contact.phone_zalo || '');
        setContactLink(data.vendor_contact.contact_link || '');
      }
      setBackupMsg(`Đã khôi phục và gộp an toàn ${data.restored_customers_count || 0} hồ sơ khách hàng cùng bảng giá & nhóm giọng.`);
    } catch (err) {
      setBackupErr(err.message || 'Tệp sao lưu không hợp lệ.');
    } finally {
      setRestoringBackup(false);
    }
  };

  const handleConfirmTransferHwid = async (custId) => {
    if (!transferNewHwid.trim() || transferBusy) return;
    setTransferBusy(true);
    setCrmErr('');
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
      if (!res.ok) throw new Error(data.detail || 'Không thể chuyển mã thiết bị.');
      if (data.customers_data) setCustomersData(data.customers_data);
      if (data.issued) {
        setIssuedResult(data.issued);
        setActiveTab('issue');
      }
      setTransferringCustomerId('');
      setTransferNewHwid('');
    } catch (err) {
      setCrmErr(err.message || 'Lỗi khi chuyển mã thiết bị.');
    } finally {
      setTransferBusy(false);
    }
  };

  const isIssuedForCurrentPc =
    issuedResult && (issuedResult.hwid === myHwid || issuedResult.hwid === 'ANY');
  const currentRunningScope = serverDeploymentMode === 'desktop' ? 'single_pc' : 'lan_server';
  const canActivateDirectlyHere = Boolean(
    isIssuedForCurrentPc && issuedResult?.scope === currentRunningScope
  );

  const multiEmotionVoices = allVoices.filter(
    (vName) => (voiceEmotionCounts[vName] || getVoiceEmotionItems(vName).length) > 1
  );

  const categoryLabelById = Object.fromEntries(
    VOICE_CATEGORY_OPTIONS.map((c) => [c.id, c.label])
  );

  const availableCategoryTabs = VOICE_CATEGORY_OPTIONS.filter((c) => {
    if (c.id === 'all') return false;
    return allVoices.some((v) => (voiceCatalogDetails?.[v]?.category || '') === c.id);
  });

  const filteredVoices = allVoices.filter((vName) => {
    const meta = voiceCatalogDetails?.[vName] || {};
    const emoItems = getVoiceEmotionItems(vName);
    if (voiceGroupFilter === 'selected' && !keyAllowedVoices.includes(vName)) return false;
    if (voiceGroupFilter === 'multi_emotion' && emoItems.length <= 1) return false;
    if (voiceGroupFilter === 'royalty_free' && !royaltyFreeVoices.includes(vName)) return false;
    if (
      !['all', 'selected', 'multi_emotion', 'royalty_free'].includes(voiceGroupFilter) &&
      (meta.category || '') !== voiceGroupFilter
    ) {
      return false;
    }

    const q = voiceSearch.trim().toLowerCase();
    if (!q) return true;
    if (vName.toLowerCase().includes(q)) return true;
    return emoItems.some((e) => (e.label || '').toLowerCase().includes(q));
  });

  const handleBatchToggleFilteredVoices = (selectFlag) => {
    if (selectFlag) {
      const merged = Array.from(new Set([...keyAllowedVoices, ...filteredVoices]));
      const nextMap = { ...keyVoiceEmotions };
      for (const vn of filteredVoices) {
        if (!Array.isArray(nextMap[vn]) || nextMap[vn].length === 0) {
          nextMap[vn] = [getBaseEmotionForVoice(vn)];
        }
      }
      setKeyAllowedVoices(merged);
      setKeyVoiceEmotions(nextMap);
    } else {
      const removeSet = new Set(filteredVoices);
      setKeyAllowedVoices((prev) => prev.filter((v) => !removeSet.has(v)));
      setKeyVoiceEmotions((prev) => {
        const next = { ...prev };
        for (const vn of filteredVoices) delete next[vn];
        return next;
      });
    }
  };

  const filteredCustomers = (customersData?.customers || []).filter((c) => {
    if (crmFilter === 'active' && c.status !== 'active' && c.status !== 'lifetime') return false;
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

  const summary = customersData?.summary || { total: 0, active: 0, expiring_soon: 0, expired: 0 };

  const handleOpenSamplePreview = () => {
    if (issuedResult) {
      setCertificateRecord(issuedResult);
      return;
    }
    const nowSec = Math.floor(Date.now() / 1000);
    setCertificateRecord({
      customer_name: 'Công ty Truyền thông Minh Anh',
      hwid: myHwid || 'CS-8A4F-29D1-E7C0',
      scope: 'single_pc',
      key_prefix: 'CHAO1-APP',
      plan: 'yearly',
      plan_label: 'Gói 1 Năm',
      tier: 'vip',
      allowed_voices: allVoices,
      voice_count: allVoices.length,
      issued_at: nowSec,
      expires_at: nowSec + 365 * 86400,
    });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem', minWidth: 0 }}>
      {/* ĐẦU TRANG QUẢN TRỊ GỌN THỰC DỤNG */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '0.75rem',
        }}
      >
        <div style={{ minWidth: 0 }}>
          <h1
            style={{
              fontSize: 'clamp(1.15rem, 1.8vw, 1.36rem)',
              fontWeight: 750,
              color: 'var(--cs-text)',
              lineHeight: 1.25,
            }}
          >
            Quản lý Bản quyền & Phát hành
          </h1>
          <p style={{ fontSize: '0.79rem', color: 'var(--cs-text-muted)', marginTop: '0.12rem' }}>
            Cấp mã kích hoạt theo thiết bị, theo dõi hạn khách hàng và xuất bộ cài thương mại.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          {summary.expiring_soon > 0 && (
            <button
              type="button"
              onClick={() => {
                setCrmFilter('expiring_soon');
                setActiveTab('customers');
              }}
              className="tag-pill"
              style={{
                background: 'var(--cs-warning-surface)',
                borderColor: 'color-mix(in srgb, var(--cs-warning) 48%, var(--cs-border))',
                color: 'var(--cs-warning)',
                fontWeight: 700,
                fontSize: '0.74rem',
              }}
            >
              {summary.expiring_soon} khách sắp hết hạn
            </button>
          )}

          <button type="button" onClick={() => navigate('/')} className="btn-secondary">
            <ArrowLeft size={14} />
            <span>Quay về Phòng thu</span>
          </button>
        </div>
      </div>

      {/* THANH CHUYỂN ĐỔI 3 TAB RIÊNG BIỆT */}
      <div
        className="studio-card"
        style={{
          padding: '0.38rem',
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
          gap: '0.35rem',
        }}
      >
        <button
          type="button"
          onClick={() => setActiveTab('issue')}
          className={`segmented-btn ${activeTab === 'issue' ? 'active' : ''}`}
          style={{
            minHeight: '38px',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.45rem',
            fontSize: '0.82rem',
            fontWeight: activeTab === 'issue' ? 700 : 600,
            borderRadius: '10px',
          }}
        >
          <KeyRound size={15} />
          <span>Cấp & Gia hạn Key</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('customers')}
          className={`segmented-btn ${activeTab === 'customers' ? 'active' : ''}`}
          style={{
            minHeight: '38px',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.45rem',
            fontSize: '0.82rem',
            fontWeight: activeTab === 'customers' ? 700 : 600,
            borderRadius: '10px',
          }}
        >
          <Users size={15} />
          <span>Sổ khách hàng & Doanh thu ({summary.total})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('packages')}
          className={`segmented-btn ${activeTab === 'packages' ? 'active' : ''}`}
          style={{
            minHeight: '38px',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.45rem',
            fontSize: '0.82rem',
            fontWeight: activeTab === 'packages' ? 700 : 600,
            borderRadius: '10px',
          }}
        >
          <PackageCheck size={15} />
          <span>Xuất bộ cài & Liên hệ</span>
        </button>
      </div>

      {/* ========================================================================
          TAB 1: CẤP & GIA HẠN KEY
          ======================================================================== */}
      {activeTab === 'issue' && (
        <div className="studio-grid">
          {/* CỘT TRÁI: THÔNG TIN KHÁCH HÀNG & CẤU HÌNH GÓI */}
          <div className="studio-left-panel">
            <div className="studio-card">
              <div className="section-header">
                <div className="section-title">
                  <KeyRound size={16} style={{ color: 'var(--cs-primary-ink)' }} />
                  <span>Thông tin khách hàng & gói cấp phép</span>
                </div>
              </div>

              {prefilledNotice && (
                <div
                  style={{
                    marginBottom: '0.75rem',
                    padding: '0.52rem 0.72rem',
                    borderRadius: '10px',
                    background: 'var(--cs-primary-soft)',
                    border: '1px solid color-mix(in srgb, var(--cs-primary) 40%, var(--cs-border))',
                    fontSize: '0.76rem',
                    color: 'var(--cs-primary-ink)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '0.5rem',
                  }}
                >
                  <span>{prefilledNotice}</span>
                  <button
                    type="button"
                    onClick={() => setPrefilledNotice('')}
                    style={{ background: 'transparent', border: 'none', color: 'inherit', cursor: 'pointer', display: 'flex' }}
                    aria-label="Đóng thông báo"
                  >
                    <X size={13} />
                  </button>
                </div>
              )}

              <div className="responsive-2col" style={{ gap: '0.72rem', marginBottom: '0.72rem' }}>
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.34rem' }}>
                    <label className="field-label" style={{ marginBottom: 0 }}>
                      Mã thiết bị (HWID)
                    </label>
                    {myHwid && (
                      <button
                        type="button"
                        onClick={() => {
                          setBuyerHwid(myHwid);
                          if (!buyerName.trim()) setBuyerName('Máy Quản trị');
                          setBuyerScope(serverDeploymentMode === 'desktop' ? 'single_pc' : 'lan_server');
                        }}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          color: 'var(--cs-primary-ink)',
                          fontSize: '0.73rem',
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        + Điền máy này
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    data-no-vn-ime="true"
                    placeholder="CS-8A4F-29D1-E7C0"
                    value={buyerHwid}
                    onChange={(e) => setBuyerHwid(e.target.value)}
                    className="control-input mono"
                  />
                </div>

                <div>
                  <label className="field-label">Tên khách hàng / Đơn vị</label>
                  <input
                    type="text"
                    placeholder="Nguyễn Văn A / Studio..."
                    value={buyerName}
                    onChange={(e) => setBuyerName(e.target.value)}
                    className="control-input"
                  />
                </div>
              </div>

              <div className="responsive-2col" style={{ gap: '0.72rem', marginBottom: '0.72rem' }}>
                <div>
                  <label className="field-label">Số điện thoại / Zalo</label>
                  <input
                    type="text"
                    data-no-vn-ime="true"
                    placeholder="0988.123.456"
                    value={buyerContact}
                    onChange={(e) => setBuyerContact(e.target.value)}
                    className="control-input"
                  />
                </div>

                <div>
                  <label className="field-label">Ghi chú nội bộ</label>
                  <input
                    type="text"
                    placeholder="Ghi chú thanh toán hoặc yêu cầu..."
                    value={buyerNote}
                    onChange={(e) => setBuyerNote(e.target.value)}
                    className="control-input"
                  />
                </div>
              </div>

              <div className="responsive-2col" style={{ gap: '0.72rem', marginBottom: '0.72rem' }}>
                <div style={{ minWidth: 0 }}>
                  <label className="field-label">Phiên bản sử dụng</label>
                  <select
                    value={buyerScope}
                    onChange={(e) => {
                      setPriceManuallyEdited(false);
                      setBuyerScope(e.target.value);
                    }}
                    className="control-select"
                  >
                    <option value="single_pc">Bản Ứng dụng 1 Máy (CHAO1-APP)</option>
                    <option value="lan_server">Bản Web Mạng LAN (CHAO1-WEB)</option>
                  </select>
                </div>

                <div style={{ display: 'flex', gap: '0.45rem', minWidth: 0 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <label className="field-label">Thời hạn gói</label>
                    <select
                      value={buyerPlan}
                      onChange={(e) => {
                        setPriceManuallyEdited(false);
                        setBuyerPlan(e.target.value);
                      }}
                      className="control-select"
                    >
                      <option value="lifetime">Vĩnh viễn</option>
                      <option value="yearly">1 Năm (365 ngày)</option>
                      <option value="monthly">1 Tháng (30 ngày)</option>
                      <option value="trial">Dùng thử 7 ngày</option>
                      <option value="days_3">Ngắn hạn 3 ngày</option>
                      <option value="demo">Trải nghiệm 24 giờ (giới hạn lượt)</option>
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
                        onChange={(e) =>
                          setCustomDays(Math.max(1, Math.min(3650, parseInt(e.target.value || '30', 10))))
                        }
                        className="control-input mono"
                        style={{ textAlign: 'center', padding: '0.5rem 0.4rem' }}
                      />
                    </div>
                  )}
                </div>
              </div>

              <div className="responsive-2col" style={{ gap: '0.72rem', marginBottom: '0.72rem' }}>
                <div style={{ minWidth: 0 }}>
                  <label className="field-label">Phạm vi tính năng</label>
                  <div
                    className="segmented-tabs"
                    style={{ width: '100%', display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}
                  >
                    <button
                      type="button"
                      className={`segmented-btn ${buyerTier === 'vip' ? 'active' : ''}`}
                      onClick={() => {
                        setPriceManuallyEdited(false);
                        setBuyerTier('vip');
                      }}
                    >
                      Đầy đủ tính năng
                    </button>
                    <button
                      type="button"
                      className={`segmented-btn ${buyerTier === 'basic' ? 'active' : ''}`}
                      onClick={() => {
                        setPriceManuallyEdited(false);
                        setBuyerTier('basic');
                      }}
                    >
                      Gói Cơ bản
                    </button>
                  </div>
                </div>

                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.32rem' }}>
                    <label className="field-label" style={{ marginBottom: 0 }}>
                      Giá đơn hàng (VNĐ)
                    </label>
                    <span className="mono" style={{ fontSize: '0.72rem', color: 'var(--cs-success)', fontWeight: 700 }}>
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
                  <span style={{ fontSize: '0.74rem', fontWeight: 600, color: 'var(--cs-text-muted)' }}>
                    Mặc định mở Tiếng Việt 1 giọng + xuất WAV/MP3/SRT. Chọn thêm tính năng mở rộng nếu cần:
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
                            fontSize: '0.74rem',
                            color: checked ? 'var(--cs-text)' : 'var(--cs-text-muted)',
                            fontWeight: checked ? 600 : 500,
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
                            style={{ width: '14px', height: '14px', accentColor: 'var(--cs-primary)', flexShrink: 0 }}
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
                    background: 'var(--cs-well-bg)',
                    border: '1px solid var(--cs-border)',
                  }}
                >
                  <div>
                    <label className="field-label">Ký tự tối đa / lần tạo</label>
                    <input
                      type="number"
                      min={40}
                      max={10000}
                      value={demoMaxChars}
                      onChange={(e) =>
                        setDemoMaxChars(Math.max(40, Math.min(10000, parseInt(e.target.value || '250', 10))))
                      }
                      className="control-input mono"
                    />
                  </div>
                  <div>
                    <label className="field-label">Tổng số lượt tạo (24 giờ)</label>
                    <input
                      type="number"
                      min={1}
                      max={1000}
                      value={demoMaxRenders}
                      onChange={(e) =>
                        setDemoMaxRenders(Math.max(1, Math.min(1000, parseInt(e.target.value || '15', 10))))
                      }
                      className="control-input mono"
                    />
                  </div>
                </div>
              )}

              <label
                className="toggle-row"
                style={{
                  marginBottom: '0.85rem',
                  padding: '0.48rem 0.72rem',
                  fontSize: '0.77rem',
                  background: forceAntiScam ? 'var(--cs-success-surface)' : 'var(--cs-well-bg)',
                  borderColor: forceAntiScam
                    ? 'color-mix(in srgb, var(--cs-success) 45%, var(--cs-border))'
                    : 'var(--cs-border)',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.42rem' }}>
                  <ShieldAlert
                    size={14}
                    style={{ color: forceAntiScam ? 'var(--cs-success)' : 'var(--cs-text-muted)' }}
                  />
                  <span>Bắt buộc bật bộ lọc chống giả mạo / lừa đảo trên Key này</span>
                </span>
                <input
                  type="checkbox"
                  checked={forceAntiScam}
                  onChange={(e) => setForceAntiScam(e.target.checked)}
                  style={{ width: '15px', height: '15px', accentColor: 'var(--cs-success)', flexShrink: 0 }}
                />
              </label>

              <button
                type="button"
                onClick={handleIssueKey}
                disabled={issuingKey || !buyerHwid.trim()}
                className="btn-generate"
              >
                {issuingKey ? <Loader2 size={16} className="loader" /> : <KeyRound size={16} />}
                <span>
                  Tạo mã kích hoạt ({keyAllowedVoices.length} giọng
                  {selectedExtraEmotionCount > 0 ? ` • +${selectedExtraEmotionCount} cảm xúc` : ' • chỉ gốc'})
                </span>
              </button>

              {issueErr && (
                <div className="license-alert-error" style={{ marginTop: '0.72rem' }}>
                  {issueErr}
                </div>
              )}
            </div>
          </div>

          {/* CỘT PHẢI: KẾT QUẢ BÀN GIAO (NẾU VỪA TẠO) + CHỌN GIỌNG MỞ KHÓA */}
          <div className="studio-right-panel">
            {issuedResult && (
              <div
                className="studio-card"
                style={{
                  borderColor: 'color-mix(in srgb, var(--cs-success) 45%, var(--cs-border))',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.68rem',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem' }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                      <span
                        className="readonly-badge"
                        style={{ color: 'var(--cs-success)', fontWeight: 700 }}
                      >
                        {issuedResult.key_prefix ||
                          (issuedResult.scope === 'single_pc' ? 'CHAO1-APP' : 'CHAO1-WEB')}
                      </span>
                      <strong style={{ fontSize: '0.9rem', color: 'var(--cs-text)' }}>
                        {issuedResult.customer_name}
                      </strong>
                    </div>
                    <div
                      style={{
                        fontSize: '0.75rem',
                        color: 'var(--cs-text-muted)',
                        marginTop: '0.2rem',
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: '0.5rem',
                      }}
                    >
                      <span className="mono">{issuedResult.hwid}</span>
                      <span>• {normalizePlanDisplayName(issuedResult)}</span>
                      <span>• {formatExpiryNatural(issuedResult)}</span>
                      <span>
                        • {(issuedResult.allowed_voices || []).length} giọng
                        {Number(issuedResult.extra_emotion_count || 0) > 0
                          ? ` (+${issuedResult.extra_emotion_count} cảm xúc)`
                          : ' (chỉ gốc)'}
                      </span>
                      <span className="mono">• Mã CN: {buildCertificateSerial(issuedResult)}</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setIssuedResult(null)}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: 'var(--cs-text-muted)',
                      cursor: 'pointer',
                      padding: '0.2rem',
                    }}
                    title="Ẩn khung kết quả"
                  >
                    <X size={15} />
                  </button>
                </div>

                <code
                  style={{
                    display: 'block',
                    maxHeight: '78px',
                    overflowY: 'auto',
                    padding: '0.55rem 0.72rem',
                    borderRadius: '10px',
                    background: 'var(--cs-well-bg)',
                    border: '1px solid var(--cs-border-control)',
                    color: 'var(--cs-text)',
                    fontSize: '0.74rem',
                    wordBreak: 'break-all',
                    lineHeight: 1.46,
                  }}
                >
                  {issuedResult.license_key}
                </code>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={handleCopyKey}
                    className="btn-secondary"
                    style={{ borderColor: 'var(--cs-primary)', color: 'var(--cs-primary-ink)' }}
                  >
                    {copiedKey ? <Check size={14} style={{ color: 'var(--cs-success)' }} /> : <Copy size={14} />}
                    <span>{copiedKey ? 'Đã chép Key' : 'Sao chép Key'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleCopyZaloHandover(issuedResult, true)}
                    className="btn-secondary"
                  >
                    {copiedIssuedZalo ? (
                      <Check size={14} style={{ color: 'var(--cs-success)' }} />
                    ) : (
                      <MessageSquare size={14} />
                    )}
                    <span>{copiedIssuedZalo ? 'Đã chép tin nhắn' : 'Chép tin nhắn Zalo'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setCertificateRecord(issuedResult)}
                    className="btn-secondary"
                    style={{ borderColor: 'var(--cs-primary)', color: 'var(--cs-primary-ink)' }}
                  >
                    <Award size={14} />
                    <span>Xem & Tải Chứng nhận (.PNG)</span>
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
                      <span>Kích hoạt máy này</span>
                    </button>
                  )}
                </div>

                {productionAutoSynced && (
                  <div style={{ fontSize: '0.73rem', color: 'var(--cs-success)', fontWeight: 600 }}>
                    Đã tự động đồng bộ lại 2 bộ cài trong thư mục production/ để nhúng đủ giọng vừa chọn.
                  </div>
                )}
              </div>
            )}

            {/* KHUNG PHÂN QUYỀN KHO GIỌNG MẪU & SẮC THÁI CẢM XÚC THÔNG MINH */}
            <div className="studio-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.68rem' }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-start',
                  gap: '0.55rem',
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div className="section-title" style={{ gap: '0.45rem', flexWrap: 'wrap' }}>
                    <span>Phân quyền Giọng &amp; Cảm xúc theo Key</span>
                    <span
                      className="readonly-badge mono"
                      style={{
                        fontSize: '0.7rem',
                        color: 'var(--cs-primary-ink)',
                        fontWeight: 700,
                      }}
                    >
                      {keyAllowedVoices.length}/{allVoices.length} nhân vật
                    </span>
                    <span
                      className="readonly-badge"
                      style={{
                        fontSize: '0.69rem',
                        color: selectedExtraEmotionCount > 0 ? 'var(--cs-success)' : 'var(--cs-text-muted)',
                        borderColor:
                          selectedExtraEmotionCount > 0
                            ? 'color-mix(in srgb, var(--cs-success) 45%, var(--cs-border))'
                            : undefined,
                        background: selectedExtraEmotionCount > 0 ? 'var(--cs-success-surface)' : undefined,
                        fontWeight: selectedExtraEmotionCount > 0 ? 700 : 500,
                      }}
                    >
                      {selectedExtraEmotionCount > 0
                        ? `+${selectedExtraEmotionCount} cảm xúc phụ`
                        : 'Chỉ giọng gốc Bình thường'}
                    </span>
                  </div>
                  <p style={{ fontSize: '0.73rem', color: 'var(--cs-text-muted)', margin: '0.16rem 0 0', lineHeight: 1.44 }}>
                    Tích nhân vật mặc định chỉ mở giọng <strong>Bình thường (Gốc)</strong>. Nhân vật nào có thêm cảm xúc phụ, bạn tích cảm xúc nào Key mới mở cảm xúc đó.
                  </p>
                </div>

                <div style={{ display: 'flex', gap: '0.32rem', flexWrap: 'wrap' }}>
                  {royaltyFreeVoices.length > 0 && (
                    <button
                      type="button"
                      onClick={() => applyVoiceSelectionPreset(royaltyFreeVoices, false)}
                      className="tag-pill"
                      style={{ fontSize: '0.72rem' }}
                      title="Chọn bộ giọng miễn bản quyền mặc định (chỉ mở giọng gốc Bình thường)"
                    >
                      Mặc định ({royaltyFreeVoices.length})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => applyVoiceSelectionPreset(allVoices, false)}
                    className="tag-pill"
                    style={{ fontSize: '0.72rem' }}
                    title="Chọn toàn bộ nhân vật nhưng chỉ cấp giọng gốc Bình thường (khóa các cảm xúc phụ)"
                  >
                    Chọn hết • Chỉ gốc ({allVoices.length})
                  </button>
                  {totalCatalogExtraEmotions > 0 && (
                    <button
                      type="button"
                      onClick={() => applyVoiceSelectionPreset(allVoices, true)}
                      className="tag-pill"
                      style={{
                        fontSize: '0.72rem',
                        color:
                          keyAllowedVoices.length === allVoices.length &&
                          selectedExtraEmotionCount === totalCatalogExtraEmotions
                            ? 'var(--cs-success)'
                            : 'var(--cs-primary-ink)',
                        borderColor:
                          keyAllowedVoices.length === allVoices.length &&
                          selectedExtraEmotionCount === totalCatalogExtraEmotions
                            ? 'var(--cs-success)'
                            : undefined,
                      }}
                      title="Mở toàn bộ nhân vật kèm tất cả sắc thái cảm xúc mở rộng"
                    >
                      <Sparkles size={11} />
                      <span>Full + Cảm xúc (+{totalCatalogExtraEmotions})</span>
                    </button>
                  )}
                  {keyAllowedVoices.length > 0 && (
                    <button
                      type="button"
                      onClick={() => applyVoiceSelectionPreset([], false)}
                      className="tag-pill"
                      style={{ fontSize: '0.72rem' }}
                    >
                      Bỏ chọn
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowNewComboInput((v) => !v)}
                    className="tag-pill"
                    style={{
                      fontSize: '0.72rem',
                      color: 'var(--cs-primary-ink)',
                      borderColor: showNewComboInput ? 'var(--cs-primary)' : undefined,
                    }}
                  >
                    <Plus size={11} />
                    <span>Lưu nhóm</span>
                  </button>
                </div>
              </div>

              {/* Nhóm giọng lưu nhanh */}
              {voiceCombos.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.32rem', alignItems: 'center' }}>
                  <span style={{ fontSize: '0.71rem', color: 'var(--cs-text-muted)', marginRight: '0.12rem', fontWeight: 600 }}>
                    Combo nhanh:
                  </span>
                  {voiceCombos.map((cb) => {
                    const cbVoices = Array.isArray(cb.voices) ? cb.voices : [];
                    const cbAllEmo = Boolean(cb.include_all_emotions);
                    const isVoiceSetMatch =
                      cbVoices.length === keyAllowedVoices.length &&
                      cbVoices.every((v) => keyAllowedVoices.includes(v));
                    const isExactMatch =
                      isVoiceSetMatch &&
                      (cbAllEmo
                        ? selectedExtraEmotionCount === totalCatalogExtraEmotions
                        : !cb.voice_emotions || Object.keys(cb.voice_emotions).length === 0
                          ? selectedExtraEmotionCount === 0
                          : true);
                    return (
                      <span key={cb.id} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.12rem' }}>
                        <button
                          type="button"
                          onClick={() =>
                            applyVoiceSelectionPreset(
                              cbVoices,
                              cbAllEmo,
                              cb.voice_emotions && Object.keys(cb.voice_emotions).length > 0
                                ? cb.voice_emotions
                                : null
                            )
                          }
                          className="tag-pill"
                          style={{
                            fontSize: '0.71rem',
                            padding: '0.18rem 0.52rem',
                            background: isExactMatch ? 'var(--cs-primary-soft)' : 'var(--cs-well-bg)',
                            borderColor: isExactMatch ? 'var(--cs-primary)' : 'var(--cs-border)',
                            color: isExactMatch ? 'var(--cs-primary-ink)' : 'var(--cs-text)',
                            fontWeight: isExactMatch ? 700 : 500,
                          }}
                        >
                          {cb.name} ({cbVoices.length})
                        </button>
                        {!cb.builtin && (
                          <button
                            type="button"
                            onClick={() => handleDeleteCombo(cb.id)}
                            className="tag-pill"
                            style={{
                              padding: '0.16rem 0.32rem',
                              fontSize: '0.68rem',
                              color: 'var(--cs-error)',
                            }}
                            title={`Xóa nhóm "${cb.name}"`}
                          >
                            <X size={10} />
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
                    padding: '0.45rem 0.55rem',
                    borderRadius: '9px',
                    background: 'var(--cs-well-bg)',
                    border: '1px solid var(--cs-border)',
                  }}
                >
                  <input
                    type="text"
                    value={newComboName}
                    onChange={(e) => setNewComboName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleSaveNewCombo();
                    }}
                    placeholder={`Tên nhóm (${keyAllowedVoices.length} giọng${selectedExtraEmotionCount > 0 ? ` + ${selectedExtraEmotionCount} cảm xúc` : ''})...`}
                    className="control-input"
                    style={{ flex: '1 1 180px', minHeight: '34px', fontSize: '0.78rem' }}
                  />
                  <button
                    type="button"
                    onClick={handleSaveNewCombo}
                    disabled={savingCombo || !newComboName.trim() || keyAllowedVoices.length === 0}
                    className="btn-secondary"
                    style={{ minHeight: '34px', fontSize: '0.76rem' }}
                  >
                    {savingCombo ? <Loader2 size={13} className="loader" /> : <Save size={13} />}
                    <span>Lưu nhóm</span>
                  </button>
                </div>
              )}

              {/* Thanh tìm kiếm + Tab lọc thông minh theo nhóm và Đa cảm xúc */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.42rem' }}>
                <div style={{ position: 'relative' }}>
                  <Search
                    size={13}
                    style={{
                      position: 'absolute',
                      left: '0.7rem',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      color: 'var(--cs-text-subtle)',
                      pointerEvents: 'none',
                    }}
                  />
                  <input
                    type="text"
                    value={voiceSearch}
                    onChange={(e) => setVoiceSearch(e.target.value)}
                    placeholder="Tìm tên nhân vật hoặc sắc thái cảm xúc (VD: Ngọc Hoa, Nhẹ nhàng...)"
                    className="control-input"
                    style={{
                      minHeight: '35px',
                      fontSize: '0.78rem',
                      paddingLeft: '2rem',
                      paddingRight: voiceSearch ? '2rem' : '0.75rem',
                    }}
                  />
                  {voiceSearch && (
                    <button
                      type="button"
                      onClick={() => setVoiceSearch('')}
                      style={{
                        position: 'absolute',
                        right: '0.5rem',
                        top: '50%',
                        transform: 'translateY(-50%)',
                        background: 'transparent',
                        border: 'none',
                        color: 'var(--cs-text-subtle)',
                        cursor: 'pointer',
                        display: 'flex',
                      }}
                      aria-label="Xóa tìm kiếm giọng"
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.28rem', alignItems: 'center' }}>
                  {[
                    { id: 'all', label: `Tất cả (${allVoices.length})` },
                    { id: 'selected', label: `Đã chọn (${keyAllowedVoices.length})` },
                    ...(multiEmotionVoices.length > 0
                      ? [{ id: 'multi_emotion', label: `Đa cảm xúc (${multiEmotionVoices.length})`, accent: true }]
                      : []),
                    ...(royaltyFreeVoices.length > 0
                      ? [{ id: 'royalty_free', label: `Miễn BQ (${royaltyFreeVoices.length})` }]
                      : []),
                    ...availableCategoryTabs.map((cat) => ({
                      id: cat.id,
                      label: `${cat.label} (${allVoices.filter((v) => (voiceCatalogDetails?.[v]?.category || '') === cat.id).length})`,
                    })),
                  ].map((tab) => {
                    const active = voiceGroupFilter === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setVoiceGroupFilter(tab.id)}
                        className="tag-pill"
                        style={{
                          fontSize: '0.7rem',
                          padding: '0.16rem 0.5rem',
                          background: active
                            ? 'var(--cs-primary-soft)'
                            : tab.accent
                              ? 'var(--cs-success-surface)'
                              : 'var(--cs-well-bg)',
                          borderColor: active
                            ? 'var(--cs-primary)'
                            : tab.accent
                              ? 'color-mix(in srgb, var(--cs-success) 40%, var(--cs-border))'
                              : 'var(--cs-border)',
                          color: active
                            ? 'var(--cs-primary-ink)'
                            : tab.accent
                              ? 'var(--cs-success)'
                              : 'var(--cs-text-muted)',
                          fontWeight: active || tab.accent ? 700 : 500,
                        }}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>

                {(voiceGroupFilter !== 'all' || voiceSearch.trim()) && filteredVoices.length > 0 && (
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '0.4rem',
                      flexWrap: 'wrap',
                      fontSize: '0.72rem',
                      color: 'var(--cs-text-muted)',
                      padding: '0.25rem 0.45rem',
                      borderRadius: '8px',
                      background: 'var(--cs-well-bg)',
                    }}
                  >
                    <span>Đang hiển thị {filteredVoices.length} nhân vật theo bộ lọc</span>
                    <div style={{ display: 'flex', gap: '0.3rem' }}>
                      <button
                        type="button"
                        onClick={() => handleBatchToggleFilteredVoices(true)}
                        className="tag-pill"
                        style={{ fontSize: '0.69rem', padding: '0.12rem 0.45rem', color: 'var(--cs-primary-ink)' }}
                      >
                        + Chọn nhóm này (Chỉ gốc)
                      </button>
                      <button
                        type="button"
                        onClick={() => handleBatchToggleFilteredVoices(false)}
                        className="tag-pill"
                        style={{ fontSize: '0.69rem', padding: '0.12rem 0.45rem' }}
                      >
                        Bỏ nhóm này
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {keyAllowedVoices.length === 0 && (
                <div
                  style={{
                    padding: '0.45rem 0.65rem',
                    borderRadius: '8px',
                    background: 'var(--cs-warning-surface)',
                    border: '1px solid color-mix(in srgb, var(--cs-warning) 40%, var(--cs-border))',
                    fontSize: '0.74rem',
                    color: 'var(--cs-warning)',
                  }}
                >
                  Chưa chọn giọng mẫu nào — khách nhập Key sẽ chỉ dùng được giọng tự tải lên máy.
                </div>
              )}

              {prodPackages && Array.isArray(prodPackages.missing_voices) && prodPackages.missing_voices.length > 0 && (
                <div
                  style={{
                    padding: '0.45rem 0.65rem',
                    borderRadius: '8px',
                    background: 'var(--cs-primary-soft)',
                    border: '1px solid color-mix(in srgb, var(--cs-primary) 38%, var(--cs-border))',
                    fontSize: '0.73rem',
                    color: 'var(--cs-primary-ink)',
                  }}
                >
                  Có {prodPackages.missing_voices.length} giọng mới chưa đóng gói — hệ thống sẽ tự cập nhật lại gói production/ khi bạn bấm Tạo mã.
                </div>
              )}

              {/* LƯỚI THẺ NHÂN VẬT 2 CỘT + KHAY TÍCH CHỌN TỪNG SẮC THÁI CẢM XÚC */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))',
                  gap: '0.42rem',
                  maxHeight: '390px',
                  overflowY: 'auto',
                  padding: '0.55rem',
                  borderRadius: '11px',
                  background: 'var(--cs-well-bg)',
                  border: '1px solid var(--cs-border)',
                }}
              >
                {filteredVoices.length === 0 ? (
                  <div
                    style={{
                      gridColumn: '1 / -1',
                      padding: '1.1rem 0.8rem',
                      textAlign: 'center',
                      fontSize: '0.77rem',
                      color: 'var(--cs-text-muted)',
                    }}
                  >
                    Không có nhân vật nào khớp bộ lọc hiện tại.
                  </div>
                ) : (
                  filteredVoices.map((vName) => {
                    const picked = keyAllowedVoices.includes(vName);
                    const emoItems = getVoiceEmotionItems(vName);
                    const hasMultiEmotions = emoItems.length > 1;
                    const pickedEmos = getSelectedEmotionsForVoice(vName);
                    const baseEk = getBaseEmotionForVoice(vName);
                    const pickedExtraCount = pickedEmos.filter((ek) => ek !== baseEk).length;
                    const isRf = royaltyFreeVoices.includes(vName);
                    const catCode = voiceCatalogDetails?.[vName]?.category || '';
                    const catLabel = categoryLabelById[catCode] || '';
                    const allEmosUnlocked = picked && pickedEmos.length === emoItems.length;

                    return (
                      <div
                        key={vName}
                        style={{
                          gridColumn: hasMultiEmotions ? '1 / -1' : undefined,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '0.42rem',
                          padding: '0.46rem 0.6rem',
                          borderRadius: '10px',
                          background: picked ? 'var(--cs-card-bg)' : 'color-mix(in srgb, var(--cs-card-bg) 55%, transparent)',
                          border: `1px solid ${
                            picked
                              ? pickedExtraCount > 0
                                ? 'color-mix(in srgb, var(--cs-success) 58%, var(--cs-border))'
                                : 'color-mix(in srgb, var(--cs-primary) 55%, var(--cs-border))'
                              : 'var(--cs-border)'
                          }`,
                          transition: 'border-color 140ms ease, background 140ms ease',
                          minWidth: 0,
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '0.45rem',
                            minWidth: 0,
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => toggleKeyAllowedVoice(vName)}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '0.45rem',
                              background: 'transparent',
                              border: 'none',
                              padding: 0,
                              cursor: 'pointer',
                              textAlign: 'left',
                              flex: 1,
                              minWidth: 0,
                              color: picked ? 'var(--cs-text)' : 'var(--cs-text-muted)',
                            }}
                            title={
                              hasMultiEmotions
                                ? `Tích "${vName}" sẽ chỉ mở giọng gốc Bình thường. Hãy tích thêm từng cảm xúc phụ bên dưới nếu muốn cấp kèm Key.`
                                : `Bật / tắt quyền sử dụng giọng "${vName}"`
                            }
                          >
                            <span
                              style={{
                                width: '17px',
                                height: '17px',
                                borderRadius: '5px',
                                flexShrink: 0,
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                background: picked
                                  ? pickedExtraCount > 0
                                    ? 'var(--cs-success)'
                                    : 'var(--cs-primary)'
                                  : 'var(--cs-well-bg)',
                                border: `1px solid ${
                                  picked
                                    ? pickedExtraCount > 0
                                      ? 'var(--cs-success)'
                                      : 'var(--cs-primary)'
                                    : 'var(--cs-border-control)'
                                }`,
                                color: '#fff',
                              }}
                            >
                              {picked && <Check size={11} strokeWidth={3} />}
                            </span>
                            <span
                              style={{
                                fontSize: '0.77rem',
                                fontWeight: picked ? 700 : 550,
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {vName}
                            </span>
                          </button>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.28rem', flexShrink: 0 }}>
                            {isRf && !hasMultiEmotions && (
                              <span
                                style={{
                                  fontSize: '0.64rem',
                                  padding: '0.08rem 0.36rem',
                                  borderRadius: '999px',
                                  background: 'var(--cs-well-bg)',
                                  color: 'var(--cs-text-subtle)',
                                  fontWeight: 600,
                                }}
                              >
                                Miễn BQ
                              </span>
                            )}
                            {!isRf && catLabel && !hasMultiEmotions && (
                              <span
                                style={{
                                  fontSize: '0.64rem',
                                  padding: '0.08rem 0.36rem',
                                  borderRadius: '999px',
                                  background: 'var(--cs-well-bg)',
                                  color: 'var(--cs-text-subtle)',
                                }}
                              >
                                {catLabel}
                              </span>
                            )}
                            {hasMultiEmotions && (
                              <>
                                <span
                                  style={{
                                    fontSize: '0.68rem',
                                    padding: '0.1rem 0.44rem',
                                    borderRadius: '999px',
                                    fontWeight: 700,
                                    background: !picked
                                      ? 'var(--cs-well-bg)'
                                      : pickedExtraCount > 0
                                        ? 'var(--cs-success-surface)'
                                        : 'var(--cs-primary-soft)',
                                    color: !picked
                                      ? 'var(--cs-text-muted)'
                                      : pickedExtraCount > 0
                                        ? 'var(--cs-success)'
                                        : 'var(--cs-primary-ink)',
                                  }}
                                >
                                  {picked
                                    ? `${pickedEmos.length}/${emoItems.length} sắc thái`
                                    : `${emoItems.length} sắc thái`}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setAllEmotionsOnSingleVoice(vName, !allEmosUnlocked)}
                                  className="tag-pill"
                                  style={{
                                    fontSize: '0.67rem',
                                    padding: '0.1rem 0.42rem',
                                    color: allEmosUnlocked ? 'var(--cs-text-muted)' : 'var(--cs-primary-ink)',
                                  }}
                                  title={
                                    allEmosUnlocked
                                      ? 'Thu về chỉ mở giọng gốc Bình thường'
                                      : `Mở toàn bộ ${emoItems.length} sắc thái của ${vName}`
                                  }
                                >
                                  {allEmosUnlocked ? 'Chỉ gốc' : 'Mở đủ sắc thái'}
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        {hasMultiEmotions && (
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              flexWrap: 'wrap',
                              gap: '0.32rem',
                              paddingTop: '0.34rem',
                              borderTop: '1px dashed var(--cs-border)',
                            }}
                          >
                            <span style={{ fontSize: '0.69rem', color: 'var(--cs-text-subtle)', marginRight: '0.1rem' }}>
                              Sắc thái cấp kèm Key:
                            </span>
                            {emoItems.map((em) => {
                              const emoChecked = picked && pickedEmos.includes(em.id);
                              return (
                                <button
                                  key={em.id}
                                  type="button"
                                  onClick={() => toggleSingleVoiceEmotion(vName, em.id)}
                                  className="tag-pill"
                                  style={{
                                    fontSize: '0.71rem',
                                    padding: '0.15rem 0.5rem',
                                    background: emoChecked
                                      ? em.is_base
                                        ? 'var(--cs-primary-soft)'
                                        : 'var(--cs-success-surface)'
                                      : 'var(--cs-well-bg)',
                                    borderColor: emoChecked
                                      ? em.is_base
                                        ? 'var(--cs-primary)'
                                        : 'color-mix(in srgb, var(--cs-success) 52%, var(--cs-border))'
                                      : 'var(--cs-border)',
                                    color: emoChecked
                                      ? em.is_base
                                        ? 'var(--cs-primary-ink)'
                                        : 'var(--cs-success)'
                                      : 'var(--cs-text-muted)',
                                    fontWeight: emoChecked ? 700 : 500,
                                  }}
                                >
                                  <span>{emoChecked ? '✓' : '+'}</span>
                                  <span>
                                    {em.label}
                                    {em.is_base ? ' (Gốc)' : ''}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================
          TAB 2: SỔ KHÁCH HÀNG & DOANH THU
          ======================================================================== */}
      {activeTab === 'customers' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem', minWidth: 0 }}>
          {/* 4 Ô CHỈ SỐ TỔNG QUAN CHI TIẾT */}
          <div className="cs-auto-fit-cards" style={{ gap: '0.6rem' }}>
            <div className="studio-card" style={{ padding: '0.75rem 0.95rem' }}>
              <span style={{ fontSize: '0.72rem', color: 'var(--cs-text-muted)', display: 'block' }}>
                Doanh thu hôm nay ({summary.current_day_label || ''})
              </span>
              <strong className="mono" style={{ fontSize: '1.06rem', color: 'var(--cs-success)', display: 'block' }}>
                {formatVnd(summary.today_revenue_vnd || 0)}
              </strong>
              <span style={{ fontSize: '0.7rem', color: 'var(--cs-text-subtle)' }}>
                {summary.today_orders_count || 0} đơn phát sinh hôm nay
              </span>
            </div>

            <div className="studio-card" style={{ padding: '0.75rem 0.95rem' }}>
              <span style={{ fontSize: '0.72rem', color: 'var(--cs-text-muted)', display: 'block' }}>
                Doanh thu tháng {summary.current_month_label || ''}
              </span>
              <strong className="mono" style={{ fontSize: '1.06rem', color: 'var(--cs-success)', display: 'block' }}>
                {formatVnd(summary.month_revenue_vnd || 0)}
              </strong>
              <span style={{ fontSize: '0.7rem', color: 'var(--cs-text-subtle)' }}>
                {summary.month_orders_count || 0} đơn trả phí trong tháng
              </span>
            </div>

            <div className="studio-card" style={{ padding: '0.75rem 0.95rem' }}>
              <span style={{ fontSize: '0.72rem', color: 'var(--cs-text-muted)', display: 'block' }}>
                Tổng tích lũy ({summary.paid_orders_count || 0} đơn)
              </span>
              <strong className="mono" style={{ fontSize: '1.06rem', color: 'var(--cs-primary-ink)', display: 'block' }}>
                {formatVnd(summary.total_revenue_vnd || 0)}
              </strong>
              <span className="mono" style={{ fontSize: '0.69rem', color: 'var(--cs-text-subtle)' }}>
                App: {formatVnd(summary.app_revenue_vnd || 0)} • Web: {formatVnd(summary.web_revenue_vnd || 0)}
              </span>
            </div>

            <div className="studio-card" style={{ padding: '0.75rem 0.95rem' }}>
              <span style={{ fontSize: '0.72rem', color: 'var(--cs-text-muted)', display: 'block' }}>
                Cơ cấu thiết bị &amp; Gia hạn
              </span>
              <strong className="mono" style={{ fontSize: '1.04rem', color: summary.expiring_soon > 0 ? 'var(--cs-warning)' : 'var(--cs-text)', display: 'block' }}>
                {summary.active || 0}/{summary.total || 0} hoạt động
              </strong>
              <span style={{ fontSize: '0.7rem', color: 'var(--cs-text-subtle)' }}>
                {summary.app_customers_count || 0} App • {summary.web_customers_count || 0} Web • {summary.expiring_soon || 0} sắp hết
              </span>
            </div>
          </div>

          <div className="studio-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.72rem', minWidth: 0 }}>
            {/* Thanh tìm kiếm & Lọc trạng thái */}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '0.6rem',
              }}
            >
              <div style={{ position: 'relative', flex: '1 1 280px', maxWidth: '420px' }}>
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
                  placeholder="Tìm theo tên khách, SĐT, mã máy HWID hoặc ghi chú..."
                  className="control-input"
                  style={{ minHeight: '36px', fontSize: '0.8rem', paddingLeft: '2.1rem' }}
                />
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                {[
                  ['all', `Tất cả (${summary.total || 0})`],
                  ['active', `Còn hạn (${summary.active || 0})`],
                  ['expiring_soon', `Sắp hết hạn (${summary.expiring_soon || 0})`],
                  ['expired', `Đã hết hạn (${summary.expired || 0})`],
                ].map(([fKey, fLabel]) => (
                  <button
                    key={fKey}
                    type="button"
                    onClick={() => setCrmFilter(fKey)}
                    className="tag-pill"
                    style={{
                      fontSize: '0.73rem',
                      background: crmFilter === fKey ? 'var(--cs-primary-soft)' : 'var(--cs-well-bg)',
                      borderColor: crmFilter === fKey ? 'var(--cs-primary)' : 'var(--cs-border)',
                      color: crmFilter === fKey ? 'var(--cs-primary-ink)' : 'var(--cs-text-muted)',
                      fontWeight: crmFilter === fKey ? 700 : 500,
                    }}
                  >
                    {fLabel}
                  </button>
                ))}

                {summary.total > 0 && (
                  <a
                    href={buildApiUrl('/api/seller/customers/export-csv')}
                    className="btn-secondary"
                    style={{ minHeight: '34px', padding: '0 0.72rem', fontSize: '0.75rem' }}
                    title="Xuất danh sách khách hàng ra file CSV mở bằng Excel"
                  >
                    <Download size={13} />
                    <span>Xuất CSV</span>
                  </a>
                )}
              </div>
            </div>

            {crmErr && <div className="license-alert-error">{crmErr}</div>}

            {summary.total === 0 ? (
              <div
                style={{
                  padding: '1.1rem',
                  borderRadius: '10px',
                  background: 'var(--cs-well-bg)',
                  border: '1px dashed var(--cs-border-control)',
                  fontSize: '0.8rem',
                  color: 'var(--cs-text-muted)',
                  textAlign: 'center',
                }}
              >
                Chưa có bản ghi khách hàng. Khi bạn tạo mã kích hoạt ở tab <strong>Cấp & Gia hạn Key</strong>, hồ sơ khách sẽ tự lưu tại đây (chỉ nằm riêng trên máy bạn).
              </div>
            ) : filteredCustomers.length === 0 ? (
              <div style={{ fontSize: '0.8rem', color: 'var(--cs-text-muted)', padding: '0.6rem 0' }}>
                Không tìm thấy khách hàng khớp điều kiện lọc.
              </div>
            ) : (
              <div className="cs-scroll-stack" style={{ gap: '0.52rem', maxHeight: '560px' }}>
                {filteredCustomers.map((cust) => {
                  const stColor =
                    cust.status === 'expired'
                      ? 'var(--cs-error)'
                      : cust.status === 'expiring_soon'
                        ? 'var(--cs-warning)'
                        : 'var(--cs-success)';
                  const editionShort = cust.scope === 'lan_server' ? 'Web LAN' : 'App 1 Máy';
                  const tierShort = cust.tier === 'basic' ? 'Cơ bản' : 'Đầy đủ';

                  return (
                    <div
                      key={cust.id}
                      style={{
                        flexShrink: 0,
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '0.65rem',
                        padding: '0.72rem 0.9rem',
                        borderRadius: '11px',
                        background: 'var(--cs-well-bg)',
                        border: '1px solid var(--cs-border)',
                      }}
                    >
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.24rem', minWidth: 0, flex: '1 1 300px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                          <strong style={{ fontSize: '0.88rem', color: 'var(--cs-text)' }}>
                            {cust.customer_name}
                          </strong>
                          {cust.customer_contact && (
                            <span style={{ fontSize: '0.77rem', color: 'var(--cs-primary-ink)', fontWeight: 600 }}>
                              {cust.customer_contact}
                            </span>
                          )}
                          <span
                            className="readonly-badge"
                            style={{ textTransform: 'none', color: stColor, fontSize: '0.7rem' }}
                          >
                            {cust.status_label}
                          </span>
                        </div>

                        <div
                          style={{
                            fontSize: '0.75rem',
                            color: 'var(--cs-text-muted)',
                            display: 'flex',
                            flexWrap: 'wrap',
                            gap: '0.6rem',
                            alignItems: 'center',
                          }}
                        >
                          <span className="mono">{cust.hwid}</span>
                          <span>• {editionShort}</span>
                          <span>
                            • {normalizePlanDisplayName(cust)} ({tierShort} • {cust.voice_count} giọng)
                          </span>
                          <span>• Hạn: {cust.expires_date_vn}</span>
                          <span className="mono" style={{ color: 'var(--cs-success)', fontWeight: 600 }}>
                            • {formatVnd(cust.price_vnd || 0)}
                            {cust.cumulative_revenue_vnd > (cust.price_vnd || 0)
                              ? ` (Tổng ${formatVnd(cust.cumulative_revenue_vnd)})`
                              : ''}
                          </span>
                          {(cust.hwid_transfer_count || 0) > 0 && (
                            <span
                              style={{ color: 'var(--cs-warning)', fontWeight: 600 }}
                              title={(cust.transfer_history || [])
                                .map((h) => `${h.transferred_at_vn}: ${h.old_hwid} -> ${h.new_hwid} (${h.reason})`)
                                .join('\n')}
                            >
                              • Đổi máy {cust.hwid_transfer_count} lần
                            </span>
                          )}
                        </div>

                        {cust.customer_note && (
                          <span style={{ fontSize: '0.73rem', color: 'var(--cs-text-subtle)' }}>
                            Ghi chú: {cust.customer_note}
                          </span>
                        )}
                      </div>

                      {/* Cụm nút thao tác gọn rõ */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          onClick={() => handlePrefillCustomerForRenewal(cust)}
                          className="btn-secondary"
                          style={{
                            minHeight: '31px',
                            padding: '0 0.6rem',
                            fontSize: '0.73rem',
                            borderColor: 'var(--cs-primary)',
                            color: 'var(--cs-primary-ink)',
                          }}
                        >
                          <RefreshCw size={11} />
                          <span>Gia hạn</span>
                        </button>

                        {cust.license_key && (
                          <>
                            <button
                              type="button"
                              onClick={() => setCertificateRecord(cust)}
                              className="btn-secondary"
                              style={{ minHeight: '31px', padding: '0 0.56rem', fontSize: '0.73rem' }}
                              title="Xem trước & tải Giấy chứng nhận bản quyền"
                            >
                              <Award size={12} />
                              <span>Chứng nhận</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleCopyZaloHandover(cust, false)}
                              className="btn-secondary"
                              style={{ minHeight: '31px', padding: '0 0.54rem', fontSize: '0.73rem' }}
                              title="Chép tin nhắn bàn giao Zalo"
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
                              onClick={() => handleCopyCustomerRowKey(cust)}
                              className="btn-secondary"
                              style={{ minHeight: '31px', padding: '0 0.52rem', fontSize: '0.73rem' }}
                              title="Chép lại mã Key"
                            >
                              {copiedRowId === cust.id ? (
                                <Check size={11} style={{ color: 'var(--cs-success)' }} />
                              ) : (
                                <Copy size={11} />
                              )}
                              <span>{copiedRowId === cust.id ? 'Đã chép' : 'Key'}</span>
                            </button>
                          </>
                        )}

                        {(cust.status === 'expiring_soon' || cust.status === 'expired') && (
                          <button
                            type="button"
                            onClick={() => handleCopyZaloReminder(cust)}
                            className="btn-secondary"
                            style={{
                              minHeight: '31px',
                              padding: '0 0.54rem',
                              fontSize: '0.73rem',
                              borderColor: 'var(--cs-warning)',
                              color: 'var(--cs-warning)',
                            }}
                          >
                            {copiedRemindId === cust.id ? <Check size={11} /> : <BellRing size={11} />}
                            <span>{copiedRemindId === cust.id ? 'Đã chép' : 'Nhắc hạn'}</span>
                          </button>
                        )}

                        {cust.status !== 'expired' && (
                          <button
                            type="button"
                            onClick={() => {
                              setTransferringCustomerId(transferringCustomerId === cust.id ? '' : cust.id);
                              setTransferNewHwid('');
                            }}
                            className="btn-secondary"
                            style={{ minHeight: '31px', padding: '0 0.5rem', fontSize: '0.73rem' }}
                            title="Chuyển Key sang thiết bị mới"
                          >
                            <ArrowLeftRight size={11} />
                            <span>Đổi máy</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            if (editingProfileCustId === cust.id) {
                              setEditingProfileCustId('');
                            } else {
                              setEditingProfileCustId(cust.id);
                              setEditCustName(cust.customer_name || '');
                              setEditCustContact(cust.customer_contact || '');
                              setEditCustNote(cust.customer_note || '');
                            }
                          }}
                          className="btn-secondary"
                          style={{ minHeight: '31px', padding: '0 0.48rem', fontSize: '0.73rem' }}
                          title="Sửa trực tiếp Tên khách, SĐT/Zalo hoặc Ghi chú"
                        >
                          <Pencil size={11} />
                          <span>Sửa</span>
                        </button>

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
                          style={{ minHeight: '31px', padding: '0 0.45rem', fontSize: '0.73rem' }}
                          title="Sửa giá thu đơn hàng"
                        >
                          <DollarSign size={12} />
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDeleteCustomerRecord(cust.id)}
                          className="btn-secondary"
                          style={{
                            minHeight: '31px',
                            padding: '0 0.45rem',
                            color: 'var(--cs-error)',
                            borderColor: 'color-mix(in srgb, var(--cs-error) 35%, var(--cs-border))',
                          }}
                          title="Xóa bản ghi"
                          aria-label="Xóa khách hàng"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>

                      {editingProfileCustId === cust.id && (
                        <div
                          style={{
                            width: '100%',
                            marginTop: '0.2rem',
                            padding: '0.52rem 0.68rem',
                            borderRadius: '9px',
                            background: 'var(--cs-card-bg)',
                            border: '1px solid var(--cs-border)',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.45rem',
                            flexWrap: 'wrap',
                          }}
                        >
                          <input
                            type="text"
                            value={editCustName}
                            onChange={(e) => setEditCustName(e.target.value)}
                            placeholder="Tên khách hàng / Đơn vị..."
                            className="control-input"
                            style={{ flex: '1.2 1 170px', minHeight: '33px', fontSize: '0.77rem' }}
                          />
                          <input
                            type="text"
                            data-no-vn-ime="true"
                            value={editCustContact}
                            onChange={(e) => setEditCustContact(e.target.value)}
                            placeholder="SĐT / Zalo..."
                            className="control-input"
                            style={{ flex: '0.9 1 130px', minHeight: '33px', fontSize: '0.77rem' }}
                          />
                          <input
                            type="text"
                            value={editCustNote}
                            onChange={(e) => setEditCustNote(e.target.value)}
                            placeholder="Ghi chú đơn hàng..."
                            className="control-input"
                            style={{ flex: '1.3 1 180px', minHeight: '33px', fontSize: '0.77rem' }}
                          />
                          <button
                            type="button"
                            onClick={() => handleSaveCustomerProfile(cust.id)}
                            disabled={savingCustProfile}
                            className="btn-generate"
                            style={{ width: 'auto', minHeight: '33px', padding: '0 0.8rem', fontSize: '0.75rem' }}
                          >
                            {savingCustProfile ? <Loader2 size={12} className="loader" /> : <Check size={12} />}
                            <span>Lưu hồ sơ</span>
                          </button>
                        </div>
                      )}

                      {editingPriceCustId === cust.id && (
                        <div
                          style={{
                            width: '100%',
                            marginTop: '0.2rem',
                            padding: '0.45rem 0.65rem',
                            borderRadius: '9px',
                            background: 'var(--cs-card-bg)',
                            border: '1px solid var(--cs-border)',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.45rem',
                            flexWrap: 'wrap',
                          }}
                        >
                          <span style={{ fontSize: '0.74rem', color: 'var(--cs-text-muted)' }}>
                            Giá thực thu (VNĐ):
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
                            <span>Lưu</span>
                          </button>
                        </div>
                      )}

                      {transferringCustomerId === cust.id && (
                        <div
                          style={{
                            width: '100%',
                            marginTop: '0.2rem',
                            padding: '0.5rem 0.68rem',
                            borderRadius: '9px',
                            background: 'var(--cs-card-bg)',
                            border: '1px solid var(--cs-border)',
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
                            placeholder="Mã máy HWID mới (VD: CS-9F1A-22C3-88B0)..."
                            className="control-input mono"
                            style={{ flex: '1.4 1 200px', minHeight: '34px', fontSize: '0.77rem' }}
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
                            <span>Cấp Key máy mới</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================
          TAB 3: XUẤT BỘ CÀI & LIÊN HỆ
          ======================================================================== */}
      {activeTab === 'packages' && (
        <div className="studio-grid">
          {/* CỘT TRÁI: ĐÓNG GÓI BỘ CÀI THƯƠNG MẠI */}
          <div className="studio-left-panel">
            <div className="studio-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <div className="section-header" style={{ marginBottom: 0 }}>
                <div className="section-title">
                  <PackageCheck size={16} style={{ color: 'var(--cs-primary-ink)' }} />
                  <span>Đóng gói bộ cài thương mại (.ZIP)</span>
                </div>
                <span className="readonly-badge">{allVoices.length} giọng mẫu</span>
              </div>

              <p style={{ fontSize: '0.78rem', color: 'var(--cs-text-muted)', lineHeight: 1.5 }}>
                Toàn bộ {allVoices.length} giọng mẫu được nhúng mã hóa trực tiếp vào file thực thi <code>.EXE</code> (không chứa mã nguồn hay file âm thanh rời). Khách cài 1 lần, danh sách giọng sử dụng được mở theo từng mã Key.
              </p>

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '0.65rem',
                  padding: '0.72rem 0.9rem',
                  borderRadius: '11px',
                  background: 'var(--cs-primary-soft)',
                  border: '1px solid color-mix(in srgb, var(--cs-primary) 38%, var(--cs-border))',
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.14rem' }}>
                  <span style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--cs-primary-ink)' }}>
                    Đồng bộ thư mục <code>production/</code> trên ổ cứng
                  </span>
                  <span style={{ fontSize: '0.74rem', color: 'var(--cs-text-muted)' }}>
                    Cập nhật cả <code>ChaoStudioApplication.zip</code> & <code>ChaoStudioWebsite.zip</code>
                  </span>
                </div>

                <button
                  type="button"
                  onClick={handleBuildBothToProductionFolder}
                  disabled={Boolean(exportingMode)}
                  className="btn-generate"
                  style={{ width: 'auto', minHeight: '38px', padding: '0 1rem', fontSize: '0.8rem' }}
                >
                  {exportingMode === 'both' ? <Loader2 size={15} className="loader" /> : <FolderCheck size={15} />}
                  <span>{exportingMode === 'both' ? 'Đang đóng gói...' : 'Cập nhật cả 2 gói'}</span>
                </button>
              </div>

              <div className="cs-auto-fit-cards">
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: '0.6rem',
                    padding: '0.82rem 0.9rem',
                    borderRadius: '12px',
                    background: 'var(--cs-well-bg)',
                    border: '1px solid var(--cs-border)',
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.42rem', fontWeight: 700, fontSize: '0.86rem' }}>
                      <Monitor size={15} style={{ color: 'var(--cs-primary-ink)' }} />
                      <span>Bản Ứng dụng 1 Máy</span>
                    </div>
                    <p style={{ fontSize: '0.74rem', color: 'var(--cs-text-muted)', lineHeight: 1.48, marginTop: '0.26rem' }}>
                      Gồm <code>ChaoStudio.exe</code> & <code>README.md</code>. Cài đặt tự động lần đầu, khóa cố định 1 thiết bị.
                    </p>
                    {prodPackages?.desktop?.exists && (
                      <p style={{ fontSize: '0.72rem', color: 'var(--cs-success)', fontWeight: 600, marginTop: '0.28rem' }}>
                        Đã sẵn sàng: {prodPackages.desktop.size_kb} KB ({prodPackages.desktop.embedded_voice_count ?? allVoices.length} giọng)
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => handleExportPackageByMode('desktop')}
                    disabled={Boolean(exportingMode)}
                    className="btn-secondary"
                    style={{ width: '100%', borderColor: 'var(--cs-primary)', color: 'var(--cs-primary-ink)' }}
                  >
                    {exportingMode === 'desktop' ? <Loader2 size={14} className="loader" /> : <Download size={14} />}
                    <span>{exportingMode === 'desktop' ? 'Đang xuất...' : 'Tải Bản App (.ZIP)'}</span>
                  </button>
                </div>

                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: '0.6rem',
                    padding: '0.82rem 0.9rem',
                    borderRadius: '12px',
                    background: 'var(--cs-well-bg)',
                    border: '1px solid var(--cs-border)',
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.42rem', fontWeight: 700, fontSize: '0.86rem' }}>
                      <Globe size={15} style={{ color: 'var(--cs-primary-ink)' }} />
                      <span>Bản Web Mạng LAN & Bot API</span>
                    </div>
                    <p style={{ fontSize: '0.74rem', color: 'var(--cs-text-muted)', lineHeight: 1.48, marginTop: '0.26rem' }}>
                      Gồm <code>ChaoStudio_WebLAN.exe</code> (chạy khay hệ thống 24/7) + <code>API_INTEGRATION.md</code>.
                    </p>
                    {prodPackages?.web_lan?.exists && (
                      <p style={{ fontSize: '0.72rem', color: 'var(--cs-success)', fontWeight: 600, marginTop: '0.28rem' }}>
                        Đã sẵn sàng: {prodPackages.web_lan.size_kb} KB ({prodPackages.web_lan.embedded_voice_count ?? allVoices.length} giọng)
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => handleExportPackageByMode('web_lan')}
                    disabled={Boolean(exportingMode)}
                    className="btn-secondary"
                    style={{ width: '100%', borderColor: 'var(--cs-primary)', color: 'var(--cs-primary-ink)' }}
                  >
                    {exportingMode === 'web_lan' ? <Loader2 size={14} className="loader" /> : <Download size={14} />}
                    <span>{exportingMode === 'web_lan' ? 'Đang xuất...' : 'Tải Bản Web LAN (.ZIP)'}</span>
                  </button>
                </div>
              </div>

              {exportMsg && (
                <div style={{ fontSize: '0.78rem', color: 'var(--cs-success)', fontWeight: 600 }}>
                  {exportMsg}
                </div>
              )}
              {exportErr && <div className="license-alert-error">{exportErr}</div>}
            </div>

            {/* KHỐI SAO LƯU & KHÔI PHỤC TOÀN BỘ DỮ LIỆU QUẢN TRỊ */}
            <div className="studio-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.68rem' }}>
              <div className="section-header" style={{ marginBottom: 0 }}>
                <div className="section-title">
                  <Archive size={16} style={{ color: 'var(--cs-primary-ink)' }} />
                  <span>Sao lưu &amp; Khôi phục dữ liệu Quản trị</span>
                </div>
              </div>

              <p style={{ fontSize: '0.77rem', color: 'var(--cs-text-muted)', lineHeight: 1.48 }}>
                Đóng gói toàn bộ Sổ khách hàng ({summary.total || 0} hồ sơ), Nhóm giọng tự lưu, Bảng giá mặc định và Thông tin liên hệ ra 1 tệp <code>.JSON</code> an toàn để dự phòng khi cài lại máy.
              </p>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <a
                  href={buildApiUrl('/api/seller/backup/export')}
                  className="btn-secondary"
                  style={{ borderColor: 'var(--cs-primary)', color: 'var(--cs-primary-ink)' }}
                >
                  <Download size={14} />
                  <span>Tải file Sao lưu (.JSON)</span>
                </a>

                <button
                  type="button"
                  disabled={restoringBackup}
                  onClick={() => backupFileInputRef.current?.click()}
                  className="btn-secondary"
                >
                  {restoringBackup ? <Loader2 size={14} className="loader" /> : <Upload size={14} />}
                  <span>{restoringBackup ? 'Đang khôi phục...' : 'Khôi phục từ file Sao lưu'}</span>
                </button>

                <input
                  ref={backupFileInputRef}
                  type="file"
                  accept=".json,application/json"
                  style={{ display: 'none' }}
                  onChange={handleRestoreSellerBackupFile}
                />
              </div>

              {backupMsg && (
                <div style={{ fontSize: '0.76rem', color: 'var(--cs-success)', fontWeight: 600 }}>
                  {backupMsg}
                </div>
              )}
              {backupErr && <div className="license-alert-error">{backupErr}</div>}
            </div>
          </div>

          {/* CỘT PHẢI: THÔNG TIN NHÀ PHÁT HÀNH & BẢNG GIÁ MẶC ĐỊNH */}
          <div className="studio-right-panel">
            <div className="studio-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.72rem' }}>
              <div className="section-header" style={{ marginBottom: 0 }}>
                <div className="section-title">
                  <Headset size={16} style={{ color: 'var(--cs-primary-ink)' }} />
                  <span>Thông tin Nhà phát hành & Hỗ trợ</span>
                </div>
                {contactSaved && (
                  <span className="readonly-badge" style={{ textTransform: 'none', color: 'var(--cs-success)' }}>
                    <Check size={11} />
                    <span>Đã lưu</span>
                  </span>
                )}
              </div>

              <p style={{ fontSize: '0.77rem', color: 'var(--cs-text-muted)', lineHeight: 1.48 }}>
                Hiển thị trên màn hình nhập Key của khách, Giấy chứng nhận quyền sử dụng và mẫu tin nhắn bàn giao Zalo.
              </p>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                <div>
                  <label className="field-label">Tên người cấp / Đơn vị phát hành</label>
                  <input
                    type="text"
                    placeholder="Đỗ Văn Khoa / ChaoStudio"
                    value={adminName}
                    onChange={(e) => setAdminName(e.target.value)}
                    className="control-input"
                  />
                </div>

                <div className="responsive-2col" style={{ gap: '0.65rem' }}>
                  <div>
                    <label className="field-label">Số điện thoại / Zalo</label>
                    <input
                      type="text"
                      data-no-vn-ime="true"
                      placeholder="0912.345.678"
                      value={phoneZalo}
                      onChange={(e) => setPhoneZalo(e.target.value)}
                      className="control-input"
                    />
                  </div>

                  <div>
                    <label className="field-label">Email hoặc Website</label>
                    <input
                      type="text"
                      data-no-vn-ime="true"
                      placeholder="contact@chaostudio.vn"
                      value={contactLink}
                      onChange={(e) => setContactLink(e.target.value)}
                      className="control-input"
                    />
                  </div>
                </div>
              </div>

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '0.5rem',
                  marginTop: '0.2rem',
                }}
              >
                <button
                  type="button"
                  onClick={handleOpenSamplePreview}
                  className="btn-secondary"
                >
                  <Eye size={14} />
                  <span>Xem thử mẫu Chứng nhận</span>
                </button>

                <button
                  type="button"
                  onClick={handleSaveVendorContact}
                  disabled={savingContact}
                  className="btn-generate"
                  style={{ width: 'auto', minHeight: '38px', padding: '0 1.1rem', fontSize: '0.81rem' }}
                >
                  {savingContact ? <Loader2 size={14} className="loader" /> : <Save size={14} />}
                  <span>Lưu thông tin liên hệ</span>
                </button>
              </div>
            </div>

            {/* KHỐI BẢNG GIÁ MẶC ĐỊNH TỪNG GÓI (APP 1 MÁY & WEB LAN) */}
            <div className="studio-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
              <div className="section-header" style={{ marginBottom: 0 }}>
                <div className="section-title">
                  <DollarSign size={16} style={{ color: 'var(--cs-primary-ink)' }} />
                  <span>Bảng giá mặc định các gói (VNĐ)</span>
                </div>
                {pricingSaved && (
                  <span className="readonly-badge" style={{ textTransform: 'none', color: 'var(--cs-success)' }}>
                    <Check size={11} />
                    <span>Đã lưu giá</span>
                  </span>
                )}
              </div>

              <div
                className="segmented-tabs"
                style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}
              >
                <button
                  type="button"
                  className={`segmented-btn ${pricingScopeTab === 'single_pc' ? 'active' : ''}`}
                  onClick={() => setPricingScopeTab('single_pc')}
                >
                  Bản App 1 Máy
                </button>
                <button
                  type="button"
                  className={`segmented-btn ${pricingScopeTab === 'lan_server' ? 'active' : ''}`}
                  onClick={() => setPricingScopeTab('lan_server')}
                >
                  Bản Web Mạng LAN
                </button>
              </div>

              <div className="responsive-2col" style={{ gap: '0.6rem' }}>
                {[
                  ['days_3', 'Ngắn hạn 3 ngày'],
                  ['trial', 'Dùng thử 7 ngày'],
                  ['monthly', 'Gói 1 Tháng'],
                  ['yearly', 'Gói 1 Năm'],
                  ['lifetime', 'Vĩnh viễn'],
                  ['custom', 'Tùy chỉnh ngày'],
                ].map(([planKey, planTitle]) => {
                  const curVal = Number(pricingDefaults?.[pricingScopeTab]?.[planKey] ?? 0);
                  return (
                    <div key={`${pricingScopeTab}-${planKey}`}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.24rem' }}>
                        <label className="field-label" style={{ marginBottom: 0 }}>
                          {planTitle}
                        </label>
                        <span className="mono" style={{ fontSize: '0.7rem', color: 'var(--cs-success)', fontWeight: 600 }}>
                          {formatVnd(curVal)}
                        </span>
                      </div>
                      <input
                        type="number"
                        min={0}
                        step={10000}
                        value={curVal}
                        onChange={(e) => {
                          const v = Math.max(0, parseInt(e.target.value || '0', 10));
                          setPricingDefaults((prev) => ({
                            ...prev,
                            [pricingScopeTab]: {
                              ...(prev?.[pricingScopeTab] || {}),
                              [planKey]: v,
                            },
                          }));
                        }}
                        className="control-input mono"
                        style={{ minHeight: '35px', fontSize: '0.8rem' }}
                      />
                    </div>
                  );
                })}
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                <span style={{ fontSize: '0.72rem', color: 'var(--cs-text-muted)' }}>
                  Gói Cơ bản tự động tính bằng 70% mức giá Đầy đủ tính năng ở trên.
                </span>

                <button
                  type="button"
                  onClick={handleSavePricingTable}
                  disabled={savingPricing}
                  className="btn-secondary"
                  style={{ borderColor: 'var(--cs-primary)', color: 'var(--cs-primary-ink)' }}
                >
                  {savingPricing ? <Loader2 size={14} className="loader" /> : <Save size={14} />}
                  <span>Lưu bảng giá mặc định</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL XEM TRƯỚC & XUẤT GIẤY CHỨNG NHẬN (2 MẪU SÁNG / TỐI) */}
      <LicenseCertificateModal
        open={Boolean(certificateRecord)}
        record={certificateRecord}
        vendorInfo={vendorInfoObj}
        onClose={() => setCertificateRecord(null)}
      />
    </div>
  );
}
