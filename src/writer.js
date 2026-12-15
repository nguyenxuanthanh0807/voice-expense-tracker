// =====================================================
// WRITER ? ghi 1 d?ng v?o b?ng c?a Sheet
//
// G?m: t?m d?ng tr?ng, ghi gi? tr?, copy c?ng th?c/gi? tr? d?ng tr?n,
// v? g?i ph?n ??nh d?ng/t? m?u (src/format.js).
// =====================================================

const { SPREADSHEET_ID } = require('./config');
const { colLetter, normalizeCell, isTotalRowIn } = require('./tables');
const { pickDateFormat } = require('./time');
const { invalidateMetaCache } = require('./sheets-client');
const {
  clearPreviousHighlight, ensureDateTimeColumn, isProtectedCell
} = require('./format');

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

async function insertRowInTable(sheets, sheetTitle, gid, table, rowValues, rows, protections, timings) {
  const t = timings || {};
  const tAll = Date.now();
  const writtenCols = new Set();
  rowValues.forEach((v, i) => { if (v !== '' && v != null) writtenCols.add(i); });

  // Checkbox "Ai Chi" mặc định FALSE ở dòng trống → không tính là "đã có dữ liệu".
  // Vẫn ghi/hoàn tác cột này, nhưng khi tìm dòng trống thì bỏ qua nó.
  const freeCheckCols = new Set([...writtenCols].filter(c => c !== table.payerCol));

  // 1) Tìm dòng trống đầu tiên trong bảng (dòng đã kéo sẵn công thức)
  const tFind = Date.now();
  let targetRow = -1;                       // 0-based
  if (Array.isArray(rows) && rows.length > 0) {
    // quét hết phạm vi bảng (kể cả các dòng trống phía dưới), trừ dòng tổng
    let searchEnd = table.lastDataRow;
    if (table.isTable && table.endRow) {
      searchEnd = Math.min(table.endRow - 1, rows.length - 1);
    }
    for (let i = table.headerRow + 1; i <= searchEnd; i++) {
      const row = rows[i] || [];
      if (isTotalRowIn(row, table)) break;
      const free = [...freeCheckCols].every(c =>
        String(row[c] == null ? '' : row[c]).trim() === '');
      if (!free) continue;
      // Đọc lại dòng đích ngay trước khi ghi (dữ liệu `rows` có thể đã cũ)
      const stillFree = await rowIsFreeForWrite(sheets, sheetTitle, table, i, freeCheckCols);
      if (stillFree) { targetRow = i; break; }
    }
  }

  const mode = targetRow >= 0 ? 'fill' : 'insert';
  t.free = Date.now() - tFind;

  // 2) Không có dòng trống → chèn dòng mới ngay trên dòng tổng
  const tInsert = Date.now();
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
    // Chèn dòng làm range Table giãn ra → xoá cache để lần ghi sau thấy range mới.
    invalidateMetaCache();
  }
  t.insertDimension = Date.now() - tInsert;

  const rowNumber = targetRow + 1;

  // Chèn dòng mới → copy nguyên dòng phía trên (giá trị + công thức) cho các cột
  // app không ghi, để giữ hằng số của bảng (vd "Thu nhập dự kiến" 600.000)
  const tCopyRow = Date.now();
  if (mode === 'insert') {
    try {
      await copyRowFromAbove(sheets, sheetTitle, gid, table, targetRow, writtenCols);
    } catch (e) {
      console.warn('Không copy được dòng phía trên:', e.message);
    }
  }
  t.copyRow = Date.now() - tCopyRow;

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
    const tWrite = Date.now();
    await sheets.spreadsheets.values.batchUpdate({
      spreadsheetId: SPREADSHEET_ID,
      requestBody: { valueInputOption: 'USER_ENTERED', data }
    });
    t.write = Date.now() - tWrite;
  } else {
    t.write = 0;
  }

  // Dòng có sẵn trong bảng: chỉ bù những ô công thức còn trống
  const tFormulas = Date.now();
  if (mode === 'fill') {
    try {
      await copyFormulasFromAbove(sheets, sheetTitle, gid, table, targetRow, writtenCols);
    } catch (e) {
      console.warn('Không copy được công thức cho dòng mới:', e.message);
    }
  }
  t.formulas = Date.now() - tFormulas;

  // Cột ngày kiểu TEXT → ghi ngày dạng chữ để Sheet không đổi thành số serial
  const tDate = Date.now();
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

  // Định dạng ngày cho đúng dòng vừa ghi — gộp vào batch tô màu bên dưới,
  // dùng giá trị ngày đã biết nên không cần đọc lại ô.
  let dateFormatRequest = null;
  const dateIdx = table.dateCol || 0;
  if (table.dateColType !== 'TEXT' && !isProtectedCell(protections, gid, targetRow, dateIdx)) {
    const numberFormat = pickDateFormat(rowValues[dateIdx]);
    if (numberFormat) {
      dateFormatRequest = {
        repeatCell: {
          range: {
            sheetId: gid,
            startRowIndex: targetRow, endRowIndex: targetRow + 1,
            startColumnIndex: dateIdx, endColumnIndex: dateIdx + 1
          },
          cell: { userEnteredFormat: { numberFormat } },
          fields: 'userEnteredFormat.numberFormat'
        }
      };
    }
  }
  t.date = Date.now() - tDate;

  // Tô vàng dòng vừa ghi + bỏ tô dòng trước + định dạng ngày (1 batchUpdate)
  const tHighlight = Date.now();
  try {
    await clearPreviousHighlight(
      sheets, sheetTitle, gid, table, targetRow, targetRow,
      dateFormatRequest ? [dateFormatRequest] : null
    );
  } catch (e) {
    console.warn('Không tô được dòng mới:', e.message);
  }
  t.highlight = Date.now() - tHighlight;

  // Đọc lại dòng vừa ghi (để lấy đúng giá trị Sheet đã chuẩn hoá)
  const tReadBack = Date.now();
  const check = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `'${sheetTitle}'!A${rowNumber}:J${rowNumber}`
  });
  const readBack = (check.data.values || [[]])[0] || [];
  t.readBack = Date.now() - tReadBack;
  t.insertTotal = Date.now() - tAll;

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
  copyFormulasFromAbove, copyRowFromAbove, rowIsFreeForWrite, insertRowInTable
};
