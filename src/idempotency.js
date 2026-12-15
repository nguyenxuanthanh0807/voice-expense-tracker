// =====================================================
// IDEMPOTENCY — chống ghi trùng khi client RETRY
//
// Vì sao cần: client có thể timeout / mất mạng sau khi server đã ghi xong.
// Nếu người dùng bấm gửi lại, cùng một khoản sẽ thành 2 dòng.
//
// Cách làm (không cần database):
//  - Client sinh `clientRequestId` cho mỗi khoản, giữ nguyên khi retry.
//  - Server ghi id vào cột "Chi tiết" của tab NHẬT KÝ: "... req:<id>".
//  - Khi nhận retry, đọc NHẬT KÝ (tươi), tìm id + đọc lại dòng đó để chắc
//    dòng vẫn còn đúng nội dung (nếu user đã hoàn tác thì ghi lại bình thường).
//
// Hàm thuần + đọc/ghi qua client Sheets được truyền vào (test không cần mạng).
// =====================================================
const { SPREADSHEET_ID, LOG_SHEET } = require('./config');
const { normalizeCell, parseMoneyCell } = require('./tables');
const { getSpreadsheetMeta } = require('./sheets-client');

// id do client sinh (UUID hoặc chuỗi ngắn) — chỉ nhận ký tự an toàn
const REQUEST_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

/** Chuẩn hoá id client gửi lên; sai định dạng → null (bỏ qua, không chặn ghi) */
function normalizeRequestId(v) {
  const s = String(v == null ? '' : v).trim();
  return REQUEST_ID_RE.test(s) ? s : null;
}

function detailHasRequestId(detail, id) {
  return String(detail == null ? '' : detail).split(/\s+/).includes('req:' + id);
}

/**
 * Tìm lần GHI gần nhất có `req:<id>` trong NHẬT KÝ.
 * Đọc tươi (không dùng cache 60s) vì chỉ chạy khi retry.
 * @returns {object|null} { row, sheet, table, content, amount }
 */
async function findLogByRequestId(sheets, requestId) {
  const id = normalizeRequestId(requestId);
  if (!id) return null;

  const meta = await getSpreadsheetMeta(sheets);
  const sh = meta.find(m => normalizeCell(m.title) === normalizeCell(LOG_SHEET));
  if (!sh) return null;

  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `'${sh.title}'!A1:K`
  });
  const rows = res.data.values || [];

  // Duyệt từ cuối lên: lấy lần ghi gần nhất (bỏ dòng tiêu đề)
  for (let i = rows.length - 1; i >= 1; i--) {
    const r = rows[i] || [];
    if (normalizeCell(r[3]) !== 'ghi') continue;
    if (!detailHasRequestId(r[10], id)) continue;
    return {
      row: Number(r[6]) || 0,
      sheet: String(r[4] == null ? '' : r[4]),
      table: String(r[5] == null ? '' : r[5]),
      content: String(r[8] == null ? '' : r[8]),
      amount: parseMoneyCell(r[9])
    };
  }
  return null;
}

/**
 * Dòng trong log còn đúng nội dung/số tiền đã ghi không?
 * - Ô ngày trống → dòng đã bị hoàn tác → KHÔNG coi là đã ghi.
 * - Nội dung/số tiền lệch → ai đó đã sửa → ghi lại bình thường.
 */
async function rowStillMatches(sheets, hit, table) {
  if (!hit || !(hit.row > 0)) return false;
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `'${hit.sheet}'!A${hit.row}:J${hit.row}`
  });
  const row = (res.data.values || [[]])[0] || [];

  const date = String(row[table.dateCol || 0] == null ? '' : row[table.dateCol || 0]).trim();
  if (!date) return false;

  const noteCol = table.noteCol >= 0 ? table.noteCol : 5;
  const note = String(row[noteCol] == null ? '' : row[noteCol]).trim();
  const wantContent = String(hit.content || '').trim();
  const contentOk = !wantContent || note === wantContent ||
    note.includes(wantContent) || wantContent.includes(note);

  let amountOk = true;
  if (table.amountCol >= 0 && Number.isFinite(hit.amount)) {
    const amount = parseMoneyCell(row[table.amountCol]);
    amountOk = Number.isFinite(amount) && Math.abs(amount - hit.amount) < 0.5;
  }

  return contentOk && amountOk;
}

module.exports = {
  normalizeRequestId, findLogByRequestId, rowStillMatches, detailHasRequestId
};
