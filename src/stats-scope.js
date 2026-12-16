// =====================================================
// STATS-SCOPE — gộp nhiều bảng tuần thành tổng tháng
// Hàm THUẦN, chỉ đọc. Dùng cho /stats, mục tiêu, gợi ý.
// =====================================================

const { normalizeCell } = require('./tables');
const { summarizeMonth, summarizeRange } = require('./stats');
const { WEEK_TABLE_RE, ANH_TABLE_RE } = require('./week-labels');

/** Bảng chi chính của tháng: TỔNG CHI TUẦN ... (không phải TIỀN CHI CỦA ANH) */
function isWeeklyExpenseTable(table) {
  if (!table || table.kind !== 'expense') return false;
  const text = normalizeCell(table.label || '') + ' ' + normalizeCell(table.key || '');
  if (ANH_TABLE_RE.test(text)) return false;
  return WEEK_TABLE_RE.test(text);
}

function weeklyExpenseTables(tables) {
  return (tables || []).filter(isWeeklyExpenseTable);
}

/** Gộp nhiều kết quả summarizeMonth() */
function mergeSummaries(list) {
  const valid = (list || []).filter(Boolean);
  if (valid.length === 0) return null;
  if (valid.length === 1) return valid[0];

  const first = valid[0];
  const byDay = (first.byDay || []).map(d => ({ day: d.day, total: 0, count: 0 }));
  const weekMap = new Map();
  const noteMap = new Map();
  let payer = null;
  let total = 0;
  let count = 0;
  let max = 0;

  for (const s of valid) {
    total += s.total;
    count += s.count;
    if (s.max > max) max = s.max;

    for (const d of (s.byDay || [])) {
      const slot = byDay[d.day - 1];
      if (slot) { slot.total += d.total; slot.count += d.count; }
    }
    for (const w of (s.byWeek || [])) {
      const item = weekMap.get(w.week) || {
        week: w.week, total: 0, count: 0,
        from: w.from || 0, to: w.to || 0, label: w.label || ''
      };
      item.total += w.total;
      item.count += w.count;
      if (w.from && (!item.from || w.from < item.from)) item.from = w.from;
      if (w.to > item.to) item.to = w.to;
      weekMap.set(w.week, item);
    }
    for (const n of (s.topNotes || [])) {
      const k = normalizeCell(n.note);
      const item = noteMap.get(k) || { note: n.note, total: 0, count: 0 };
      item.total += n.total;
      item.count += n.count;
      noteMap.set(k, item);
    }
    if (s.byPayer) {
      payer = payer || { anh: 0, em: 0, unknown: 0 };
      payer.anh += s.byPayer.anh;
      payer.em += s.byPayer.em;
      payer.unknown += s.byPayer.unknown;
    }
  }

  return {
    month: first.month,
    monthLabel: first.monthLabel,
    daysInMonth: first.daysInMonth,
    total,
    count,
    average: count > 0 ? Math.round(total / count) : 0,
    max,
    byDay,
    byWeek: [...weekMap.values()].sort((a, b) => a.week - b.week),
    topNotes: [...noteMap.values()]
      .sort((a, b) => b.total - a.total || b.count - a.count)
      .slice(0, 5),
    byPayer: payer
  };
}

function summarizeMonthMany(rows, tables, month) {
  return mergeSummaries((tables || []).map(t => summarizeMonth(rows, t, month)));
}

/** Gộp nhiều kết quả summarizeRange() */
function mergeRanges(list) {
  const valid = (list || []).filter(Boolean);
  const noteMap = new Map();
  let total = 0;
  let count = 0;
  for (const s of valid) {
    total += s.total;
    count += s.count;
    for (const n of (s.notes || [])) {
      const k = normalizeCell(n.note);
      const item = noteMap.get(k) || { note: n.note, total: 0, count: 0 };
      item.total += n.total;
      item.count += n.count;
      noteMap.set(k, item);
    }
  }
  return { total, count, notes: [...noteMap.values()] };
}

function summarizeRangeMany(rows, tables, from, to) {
  return mergeRanges((tables || []).map(t => summarizeRange(rows, t, from, to)));
}

/**
 * Chọn phạm vi chi phí:
 *  - `__all__` hoặc không truyền → các bảng TỔNG CHI TUẦN (tổng tháng)
 *  - có tableKey → đúng bảng đó
 */
function pickExpenseScope(tables, tableKey) {
  const list = tables || [];
  const weekly = weeklyExpenseTables(list);
  const all = String(tableKey || '') === '__all__' || (!tableKey && weekly.length > 0);
  if (all && weekly.length > 0) {
    return { key: '__all__', label: 'Tất cả tuần', tables: weekly };
  }

  const selected = list.find(t => t.key === String(tableKey)) ||
    weekly[0] ||
    list.find(t => t.kind === 'expense') ||
    list[0];
  return selected
    ? { key: selected.key, label: selected.label, tables: [selected] }
    : { key: '', label: '', tables: [] };
}

function summarizeMonthScope(rows, scope, month) {
  if (!scope || !scope.tables || scope.tables.length === 0) return null;
  if (scope.tables.length === 1) return summarizeMonth(rows, scope.tables[0], month);
  return summarizeMonthMany(rows, scope.tables, month);
}

function summarizeRangeScope(rows, scope, from, to) {
  if (!scope || !scope.tables || scope.tables.length === 0) {
    return { total: 0, count: 0, notes: [] };
  }
  if (scope.tables.length === 1) return summarizeRange(rows, scope.tables[0], from, to);
  return summarizeRangeMany(rows, scope.tables, from, to);
}

module.exports = {
  isWeeklyExpenseTable, weeklyExpenseTables, mergeSummaries,
  summarizeMonthMany, mergeRanges, summarizeRangeMany,
  pickExpenseScope, summarizeMonthScope, summarizeRangeScope
};
