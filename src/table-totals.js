// =====================================================
// TABLE-TOTALS — dòng TỔNG dưới bảng lịch sử + cột "Ai Chi"
// Hàm THUẦN: không gọi Google API, không đụng file/mạng.
// Chỉ ĐỌC mảng values đã lấy từ Sheet.
// =====================================================

const { normalizeCell, parseMoneyCell, isTotalRowIn } = require('./tables');

// Cột tiền cần cộng ở dòng tổng: "Chi phí (Anh trả)", "Chi phí (Em trả)",
// "Tiền chi", "Thu nhập (thực tế)", "Đã chi"...
const MONEY_RE = /(chi phí|tiền chi|thu nhập|đã chi|đã trả)/;

// Không cộng: dự kiến, chênh lệch, tiền ứng/quỹ, số dư, cột duyệt
const SKIP_RE = /(dự kiến|chênh lệch|tiền ứng|tiền quỹ|còn lại|phê duyệt)/;

function namesOf(table) {
  return (table && table.columnNames) || [];
}

function colIndex(table, kw) {
  return namesOf(table).findIndex(n => normalizeCell(n).includes(kw));
}

/** Cột checkbox "Ai Chi" (TRUE = Anh trả, FALSE = Em trả) hoặc -1 */
function payerColumnOf(table) {
  return namesOf(table).findIndex(n => normalizeCell(n) === 'ai chi');
}

/** Ô checkbox → true (Anh) / false (Em) / null (không đọc được) */
function payerValue(v) {
  if (v === true) return true;
  if (v === false) return false;
  const s = String(v == null ? '' : v).trim().toLowerCase();
  if (s === 'true' || s === 'anh') return true;
  if (s === 'false' || s === 'em') return false;
  return null;
}

/** Ai trả tiền của dòng: true = Anh, false = Em (mặc định chưa tích = Em) */
function payerOf(row, table) {
  const r = row || [];
  const pcol = payerColumnOf(table);
  if (pcol >= 0) return payerValue(r[pcol]) === true;

  // Không có cột checkbox → suy từ cột "Chi phí (Anh trả)" / "(Em trả)"
  const anhCol = colIndex(table, 'anh trả');
  const emCol = colIndex(table, 'em trả');
  if (anhCol >= 0 && emCol >= 0) {
    const anh = parseMoneyCell(r[anhCol]);
    const em = parseMoneyCell(r[emCol]);
    if (anh > 0 && !(em > 0)) return true;
    if (em > 0 && !(anh > 0)) return false;
  }
  return false;
}

/** Số tiền của 1 dòng: ưu tiên cột "Tiền chi", thiếu thì cộng cột Anh + Em */
function rowAmount(row, table) {
  const r = row || [];
  const amountCol = table && table.amountCol >= 0 ? table.amountCol : -1;
  if (amountCol >= 0) {
    const v = parseMoneyCell(r[amountCol]);
    if (Number.isFinite(v) && v > 0) return v;
  }
  const anhCol = colIndex(table, 'anh trả');
  const emCol = colIndex(table, 'em trả');
  const anh = anhCol >= 0 ? parseMoneyCell(r[anhCol]) : 0;
  const em = emCol >= 0 ? parseMoneyCell(r[emCol]) : 0;
  const sum = (Number.isFinite(anh) ? anh : 0) + (Number.isFinite(em) ? em : 0);
  if (sum > 0) return sum;

  // Bảng không có cột tiền riêng (vd Thu nhập) → lấy cột tổng đầu tiên
  for (const c of totalColumns(table)) {
    const v = parseMoneyCell(r[c]);
    if (Number.isFinite(v) && v > 0) return v;
  }
  return 0;
}

/** Các cột (0-based) sẽ hiện tổng ở dòng cuối bảng */
function totalColumns(table) {
  const out = [];
  const dateCol = table && table.dateCol != null ? table.dateCol : -1;
  namesOf(table).forEach((raw, i) => {
    if (i === dateCol) return;
    const n = normalizeCell(raw);
    if (!n || n === 'ai chi') return;
    if (SKIP_RE.test(n)) return;
    if (!MONEY_RE.test(n)) return;
    out.push(i);
  });
  return out;
}

/**
 * Tổng của cả bảng (giống dòng TỔNG trong Google Sheets).
 * @param {Array}  rows  toàn bộ values của tab
 * @param {object} table bảng do detectTables() trả về
 * @returns {{count:number,total:number,sums:Object<string,number>,payerCol:number,cols:number[]}}
 */
function summarizeTable(rows, table) {
  const list = Array.isArray(rows) ? rows : [];
  const empty = { count: 0, total: 0, sums: {}, payerCol: -1, amountCol: -1, cols: [] };
  if (!table || table.headerRow == null) return empty;

  const payerCol = payerColumnOf(table);
  const anhCol = colIndex(table, 'anh trả');
  const emCol = colIndex(table, 'em trả');
  const amountCol = table.amountCol >= 0 ? table.amountCol : -1;
  const cols = totalColumns(table);

  const sums = {};
  cols.forEach(c => { sums[c] = 0; });

  // Chỉ tách Anh/Em khi bảng có ĐỦ 2 cột (công thức IF(H=TRUE/FALSE; G; 0)).
  // Bảng chỉ có 1 cột chi phí (vd TIỀN CHI CỦA ANH) → cộng thẳng giá trị ô.
  const splitPayer = anhCol >= 0 && emCol >= 0;

  let total = 0;
  let count = 0;
  const from = table.headerRow + 1;
  const to = Math.min(table.lastDataRow, list.length - 1);

  for (let i = from; i <= to; i++) {
    const row = list[i] || [];
    if (isTotalRowIn(row, table)) continue;
    const blank = row.slice(0, 10).every(v => String(v == null ? '' : v).trim() === '');
    if (blank) continue;

    const amount = rowAmount(row, table);
    if (!(amount > 0)) continue;
    const payer = payerOf(row, table);

    total += amount;
    count++;

    for (const c of cols) {
      let v;
      if (c === amountCol) {
        v = amount;
      } else if (splitPayer && c === anhCol) {
        // Cột Anh trả là công thức = IF(H=TRUE; G; 0) → tính lại theo checkbox
        v = payer ? amount : 0;
      } else if (splitPayer && c === emCol) {
        v = payer ? 0 : amount;
      } else {
        v = parseMoneyCell(row[c]);
      }
      if (Number.isFinite(v) && v > 0) sums[c] += v;
    }
  }

  return { count, total, sums, payerCol, amountCol, cols };
}

module.exports = {
  MONEY_RE, SKIP_RE,
  payerColumnOf, payerValue, payerOf, rowAmount, totalColumns, summarizeTable
};
