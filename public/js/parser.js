// =====================================================
// VIETNAMESE VOICE PARSER
// "mì cay 50 nghìn anh trả" → {amount:50000, payer:'anh', category:'mì cay'}
// =====================================================

const Parser = (function () {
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

  // ---- Người trả ----
  function extractPayer(text) {
    const t = ' ' + text.toLowerCase() + ' ';
    const hasAnh = /\banh\b/.test(t);
    const hasEm = /\bem\b/.test(t);
    if (hasAnh && !hasEm) return 'anh';
    if (hasEm && !hasAnh) return 'em';
    if (hasAnh && hasEm) {
      // "anh trả" / "em trả"
      if (/anh\s+trả/.test(t)) return 'anh';
      if (/em\s+trả/.test(t)) return 'em';
      return 'anh';
    }
    return 'em';
  }

  // ---- Ngày ----
  // Ưu tiên ngày do server tính theo giờ VN (window.SERVER_DATES) để không bị
  // lệch ngày khi điện thoại đặt múi giờ khác. Không có thì lấy giờ máy.
  function serverDates() {
    const s = (typeof window !== 'undefined' && window.SERVER_DATES) || {};
    const pick = (v, offsetDays) => {
      const m = String(v || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
      if (m) return { d: Number(m[1]), mo: Number(m[2]), y: Number(m[3]) };
      const d = new Date(Date.now() + offsetDays * 86400000);
      return { d: d.getDate(), mo: d.getMonth() + 1, y: d.getFullYear() };
    };
    return { today: pick(s.today, 0), yesterday: pick(s.yesterday, -1) };
  }

  function partsToDate(p) {
    return `${p.d}/${p.mo}/${p.y}`;
  }

  const wk = () => (typeof window !== 'undefined' && window.WeekLabels) ||
    (typeof require === 'function' ? require('../../shared/week.js') : null);

  /**
   * Tháng của tab đang mở (server render `window.SHEET_MONTH`).
   * null = tab không phải tab tháng (du lịch, bản sao staging…).
   */
  function tabMonth() {
    const v = (typeof window !== 'undefined' && window.SHEET_MONTH) || null;
    if (!v) return null;
    const month = Number(v.month);
    const year = Number(v.year);
    if (!(month >= 1 && month <= 12) || !(year > 1900)) return null;
    return { month, year };
  }

  /** Cộng/trừ ngày trên {d,m,y} (dùng UTC để qua tháng/năm vẫn đúng) */
  function shiftDateParts(p, days) {
    const d = new Date(Date.UTC(p.y, p.mo - 1, p.d + days));
    return { d: d.getUTCDate(), mo: d.getUTCMonth() + 1, y: d.getUTCFullYear() };
  }

  function extractDate(text) {
    const t = text.toLowerCase();
    const { today, yesterday } = serverDates();
    const tab = tabMonth();

    // Ngày kiểu nói vùng miền
    if (/\bhôm kia\b/.test(t)) {
      return partsToDate(shiftDateParts(today, -2));
    }
    if (/\b(hôm qua|bữa qua|tối qua|chiều qua|sáng qua|đêm qua)\b/.test(t)) {
      return partsToDate(yesterday);
    }
    if (/\b(hôm nay|ngày hôm nay|bây giờ|hôm ni|bữa nay|sáng nay|trưa nay|chiều nay|tối nay|đêm nay)\b/.test(t)) {
      return partsToDate(today);
    }
    if (/\bngày mốt\b/.test(t)) {
      return partsToDate(shiftDateParts(today, 2));
    }

    // dd/mm/yyyy hoặc dd/mm
    const m = t.match(/(\d{1,2})\s*[\/\-]\s*(\d{1,2})(?:\s*[\/\-]\s*(\d{2,4}))?/);
    if (m) {
      const d = parseInt(m[1], 10);
      const mo = parseInt(m[2], 10);
      // Thiếu năm → năm của tab đang mở (vd ghi "15/3" trong tab THÁNG 3-2027
      // phải ra 15/3/2027); gõ "28/12" trong tab THÁNG 1-2027 → 28/12/2026
      let y = wk().entryYear(d, mo, m[3] ? parseInt(m[3], 10) : null, tab, today.y);
      if (y < 100) y += 2000;
      if (d >= 1 && d <= 31 && mo >= 1 && mo <= 12) {
        return `${d}/${mo}/${y}`;
      }
    }

    // Không nói ngày → tab tháng khác tháng hiện tại (theo tuần) thì cùng ngày trong tháng tab
    const cur = tab ? wk().defaultEntryDate(tab, today) : null;
    if (cur && (cur.m !== today.mo || cur.y !== today.y)) return `${cur.d}/${cur.m}/${cur.y}`;
    return partsToDate(today);
  }

  // ---- Danh mục ----
  const CATEGORY_RULES = [
    { re: /mì cay|mi cay|mỳ cay/, name: 'Mì cay' },
    { re: /bánh tiêu|banh tieu/, name: 'Bánh tiêu' },
    { re: /cơm tấm|com tam/, name: 'Cơm tấm' },
    { re: /hủ tíu|hu tieu|hủ tiếu/, name: 'Hủ tiếu' },
    { re: /bánh mì|banh mi/, name: 'Bánh mì' },
    { re: /cà phê|ca phe|coffee|cafe/, name: 'Cà phê' },
    { re: /trà sữa|tra sua/, name: 'Trà sữa' },
    { re: /xăng|đổ xăng|do xang/, name: 'Xăng' },
    { re: /gửi xe|giu xe|trông xe/, name: 'Gửi xe' },
    { re: /sửa xe|sua xe/, name: 'Sửa xe' },
    { re: /tiền ăn|tien an/, name: 'Tiền ăn' },
    { re: /đi chợ|di cho/, name: 'Đi chợ' },
    { re: /quần áo|áo quần|mua áo|uniqlo/, name: 'Quần áo' },
    { re: /triệt lông|triet long/, name: 'Triệt lông' },
    { re: /khách sạn|khach san|\bks\b/, name: 'Khách sạn' },
    { re: /chạy xe|chay xe|ship|chạy ship/, name: 'Chạy xe' },
    { re: /tiền nhà|tiền trọ|tiền phòng/, name: 'Tiền nhà' },
    { re: /tiền điện|tiền nước|điện nước/, name: 'Điện nước' },
    { re: /đưa mẹ|cho mẹ/, name: 'Đưa mẹ' },
    { re: /cắt tóc|cat toc/, name: 'Cắt tóc' },
    { re: /thuốc|thuoc/, name: 'Thuốc' },
    { re: /ăn sáng|an sang/, name: 'Ăn sáng' },
    { re: /ăn trưa|an trua/, name: 'Ăn trưa' },
    { re: /ăn tối|an toi/, name: 'Ăn tối' }
  ];

  function extractCategory(text) {
    const t = text.toLowerCase();
    for (const rule of CATEGORY_RULES) {
      if (rule.re.test(t)) return rule.name;
    }
    return '';
  }

  // ---- Sửa lỗi nhận diện hay gặp (đồng âm / sai dấu / mất dấu) ----
  // [từ đúng, ...các biến thể hay bị nghe nhầm]
  const CORRECTIONS = [
    ['xăng', 'xang', 'sang', 'săng', 'xàng', 'xắng'],
    ['đổ xăng', 'do xang', 'đổ sang', 'do sang', 'đổ sáng', 'do sáng'],
    ['cơm tấm', 'com tam', 'cơm tâm', 'cơm tám', 'cơm tắm'],
    ['mì cay', 'mi cay', 'mì cai', 'mỳ cay', 'mi cai', 'mì kai'],
    ['bánh mì', 'banh mi', 'bánh mỳ', 'bánh mí', 'banh my'],
    ['bánh tiêu', 'banh tieu', 'bánh tiều'],
    ['cà phê', 'ca phe', 'cà phé', 'cafe', 'cà fê', 'ca fê'],
    ['trà sữa', 'tra sua', 'trà sua', 'trà sửa'],
    ['hủ tiếu', 'hu tiu', 'hủ tíu', 'hũ tiếu', 'hủ tiêu'],
    ['gửi xe', 'gui xe', 'gởi xe', 'gửi se'],
    ['sửa xe', 'sua xe', 'sữa xe'],
    ['tiền ăn', 'tien an'],
    ['đi chợ', 'di cho'],
    ['quần áo', 'quan ao'],
    ['khách sạn', 'khach san'],
    ['tiền nhà', 'tien nha'],
    ['tiền điện', 'tien dien'],
    ['cắt tóc', 'cat toc'],
    ['thuốc', 'thuoc'],
    ['ăn sáng', 'an sang'],
    ['ăn trưa', 'an trua'],
    ['ăn tối', 'an toi'],
    ['đưa mẹ', 'dua me'],
    ['triệt lông', 'triet long'],
    ['chạy ship', 'chay ship', 'chạy síp']
  ];

  const CORRECTION_MAP = (() => {
    const m = {};
    for (const [canon, ...variants] of CORRECTIONS) {
      m[canon.toLowerCase()] = canon;
      for (const v of variants) m[v.toLowerCase()] = canon;
    }
    return m;
  })();

  const stripPunct = (s) => String(s == null ? '' : s).replace(/^[.,!?;:"'()]+|[.,!?;:"'()]+$/g, '');

  /**
   * Sửa các từ hay bị nhận diện sai: "Sang 100.000" → "xăng 100.000".
   * So khớp theo cụm (ưu tiên cụm dài) để không phá câu.
   */
  function correctText(text) {
    const src = String(text == null ? '' : text).trim();
    if (!src) return src;

    const tokens = src.split(/\s+/);
    const out = [];
    let i = 0;
    while (i < tokens.length) {
      let matched = false;
      const maxN = Math.min(3, tokens.length - i);
      for (let n = maxN; n >= 1; n--) {
        const gram = tokens.slice(i, i + n).map(stripPunct).join(' ').toLowerCase();
        const canon = gram ? CORRECTION_MAP[gram] : null;
        if (canon) {
          out.push(canon);
          i += n;
          matched = true;
          break;
        }
      }
      if (!matched) {
        out.push(tokens[i]);
        i++;
      }
    }
    return out.join(' ');
  }

  /**
   * Parse toàn bộ câu nói
   */
  function parse(transcript) {
    const text = correctText(transcript);
    const lower = text.toLowerCase();

    const isIncome = /thu nhập|thu nhap|lương|luong|nhận được|nhan duoc|tiền về|tien ve|doanh thu/.test(lower);

    return {
      date: extractDate(text),
      amount: parseAmount(text),
      payer: extractPayer(text),
      category: extractCategory(text),
      note: text, // giữ nguyên câu nói làm ghi chú
      type: isIncome ? 'income' : 'expense',
      // 'keyword': người dùng nói rõ thu nhập — được phép đổi bảng đang chọn.
      // 'default': app đoán là chi phí — KHÔNG được tự đổi bảng người dùng đang mở.
      typeSource: isIncome ? 'keyword' : 'default',
      tab: isIncome ? 'income_tracking' : 'expense_detail'
    };
  }

  return { parse, parseAmount, correctText };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = Parser;
}
