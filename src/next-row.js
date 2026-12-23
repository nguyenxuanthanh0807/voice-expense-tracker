// =====================================================
// NEXT-ROW — dòng trống ngay dưới bảng tự nhận diện
//
// Tab du lịch không có Google Sheets Table metadata nên buildTable() coi
// lastDataRow = dòng dữ liệu cuối. Nếu writer không thấy dòng trống bên dưới,
// nó insertDimension ngay dưới header → kế thừa format header (chữ trắng,
// in đậm, mất checkbox) và đẩy công thức TỔNG KẾT lệch dòng.
// Hàm thuần: không gọi Google API.
// =====================================================

const { isTableHeaderRow, isTotalRowIn } = require('./tables');

/** Dòng trống ngay dưới bảng (0-based) hoặc -1 nếu không an toàn */
function nextFreeRowBelow(rows, table) {
  if (!table || table.isTable) return -1;
  const start = (table.lastDataRow || 0) + 1;
  const startCol = table.startCol || 0;
  const colCount = (table.columnNames || []).length || 10;
  const row = Array.isArray(rows) ? rows[start] : null;
  if (row && row.length) {
    if (isTableHeaderRow(row, startCol, startCol + colCount)) return -1;
    if (isTotalRowIn(row, table)) return -1;
    const win = row.slice(startCol, startCol + colCount);
    const hasContent = win.some(v => {
      if (v == null || typeof v === 'boolean') return false;
      const s = String(v).trim();
      return s !== '' && !/^(true|false)$/i.test(s);
    });
    if (hasContent) return -1;
  }
  return start;
}

module.exports = { nextFreeRowBelow };
