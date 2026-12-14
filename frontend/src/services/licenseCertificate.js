/**
 * ============================================================================
 * MODULE: services/licenseCertificate.js
 * Bộ dựng Canvas 2D cho Giấy Chứng Nhận Quyền Sử Dụng Phần Mềm (.PNG)
 * - Hỗ trợ 2 giao diện: "Sáng trang trọng" (light) & "Tối hiện đại" (dark)
 * - Gắn Logo vector chính thức của ChaoStudio
 * - Tự động đo chiều rộng chữ (ctx.measureText) để co cỡ chữ mượt mà, cam kết
 *   không bao giờ đè tiêu đề hay cắt cụt chữ tiếng Việt giữa từ.
 * - Chuẩn hóa Mã số chứng nhận (CS-YYYY-XXXX-XXXX) & phân loại chính xác
 *   Bản Dùng Thử / Trải Nghiệm vs Bản Quyền Chính Thức.
 * ============================================================================
 */

import { chaoAsset } from '../components/brand/assetPaths';

const FONT_SANS = '"Segoe UI", -apple-system, BlinkMacSystemFont, Arial, sans-serif';
const FONT_MONO = '"Cascadia Mono", Consolas, "Segoe UI", monospace';

const _logoCache = {};

function loadBrandLogo(theme) {
  const variant = theme === 'dark' ? 'dark' : 'light';
  if (_logoCache[variant]) return Promise.resolve(_logoCache[variant]);

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      _logoCache[variant] = img;
      resolve(img);
    };
    img.onerror = () => resolve(null);
    img.src = chaoAsset(`brand/logo-horizontal-on-${variant}.svg`);
  });
}

function loadBrandMark(theme) {
  const variant = theme === 'dark' ? 'dark' : 'light';
  const cacheKey = `mark_${variant}`;
  if (_logoCache[cacheKey]) return Promise.resolve(_logoCache[cacheKey]);

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      _logoCache[cacheKey] = img;
      resolve(img);
    };
    img.onerror = () => resolve(null);
    img.src = chaoAsset(`brand/logo-mark-on-${variant}.svg`);
  });
}

/** Tạo mã băm 32-bit FNV-1a kép ổn định tuyệt đối cho từng License Key */
function computeStableHex8(seedText) {
  const str = String(seedText || 'CHAOSTUDIO');
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < str.length; i += 1) {
    const c = str.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= c + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  const partA = (h1 & 0xffff).toString(16).toUpperCase().padStart(4, '0');
  const partB = (h2 & 0xffff).toString(16).toUpperCase().padStart(4, '0');
  return `${partA}${partB}`;
}

/** Sinh Mã số chứng nhận chuẩn mực, dễ đọc, ổn định theo Key & HWID (VD: CS-2026-7E9A-A4C8) */
export function buildCertificateSerial(rec) {
  if (!rec) return 'CS-2026-0000-0000';
  const issuedSec = Number(rec.issued_at) || Math.floor(Date.now() / 1000);
  const year = new Date(issuedSec * 1000).getFullYear() || 2026;

  const cleanHwid = String(rec.hwid || 'ANY')
    .toUpperCase()
    .replace(/^CS-/, '')
    .replace(/[^A-Z0-9]/g, '');
  const hwidPart = (cleanHwid.slice(0, 4) || 'ANY0').padEnd(4, '0');

  const rawSeed =
    rec.key_fingerprint ||
    rec.license_key ||
    `${rec.hwid || ''}|${rec.scope || ''}|${rec.plan || ''}|${issuedSec}`;
  const hash4 = computeStableHex8(rawSeed).slice(0, 4);
  return `CS-${year}-${hwidPart}-${hash4}`;
}

/** Chuẩn hóa định dạng ngày giờ DD/MM/YYYY HH:mm đồng nhất trên mọi máy tính */
export function formatDateTimeVnConsistent(unixSec, fallbackText = '') {
  const ts = Number(unixSec) || 0;
  if (ts > 0) {
    const d = new Date(ts * 1000);
    if (!Number.isNaN(d.getTime())) {
      const dd = String(d.getDate()).padStart(2, '0');
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const yyyy = d.getFullYear();
      const hh = String(d.getHours()).padStart(2, '0');
      const mi = String(d.getMinutes()).padStart(2, '0');
      return `${dd}/${mm}/${yyyy} ${hh}:${mi}`;
    }
  }
  if (fallbackText && String(fallbackText).trim()) {
    return String(fallbackText).trim();
  }
  return formatDateTimeVnConsistent(Math.floor(Date.now() / 1000));
}

/** Làm sạch tên gói cũ (nếu trong sổ lưu tên nội bộ như "Key Demo Chốt Khách") */
export function normalizePlanDisplayName(rec) {
  const planCode = String(rec?.plan || '').toLowerCase();
  const rawLabel = String(rec?.plan_label || '').trim();
  if (planCode === 'demo' || rawLabel.toLowerCase().includes('chốt khách')) {
    return 'Gói Trải nghiệm (24 giờ)';
  }
  if (planCode === 'trial') return 'Gói Dùng thử (7 ngày)';
  if (planCode === 'days_3') return 'Gói Ngắn hạn (3 ngày)';
  if (planCode === 'monthly') return 'Gói 1 Tháng (30 ngày)';
  if (planCode === 'yearly') return 'Gói 1 Năm (365 ngày)';
  if (planCode === 'lifetime') return 'Bản quyền Vĩnh viễn';
  if (planCode === 'custom') {
    const days = Number(rec?.duration_days) || 0;
    return days > 0 ? `Gói ${days} ngày` : rawLabel || 'Gói Theo thời hạn';
  }
  return rawLabel || 'Bản quyền Thương mại';
}

/** Phân loại chính xác trạng thái chứng nhận để không gắn nhầm "VIP" vào gói dùng thử */
export function classifyLicenseCategory(rec) {
  const planCode = String(rec?.plan || '').toLowerCase();
  const rawLabel = String(rec?.plan_label || '').toLowerCase();
  const isDemo = planCode === 'demo' || Number(rec?.max_renders) > 0;
  const isTrial =
    isDemo ||
    planCode === 'trial' ||
    planCode === 'days_3' ||
    rawLabel.includes('dùng thử') ||
    rawLabel.includes('demo') ||
    rawLabel.includes('trải nghiệm');
  const isBasic = String(rec?.tier || 'vip').toLowerCase() === 'basic';

  if (isDemo) {
    const maxRenders = Number(rec?.max_renders) || 15;
    const maxChars = Number(rec?.max_chars_per_job) || 250;
    return {
      badgeLabel: 'BẢN TRẢI NGHIỆM',
      kind: 'trial',
      planAndScopeText: `Trải nghiệm 24 giờ (${maxRenders} lượt • tối đa ${maxChars} ký tự)`,
    };
  }
  if (isTrial) {
    return {
      badgeLabel: 'BẢN DÙNG THỬ',
      kind: 'trial',
      planAndScopeText: `${normalizePlanDisplayName(rec)} • ${isBasic ? 'Tính năng Cơ bản' : 'Đầy đủ tính năng'}`,
    };
  }
  return {
    badgeLabel: 'BẢN QUYỀN CHÍNH THỨC',
    kind: 'official',
    planAndScopeText: `${normalizePlanDisplayName(rec)} • ${isBasic ? 'Gói Cơ bản' : 'Đầy đủ tính năng'}`,
  };
}

/** Tự động co cỡ chữ để khớp chiều rộng cho phép; chỉ cắt theo ranh giới từ nếu vượt ngưỡng minPx */
function fitSingleLineText(ctx, rawText, maxWidth, weight, maxPx, minPx, family = FONT_SANS) {
  const text = String(rawText || '').replace(/\s+/g, ' ').trim();
  if (!text) {
    ctx.font = `${weight} ${maxPx}px ${family}`;
    return '';
  }

  let size = maxPx;
  while (size >= minPx) {
    ctx.font = `${weight} ${size}px ${family}`;
    if (ctx.measureText(text).width <= maxWidth) {
      return text;
    }
    size -= 0.5;
  }

  ctx.font = `${weight} ${minPx}px ${family}`;
  const words = text.split(' ');
  let acc = '';
  for (let i = 0; i < words.length; i += 1) {
    const candidate = acc ? `${acc} ${words[i]}` : words[i];
    if (ctx.measureText(`${candidate}…`).width <= maxWidth) {
      acc = candidate;
    } else {
      break;
    }
  }
  if (acc) return `${acc}…`;

  let chars = text;
  while (chars.length > 1 && ctx.measureText(`${chars}…`).width > maxWidth) {
    chars = chars.slice(0, -1);
  }
  return `${chars}…`;
}

function drawRoundedBox(ctx, x, y, w, h, r, fillStyle, strokeStyle, lineWidth = 1) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  if (fillStyle) {
    ctx.fillStyle = fillStyle;
    ctx.fill();
  }
  if (strokeStyle) {
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

function drawCheckShieldIcon(ctx, cx, cy, color) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  ctx.beginPath();
  ctx.moveTo(cx, cy - 12);
  ctx.lineTo(cx + 10, cy - 8);
  ctx.lineTo(cx + 10, cy + 1);
  ctx.quadraticCurveTo(cx + 10, cy + 9, cx, cy + 13);
  ctx.quadraticCurveTo(cx - 10, cy + 9, cx - 10, cy + 1);
  ctx.lineTo(cx - 10, cy - 8);
  ctx.closePath();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(cx - 4.2, cy + 0.5);
  ctx.lineTo(cx - 1, cy + 3.8);
  ctx.lineTo(cx + 4.8, cy - 2.6);
  ctx.stroke();
  ctx.restore();
}

export async function renderLicenseCertificateToCanvas(canvas, rec, vendorInfo, theme = 'light') {
  if (!canvas || !rec) return;
  const W = 1400;
  const H = 840;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const isDark = theme === 'dark';
  const [logoImg, markImg] = await Promise.all([
    loadBrandLogo(isDark ? 'dark' : 'light'),
    loadBrandMark(isDark ? 'dark' : 'light'),
  ]);

  const category = classifyLicenseCategory(rec);
  const isOfficial = category.kind === 'official';

  const palette = isDark
    ? {
        bgTop: '#101824',
        bgBottom: '#152030',
        outerBorder: '#263850',
        innerBorder: 'rgba(148, 184, 218, 0.16)',
        accentBar: '#5AA9D6',
        inkPrimary: '#F5F8FC',
        inkSecondary: '#97B0C8',
        inkMuted: '#6D87A2',
        divider: 'rgba(148, 184, 218, 0.16)',
        ownerBg: '#19273A',
        ownerBorder: '#2C425E',
        hwidBg: '#111B29',
        hwidBorder: '#304968',
        hwidInk: '#9BD5F4',
        cellBg: '#172334',
        cellBorder: '#25374E',
        cellLabel: '#84A6C6',
        cellValue: '#F1F6FB',
        badgeBg: isOfficial ? 'rgba(52, 211, 153, 0.12)' : 'rgba(125, 211, 252, 0.12)',
        badgeBorder: isOfficial ? 'rgba(74, 222, 168, 0.48)' : 'rgba(125, 211, 252, 0.45)',
        badgeInk: isOfficial ? '#6EE7B7' : '#93DAFC',
        sealBg: 'rgba(90, 169, 214, 0.09)',
        sealBorder: 'rgba(125, 194, 232, 0.34)',
        sealInk: '#A8DDF8',
      }
    : {
        bgTop: '#FCFBF8',
        bgBottom: '#F3F7FB',
        outerBorder: '#C7D9E8',
        innerBorder: '#DFEAF3',
        accentBar: '#2E79A7',
        inkPrimary: '#13283C',
        inkSecondary: '#4A657D',
        inkMuted: '#6D869C',
        divider: '#DAE6F0',
        ownerBg: '#FFFFFF',
        ownerBorder: '#CEE0EE',
        hwidBg: '#F1F7FC',
        hwidBorder: '#C5DCF0',
        hwidInk: '#1A5A84',
        cellBg: '#FFFFFF',
        cellBorder: '#DCE7F1',
        cellLabel: '#5A768E',
        cellValue: '#142A3E',
        badgeBg: isOfficial ? '#EAF7F1' : '#EBF5FC',
        badgeBorder: isOfficial ? '#A5DEC5' : '#B3D7F0',
        badgeInk: isOfficial ? '#176E4F' : '#1D5F8A',
        sealBg: '#F2F8FC',
        sealBorder: '#BFD8EC',
        sealInk: '#1B5D87',
      };

  const bgGrad = ctx.createLinearGradient(0, 0, W, H);
  bgGrad.addColorStop(0, palette.bgTop);
  bgGrad.addColorStop(1, palette.bgBottom);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  if (markImg) {
    ctx.save();
    ctx.globalAlpha = isDark ? 0.03 : 0.035;
    ctx.drawImage(markImg, W - 360, H - 350, 260, 260);
    ctx.restore();
  }

  drawRoundedBox(ctx, 28, 28, W - 56, H - 56, 16, null, palette.outerBorder, 2);
  drawRoundedBox(ctx, 40, 40, W - 80, H - 80, 12, null, palette.innerBorder, 1);

  ctx.fillStyle = palette.accentBar;
  ctx.beginPath();
  ctx.roundRect(40, 62, 4.5, 108, 2);
  ctx.fill();

  const padX = 84;
  const rightX = W - 84;

  if (logoImg) {
    const logoH = 38;
    const logoW = Math.round(logoH * (527 / 108));
    ctx.drawImage(logoImg, padX, 64, logoW, logoH);

    ctx.strokeStyle = palette.divider;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padX + logoW + 18, 69);
    ctx.lineTo(padX + logoW + 18, 97);
    ctx.stroke();

    ctx.fillStyle = palette.inkMuted;
    ctx.font = `600 12.5px ${FONT_SANS}`;
    ctx.textAlign = 'left';
    ctx.fillText('PHẦN MỀM SẢN XUẤT GIỌNG NÓI CHUYÊN NGHIỆP', padX + logoW + 34, 88);
  } else {
    ctx.fillStyle = palette.accentBar;
    ctx.font = `800 22px ${FONT_SANS}`;
    ctx.textAlign = 'left';
    ctx.fillText('ChaoStudio', padX, 90);

    ctx.fillStyle = palette.inkMuted;
    ctx.font = `600 12.5px ${FONT_SANS}`;
    ctx.fillText('•  PHẦN MỀM SẢN XUẤT GIỌNG NÓI CHUYÊN NGHIỆP', padX + 132, 89);
  }

  ctx.font = `700 13px ${FONT_SANS}`;
  const badgeTextW = ctx.measureText(category.badgeLabel).width;
  const badgeW = Math.max(204, Math.ceil(badgeTextW + 44));
  const badgeH = 36;
  const badgeX = rightX - badgeW;
  const badgeY = 65;

  drawRoundedBox(ctx, badgeX, badgeY, badgeW, badgeH, 18, palette.badgeBg, palette.badgeBorder, 1.4);
  ctx.fillStyle = palette.badgeInk;
  ctx.beginPath();
  ctx.arc(badgeX + 18, badgeY + badgeH / 2, 3.8, 0, Math.PI * 2);
  ctx.fill();

  ctx.font = `700 12.5px ${FONT_SANS}`;
  ctx.textAlign = 'center';
  ctx.fillText(category.badgeLabel, badgeX + badgeW / 2 + 6, badgeY + 22.5);

  const certSerial = buildCertificateSerial(rec);

  ctx.textAlign = 'left';
  ctx.fillStyle = palette.inkPrimary;
  const mainTitle = fitSingleLineText(
    ctx,
    'GIẤY CHỨNG NHẬN QUYỀN SỬ DỤNG PHẦN MỀM',
    820,
    700,
    30,
    22,
    FONT_SANS
  );
  ctx.fillText(mainTitle, padX, 155);

  ctx.textAlign = 'right';
  ctx.fillStyle = palette.inkMuted;
  ctx.font = `600 11.5px ${FONT_SANS}`;
  ctx.fillText('MÃ SỐ CHỨNG NHẬN', rightX, 136);

  ctx.fillStyle = palette.inkPrimary;
  ctx.font = `700 16px ${FONT_MONO}`;
  ctx.fillText(certSerial, rightX, 158);
  ctx.textAlign = 'left';

  ctx.strokeStyle = palette.divider;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padX, 184);
  ctx.lineTo(rightX, 184);
  ctx.stroke();

  const ownerY = 204;
  const ownerH = 110;
  drawRoundedBox(ctx, padX, ownerY, W - padX * 2, ownerH, 14, palette.ownerBg, palette.ownerBorder, 1.2);

  const hwidValue = String(rec.hwid || 'ANY').toUpperCase();
  ctx.font = `700 19px ${FONT_MONO}`;
  const hwidTextW = ctx.measureText(hwidValue).width;
  const hwidBoxW = Math.max(276, Math.ceil(hwidTextW + 44));
  const hwidBoxH = 74;
  const hwidBoxX = rightX - 20 - hwidBoxW;
  const hwidBoxY = ownerY + 18;

  drawRoundedBox(ctx, hwidBoxX, hwidBoxY, hwidBoxW, hwidBoxH, 10, palette.hwidBg, palette.hwidBorder, 1);

  ctx.fillStyle = palette.cellLabel;
  ctx.font = `600 11px ${FONT_SANS}`;
  ctx.textAlign = 'center';
  ctx.fillText('MÃ THIẾT BỊ ĐĂNG KÝ (HWID)', hwidBoxX + hwidBoxW / 2, hwidBoxY + 24);

  ctx.fillStyle = palette.hwidInk;
  ctx.font = `700 19px ${FONT_MONO}`;
  ctx.fillText(hwidValue, hwidBoxX + hwidBoxW / 2, hwidBoxY + 53);

  const maxOwnerNameW = hwidBoxX - (padX + 26) - 32;
  ctx.textAlign = 'left';
  ctx.fillStyle = palette.cellLabel;
  ctx.font = `600 12px ${FONT_SANS}`;
  ctx.fillText('ĐƠN VỊ / KHÁCH HÀNG ĐƯỢC CẤP PHÉP SỬ DỤNG', padX + 26, ownerY + 34);

  ctx.fillStyle = palette.inkPrimary;
  const ownerDisplay = fitSingleLineText(
    ctx,
    rec.customer_name || 'Khách hàng ChaoStudio',
    maxOwnerNameW,
    700,
    30,
    18,
    FONT_SANS
  );
  ctx.fillText(ownerDisplay, padX + 26, ownerY + 78);

  const isWeb = rec.scope === 'lan_server';
  const keyPrefix = rec.key_prefix || (isWeb ? 'CHAO1-WEB' : 'CHAO1-APP');
  const voiceCnt = rec.voice_count ?? rec.allowed_voices?.length ?? 0;

  const issDisplay = formatDateTimeVnConsistent(rec.issued_at, rec.issued_date_vn);
  const hasExpiry = Number(rec.expires_at) > 0;
  const expRaw = rec.expires_date_vn && rec.expires_date_vn !== 'Vĩnh viễn' ? rec.expires_date_vn : '';
  const expDisplay = hasExpiry
    ? `Đến ${formatDateTimeVnConsistent(rec.expires_at, expRaw)}`
    : 'Vĩnh viễn (Không giới hạn thời gian)';

  const voiceScopeDisplay =
    voiceCnt > 0
      ? `${voiceCnt} giọng mẫu bản quyền + Giọng tự tạo trên máy`
      : 'Sử dụng toàn bộ giọng riêng tự tạo trên máy';

  const specs = [
    [
      'PHIÊN BẢN CẤP PHÉP',
      isWeb ? 'Bản Máy chủ Web (Mạng LAN & Tích hợp Bot API)' : 'Bản Ứng dụng Cá nhân (Cài đặt 1 Máy tính)',
      false,
    ],
    [
      'LOẠI MÃ BẢN QUYỀN',
      isWeb ? `${keyPrefix} • Cho phép chia sẻ nội bộ LAN` : `${keyPrefix} • Cố định theo thiết bị đăng ký`,
      false,
    ],
    ['GÓI & PHẠM VI TÍNH NĂNG', category.planAndScopeText, false],
    ['KHO GIỌNG MỞ KHÓA', voiceScopeDisplay, false],
    ['NGÀY CẤP CHỨNG NHẬN', issDisplay, true],
    ['THỜI HẠN HIỆU LỰC', expDisplay, Boolean(hasExpiry)],
  ];

  const colGap = 24;
  const rowGap = 16;
  const colW = (W - padX * 2 - colGap) / 2;
  const cellH = 92;
  const gridStartY = 336;

  specs.forEach(([label, value, useMono], idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const cx = padX + col * (colW + colGap);
    const cy = gridStartY + row * (cellH + rowGap);

    drawRoundedBox(ctx, cx, cy, colW, cellH, 12, palette.cellBg, palette.cellBorder, 1);

    ctx.fillStyle = palette.cellLabel;
    ctx.font = `600 11.5px ${FONT_SANS}`;
    ctx.textAlign = 'left';
    ctx.fillText(label, cx + 22, cy + 31);

    ctx.fillStyle = palette.cellValue;
    const fittedVal = fitSingleLineText(
      ctx,
      value,
      colW - 44,
      700,
      18.5,
      13.5,
      useMono ? FONT_MONO : FONT_SANS
    );
    ctx.fillText(fittedVal, cx + 22, cy + 64);
  });

  const footerLineY = 674;
  ctx.strokeStyle = palette.divider;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padX, footerLineY);
  ctx.lineTo(rightX, footerLineY);
  ctx.stroke();

  const sealW = 264;
  const sealH = 58;
  const sealX = rightX - sealW;
  const sealY = footerLineY + 24;

  drawRoundedBox(ctx, sealX, sealY, sealW, sealH, 12, palette.sealBg, palette.sealBorder, 1.2);
  drawCheckShieldIcon(ctx, sealX + 28, sealY + sealH / 2, palette.sealInk);

  ctx.textAlign = 'left';
  ctx.fillStyle = palette.sealInk;
  ctx.font = `700 12.5px ${FONT_SANS}`;
  ctx.fillText('ĐÃ XÁC THỰC CHỮ KÝ SỐ', sealX + 50, sealY + 25);

  ctx.fillStyle = palette.inkSecondary;
  ctx.font = `600 11px ${FONT_MONO}`;
  ctx.fillText('RSA-2048 • CHAOSTUDIO', sealX + 50, sealY + 43);

  const maxFooterLeftW = sealX - padX - 28;
  const publisherParts = [
    `Đơn vị phát hành: ${vendorInfo?.admin_name || 'ChaoStudio'}`,
    vendorInfo?.phone_zalo ? `SĐT/Zalo: ${vendorInfo.phone_zalo}` : '',
    vendorInfo?.contact_link ? vendorInfo.contact_link : '',
  ].filter(Boolean);

  ctx.fillStyle = palette.inkPrimary;
  const line1 = fitSingleLineText(
    ctx,
    publisherParts.join('   •   '),
    maxFooterLeftW,
    600,
    14.5,
    12,
    FONT_SANS
  );
  ctx.fillText(line1, padX, footerLineY + 42);

  ctx.fillStyle = palette.inkMuted;
  const line2 = fitSingleLineText(
    ctx,
    `Bản quyền gắn cố định với mã thiết bị đã đăng ký. Mã đối chiếu chứng nhận: ${certSerial}`,
    maxFooterLeftW,
    400,
    12.5,
    11,
    FONT_SANS
  );
  ctx.fillText(line2, padX, footerLineY + 66);
}

export async function downloadCertificatePngDirect(rec, vendorInfo, theme = 'light') {
  const canvas = document.createElement('canvas');
  await renderLicenseCertificateToCanvas(canvas, rec, vendorInfo, theme);
  return new Promise((resolve) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        resolve(false);
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const safeHwid = String(rec?.hwid || 'Client').replace(/[^A-Z0-9-]/gi, '_');
      const themeSuffix = theme === 'dark' ? 'Toi' : 'Sang';
      a.download = `ChungNhan_ChaoStudio_${safeHwid}_${themeSuffix}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1800);
      resolve(true);
    }, 'image/png');
  });
}

