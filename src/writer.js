// =====================================================
// WRITER — ghi 1 dòng vào bảng của Sheet
//
// Gồm: tìm dòng trống, ghi giá trị, copy công thức/giá trị dòng trên,
// và gọi phần định dạng/tô màu (src/format.js).
// =====================================================

const { SPREADSHEET_ID } = require('./config');
const { colLetter, normalizeCell, isTotalRowIn } = require('./tables');
const { nextFreeRowBelow } = require('./next-row');
const { pickDateFormat } = require('./time');
const { invalidateMetaCache } = require('./sheets-client');
const {
  clearPreviousHighlight, ensureDateTimeColumn, isProtectedCell, rememberTemplateBg
} = require('./format');
const {
  copyFormulasFromAbove, copyRowFromAbove, findFormatTemplate, copyFormatFromRow
} = require('./writer-copy');
const { readBackRange, verifyWrittenRow } = require('./row-verify');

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

async function insertRowInTable(sheets, sheetTitle, gid, table, rowValues, rows, protections, timings, opts) {
  const t = timings || {};
  const tAll = Date.now();
  const warnings = [];
  const rowCount = opts && Number(opts.rowCount) > 0 ? Number(opts.rowCount) : 0;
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

  // Bảng tự nhận diện (vd tab du lịch): thử điền vào dòng trống ngay dưới
  // bảng thay vì chèn dòng mới (chèn dòng sẽ kế thừa format header và đẩy
  // công thức TỔNG KẾT lệch dòng). Chỉ điền khi dòng đó trống hoàn toàn.
  if (targetRow < 0) {
    const below = nextFreeRowBelow(rows, table);
    if (below >= 0 && (!rowCount || below < rowCount)) {
      const colCount = (table.columnNames || []).length || 10;
      const startCol = table.startCol || 0;
      const allCols = new Set();
      for (let c = 0; c < colCount; c++) {
        const col = startCol + c;
        // Bỏ cột checkbox "Ai chi": dòng trống có sẵn checkbox FALSE
        if (col !== table.payerCol) allCols.add(col);
      }
      const stillFree = await rowIsFreeForWrite(sheets, sheetTitle, table, below, allCols);
      if (stillFree) targetRow = below;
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
      warnings.push('Không copy được dòng phía trên: ' + e.message);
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

  // Chèn dòng mới: copy định dạng + data validation từ dòng dữ liệu mẫu "sạch"
  // (không phải dòng đang tô vàng) → giữ nguyên màu nền, font, border, định dạng
  // số, checkbox/dropdown thay vì chỉ dựa vào inheritFromBefore.
  const tFormat = Date.now();
  if (mode === 'insert') {
    try {
      const tpl = await findFormatTemplate(sheets, sheetTitle, gid, table, targetRow - 1, targetRow + 1);
      if (tpl) {
        await copyFormatFromRow(sheets, gid, table, tpl.rowIndex, targetRow);
        rememberTemplateBg(gid, table, tpl.bg);
      }
    } catch (e) {
      console.warn('Không copy được định dạng dòng phía trên:', e.message);
      warnings.push('Không copy được định dạng dòng phía trên: ' + e.message);
    }
  }
  t.format = Date.now() - tFormat;

  // Dòng có sẵn trong bảng: chỉ bù những ô công thức còn trống
  const tFormulas = Date.now();
  if (mode === 'fill') {
    try {
      await copyFormulasFromAbove(sheets, sheetTitle, gid, table, targetRow, writtenCols);
    } catch (e) {
      console.warn('Không copy được công thức cho dòng mới:', e.message);
      warnings.push('Không copy được công thức cho dòng mới: ' + e.message);
    }
  }
  t.formulas = Date.now() - tFormulas;

  // Cột ngày kiểu TEXT → ghi ngày dạng chữ để Sheet không đổi thành số serial
  const tDate = Date.now();
  if (table.dateColType === 'TEXT') {
    try {
      const dateIdx = table.dateCol || 0;
      const dc = colLetter(dateIdx + 1);
      await sheets.spreadsheets.values.update({
        spreadsheetId: SPREADSHEET_ID,
        range: `'${sheetTitle}'!${dc}${rowNumber}`,
        valueInputOption: 'RAW',
        requestBody: { values: [[String(rowValues[dateIdx] || '')]] }
      });
    } catch (e) {
      console.warn('Không ghi được ngày dạng chữ:', e.message);
      warnings.push('Không ghi được ngày dạng chữ: ' + e.message);
    }
  }

  // Cột ngày của Table phải là DATE_TIME mới hiện được giờ (numberFormat bị Table ghi đè)
  try {
    await ensureDateTimeColumn(sheets, gid, table);
  } catch (e) {
    console.warn('Không đổi được cột ngày sang ngày+giờ:', e.message);
    warnings.push('Không đổi được cột ngày sang ngày+giờ: ' + e.message);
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
      dateFormatRequest ? [dateFormatRequest] : null, protections
    );
  } catch (e) {
    // Bước trang trí: dòng đã ghi xong, lỗi kỹ thuật (vd protected cell) chỉ log,
    // không hiện toast khó hiểu cho khách.
    console.warn('Không tô được dòng mới:', e.message);
  }
  t.highlight = Date.now() - tHighlight;

  // Đọc lại đúng phạm vi bảng vừa ghi để lấy giá trị Sheet chuẩn hoá + kiểm chứng
  const tReadBack = Date.now();
  let readBack = [];
  let verified = true;
  try {
    const check = await sheets.spreadsheets.values.get({
      spreadsheetId: SPREADSHEET_ID,
      range: readBackRange(sheetTitle, table, rowNumber)
    });
    const raw = (check.data.values || [[]])[0] || [];
    const startCol = table.startCol || 0;
    readBack = startCol > 0 ? new Array(startCol).fill('').concat(raw) : raw;
    const mismatch = verifyWrittenRow(table, rowValues, writtenCols, readBack);
    if (mismatch) {
      verified = false;
      console.warn('[writer]', mismatch);
      warnings.push(mismatch);
    }
  } catch (e) {
    verified = false;
    console.warn('Không đọc lại được dòng vừa ghi:', e.message);
    warnings.push('Không đọc lại được dòng vừa ghi: ' + e.message);
  }
  t.readBack = Date.now() - tReadBack;
  t.insertTotal = Date.now() - tAll;

  return {
    insertedRow: rowNumber,
    mode,
    writtenCols: [...writtenCols],
    tableKey: table.key,
    label: table.label,
    values: rowValues,
    readBack,
    verified,
    warnings
  };
}

module.exports = {
  copyFormulasFromAbove, copyRowFromAbove, rowIsFreeForWrite, insertRowInTable
};
