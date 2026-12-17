// =====================================================
// DATA-AUDIT — rà dữ liệu bất thường trong các bảng (hàm thuần, CHỈ ĐỌC)
//
// Trường hợp thật đã gặp: dòng có "Tiền ứng (quỹ)" > 0 nhưng cột "Tiền chi"
// đang 0/trống → khoản chi không được cộng vào tổng tuần (vd Bánh đô nốt 35k).
// =====================================================
'use strict';

const { parseMoneyCell, normalizeCell } = require('./tables');

/** Tìm cột "Tiền ứng (quỹ)" trong bảng (theo tên cột), -1 nếu không có */
function fundColumnOf(table) {
  const names = (table && table.columnNames) || [];
  return names.findIndex(n => normalizeCell(n).includes('tiền ứng'));
}

/**
 * Dò các dòng nghi thiếu "Tiền chi" trong 1 bảng chi.
 * @returns {Array<{sheet:string, table:string, row:number, note:string,
 *   fund:number, amount:number}>} row là số dòng 1-based trên Sheet
 */
function findAmountAnomalies(sheetTitle, table, rows) {
  const out = [];
  if (!table || table.kind !== 'expense') return out;
  const fundCol = fundColumnOf(table);
  const amountCol = table.amountCol;
  const noteCol = table.noteCol;
  if (fundCol < 0 || amountCol < 0 || !Array.isArray(rows)) return out;

  const start = (table.headerRow || 0) + 1;
  const end = Math.min(
    table.lastDataRow == null ? rows.length - 1 : table.lastDataRow,
    rows.length - 1
  );
  for (let i = start; i <= end; i++) {
    const row = rows[i] || [];
    const fund = parseMoneyCell(row[fundCol]);
    const amount = parseMoneyCell(row[amountCol]);
    if (!(fund > 0)) continue;
    if (Number.isFinite(amount) && amount > 0) continue;
    const note = String(row[noteCol] == null ? '' : row[noteCol]).trim();
    if (!note) continue;
    out.push({
      sheet: sheetTitle,
      table: table.label || table.key || '',
      row: i + 1,
      note,
      fund,
      amount: Number.isFinite(amount) ? amount : 0
    });
  }
  return out;
}

/** Dò nhiều bảng trong 1 tab */
function auditSheetData(sheetTitle, tables, rows) {
  const out = [];
  for (const t of (Array.isArray(tables) ? tables : [])) {
    out.push(...findAmountAnomalies(sheetTitle, t, rows));
  }
  return out;
}

module.exports = { fundColumnOf, findAmountAnomalies, auditSheetData };
