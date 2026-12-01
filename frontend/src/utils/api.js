const STORAGE_KEY = 'chaos_custom_api_base';

export function getCustomApiBase() {
  try {
    return (localStorage.getItem(STORAGE_KEY) || import.meta.env.VITE_API_BASE || '').trim().replace(/\/+$/, '');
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
    // ignore storage errors
  }
}

/**
 * Gọi API tới Backend qua Vite Proxy cùng cổng (:5173/api/...) để tránh hoàn toàn
 * lỗi chặn cổng 8000 của Windows Firewall, CORS và Private Network Access trên mạng LAN.
 * Tự động fallback sang cổng :8000 trực tiếp nếu chạy bản tĩnh không qua proxy.
 */
export async function apiFetch(path, options = {}) {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const customBase = getCustomApiBase();

  if (customBase) {
    return fetch(`${customBase}${normalizedPath}`, options);
  }

  try {
    const res = await fetch(normalizedPath, options);
    const contentType = res.headers.get('content-type') || '';
    // Nếu server tĩnh trả về trang index.html thay vì API thật -> thử gọi trực tiếp cổng 8000
    if (res.status === 404 && contentType.includes('text/html')) {
      throw new Error('Proxy route not active');
    }
    return res;
  } catch (primaryErr) {
    // Fallback trực tiếp sang hostname:8000 (chỉ khi không hủy request)
    if (options?.signal?.aborted) {
      throw primaryErr;
    }
    const directOrigin = `${window.location.protocol}//${window.location.hostname}:8000`;
    try {
      return await fetch(`${directOrigin}${normalizedPath}`, options);
    } catch {
      throw primaryErr;
    }
  }
}

