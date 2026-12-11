// =====================================================
// TABLES — nhận diện bảng trong Sheet + dựng dòng cần ghi
// Hàm thuần: không gọi Google API, không đụng file/mạng.
// =====================================================

const { withTime } = require('./time');
const { isSystemSheet, isReadOnlySheet } = require('./sheet-tabs');

// ---------- Nhận diện các BẢNG có trong sheet ----------
function normalizeCell(v) {
  return (v == null ? '' : String(v)).toLowerCase().trim();
}

// "28/11/2026", "28/11", "28-29/11", và có giờ: "3/12/2026 15:34"
const DATE_RE = /^\d{1,2}\s*[\/\-]\s*\d{1,2}(\s*[\/\-]\s*\d{2,4})?(\s+\d{1,2}:\d{2}(:\d{2})?)?$/;

/** Ô có phải ngày dạng 28/11/2026 hoặc 28/11 */
function isDateCell(v) {
  return DATE_RE.test(normalizeCell(v));
}

/** Ô có phải số tiền (50.000 đ, 1.184.000,00 đ, 50000) */
function isAmountCell(v) {
  const s = normalizeCell(v).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ');
  if (!/\d/.test(s)) return false;
  return /^-?[\d.,]+\s*(đ|₫|vnd|d)?$/.test(s);
}

/** Dòng header còn sót lại: A–E trống, cột nào đó ghi "Ghi chú" */
function isHeaderRemnant(row) {
  const c = (row || []).map(normalizeCell);
  const leftEmpty = c.slice(0, 5).every(x => x === '');
  const hasNoteHeader = c.slice(5).some(x => x === 'ghi chú');
  return leftEmpty && hasNoteHeader;
}

/** Dòng tổng kết: TỔNG / CÒN LẠI */
function isTotalRow(row) {
  const c = (row || []).map(normalizeCell);
  return c.some(x => x === 'tổng' || x === 'còn lại');
}

/** Dòng này có phải header của một bảng? */
function isTableHeaderRow(row) {
  if (!row || row.length === 0) return false;
  if (isDateCell(row[0])) return false;
  if (isHeaderRemnant(row)) return true;
  const c = row.map(normalizeCell);
  const hasDateCol = c.some(x => x === 'ngày' || x === 'tháng');
  const hasKeyCol = c.some(x =>
    x.includes('thu nhập') || x.includes('chi phí') ||
    x === 'chênh lệch' || x === 'trạng thái');
  return hasDateCol || hasKeyCol;
}

/**
 * Dựng thông tin 1 bảng: vùng dữ liệu + tên cột.
 * @param {Array} rows       toàn bộ values của sheet
 * @param {number} headerRow index (0-based) của dòng header
 * @param {object|null} apiTable  Table metadata từ Sheets API (nếu có)
 */
function buildTable(rows, headerRow, apiTable) {
  const range = apiTable ? apiTable.range : null;
  const endRow = range ? Math.min(range.endRowIndex, rows.length) : rows.length;
  const colProps = apiTable ? (apiTable.columnProperties || []) : [];
  const startCol = range ? (range.startColumnIndex || 0) : 0;

  const columnName = (i) => {
    const p = colProps.find(c => (c.columnIndex || 0) === i);
    if (p && p.columnName) return normalizeCell(p.columnName);
    return normalizeCell((rows[headerRow] || [])[i]);
  };

  // Quét các dòng dữ liệu
  let last = headerRow;
  let lastDated = headerRow;
  let dataCount = 0;
  let dateCount = 0;
  let hasAnh = false;
  let hasQuy = false;

  for (let j = headerRow + 1; j < endRow; j++) {
    const row = rows[j] || [];
    const row10 = row.slice(0, 10); // chỉ xét vùng chính A–J
    const txt = row10.map(normalizeCell).join(' | ').replace(/\|/g, '').trim();
    if (txt === '') break;
    if (isTableHeaderRow(row10)) break;
    if (isTotalRow(row10)) break;

    last = j;
    dataCount++;
    if (isDateCell(row[0])) { dateCount++; lastDated = j; }
    if (isAmountCell(row[2])) hasAnh = true;
    if (isAmountCell(row[3])) hasQuy = true;
  }

  // Bảng có >=50% dòng ghi ngày → dòng cuối là dòng cuối có ngày
  const useDated = dataCount > 0 && (dateCount / dataCount) >= 0.5;
  let lastDataRow = useDated ? lastDated : last;

  // Nếu dòng cuối cùng của Table là dòng footer (không có ngày) → chèn TRƯỚC nó
  if (range) {
    const footerIdx = endRow - 1;
    const footerRow = rows[footerIdx] || [];
    const footerEmpty = footerRow.map(normalizeCell).join('').trim() === '';
    const footerHasDate = isDateCell(footerRow[0]);
    if (!footerEmpty && !footerHasDate && lastDataRow >= footerIdx) {
      lastDataRow = footerIdx - 1;
    }
  }

  // Tên cột
  const colCount = range
    ? (range.endColumnIndex - startCol)
    : Math.max(10, (rows[headerRow] || []).length);

  const names = [];
  for (let i = 0; i < colCount; i++) names.push(columnName(i));

  const idxOf = (kw) => names.findIndex(n => n.includes(kw));

  const dateCol = Math.max(0, names.findIndex(n => n === 'ngày' || n === 'tháng'));
  const dateProp = colProps.find(c => (c.columnIndex == null ? 0 : c.columnIndex) === (dateCol - startCol));
  const dateColType = dateProp && dateProp.columnType ? dateProp.columnType : '';
  const emCol = idxOf('em trả');
  const anhCol = idxOf('anh trả');

  // Cột mô tả: "Ghi chú" hoặc "Nội dung"
  let noteCol = idxOf('ghi chú');
  if (noteCol < 0) noteCol = idxOf('nội dung');
  if (noteCol < 0) noteCol = 5;

  // Cột "Tiền chi" — nơi app ghi số tiền, chờ phân loại em/anh
  let amountCol = idxOf('tiền chi');
  // Bảng có cột ngày đặt tên kiểu "Tiền chi của anh" → idxOf('tiền chi') trúng cột NGÀY.
  // Ghi tiền vào đó sẽ đè mất ngày, nên tìm cột tiền khác (vd "Đã chi").
  if (amountCol === dateCol) {
    amountCol = names.findIndex(n => n === 'đã chi' || n === 'đã trả' || n === 'số tiền');
  }
  const amountProp = amountCol >= 0
    ? (colProps || []).find(c => (c.columnIndex || 0) === amountCol)
    : null;
  const amountColType = amountProp && amountProp.columnType ? amountProp.columnType : '';
  const categoryCol = names.findIndex(n => n === 'nhóm' || n === 'nhom');

  // Loại bảng
  let kind = 'generic';
  if (names.some(n => n.includes('thu nhập'))) kind = 'income';
  else if (emCol >= 0 || anhCol >= 0 || names.some(n => n === 'ai chi')) kind = 'expense';
  else if (hasAnh) kind = 'expense';
  else if (hasQuy) kind = 'fund';

  const label = apiTable && apiTable.name
    ? apiTable.name
    : (kind === 'income' ? 'Thu nhập'
      : kind === 'expense' ? 'Chi phí'
        : `Bảng dòng ${headerRow + 1}`);

  return {
    key: apiTable && apiTable.name ? apiTable.name : String(headerRow),
    headerRow,
    lastDataRow,
    kind,
    label,
    isTable: !!apiTable,
    tableId: apiTable && apiTable.tableId ? apiTable.tableId : null,
    columnProperties: colProps,
    startCol,
    endRow: range ? range.endRowIndex : (lastDataRow + 1),
    dateCol,
    dateColType,
    emCol: emCol >= 0 ? emCol : 1,
    anhCol: anhCol >= 0 ? anhCol : 2,
    hasEmCol: emCol >= 0,
    hasAnhCol: anhCol >= 0,
    noteCol,
    amountCol,
    amountColType,
    categoryCol,
    columnNames: names,
    rows: Math.max(0, lastDataRow - headerRow)
  };
}

/**
 * Dò tất cả các bảng trong sheet.
 * Ưu tiên Table do Google Sheets quản lý (có tên), sau đó tới các khối tự nhận diện.
 */
function detectTables(rows, apiTables = []) {
  const tables = [];
  const inApiRange = (i) => apiTables.some(t =>
    t.range && i >= t.range.startRowIndex && i < t.range.endRowIndex);

  // 1) Các Table thật (có tên hiển thị trong sheet)
  for (const at of apiTables) {
    if (!at.range) continue;
    if ((at.range.startColumnIndex || 0) > 9) continue; // bảng nằm ngoài vùng A–J
    const headerRow = at.range.startRowIndex;
    if (!rows[headerRow]) continue;
    tables.push(buildTable(rows, headerRow, at));
  }

  // 2) Khối dữ liệu không thuộc Table nào (chỉ xét cột A–J)
  for (let i = 0; i < rows.length; i++) {
    if (inApiRange(i)) continue;
    const row = (rows[i] || []).slice(0, 10);
    if (!isTableHeaderRow(row)) continue;
    tables.push(buildTable(rows, i, null));
  }

  tables.sort((a, b) => a.headerRow - b.headerRow);

  // Nhãn: thêm số dòng nếu trùng tên
  const used = {};
  for (const t of tables) {
    let label = t.label;
    used[label] = (used[label] || 0) + 1;
    if (used[label] > 1) label += ` — dòng ${t.headerRow + 1}`;
    t.label = `${label} (${t.rows} dòng)`;
  }

  return tables;
}

/** Số cột → chữ cái (A, B, ..., Z, AA, AB...) */
function colLetter(n) {
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s || 'A';
}

/** Gộp nội dung chi tiêu + số tiền vào 1 chuỗi ghi chú */
function buildNoteText(note, category, amount) {
  const base = String(note || category || '').trim();
  const num = Number(amount) || 0;
  if (!num) return base;

  const money = formatVND(num);                          // "15.000 đ"
  const plain = String(num).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); // "15.000"
  if (base.includes(money) || base.includes(plain)) return base;
  return base ? `${base} — ${money}` : money;
}

/** Dựng mảng giá trị để ghi vào một bảng */
function buildRowValues(table, data) {
  const { date, note } = data;
  const amount = Number(data.amount) || 0;
  const row = [];
  const put = (i, v) => {
    while (row.length < i) row.push('');
    row[i] = v;
  };

  put(table.dateCol || 0, withTime(date));

  // Nhóm (nếu bảng có cột "Nhóm") — chọn trên app, ghi thẳng vào Sheet
  const category = String(data.category || '').trim();
  if (table.categoryCol >= 0 && category) put(table.categoryCol, category);

  // Mô tả chi tiêu (không kèm số tiền — số tiền nằm ở cột riêng)
  const desc = String(note || (table.categoryCol >= 0 ? '' : data.category) || '').trim();

  if (table.kind === 'expense') {
    if (table.amountCol >= 0) {
      // Có cột "Tiền chi" → ghi số tiền vào đó, mô tả vào Ghi chú/Nội dung
      put(table.amountCol, amount);
      put(table.noteCol, desc);
    } else if (table.hasEmCol !== table.hasAnhCol) {
      // Bảng chỉ có 1 cột chi phí (vd TIỀN CHI CỦA ANH) → ghi thẳng vào đó
      put(table.hasEmCol ? table.emCol : table.anhCol, amount);
      put(table.noteCol, desc);
    } else {
      // Không có cột tiền phù hợp → kèm số tiền vào mô tả để không mất dữ liệu
      put(table.noteCol, buildNoteText(note, data.category, amount));
    }
  } else {
    // income / fund / generic: ghi số tiền vào cột thứ 2
    put(1, amount);
    put(table.noteCol, desc);
  }

  while (row.length > 0 && row[row.length - 1] === '') row.pop();
  return row;
}

/** Format số → "50.000 đ" (kiểu VN) */
function formatVND(num) {
  if (!num && num !== 0) return '';
  return new Intl.NumberFormat('vi-VN').format(num) + ' đ';
}

/** Đọc số tiền từ 1 ô: 15000 | "15.000" | "1.184.000,00 đ" → number */
function parseMoneyCell(v) {
  if (typeof v === 'number') return v;
  const s = String(v == null ? '' : v).replace(/[^\d,.-]/g, '');
  if (!s) return NaN;
  // Bỏ dấu chấm ngăn cách nghìn, dấu phẩy là phần thập phân
  return Number(s.replace(/\./g, '').replace(',', '.'));
}

/** "6/12/2026 10:23:01" (giờ VN) → mốc thời gian so sánh được; sai định dạng → null */
function parseVNTime(s) {
  const m = String(s == null ? '' : s)
    .match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return null;
  return Date.UTC(+m[3], +m[2] - 1, +m[1], +m[4], +m[5], +(m[6] || 0));
}

/**
 * Tìm dòng VỪA ghi trùng (cùng nội dung + cùng số tiền, trong `windowMs`)
 * → chống trường hợp mạng lỗi, người dùng bấm ghi lại và bị 2 dòng.
 * @returns {number} index dòng (0-based) hoặc -1
 */
function findRecentDuplicate(rows, table, note, amount, nowMs, windowMs) {
  const win = windowMs == null ? 120000 : windowMs;
  const wantNote = normalizeCell(note);
  if (!wantNote || !amount) return -1;
  if (!Array.isArray(rows) || !table) return -1;

  const amtCol = table.amountCol >= 0
    ? table.amountCol
    : (table.hasAnhCol ? table.anhCol : table.emCol);
  if (amtCol == null || amtCol < 0) return -1;

  const from = Math.max(table.headerRow + 1, table.lastDataRow - 9);
  for (let i = table.lastDataRow; i >= from; i--) {
    const row = rows[i] || [];
    if (normalizeCell(row[table.noteCol]) !== wantNote) continue;
    const amt = parseMoneyCell(row[amtCol]);
    if (!(Math.abs(amt - Number(amount)) < 0.5)) continue;
    const t = parseVNTime(row[table.dateCol]);
    if (t != null && Math.abs(nowMs - t) <= win) return i;
  }
  return -1;
}

module.exports = {
  normalizeCell, isDateCell, isAmountCell, isHeaderRemnant, isTotalRow,
  isTableHeaderRow, detectTables, buildTable, colLetter, isSystemSheet, isReadOnlySheet,
  formatVND, buildNoteText, buildRowValues,
  parseMoneyCell, parseVNTime, findRecentDuplicate
};
