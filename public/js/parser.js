// =====================================================
// VIETNAMESE VOICE PARSER
// "mì cay 50 nghìn anh trả" → {amount:50000, payer:'anh', category:'mì cay'}
// =====================================================

const ParserDict = (typeof window !== 'undefined' && window.ParserDict) ||
  (typeof require === 'function' ? require('../../shared/parser-dict.js') : null);
const ParserAmount = (typeof window !== 'undefined' && window.ParserAmount) ||
  (typeof require === 'function' ? require('../../shared/parser-amount.js') : null);

const Parser = (function () {
  const parseAmount = ParserAmount.parseAmount;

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
  const CATEGORY_RULES = ParserDict.CATEGORY_RULES;

  function extractCategory(text) {
    const t = text.toLowerCase();
    for (const rule of CATEGORY_RULES) {
      if (rule.re.test(t)) return rule.name;
    }
    return '';
  }

  // ---- Sửa lỗi nhận diện hay gặp (đồng âm / sai dấu / mất dấu) ----
  const CORRECTIONS = ParserDict.CORRECTIONS;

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

  // Từ đệm ASR hay thêm khi ồn/ngập ngừng — bỏ khi parse, không bỏ "anh"/"em"
  const FILLER_RE = /^(?:ừ|ừm|ờ|ờm|à|ơ|thì|nha|nhé|nhỉ|ạ)$/i;

  function stripFillers(text) {
    return String(text == null ? '' : text).split(/\s+/)
      .filter(w => {
        const clean = stripPunct(w).toLowerCase();
        return clean && !FILLER_RE.test(clean);
      })
      .join(' ');
  }

  /**
   * Parse toàn bộ câu nói
   */
  function parse(transcript) {
    const text = correctText(transcript);
    const clean = stripFillers(text) || text;
    const lower = clean.toLowerCase();

    const isIncome = /thu nhập|thu nhap|lương|luong|nhận được|nhan duoc|tiền về|tien ve|doanh thu/.test(lower);

    return {
      date: extractDate(clean),
      amount: parseAmount(clean),
      payer: extractPayer(clean),
      category: extractCategory(clean),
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
