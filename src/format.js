// =====================================================
// FORMAT — tô màu highlight + định dạng ngày của bảng
// =====================================================

const {
  SPREADSHEET_ID, HIGHLIGHT_COLOR, NO_FILL_COLOR, sameColor, isHighlightColor
} = require('./config');
const { colLetter } = require('./tables');
const { pickDateFormat, DATE_TIME_FORMAT } = require('./time');
const { invalidateMetaCache, getServiceAccountEmail } = require('./sheets-client');

// Dòng vừa tô vàng lần trước (theo gid|table) — tránh quét cả bảng mỗi lần ghi.
const _lastHighlight = new Map();

// Màu nền gốc theo cột của dòng dữ liệu "sạch" (không highlight) — dùng để
// khôi phục nền khi bỏ highlight thay vì ghi đè trắng (mất màu nền của bảng).
const _templateBg = new Map();

/** Vùng bảo vệ có cho editor này sửa không (warningOnly hoặc email trong editors) */
function protectionAllowsEditor(p, editorEmail) {
  if (!p) return false;
  if (p.warningOnly) return true;
  const email = String(editorEmail || '').toLowerCase();
  if (!email) return false;
  const users = (p.editors && p.editors.users) || [];
  return users.some(u => String(u || '').toLowerCase() === email);
}

function rangeHasCell(p, sheetId, rowIndex, colIndex) {
  const r = (p && p.range) || {};
  if (r.sheetId != null && r.sheetId !== sheetId) return false;
  const inRows = (r.startRowIndex == null || rowIndex >= r.startRowIndex) &&
    (r.endRowIndex == null || rowIndex < r.endRowIndex);
  const inCols = (r.startColumnIndex == null || colIndex >= r.startColumnIndex) &&
    (r.endColumnIndex == null || colIndex < r.endColumnIndex);
  return inRows && inCols;
}

/** Ô có bị khoá với editor này không (dùng khi tô màu: SA trong editors thì tô được) */
function isLockedForEditor(protections, sheetId, rowIndex, colIndex, editorEmail) {
  return (protections || []).some(p =>
    rangeHasCell(p, sheetId, rowIndex, colIndex) && !protectionAllowsEditor(p, editorEmail));
}

/** Các đoạn cột [đầu, cuối) của bảng tô được ở dòng row0 (bỏ ô khoá với editor) */
function unprotectedSpans(protections, gid, table, row0, editorEmail) {
  const startCol = table.startCol || 0;
  const colCount = (table.columnNames || []).length;
  const spans = [];
  let from = -1;
  for (let c = 0; c < colCount; c++) {
    const free = !isLockedForEditor(protections, gid, row0, startCol + c, editorEmail);
    if (free && from < 0) from = c;
    if (!free && from >= 0) { spans.push([from, c]); from = -1; }
  }
  if (from >= 0) spans.push([from, colCount]);
  return spans;
}

/** Request tô/xoá màu cho 1 dòng, gộp cột cùng màu và bỏ qua ô bảo vệ không cho sửa */
function rowBgRequests(gid, table, row0, colorAt, protections, editorEmail) {
  const startCol = table.startCol || 0;
  const reqs = [];
  for (const [s, e] of unprotectedSpans(protections, gid, table, row0, editorEmail)) {
    let c = s;
    while (c < e) {
      let end = c + 1;
      while (end < e && sameColor(colorAt(end), colorAt(c))) end++;
      reqs.push({
        repeatCell: {
          range: {
            sheetId: gid,
            startRowIndex: row0, endRowIndex: row0 + 1,
            startColumnIndex: startCol + c, endColumnIndex: startCol + end
          },
          cell: { userEnteredFormat: { backgroundColor: colorAt(c) } },
          fields: 'userEnteredFormat.backgroundColor'
        }
      });
      c = end;
    }
  }
  return reqs;
}

/** Chuẩn hoá mảng màu nền: màu highlight → null (nền trắng mặc định) */
function normalizeBg(bg) {
  return (bg || []).map(c => (c && !isHighlightColor(c) ? c : null));
}

/** Lấy mảng màu nền theo cột từ rowData; ưu tiên dòng dữ liệu không highlight */
function templateBgFromRowData(rowData, colCount) {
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
    if (!highlighted) return normalizeBg(bg);
    if (!fallback) fallback = bg;
  }
  return fallback ? normalizeBg(fallback) : null;
}

/** Ghi nhớ màu nền gốc của dòng mẫu (gọi sau khi copy định dạng khi chèn dòng) */
function rememberTemplateBg(gid, table, bg) {
  if (!table || !table.key) return;
  _templateBg.set(`${gid}|${table.key}`, normalizeBg(bg));
}

/** Đọc màu nền dòng mẫu "sạch" (cache theo gid|bảng) */
async function readTemplateBg(sheets, sheetTitle, gid, table) {
  const cacheKey = `${gid}|${table.key}`;
  if (_templateBg.has(cacheKey)) return _templateBg.get(cacheKey);
  const startCol = table.startCol || 0;
  const colCount = (table.columnNames || []).length;
  const from = table.headerRow + 1;
  const to = Math.max(table.lastDataRow, from);
  if (!colCount || to < from) return null;
  const range = `'${sheetTitle}'!` +
    `${colLetter(startCol + 1)}${from + 1}:${colLetter(startCol + colCount)}${to + 1}`;
  const res = await sheets.spreadsheets.get({
    spreadsheetId: SPREADSHEET_ID,
    ranges: [range],
    includeGridData: true,
    fields: 'sheets(data(rowData(values(userEnteredFormat.backgroundColor))))'
  });
  const rowData = ((res.data.sheets || [])[0] || {}).data?.[0]?.rowData || [];
  const bg = templateBgFromRowData(rowData, colCount);
  if (bg) _templateBg.set(cacheKey, bg);
  return bg;
}

/** Request khôi phục màu nền gốc của 1 dòng (bỏ qua ô bảo vệ không cho sửa) */
function restoreRowRequests(gid, table, row0, colors, protections, editorEmail) {
  return rowBgRequests(gid, table, row0,
    c => (colors && colors[c]) || NO_FILL_COLOR, protections, editorEmail);
}

/**
 * Xoá màu highlight của dòng trước (khôi phục màu nền gốc) + (tuỳ chọn) tô vàng
 * dòng mới. Gộp trong 1 batchUpdate; dùng cache dòng trước để khỏi quét cả bảng.
 * @param {number|null} highlightRow0 0-based, dòng cần tô vàng
 * @param {Array} extraRequests request khác gộp chung batch (vd định dạng ngày)
 * @param {Array} protections protectedRanges của tab — không gửi repeatCell vào ô bị khoá
 */
async function clearPreviousHighlight(sheets, sheetTitle, gid, table, lastRow0, highlightRow0, extraRequests, protections, opts = {}) {
  const startCol = table.startCol || 0;
  const colCount = (table.columnNames || []).length;
  if (!colCount) return 0;
  const editorEmail = opts && opts.editorEmail !== undefined
    ? opts.editorEmail : getServiceAccountEmail();

  const from = table.headerRow + 1;                       // 0-based
  const to = Math.max(lastRow0 == null ? -1 : lastRow0, table.lastDataRow);
  const requests = [];
  const cacheKey = `${gid}|${table.key}`;
  const cached = _lastHighlight.get(cacheKey);
  let templateBg = _templateBg.get(cacheKey) || null;

  if (cached != null && cached !== highlightRow0 && cached >= from && cached <= to) {
    // Biết dòng đã tô lần trước → chỉ khôi phục đúng dòng đó.
    if (!templateBg) {
      try { templateBg = await readTemplateBg(sheets, sheetTitle, gid, table); }
      catch (e) { templateBg = null; }
    }
    requests.push(...restoreRowRequests(gid, table, cached, templateBg, protections, editorEmail));
  } else if (to >= from && (cached == null || cached < from || cached > to)) {
    // Chưa biết / cache cũ (cold start, instance mới) → quét một lần như cũ.
    const range = `'${sheetTitle}'!` +
      `${colLetter(startCol + 1)}${from + 1}:${colLetter(startCol + colCount)}${to + 1}`;
    const res = await sheets.spreadsheets.get({
      spreadsheetId: SPREADSHEET_ID,
      ranges: [range],
      includeGridData: true,
      fields: 'sheets(data(rowData(values(userEnteredFormat.backgroundColor))))'
    });
    const rowData = ((res.data.sheets || [])[0] || {}).data?.[0]?.rowData || [];
    if (!templateBg) {
      templateBg = templateBgFromRowData(rowData, colCount);
      if (templateBg) _templateBg.set(cacheKey, templateBg);
    }
    rowData.forEach((rd, i) => {
      const vals = (rd && rd.values) || [];
      const hit = vals.some(c => isHighlightColor(c && c.userEnteredFormat && c.userEnteredFormat.backgroundColor));
      if (!hit) return;
      const row0 = from + i;
      requests.push(...restoreRowRequests(gid, table, row0, templateBg, protections, editorEmail));
    });
  }

  // Tô vàng dòng vừa ghi trong cùng batch
  if (highlightRow0 != null) {
    if (!templateBg) {
      try { templateBg = await readTemplateBg(sheets, sheetTitle, gid, table); }
      catch (e) { templateBg = null; }
    }
    const fills = rowBgRequests(gid, table, highlightRow0, () => HIGHLIGHT_COLOR, protections, editorEmail);
    if (fills.length) {
      requests.push(...fills);
      _lastHighlight.set(cacheKey, highlightRow0);
    }
  }

  if (Array.isArray(extraRequests)) requests.push(...extraRequests);

  if (requests.length === 0) return 0;

  await sheets.spreadsheets.batchUpdate({
    spreadsheetId: SPREADSHEET_ID,
    requestBody: { requests }
  });
  return requests.length;
}

/** Bỏ highlight của đúng 1 dòng (nếu có) và khôi phục nền mẫu */
async function clearRowHighlight(sheets, sheetTitle, gid, table, row0, protections, opts = {}) {
  if (!(table.columnNames || []).length) return 0;
  const editorEmail = opts.editorEmail === undefined ? getServiceAccountEmail() : opts.editorEmail;
  const startCol = table.startCol || 0;
  const range = `'${sheetTitle}'!${colLetter(startCol + 1)}${row0 + 1}:` +
    `${colLetter(startCol + table.columnNames.length)}${row0 + 1}`;
  const res = await sheets.spreadsheets.get({
    spreadsheetId: SPREADSHEET_ID, ranges: [range], includeGridData: true,
    fields: 'sheets(data(rowData(values(userEnteredFormat(backgroundColor)))))'
  });
  const vals = (((res.data.sheets || [])[0] || {}).data?.[0]?.rowData?.[0] || {}).values || [];
  const hit = vals.some(c => isHighlightColor(c && c.userEnteredFormat && c.userEnteredFormat.backgroundColor));
  if (!hit) return 0;
  const cacheKey = `${gid}|${table.key}`;
  let templateBg = _templateBg.get(cacheKey) || null;
  if (!templateBg) {
    try { templateBg = await readTemplateBg(sheets, sheetTitle, gid, table); }
    catch (e) { templateBg = null; }
  }
  const requests = restoreRowRequests(gid, table, row0, templateBg, protections, editorEmail);
  if (!requests.length) return 0;
  await sheets.spreadsheets.batchUpdate({ spreadsheetId: SPREADSHEET_ID, requestBody: { requests } });
  if (_lastHighlight.get(cacheKey) === row0) _lastHighlight.delete(cacheKey);
  return requests.length;
}

/**
 * Ô (0-based) có nằm trong vùng bảo vệ nào không.
 */
function isProtectedCell(protections, sheetId, rowIndex, colIndex) {
  return (protections || []).some(p => rangeHasCell(p, sheetId, rowIndex, colIndex));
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
  clearPreviousHighlight, clearRowHighlight, isProtectedCell,
  isLockedForEditor, protectionAllowsEditor,
  formatDateColumn, ensureDateTimeColumn, rememberTemplateBg
};
