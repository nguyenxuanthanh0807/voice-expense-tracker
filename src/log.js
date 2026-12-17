// =====================================================
// LOG — tab "NHẬT KÝ": ghi lại mọi thao tác ghi/hoàn tác
// =====================================================

const { SPREADSHEET_ID, LOG_SHEET } = require('./config');
const { normalizeCell } = require('./tables');
const { getTimestampVN } = require('./time');
const {
  getSheetsClient, getSpreadsheetMeta, invalidateMetaCache
} = require('./sheets-client');
const { withLock } = require('./lock');
const { normalizeEmail } = require('./users');

const LOG_HEADERS = [
  'Thời gian', 'Email', 'Tên', 'Hành động', 'Tab', 'Bảng', 'Dòng',
  'Ngày ghi', 'Nội dung', 'Số tiền', 'Chi tiết'
];

let _logSheet = null;   // { title, sheetId }

async function ensureLogSheet(sheets) {
  if (_logSheet) return _logSheet;
  const meta = await getSpreadsheetMeta(sheets);
  const found = meta.find(m => normalizeCell(m.title) === normalizeCell(LOG_SHEET));
  if (found) {
    _logSheet = { title: found.title, sheetId: found.sheetId };
    return _logSheet;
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
  const createdMeta = await getSpreadsheetMeta(sheets);
  const created = createdMeta.find(m => normalizeCell(m.title) === normalizeCell(LOG_SHEET));
  _logSheet = { title: LOG_SHEET, sheetId: created ? created.sheetId : null };
  return _logSheet;
}

/**
 * Dòng cuối có dữ liệu trong A:K (1-based; 1 = dòng tiêu đề).
 * Đọc A1:K nên Google chỉ trả tới dòng cuối có dữ liệu.
 */
async function lastDataRow(sheets, title) {
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `'${title}'!A1:K`
  });
  const rows = res.data.values || [];
  let last = 1;
  for (let i = 0; i < rows.length; i++) {
    if ((rows[i] || []).some(c => String(c == null ? '' : c).trim() !== '')) last = i + 1;
  }
  return last;
}

function logCell(v) {
  return { userEnteredValue: { stringValue: String(v == null ? '' : v) } };
}

// Cache đọc NHẬT KÝ: dashboard gọi mỗi lần mở trang, tab chỉ dài thêm.
const LOG_CACHE_MS = 60 * 1000;
let _logCache = { at: 0, data: null, want: 0 };

function invalidateLogCache() {
  _logCache = { at: 0, data: null, want: 0 };
}

/**
 * Ghi 1 dòng nhật ký. Không bao giờ làm hỏng luồng chính.
 * @param {object} entry { user, action, sheet, table, row, content, amount, detail }
 */
async function appendLog(entry) {
  try {
    const sheets = getSheetsClient();
    const log = await ensureLogSheet(sheets);
    const title = log.title;
    const u = entry.user || {};
    // requestId (nếu có) để lần retry sau tìm lại đúng khoản đã ghi
    const reqId = String(entry.requestId || '').replace(/[^A-Za-z0-9_-]/g, '');
    const detail = [entry.detail || '', reqId ? `req:${reqId}` : '']
      .filter(Boolean).join(' ');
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
      detail
    ];

    // KHÔNG dùng values.append: với tab có dòng trống / bảng lệch, Google Sheets
    // ghi lệch sang cột K–U (lỗi đã gặp trên production ngày 9/12/2026).
    // appendCells ghi đúng dòng kế tiếp sau dữ liệu cuối, chỉ 1 lời gọi API.
    await withLock('log', async () => {
      if (log.sheetId != null) {
        await sheets.spreadsheets.batchUpdate({
          spreadsheetId: SPREADSHEET_ID,
          requestBody: {
            requests: [{
              appendCells: {
                sheetId: log.sheetId,
                fields: 'userEnteredValue',
                rows: [{ values: row.map(logCell) }]
              }
            }]
          }
        });
        return;
      }

      // Fallback khi không lấy được sheetId.
      const last = await lastDataRow(sheets, title);
      const target = Math.max(2, last + 1);
      await sheets.spreadsheets.values.update({
        spreadsheetId: SPREADSHEET_ID,
        range: `'${title}'!A${target}:K${target}`,
        valueInputOption: 'RAW',
        requestBody: { values: [row] }
      });
    });
    invalidateLogCache();
    return true;
  } catch (e) {
    console.warn('Không ghi được nhật ký:', e.message);
    return false;
  }
}

/**
 * Đọc nhật ký (tối đa `limit` dòng gần nhất) để hiển thị "Người nhập".
 * Chỉ đọc phần đuôi (cột A để tìm dòng cuối, rồi đọc tối đa ~300 dòng cuối
 * của A:K) thay vì đọc toàn bộ tab mỗi lần hết cache — tab dài lâu ngày vẫn nhanh.
 */
async function readLog(sheets, limit) {
  try {
    // CHỈ ĐỌC: không tạo tab NHẬT KÝ khi mở dashboard.
    // Tab thiếu → chưa có nhật ký, không phải lỗi.
    const meta = await getSpreadsheetMeta(sheets);
    const sh = meta.find(m => normalizeCell(m.title) === normalizeCell(LOG_SHEET));
    if (!sh) return [];
    const n = Math.max(1, Number(limit) || 300);
    const tail = Math.max(n, 300);

    let rows = _logCache.data;
    if (!rows || Date.now() - _logCache.at >= LOG_CACHE_MS || n > _logCache.want) {
      // Cột A (Thời gian) luôn có ở mọi dòng nhật ký → tìm dòng cuối nhanh.
      const colRes = await sheets.spreadsheets.values.get({
        spreadsheetId: SPREADSHEET_ID,
        range: `'${sh.title}'!A1:A`
      });
      const col = colRes.data.values || [];
      let last = 0;
      for (let i = 0; i < col.length; i++) {
        if (String((col[i] || [])[0] == null ? '' : (col[i] || [])[0]).trim() !== '') last = i + 1;
      }
      rows = [];
      if (last > 1) {
        const start = Math.max(2, last - tail + 1);
        const res = await sheets.spreadsheets.values.get({
          spreadsheetId: SPREADSHEET_ID,
          range: `'${sh.title}'!A${start}:K${last}`
        });
        rows = (res.data.values || [])
          .filter(r => (r || []).some(c => String(c == null ? '' : c).trim() !== ''));
      }
      _logCache = { at: Date.now(), data: rows, want: tail };
    }
    return rows.slice(-n).reverse();
  } catch (e) {
    return [];
  }
}

module.exports = {
  LOG_HEADERS, ensureLogSheet, appendLog, readLog, invalidateLogCache
};
