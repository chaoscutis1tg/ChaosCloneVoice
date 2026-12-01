/**
 * ============================================================================
 * MODULE: services/api.js (Dịch vụ Kết nối API & Giải mã Header Âm học)
 * ĐÂY LÀ MODULE GÌ:
 *   Quản lý toàn bộ giao tiếp HTTP giữa Giao diện React và Máy chủ FastAPI.
 *   - Ưu tiên gọi cùng cổng (`/api/...`) để hoạt động mượt mà trên cả bản Production
 *     1 cửa sổ lẫn chế độ Vite Proxy qua mạng LAN mà không dính lỗi chặn cổng.
 *   - Giải mã thông số phân tích âm học (`X-Audio-Analysis`) đính kèm từ Backend.
 *
 * HƯỚNG PHÁT TRIỂN TIẾP:
 *   - Bổ sung hàm kết nối WebSocket nếu sau này cần nhận tiến trình render từng bước.
 *   - Thêm Interceptor gắn Authorization Token nếu mở rộng thành dịch vụ nhiều tài khoản.
 * ============================================================================
 */

const STORAGE_KEY = 'chaos_custom_api_base';

export function getCustomApiBase() {
  try {
    return (localStorage.getItem(STORAGE_KEY) || import.meta.env.VITE_API_BASE || '')
      .trim()
      .replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function setCustomApiBase(url) {
  try {
    const clean = (url || '').trim().replace(/\/+$/, '');
    if (clean) {
      localStorage.setItem(STORAGE_KEY, clean);
    } else {
      localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // Bỏ qua lỗi khi trình duyệt chặn localStorage
  }
}

export async function apiFetch(path, options = {}) {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const customBase = getCustomApiBase();

  if (customBase) {
    return fetch(`${customBase}${normalizedPath}`, options);
  }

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

