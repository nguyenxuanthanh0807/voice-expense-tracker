// =====================================================
// STATS — thống kê chi tiêu theo tháng (hàm THUẦN, không I/O)
//
// Chỉ đọc mảng values đã lấy từ Sheet và bảng đã nhận diện (src/tables.js).
// KHÔNG ghi gì vào Sheet.
// =====================================================

const { parseMoneyCell, isTotalRowIn, normalizeCell } = require('./tables');
const { weekOf } = require('./table-options');
const { weekRanges, weekOwner, MAX_WEEK } = require('./week-labels');
const { getTodayVN, serialToVN } = require('./time');

const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
const DATE_RE = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/;
const RANGE_RE = /^(\d{1,2})\s*-\s*(\d{1,2})\s*\/\s*(\d{1,2})(?:\s*\/\s*(\d{2,4}))?/;
const RANGE2_RE = /^(\d{1,2})\s*\/\s*(\d{1,2})\s*-\s*(\d{1,2})\s*\/\s*(\d{1,2})(?:\s*\/\s*(\d{2,4}))?/;

/** "2026-12" hợp lệ? */
function isValidMonth(v) {
  return MONTH_RE.test(String(v == null ? '' : v).trim());
}

function yearOr(raw, fallback) {
  if (raw) {
    const y = Number(raw);
    return y < 100 ? y + 2000 : y;
  }
  const today = DATE_RE.exec(getTodayVN());
  return fallback || (today ? Number(today[3]) : new Date().getFullYear());
}

/**
 * Đọc ngày → { d, m, y }.
 * Hỗ trợ: "4/12/2026 15:34", "21-22/11", "21/11-22/11", serial number.
 * Ngày không có năm dùng `defaultYear` (hoặc năm hiện tại).
 */
function parseDateParts(v, defaultYear) {
  if (typeof v === 'number' && Number.isFinite(v)) {
    const s = serialToVN(v);
    return s ? parseDateParts(s, defaultYear) : null;
  }

  const s = String(v == null ? '' : v).trim();
  const m = DATE_RE.exec(s);
  if (m) {
    let y = Number(m[3]);
    if (y < 100) y += 2000;
    return { d: Number(m[1]), m: Number(m[2]), y };
  }

  // "21-22/11" hoặc "21-22/11/2026"
  const r = RANGE_RE.exec(s);
  if (r) {
    return { d: Number(r[1]), m: Number(r[3]), y: yearOr(r[4], defaultYear) };
  }

  // "21/11-22/11" hoặc "21/11-22/11/2026"
  const r2 = RANGE2_RE.exec(s);
  if (r2) {
    return { d: Number(r2[1]), m: Number(r2[2]), y: yearOr(r2[5], defaultYear) };
  }

  return null;
}

/** Tháng hiện tại theo giờ VN (tuần chứa mùng 1 thuộc tháng đó): "2026-12" */
function currentMonthVN(todayVN) {
  const p = parseDateParts(todayVN || getTodayVN());
  if (!p) return '';
  const owner = weekOwner(p.y, p.m, p.d);
  const y = owner ? owner.year : p.y;
  const m = owner ? owner.month : p.m;
  return `${y}-${String(m).padStart(2, '0')}`;
}

/** Dịch tháng: shiftMonth("2026-01", -1) → "2025-12" */
function shiftMonth(month, delta) {
  const m = MONTH_RE.exec(String(month == null ? '' : month).trim());
  if (!m) return '';
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1 + Number(delta || 0), 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** Cột chứa số tiền của bảng (0-based) hoặc -1 */
function amountColumn(table) {
  if (!table) return -1;
  if (table.amountCol >= 0) return table.amountCol;
  if (table.hasAnhCol) return table.anhCol;
  if (table.hasEmCol) return table.emCol;
  return -1;
}

/** Cột checkbox "Ai Chi" (TRUE = Anh, FALSE = Em) hoặc -1 */
function payerColumn(table) {
  return ((table && table.columnNames) || []).findIndex(n => n === 'ai chi');
}

/**
 * Thống kê 1 bảng trong 1 tháng.
 * @param {Array}  rows  toàn bộ values của tab
 * @param {object} table bảng do detectTables() trả về
 * @param {string} month "YYYY-MM"
 * @returns {object} tổng, theo ngày, theo tuần, top nội dung, theo người chi
 *
 * Theo tuần: bảng `TỔNG CHI TUẦN 0X` giữ đúng số tuần trong tên bảng
 * (tuần của Sheet), bảng khác mới chia theo tuần lịch (ngày 1–7, 8–14…).
 * Mỗi mục byWeek có `from`/`to` là ngày thực tế nhỏ nhất/lớn nhất (0 nếu trống).
 */
function summarizeMonth(rows, table, month) {
  const m = MONTH_RE.exec(String(month || ''));
  if (!m || !table) return null;
  const year = Number(m[1]);
  const monthNum = Number(m[2]);
  const daysInMonth = new Date(Date.UTC(year, monthNum, 0)).getUTCDate();

  const byDay = Array.from({ length: daysInMonth }, (_, i) => ({ day: i + 1, total: 0, count: 0 }));
  const weekMap = new Map();
  const tableWeek = weekOf(table);
  const fixedRange = tableWeek > 0
    ? weekRanges(year, monthNum, MAX_WEEK).find(r => r.week === tableWeek) || null
    : null;
  const noteMap = new Map();
  const payer = { anh: 0, em: 0, unknown: 0 };

  const amtCol = amountColumn(table);
  const dateCol = table.dateCol || 0;
  const noteCol = table.noteCol >= 0 ? table.noteCol : -1;
  const payerCol = payerColumn(table);
  const list = Array.isArray(rows) ? rows : [];

  let total = 0;
  let count = 0;
  let max = 0;

  const from = table.headerRow + 1;
  const to = Math.min(table.lastDataRow, list.length - 1);

  for (let i = from; i <= to; i++) {
    const row = list[i] || [];
    if (isTotalRowIn(row, table)) continue;

    const p = parseDateParts(row[dateCol], year);
    if (!p) continue;
    const owner = weekOwner(p.y, p.m, p.d);
    if (!owner || owner.year !== year || owner.month !== monthNum) continue;

    const amount = amtCol >= 0 ? parseMoneyCell(row[amtCol]) : NaN;
    if (!Number.isFinite(amount) || amount <= 0) continue;

    total += amount;
    count++;
    if (amount > max) max = amount;

    // Ngày cuối tháng trước (vd 28-31/12 trong tuần 1 tháng 1) không cộng vào ô ngày tháng 1
    if (p.y === year && p.m === monthNum) {
      const day = byDay[p.d - 1];
      if (day) { day.total += amount; day.count++; }
    }

    const week = tableWeek > 0 ? tableWeek : Math.ceil(p.d / 7);
    const w = weekMap.get(week) || {
      week, total: 0, count: 0,
      from: fixedRange ? fixedRange.fromDay : 0,
      to: fixedRange ? fixedRange.toDay : 0,
      label: fixedRange ? fixedRange.label : ''
    };
    w.total += amount;
    w.count++;
    if (!fixedRange) {
      if (!w.from || p.d < w.from) w.from = p.d;
      if (p.d > w.to) w.to = p.d;
    }
    weekMap.set(week, w);

    if (noteCol >= 0) {
      const label = String(row[noteCol] == null ? '' : row[noteCol]).trim();
      const key = normalizeCell(label);
      if (key) {
        const n = noteMap.get(key) || { note: label, total: 0, count: 0 };
        n.total += amount;
        n.count++;
        noteMap.set(key, n);
      }
    }

    if (payerCol >= 0) {
      const v = row[payerCol];
      const s = String(v == null ? '' : v).trim().toLowerCase();
      if (v === true || s === 'true') payer.anh += amount;
      else if (v === false || s === 'false') payer.em += amount;
      else payer.unknown += amount;
    }
  }

  // Bảng tuần chưa có dòng nào trong tháng vẫn hiện 1 mục 0 đồng
  if (tableWeek > 0 && !weekMap.has(tableWeek)) {
    weekMap.set(tableWeek, {
      week: tableWeek, total: 0, count: 0,
      from: fixedRange ? fixedRange.fromDay : 0,
      to: fixedRange ? fixedRange.toDay : 0,
      label: fixedRange ? fixedRange.label : ''
    });
  }

  const topNotes = [...noteMap.values()]
    .sort((a, b) => b.total - a.total || b.count - a.count)
    .slice(0, 5);

  return {
    month: `${year}-${String(monthNum).padStart(2, '0')}`,
    monthLabel: `Tháng ${monthNum}/${year}`,
    daysInMonth,
    total,
    count,
    average: count > 0 ? Math.round(total / count) : 0,
    max,
    byDay,
    byWeek: [...weekMap.values()].sort((a, b) => a.week - b.week),
    topNotes,
    byPayer: payerCol >= 0 ? payer : null
  };
}

/** Cột "Thu nhập (thực tế)" của bảng thu nhập (0-based) hoặc -1 */
function incomeColumn(table) {
  const names = (table && table.columnNames) || [];
  let i = names.findIndex(n => n.includes('thu nhập') && n.includes('thực tế'));
  if (i < 0) i = names.findIndex(n => n.includes('thu nhập'));
  return i;
}

function dayKey(p) {
  return p.y * 10000 + p.m * 100 + p.d;
}

/**
 * Tổng hợp 1 khoảng ngày (bao gồm A và B) cho 1 bảng.
 * @param {Array} rows
 * @param {object} table
 * @param {{d,m,y}|string} from "dd/mm/yyyy" hoặc {d,m,y}
 * @param {{d,m,y}|string} to
 * @param {number} [amountColOverride] cột tiền (dùng cho bảng thu nhập)
 */
function summarizeRange(rows, table, from, to, amountColOverride) {
  const empty = { total: 0, count: 0, notes: [] };
  if (!table) return empty;

  const amtCol = amountColOverride != null && amountColOverride >= 0
    ? amountColOverride
    : amountColumn(table);
  const dateCol = table.dateCol || 0;
  const noteCol = table.noteCol >= 0 ? table.noteCol : -1;
  const fromParts = typeof from === 'string' ? parseDateParts(from) : from;
  const toParts = typeof to === 'string' ? parseDateParts(to) : to;
  const fromKey = fromParts ? dayKey(fromParts) : 0;
  const toKey = toParts ? dayKey(toParts) : 99999999;
  const list = Array.isArray(rows) ? rows : [];
  const noteMap = new Map();
  const fallbackYear = (fromParts && fromParts.y) || (toParts && toParts.y);

  let total = 0;
  let count = 0;
  const first = table.headerRow + 1;
  const last = Math.min(table.lastDataRow, list.length - 1);

  for (let i = first; i <= last; i++) {
    const row = list[i] || [];
    if (isTotalRowIn(row, table)) continue;

    const p = parseDateParts(row[dateCol], fallbackYear);
    if (!p) continue;
    const key = dayKey(p);
    if (key < fromKey || key > toKey) continue;

    const amount = amtCol >= 0 ? parseMoneyCell(row[amtCol]) : NaN;
    if (!Number.isFinite(amount) || amount <= 0) continue;
    total += amount;
    count++;

    if (noteCol >= 0) {
      const label = String(row[noteCol] == null ? '' : row[noteCol]).trim();
      const k = normalizeCell(label);
      if (k) {
        const n = noteMap.get(k) || { note: label, total: 0, count: 0 };
        n.total += amount;
        n.count++;
        noteMap.set(k, n);
      }
    }
  }

  return { total, count, notes: [...noteMap.values()] };
}

/**
 * Tháng mới nhất có khoản chi trong các bảng chi phí (YYYY-MM) hoặc null.
 * Dùng cho tab du lịch (không có tháng trong tên) để trang Thống kê mở
 * đúng tháng có dữ liệu thay vì kẹt ở tháng của tab mặc định.
 */
function latestExpenseMonth(rows, tables) {
  const list = Array.isArray(rows) ? rows : [];
  let best = '';
  for (const table of (Array.isArray(tables) ? tables : [])) {
    if (!table || table.kind !== 'expense') continue;
    const dateCol = table.dateCol || 0;
    const from = table.headerRow + 1;
    const to = Math.min(table.lastDataRow, list.length - 1);
    for (let i = from; i <= to; i++) {
      const row = list[i] || [];
      if (isTotalRowIn(row, table)) continue;
      const p = parseDateParts(row[dateCol]);
      if (!p) continue;
      const owner = weekOwner(p.y, p.m, p.d);
      if (!owner) continue;
      const key = `${owner.year}-${String(owner.month).padStart(2, '0')}`;
      if (key > best) best = key;
    }
  }
  return best || null;
}

module.exports = {
  MONTH_RE, isValidMonth, parseDateParts, currentMonthVN, shiftMonth,
  amountColumn, incomeColumn, payerColumn, summarizeMonth, summarizeRange,
  latestExpenseMonth
};
