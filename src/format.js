// =====================================================
// FORMAT ? t? m?u highlight + ??nh d?ng ng?y c?a b?ng
// =====================================================

const { SPREADSHEET_ID, HIGHLIGHT_COLOR, NO_FILL_COLOR, isHighlightColor } = require('./config');
const { colLetter } = require('./tables');
const { pickDateFormat, DATE_TIME_FORMAT } = require('./time');
const { invalidateMetaCache } = require('./sheets-client');

/**
 * Xoá màu highlight của các dòng trước đó + (tuỳ chọn) tô vàng dòng mới.
 * Gộp trong 1 batchUpdate để giảm số lời gọi API.
 * @param {number|null} highlightRow0 0-based, dòng cần tô vàng
 */
async function clearPreviousHighlight(sheets, sheetTitle, gid, table, lastRow0, highlightRow0) {
  const startCol = table.startCol || 0;
  const colCount = (table.columnNames || []).length;
  if (!colCount) return 0;

  const from = table.headerRow + 1;                       // 0-based
  const to = Math.max(lastRow0 == null ? -1 : lastRow0, table.lastDataRow);

  const requests = [];
  if (to >= from) {
    const range = `'${sheetTitle}'!` +
      `${colLetter(startCol + 1)}${from + 1}:${colLetter(startCol + colCount)}${to + 1}`;
    const res = await sheets.spreadsheets.get({
      spreadsheetId: SPREADSHEET_ID,
      ranges: [range],
      includeGridData: true,
      fields: 'sheets(data(rowData(values(userEnteredFormat.backgroundColor))))'
    });
    const rowData = ((res.data.sheets || [])[0] || {}).data?.[0]?.rowData || [];

    rowData.forEach((rd, i) => {
      const vals = (rd && rd.values) || [];
      const hit = vals.some(c => isHighlightColor(c && c.userEnteredFormat && c.userEnteredFormat.backgroundColor));
      if (!hit) return;
      const row0 = from + i;
      requests.push({
        repeatCell: {
          range: {
            sheetId: gid,
            startRowIndex: row0, endRowIndex: row0 + 1,
            startColumnIndex: startCol, endColumnIndex: startCol + colCount
          },
          cell: { userEnteredFormat: { backgroundColor: NO_FILL_COLOR } },
          fields: 'userEnteredFormat.backgroundColor'
        }
      });
    });
  }

  // Tô vàng dòng vừa ghi trong cùng batch
  if (highlightRow0 != null) {
    requests.push({
      repeatCell: {
        range: {
          sheetId: gid,
          startRowIndex: highlightRow0, endRowIndex: highlightRow0 + 1,
          startColumnIndex: startCol, endColumnIndex: startCol + colCount
        },
        cell: { userEnteredFormat: { backgroundColor: HIGHLIGHT_COLOR } },
        fields: 'userEnteredFormat.backgroundColor'
      }
    });
  }

  if (requests.length === 0) return 0;

  await sheets.spreadsheets.batchUpdate({
    spreadsheetId: SPREADSHEET_ID,
    requestBody: { requests }
  });
  return requests.length;
}

/**
 * Ô (0-based) có nằm trong vùng bảo vệ nào không.
 */
function isProtectedCell(protections, sheetId, rowIndex, colIndex) {
  return (protections || []).some(p => {
    const r = p.range || {};
    if (r.sheetId != null && r.sheetId !== sheetId) return false;
    const inRows = (r.startRowIndex == null || rowIndex >= r.startRowIndex) &&
      (r.endRowIndex == null || rowIndex < r.endRowIndex);
    const inCols = (r.startColumnIndex == null || colIndex >= r.startColumnIndex) &&
      (r.endColumnIndex == null || colIndex < r.endColumnIndex);
    return inRows && inCols;
  });
}

/**
 * Đặt định dạng ngày (+ giờ) cho cột ngày của 1 bảng.
 * Ô nào có giờ → "dd/mm/yyyy hh:mm", ô chỉ có ngày → "dd/mm/yyyy".
 * lastRow1Based: dòng cuối cần xử lý (mặc định = dòng dữ liệu cuối của bảng).
 * protections: danh sách protectedRanges của sheet — ô bị khoá sẽ được bỏ qua.
 * opts.onlyRow: chỉ định dạng đúng 1 dòng (1-based) — dùng khi vừa ghi xong,
 *               tránh quét lại cả cột mỗi lần ghi.
 */
async function formatDateColumn(sheets, sheetTitle, gid, table, lastRow1Based, protections, opts = {}) {
  const col = table.dateCol || 0;
  // Cột kiểu TEXT: ngày được ghi dạng chữ, không cần number format
  if (table.dateColType === 'TEXT') return 0;
  const dc = colLetter(col + 1);
  const onlyRow = opts.onlyRow || null;
  const from = onlyRow || (table.headerRow + 2);          // 1-based, dòng dữ liệu đầu tiên
  const to = onlyRow || lastRow1Based || (table.lastDataRow + 1);  // 1-based, dòng cuối
  if (!(to >= from)) return 0;

  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `'${sheetTitle}'!${dc}${from}:${dc}${to}`,
    valueRenderOption: 'UNFORMATTED_VALUE'
  });
  const values = (res.data.values || []).map(r => (r || [])[0]);

  const requests = [];
  values.forEach((v, i) => {
    const numberFormat = pickDateFormat(v);
    if (!numberFormat) return;
    const rowIndex = from - 1 + i;                        // 0-based
    if (isProtectedCell(protections, gid, rowIndex, col)) return;
    requests.push({
      repeatCell: {
        range: {
          sheetId: gid,
          startRowIndex: rowIndex,
          endRowIndex: rowIndex + 1,
          startColumnIndex: col,
          endColumnIndex: col + 1
        },
        cell: { userEnteredFormat: { numberFormat } },
        fields: 'userEnteredFormat.numberFormat'
      }
    });
  });

  // Chia lô để tránh request quá lớn với bảng dài
  for (let i = 0; i < requests.length; i += 200) {
    await sheets.spreadsheets.batchUpdate({
      spreadsheetId: SPREADSHEET_ID,
      requestBody: { requests: requests.slice(i, i + 200) }
    });
  }
  return requests.length;
}

/**
 * Google Sheets Table quy định định dạng của từng cột — muốn cột ngày hiện cả giờ
 * thì phải đổi columnType từ DATE → DATE_TIME (đặt numberFormat trực tiếp sẽ bị ghi đè).
 * Chỉ đổi khi cột đang là DATE; cột DROPDOWN/TEXT thì để nguyên.
 */
async function ensureDateTimeColumn(sheets, gid, table) {
  if (!table.tableId || table.dateColType !== 'DATE') return false;

  const props = (table.columnProperties || []).map((p, i) => ({
    ...p,
    columnIndex: p.columnIndex == null ? i : p.columnIndex
  }));
  const target = props.find(p => p.columnIndex === (table.dateCol - table.startCol));
  if (!target || target.columnType !== 'DATE') return false;

  target.columnType = 'DATE_TIME';
  await sheets.spreadsheets.batchUpdate({
    spreadsheetId: SPREADSHEET_ID,
    requestBody: {
      requests: [{
        updateTable: {
          table: { tableId: table.tableId, columnProperties: props },
          fields: 'columnProperties'
        }
      }]
    }
  });
  invalidateMetaCache();
  return true;
}

module.exports = {
  clearPreviousHighlight, isProtectedCell, formatDateColumn, ensureDateTimeColumn
};
