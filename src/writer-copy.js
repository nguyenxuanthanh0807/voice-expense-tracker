// =====================================================
// WRITER-COPY — copy công thức / dòng phía trên khi chèn dòng mới
// =====================================================

const { SPREADSHEET_ID, isHighlightColor } = require('./config');
const { colLetter, normalizeCell } = require('./tables');

// Cột nhập tay: không copy từ dòng trên khi chèn dòng mới
const MANUAL_COLS = new Set(['nhóm', 'chi tiết']);

/**
 * Copy công thức của dòng phía trên vào các cột app KHÔNG ghi,
 * để các cột tính toán (Chênh lệch, Tiền quỹ, Trạng thái…) tự chạy.
 * writtenCols: Set các cột (0-based) app đã ghi giá trị.
 */
async function copyFormulasFromAbove(sheets, sheetTitle, gid, table, rowIndex, writtenCols) {
  const startCol = table.startCol || 0;
  const colCount = (table.columnNames || []).length;
  const firstDataRow = table.headerRow + 1;             // 0-based
  if (!colCount || rowIndex <= firstDataRow) return 0;

  const range = `'${sheetTitle}'!` +
    `${colLetter(startCol + 1)}${firstDataRow + 1}:${colLetter(startCol + colCount)}${rowIndex + 1}`;
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range,
    valueRenderOption: 'FORMULA'
  });
  const values = res.data.values || [];

  // Dòng gần nhất phía trên có công thức ở cột mà app không ghi
  const hasFormula = (row) => (row || []).some((v, c) =>
    typeof v === 'string' && v.startsWith('=') && !writtenCols.has(startCol + c));

  let srcOffset = -1;
  for (let i = values.length - 1; i >= 0; i--) {
    if (hasFormula(values[i])) { srcOffset = i; break; }
  }
  if (srcOffset < 0) return 0;

  const srcRowIndex = firstDataRow + srcOffset;         // 0-based
  const srcRow = values[srcOffset] || [];
  const destRow = values[rowIndex - firstDataRow] || []; // dòng đích (có thể đã có công thức sẵn)
  const requests = [];
  srcRow.forEach((v, c) => {
    const col = startCol + c;
    if (writtenCols.has(col)) return;
    if (typeof v !== 'string' || !v.startsWith('=')) return;
    const destVal = String(destRow[c] == null ? '' : destRow[c]).trim();
    if (destVal !== '') return;                         // ô đích đã có nội dung → không đè
    requests.push({
      copyPaste: {
        source: {
          sheetId: gid,
          startRowIndex: srcRowIndex, endRowIndex: srcRowIndex + 1,
          startColumnIndex: col, endColumnIndex: col + 1
        },
        destination: {
          sheetId: gid,
          startRowIndex: rowIndex, endRowIndex: rowIndex + 1,
          startColumnIndex: col, endColumnIndex: col + 1
        },
        pasteType: 'PASTE_FORMULA',
        pasteOrientation: 'NORMAL'
      }
    });
  });
  if (requests.length === 0) return 0;

  await sheets.spreadsheets.batchUpdate({
    spreadsheetId: SPREADSHEET_ID,
    requestBody: { requests }
  });
  return requests.length;
}

/**
 * Copy nguyên dòng phía trên (giá trị + công thức) vào các cột app KHÔNG ghi.
 * Dùng khi phải chèn dòng mới: giữ được hằng số của bảng (vd "Thu nhập dự kiến" 600.000).
 */
async function copyRowFromAbove(sheets, sheetTitle, gid, table, rowIndex, writtenCols) {
  const srcRow = rowIndex - 1;
  if (srcRow <= table.headerRow) return 0;

  const startCol = table.startCol || 0;
  const colCount = (table.columnNames || []).length;
  if (!colCount) return 0;

  const range = `'${sheetTitle}'!` +
    `${colLetter(startCol + 1)}${srcRow + 1}:${colLetter(startCol + colCount)}${srcRow + 1}`;
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range,
    valueRenderOption: 'FORMULA'
  });
  const src = (res.data.values || [[]])[0] || [];

  const requests = [];
  src.forEach((v, c) => {
    const col = startCol + c;
    if (writtenCols.has(col)) return;
    // Không copy checkbox "Ai Chi" / ô TRUE-FALSE: dòng mới sẽ bị tự phân loại Anh/Em
    if (typeof v === 'boolean' || /^(true|false)$/i.test(String(v == null ? '' : v).trim())) return;
    if (normalizeCell(table.columnNames[c]) === 'ai chi') return;
    // Cột nhập tay (Nhóm/Chi tiết) không copy sang dòng mới
    if (MANUAL_COLS.has(normalizeCell(table.columnNames[c]))) return;
    if (String(v == null ? '' : v).trim() === '') return;
    requests.push({
      copyPaste: {
        source: {
          sheetId: gid,
          startRowIndex: srcRow, endRowIndex: srcRow + 1,
          startColumnIndex: col, endColumnIndex: col + 1
        },
        destination: {
          sheetId: gid,
          startRowIndex: rowIndex, endRowIndex: rowIndex + 1,
          startColumnIndex: col, endColumnIndex: col + 1
        },
        pasteType: 'PASTE_NORMAL',
        pasteOrientation: 'NORMAL'
      }
    });
  });
  if (requests.length === 0) return 0;

  await sheets.spreadsheets.batchUpdate({
    spreadsheetId: SPREADSHEET_ID,
    requestBody: { requests }
  });
  return requests.length;
}

/**
 * Tìm dòng dữ liệu "sạch" (không đang tô vàng highlight) gần nhất phía trên
 * để làm mẫu định dạng khi chèn dòng mới.
 * Trả về { rowIndex, bg } (bg: mảng màu nền theo cột) hoặc null.
 */
async function findFormatTemplate(sheets, sheetTitle, gid, table, beforeRow0, afterRow0) {
  const startCol = table.startCol || 0;
  const colCount = (table.columnNames || []).length;
  const from = table.headerRow + 1;
  const to = beforeRow0;
  if (!colCount) return null;

  // 1) Ưu tiên dòng dữ liệu sạch phía trên (như cũ)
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
    let fallback = null;
    for (let i = rowData.length - 1; i >= 0; i--) {
      const vals = (rowData[i] && rowData[i].values) || [];
      const bg = [];
      let highlighted = false;
      for (let c = 0; c < colCount; c++) {
        const color = vals[c] && vals[c].userEnteredFormat && vals[c].userEnteredFormat.backgroundColor;
        const hi = isHighlightColor(color);
        if (hi) highlighted = true;
        bg.push(hi ? null : (color || null));
      }
      const cand = { rowIndex: from + i, bg };
      if (!highlighted) return cand;
      if (!fallback) fallback = cand;
    }
    if (fallback) return fallback;
  }

  // 2) Không có dòng phía trên (vd chèn ngay dưới header): lấy dòng mẫu sạch
  //    vừa bị đẩy xuống dưới nếu dòng đó còn trống (chưa có nội dung).
  if (afterRow0 == null) return null;
  const lookRows = 20;
  const rangeBelow = `'${sheetTitle}'!` +
    `${colLetter(startCol + 1)}${afterRow0 + 1}:${colLetter(startCol + colCount)}${afterRow0 + lookRows}`;
  const resBelow = await sheets.spreadsheets.get({
    spreadsheetId: SPREADSHEET_ID,
    ranges: [rangeBelow],
    includeGridData: true,
    fields: 'sheets(data(rowData(values(formattedValue,userEnteredFormat.backgroundColor))))'
  });
  const belowData = ((resBelow.data.sheets || [])[0] || {}).data?.[0]?.rowData || [];
  for (let i = 0; i < belowData.length; i++) {
    const vals = (belowData[i] && belowData[i].values) || [];
    const hasValue = vals.some(c =>
      String(c && c.formattedValue != null ? c.formattedValue : '').trim() !== '');
    if (hasValue) break;
    const bg = [];
    let highlighted = false;
    for (let c = 0; c < colCount; c++) {
      const color = vals[c] && vals[c].userEnteredFormat && vals[c].userEnteredFormat.backgroundColor;
      const hi = isHighlightColor(color);
      if (hi) highlighted = true;
      bg.push(hi ? null : (color || null));
    }
    if (!highlighted) return { rowIndex: afterRow0 + i, bg };
  }
  return null;
}

/**
 * Copy định dạng + data validation (checkbox/dropdown) từ dòng mẫu sang dòng mới.
 * Không copy giá trị / công thức (phần đó do copyRowFromAbove lo).
 */
async function copyFormatFromRow(sheets, gid, table, srcRow0, destRow0) {
  const startCol = table.startCol || 0;
  const colCount = (table.columnNames || []).length;
  if (!colCount || srcRow0 == null || srcRow0 === destRow0) return 0;
  const source = {
    sheetId: gid,
    startRowIndex: srcRow0, endRowIndex: srcRow0 + 1,
    startColumnIndex: startCol, endColumnIndex: startCol + colCount
  };
  const destination = {
    sheetId: gid,
    startRowIndex: destRow0, endRowIndex: destRow0 + 1,
    startColumnIndex: startCol, endColumnIndex: startCol + colCount
  };
  const requests = [
    { copyPaste: { source, destination, pasteType: 'PASTE_FORMAT', pasteOrientation: 'NORMAL' } },
    { copyPaste: { source, destination, pasteType: 'PASTE_DATA_VALIDATION', pasteOrientation: 'NORMAL' } }
  ];
  await sheets.spreadsheets.batchUpdate({
    spreadsheetId: SPREADSHEET_ID,
    requestBody: { requests }
  });
  return requests.length;
}

module.exports = {
  copyFormulasFromAbove, copyRowFromAbove, findFormatTemplate, copyFormatFromRow
};
