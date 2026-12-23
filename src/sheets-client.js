// =====================================================
// SHEETS-CLIENT — kết nối Google Sheets + đọc metadata/values
//
// Tất cả lời gọi Google API đều đi qua đây:
//  - Service Account (file credentials.json hoặc env GOOGLE_SERVICE_ACCOUNT_JSON)
//  - Bọc retry an toàn (src/retry.js)
//  - Cache metadata 10 giây
// =====================================================

const path = require('path');
const fs = require('fs');
const { google } = require('googleapis');

const { SPREADSHEET_ID, SHEET_GID } = require('./config');
const { colLetter } = require('./tables');
const { mapSheetMeta, visibleSheets, findVisibleSheet } = require('./sheet-meta');
const { wrapSheetsClient } = require('./retry');

const SCOPES = ['https://www.googleapis.com/auth/spreadsheets'];

// ---------- Service Account ----------
const SERVICE_ACCOUNT_JSON = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
const SERVICE_ACCOUNT_FILE = process.env.GOOGLE_APPLICATION_CREDENTIALS
  || path.join(__dirname, '..', 'credentials.json');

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
  const auth = new google.auth.JWT({
    email: credentials.client_email,
    key: credentials.private_key,
    scopes: SCOPES
  });
  // Bọc retry: chỉ thử lại thao tác an toàn (xem src/retry.js)
  _sheetsClient = wrapSheetsClient(google.sheets({ version: 'v4', auth }));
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
// `hidden` để biết tab đang bị ẩn trong Google Sheets (xem src/sheet-meta.js).
const META_FIELDS =
  'sheets(properties(sheetId,title,index,hidden,gridProperties(rowCount)),' +
  'protectedRanges(range,editors,warningOnly),' +
  'tables(name,tableId,range,columnProperties(columnIndex,columnName,columnType,dataValidationRule)))';

// Cache metadata 10 giây: mỗi lần ghi đang gọi get 1 lần không cần thiết
const META_TTL_MS = 10 * 1000;
let _metaCache = null;   // { at, data }

function invalidateMetaCache() {
  _metaCache = null;
}

async function getSpreadsheetMeta(sheets, opts = {}) {
  if (!opts.fresh && _metaCache && Date.now() - _metaCache.at < META_TTL_MS) {
    return _metaCache.data;
  }
  const res = await sheets.spreadsheets.get({
    spreadsheetId: SPREADSHEET_ID,
    fields: META_FIELDS
  });
  // Giữ TẤT CẢ tab (kể cả tab ẩn) trong cache; nơi dùng tự lọc bằng
  // visibleSheets()/findVisibleSheet() (src/sheet-meta.js).
  const data = mapSheetMeta(res.data);
  _metaCache = { at: Date.now(), data };
  return data;
}

async function listSheets(sheets) {
  const meta = await getSpreadsheetMeta(sheets);
  return visibleSheets(meta).map(m => ({ sheetId: m.sheetId, title: m.title, index: m.index }));
}

async function resolveSheetTitle(sheets, gid) {
  const meta = await getSpreadsheetMeta(sheets);
  const match = findVisibleSheet(meta, Number.isFinite(Number(gid)) ? Number(gid) : SHEET_GID);
  if (match) return match.title;
  const first = visibleSheets(meta)[0];
  if (first) return first.title;
  throw new Error('Không tìm thấy sheet nào trong spreadsheet');
}

// ---------- Đọc values ----------
// Cache 10 giây: dashboard/stats đọc lại cùng tab nhiều lần.
// Phải gọi invalidateValuesCache(title) NGAY sau khi ghi/hoàn tác.
const VALUES_TTL_MS = 10 * 1000;
const _valuesCache = new Map();   // title -> { at, data }

function invalidateValuesCache(sheetTitle) {
  if (sheetTitle) _valuesCache.delete(sheetTitle);
  else _valuesCache.clear();
}

async function readAllValues(sheets, sheetTitle, opts = {}) {
  const hit = _valuesCache.get(sheetTitle);
  if (!opts.fresh && hit && Date.now() - hit.at < VALUES_TTL_MS) return hit.data;

  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    // A1:J = toàn bộ cột A–J (không giới hạn số dòng)
    range: `'${sheetTitle}'!A1:J`
  });
  const data = res.data.values || [];
  _valuesCache.set(sheetTitle, { at: Date.now(), data });
  return data;
}

// Cache lựa chọn dropdown (data validation) 60 giây
const VALIDATION_TTL_MS = 60 * 1000;
const _validationCache = new Map();   // `${title}|${col}` -> { at, options }

/**
 * Đọc danh sách lựa chọn dropdown của 1 cột (ONE_OF_LIST).
 * Dùng cho cột "Nhóm" để app giống dropdown trong Sheet.
 */
async function readColumnOptions(sheets, sheetTitle, colIndex) {
  const key = `${sheetTitle}|${colIndex}`;
  const hit = _validationCache.get(key);
  if (hit && Date.now() - hit.at < VALIDATION_TTL_MS) return hit.options;

  let options = [];
  try {
    const col = colLetter(colIndex + 1);
    const res = await sheets.spreadsheets.get({
      spreadsheetId: SPREADSHEET_ID,
      ranges: [`'${sheetTitle}'!${col}1:${col}3`],
      includeGridData: true,
      fields: 'sheets(data(rowData(values(dataValidation))))'
    });
    const rowData = ((res.data.sheets || [])[0] || {}).data?.[0]?.rowData || [];
    for (const rd of rowData) {
      const cells = (rd && rd.values) || [];
      for (const cell of cells) {
        const cond = cell && cell.dataValidation && cell.dataValidation.condition;
        if (cond && cond.type === 'ONE_OF_LIST' && Array.isArray(cond.values)) {
          options = cond.values
            .map(v => String((v && v.userEnteredValue) || '').trim())
            .filter(Boolean);
          break;
        }
      }
      if (options.length > 0) break;
    }
  } catch (e) {
    options = [];
  }

  _validationCache.set(key, { at: Date.now(), options });
  return options;
}

/** Xoá cache dropdown của 1 cột (hoặc cả tab) sau khi sửa data validation */
function invalidateValidationCache(sheetTitle, colIndex) {
  if (sheetTitle == null) { _validationCache.clear(); return; }
  if (colIndex == null) {
    for (const k of [..._validationCache.keys()]) {
      if (k.startsWith(`${sheetTitle}|`)) _validationCache.delete(k);
    }
    return;
  }
  _validationCache.delete(`${sheetTitle}|${colIndex}`);
}

module.exports = {
  SCOPES,
  loadServiceAccount,
  getSheetsClient,
  getServiceAccountEmail,
  META_FIELDS,
  VALUES_TTL_MS,
  invalidateValuesCache,
  invalidateMetaCache,
  getSpreadsheetMeta,
  listSheets,
  resolveSheetTitle,
  readAllValues,
  readColumnOptions,
  invalidateValidationCache
};
