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
const { weekOwner } = require('./week-labels');
const {
  foldVN, parseMonthTab, tabMonthOfTitle, monthOfDate, monthLabel, isNewer,
  entryDateParts, billingMonthOfDate, monthKeyOfTitle
} = require('./month-parse');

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
function findCurrentCandidate(meta, today, year, opts = {}) {
  const list = Array.isArray(meta) ? meta : [];
  const hits = [];
  for (const sh of list) {
    if (!sh || (!opts.includeHidden && isHiddenSheet(sh)) || isReadOnlySheet(sh.title)) continue;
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
  const today = billingMonthOfDate(opts.todayVN || getTodayVN());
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
 * Tab tháng của tháng hiện tại đang ẨN (nếu không có tab hiện tương ứng).
 * Dùng để báo trên dashboard + gợi ý owner/admin bật tab.
 */
function hiddenCurrentMonth(meta, opts = {}) {
  const list = Array.isArray(meta) ? meta : [];
  const today = billingMonthOfDate(opts.todayVN || getTodayVN());
  if (!today) return null;
  if (findCurrentCandidate(list, today, today.year)) return null;
  const hidden = findCurrentCandidate(list, today, today.year, { includeHidden: true });
  return hidden && isHiddenSheet(hidden) ? hidden : null;
}

/**
 * Trạng thái tab tháng cho /api/health.
 * OK khi tab resolve đúng tháng hiện tại, hoặc tháng hiện tại đã bị ẨN
 * (chốt sổ) và app đang mở tab tháng mới hơn đang hiện (vd THÁNG 1-2027).
 */
function monthTabStatus(meta, opts = {}) {
  const todayVN = opts.todayVN || getTodayVN();
  const today = billingMonthOfDate(todayVN);
  const tab = resolveMonthTab(meta, { ...opts, todayVN });
  const p = tab ? parseMonthTab(tab.title) : null;
  const matchesToday = !!(p && today && p.month === today.month &&
    (p.year == null || p.year === today.year));
  let closed = false;
  if (!matchesToday && p && today) {
    const expected = findCurrentCandidate(meta, today, today.year, { includeHidden: true });
    closed = !!(isHiddenSheet(expected) && isNewer(p, today));
  }
  return {
    ok: matchesToday || closed,
    expected: today ? `${today.year}-${String(today.month).padStart(2, '0')}` : null,
    ...(closed ? { closed: true } : {})
  };
}

/**
 * Kiểm tra ngày ghi có lệch tháng với tab không.
 * Trả null nếu khớp / không phải tab tháng / ngày không đọc được.
 */
function monthMismatch(tabTitle, dateStr) {
  const tab = parseMonthTab(tabTitle);
  if (!tab) return null;
  const tabCtx = tab.year != null ? { month: tab.month, year: tab.year } : null;
  const entry = entryDateParts(dateStr, tab.year, tabCtx);
  if (!entry) return null;
  const owner = weekOwner(entry.y, entry.m, entry.d);
  if (!owner) return null;

  const monthDiff = owner.month !== tab.month;
  const yearDiff = tab.year != null && owner.year !== tab.year;
  if (!monthDiff && !yearDiff) return null;

  return {
    tabMonth: tab.month,
    tabYear: tab.year,
    entryMonth: owner.month,
    entryYear: owner.year,
    entryWeek: owner.week,
    tabLabel: monthLabel(tab),
    entryLabel: monthLabel(owner)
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
      'Tổng tháng tính theo TUẦN của tháng (tuần chứa mùng 1), không theo tên tab.'
  };
}

/**
 * Cảnh báo trên dashboard khi tab đang mở lệch tháng hoặc thiếu tab tháng này.
 * Chỉ áp dụng khi tab đang mở đúng quy ước (tránh làm phiền tab staging).
 */
function monthRolloverWarning(meta, activeGid, todayVN) {
  const list = Array.isArray(meta) ? meta : [];
  const today = billingMonthOfDate(todayVN || getTodayVN());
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
  // Tab của tháng hiện tại đã có nhưng đang ẨN (vd các tab tương lai tạo sẵn)
  const hidden = findCurrentCandidate(list, today, today.year, { includeHidden: true });
  if (hidden && isHiddenSheet(hidden)) {
    return `Tab "${hidden.title}" (${label}) đang ẩn trong Google Sheets nên app không tự mở. ` +
      `Bỏ ẩn (Unhide) hoặc chạy: npm run month:unhide -- --sheet "${hidden.title}" --yes. ` +
      `Đang mở tab cũ "${active.title}".`;
  }
  return `Chưa có tab ${label} — đặt tên "THÁNG ${today.month}-${today.year}". ` +
    `Đang mở tab cũ "${active.title}"; copy tab tháng trước, xoá giá trị ` +
    '(giữ công thức) rồi chọn tab mới trước khi ghi.';
}

module.exports = {
  foldVN, parseMonthTab, tabMonthOfTitle, monthOfDate, billingMonthOfDate, monthLabel,
  isNewer, monthAutoEnabled,
  resolveMonthTab, defaultSheetId, resolveSheetId, entryDateParts, monthKeyOfTitle,
  sortSheetsForPicker, monthMismatch, monthMismatchResponse, monthRolloverWarning,
  hiddenCurrentMonth, monthTabStatus
};
