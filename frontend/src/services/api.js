/**
 * ============================================================================
 * MODULE: services/api.js (Kết nối Máy chủ Tự động & Quản lý Cấu hình Chung)
 * ĐÂY LÀ MODULE GÌ:
 *   1. Tự động kết nối cùng cổng máy chủ Production (`:5173`) hoặc tự động dự phòng
 *      sang `:8000` khi lập trình — người dùng hoàn toàn không cần nhập địa chỉ kỹ thuật.
 *   2. Lưu trữ & đồng bộ các "Cấu hình chung mặc định" giữa trang Cài đặt Hệ thống
 *      và trang Phòng Thu Giọng AI.
 *   3. Giải mã thông số phân tích âm học (`X-Audio-Analysis`) và sao chép an toàn qua LAN.
 * ============================================================================
 */

const LEGACY_API_KEY = 'chaos_custom_api_base';
const STUDIO_PREFS_KEY = 'chaos_studio_preferences_v1';

export const DEFAULT_STUDIO_PREFS = {
  defaultPreset: 'natural',      // 'natural' | 'similarity' | 'studio'
  defaultDevice: 'auto',         // 'auto' | 'gpu' | 'cpu'
  defaultSpeed: 1.0,             // 0.6 .. 1.6
  autoPlaySingle: true,          // Tự phát âm thanh khi tạo xong câu đơn
  normalizeNumbers: true,        // Tự đọc số, ngày tháng, tiền tệ Tiếng Việt
  timbreMatch: true,             // Khớp độ ấm âm sắc mẫu gốc chống tiếng kim loại
  denoise: true,                 // Lọc nhiễu nền thông minh & giữ âm trầm 55Hz
  seedLocked: true,              // Khóa hạt giống giọng ổn định mặc định
  defaultSeed: 42,
};

// Xóa bỏ khóa cấu hình API thủ công cũ (nếu từng lưu nhầm gây kẹt kết nối)
try {
  localStorage.removeItem(LEGACY_API_KEY);
} catch {
  // ignore
}

export function loadStudioPreferences() {
  try {
    const raw = localStorage.getItem(STUDIO_PREFS_KEY);
    if (!raw) return { ...DEFAULT_STUDIO_PREFS };
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_STUDIO_PREFS, ...(parsed || {}) };
  } catch {
    return { ...DEFAULT_STUDIO_PREFS };
  }
}

export function saveStudioPreferences(nextPrefs) {
  const merged = { ...DEFAULT_STUDIO_PREFS, ...(nextPrefs || {}) };
  try {
    localStorage.setItem(STUDIO_PREFS_KEY, JSON.stringify(merged));
    window.dispatchEvent(new CustomEvent('chaos-prefs-updated', { detail: merged }));
  } catch {
    // ignore
  }
  return merged;
}

export function buildApiUrl(path) {
  return path.startsWith('/') ? path : `/${path}`;
}

export async function copyTextSafe(text) {
  if (!text) return false;
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Chuyển sang phương án dự phòng HTTP LAN bên dưới
    }
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    if (ok) return true;
  } catch {
    // ignore
  }
  window.prompt('Sao chép đường dẫn:', text);
  return false;
}

export async function apiFetch(path, options = {}) {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;

  try {
    const res = await fetch(normalizedPath, options);
    const contentType = res.headers.get('content-type') || '';
    if (res.status === 404 && contentType.includes('text/html')) {
      throw new Error('Fallback to port 8000');
    }
    return res;
  } catch (primaryErr) {
    if (options?.signal?.aborted) throw primaryErr;
    const directOrigin = `${window.location.protocol}//${window.location.hostname}:8000`;
    try {
      return await fetch(`${directOrigin}${normalizedPath}`, options);
    } catch {
      throw primaryErr;
    }
  }
}

export function decodeMetricsHeader(response) {
  try {
    const rawHeader = response.headers.get('x-audio-analysis');
    if (!rawHeader) return null;
    const binaryStr = atob(rawHeader);
    const bytes = Uint8Array.from(binaryStr, (c) => c.charCodeAt(0));
    const jsonStr = new TextDecoder('utf-8').decode(bytes);
    return JSON.parse(jsonStr);
  } catch {
    return null;
  }
}
