// =====================================================
// TABLES — nhận diện bảng trong Sheet + dựng dòng cần ghi
// Hàm thuần: không gọi Google API, không đụng file/mạng.
// =====================================================

const { formatVND, buildNoteText, buildRowValues } = require('./row-values');
const { isSystemSheet, isReadOnlySheet, isBackupSheet } = require('./sheet-tabs');

// ---------- Nhận diện các BẢNG có trong sheet ----------
function normalizeCell(v) {
  // NFC: iOS gửi tiếng Việt dạng tổ hợp (NFD), Sheet lưu/trả dạng dựng sẵn (NFC)
  return (v == null ? '' : String(v)).normalize('NFC')
    .replace(/[\u200b-\u200d\ufeff]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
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

/** Cắt 1 dòng theo vùng cột [startCol, endCol) — không truyền thì giữ nguyên */
function rowWindow(row, startCol, endCol) {
  if (startCol == null && endCol == null) return row || [];
  return (row || []).slice(startCol || 0, endCol == null ? undefined : endCol);
}

/** Dòng tổng kết: TỔNG / CÒN LẠI (chỉ xét vùng cột truyền vào) */
function isTotalRow(row, startCol, endCol) {
  const c = rowWindow(row, startCol, endCol).map(normalizeCell);
  return c.some(x => x === 'tổng' || x === 'còn lại');
}

/** Dòng tổng kết của đúng bảng — bỏ qua bảng phụ nằm ngoài các cột của bảng */
function isTotalRowIn(row, table) {
  if (!table) return isTotalRow(row);
  const start = table.startCol || 0;
  const end = start + ((table.columnNames || []).length || 10);
  return isTotalRow(row, start, end);
}

/** Dòng này có phải header của một bảng? */
function isTableHeaderRow(row, startCol, endCol) {
  const r = rowWindow(row, startCol, endCol);
  if (!r || r.length === 0) return false;
  if (isDateCell(r[0])) return false;
  if (isHeaderRemnant(r)) return true;
  const c = r.map(normalizeCell);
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

  // Chỉ quét đúng vùng cột của bảng (bảng phụ ở cột khác không được làm dừng)
  const scanStart = range ? startCol : 0;
  const scanEnd = range ? range.endColumnIndex : 10;
  for (let j = headerRow + 1; j < endRow; j++) {
    const row = rows[j] || [];
    const rowWin = rowWindow(row, scanStart, scanEnd);
    const txt = rowWin.map(normalizeCell).join(' | ').replace(/\|/g, '').trim();
    if (txt === '') break;
    if (isTableHeaderRow(row, scanStart, scanEnd)) break;
    if (isTotalRow(row, scanStart, scanEnd)) break;

    last = j;
    dataCount++;
    if (isDateCell(row[scanStart])) { dateCount++; lastDated = j; }
    if (isAmountCell(row[scanStart + 2])) hasAnh = true;
    if (isAmountCell(row[scanStart + 3])) hasQuy = true;
  }

  // Bảng có >=50% dòng ghi ngày → dòng cuối là dòng cuối có ngày
  const useDated = dataCount > 0 && (dateCount / dataCount) >= 0.5;
  let lastDataRow = useDated ? lastDated : last;

  // Nếu dòng cuối cùng của Table là dòng footer (không có ngày) → chèn TRƯỚC nó
  if (range) {
    const footerIdx = endRow - 1;
    const footerRow = rows[footerIdx] || [];
    const footerEmpty = footerRow.map(normalizeCell).join('').trim() === '';
    const footerHasDate = isDateCell(footerRow[scanStart]);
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
  const payerCol = names.findIndex(n => n === 'ai chi');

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

  // Đếm dòng có dữ liệu thật (bỏ dòng chỉ có công thức/checkbox)
  let dataRows = 0;
  for (let j = headerRow + 1; j <= lastDataRow; j++) {
    const row = rows[j] || [];
    const hasDate = String(row[dateCol] == null ? '' : row[dateCol]).trim() !== '';
    const hasNote = noteCol >= 0 && String(row[noteCol] == null ? '' : row[noteCol]).trim() !== '';
    const amt = amountCol >= 0 ? parseMoneyCell(row[amountCol]) : NaN;
    if (hasDate || hasNote || (Number.isFinite(amt) && amt > 0)) dataRows++;
  }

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
    payerCol,
    columnNames: names,
    dataRows,
    rows: Math.max(0, lastDataRow - headerRow)
  };
}

/**
 * Dò tất cả các bảng trong sheet.
 * Ưu tiên Table do Google Sheets quản lý (có tên), sau đó tới các khối tự nhận diện.
 */
function detectTables(rows, apiTables = []) {
  const tables = [];
  const skipped = [];
  const inApiRange = (i) => apiTables.some(t =>
    t.range && i >= t.range.startRowIndex && i < t.range.endRowIndex);

  // 1) Các Table thật (có tên hiển thị trong sheet)
  for (const at of apiTables) {
    if (!at.range) continue;
    const startCol = at.range.startColumnIndex || 0;
    const endCol = at.range.endColumnIndex == null ? 0 : at.range.endColumnIndex;

    // App chỉ đọc/ghi vùng A–J (readAllValues đọc A1:J). Bảng lệch cột mà vẫn
    // nhận diện sẽ bị ghi sai cột (index trong bảng ≠ index trên sheet)
    // → bỏ qua và báo rõ, KHÔNG đoán bừa.
    if (startCol !== 0 || endCol > 10) {
      skipped.push({
        name: at.name || `Table dòng ${(at.range.startRowIndex || 0) + 1}`,
        startColumnIndex: startCol,
        endColumnIndex: endCol,
        reason: startCol !== 0
          ? `bắt đầu ở cột ${colLetter(startCol + 1)} (ngoài vùng A–J)`
          : `kết thúc ở cột ${colLetter(endCol)} (ngoài vùng A–J)`
      });
      continue;
    }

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
    t.label = `${label} (${t.dataRows != null ? t.dataRows : t.rows} dòng)`;
  }

  // Gắn kèm danh sách bảng bị bỏ qua để UI / script cảnh báo (array JSON sẽ
  // bỏ thuộc tính này, nên route cần trả riêng).
  tables.skipped = skipped;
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

/** Cảnh báo cột tiền đang là TEXT (không cộng được) — null nếu không có vấn đề */
function amountTypeWarning(table) {
  if (!table || table.amountCol < 0 || table.amountColType !== 'TEXT') return null;
  const colName = String((table.columnNames || [])[table.amountCol] || 'Tiền chi').trim();
  return `Cột "${colName}" đang là kiểu TEXT nên số tiền không cộng được. ` +
    'Trong Google Sheets: bấm tiêu đề cột → Change type → Currency.';
}

module.exports = {
  normalizeCell, isDateCell, isAmountCell, isHeaderRemnant, isTotalRow, isTotalRowIn,
  isTableHeaderRow, detectTables, buildTable, colLetter, isSystemSheet, isReadOnlySheet, isBackupSheet,
  formatVND, buildNoteText, buildRowValues, amountTypeWarning,
  parseMoneyCell, parseVNTime, findRecentDuplicate
};
