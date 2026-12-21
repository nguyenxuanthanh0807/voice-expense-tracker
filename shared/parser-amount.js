// =====================================================
// PARSER-AMOUNT — parse số tiền tiếng Việt (hàm thuần)
// MODULE DÙNG CHUNG: browser window.ParserAmount + test Node (require)
// =====================================================
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ParserAmount = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

// ---- Từ điển số tiếng Việt ----
const UNITS = {
  'không': 0, 'linh': 0, 'lẻ': 0,
  'một': 1, 'mốt': 1,
  'hai': 2,
  'ba': 3,
  'bốn': 4, 'tư': 4,
  'năm': 5, 'lăm': 5, 'nhăm': 5,
  'sáu': 6,
  'bảy': 7,
  'tám': 8,
  'chín': 9
};
const SCALES = {
  'trăm': 100,
  'nghìn': 1000, 'ngàn': 1000, 'k': 1000,
  'triệu': 1000000, 'tr': 1000000,
  'tỷ': 1000000000, 'tỉ': 1000000000
};

/**
 * Có dấu hiệu số âm không? ("-50k", "âm 50 nghìn", "trừ 15.000")
 */
function isNegative(t) {
  return /(^|\s)[-−–]\s*\d/.test(t) || /(^|\s)(âm|trừ)(?=\s|$|\d)/.test(t);
}

// ---- Tiền lóng / vùng miền ----
// Quy ước: xị = 100k, củ/trẹo = 1 triệu, lít = 100k.
// 'tỏi' cố tình bỏ qua vì dễ nhầm với củ tỏi.
const NUM_WORD = '(?:một|hai|ba|bốn|tư|năm|lăm|nhăm|sáu|bảy|tám|chín|\\d+|nửa)';
const LITERAL_FOOD = '(?:cà rốt|khoai|sắn|hành|tỏi|gừng|chuối|mía|dứa|sen|năng|ấu|dền|cải|bí|mướp|đậu)';
const LITERAL_LIQUID = '(?:xăng|dầu|nhớt|nước|sữa|bia|rượu|gas)';

/** Thay 1 cụm từ nguyên vẹn (tránh đụng giữa từ) */
function replaceWord(t, from, to) {
  return t.replace(new RegExp(`(^|\\s)${from}(?=\\s|$|[.,!?])`, 'g'), `$1${to}`);
}

/** Chuẩn hoá tiền lóng; giữ nghĩa đen của "lít xăng" / "củ cà rốt" */
function normalizeMoneySlang(t) {
  t = t.replace(/(^|\s)xị(?=\s|$|[.,!?])/g, '$1trăm nghìn');
  t = t.replace(
    new RegExp(`(^|\\s)(${NUM_WORD}\\s+)(củ|trẹo)(?!\\s+${LITERAL_FOOD})(?=\\s|$|[.,!?])`, 'g'),
    '$1$2triệu'
  );
  t = t.replace(/(^|\s)(củ|trẹo)(?=\s+rưỡi\b)/g, '$1triệu');
  t = t.replace(
    new RegExp(`(^|\\s)lít(?!\\s+${LITERAL_LIQUID})(?=\\s|$|[.,!?])`, 'g'),
    '$1trăm nghìn'
  );
  return t;
}

/** "nửa triệu" = 500k, "nửa xị" = 50k... */
function applyNua(t) {
  const pairs = [
    ['nửa trăm nghìn', 'năm mươi nghìn'],
    ['nửa triệu', 'năm trăm nghìn'],
    ['nửa trăm', 'năm mươi'],
    ['nửa nghìn', 'năm trăm'],
    ['nửa ngàn', 'năm trăm'],
    ['nửa tỷ', 'năm trăm triệu'],
    ['nửa tỉ', 'năm trăm triệu']
  ];
  for (const [from, to] of pairs) t = replaceWord(t, from, to);
  return t;
}

/** "một triệu rưỡi" = 1.5M, "một trăm rưỡi" = 150k... */
function applyRuoi(t) {
  const pairs = [
    ['trăm nghìn', 'năm mươi nghìn'],
    ['triệu', 'năm trăm nghìn'],
    ['nghìn', 'năm trăm'],
    ['ngàn', 'năm trăm'],
    ['tỷ', 'năm trăm triệu'],
    ['tỉ', 'năm trăm triệu'],
    ['trăm', 'năm mươi'],
    ['chục', 'năm']
  ];
  for (const [scale, add] of pairs) {
    t = t.replace(
      new RegExp(`(^|\\s)${scale}\\s+rưỡi(?=\\s|$|[.,!?])`, 'g'),
      `$1${scale} ${add}`
    );
  }
  return t;
}

/** Số rút gọn kiểu nói: "một trăm hai" = 120k, "một triệu hai" = 1.2M... */
function applyShorthand(t) {
  const D = '(?:một|hai|ba|bốn|tư|năm|lăm|nhăm|sáu|bảy|tám|chín|\\d)';
  // Miền Nam: "một trăm mốt/tư/lăm" = 110/140/150
  t = t.replace(/(^|\s)trăm\s+mốt(?=\s|$|[.,!?])/g, '$1trăm mười');
  t = t.replace(/(^|\s)trăm\s+tư(?=\s|$|[.,!?])/g, '$1trăm bốn mươi');
  t = t.replace(/(^|\s)trăm\s+(lăm|nhăm)(?=\s|$|[.,!?])/g, '$1trăm năm mươi');
  // "trăm hai" → "trăm hai mươi" (không đụng "hai mươi", "lẻ/linh")
  t = t.replace(
    new RegExp(`(^|\\s)trăm\\s+(${D})(?!\\s*(mươi|lẻ|linh|mốt|tư|nhăm|lăm))`, 'g'),
    '$1trăm $2 mươi'
  );
  // "triệu hai" → "triệu hai trăm nghìn"
  t = t.replace(
    new RegExp(`(^|\\s)triệu\\s+(${D})(?!\\s*(trăm|mươi|nghìn|ngàn|lẻ|linh|mốt|tư|nhăm|lăm))`, 'g'),
    '$1triệu $2 trăm nghìn'
  );
  // "triệu hai trăm" → "triệu hai trăm nghìn" (trừ khi đã có nghìn/lẻ/linh)
  t = t.replace(
    new RegExp(`(^|\\s)triệu\\s+(${D})\\s+trăm(?!\\s*(nghìn|ngàn|lẻ|linh))`, 'g'),
    '$1triệu $2 trăm nghìn'
  );
  // "nghìn hai" → "nghìn hai trăm"
  t = t.replace(
    new RegExp(`(^|\\s)(nghìn|ngàn)\\s+(${D})(?!\\s*(trăm|mươi|nghìn|ngàn|lẻ|linh|mốt|tư|nhăm|lăm))`, 'g'),
    '$1$2 $3 trăm'
  );
  return t;
}

/**
 * Parse một chuỗi số tiếng Việt (đã chuẩn hóa) thành số.
 * Hỗ trợ: "năm mươi nghìn", "sáu trăm năm mươi nghìn",
 *         "chín lăm k", "hai triệu", "50 nghìn", "95000", "95.000",
 *         "hai chục", "ba chục nghìn", "2 chục",
 *         số âm: "-50k", "âm 50 nghìn", "trừ 15.000"
 */
function parseAmount(text) {
  if (!text) return 0;
  // ASR hay nhầm "chục" thành "chúc"/"chuc" — chuẩn hoá trước khi parse số.
  const t = ' ' + text.toLowerCase()
    .replace(/\bchúc\b/g, 'chục')
    .replace(/\bchuc\b/g, 'chục')
    .replace(/\s+/g, ' ').trim() + ' ';
  const value = parsePositiveAmount(t);
  return isNegative(t) ? -value : value;
}

/** Phần parse số dương (không xét dấu) */
function parsePositiveAmount(t) {
  t = normalizeMoneySlang(t);
  t = applyNua(t);
  t = applyRuoi(t);
  t = applyShorthand(t);

  // 1) "1tr2", "1tr5" → 1.2tr, 1.5tr
  const trShort = t.match(/(\d+)\s*tr\s*(\d)/);
  if (trShort) {
    const base = parseInt(trShort[1], 10);
    const frac = parseInt(trShort[2], 10) / 10;
    return Math.round((base + frac) * 1000000);
  }

  // 2) Số có dấu chấm/phẩy kiểu 95.000 / 95,000 / 1.500.000
  const dotted = t.match(/(\d{1,3}(?:[.,]\d{3})+)/);
  if (dotted) {
    const n = parseInt(dotted[1].replace(/[.,]/g, ''), 10);
    if (n >= 1000) return n;
  }

  // 3) Số + đơn vị: "50 nghìn", "95k", "2 triệu", "500tr"
  const numUnit = t.match(/(\d+(?:[.,]\d+)?)\s*(nghìn|ngàn|k|triệu|tr|tỷ|tỉ)\b/);
  if (numUnit) {
    const n = parseFloat(numUnit[1].replace(',', '.'));
    const unit = numUnit[2];
    const mult = SCALES[unit] || 1;
    return Math.round(n * mult);
  }

  // 4) Số trần: "95000", "50"
  const plain = t.match(/(\d{2,})/);
  if (plain) {
    const n = parseInt(plain[1], 10);
    // Nếu số nhỏ (vd "50", "95") coi như nghìn
    if (n < 1000 && n >= 10) return n * 1000;
    return n;
  }

  // 5) Chữ tiếng Việt: "năm mươi nghìn", "sáu trăm năm mươi nghìn"
  const wordAmount = parseVietnameseWords(t);
  if (wordAmount > 0) {
    // Giống số trần: "hai chục"/"năm mươi" trong ngữ cảnh tiền = 20.000/50.000
    if (wordAmount < 1000 && wordAmount >= 10) return wordAmount * 1000;
    return wordAmount;
  }

  return 0;
}

/**
 * Parse chuỗi số bằng chữ tiếng Việt.
 * "sáu trăm năm mươi nghìn" = 650000
 * "chín lăm k" = 95000
 * "một triệu hai trăm nghìn" = 1200000
 */
function parseVietnameseWords(text) {
  const tokens = text
    .toLowerCase()
    .replace(/[.,]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  const BIG = {
    'nghìn': 1000, 'ngàn': 1000, 'k': 1000,
    'triệu': 1000000, 'tr': 1000000,
    'tỷ': 1000000000, 'tỉ': 1000000000
  };

  let total = 0;   // tổng đã nhân scale lớn
  let seg = 0;     // giá trị đoạn hiện tại (hàng trăm/mươi)
  let cd = 0;      // chữ số đang giữ
  let matched = false;

  for (let idx = 0; idx < tokens.length; idx++) {
    const w = tokens[idx];

    // "2 chục", "2 chục nghìn": số Ả Rập đứng trước đơn vị chục/trăm/nghìn...
    if (/^\d+$/.test(w)) {
      const next = tokens[idx + 1] || '';
      if (next === 'chục' || next === 'mươi' || next === 'trăm' || next in BIG) {
        cd = Number(w);
        matched = true;
      }
      continue;
    }

    if (w in UNITS) {
      if ((w === 'lăm' || w === 'nhăm') && cd > 0) {
        cd = cd * 10 + 5;              // "chín lăm" = 95
      } else if (w === 'mốt' && cd > 0) {
        cd = cd * 10 + 1;              // "hai mốt" = 21
      } else {
        cd = UNITS[w];
      }
      matched = true;
    } else if (w === 'mười' || w === 'mươi' || w === 'chục') {
      seg += (cd > 0 ? cd : 1) * 10;   // "năm mươi"/"năm chục" = 50
      cd = 0;
      matched = true;
    } else if (w === 'trăm') {
      seg += (cd > 0 ? cd : 1) * 100;  // "sáu trăm" = 600
      cd = 0;
      matched = true;
    } else if (w in BIG) {
      let d = seg + cd;
      if (d === 0) d = 1;
      total += d * BIG[w];             // nhân scale lớn
      seg = 0;
      cd = 0;
      matched = true;
    }
  }

  total += seg + cd;
  return matched ? total : 0;
}

  return { parseAmount };
});
