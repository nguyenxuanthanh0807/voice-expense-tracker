// =====================================================
// STATS — thống kê chi tiêu theo tháng (hàm THUẦN, không I/O)
//
// Chỉ đọc mảng values đã lấy từ Sheet và bảng đã nhận diện (src/tables.js).
// KHÔNG ghi gì vào Sheet.
// =====================================================

const { parseMoneyCell, isTotalRow, normalizeCell } = require('./tables');
const { getTodayVN } = require('./time');

const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
const DATE_RE = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/;

/** "2026-12" hợp lệ? */
function isValidMonth(v) {
  return MONTH_RE.test(String(v == null ? '' : v).trim());
}

/** Đọc ngày dạng "4/12/2026 15:34" → { d, m, y } */
function parseDateParts(v) {
  const m = DATE_RE.exec(String(v == null ? '' : v).trim());
  if (!m) return null;
  let y = Number(m[3]);
  if (y < 100) y += 2000;
  return { d: Number(m[1]), m: Number(m[2]), y };
}

/** Tháng hiện tại theo giờ VN: "2026-12" */
function currentMonthVN(todayVN) {
  const p = parseDateParts(todayVN || getTodayVN());
  if (!p) return '';
  return `${p.y}-${String(p.m).padStart(2, '0')}`;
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
 */
function summarizeMonth(rows, table, month) {
  const m = MONTH_RE.exec(String(month || ''));
  if (!m || !table) return null;
  const year = Number(m[1]);
  const monthNum = Number(m[2]);
  const daysInMonth = new Date(Date.UTC(year, monthNum, 0)).getUTCDate();

  const byDay = Array.from({ length: daysInMonth }, (_, i) => ({ day: i + 1, total: 0, count: 0 }));
  const weekMap = new Map();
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
    if (isTotalRow(row)) continue;

    const p = parseDateParts(row[dateCol]);
    if (!p || p.y !== year || p.m !== monthNum) continue;

    const amount = amtCol >= 0 ? parseMoneyCell(row[amtCol]) : NaN;
    if (!Number.isFinite(amount) || amount <= 0) continue;

    total += amount;
    count++;
    if (amount > max) max = amount;

    const day = byDay[p.d - 1];
    if (day) { day.total += amount; day.count++; }

    const week = Math.ceil(p.d / 7);
    const w = weekMap.get(week) || { week, total: 0, count: 0 };
    w.total += amount;
    w.count++;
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

module.exports = {
  MONTH_RE, isValidMonth, parseDateParts, currentMonthVN, shiftMonth,
  amountColumn, payerColumn, summarizeMonth
};
