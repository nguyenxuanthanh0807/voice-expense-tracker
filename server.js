// =====================================================
// VOICE EXPENSE TRACKER — SERVER
// Ghi âm thu chi bằng giọng nói → Google Sheets
// Không cần login: server tự xác thực bằng Service Account
// =====================================================

require('dotenv').config();
const express = require('express');
const { google } = require('googleapis');
const { OAuth2Client } = require('google-auth-library');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');

const app = express();
const PORT = process.env.PORT || 3000;
const SPREADSHEET_ID = process.env.SPREADSHEET_ID;
const SHEET_GID = parseInt(process.env.SHEET_GID || '1194278633', 10);

const SCOPES = ['https://www.googleapis.com/auth/spreadsheets'];

// ---------- Middleware ----------
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ---------- Service Account ----------
const SERVICE_ACCOUNT_JSON = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
const SERVICE_ACCOUNT_FILE = process.env.GOOGLE_APPLICATION_CREDENTIALS
  || path.join(__dirname, 'credentials.json');

function loadServiceAccount() {
  if (SERVICE_ACCOUNT_JSON && SERVICE_ACCOUNT_JSON.trim()) {
    try {
      return JSON.parse(SERVICE_ACCOUNT_JSON);
    } catch (e) {
      throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON không phải JSON hợp lệ: ' + e.message);
    }
  }
  if (fs.existsSync(SERVICE_ACCOUNT_FILE)) {
    try {
      return JSON.parse(fs.readFileSync(SERVICE_ACCOUNT_FILE, 'utf8'));
    } catch (e) {
      throw new Error('Không đọc được file credentials (' + SERVICE_ACCOUNT_FILE + '): ' + e.message);
    }
  }
  return null;
}

const NO_CREDENTIALS_MSG =
  'Chưa cấu hình Service Account. Đặt file credentials.json vào thư mục project ' +
  '(hoặc set biến môi trường GOOGLE_SERVICE_ACCOUNT_JSON) rồi khởi động lại. ' +
  'Xem hướng dẫn: SERVICE-ACCOUNT-SETUP.md';

let _sheetsClient = null;

function getSheetsClient() {
  if (_sheetsClient) return _sheetsClient;
  const credentials = loadServiceAccount();
  if (!credentials) throw new Error(NO_CREDENTIALS_MSG);
  const auth = new google.auth.GoogleAuth({ credentials, scopes: SCOPES });
  _sheetsClient = google.sheets({ version: 'v4', auth });
  return _sheetsClient;
}

function getServiceAccountEmail() {
  try {
    const c = loadServiceAccount();
    return c && c.client_email ? c.client_email : null;
  } catch (e) {
    return null;
  }
}

// ---------- Metadata: các tab + các Table trong doc ----------
const META_FIELDS =
  'sheets(properties(sheetId,title,index),' +
  'protectedRanges(range),' +
  'tables(name,tableId,range,columnProperties(columnIndex,columnName,columnType,dataValidationRule)))';

async function getSpreadsheetMeta(sheets) {
  const res = await sheets.spreadsheets.get({
    spreadsheetId: SPREADSHEET_ID,
    fields: META_FIELDS
  });
  return (res.data.sheets || []).map(sh => ({
    sheetId: sh.properties.sheetId,
    title: sh.properties.title,
    index: sh.properties.index,
    protectedRanges: sh.protectedRanges || [],
    tables: sh.tables || []
  }));
}

async function listSheets(sheets) {
  const meta = await getSpreadsheetMeta(sheets);
  return meta.map(m => ({ sheetId: m.sheetId, title: m.title, index: m.index }));
}

async function resolveSheetTitle(sheets, gid) {
  const meta = await getSpreadsheetMeta(sheets);
  const targetGid = Number.isFinite(Number(gid)) ? Number(gid) : SHEET_GID;
  const match = meta.find(m => m.sheetId === targetGid);
  if (match) return match.title;
  if (meta.length > 0) return meta[0].title;
  throw new Error('Không tìm thấy sheet nào trong spreadsheet');
}

// ---------- Đọc values ----------
async function readAllValues(sheets, sheetTitle) {
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    // A1:J = toàn bộ cột A–J (không giới hạn số dòng)
    range: `'${sheetTitle}'!A1:J`
  });
  return res.data.values || [];
}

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

  // Loại bảng
  let kind = 'generic';
  if (names.some(n => n.includes('thu nhập'))) kind = 'income';
  else if (emCol >= 0 || anhCol >= 0) kind = 'expense';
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

/** Giờ hiện tại theo múi giờ VN: "14:35" */
const TIME_ZONE = process.env.APP_TIMEZONE || 'Asia/Ho_Chi_Minh';

function getTimeVN() {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit', hour12: false
  }).format(new Date());
}

/** Hôm nay theo múi giờ VN: "3/12/2026" */
function getTodayVN() {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: TIME_ZONE, day: '2-digit', month: '2-digit', year: 'numeric'
  }).formatToParts(new Date());
  const get = t => (parts.find(p => p.type === t) || {}).value || '';
  return `${Number(get('day'))}/${Number(get('month'))}/${get('year')}`;
}

/** Ngày + giờ: "3/12/2026 14:35" */
function getNowVN() {
  return `${getTodayVN()} ${getTimeVN()}`;
}

/** Giờ hiện tại theo múi giờ VN: "14:35:07" */
function getTimeWithSecondsVN() {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
  }).format(new Date());
}

/** Thêm giờ (kèm giây) vào chuỗi ngày nếu chưa có */
function withTime(dateStr) {
  if (!dateStr) return getNowVN();
  if (/\d{1,2}:\d{2}/.test(dateStr)) return dateStr;
  return `${dateStr} ${getTimeWithSecondsVN()}`;
}

/** Serial number của Google Sheets → "3/12/2026 14:04" */
function serialToVN(serial) {
  const days = Math.floor(serial);
  const frac = serial - days;
  const base = new Date(Date.UTC(1899, 11, 30) + days * 86400000);
  let hh = Math.floor(frac * 24);
  let mm = Math.round((frac * 24 - hh) * 60);
  if (mm === 60) { mm = 0; hh = (hh + 1) % 24; }
  const p = n => String(n).padStart(2, '0');
  return `${base.getUTCDate()}/${base.getUTCMonth() + 1}/${base.getUTCFullYear()} ${p(hh)}:${p(mm)}`;
}

/** Định dạng hiển thị cho cột ngày */
const DATE_ONLY_FORMAT = { type: 'DATE', pattern: 'dd/mm/yyyy' };
const DATE_TIME_FORMAT = { type: 'DATE_TIME', pattern: 'dd/mm/yyyy hh:mm' };

/** Màu tô dòng vừa ghi (vàng nhạt #FFF3B0) */
const HIGHLIGHT_COLOR = { red: 1, green: 0.953, blue: 0.690 };

/**
 * Màu để BỎ tô (trắng).
 * Lưu ý: gửi `backgroundColor: {}` (object rỗng) thì Sheets hiểu là đen (0,0,0)
 * → dòng cũ bị bôi đen. Luôn gửi màu trắng cụ thể.
 */
const NO_FILL_COLOR = { red: 1, green: 1, blue: 1 };

/** So 2 màu có gần giống nhau không (API trả số thực) */
function sameColor(a, b, tol) {
  if (!a || !b) return false;
  const t = tol == null ? 0.03 : tol;
  return Math.abs((a.red || 0) - (b.red || 0)) <= t &&
    Math.abs((a.green || 0) - (b.green || 0)) <= t &&
    Math.abs((a.blue || 0) - (b.blue || 0)) <= t;
}

/** Ô có đang được tô màu highlight của app không */
function isHighlightColor(bg) {
  return sameColor(bg, HIGHLIGHT_COLOR);
}

/** Xoá màu highlight của các dòng trước đó trong bảng */
async function clearPreviousHighlight(sheets, sheetTitle, gid, table, lastRow0) {
  const startCol = table.startCol || 0;
  const colCount = (table.columnNames || []).length;
  if (!colCount) return 0;

  const from = table.headerRow + 1;                       // 0-based
  const to = Math.max(lastRow0 == null ? -1 : lastRow0, table.lastDataRow);
  if (to < from) return 0;

  const range = `'${sheetTitle}'!` +
    `${colLetter(startCol + 1)}${from + 1}:${colLetter(startCol + colCount)}${to + 1}`;
  const res = await sheets.spreadsheets.get({
    spreadsheetId: SPREADSHEET_ID,
    ranges: [range],
    includeGridData: true,
    fields: 'sheets(data(rowData(values(userEnteredFormat.backgroundColor))))'
  });
  const rowData = ((res.data.sheets || [])[0] || {}).data?.[0]?.rowData || [];

  const requests = [];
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
  if (requests.length === 0) return 0;

  await sheets.spreadsheets.batchUpdate({
    spreadsheetId: SPREADSHEET_ID,
    requestBody: { requests }
  });
  return requests.length;
}

/** Tô màu dòng vừa ghi */
async function highlightRow(sheets, gid, table, row0) {
  const startCol = table.startCol || 0;
  const colCount = (table.columnNames || []).length;
  if (!colCount) return;

  await sheets.spreadsheets.batchUpdate({
    spreadsheetId: SPREADSHEET_ID,
    requestBody: {
      requests: [{
        repeatCell: {
          range: {
            sheetId: gid,
            startRowIndex: row0, endRowIndex: row0 + 1,
            startColumnIndex: startCol, endColumnIndex: startCol + colCount
          },
          cell: { userEnteredFormat: { backgroundColor: HIGHLIGHT_COLOR } },
          fields: 'userEnteredFormat.backgroundColor'
        }
      }]
    }
  });
}

/**
 * Chọn định dạng cho 1 ô ngày: có giờ thì hiện cả ngày + giờ.
 * value là giá trị thô (UNFORMATTED_VALUE) — số serial hoặc chuỗi.
 */
function pickDateFormat(value) {
  if (typeof value === 'number') {
    return value % 1 !== 0 ? DATE_TIME_FORMAT : DATE_ONLY_FORMAT;
  }
  const s = String(value == null ? '' : value);
  if (/\d{1,2}:\d{2}/.test(s)) return DATE_TIME_FORMAT;
  if (/\d{1,2}\s*[\/\-]\s*\d{1,2}\s*[\/\-]\s*\d{2,4}/.test(s)) return DATE_ONLY_FORMAT;
  return null;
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
 * Đặt định dạng ngày (+ giờ) cho cả cột ngày của 1 bảng.
 * Ô nào có giờ → "dd/mm/yyyy hh:mm", ô chỉ có ngày → "dd/mm/yyyy".
 * lastRow1Based: dòng cuối cần xử lý (mặc định = dòng dữ liệu cuối của bảng).
 * protections: danh sách protectedRanges của sheet — ô bị khoá sẽ được bỏ qua.
 */
async function formatDateColumn(sheets, sheetTitle, gid, table, lastRow1Based, protections) {
  const col = table.dateCol || 0;
  // Cột kiểu TEXT: ngày được ghi dạng chữ, không cần number format
  if (table.dateColType === 'TEXT') return 0;
  const dc = colLetter(col + 1);
  const from = table.headerRow + 2;                       // 1-based, dòng dữ liệu đầu tiên
  const to = lastRow1Based || (table.lastDataRow + 1);    // 1-based, dòng cuối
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
  return true;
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

  // Mô tả chi tiêu (không kèm số tiền — số tiền nằm ở cột riêng)
  const desc = String(note || data.category || '').trim();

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
      if (free) { targetRow = i; break; }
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

  // Đặt định dạng ngày (+ giờ) cho cột ngày — sửa luôn các dòng cũ bị định dạng chỉ ngày
  try {
    await formatDateColumn(sheets, sheetTitle, gid, table, rowNumber);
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

  // Tô vàng dòng vừa ghi, bỏ tô dòng của lần ghi trước
  try {
    await clearPreviousHighlight(sheets, sheetTitle, gid, table, targetRow);
    await highlightRow(sheets, gid, table, targetRow);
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

// ---------- Hoàn tác (undo) — token ký HMAC, hết hạn 5 phút ----------
const UNDO_SECRET = process.env.UNDO_SECRET || `vet:${SPREADSHEET_ID}`;
const UNDO_TTL_MS = 5 * 60 * 1000;

/** Vân tay của 1 dòng để chắc chắn xoá đúng dòng app vừa ghi */
function rowFingerprint(values) {
  return crypto.createHash('sha1')
    .update((values || []).map(v => String(v == null ? '' : v)).join('|'))
    .digest('base64url')
    .slice(0, 16);
}

function signUndo(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', UNDO_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

/** @returns {object|null} payload nếu token hợp lệ và chưa hết hạn */
function verifyUndo(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const expect = crypto.createHmac('sha256', UNDO_SECRET).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expect);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!p || typeof p.row !== 'number' || typeof p.gid !== 'number') return null;
    if (!p.exp || p.exp < Date.now()) return null;
    return p;
  } catch (e) {
    return null;
  }
}

// ---------- Helpers ----------
/** Format số → "50.000 đ" (kiểu VN) */
function formatVND(num) {
  if (!num && num !== 0) return '';
  return new Intl.NumberFormat('vi-VN').format(num) + ' đ';
}

/** Lấy các IP LAN để mở app từ điện thoại */
function lanAddresses() {
  const out = [];
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) out.push(net.address);
    }
  }
  return out;
}

// ---------- Đăng nhập Google + phân quyền ----------
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';
const OWNER_EMAIL = (process.env.OWNER_EMAIL || 'nguyenthuythanh9999@gmail.com').toLowerCase().trim();
// Cho phép nhiều email admin, cách nhau dấu phẩy
const OWNER_EMAILS = OWNER_EMAIL.split(',').map(e => e.trim()).filter(Boolean);
const SESSION_COOKIE = 'vet_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;   // 30 ngày
const SESSION_SECRET = process.env.SESSION_SECRET || `vet-session:${SPREADSHEET_ID}`;
const USERS_SHEET = 'Người Dùng';
const LOG_SHEET = 'NHẬT KÝ';
const USERS_CACHE_MS = 60 * 1000;

const USERS_HEADERS = ['Email', 'Tên', 'Vai trò', 'Trạng thái', 'Ghi chú'];
const LOG_HEADERS = [
  'Thời gian', 'Email', 'Tên', 'Hành động', 'Tab', 'Bảng', 'Dòng',
  'Ngày ghi', 'Nội dung', 'Số tiền', 'Chi tiết'
];

function normalizeEmail(v) {
  return String(v == null ? '' : v).toLowerCase().trim();
}

/** Chuẩn hoá chuỗi ngày để ghép nhật ký: "04/12/2026 10:50:00" → "4/12/2026 10:50" */
function normalizeDateKey(v) {
  let s = normalizeCell(v).replace(/\s+/g, ' ').trim();
  s = s.replace(/^(\d{1,2}\/\d{1,2}\/\d{2,4})\s+(\d{1,2}:\d{2}):\d{2}$/, '$1 $2');
  s = s.replace(/^0?(\d{1,2})\/0?(\d{1,2})\/(\d{2,4})/,
    (m, d, mo, y) => `${Number(d)}/${Number(mo)}/${y}`);
  return s;
}

/** "04/12/2026 10:36:12" theo múi giờ VN */
function getTimestampVN() {
  const t = new Intl.DateTimeFormat('en-GB', {
    timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
  }).format(new Date());
  return `${getTodayVN()} ${t}`;
}

// --- Session cookie (ký HMAC, không cần database) ---
function signSession(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifySession(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  const expect = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  const a = Buffer.from(sig || '');
  const b = Buffer.from(expect);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!payload || !payload.email || !payload.exp || payload.exp < Date.now()) return null;
    return payload;
  } catch (e) {
    return null;
  }
}

function parseCookies(header) {
  const out = {};
  String(header || '').split(';').forEach(part => {
    const i = part.indexOf('=');
    if (i < 0) return;
    const k = part.slice(0, i).trim();
    if (!k) return;
    const raw = part.slice(i + 1).trim();
    let v = raw;
    try {
      v = decodeURIComponent(raw);
    } catch (e) {
      // Cookie hỏng (vd "%") → giữ nguyên, không làm chết request
    }
    out[k] = v;
  });
  return out;
}

function isHttps(req) {
  return req.secure || String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
}

function setSessionCookie(req, res, payload) {
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(signSession(payload))}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`
  ];
  if (isHttps(req)) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req, res) {
  const parts = [`${SESSION_COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (isHttps(req)) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

// --- Xác thực Google ID token ---
let _oauthClient = null;

function getOAuthClient() {
  if (!_oauthClient) _oauthClient = new OAuth2Client(GOOGLE_CLIENT_ID);
  return _oauthClient;
}

async function verifyGoogleCredential(credential) {
  if (!GOOGLE_CLIENT_ID) throw new Error('Chưa cấu hình GOOGLE_CLIENT_ID');
  const ticket = await getOAuthClient().verifyIdToken({
    idToken: credential,
    audience: GOOGLE_CLIENT_ID
  });
  const p = ticket.getPayload();
  if (!p || !p.email || !p.email_verified) throw new Error('Tài khoản Google chưa xác minh email');
  return p;
}

// --- Danh sách người dùng (tab "Người Dùng") ---
let _usersCache = { at: 0, list: null };

function isActiveStatus(status) {
  const s = normalizeCell(status);
  if (!s) return true;
  return !/(tạm dừng|tam dung|khoá|khoa|ngừng|ngung|inactive|disabled|off)/.test(s);
}

/** Tìm user trong danh sách; OWNER_EMAIL luôn có quyền owner */
function findUser(users, email) {
  const e = normalizeEmail(email);
  if (!e) return null;
  if (OWNER_EMAILS.includes(e)) {
    const found = (users || []).find(u => u.email === e);
    return { email: e, name: found && found.name ? found.name : 'Admin', role: 'owner', active: true };
  }
  const u = (users || []).find(x => x.email === e);
  if (!u) return null;
  return { email: u.email, name: u.name, role: u.role || 'editor', active: isActiveStatus(u.status) };
}

async function ensureUsersSheet(sheets) {
  const meta = await getSpreadsheetMeta(sheets);
  const found = meta.find(m => normalizeCell(m.title) === normalizeCell(USERS_SHEET));
  if (found) return found.title;

  await sheets.spreadsheets.batchUpdate({
    spreadsheetId: SPREADSHEET_ID,
    requestBody: { requests: [{ addSheet: { properties: { title: USERS_SHEET } } }] }
  });
  await sheets.spreadsheets.values.update({
    spreadsheetId: SPREADSHEET_ID,
    range: `'${USERS_SHEET}'!A1:E1`,
    valueInputOption: 'RAW',
    requestBody: { values: [USERS_HEADERS] }
  });
  if (OWNER_EMAILS.length > 0) {
    await sheets.spreadsheets.values.append({
      spreadsheetId: SPREADSHEET_ID,
      range: `'${USERS_SHEET}'!A:E`,
      valueInputOption: 'RAW',
      requestBody: { values: OWNER_EMAILS.map(e => [e, 'Admin', 'owner', 'hoạt động', 'tự tạo']) }
    });
  }
  return USERS_SHEET;
}

async function getUsers(sheets) {
  if (_usersCache.list && Date.now() - _usersCache.at < USERS_CACHE_MS) return _usersCache.list;

  let list = [];
  try {
    const title = await ensureUsersSheet(sheets);
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId: SPREADSHEET_ID,
      range: `'${title}'!A2:E`
    });
    list = (res.data.values || []).map(r => ({
      email: normalizeEmail((r || [])[0]),
      name: String((r || [])[1] || '').trim(),
      role: normalizeCell((r || [])[2]) || 'editor',
      status: normalizeCell((r || [])[3]) || 'hoạt động',
      note: String((r || [])[4] || '').trim()
    })).filter(u => u.email);
  } catch (e) {
    console.warn('Không đọc được tab Người Dùng:', e.message);
  }
  _usersCache = { at: Date.now(), list };
  return list;
}

function invalidateUsersCache() {
  _usersCache = { at: 0, list: null };
}

// --- Nhật ký thao tác (tab "NHẬT KÝ") ---
let _logSheetTitle = null;

async function ensureLogSheet(sheets) {
  if (_logSheetTitle) return _logSheetTitle;
  const meta = await getSpreadsheetMeta(sheets);
  const found = meta.find(m => normalizeCell(m.title) === normalizeCell(LOG_SHEET));
  if (found) {
    _logSheetTitle = found.title;
    return _logSheetTitle;
  }

  await sheets.spreadsheets.batchUpdate({
    spreadsheetId: SPREADSHEET_ID,
    requestBody: { requests: [{ addSheet: { properties: { title: LOG_SHEET } } }] }
  });
  await sheets.spreadsheets.values.update({
    spreadsheetId: SPREADSHEET_ID,
    range: `'${LOG_SHEET}'!A1:K1`,
    valueInputOption: 'RAW',
    requestBody: { values: [LOG_HEADERS] }
  });
  _logSheetTitle = LOG_SHEET;
  return _logSheetTitle;
}

/**
 * Ghi 1 dòng nhật ký. Không bao giờ làm hỏng luồng chính.
 * @param {object} entry { user, action, sheet, table, row, content, amount, detail }
 */
async function appendLog(entry) {
  try {
    const sheets = getSheetsClient();
    const title = await ensureLogSheet(sheets);
    const u = entry.user || {};
    const row = [
      getTimestampVN(),
      normalizeEmail(u.email),
      u.name || '',
      entry.action || '',
      entry.sheet || '',
      entry.table || '',
      entry.row == null ? '' : String(entry.row),
      entry.date || '',
      entry.content || '',
      entry.amount == null ? '' : String(entry.amount),
      entry.detail || ''
    ];
    await sheets.spreadsheets.values.append({
      spreadsheetId: SPREADSHEET_ID,
      range: `'${title}'!A:K`,
      valueInputOption: 'RAW',
      insertDataOption: 'INSERT_ROWS',
      requestBody: { values: [row] }
    });
  } catch (e) {
    console.warn('Không ghi được nhật ký:', e.message);
  }
}

/** Đọc nhật ký (tối đa `limit` dòng gần nhất) để hiển thị "Người nhập" */
async function readLog(sheets, limit) {
  try {
    const title = await ensureLogSheet(sheets);
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId: SPREADSHEET_ID,
      range: `'${title}'!A2:K`
    });
    const rows = res.data.values || [];
    return rows.slice(-limit).reverse();
  } catch (e) {
    return [];
  }
}

// ---------- Middleware đăng nhập ----------
app.use(async (req, res, next) => {
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  req.user = verifySession(token);

  // Kiểm tra lại danh sách mỗi request (cache 60s) → "tạm dừng" có hiệu lực ngay
  if (req.user && authRequired()) {
    try {
      const users = await getUsers(getSheetsClient());
      const u = findUser(users, req.user.email);
      if (!u || !u.active) {
        clearSessionCookie(req, res);
        req.user = null;
      } else {
        req.user = { ...req.user, name: u.name || req.user.name, role: u.role };
      }
    } catch (e) {
      // không đọc được danh sách → giữ phiên hiện tại
    }
  }
  next();
});

// Chưa cấu hình GOOGLE_CLIENT_ID → chạy như cũ (mở công khai), hiện cảnh báo trên UI
function authRequired() {
  return !!GOOGLE_CLIENT_ID;
}

function requireLogin(req, res, next) {
  if (!authRequired() || req.user) return next();
  if (req.path.startsWith('/api/')) {
    return res.status(401).json({ error: 'Chưa đăng nhập. Hãy đăng nhập bằng Google.' });
  }
  return res.redirect('/?error=login');
}

// ---------- STT phía server (FPT.AI Speech-to-Text) ----------
const FPT_STT_API_KEY = process.env.FPT_STT_API_KEY || '';
const TRANSCRIBE_LIMIT = 30;                       // lần/giờ/người
const TRANSCRIBE_WINDOW_MS = 60 * 60 * 1000;
const TRANSCRIBE_TIMEOUT_MS = 8000;
const _transcribeLog = new Map();

function allowTranscribe(email) {
  const key = normalizeEmail(email) || 'unknown';
  const now = Date.now();
  const arr = (_transcribeLog.get(key) || []).filter(t => now - t < TRANSCRIBE_WINDOW_MS);
  if (arr.length >= TRANSCRIBE_LIMIT) {
    _transcribeLog.set(key, arr);
    return false;
  }
  arr.push(now);
  _transcribeLog.set(key, arr);
  return true;
}

function resetTranscribeLimit(email) {
  _transcribeLog.delete(normalizeEmail(email) || 'unknown');
}

// ---------- Routes ----------

// ---------- API: nhận diện giọng nói qua server (FPT.AI) ----------
app.post('/api/transcribe', requireLogin, express.raw({ type: () => true, limit: '1mb' }), async (req, res) => {
  try {
    if (!FPT_STT_API_KEY) {
      return res.status(501).json({ error: 'Server chưa cấu hình FPT_STT_API_KEY.' });
    }
    if (!req.body || !req.body.length) {
      return res.status(400).json({ error: 'Thiếu file âm thanh.' });
    }
    const email = req.user ? req.user.email : '';
    if (!allowTranscribe(email)) {
      return res.status(429).json({
        error: `Vượt giới hạn ${TRANSCRIBE_LIMIT} lần nhận diện/giờ. Thử lại sau.`
      });
    }

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TRANSCRIBE_TIMEOUT_MS);
    let j;
    try {
      const fpt = await fetch('https://api.fpt.ai/hmi/asr/general', {
        method: 'POST',
        headers: {
          api_key: FPT_STT_API_KEY,
          'Content-Type': 'application/octet-stream'
        },
        body: req.body,
        signal: ctrl.signal
      });
      j = await fpt.json().catch(() => ({}));
    } finally {
      clearTimeout(timer);
    }

    if (j.status !== 0) {
      const msg = j.status === 1
        ? 'Không nghe thấy giọng nói, thử lại nhé'
        : (j.message || 'FPT.AI tạm bận, thử lại sau');
      return res.status(502).json({ error: msg });
    }
    const transcript = (((j.hypotheses || [])[0] || {}).utterance || '').trim();
    res.json({ transcript });
  } catch (err) {
    const aborted = err.name === 'AbortError';
    console.error('Transcribe error:', err.message);
    res.status(aborted ? 504 : 500).json({
      error: aborted ? 'FPT.AI phản hồi quá chậm, thử lại nhé.' : 'Lỗi nhận diện giọng nói: ' + err.message
    });
  }
});

app.get('/api/stt-status', (req, res) => {
  res.json({ enabled: !!FPT_STT_API_KEY, provider: FPT_STT_API_KEY ? 'fpt' : null });
});

app.get('/', (req, res) => {
  if (req.user && authRequired()) return res.redirect('/dashboard');
  res.render('welcome', {
    title: 'Voice Expense Tracker',
    googleClientId: GOOGLE_CLIENT_ID,
    loggedIn: !!req.user,
    user: req.user || null,
    error: req.query.error || ''
  });
});

// --- Đăng nhập Google ---
app.post('/api/auth/google', async (req, res) => {
  try {
    if (!authRequired()) {
      return res.status(500).json({ error: 'Server chưa cấu hình GOOGLE_CLIENT_ID.' });
    }
    const credential = req.body && req.body.credential;
    if (!credential) return res.status(400).json({ error: 'Thiếu credential.' });

    const payload = await verifyGoogleCredential(credential);
    const sheets = getSheetsClient();
    const users = await getUsers(sheets);
    const user = findUser(users, payload.email);

    if (!user) {
      await appendLog({ user: { email: payload.email, name: payload.name }, action: 'từ chối', detail: 'email không có trong danh sách' });
      return res.status(403).json({ error: 'Email này không có quyền dùng app.' });
    }
    if (!user.active) {
      await appendLog({ user, action: 'từ chối', detail: 'tài khoản đang tạm dừng' });
      return res.status(403).json({ error: 'Tài khoản đang tạm dừng.' });
    }

    setSessionCookie(req, res, {
      email: user.email,
      name: user.name || payload.name || '',
      picture: payload.picture || '',
      role: user.role,
      exp: Date.now() + SESSION_TTL_MS
    });
    await appendLog({ user, action: 'đăng nhập' });

    res.json({
      success: true,
      user: { email: user.email, name: user.name || payload.name || '', picture: payload.picture || '', role: user.role }
    });
  } catch (err) {
    console.error('Login error:', err.message);
    res.status(401).json({ error: 'Đăng nhập thất bại: ' + err.message });
  }
});

app.post('/api/auth/logout', (req, res) => {
  if (req.user) appendLog({ user: req.user, action: 'đăng xuất' });
  clearSessionCookie(req, res);
  res.json({ success: true });
});

app.get('/api/auth/me', (req, res) => {
  res.json({
    authRequired: authRequired(),
    user: req.user
      ? { email: req.user.email, name: req.user.name, picture: req.user.picture, role: req.user.role }
      : null
  });
});

app.get('/dashboard', requireLogin, async (req, res) => {
  let recent = [];
  let sheetTitle = '—';
  let warning = null;
  let sheetList = [];
  let tables = [];
  let currentSheetId = Number(req.query.sheetId) || SHEET_GID;
  let currentTableKey = req.query.tableKey || null;
  let historyCols = [];
  let headerRowValues = [];
  let recentBy = [];

  try {
    const sheets = getSheetsClient();
    const meta = await getSpreadsheetMeta(sheets);
    sheetList = meta.map(m => ({ sheetId: m.sheetId, title: m.title, index: m.index }));

    if (meta.length > 0 && !meta.some(m => m.sheetId === currentSheetId)) {
      currentSheetId = meta.some(m => m.sheetId === SHEET_GID) ? SHEET_GID : meta[0].sheetId;
    }

    const current = meta.find(m => m.sheetId === currentSheetId) || meta[0];
    sheetTitle = current.title;

    const rows = await readAllValues(sheets, sheetTitle);
    tables = detectTables(rows, current.tables || []);

    if (tables.length === 0) {
      warning = `Không nhận ra bảng nào trong sheet "${sheetTitle}".`;
    } else {
      let table = tables.find(t => t.key === String(currentTableKey));
      if (!table) table = tables.find(t => t.kind === 'expense') || tables[0];
      currentTableKey = table.key;
      headerRowValues = rows[table.headerRow] || [];

      // Cảnh báo nếu cột tiền của Table đang là TEXT (không cộng được)
      if (table.amountCol >= 0 && table.amountColType === 'TEXT') {
        const colName = String(headerRowValues[table.amountCol] || table.columnNames[table.amountCol] || 'Tiền chi').trim();
        warning = `Cột "${colName}" đang là kiểu TEXT nên số tiền không cộng được. ` +
          'Trong Google Sheets: bấm tiêu đề cột → Change type → Currency.';
      }

      // Cột hiển thị: chỉ cột có tiêu đề thật, ẩn cột "Đã phê duyệt" (để trống chờ duyệt)
      const cols = [];
      const maxCol = Math.min(table.columnNames.length, 10);
      for (let i = 0; i < maxCol; i++) {
        const label = String(headerRowValues[i] || table.columnNames[i] || '').trim();
        if (!label) continue;
        if (normalizeCell(label).includes('phê duyệt')) continue;
        cols.push({ i, label });
      }
      if (cols.length === 0) {
        for (let i = 0; i < 6; i++) cols.push({ i, label: `Cột ${colLetter(i + 1)}` });
      }
      historyCols = cols;

      // Hiển thị ngày + giờ: đọc giá trị thô của cột ngày để lấy phần giờ
      const dateTimes = {};
      try {
        const dc = colLetter((table.dateCol || 0) + 1);
        const raw = await sheets.spreadsheets.values.get({
          spreadsheetId: SPREADSHEET_ID,
          range: `'${sheetTitle}'!${dc}1:${dc}300`,
          valueRenderOption: 'UNFORMATTED_VALUE'
        });
        (raw.data.values || []).forEach((r, i) => {
          const v = r && r[0];
          if (typeof v === 'number' && v % 1 !== 0) dateTimes[i] = serialToVN(v);
        });
      } catch (e) {
        // không có giờ cũng không sao
      }

      for (let i = table.lastDataRow; i > table.headerRow && recent.length < 15; i--) {
        const row = (rows[i] || []).slice();
        if (row.some(c => String(c).trim() !== '')) {
          if (dateTimes[i]) row[table.dateCol || 0] = dateTimes[i];
          recent.push(row);
        }
      }

      // Ai đã nhập? Ghép với tab NHẬT KÝ theo (tab | bảng | ngày ghi)
      try {
        const logRows = await readLog(sheets, 300);
        const byKey = {};     // tab | bảng | ngày giờ | nội dung
        const byDate = {};    // tab | bảng | ngày giờ (dự phòng)
        for (const r of logRows) {
          if (normalizeCell((r || [])[3]) !== 'ghi') continue;
          const base = `${normalizeCell((r || [])[4])}|${normalizeCell((r || [])[5])}|${normalizeDateKey((r || [])[7])}`;
          const email = String((r || [])[1] || '').trim();
          const noteKey = `${base}|${normalizeCell((r || [])[8])}`;
          if (!byKey[noteKey]) byKey[noteKey] = email;
          if (!byDate[base]) byDate[base] = email;
        }
        const dcol = table.dateCol || 0;
        const ncol = table.noteCol >= 0 ? table.noteCol : -1;
        recentBy = recent.map(row => {
          const base = `${normalizeCell(sheetTitle)}|${normalizeCell(table.key)}|${normalizeDateKey(row[dcol])}`;
          const noteKey = ncol >= 0 ? `${base}|${normalizeCell(row[ncol])}` : base;
          return byKey[noteKey] || byDate[base] || '';
        });
      } catch (e) {
        // không ghép được cũng không sao
      }
    }
  } catch (err) {
    console.error('Dashboard error:', err.message);
    warning = err.message;
  }

  res.render('dashboard', {
    title: 'Dashboard',
    sheetTitle,
    sheetList,
    currentSheetId,
    tables,
    currentTableKey,
    historyCols,
    recent,
    recentBy,
    user: req.user || null,
    authRequired: authRequired(),
    warning
  });
});

// ---------- API: danh sách tab ----------
app.get('/api/sheets', requireLogin, async (req, res) => {
  try {
    const sheets = getSheetsClient();
    res.json({ sheets: await listSheets(sheets), defaultSheetId: SHEET_GID });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---------- API: danh sách bảng trong 1 tab ----------
app.get('/api/tables', requireLogin, async (req, res) => {
  try {
    const gid = Number(req.query.sheetId) || SHEET_GID;
    const sheets = getSheetsClient();
    const meta = await getSpreadsheetMeta(sheets);
    const current = meta.find(m => m.sheetId === gid) || meta[0];
    const rows = await readAllValues(sheets, current.title);
    res.json({ sheetTitle: current.title, tables: detectTables(rows, current.tables || []) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---------- API: ghi vào sheet ----------
app.post('/api/submit-expense', requireLogin, async (req, res) => {
  try {
    const { date, category, amount, payer, note, sheetId, tableKey } = req.body;
    const amountNum = Number(amount) || 0;

    if (!amountNum && !category && !note) {
      return res.status(400).json({ error: 'Thiếu dữ liệu cần điền!' });
    }

    const gid = Number(sheetId) > 0 ? Number(sheetId) : SHEET_GID;

    const sheets = getSheetsClient();
    const meta = await getSpreadsheetMeta(sheets);
    const current = meta.find(m => m.sheetId === gid) || meta[0];
    const rows = await readAllValues(sheets, current.title);
    const tables = detectTables(rows, current.tables || []);

    if (tables.length === 0) {
      return res.status(400).json({ error: 'Không tìm thấy bảng nào trong sheet này' });
    }

    let table = tables.find(t => t.key === String(tableKey));
    if (!table) table = tables.find(t => t.kind === 'expense') || tables[0];

    let rowValues;
    try {
      rowValues = buildRowValues(table, {
        date, amount: amountNum, payer, note: note || category
      });
    } catch (e) {
      return res.status(400).json({ error: e.message });
    }

    const result = await insertRowInTable(sheets, current.title, gid, table, rowValues, rows);

    await appendLog({
      user: req.user,
      action: 'ghi',
      sheet: current.title,
      table: table.key,
      row: result.insertedRow,
      date: String(rowValues[table.dateCol || 0] || ''),
      content: note || category || '',
      amount: amountNum,
      detail: result.mode === 'fill' ? 'điền dòng trống' : 'chèn dòng mới'
    });

    // Cảnh báo nếu cột tiền đang là TEXT (Google lưu thành chuỗi → không cộng được)
    let warning = null;
    if (table.amountCol >= 0 && table.amountColType === 'TEXT') {
      const colName = String(table.columnNames[table.amountCol] || 'Tiền chi').trim();
      warning = `Cột "${colName}" đang là kiểu TEXT nên số tiền không cộng được. ` +
        'Trong Google Sheets: bấm tiêu đề cột → Change type → Currency.';
    }

    // Token hoàn tác (5 phút) — gắn với đúng dòng vừa ghi
    // mode=fill: chỉ so các ô app đã ghi (công thức/checkbox có thể đổi mà không sao)
    const fpValues = result.mode === 'fill'
      ? result.writtenCols.map(c => (result.readBack || [])[c])
      : result.readBack;
    const undoToken = signUndo({
      gid,
      row: result.insertedRow,
      mode: result.mode,
      cols: result.writtenCols,
      fp: rowFingerprint(fpValues),
      exp: Date.now() + UNDO_TTL_MS
    });

    res.json({ success: true, sheetTitle: current.title, ...result, undoToken, warning });
  } catch (err) {
    console.error('Submit error:', err);
    await appendLog({ user: req.user, action: 'lỗi', detail: err.message });
    res.status(500).json({ error: 'Lỗi khi ghi vào Google Sheet!', detail: err.message });
  }
});

// ---------- API: hoàn tác dòng vừa ghi ----------
app.post('/api/undo', requireLogin, async (req, res) => {
  const payload = verifyUndo(req.body && req.body.token);
  if (!payload) {
    return res.status(400).json({
      error: 'Liên kết hoàn tác không hợp lệ hoặc đã hết hạn (5 phút).'
    });
  }

  try {
    const sheets = getSheetsClient();
    const meta = await getSpreadsheetMeta(sheets);
    const current = meta.find(m => m.sheetId === payload.gid);
    if (!current) return res.status(400).json({ error: 'Không tìm thấy sheet để hoàn tác.' });

    const cur = await sheets.spreadsheets.values.get({
      spreadsheetId: SPREADSHEET_ID,
      range: `'${current.title}'!A${payload.row}:J${payload.row}`
    });
    const row = (cur.data.values || [[]])[0] || [];

    if (rowFingerprint(payload.mode === 'fill' && Array.isArray(payload.cols)
      ? payload.cols.map(c => row[c])
      : row) !== payload.fp) {
      return res.status(409).json({
        error: 'Dòng này đã thay đổi (hoặc bị dịch) nên không hoàn tác tự động được. ' +
          'Bạn kiểm tra và xoá tay trong Sheet nhé.'
      });
    }

    if (payload.mode === 'fill' && Array.isArray(payload.cols) && payload.cols.length > 0) {
      // Dòng này có sẵn trong bảng (đã kéo công thức) → chỉ xoá các ô app đã ghi
      await sheets.spreadsheets.values.batchClear({
        spreadsheetId: SPREADSHEET_ID,
        requestBody: {
          ranges: payload.cols.map(c => `'${current.title}'!${colLetter(c + 1)}${payload.row}`)
        }
      });
      // bỏ luôn màu vàng highlight của dòng
      try {
        await sheets.spreadsheets.batchUpdate({
          spreadsheetId: SPREADSHEET_ID,
          requestBody: {
            requests: [{
              repeatCell: {
                range: {
                  sheetId: payload.gid,
                  startRowIndex: payload.row - 1, endRowIndex: payload.row,
                  startColumnIndex: 0, endColumnIndex: 10
                },
                cell: { userEnteredFormat: { backgroundColor: NO_FILL_COLOR } },
                fields: 'userEnteredFormat.backgroundColor'
              }
            }]
          }
        });
      } catch (e) {
        console.warn('Không xoá được highlight:', e.message);
      }
      await appendLog({
        user: req.user, action: 'hoàn tác', sheet: current.title, row: payload.row,
        detail: 'xoá nội dung dòng'
      });
      return res.json({ success: true, clearedRow: payload.row });
    }

    await sheets.spreadsheets.batchUpdate({
      spreadsheetId: SPREADSHEET_ID,
      requestBody: {
        requests: [{
          deleteDimension: {
            range: {
              sheetId: payload.gid,
              dimension: 'ROWS',
              startIndex: payload.row - 1,
              endIndex: payload.row
            }
          }
        }]
      }
    });

    await appendLog({
      user: req.user, action: 'hoàn tác', sheet: current.title, row: payload.row,
      detail: 'xoá dòng'
    });
    res.json({ success: true, deletedRow: payload.row });
  } catch (err) {
    console.error('Undo error:', err);
    res.status(500).json({ error: 'Không xoá được dòng.', detail: err.message });
  }
});

// ---------- API: đọc lịch sử ----------
app.get('/api/history/:tableKey', requireLogin, async (req, res) => {
  try {
    const gid = Number(req.query.sheetId) > 0 ? Number(req.query.sheetId) : SHEET_GID;
    const sheets = getSheetsClient();
    const meta = await getSpreadsheetMeta(sheets);
    const current = meta.find(m => m.sheetId === gid) || meta[0];
    const rows = await readAllValues(sheets, current.title);
    const tables = detectTables(rows, current.tables || []);
    const table = tables.find(t => t.key === req.params.tableKey);
    if (!table) return res.status(404).json({ error: 'Không tìm thấy bảng ' + req.params.tableKey });

    const data = [];
    for (let i = table.lastDataRow; i > table.headerRow; i--) data.push(rows[i] || []);
    res.json({ sheetTitle: current.title, table, rows: data });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---------- Start ----------
if (require.main === module) {
  app.listen(PORT, '0.0.0.0', () => {
    const email = getServiceAccountEmail();
    const ips = lanAddresses();

    console.log(`\n🎤 Voice Expense Tracker đang chạy`);
    console.log(`   Máy tính : http://localhost:${PORT}`);
    if (ips.length > 0) {
      ips.forEach(ip => console.log(`   Điện thoại (cùng WiFi): http://${ip}:${PORT}`));
      console.log(`   ⚠️  Micro trên điện thoại cần HTTPS — dùng nút "Gõ tay" hoặc tunnel HTTPS`);
    }
    console.log(`\n📊 Spreadsheet: ${SPREADSHEET_ID} (gid ${SHEET_GID})`);
    if (email) {
      console.log(`🔐 Service Account: ${email}`);
      console.log(`   → Nhớ share Google Sheet cho email này (quyền Editor)\n`);
    } else {
      console.log(`⚠️  Chưa có credentials.json → app vẫn mở được nhưng chưa ghi được vào Sheet`);
      console.log(`   → Xem SERVICE-ACCOUNT-SETUP.md để cấu hình\n`);
    }
  });
}

// ---------- Exports ----------
// Gắn helper vào chính Express app để:
//  - Vercel nhận đây là handler (module.exports là function)
//  - scripts/ vẫn destructure được: const { detectTables } = require('../server')
Object.assign(app, {
  detectTables,
  buildTable,
  buildRowValues,
  buildNoteText,
  insertRowInTable,
  readAllValues,
  resolveSheetTitle,
  listSheets,
  getSpreadsheetMeta,
  getSheetsClient,
  colLetter,
  formatVND,
  getTodayVN,
  getTimeVN,
  getTimeWithSecondsVN,
  getNowVN,
  withTime,
  serialToVN,
  pickDateFormat,
  formatDateColumn,
  ensureDateTimeColumn,
  isHighlightColor,
  HIGHLIGHT_COLOR,
  NO_FILL_COLOR,
  normalizeCell,
  normalizeEmail,
  normalizeDateKey,
  signSession,
  verifySession,
  parseCookies,
  findUser,
  isActiveStatus,
  OWNER_EMAILS,
  isHttps,
  getUsers,
  invalidateUsersCache,
  appendLog,
  readLog,
  ensureLogSheet,
  ensureUsersSheet,
  getTimestampVN,
  allowTranscribe,
  resetTranscribeLimit,
  TRANSCRIBE_LIMIT,
  isDateCell,
  isAmountCell,
  isHeaderRemnant,
  isTotalRow,
  isTableHeaderRow,
  signUndo,
  verifyUndo,
  rowFingerprint
});

module.exports = app;
