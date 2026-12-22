/**
 * ============================================================================
 * MODULE: utils/vietnameseIme.js (Bộ Gõ Tiếng Việt Phòng Thu Telex / VNI Toàn Cục)
 * ĐÂY LÀ MODULE GÌ:
 *   Bộ gõ Tiếng Việt chuẩn chính tả âm tiết tích hợp trực tiếp vào ChaoStudio:
 *   1. Giải quyết triệt để tình trạng Bản App Desktop (`ChaoStudio.exe` / WebView2)
 *      không gõ được Tiếng Việt do UniKey 4.6 tự tắt theo tiến trình `python.exe`,
 *      lệch quyền Admin UIPI trên Windows, hoặc máy khách chưa bật/cài bộ gõ ngoài.
 *   2. Hỗ trợ đầy đủ cả 2 kiểu gõ chuẩn:
 *      - `telex` : Tự do bỏ dấu cuối âm tiết (`aa, aw, ee, oo, ow, uw, uow, dd, s, f, r, x, j, z`).
 *      - `vni`   : Bỏ dấu phím số (`6, 7, 8, 9, 1, 2, 3, 4, 5, 0`).
 *      - `off`   : Tắt bộ gõ nội bộ (chỉ dùng bộ gõ hệ điều hành bên ngoài).
 *   3. Cơ chế Chống Xung Đột Kép (Zero-Conflict External IME Coexistence):
 *      - Tự động bỏ qua khi hệ điều hành đang trong phiên `isComposing` (Windows IME).
 *      - Nếu phát hiện UniKey / EVKey bên ngoài vừa trực tiếp bơm ký tự Unicode Tiếng Việt
 *        (`À-ỹ`, `đ`, `Đ`) vào ô soạn thảo, tự động nhường quyền để không bao giờ gõ đúp dấu.
 *   4. Kiểm tra cấu trúc âm tiết Tiếng Việt chuẩn (`27 âm đầu` × `vần nguyên âm` × `8 âm cuối`),
 *      giúp giữ nguyên tự nhiên các từ tiếng Anh & thẻ kỹ thuật (`[sigh]`, `[laughter]`,
 *      `podcast`, `studio`, `script`, `master`, `.srt`) mà không cần chuyển phím `[V]/[E]`.
 * ============================================================================
 */

export const VN_IME_STORAGE_KEY = 'chaostudio_vn_ime_mode_v1';

// Tông thanh: 0=ngang, 1=sắc, 2=huyền, 3=hỏi, 4=ngã, 5=nặng
const VOWEL_TONE_TABLE = {
  a: ['a', 'á', 'à', 'ả', 'ã', 'ạ'],
  A: ['A', 'Á', 'À', 'Ả', 'Ã', 'Ạ'],
  ă: ['ă', 'ắ', 'ằ', 'ẳ', 'ẵ', 'ặ'],
  Ă: ['Ă', 'Ắ', 'Ằ', 'Ẳ', 'Ẵ', 'Ặ'],
  â: ['â', 'ấ', 'ầ', 'ẩ', 'ẫ', 'ậ'],
  Â: ['Â', 'Ấ', 'Ầ', 'Ẩ', 'Ẫ', 'Ậ'],
  e: ['e', 'é', 'è', 'ẻ', 'ẽ', 'ẹ'],
  E: ['E', 'É', 'È', 'Ẻ', 'Ẽ', 'Ẹ'],
  ê: ['ê', 'ế', 'ề', 'ể', 'ễ', 'ệ'],
  Ê: ['Ê', 'Ế', 'Ề', 'Ể', 'Ễ', 'Ệ'],
  i: ['i', 'í', 'ì', 'ỉ', 'ĩ', 'ị'],
  I: ['I', 'Í', 'Ì', 'Ỉ', 'Ĩ', 'Ị'],
  o: ['o', 'ó', 'ò', 'ỏ', 'õ', 'ọ'],
  O: ['O', 'Ó', 'Ò', 'Ỏ', 'Õ', 'Ọ'],
  ô: ['ô', 'ố', 'ồ', 'ổ', 'ỗ', 'ộ'],
  Ô: ['Ô', 'Ố', 'Ồ', 'Ổ', 'Ỗ', 'Ộ'],
  ơ: ['ơ', 'ớ', 'ờ', 'ở', 'ỡ', 'ợ'],
  Ơ: ['Ơ', 'Ớ', 'Ờ', 'Ở', 'Ỡ', 'Ợ'],
  u: ['u', 'ú', 'ù', 'ủ', 'ũ', 'ụ'],
  U: ['U', 'Ú', 'Ù', 'Ủ', 'Ũ', 'Ụ'],
  ư: ['ư', 'ứ', 'ừ', 'ử', 'ữ', 'ự'],
  Ư: ['Ư', 'Ứ', 'Ừ', 'Ử', 'Ữ', 'Ự'],
  y: ['y', 'ý', 'ỳ', 'ỷ', 'ỹ', 'ỵ'],
  Y: ['Y', 'Ý', 'Ỳ', 'Ỷ', 'Ỹ', 'Ỵ'],
};

const CHAR_TO_BASE_AND_TONE = {};
Object.entries(VOWEL_TONE_TABLE).forEach(([baseChar, forms]) => {
  const lowerBase = baseChar.toLowerCase();
  const isUpper = baseChar !== lowerBase;
  forms.forEach((ch, toneIdx) => {
    CHAR_TO_BASE_AND_TONE[ch] = {
      base: baseChar,
      lowerBase,
      isUpper,
      tone: toneIdx,
    };
  });
});

const DIACRITIC_BASES = new Set(['ă', 'â', 'ê', 'ô', 'ơ', 'ư']);

const PLAIN_ASCII_MAP = {
  ă: 'a',
  Ă: 'A',
  â: 'a',
  Â: 'A',
  ê: 'e',
  Ê: 'E',
  ô: 'o',
  Ô: 'O',
  ơ: 'o',
  Ơ: 'O',
  ư: 'u',
  Ư: 'U',
  đ: 'd',
  Đ: 'D',
};

const VALID_ONSETS = new Set([
  '',
  'b',
  'c',
  'ch',
  'd',
  'đ',
  'g',
  'gh',
  'gi',
  'h',
  'k',
  'kh',
  'l',
  'm',
  'n',
  'ng',
  'ngh',
  'nh',
  'p',
  'ph',
  'q',
  'qu',
  'r',
  's',
  't',
  'th',
  'tr',
  'v',
  'x',
]);

const VALID_CODAS = new Set(['', 'c', 'ch', 'm', 'n', 'ng', 'nh', 'p', 't']);
const STOP_CODAS = new Set(['c', 'ch', 'p', 't']);

const VALID_VOWEL_CLUSTERS = new Set([
  'a',
  'ă',
  'â',
  'e',
  'ê',
  'i',
  'o',
  'ô',
  'ơ',
  'u',
  'ư',
  'y',
  'ai',
  'ao',
  'au',
  'ay',
  'âu',
  'ây',
  'eo',
  'êu',
  'ia',
  'ie',
  'iê',
  'ye',
  'yê',
  'iu',
  'oa',
  'oă',
  'oe',
  'oi',
  'ôi',
  'ơi',
  'oo',
  'ua',
  'uâ',
  'ue',
  'uê',
  'ui',
  'uo',
  'uô',
  'uơ',
  'ưa',
  'ưi',
  'ưo',
  'ươ',
  'ưu',
  'uy',
  'ieu',
  'iêu',
  'yeu',
  'yêu',
  'oai',
  'oay',
  'oeo',
  'uay',
  'uây',
  'uoi',
  'uôi',
  'ưoi',
  'uơi',
  'ươi',
  'uou',
  'uơu',
  'ưou',
  'ươu',
  'uya',
  'uye',
  'uyê',
  'uyu',
]);

const TELEX_TONE_KEYS = { s: 1, f: 2, r: 3, x: 4, j: 5, z: 0 };
const VNI_TONE_KEYS = { '1': 1, '2': 2, '3': 3, '4': 4, '5': 5, '0': 0 };
const NON_ASCII_VN_RE = /[À-ỹđĐ]/;
const WORD_CHAR_RE = /[A-Za-zÀ-ỹđĐ]/;

function applyCase(targetLowerChar, isUpper) {
  return isUpper ? targetLowerChar.toUpperCase() : targetLowerChar;
}

function applyToneToBase(baseChar, tone) {
  const table = VOWEL_TONE_TABLE[baseChar];
  return table ? table[tone] || baseChar : baseChar;
}

/**
 * Tách một từ Tiếng Việt thành `{ chars, tone, onsetEnd, vowelStart, vowelEnd, onsetLower, vowelLower, codaLower }`
 * trong đó `chars` là mảng ký tự đã gỡ dấu thanh (giữ nguyên mũ/móc và chữ Hoa/thường).
 */
export function parseVietnameseSyllable(word) {
  if (!word) return null;
  const rawChars = Array.from(word);
  let detectedTone = 0;

  const baseChars = rawChars.map((ch) => {
    const info = CHAR_TO_BASE_AND_TONE[ch];
    if (info) {
      if (info.tone > 0) detectedTone = info.tone;
      return info.base;
    }
    return ch;
  });

  const lowerArr = baseChars.map((c) => c.toLowerCase());
  const n = lowerArr.length;

  let idx = 0;
  // Xử lý đặc biệt cho cụm đầu 'qu' và 'gi'
  if (
    n >= 3 &&
    lowerArr[0] === 'q' &&
    lowerArr[1] === 'u' &&
    Boolean(CHAR_TO_BASE_AND_TONE[baseChars[2]])
  ) {
    idx = 2;
  } else if (
    n >= 3 &&
    lowerArr[0] === 'g' &&
    lowerArr[1] === 'i' &&
    Boolean(CHAR_TO_BASE_AND_TONE[baseChars[2]])
  ) {
    idx = 2;
  } else {
    while (idx < n && !CHAR_TO_BASE_AND_TONE[baseChars[idx]]) {
      idx += 1;
    }
  }

  const onsetEnd = idx;
  const vowelStart = idx;
  while (idx < n && Boolean(CHAR_TO_BASE_AND_TONE[baseChars[idx]])) {
    idx += 1;
  }
  const vowelEnd = idx;

  // Nếu sau cụm phụ âm cuối lại còn nguyên âm khác -> không phải âm tiết đơn Tiếng Việt
  for (let k = vowelEnd; k < n; k += 1) {
    if (CHAR_TO_BASE_AND_TONE[baseChars[k]]) {
      return null;
    }
  }

  const onsetLower = lowerArr.slice(0, onsetEnd).join('');
  const vowelLower = lowerArr.slice(vowelStart, vowelEnd).join('');
  const codaLower = lowerArr.slice(vowelEnd).join('');

  if (!VALID_ONSETS.has(onsetLower)) return null;
  if (!VALID_CODAS.has(codaLower)) return null;
  if (vowelLower && !VALID_VOWEL_CLUSTERS.has(vowelLower)) return null;

  return {
    baseChars,
    lowerArr,
    tone: detectedTone,
    onsetEnd,
    vowelStart,
    vowelEnd,
    onsetLower,
    vowelLower,
    codaLower,
  };
}

/**
 * Tìm vị trí chỉ mục chính xác trong `baseChars` để đặt dấu thanh theo chuẩn chính tả Tiếng Việt.
 */
function findToneTargetIndex(parsed) {
  const { lowerArr, vowelStart, vowelEnd, codaLower } = parsed;
  const vLen = vowelEnd - vowelStart;
  if (vLen <= 0) return -1;
  if (vLen === 1) return vowelStart;

  // Ưu tiên cụm đôi 'ươ' -> dấu luôn nằm trên 'ơ'
  for (let i = vowelStart; i < vowelEnd - 1; i += 1) {
    if (lowerArr[i] === 'ư' && lowerArr[i + 1] === 'ơ') {
      return i + 1;
    }
  }

  // Nếu có nguyên âm mang dấu phụ (ă, â, ê, ô, ơ, ư) -> dấu thanh nằm trên nguyên âm đó
  for (let i = vowelStart; i < vowelEnd; i += 1) {
    if (DIACRITIC_BASES.has(lowerArr[i])) {
      return i;
    }
  }

  // Cụm 3 nguyên âm không dấu phụ (oai, oay, oeo, uyu, uya...) -> đặt ở nguyên âm giữa
  if (vLen === 3) {
    return vowelStart + 1;
  }

  // Cụm 2 nguyên âm: có phụ âm cuối (hoàn, toán, huỳnh) -> nguyên âm thứ 2; âm tiết mở -> nguyên âm thứ 1 (hòa, khỏe, thủy, chào)
  if (codaLower.length > 0) {
    return vowelStart + 1;
  }
  return vowelStart;
}

function composeSyllableWithTone(baseChars, tone) {
  const joined = baseChars.join('');
  if (!tone || tone <= 0) return joined;
  const parsed = parseVietnameseSyllable(joined);
  if (!parsed || parsed.vowelEnd <= parsed.vowelStart) return joined;

  // Âm tiết kết thúc bằng c, ch, p, t chỉ mang dấu sắc (1) hoặc nặng (5)
  if (STOP_CODAS.has(parsed.codaLower) && tone !== 1 && tone !== 5) {
    return null;
  }

  const targetIdx = findToneTargetIndex(parsed);
  if (targetIdx < 0) return joined;

  const out = [...parsed.baseChars];
  out[targetIdx] = applyToneToBase(out[targetIdx], tone);
  return out.join('');
}

/**
 * Khi thêm ký tự thường (nguyên âm tiếp theo hoặc phụ âm cuối như 'n', 'g', 'c', 't') vào một từ
 * đã có sẵn dấu thanh (VD: 'hòa' + 'n' -> 'hoàn', 'tiế' + 'n' -> 'tiến'), tự cân chỉnh lại vị trí dấu.
 */
function rebalanceExistingWordWithAppendedChar(currentWord, rawKey) {
  if (!currentWord || !NON_ASCII_VN_RE.test(currentWord)) return null;
  const candidate = currentWord + rawKey;
  const parsed = parseVietnameseSyllable(candidate);
  if (!parsed || parsed.vowelEnd <= parsed.vowelStart) return null;

  const nextBase = [...parsed.baseChars];
  // Tự nâng 'huơ' -> 'hươ...' khi người dùng gõ tiếp 'u' ('hươu') hoặc phụ âm cuối ('hương', 'hướng', 'hưởng')
  const uHornIdx = parsed.vowelLower.indexOf('uơ');
  if (
    uHornIdx !== -1 &&
    parsed.onsetLower !== 'qu' &&
    (parsed.vowelEnd - parsed.vowelStart > 2 || parsed.codaLower.length > 0)
  ) {
    const pos = parsed.vowelStart + uHornIdx;
    nextBase[pos] = applyCase('ư', nextBase[pos] !== parsed.lowerArr[pos]);
  }

  const rebalanced = composeSyllableWithTone(nextBase, parsed.tone);
  if (rebalanced && rebalanced !== candidate) {
    return { text: rebalanced, isEscape: false };
  }
  return null;
}

/**
 * Biến đổi từ hiện tại `currentWord` khi người dùng gõ thêm 1 ký tự `rawKey` theo chế độ `mode` ('telex' | 'vni').
 * Trả về `{ text: string, isEscape: boolean } | null` (`null` = giữ nguyên hành vi gõ mặc định của trình duyệt).
 */
export function transformWordWithKey(currentWord, rawKey, mode = 'telex') {
  if (!rawKey || rawKey.length !== 1 || mode === 'off') return null;
  const kLow = rawKey.toLowerCase();

  // Trường hợp từ hoàn toàn trống: riêng phím 'w'/'W' ở chế độ Telex gõ tắt ra 'ư'/'Ư'
  if (!currentWord) {
    if (mode === 'telex' && kLow === 'w') {
      return { text: rawKey === 'W' ? 'Ư' : 'ư', isEscape: false };
    }
    return null;
  }

  // Thoát nhanh nếu vừa gõ 'w' ra 'ư' đơn lẻ rồi gõ tiếp 'w' -> trả về 'w'
  if (mode === 'telex' && kLow === 'w' && (currentWord === 'ư' || currentWord === 'Ư')) {
    return { text: currentWord === 'Ư' ? 'W' : 'w', isEscape: true };
  }

  // Trường hợp 'd' + 'd' ngay đầu từ (chưa có nguyên âm) ở Telex hoặc 'd' + '9' ở VNI
  if (
    ((mode === 'telex' && kLow === 'd') || (mode === 'vni' && kLow === '9')) &&
    (currentWord === 'd' || currentWord === 'D')
  ) {
    return { text: currentWord === 'D' ? 'Đ' : 'đ', isEscape: false };
  }
  if (
    ((mode === 'telex' && kLow === 'd') || (mode === 'vni' && kLow === '9')) &&
    (currentWord === 'đ' || currentWord === 'Đ')
  ) {
    return { text: (currentWord === 'Đ' ? 'D' : 'd') + rawKey, isEscape: true };
  }

  const parsed = parseVietnameseSyllable(currentWord);
  if (!parsed) {
    return null;
  }

  const { baseChars, lowerArr, tone, onsetEnd, vowelStart, vowelEnd, vowelLower, codaLower } = parsed;
  const hasVowel = vowelEnd > vowelStart;

  // 1. XỬ LÝ PHỤ ÂM ĐẦU Đ/đ KHI ĐÃ CÓ NGUYÊN ÂM (VD: 'dan' + 'd' -> 'đan', 'đan' + 'd' -> 'dand')
  if ((mode === 'telex' && kLow === 'd') || (mode === 'vni' && kLow === '9')) {
    if (onsetEnd === 1 && lowerArr[0] === 'd') {
      const nextBase = [...baseChars];
      nextBase[0] = applyCase('đ', baseChars[0] === 'D');
      const composed = composeSyllableWithTone(nextBase, tone);
      if (composed) return { text: composed, isEscape: false };
    }
    if (onsetEnd === 1 && lowerArr[0] === 'đ') {
      const nextBase = [...baseChars];
      nextBase[0] = applyCase('d', baseChars[0] === 'Đ');
      const composed = composeSyllableWithTone(nextBase, tone);
      if (composed) return { text: composed + rawKey, isEscape: true };
    }
    return null;
  }

  // 2. XỬ LÝ PHÍM BỎ DẤU THANH (Telex: s, f, r, x, j, z | VNI: 1, 2, 3, 4, 5, 0)
  const toneMap = mode === 'vni' ? VNI_TONE_KEYS : TELEX_TONE_KEYS;
  if (Object.prototype.hasOwnProperty.call(toneMap, kLow)) {
    if (!hasVowel) return null;
    const reqTone = toneMap[kLow];

    if (reqTone === 0) {
      if (tone === 0) return null;
      return { text: baseChars.join(''), isEscape: false };
    }

    // Nếu gõ lặp lại đúng phím thanh đang có -> gỡ thanh và trả lại phím vừa gõ (VD: 'bó' + 's' -> 'bos')
    if (tone === reqTone) {
      return { text: baseChars.join('') + rawKey, isEscape: true };
    }

    const composed = composeSyllableWithTone(baseChars, reqTone);
    if (!composed) return null;
    return { text: composed, isEscape: false };
  }

  // 3. XỬ LÝ DẤU MŨ (^: aa/ee/oo hoặc VNI 6), DẤU Á (ă: aw hoặc VNI 8), DẤU MÓC (ơ/ư: ow/uw/w hoặc VNI 7)
  if (mode === 'telex' && (kLow === 'a' || kLow === 'e' || kLow === 'o')) {
    if (hasVowel) {
      const hatTarget = kLow === 'a' ? 'â' : kLow === 'e' ? 'ê' : 'ô';
      // Tìm từ cuối cụm nguyên âm ngược lên để xử lý chuẩn 'quốc' (qu + o + o), 'tiếng' (t + i + e + ng + e)
      for (let i = vowelEnd - 1; i >= vowelStart; i -= 1) {
        if (lowerArr[i] === kLow) {
          // Ngoại lệ: không biến 'oa' + 'a' thành 'oâ' nếu không hợp lệ, kiểm tra cụm nguyên âm sau biến đổi
          const nextBase = [...baseChars];
          nextBase[i] = applyCase(hatTarget, baseChars[i] !== lowerArr[i]);
          const check = parseVietnameseSyllable(nextBase.join(''));
          if (check) {
            const composed = composeSyllableWithTone(nextBase, tone);
            if (composed) return { text: composed, isEscape: false };
          }
        } else if (lowerArr[i] === hatTarget) {
          // Gõ lặp lần 3 (VD: 'cây' / 'câ' + 'a' -> 'caa', 'xông' / 'xô' + 'o' -> 'xoo')
          const nextBase = [...baseChars];
          const origAscii = PLAIN_ASCII_MAP[baseChars[i]] || kLow;
          nextBase[i] = origAscii;
          const reverted = composeSyllableWithTone(nextBase, tone) || nextBase.join('');
          return { text: reverted + rawKey, isEscape: true };
        }
      }
    }
    return rebalanceExistingWordWithAppendedChar(currentWord, rawKey);
  }

  if (mode === 'vni' && (kLow === '6' || kLow === '7' || kLow === '8')) {
    if (!hasVowel) return null;
    const nextBase = [...baseChars];
    if (kLow === '6') {
      for (let i = vowelEnd - 1; i >= vowelStart; i -= 1) {
        const map6 = { a: 'â', e: 'ê', o: 'ô' };
        const rev6 = { â: 'a', ê: 'e', ô: 'o' };
        if (map6[lowerArr[i]]) {
          nextBase[i] = applyCase(map6[lowerArr[i]], baseChars[i] !== lowerArr[i]);
          if (parseVietnameseSyllable(nextBase.join(''))) {
            const composed = composeSyllableWithTone(nextBase, tone);
            if (composed) return { text: composed, isEscape: false };
          }
          nextBase[i] = baseChars[i];
        } else if (rev6[lowerArr[i]]) {
          nextBase[i] = applyCase(rev6[lowerArr[i]], baseChars[i] !== lowerArr[i]);
          const reverted = composeSyllableWithTone(nextBase, tone) || nextBase.join('');
          return { text: reverted + rawKey, isEscape: true };
        }
      }
    } else if (kLow === '8') {
      for (let i = vowelEnd - 1; i >= vowelStart; i -= 1) {
        if (lowerArr[i] === 'a') {
          nextBase[i] = applyCase('ă', baseChars[i] !== lowerArr[i]);
          if (parseVietnameseSyllable(nextBase.join(''))) {
            const composed = composeSyllableWithTone(nextBase, tone);
            if (composed) return { text: composed, isEscape: false };
          }
          nextBase[i] = baseChars[i];
        } else if (lowerArr[i] === 'ă') {
          nextBase[i] = applyCase('a', baseChars[i] !== lowerArr[i]);
          const reverted = composeSyllableWithTone(nextBase, tone) || nextBase.join('');
          return { text: reverted + rawKey, isEscape: true };
        }
      }
    } else if (kLow === '7') {
      const uoIdx = vowelLower.indexOf('uo');
      const uoHornIdx = vowelLower.indexOf('ưo');
      const uHornOIdx = vowelLower.indexOf('uơ');
      if (uoIdx !== -1 || uoHornIdx !== -1 || uHornOIdx !== -1) {
        const pos = vowelStart + Math.max(uoIdx, uoHornIdx, uHornOIdx);
        nextBase[pos] = applyCase('ư', baseChars[pos] !== lowerArr[pos]);
        nextBase[pos + 1] = applyCase('ơ', baseChars[pos + 1] !== lowerArr[pos + 1]);
        const composed = composeSyllableWithTone(nextBase, tone);
        if (composed) return { text: composed, isEscape: false };
      }
      if (vowelLower.includes('ươ')) {
        const pos = vowelStart + vowelLower.indexOf('ươ');
        nextBase[pos] = applyCase('u', baseChars[pos] !== lowerArr[pos]);
        nextBase[pos + 1] = applyCase('o', baseChars[pos + 1] !== lowerArr[pos + 1]);
        const reverted = composeSyllableWithTone(nextBase, tone) || nextBase.join('');
        return { text: reverted + rawKey, isEscape: true };
      }
      for (let i = vowelEnd - 1; i >= vowelStart; i -= 1) {
        if (lowerArr[i] === 'o' || lowerArr[i] === 'u') {
          const hTarget = lowerArr[i] === 'o' ? 'ơ' : 'ư';
          nextBase[i] = applyCase(hTarget, baseChars[i] !== lowerArr[i]);
          if (parseVietnameseSyllable(nextBase.join(''))) {
            const composed = composeSyllableWithTone(nextBase, tone);
            if (composed) return { text: composed, isEscape: false };
          }
          nextBase[i] = baseChars[i];
        } else if (lowerArr[i] === 'ơ' || lowerArr[i] === 'ư') {
          const rTarget = lowerArr[i] === 'ơ' ? 'o' : 'u';
          nextBase[i] = applyCase(rTarget, baseChars[i] !== lowerArr[i]);
          const reverted = composeSyllableWithTone(nextBase, tone) || nextBase.join('');
          return { text: reverted + rawKey, isEscape: true };
        }
      }
    }
    return null;
  }

  // 4. XỬ LÝ PHÍM 'w' TRONG TELEX (aw -> ă, ow -> ơ, uw -> ư, uo + w -> ươ, phụ âm + w -> phụ âm + ư)
  if (mode === 'telex' && kLow === 'w') {
    // Chưa có nguyên âm nhưng có phụ âm đầu hợp lệ (VD: 'nh' + 'w' -> 'như', 't' + 'w' -> 'tư')
    if (!hasVowel && codaLower.length === 0) {
      const nextBase = [...baseChars, applyCase('ư', rawKey === 'W')];
      if (parseVietnameseSyllable(nextBase.join(''))) {
        return { text: nextBase.join(''), isEscape: false };
      }
      return null;
    }

    const nextBase = [...baseChars];

    // Thoát phím lặp 'ww' cho các nguyên âm vừa móc/á ('ă' -> 'aw', 'ơ' -> 'ow', 'ư' -> 'uw' hoặc 'w', 'ươ' -> 'uow')
    if (vowelLower.includes('ươ')) {
      const pos = vowelStart + vowelLower.indexOf('ươ');
      nextBase[pos] = applyCase('u', baseChars[pos] !== lowerArr[pos]);
      nextBase[pos + 1] = applyCase('o', baseChars[pos + 1] !== lowerArr[pos + 1]);
      const reverted = composeSyllableWithTone(nextBase, tone) || nextBase.join('');
      return { text: reverted + rawKey, isEscape: true };
    }

    // Ưu tiên biến đổi cặp 'uo' / 'uô' / 'ưo' / 'uơ' -> 'ươ' (VD: 'nguoi' + 'w' -> 'ngươi', 'thuong' + 'w' -> 'thương', 'duoc' + 'w' -> 'dươc')
    for (const pair of ['uo', 'uô', 'ưo', 'uơ']) {
      const relPos = vowelLower.indexOf(pair);
      if (relPos !== -1) {
        const pos = vowelStart + relPos;
        // Riêng 'huơ' giữ 'huơ' nếu không có âm cuối/nguyên âm sau, còn lại chuyển sang 'ươ'
        if (parsed.onsetLower === 'h' && vowelLower === 'uo' && codaLower === '') {
          nextBase[pos + 1] = applyCase('ơ', baseChars[pos + 1] !== lowerArr[pos + 1]);
        } else {
          nextBase[pos] = applyCase('ư', baseChars[pos] !== lowerArr[pos]);
          nextBase[pos + 1] = applyCase('ơ', baseChars[pos + 1] !== lowerArr[pos + 1]);
        }
        if (parseVietnameseSyllable(nextBase.join(''))) {
          const composed = composeSyllableWithTone(nextBase, tone);
          if (composed) return { text: composed, isEscape: false };
        }
      }
    }

    // Xử lý 'oa' + 'w' -> 'oă' (VD: 'hoac' + 'w' -> 'hoăc', 'xoan' + 'w' -> 'xoăn')
    if (vowelLower === 'oa') {
      const posA = vowelStart + 1;
      nextBase[posA] = applyCase('ă', baseChars[posA] !== lowerArr[posA]);
      if (parseVietnameseSyllable(nextBase.join(''))) {
        const composed = composeSyllableWithTone(nextBase, tone);
        if (composed) return { text: composed, isEscape: false };
      }
      nextBase[posA] = baseChars[posA];
    }

    // Xử lý đơn lẻ a -> ă, o -> ơ, u -> ư (hoặc thoát ngược lại khi gõ 'w' lần 2)
    for (let i = vowelEnd - 1; i >= vowelStart; i -= 1) {
      const chLow = lowerArr[i];
      if (chLow === 'a' || chLow === 'o' || chLow === 'u') {
        // Trong cụm 'ua' mở (VD: 'mua'), 'w' biến 'u' -> 'ư' ('mưa'); trong 'uan'/'uat' (VD: 'tuan'), 'w' biến 'a' -> 'ă' ('tuăn') hoặc không đổi
        if (vowelLower === 'ua' && codaLower === '' && i === vowelStart + 1) {
          continue;
        }
        const wTarget = chLow === 'a' ? 'ă' : chLow === 'o' ? 'ơ' : 'ư';
        nextBase[i] = applyCase(wTarget, baseChars[i] !== lowerArr[i]);
        if (parseVietnameseSyllable(nextBase.join(''))) {
          const composed = composeSyllableWithTone(nextBase, tone);
          if (composed) return { text: composed, isEscape: false };
        }
        nextBase[i] = baseChars[i];
      } else if (chLow === 'ă' || chLow === 'ơ' || chLow === 'ư') {
        const revAscii = chLow === 'ă' ? 'a' : chLow === 'ơ' ? 'o' : 'u';
        nextBase[i] = applyCase(revAscii, baseChars[i] !== lowerArr[i]);
        const reverted = composeSyllableWithTone(nextBase, tone) || nextBase.join('');
        return { text: reverted + rawKey, isEscape: true };
      }
    }
    return null;
  }

  // 5. KÝ TỰ THƯỜNG (nguyên âm hoặc phụ âm cuối nối tiếp): tự cân đối lại vị trí dấu thanh nếu từ đã có dấu
  return rebalanceExistingWordWithAppendedChar(currentWord, rawKey);
}

/**
 * Xử lý trọn vẹn 1 phím gõ `ch` trên từ đang gõ `currentWord`, bao gồm cả cơ chế
 * **Tự động khôi phục từ tiếng Anh / từ ngoại lai** (VD: `master`, `normal`, `server`, `web`, `custom`, `video`, `youtube`)
 * khi người dùng gõ nối tiếp sang cấu trúc không phải âm tiết Tiếng Việt.
 *
 * `wordSession` lưu `{ raw: string, transformed: boolean, escaped: boolean }` của từ hiện tại.
 */
export function applyKeystrokeToWordSession(currentWord, ch, mode, wordSession) {
  const session = wordSession || { raw: currentWord, transformed: false, escaped: false };

  if (session.escaped) {
    return {
      replaced: false,
      text: currentWord + ch,
      nextSession: { raw: session.raw + ch, transformed: false, escaped: true },
    };
  }

  const res = transformWordWithKey(currentWord, ch, mode);
  if (res) {
    return {
      replaced: true,
      text: res.text,
      nextSession: {
        raw: session.raw + ch,
        transformed: !res.isEscape,
        escaped: Boolean(res.isEscape),
      },
    };
  }

  const nextRaw = session.raw + ch;
  const appended = currentWord + ch;

  // Nếu trước đó trong từ này đã từng biến đổi dấu/móc nhưng khi gõ thêm chữ cái mới lại không còn là âm tiết Tiếng Việt hợp lệ
  // (VD: 'má' + 't' -> 'mát' + 'e' -> 'máte' -> khôi phục 'maste' -> 'master'; 'ư' + 'e' -> 'we' -> 'web'; 'nỏm' + 'a' -> 'norma' -> 'normal')
  if (session.transformed && NON_ASCII_VN_RE.test(appended) && !parseVietnameseSyllable(appended)) {
    return {
      replaced: true,
      text: nextRaw,
      nextSession: { raw: nextRaw, transformed: false, escaped: true },
    };
  }

  return {
    replaced: false,
    text: appended,
    nextSession: {
      raw: nextRaw,
      transformed: session.transformed,
      escaped: false,
    },
  };
}

/**
 * Kiểm tra phần tử DOM có phải ô nhập văn bản Tiếng Việt hợp lệ hay không
 * (tự động loại trừ ô nhập License Key, Mã máy HWID, URL, Email, Số, Mật khẩu).
 */
export function isEligibleVietnameseInput(el) {
  if (!el || el.disabled || el.readOnly) return false;
  if (el.dataset?.noVnIme === 'true') return false;
  if (el.closest?.('[data-no-vn-ime="true"]')) return false;

  const tag = (el.tagName || '').toUpperCase();
  if (el.classList?.contains('mono')) return false;

  if (tag === 'TEXTAREA') {
    const ph = (el.getAttribute('placeholder') || '').toUpperCase();
    if (ph.includes('CHAO1')) return false;
    return true;
  }

  if (tag === 'INPUT') {
    const type = (el.getAttribute('type') || 'text').toLowerCase();
    if (!['text', 'search', ''].includes(type)) return false;
    const ph = (el.getAttribute('placeholder') || '').toUpperCase();
    if (ph.includes('CS-') || ph.includes('CHAO1') || ph.includes('HTTP://') || ph.includes('HTTPS://')) {
      return false;
    }
    return true;
  }

  return false;
}

/**
 * Cập nhật giá trị ô nhập liệu tương thích 100% với React Controlled Components (`_valueTracker`)
 * để con trỏ không bao giờ bị nhảy về cuối dòng khi gõ sửa ở giữa câu thoại.
 */
export function setReactCompatibleInputValue(el, nextValue, nextCaretPos) {
  const proto =
    el.tagName === 'TEXTAREA'
      ? window.HTMLTextAreaElement?.prototype
      : window.HTMLInputElement?.prototype;
  const descriptor = proto ? Object.getOwnPropertyDescriptor(proto, 'value') : null;

  if (descriptor && typeof descriptor.set === 'function') {
    descriptor.set.call(el, nextValue);
  } else {
    el.value = nextValue;
  }

  if (typeof nextCaretPos === 'number') {
    try {
      el.setSelectionRange(nextCaretPos, nextCaretPos);
    } catch {
      // ignore on unsupported input types
    }
  }

  el.dispatchEvent(new Event('input', { bubbles: true }));
}

export function loadSavedVnImeMode() {
  try {
    const saved = localStorage.getItem(VN_IME_STORAGE_KEY);
    if (saved && ['telex', 'vni', 'off'].includes(saved)) {
      return saved;
    }
  } catch {
    // ignore storage restriction
  }
  return 'telex';
}

export function saveVnImeMode(mode) {
  const clean = ['telex', 'vni', 'off'].includes(mode) ? mode : 'telex';
  try {
    localStorage.setItem(VN_IME_STORAGE_KEY, clean);
  } catch {
    // ignore
  }
  if (typeof window !== 'undefined') {
    window.__chaos_vn_ime_mode = clean;
    window.dispatchEvent(new CustomEvent('chaostudio-vn-ime-changed', { detail: clean }));
  }
  return clean;
}

/**
 * Đăng ký bộ lắng nghe `beforeinput` toàn cục trên `document` cho toàn bộ ứng dụng ChaoStudio.
 * Tự động nhường 100% khi phát hiện bộ gõ hệ điều hành (UniKey / EVKey / Windows IME) đang hoạt động.
 */
export function attachGlobalVietnameseIme() {
  if (typeof document === 'undefined') return () => {};

  let isInternalDispatch = false;
  let lastExternalVnTs = 0;
  let activeWordSession = null; // { el, wordStart, raw, transformed, escaped }
  let pendingNonCancelableFix = null; // { el, nextVal, nextCaret }

  const onCompositionStart = () => {
    lastExternalVnTs = Date.now();
  };

  const onKeyDownShortcut = (e) => {
    // Phím tắt nhanh Alt + Z để bật / chuyển chế độ Bộ gõ Tiếng Việt ngay khi đang soạn thoại
    if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'z' || e.key === 'Z')) {
      e.preventDefault();
      const cur = window.__chaos_vn_ime_mode || loadSavedVnImeMode();
      const next = cur === 'telex' ? 'vni' : cur === 'vni' ? 'off' : 'telex';
      saveVnImeMode(next);
      activeWordSession = null;
      return;
    }
    // Đặt lại phiên từ khi người dùng nhấn Hoàn tác / Làm lại (Ctrl+Z, Ctrl+Y, Ctrl+Shift+Z)
    if ((e.ctrlKey || e.metaKey) && ['z', 'Z', 'y', 'Y'].includes(e.key)) {
      activeWordSession = null;
      return;
    }
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) {
      activeWordSession = null;
    }
  };

  const onExternalResetSession = () => {
    activeWordSession = null;
  };

  const onPointerDown = () => {
    activeWordSession = null;
  };

  const onBeforeInput = (e) => {
    if (isInternalDispatch) return;
    if (e.isComposing || e.inputType === 'insertCompositionText') {
      lastExternalVnTs = Date.now();
      return;
    }

    const mode = window.__chaos_vn_ime_mode || loadSavedVnImeMode();
    if (mode === 'off') return;

    const el = e.target;
    if (!isEligibleVietnameseInput(el)) return;

    if (e.inputType !== 'insertText' || typeof e.data !== 'string' || e.data.length !== 1) {
      activeWordSession = null;
      return;
    }

    const ch = e.data;

    // Nếu hệ điều hành / UniKey / EVKey trực tiếp gửi ký tự Tiếng Việt dựng sẵn -> ghi nhận bộ gõ ngoài đang hoạt động
    if (NON_ASCII_VN_RE.test(ch)) {
      lastExternalVnTs = Date.now();
      activeWordSession = null;
      return;
    }

    // Ký tự ngắt từ (khoảng trắng, dấu câu...) -> đặt lại phiên từ hiện tại
    if (!WORD_CHAR_RE.test(ch) && !(mode === 'vni' && /[0-9]/.test(ch))) {
      activeWordSession = null;
      return;
    }

    // Nếu UniKey bên ngoài vừa trực tiếp xuất ký tự Tiếng Việt trong vòng 1.8 giây gần nhất -> nhường hoàn toàn cho UniKey
    if (Date.now() - lastExternalVnTs < 1800) {
      return;
    }

    const selStart = el.selectionStart;
    const selEnd = el.selectionEnd;
    if (typeof selStart !== 'number' || selStart !== selEnd) {
      activeWordSession = null;
      return;
    }

    const fullVal = el.value || '';
    let wordStart = selStart;
    while (wordStart > 0 && WORD_CHAR_RE.test(fullVal[wordStart - 1])) {
      wordStart -= 1;
    }

    // Nếu có chữ cái ngay phía sau con trỏ (đang chèn vào giữa một từ có sẵn), lấy trọn từ hoặc đặt lại session
    const currentWord = fullVal.slice(wordStart, selStart);

    const prevSession =
      activeWordSession &&
      activeWordSession.el === el &&
      activeWordSession.wordStart === wordStart &&
      selStart >= wordStart
        ? activeWordSession
        : {
            el,
            wordStart,
            raw: currentWord,
            transformed: NON_ASCII_VN_RE.test(currentWord),
            escaped: false,
          };

    if (selStart === wordStart) {
      prevSession.raw = '';
      prevSession.transformed = false;
      prevSession.escaped = false;
    }

    const outcome = applyKeystrokeToWordSession(currentWord, ch, mode, prevSession);
    activeWordSession = {
      el,
      wordStart,
      ...outcome.nextSession,
    };

    if (!outcome.replaced || outcome.text === currentWord + ch) {
      return;
    }

    const nextVal = fullVal.slice(0, wordStart) + outcome.text + fullVal.slice(selEnd);
    const nextCaret = wordStart + outcome.text.length;

    if (e.cancelable) {
      e.preventDefault();
      isInternalDispatch = true;
      try {
        // Ưu tiên thay thế qua `execCommand('insertText')` để bảo toàn 100% ngăn xếp Hoàn tác (Ctrl + Z) gốc của trình duyệt trên mọi ô nhập liệu
        let appliedViaExec = false;
        try {
          if (document.activeElement !== el) el.focus();
          el.setSelectionRange(wordStart, selEnd);
          if (typeof document.execCommand === 'function') {
            appliedViaExec = document.execCommand('insertText', false, outcome.text);
          }
        } catch {
          appliedViaExec = false;
        }
        if (!appliedViaExec || el.value !== nextVal) {
          setReactCompatibleInputValue(el, nextVal, nextCaret);
        } else {
          try {
            el.setSelectionRange(nextCaret, nextCaret);
          } catch {
            // ignore
          }
        }
      } finally {
        isInternalDispatch = false;
      }
    } else {
      pendingNonCancelableFix = { el, nextVal, nextCaret };
    }
  };

  const onCaptureInputFallback = () => {
    if (!pendingNonCancelableFix || isInternalDispatch) return;
    const { el, nextVal, nextCaret } = pendingNonCancelableFix;
    pendingNonCancelableFix = null;
    const proto =
      el.tagName === 'TEXTAREA'
        ? window.HTMLTextAreaElement?.prototype
        : window.HTMLInputElement?.prototype;
    const descriptor = proto ? Object.getOwnPropertyDescriptor(proto, 'value') : null;
    if (descriptor && typeof descriptor.set === 'function') {
      descriptor.set.call(el, nextVal);
    } else {
      el.value = nextVal;
    }
    try {
      el.setSelectionRange(nextCaret, nextCaret);
    } catch {
      // ignore
    }
  };

  window.__chaos_vn_ime_mode = loadSavedVnImeMode();
  window.addEventListener('chaostudio-vn-ime-reset', onExternalResetSession);
  document.addEventListener('compositionstart', onCompositionStart, true);
  document.addEventListener('keydown', onKeyDownShortcut, true);
  document.addEventListener('mousedown', onPointerDown, true);
  document.addEventListener('beforeinput', onBeforeInput, true);
  document.addEventListener('input', onCaptureInputFallback, true);

  return () => {
    window.removeEventListener('chaostudio-vn-ime-reset', onExternalResetSession);
    document.removeEventListener('compositionstart', onCompositionStart, true);
    document.removeEventListener('keydown', onKeyDownShortcut, true);
    document.removeEventListener('mousedown', onPointerDown, true);
    document.removeEventListener('beforeinput', onBeforeInput, true);
    document.removeEventListener('input', onCaptureInputFallback, true);
  };
}
