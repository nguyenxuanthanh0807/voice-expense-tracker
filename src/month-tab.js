// =====================================================
// MONTH-TAB — chọn tab tháng hiện tại + kiểm tra lệch tháng
//
// Quy ước tên tab: "THÁNG 1" (cũ) hoặc "THÁNG 1-2027" (khuyến nghị).
// Chỉ áp dụng cho tab production có tên đúng quy ước. Tab test/staging
// ("Bản sao của THÁNG 12") không khớp quy ước nên luôn giữ nguyên pin.
//
// Hàm thuần (không gọi Google API) để test không cần credentials.
// =====================================================

const { SHEET_GID } = require('./config');
const { getTodayVN } = require('./time');
const { isReadOnlySheet } = require('./sheet-tabs');
const { isHiddenSheet, visibleGid } = require('./sheet-meta');

/** Bỏ dấu tiếng Việt + lower case để so khớp tên tab */
function foldVN(v) {
  return String(v == null ? '' : v)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

// "tháng 1", "thang 01", "tháng 1-2027", "tháng 1.2027"
// (Google Sheets KHÔNG cho dấu "/" trong tên tab)
const MONTH_TAB_RE = /^thang\s+(\d{1,2})(?:\s*[-.]\s*(\d{4}))?$/;

/**
 * Tên tab → { month, year, plain } hoặc null nếu không phải tab tháng.
 * plain=true: tab kiểu cũ "THÁNG 12" (không có năm).
 */
function parseMonthTab(title) {
  const m = MONTH_TAB_RE.exec(foldVN(title));
  if (!m) return null;
  const month = Number(m[1]);
  if (!(month >= 1 && month <= 12)) return null;
  const year = m[2] ? Number(m[2]) : null;
  return { month, year, plain: year == null };
}

/**
 * Tháng/năm của tab, kể cả tab copy/staging ("Bản sao của THÁNG 12").
 * Không có năm trong tên tab → year = null. Không phải tab tháng → null.
 */
function tabMonthOfTitle(title) {
  const m = /thang\s+(\d{1,2})(?:\s*[-.]\s*(\d{4}))?/.exec(foldVN(title));
  if (!m) return null;
  const month = Number(m[1]);
  if (!(month >= 1 && month <= 12)) return null;
  return { month, year: m[2] ? Number(m[2]) : null };
}

/**
 * Chuỗi ngày giờ → { month, year } (year có thể null).
 * Hỗ trợ "1/1/2027 10:00", "1/1", "2027-01-01".
 */
function monthOfDate(v) {
  const s = String(v == null ? '' : v).trim();
  if (!s) return null;

  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (iso) {
    const month = Number(iso[2]);
    return month >= 1 && month <= 12 ? { month, year: Number(iso[1]) } : null;
  }

  // "1/1/2027 10:00", "1/1 10:00", "1-2/1/2027"
  const m = /^(\d{1,2})\s*[/-]\s*(\d{1,2})(?:\s*[/-]\s*(\d{2,4}))?/.exec(s);
  if (!m) return null;
  const day = Number(m[1]);
  const month = Number(m[2]);
  if (!(month >= 1 && month <= 12) || day < 1 || day > 31) return null;
  let year = m[3] ? Number(m[3]) : null;
  if (year != null && year < 100) year += 2000;
  return { month, year };
}

/** "Tháng 1/2027" / "Tháng 12" */
function monthLabel(parts) {
  if (!parts) return '';
  return parts.year ? `Tháng ${parts.month}/${parts.year}` : `Tháng ${parts.month}`;
}

/** Tab a có mới hơn tab b không? (theo năm rồi tháng; plain coi như năm 0) */
function isNewer(a, b) {
  if (!a || !b) return false;
  const ay = a.year || 0;
  const by = b.year || 0;
  if (ay !== by) return ay > by;
  return a.month > b.month;
}

/**
 * "9/1/2027 10:00" → { d, m, y }
 * Thiếu năm → `fallbackYear` (năm của tab) nếu hợp lệ, không thì năm hôm nay.
 */
function entryDateParts(v, fallbackYear) {
  const x = /^(\d{1,2})\s*[\/-]\s*(\d{1,2})(?:\s*[\/-]\s*(\d{2,4}))?/
    .exec(String(v == null ? '' : v).trim());
  if (!x) return null;
  let y = x[3] ? Number(x[3]) : null;
  if (y != null && y < 100) y += 2000;
  if (y == null) {
    const fy = Number(fallbackYear);
    if (fy > 1900) y = fy;
    else {
      const t = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(getTodayVN());
      y = t ? Number(t[3]) : null;
    }
  }
  const d = Number(x[1]);
  const m = Number(x[2]);
  if (!(m >= 1 && m <= 12) || d < 1 || !y) return null;
  return { d, m, y };
}

/**
 * "YYYY-MM" của tab (kể cả tên có tiền tố như "Bản sao của THÁNG 1-2027").
 * Tab không có năm (vd "THÁNG 12") → null.
 */
function monthKeyOfTitle(title, todayVN) {
  const today = monthOfDate(todayVN || getTodayVN());
  const pad = n => String(n).padStart(2, '0');
  const key = (year, month) =>
    month >= 1 && month <= 12 && year > 1900 ? `${year}-${pad(month)}` : null;

  const exact = parseMonthTab(title);
  if (exact) {
    const year = exact.year || (today && today.year);
    return key(year, exact.month);
  }

  // Tìm "THÁNG M[-.]YYYY" ở bất kỳ đâu (vd "Bản sao của THÁNG 1-2027")
  const m = /thang\s+(\d{1,2})(?:\s*[-.]\s*(\d{4}))?/.exec(foldVN(title));
  if (!m) return null;
  const year = m[2] ? Number(m[2]) : (today && today.year);
  return key(year, Number(m[1]));
}

/** Tab tháng mới nhất (bỏ qua tab chỉ đọc + tab đang ẩn) */
function findNewestMonthTab(meta) {
  let best = null;
  let bestParts = null;
  for (const sh of (Array.isArray(meta) ? meta : [])) {
    if (!sh || isHiddenSheet(sh) || isReadOnlySheet(sh.title)) continue;
    const p = parseMonthTab(sh.title);
    if (!p) continue;
    if (!bestParts || isNewer(p, bestParts)) { best = sh; bestParts = p; }
  }
  return best;
}

/**
 * Tab tháng hiện tại: ưu tiên tab có năm; chỉ xét tab không chỉ đọc, đang hiện.
 * Tab kiểu cũ "THÁNG 12" (không năm) vẫn được nhận (xếp sau) để app không báo
 * oan "chưa có tab tháng này" khi tab thật tên không năm.
 */
function findCurrentCandidate(meta, today, year) {
  const list = Array.isArray(meta) ? meta : [];
  const hits = [];
  for (const sh of list) {
    if (!sh || isHiddenSheet(sh) || isReadOnlySheet(sh.title)) continue;
    const p = parseMonthTab(sh.title);
    if (!p || p.month !== today.month) continue;
    if (year != null && p.year != null && p.year !== year) continue;
    hits.push({ sh, p });
  }
  hits.sort((a, b) => (b.p.year || 0) - (a.p.year || 0) ||
    (a.sh.index || 0) - (b.sh.index || 0));
  return hits.length > 0 ? hits[0].sh : null;
}

/** Có bật tự chọn tab tháng? Mặc định bật; AUTO_MONTH_TAB=0/false để tắt. */
function monthAutoEnabled(env = process.env) {
  const v = String((env && env.AUTO_MONTH_TAB) || '').trim().toLowerCase();
  return !(v === '0' || v === 'false' || v === 'off' || v === 'no');
}

/**
 * Chọn tab mặc định.
 *  - Tab pin không đúng quy ước (staging copy, du lịch…) → giữ pin.
 *  - Tab pin có năm → chỉ nhảy khi có tab tháng hiện tại MỚI HƠN pin
 *    (pin sớm tháng sau thì giữ nguyên, không bị kéo về tháng cũ).
 *  - Tab pin kiểu cũ (không năm) → giữ nếu cùng tháng; sang tháng mới thì
 *    chỉ nhảy sang tab có năm đúng tháng/năm hiện tại.
 */
function resolveMonthTab(meta, opts = {}) {
  const list = Array.isArray(meta) ? meta : [];
  const pinnedGid = opts.pinnedGid == null ? SHEET_GID : Number(opts.pinnedGid);
  const pinned = list.find(m => Number(m.sheetId) === pinnedGid && !isHiddenSheet(m)) || null;
  const today = monthOfDate(opts.todayVN || getTodayVN());
  const enabled = opts.enabled == null ? monthAutoEnabled() : !!opts.enabled;

  if (!enabled) return pinned;
  if (!today) return pinned;

  if (!pinned) {
    // Tab pin không còn → chọn tab tháng hiện tại, không có thì tab mới nhất
    return findCurrentCandidate(list, today, today.year) ||
      findCurrentCandidate(list, today, null) ||
      findNewestMonthTab(list);
  }

  const pinnedTab = parseMonthTab(pinned.title);
  if (!pinnedTab) return pinned; // staging copy / du lịch → luôn giữ pin

  // Không có tab của tháng hiện tại → ở lại tab tháng mới nhất đã có
  // (vd đầu tháng 2 chưa tạo THÁNG 2-2027 thì vẫn ở THÁNG 1-2027).
  const fallbackNewest = () => {
    const newest = findNewestMonthTab(list);
    if (!newest) return pinned;
    const np = parseMonthTab(newest.title);
    return np && isNewer(np, pinnedTab) ? newest : pinned;
  };

  if (pinnedTab.year != null) {
    const candidate = findCurrentCandidate(list, today, today.year);
    if (candidate) {
      const cp = parseMonthTab(candidate.title);
      if (cp && isNewer(cp, pinnedTab)) return candidate;
    }
    return fallbackNewest();
  }

  // Tab pin kiểu cũ, không có năm: ưu tiên tab CÓ NĂM của đúng tháng/năm hiện tại
  // (vd tháng 12/2027 phải sang THÁNG 12-2027, không kẹt ở THÁNG 12 cũ).
  const candidate = findCurrentCandidate(list, today, today.year);
  if (candidate && Number(candidate.sheetId) !== Number(pinned.sheetId)) return candidate;
  if (pinnedTab.month === today.month) return pinned;
  return fallbackNewest();
}

/** gid tab mặc định (null = không tìm được) */
function defaultSheetId(meta, opts = {}) {
  const tab = resolveMonthTab(meta, opts);
  return tab ? tab.sheetId : null;
}

/** gid client gửi lên → tab tháng hiện tại → tab pin (tab ẩn → -1) */
function resolveSheetId(raw, meta, opts = {}) {
  const n = Number(raw);
  if (n > 0) return visibleGid(n, meta);
  const resolved = defaultSheetId(meta, opts);
  if (resolved != null) return resolved;
  return visibleGid(opts.pinnedGid != null ? Number(opts.pinnedGid) : SHEET_GID, meta);
}

/**
 * Sắp danh sách tab cho ô chọn: tab tháng mới nhất trước, còn lại giữ thứ tự cũ.
 */
function sortSheetsForPicker(list, todayVN) {
  const today = monthOfDate(todayVN || getTodayVN());
  const fallbackYear = today ? today.year : 0;
  return (Array.isArray(list) ? list : []).slice().sort((a, b) => {
    const pa = parseMonthTab(a && a.title);
    const pb = parseMonthTab(b && b.title);
    if (pa && !pb) return -1;
    if (!pa && pb) return 1;
    if (!pa) return 0;
    const ya = pa.year || fallbackYear;
    const yb = pb.year || fallbackYear;
    if (ya !== yb) return yb - ya;
    return pb.month - pa.month;
  });
}

/**
 * Kiểm tra ngày ghi có lệch tháng với tab không.
 * Trả null nếu khớp / không phải tab tháng / ngày không đọc được.
 */
function monthMismatch(tabTitle, dateStr) {
  const tab = parseMonthTab(tabTitle);
  if (!tab) return null;
  const entry = monthOfDate(dateStr);
  if (!entry) return null;

  const monthDiff = entry.month !== tab.month;
  const yearDiff = tab.year != null && entry.year != null && entry.year !== tab.year;
  if (!monthDiff && !yearDiff) return null;

  return {
    tabMonth: tab.month,
    tabYear: tab.year,
    entryMonth: entry.month,
    entryYear: entry.year,
    tabLabel: monthLabel(tab),
    entryLabel: monthLabel(entry)
  };
}

/** Body 409 khi ghi lệch tháng; null nếu không lệch. */
function monthMismatchResponse(tabTitle, dateStr) {
  const mm = monthMismatch(tabTitle, dateStr);
  if (!mm) return null;
  return {
    error: `Tab "${tabTitle}" là ${mm.tabLabel}, nhưng khoản đang ghi là ` +
      `${mm.entryLabel}. Kiểm tra lại tab/ngày trước khi ghi.`,
    monthMismatch: true,
    tab: { month: mm.tabMonth, year: mm.tabYear },
    entry: { month: mm.entryMonth, year: mm.entryYear },
    hint: 'Đổi sang tab đúng tháng, hoặc xác nhận để ghi vào tab này. ' +
      'Tổng tháng tính theo NGÀY ghi, không theo tên tab.'
  };
}

/**
 * Cảnh báo trên dashboard khi tab đang mở lệch tháng hoặc thiếu tab tháng này.
 * Chỉ áp dụng khi tab đang mở đúng quy ước (tránh làm phiền tab staging).
 */
function monthRolloverWarning(meta, activeGid, todayVN) {
  const list = Array.isArray(meta) ? meta : [];
  const today = monthOfDate(todayVN || getTodayVN());
  if (!today) return null;

  const active = list.find(m => Number(m.sheetId) === Number(activeGid)) || null;
  const activeTab = active ? parseMonthTab(active.title) : null;
  if (!activeTab) return null; // staging copy / du lịch → không nhắc
  const activeMatches = activeTab.month === today.month &&
    (!activeTab.year || activeTab.year === today.year);
  if (activeMatches) return null;

  const target = findCurrentCandidate(list, today, today.year);
  const label = monthLabel(today);
  const activeLabel = monthLabel(activeTab);

  // Tab TƯƠNG LAI (tháng 3/2027 khi hôm nay là 12/2026): ghi trước vẫn được → báo thông tin.
  if (isNewer(activeTab, today)) {
    const back = target ? ` Muốn ghi tháng này thì chọn tab "${target.title}".` : '';
    return `Đang mở "${active.title}" (${activeLabel}) — khoản ghi vào đây sẽ tính cho ${activeLabel}. Hôm nay là ${label}.${back}`;
  }

  if (target) {
    return `Đang mở "${active.title}" nhưng hôm nay là ${label}. ` +
      `Chọn tab "${target.title}" ở ô Sheet để ghi đúng tháng.`;
  }
  return `Chưa có tab ${label} — đặt tên "THÁNG ${today.month}-${today.year}". ` +
    `Đang mở tab cũ "${active.title}"; copy tab tháng trước, xoá giá trị ` +
    '(giữ công thức) rồi chọn tab mới trước khi ghi.';
}

module.exports = {
  foldVN, parseMonthTab, tabMonthOfTitle, monthOfDate, monthLabel, isNewer, monthAutoEnabled,
  resolveMonthTab, defaultSheetId, resolveSheetId, entryDateParts, monthKeyOfTitle,
  sortSheetsForPicker, monthMismatch, monthMismatchResponse, monthRolloverWarning
};
