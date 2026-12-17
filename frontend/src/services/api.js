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
const STUDIO_PREFS_KEY = 'chaos_studio_preferences_v2';
const FAVORITE_VOICES_KEY = 'chaostudio_favorite_voices_v1';
const CLIENT_TEMP_GEMINI_KEY = 'chaostudio_client_temp_gemini_key_v1';

export function loadClientTempGeminiKey() {
  try {
    return (sessionStorage.getItem(CLIENT_TEMP_GEMINI_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function saveClientTempGeminiKey(apiKey) {
  const clean = String(apiKey || '').trim();
  try {
    if (clean) {
      sessionStorage.setItem(CLIENT_TEMP_GEMINI_KEY, clean);
    } else {
      sessionStorage.removeItem(CLIENT_TEMP_GEMINI_KEY);
    }
    window.dispatchEvent(new CustomEvent('chaostudio-ai-key-changed'));
  } catch {
    // ignore
  }
  return clean;
}

export const DEFAULT_STUDIO_PREFS = {
  defaultPreset: 'similarity',   // 'similarity' (Giống mẫu gốc nhất) | 'natural' (Diễn cảm linh hoạt) | 'studio'
  defaultDevice: 'auto',         // 'auto' | 'gpu' | 'cpu'
  defaultSpeed: 1.0,             // 0.6 .. 1.6
  autoPlaySingle: true,          // Tự phát âm thanh khi tạo xong câu đơn
  normalizeNumbers: true,        // Tự đọc số, ngày tháng, tiền tệ Tiếng Việt
  normalizeLufs: true,           // Chuẩn hóa âm lượng đồng đều theo nền tảng
  targetLufs: -16,               // -14 (TikTok/Shorts) | -16 (YouTube/Podcast) | -18 (Sách nói)
  pauseScale: 1.0,               // 0.72 (Nhanh) | 1.0 (Chuẩn) | 1.32 (Chậm sâu lắng)
  defaultVoiceFx: 'clean',       // 'clean' | 'broadcast' | 'mythic' | 'telephone'
  timbreMatch: false,            // Giữ nguyên bản phổ giọng mẫu gốc (0% EQ nhuộm màu)
  denoise: true,                 // Lọc nhiễu nền thông minh & giữ âm trầm 45Hz
  seedLocked: true,              // Khóa hạt giống giọng ổn định mặc định
  defaultSeed: 42,
};

export const VOICE_CATEGORY_OPTIONS = [
  { id: 'all', label: 'Tất cả' },
  { id: 'male', label: 'Nam' },
  { id: 'female', label: 'Nữ' },
  { id: 'narrator', label: 'Dẫn chuyện' },
  { id: 'historical', label: 'Cổ trang' },
  { id: 'npc', label: 'NPC / Game' },
];

export const VOICE_FX_OPTIONS = [
  { id: 'clean', label: 'Phòng thu gốc (100% trung thực)' },
  { id: 'broadcast', label: 'Phát thanh ấm (Podcast / Radio)' },
  { id: 'mythic', label: 'Vang thần thoại (Cổ trang / Sử thi)' },
  { id: 'telephone', label: 'Bộ đàm / Điện thoại xa' },
];

export const PLATFORM_LUFS_OPTIONS = [
  { value: -14, shortLabel: '-14 LUFS', label: '-14 LUFS • TikTok / Shorts' },
  { value: -16, shortLabel: '-16 LUFS', label: '-16 LUFS • YouTube / Podcast' },
  { value: -18, shortLabel: '-18 LUFS', label: '-18 LUFS • Sách nói / Đêm' },
];

export const PAUSE_SCALE_OPTIONS = [
  { value: 0.72, label: 'Nhịp nhanh (0.72x • Review)' },
  { value: 1.0, label: 'Nhịp tự nhiên (1.0x • Chuẩn)' },
  { value: 1.32, label: 'Nhịp sâu lắng (1.32x • Podcast)' },
];

export const EMOTION_OPTIONS = [
  {
    id: 'normal',
    label: 'Bình thường',
    shortLabel: 'Bình thường',
    defaultRecipe: { pitch: 0.0, warmth: 0.0, tremor: 0.0, speed: 1.0 },
    prompts: [
      'Xin chào các bạn, hôm nay chúng ta sẽ cùng khám phá một câu chuyện rất thú vị và ý nghĩa.',
      'Cảm ơn mọi người đã dành thời gian lắng nghe chia sẻ hôm nay, chúc các bạn một ngày làm việc hiệu quả.',
    ],
  },
  {
    id: 'gentle',
    label: 'Nhẹ nhàng • Êm dịu',
    shortLabel: 'Nhẹ nhàng',
    defaultRecipe: { pitch: -0.25, warmth: 0.58, tremor: 0.0, speed: 0.93 },
    prompts: [
      'Bạn cứ thong thả nghỉ ngơi một chút nhé, ngoài kia gió chiều đang rất êm và mọi chuyện rồi sẽ ổn cả thôi.',
      'Đêm đã khuya rồi, hãy nhắm mắt lại và để lòng mình thật bình yên sau một ngày dài vất vả nhé.',
      'Có những điều bình dị quanh ta nhưng khi chậm lại một nhịp, ta mới thấy lòng mình ấm áp đến lạ.',
    ],
  },
  {
    id: 'emotional',
    label: 'Xúc động • Lắng đọng',
    shortLabel: 'Xúc động',
    defaultRecipe: { pitch: -0.42, warmth: 0.44, tremor: 0.46, speed: 0.91 },
    prompts: [
      'Thật lòng cảm ơn bạn đã luôn ở lại bên mình trong những ngày khó khăn nhất... mình thực sự không biết phải nói sao cho hết.',
      'Nhìn lại chặng đường đã đi qua, có những khoảnh khắc tưởng chừng không vượt nổi, vậy mà hôm nay chúng ta đã làm được rồi.',
      'Bao nhiêu năm xa quê, hôm nay nghe lại tiếng gọi thân thương ấy mà sống mũi cứ cay cay lúc nào chẳng hay.',
    ],
  },
  {
    id: 'sad',
    label: 'Buồn trầm • Tâm sự',
    shortLabel: 'Buồn trầm',
    defaultRecipe: { pitch: -0.85, warmth: 0.50, tremor: 0.18, speed: 0.91 },
    prompts: [
      'Chiều nay phố cũ vắng lặng quá... người từng hứa đi cùng nhau đến cuối con đường, giờ cũng chỉ còn lại trong ký ức.',
      'Hóa ra có những cuộc chia tay chẳng một lời trách móc, chỉ là hai người lặng lẽ rời xa nhau mãi mãi.',
      'Mưa ngoài hiên vẫn rơi đều như thế, chỉ có lòng người là chẳng còn nguyên vẹn như những ngày đầu tiên.',
    ],
  },
  {
    id: 'happy',
    label: 'Vui vẻ • Tươi sáng',
    shortLabel: 'Vui vẻ',
    defaultRecipe: { pitch: 0.72, warmth: -0.28, tremor: 0.0, speed: 1.05 },
    prompts: [
      'Chào buổi sáng cả nhà ơi! Hôm nay thời tiết tuyệt đẹp luôn, chúc mọi người một ngày tràn đầy niềm vui và may mắn nhé!',
      'Tin vui tới rồi bạn ơi, kế hoạch của tụi mình đã thành công tốt đẹp, tối nay nhất định phải gặp nhau ăn mừng thôi!',
    ],
  },
  {
    id: 'excited',
    label: 'Hào hứng • Sôi nổi',
    shortLabel: 'Hào hứng',
    defaultRecipe: { pitch: 1.32, warmth: -0.48, tremor: 0.0, speed: 1.11 },
    prompts: [
      'Không thể tin nổi các bạn ơi! Giây phút chúng ta chờ đợi suốt bao lâu nay cuối cùng đã bùng nổ ngay tại đây rồi!',
      'Tuyệt vời quá anh em ơi! Chuẩn bị sẵn sàng chưa nào, hành trình hấp dẫn nhất năm chính thức bắt đầu ngay bây giờ!',
      'Cơ hội có một không hai đã mở ra ngay trước mắt rồi, hãy cùng bứt phá hết mình ngay hôm nay nhé!',
    ],
  },
  {
    id: 'angry',
    label: 'Tức giận • Đanh thép',
    shortLabel: 'Tức giận',
    defaultRecipe: { pitch: 0.38, warmth: -0.55, tremor: 0.0, speed: 1.06 },
    prompts: [
      'Tôi đã nhắc đi nhắc lại chuyện này quá nhiều lần rồi! Tại sao đến giờ phút này mọi thứ vẫn chưa đâu vào đâu hả?',
      'Đủ rồi, đừng tìm thêm bất kỳ lý do nào nữa! Hãy nhìn thẳng vào sự thật và chịu trách nhiệm về việc mình làm đi!',
    ],
  },
  {
    id: 'crying',
    label: 'Khóc nghẹn • Sụt sịt',
    shortLabel: 'Khóc sụt sịt',
    defaultRecipe: { pitch: -0.32, warmth: 0.35, tremor: 0.85, speed: 0.89 },
    prompts: [
      '[sụt sịt] Mình đã cố gắng kìm nén suốt cả quãng đường về... [nghẹn giọng] nhưng sao nước mắt cứ rơi mãi không dừng được.',
      '[sụt sịt] Xin lỗi vì đã không giữ được bình tĩnh, mình thương mọi người nhiều lắm mà chẳng giúp được gì hơn.',
    ],
  },
  {
    id: 'surprised',
    label: 'Ngạc nhiên • Thảng thốt',
    shortLabel: 'Ngạc nhiên',
    defaultRecipe: { pitch: 1.02, warmth: -0.22, tremor: 0.0, speed: 1.04 },
    prompts: [
      '[ngạc nhiên] Ủa thật vậy luôn hả? Chuyện lớn như thế này mà bạn giấu kín đến tận hôm nay mới chịu bật mí sao!',
      'Trời ơi bất ngờ quá, mình hoàn toàn không nghĩ kết quả lại xoay chuyển ngoạn mục đến mức này luôn!',
    ],
  },
  {
    id: 'whisper',
    label: 'Thì thầm • Tâm tình',
    shortLabel: 'Thì thầm',
    defaultRecipe: { pitch: -0.18, warmth: 0.75, tremor: 0.0, speed: 0.93 },
    prompts: [
      'Suỵt, nói khẽ thôi nhé, đừng để ai nghe thấy câu chuyện bí mật mà mình sắp kể cho bạn ngay sau đây.',
      'Bước thật nhẹ thôi bạn ơi, cả căn phòng đang chìm trong yên tĩnh, chỉ một tiếng động nhỏ cũng làm họ thức giấc đấy.',
    ],
  },
];

export function getProfileEmotionLabel(profileEntry, emoKey) {
  const key = String(emoKey || 'normal').trim();
  const customMeta = profileEntry?.emotion_labels?.[key];
  if (customMeta && typeof customMeta === 'object' && customMeta.label) {
    return String(customMeta.label);
  }
  if (typeof customMeta === 'string' && customMeta.trim()) {
    return customMeta.trim();
  }
  const std = EMOTION_OPTIONS.find((e) => e.id === key);
  if (std) return std.shortLabel;
  return key;
}

export function buildProfileEmotionOptions(profileEntry) {
  const savedEmos = profileEntry?.emotions && typeof profileEntry.emotions === 'object'
    ? Object.keys(profileEntry.emotions)
    : [];
  const savedSet = new Set(savedEmos);
  const out = [];

  // 1. Đưa các sắc thái đã có mẫu riêng (bao gồm cả Nhẹ nhàng 1, Nhẹ nhàng 2, Tag tự đặt...) lên đầu
  for (const ek of savedEmos) {
    const std = EMOTION_OPTIONS.find((e) => e.id === ek);
    const customLbl = profileEntry?.emotion_labels?.[ek]?.label;
    const shortLbl = customLbl || std?.shortLabel || ek;
    const fullLbl = customLbl || std?.label || ek;
    out.push({
      id: ek,
      label: fullLbl,
      shortLabel: shortLbl,
      hasDedicatedFile: true,
      isCustomVariant: !std || Boolean(customLbl),
    });
  }

  // 2. Nối tiếp các sắc thái chuẩn còn lại (biến đổi nhịp tự động trên giọng gốc)
  for (const std of EMOTION_OPTIONS) {
    if (!savedSet.has(std.id)) {
      out.push({
        id: std.id,
        label: std.label,
        shortLabel: std.shortLabel,
        hasDedicatedFile: false,
        isCustomVariant: false,
      });
    }
  }
  return out;
}

export const LANGUAGE_OPTIONS = [
  { id: 'vi', label: 'Tiếng Việt', shortLabel: 'Tiếng Việt', tag: 'VN' },
  { id: 'en', label: 'Tiếng Anh (English)', shortLabel: 'English', tag: 'EN' },
  { id: 'zh', label: 'Tiếng Trung (中文)', shortLabel: 'Tiếng Trung', tag: 'ZH' },
  { id: 'ja', label: 'Tiếng Nhật (日本語)', shortLabel: 'Tiếng Nhật', tag: 'JA' },
];

export const PREMIUM_FEATURES_LIST = [
  { id: 'ai_director', label: 'Đạo diễn Cáo Chao AI & Diễn xuất Điện ảnh' },
  { id: 'multilingual', label: 'Clone Đa Ngôn Ngữ (Anh / Trung / Nhật)' },
  { id: 'multi_speaker', label: 'Hội thoại Đa Vai & Chia vai tự động' },
  { id: 'voice_changer_blend', label: 'Đổi Giọng, Bóc băng & Pha Giọng Độc Quyền' },
  { id: 'pro_export_queue', label: 'Xuất Timeline Premiere/CapCut & Hàng đợi Đa Tập' },
];

export const GUIDED_MIC_SCRIPTS = [
  {
    id: 'podcast',
    label: 'Podcast • Tâm sự',
    text: 'Xin chào mọi người, hôm nay thời tiết thật dễ chịu, chúc các bạn một ngày làm việc tràn đầy năng lượng và bình yên.',
  },
  {
    id: 'movie',
    label: 'Review Phim',
    text: 'Giữa màn đêm tĩnh lặng của thành phố, một bóng người lặng lẽ bước qua con hẻm nhỏ, mở ra bí mật chưa từng được kể.',
  },
  {
    id: 'natural',
    label: 'Đời thường',
    text: 'Cảm ơn anh chị đã ghé thăm hôm nay, mọi sản phẩm đều được kiểm tra kỹ lưỡng và hỗ trợ chu đáo nhất cho mình.',
  },
  {
    id: 'bilingual',
    label: 'Song ngữ Việt • Anh',
    text: 'Chào mừng các bạn đến với phòng thu sáng tạo nội dung số, welcome to our creative voice studio today.',
  },
];

export const VOICE_STYLE_PRESET_OPTIONS = [
  {
    id: 'keep_natural',
    label: 'Tự nhiên gốc',
    badge: 'Phòng thu',
    description: 'Trong trẻo, mượt mà và trung thực 100% theo màu giọng đích',
  },
  {
    id: 'movie_recap',
    label: 'Thuyết minh Phim',
    badge: 'Review kịch tính',
    description: 'Tiết tấu cuốn hút, dày giọng phát thanh chuẩn kênh Review Phim',
  },
  {
    id: 'podcast_warm',
    label: 'Podcast Đêm khuya',
    badge: 'Trầm ấm • Sâu lắng',
    description: 'Nhịp đọc chậm rãi, ấm áp, giàu chiều sâu tâm sự',
  },
  {
    id: 'news_anchor',
    label: 'Phát thanh viên',
    badge: 'Tin tức chuẩn mực',
    description: 'Phát âm đĩnh đạc, rõ nét từng chữ, cân bằng phát sóng',
  },
  {
    id: 'epic_historical',
    label: 'Cổ trang • Sử thi',
    badge: 'Hào hùng',
    description: 'Khí thế uy nghiêm, đanh thép kết hợp không gian vang sử thi',
  },
  {
    id: 'happy_commercial',
    label: 'Quảng cáo • TVC',
    badge: 'Tươi sáng',
    description: 'Giọng tươi vui, hào hứng, tiết tấu năng lượng cao',
  },
  {
    id: 'emotional_drama',
    label: 'Tự sự Xúc động',
    badge: 'Nghẹn ngào',
    description: 'Nhịp đọc sâu lắng, rung cảm xúc tự nhiên cho cảnh tâm trạng',
  },
  {
    id: 'mystery_whisper',
    label: 'Thì thầm Bí ẩn',
    badge: 'Kể chuyện đêm',
    description: 'Hơi thở cận mic nhỏ nhẹ, hồi hộp cho truyện trinh thám / bí ẩn',
  },
  {
    id: 'radio_comms',
    label: 'Bộ đàm Radio',
    badge: 'Tác chiến',
    description: 'Màu âm bộ đàm dải hẹp kết hợp giọng nói dứt khoát cho phim / game',
  },
];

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
  const tempGeminiKey = loadClientTempGeminiKey();
  let mergedOptions = options;
  if (tempGeminiKey) {
    const nextHeaders = new Headers(options?.headers || {});
    if (!nextHeaders.has('X-Chao-Client-Gemini-Key')) {
      nextHeaders.set('X-Chao-Client-Gemini-Key', tempGeminiKey);
    }
    mergedOptions = { ...options, headers: nextHeaders };
  }

  try {
    const res = await fetch(normalizedPath, mergedOptions);
    const contentType = res.headers.get('content-type') || '';
    if (res.status === 404 && contentType.includes('text/html')) {
      throw new Error('Fallback to port 8000');
    }
    return res;
  } catch (primaryErr) {
    if (mergedOptions?.signal?.aborted) throw primaryErr;
    const directOrigin = `${window.location.protocol}//${window.location.hostname}:8000`;
    try {
      return await fetch(`${directOrigin}${normalizedPath}`, mergedOptions);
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

export function buildBrowserLegalAckKey(license, legal) {
  const ver = legal?.terms_version || '2026.2';
  const fp = license?.key_fingerprint || legal?.key_fingerprint || 'default';
  const hwid = license?.hwid || 'host';
  return `chaostudio_legal_ack_${ver}_${hwid}_${fp}`;
}

export function loadFavoriteVoices() {
  try {
    const raw = localStorage.getItem(FAVORITE_VOICES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string' && x.trim()) : [];
  } catch {
    return [];
  }
}

export function toggleFavoriteVoice(voiceName) {
  const clean = (voiceName || '').trim();
  if (!clean) return loadFavoriteVoices();
  const current = loadFavoriteVoices();
  const next = current.includes(clean)
    ? current.filter((x) => x !== clean)
    : [clean, ...current];
  try {
    localStorage.setItem(FAVORITE_VOICES_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent('chaostudio-favorites-changed', { detail: next }));
  } catch {
    // ignore
  }
  return next;
}

export function sortWithFavoritesFirst(keys, favoriteList) {
  if (!Array.isArray(keys) || !Array.isArray(favoriteList) || favoriteList.length === 0) {
    return keys;
  }
  const favSet = new Set(favoriteList);
  return [...keys].sort((a, b) => {
    const fa = favSet.has(a) ? 0 : 1;
    const fb = favSet.has(b) ? 0 : 1;
    return fa - fb;
  });
}

function parseSemverParts(tag) {
  const nums = String(tag || '')
    .replace(/^[^0-9]*/, '')
    .match(/\d+/g);
  return nums ? nums.slice(0, 4).map((n) => Number(n) || 0) : [0, 0, 0];
}

export function resolveDisplayBuildVersion(updateObj, localBuildVer, fallback = 'v3.6.0') {
  const cur = String(localBuildVer || updateObj?.current_version || '').trim();
  if (updateObj?.is_standalone_exe || updateObj?.update_available) {
    return cur || String(updateObj?.latest_version || '').trim() || fallback;
  }
  const remote = String(updateObj?.latest_version || '').trim();
  if (!cur) return remote || fallback;
  if (!remote) return cur || fallback;
  const a = parseSemverParts(cur);
  const b = parseSemverParts(remote);
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i += 1) {
    const av = a[i] || 0;
    const bv = b[i] || 0;
    if (av > bv) return cur;
    if (bv > av) return remote;
  }
  return cur;
}
