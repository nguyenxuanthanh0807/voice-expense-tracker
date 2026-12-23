// =====================================================
// ROW-VERIFY — kiểm chứng dòng vừa ghi (đọc lại từ Sheet)
// Hàm thuần: không gọi Google API, không đụng file/mạng.
// =====================================================

const { colLetter, normalizeCell, parseMoneyCell } = require('./tables');

/** Cột bắt đầu/kết thúc (0-based, tuyệt đối) của 1 bảng */
function tableColumnBounds(table) {
  const startCol = (table && table.startCol) || 0;
  const colCount = ((table && table.columnNames) || []).length || 10;
  return { startCol, endCol: startCol + colCount - 1 };
}

/** A1 range để đọc lại đúng 1 dòng trong phạm vi bảng */
function readBackRange(sheetTitle, table, rowNumber) {
  const { startCol, endCol } = tableColumnBounds(table);
  return `'${sheetTitle}'!${colLetter(startCol + 1)}${rowNumber}:` +
    `${colLetter(endCol + 1)}${rowNumber}`;
}

function toBool(v) {
  return v === true || /^true$/i.test(String(v == null ? '' : v).trim());
}

function dateToken(v) {
  const m = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(String(v == null ? '' : v));
  if (!m) return '';
  // Sheet hiển thị ngày 2 chữ số (07/12/2026) còn input có thể là 7/12/2026
  const d = String(Number(m[1])).padStart(2, '0');
  const mo = String(Number(m[2])).padStart(2, '0');
  return `${d}/${mo}/${m[3]}`;
}

function sameCellValue(table, col, expected, actual) {
  if (col === table.payerCol) return toBool(expected) === toBool(actual);

  if (col === (table.dateCol || 0)) {
    const got = String(actual == null ? '' : actual).trim();
    if (!got) return false;
    const a = dateToken(expected);
    const b = dateToken(got);
    return !a || !b || a === b;
  }

  const isMoneyCol = col === table.amountCol ||
    (table.hasAnhCol && col === table.anhCol) ||
    (table.hasEmCol && col === table.emCol);
  if (typeof expected === 'number' || isMoneyCol) {
    const e = typeof expected === 'number' ? expected : parseMoneyCell(expected);
    const a = parseMoneyCell(actual);
    if (Number.isFinite(e) && Number.isFinite(a)) return Math.abs(e - a) < 0.5;
    return false;
  }

  return normalizeCell(expected) === normalizeCell(actual);
}

/**
 * So các ô app đã ghi với dữ liệu đọc lại từ Sheet.
 * @returns {string|null} mô tả ô lệch đầu tiên, null nếu khớp hết
 */
function verifyWrittenRow(table, rowValues, writtenCols, readBack) {
  if (!Array.isArray(readBack) || readBack.length === 0) {
    return 'Không đọc lại được dòng vừa ghi để kiểm chứng.';
  }
  const cols = writtenCols instanceof Set ? [...writtenCols] : (writtenCols || []);
  for (const col of cols) {
    const expected = rowValues[col];
    if (expected === '' || expected == null) continue;
    const actual = readBack[col];
    if (!sameCellValue(table, col, expected, actual)) {
      return `Dữ liệu đọc lại không khớp cột ${col + 1}: gửi ` +
        `"${expected}" nhưng Sheet có "${actual == null ? '' : actual}".`;
    }
  }
  return null;
}

module.exports = { tableColumnBounds, readBackRange, verifyWrittenRow };
