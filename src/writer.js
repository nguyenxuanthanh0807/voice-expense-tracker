// =====================================================
// WRITER ? lu?ng ghi 1 d?ng v?o b?ng c?a Sheet
//
// G?m: t?m d?ng tr?ng, ghi gi? tr?, copy c?ng th?c/gi? tr? d?ng tr?n,
// ??nh d?ng ng?y, t? m?u d?ng v?a ghi.
// Kh?ng ch?a logic HTTP ? ch? nh?n (sheets, sheetTitle, gid, table).
// =====================================================

const { SPREADSHEET_ID, HIGHLIGHT_COLOR, NO_FILL_COLOR, isHighlightColor } = require('./config');
const { colLetter, normalizeCell, isTotalRow } = require('./tables');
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

// ---------- Ghi 1 dòng vào bảng: dòng trống đầu tiên, hoặc chèn dòng mới ----------

/**
 * Dòng `row0` còn trống ở các cột app sẽ ghi không?
 * Đọc lại từ Sheet bằng FORMULA để:
 *  - tránh 2 request song song cùng chọn 1 dòng (ghi đè nhau)
 *  - KHÔNG ghi đè ô đang chứa công thức
 */
async function rowIsFreeForWrite(sheets, sheetTitle, table, row0, writtenCols) {
  const startCol = table.startCol || 0;
  const colCount = (table.columnNames || []).length;
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `'${sheetTitle}'!${colLetter(startCol + 1)}${row0 + 1}:${colLetter(startCol + colCount)}${row0 + 1}`,
    valueRenderOption: 'FORMULA'
  });
  const vals = (res.data.values || [[]])[0] || [];
  for (const c of writtenCols) {
    const v = String(vals[c - startCol] == null ? '' : vals[c - startCol]).trim();
    if (v !== '') return false;
  }
  return true;
}

async function insertRowInTable(sheets, sheetTitle, gid, table, rowValues, rows) {
  const writtenCols = new Set();
  rowValues.forEach((v, i) => { if (v !== '' && v != null) writtenCols.add(i); });

  // 1) Tìm dòng trống đầu tiên trong bảng (dòng đã kéo sẵn công thức)
  let targetRow = -1;                       // 0-based
  if (Array.isArray(rows) && rows.length > 0) {
    // quét hết phạm vi bảng (kể cả các dòng trống phía dưới), trừ dòng tổng
    let searchEnd = table.lastDataRow;
    if (table.isTable && table.endRow) {
      searchEnd = Math.min(table.endRow - 1, rows.length - 1);
    }
    for (let i = table.headerRow + 1; i <= searchEnd; i++) {
      const row = rows[i] || [];
      if (isTotalRow(row)) break;
      const free = [...writtenCols].every(c =>
        String(row[c] == null ? '' : row[c]).trim() === '');
      if (!free) continue;
      // Đọc lại dòng đích ngay trước khi ghi (dữ liệu `rows` có thể đã cũ)
      const stillFree = await rowIsFreeForWrite(sheets, sheetTitle, table, i, writtenCols);
      if (stillFree) { targetRow = i; break; }
    }
  }

  const mode = targetRow >= 0 ? 'fill' : 'insert';

  // 2) Không có dòng trống → chèn dòng mới ngay trên dòng tổng
  if (mode === 'insert') {
    targetRow = table.lastDataRow + 1;
    await sheets.spreadsheets.batchUpdate({
      spreadsheetId: SPREADSHEET_ID,
      requestBody: {
        requests: [{
          insertDimension: {
            range: {
              sheetId: gid,
              dimension: 'ROWS',
              startIndex: targetRow,
              endIndex: targetRow + 1
            },
            inheritFromBefore: true
          }
        }]
      }
    });
  }

  const rowNumber = targetRow + 1;

  // Chèn dòng mới → copy nguyên dòng phía trên (giá trị + công thức) cho các cột
  // app không ghi, để giữ hằng số của bảng (vd "Thu nhập dự kiến" 600.000)
  if (mode === 'insert') {
    try {
      await copyRowFromAbove(sheets, sheetTitle, gid, table, targetRow, writtenCols);
    } catch (e) {
      console.warn('Không copy được dòng phía trên:', e.message);
    }
  }

  // CHỈ ghi những ô có giá trị — không ghi ô trống, để công thức của dòng
  // (Chênh lệch, Tiền quỹ, Trạng thái…) vẫn chạy như khi kéo công thức trong Sheet
  const data = [];
  rowValues.forEach((v, i) => {
    if (v === '' || v == null) return;
    data.push({
      range: `'${sheetTitle}'!${colLetter(i + 1)}${rowNumber}`,
      values: [[v]]
    });
  });
  if (data.length > 0) {
    await sheets.spreadsheets.values.batchUpdate({
      spreadsheetId: SPREADSHEET_ID,
      requestBody: { valueInputOption: 'USER_ENTERED', data }
    });
  }

  // Dòng có sẵn trong bảng: chỉ bù những ô công thức còn trống
  if (mode === 'fill') {
    try {
      await copyFormulasFromAbove(sheets, sheetTitle, gid, table, targetRow, writtenCols);
    } catch (e) {
      console.warn('Không copy được công thức cho dòng mới:', e.message);
    }
  }

  // Cột ngày kiểu TEXT → ghi ngày dạng chữ để Sheet không đổi thành số serial
  if (table.dateColType === 'TEXT') {
    const dateIdx = table.dateCol || 0;
    const dc = colLetter(dateIdx + 1);
    await sheets.spreadsheets.values.update({
      spreadsheetId: SPREADSHEET_ID,
      range: `'${sheetTitle}'!${dc}${rowNumber}`,
      valueInputOption: 'RAW',
      requestBody: { values: [[String(rowValues[dateIdx] || '')]] }
    });
  }

  // Cột ngày của Table phải là DATE_TIME mới hiện được giờ (numberFormat bị Table ghi đè)
  try {
    await ensureDateTimeColumn(sheets, gid, table);
  } catch (e) {
    console.warn('Không đổi được cột ngày sang ngày+giờ:', e.message);
  }

  // Chỉ đặt định dạng ngày (+ giờ) cho đúng dòng vừa ghi (không quét cả cột)
  try {
    await formatDateColumn(sheets, sheetTitle, gid, table, rowNumber, undefined, { onlyRow: rowNumber });
  } catch (e) {
    // Cột bị khoá (protected) → ít nhất đặt định dạng cho đúng dòng vừa ghi
    const dateIdx = table.dateCol || 0;
    try {
      await sheets.spreadsheets.batchUpdate({
        spreadsheetId: SPREADSHEET_ID,
        requestBody: {
          requests: [{
            repeatCell: {
              range: {
                sheetId: gid,
                startRowIndex: targetRow,
                endRowIndex: targetRow + 1,
                startColumnIndex: dateIdx,
                endColumnIndex: dateIdx + 1
              },
              cell: { userEnteredFormat: { numberFormat: DATE_TIME_FORMAT } },
              fields: 'userEnteredFormat.numberFormat'
            }
          }]
        }
      });
    } catch (e2) {
      console.warn('Không đặt được định dạng ngày+giờ:', e2.message);
    }
  }

  // Tô vàng dòng vừa ghi + bỏ tô dòng của lần ghi trước (1 batchUpdate)
  try {
    await clearPreviousHighlight(sheets, sheetTitle, gid, table, targetRow, targetRow);
  } catch (e) {
    console.warn('Không tô được dòng mới:', e.message);
  }

  // Đọc lại dòng vừa ghi (để lấy đúng giá trị Sheet đã chuẩn hoá)
  const check = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `'${sheetTitle}'!A${rowNumber}:J${rowNumber}`
  });
  const readBack = (check.data.values || [[]])[0] || [];

  return {
    insertedRow: rowNumber,
    mode,
    writtenCols: [...writtenCols],
    tableKey: table.key,
    label: table.label,
    values: rowValues,
    readBack
  };
}

module.exports = {
  clearPreviousHighlight, isProtectedCell, formatDateColumn, ensureDateTimeColumn,
  copyFormulasFromAbove, copyRowFromAbove, rowIsFreeForWrite, insertRowInTable
};
