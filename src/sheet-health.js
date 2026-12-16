// =====================================================
// SHEET-HEALTH — kiểm tra cấu trúc bảng của 1 tab (hàm thuần, CHỈ ĐỌC)
// Dùng cho `npm run health` và test.
// =====================================================
'use strict';

const { normalizeCell } = require('./tables');
const { isReadOnlySheet, isSystemSheet } = require('./sheet-tabs');
const { parseMonthTab } = require('./month-tab');
const {
  weekRanges, WEEK_TABLE_RE, ANH_TABLE_RE, INCOME_TABLE_RE
} = require('./week-labels');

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

module.exports = { isWeeklyTable, weekNumberOf, checkSheetHealth, checkWorkbookHealth };
