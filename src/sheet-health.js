// =====================================================
// SHEET-HEALTH — kiểm tra cấu trúc bảng của 1 tab (hàm thuần, CHỈ ĐỌC)
// Dùng cho `npm run health` và test.
// =====================================================
'use strict';

const { normalizeCell } = require('./tables');
const { isReadOnlySheet, isSystemSheet } = require('./sheet-tabs');
const { parseMonthTab, foldVN, billingMonthOfDate, isNewer } = require('./month-tab');
const { getTodayVN } = require('./time');
const {
  weekRanges, WEEK_TABLE_RE, ANH_TABLE_RE, INCOME_TABLE_RE
} = require('./week-labels');

const SYSTEM_TABS = ['Người Dùng', 'NHẬT KÝ', 'MỤC TIÊU'];

function isWeeklyTable(t) {
  const text = normalizeCell(t.label || '') + ' ' + normalizeCell(t.key || '');
  return t.kind === 'expense' && WEEK_TABLE_RE.test(text) && !ANH_TABLE_RE.test(text);
}

function weekNumberOf(t) {
  const m = /tuần\s*0?(\d{1,2})/.exec(normalizeCell(`${t.key || ''} ${t.label || ''}`));
  return m ? Number(m[1]) : 0;
}

/** Kiểm tra 1 tab: đủ bảng tuần, cột tiền/ngày hợp lệ */
function checkSheetHealth(sheet, tables) {
  const title = (sheet && sheet.title) || '';
  const issues = [];
  const add = (level, message) => issues.push({ level, sheet: title, message });

  if (isReadOnlySheet(title) || isSystemSheet(title)) {
    return { ok: true, skipped: true, issues: [] };
  }
  const list = Array.isArray(tables) ? tables : [];
  if (list.length === 0) {
    add('error', 'Không nhận ra bảng nào. Kiểm tra tên cột/kiểu bảng.');
    return { ok: false, skipped: false, issues };
  }

  const weekly = list.filter(isWeeklyTable);
  const month = parseMonthTab(title);
  const needWeeks = month && month.year ? weekRanges(month.year, month.month).length : 0;

  if (needWeeks > 0) {
    const haveWeeks = weekly.map(weekNumberOf).filter(n => n > 0);
    const missing = [];
    for (let i = 1; i <= needWeeks; i++) if (!haveWeeks.includes(i)) missing.push(i);
    if (missing.length) {
      add('error', `Thiếu bảng tuần ${missing.map(n => String(n).padStart(2, '0')).join(', ')} ` +
        `(tháng ${month.month}/${month.year} cần ${needWeeks} bảng). ` +
        'Thêm bằng: npm run add-week-table -- --sheet "' + title + '" --yes');
    }
    if (!list.some(t => t.kind === 'income' || INCOME_TABLE_RE.test(normalizeCell(`${t.label || ''} ${t.key || ''}`)))) {
      add('warning', 'Không thấy bảng thu nhập (TỔNG THU …).');
    }
  } else if (weekly.length > 0) {
    const weeks = weekly.map(weekNumberOf).filter(n => n > 0).sort((a, b) => a - b);
    for (let i = 1; i <= (weeks[weeks.length - 1] || 0); i++) {
      if (!weeks.includes(i)) add('error', `Thiếu bảng tuần số ${String(i).padStart(2, '0')}.`);
    }
    if (weekly.length < 4) {
      add('error', `Chỉ có ${weekly.length} bảng tuần (cần ít nhất 4).`);
    }
  }

  for (const t of list) {
    const hasAmount = t.amountCol >= 0 || t.hasAnhCol || t.hasEmCol || t.kind === 'income';
    if (!hasAmount) {
      add('warning', `${t.label || t.key}: không tìm thấy cột tiền.`);
    } else if (t.amountCol >= 0 && t.amountColType === 'TEXT') {
      add('warning', `${t.label || t.key}: cột tiền đang TEXT — số tiền sẽ không cộng được.`);
    }
    if (t.dateColType && !['DATE', 'DATE_TIME', 'TEXT'].includes(t.dateColType)) {
      add('warning', `${t.label || t.key}: cột ngày kiểu ${t.dateColType} (nên DATE/DATE_TIME/TEXT).`);
    }
  }

  return { ok: !issues.some(i => i.level === 'error'), skipped: false, issues };
}

/** Gộp kết quả nhiều tab: { ok, issues, errors, warnings } */
function checkWorkbookHealth(items) {
  const issues = [];
  for (const it of (items || [])) {
    const res = checkSheetHealth(it.sheet, it.tables);
    issues.push(...res.issues);
  }
  return {
    ok: !issues.some(i => i.level === 'error'),
    issues,
    errors: issues.filter(i => i.level === 'error').length,
    warnings: issues.filter(i => i.level === 'warning').length
  };
}

function weeklyTableCount(sheet) {
  return ((sheet && sheet.tables) || []).filter(t => {
    const text = normalizeCell((t && t.name) || '');
    return WEEK_TABLE_RE.test(text) && !ANH_TABLE_RE.test(text);
  }).length;
}

/**
 * Kiểm tra tổng thể workbook từ metadata (không cần đọc values):
 * - Tab tháng đang ẩn / thiếu bảng tuần / gần đúng tên nhưng sai quy ước
 * - Tab tháng hiện tại/ tháng sau chưa có vùng bảo vệ công thức
 * - Thiếu tab hệ thống (Người Dùng, NHẬT KÝ, MỤC TIÊU)
 */
function checkWorkbookMeta(meta, opts = {}) {
  const list = Array.isArray(meta) ? meta : [];
  const issues = [];
  const add = (level, sheet, message) => issues.push({ level, sheet, message });
  const today = billingMonthOfDate(opts.todayVN || getTodayVN());
  const next = today
    ? (today.month === 12 ? { month: 1, year: today.year + 1 } : { month: today.month + 1, year: today.year })
    : null;
  const isNearMonth = (p, m) => !!(p && m && p.month === m.month &&
    (p.year == null || p.year === m.year));

  const visibleMonth = (m) => list.some(sh => {
    if (!sh || sh.hidden || isReadOnlySheet(sh.title)) return false;
    const sp = parseMonthTab(sh.title);
    return isNearMonth(sp, m);
  });
  const hasVisibleNewer = (p) => list.some(sh => {
    if (!sh || sh.hidden || isReadOnlySheet(sh.title)) return false;
    const sp = parseMonthTab(sh.title);
    return !!(sp && sp.year && isNewer(sp, p));
  });

  for (const sh of list) {
    if (!sh) continue;
    const title = String(sh.title || '');
    const folded = foldVN(title);
    if (isSystemSheet(title) || SYSTEM_TABS.some(n => foldVN(n) === folded)) continue;
    // Tab chỉ đọc (TỔNG KẾT, TỔNG KẾT du lịch…) — nhắc bảo vệ công thức nếu đang hiện
    if (isReadOnlySheet(title)) {
      if (!sh.hidden && !/^tong ket backup/.test(folded) &&
          (sh.protectedRanges || []).length === 0) {
        add('warning', title, 'Chưa có vùng bảo vệ (Protect ranges) cho công thức. ' +
          `Chạy: npm run protect:ranges -- --sheet "${title}" --yes`);
      }
      continue;
    }
    const p = parseMonthTab(title);

    if (!p) {
      if (/^du lich /.test(folded) && !sh.hidden && (sh.protectedRanges || []).length === 0) {
        add('warning', title, 'Chưa có vùng bảo vệ (Protect ranges) cho tiêu đề/công thức. ' +
          `Chạy: npm run protect:ranges -- --sheet "${title}" --yes`);
      }
      // "THÁNG 1-2027-bản gốc", "THÁNG 1.2027"… không khớp quy ước
      if (/^thang\s+\d{1,2}(?:\s*[-.]\s*\d{4})?(?:[\s.-]|$)/.test(folded) &&
          !/^tong ket backup/.test(folded)) {
        add('warning', title, `Tên tab gần giống tab tháng nhưng không đúng quy ước ` +
          `(cần dạng "THÁNG M-YYYY") — app sẽ không tự chọn tab này.`);
      }
      continue;
    }

    const year = p.year || (today && today.year);
    const needWeeks = year ? weekRanges(year, p.month).length : 0;
    const haveWeeks = weeklyTableCount(sh);
    if (needWeeks > 0 && haveWeeks < needWeeks) {
      const level = isNearMonth(p, today) ? 'error' : 'warning';
      add(level, title, `Chỉ có ${haveWeeks}/${needWeeks} bảng tuần — thiếu bảng cho tháng ${p.month}/${year}.`);
    }

    // Chỉ cảnh báo tab tháng hiện tại đang ẩn khi KHÔNG có tab mới hơn đang hiện
    // (ẩn tháng cũ + đã có tháng mới = chốt sổ; các tab tương lai tạo sẵn ẩn là bình thường).
    if (sh.hidden && isNearMonth(p, today) &&
        !visibleMonth(today) && !hasVisibleNewer(p)) {
      add('warning', title, `Tab tháng ${p.month}/${year} đang ẩn — app bỏ qua tab ẩn, ` +
        `sẽ không tự mở tab này. Bỏ ẩn (Unhide) hoặc chạy: ` +
        `npm run month:unhide -- --sheet "${title}" --yes`);
    }

    if (!sh.hidden && (isNearMonth(p, today) || isNearMonth(p, next)) &&
        ((sh.protectedRanges || []).length === 0)) {
      add('warning', title, 'Chưa có vùng bảo vệ (Protect ranges) cho cột công thức / dòng tổng.');
    }
  }

  const titles = new Set(list.map(m => foldVN(m && m.title)));
  for (const name of SYSTEM_TABS) {
    if (!titles.has(foldVN(name))) {
      add('warning', '', `Thiếu tab hệ thống "${name}" — app cần tab này để chạy đúng.`);
    }
  }

  return {
    ok: !issues.some(i => i.level === 'error'),
    issues,
    errors: issues.filter(i => i.level === 'error').length,
    warnings: issues.filter(i => i.level === 'warning').length
  };
}

module.exports = {
  isWeeklyTable, weekNumberOf, checkSheetHealth, checkWorkbookHealth,
  weeklyTableCount, checkWorkbookMeta
};
