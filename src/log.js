// =====================================================
// LOG — tab "NHẬT KÝ": ghi lại mọi thao tác ghi/hoàn tác
// =====================================================

const { SPREADSHEET_ID, LOG_SHEET } = require('./config');
const { normalizeCell } = require('./tables');
const { getTimestampVN } = require('./time');
const {
  getSheetsClient, getSpreadsheetMeta, invalidateMetaCache
} = require('./sheets-client');
const { normalizeEmail } = require('./users');

const LOG_HEADERS = [
  'Thời gian', 'Email', 'Tên', 'Hành động', 'Tab', 'Bảng', 'Dòng',
  'Ngày ghi', 'Nội dung', 'Số tiền', 'Chi tiết'
];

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
  invalidateMetaCache();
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
    // CHỈ ĐỌC: không tạo tab NHẬT KÝ khi mở dashboard.
    // Tab thiếu → chưa có nhật ký, không phải lỗi.
    const meta = await getSpreadsheetMeta(sheets);
    const sh = meta.find(m => normalizeCell(m.title) === normalizeCell(LOG_SHEET));
    if (!sh) return [];
    const title = sh.title;
    const n = Math.max(1, Number(limit) || 300);

    // Chỉ đọc phần đuôi của tab (log tăng vô hạn → đọc hết sẽ chậm dần)
    let startRow = 2;
    const rowCount = sh.rowCount || 0;
    if (rowCount > n + 1) startRow = rowCount - n + 1;

    const res = await sheets.spreadsheets.values.get({
      spreadsheetId: SPREADSHEET_ID,
      range: `'${title}'!A${startRow}:K`
    });
    const rows = res.data.values || [];
    return rows.slice(-n).reverse();
  } catch (e) {
    return [];
  }
}

module.exports = { LOG_HEADERS, ensureLogSheet, appendLog, readLog };
