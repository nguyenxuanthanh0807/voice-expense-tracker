// =====================================================
// ROUTES / PAYER — tích "Ai Chi" (Anh trả / Em trả) ngay trên app
//
// POST /api/set-payer  { sheetId, tableKey, row, payer }
// Chỉ ghi ĐÚNG 1 ô checkbox của dòng có sẵn trong bảng:
//   - KHÔNG thêm/xoá dòng, KHÔNG đụng cột khác
//   - Công thức Chi phí (Anh/Em trả) + Đã phê duyệt của Sheet tự tính lại
// =====================================================

const { SHEET_GID, SPREADSHEET_ID } = require('../config');
const {
  getSheetsClient, getSpreadsheetMeta, readAllValues, invalidateValuesCache
} = require('../sheets-client');
const { detectTables, isReadOnlySheet, isTotalRowIn, colLetter } = require('../tables');
const { payerColumnOf, payerValue, summarizeTable, rowAmount } = require('../table-totals');
const { withLock } = require('../lock');
const { appendLog } = require('../log');
const { createLimiter, rateLimit } = require('../rate-limit');
const { requireLogin } = require('../auth');
const { defaultSheetId } = require('../month-tab');
const { visibleGid, findVisibleSheet } = require('../sheet-meta');

// Đổi "Ai Chi" là thao tác nhẹ nhưng vẫn chặn bấm liên tục
const PAYER_RATE_LIMIT = 40;               // 40 lần/phút/người
const PAYER_RATE_WINDOW_MS = 60 * 1000;
const payerLimiter = createLimiter({
  limit: PAYER_RATE_LIMIT,
  windowMs: PAYER_RATE_WINDOW_MS
});

function toBool(v) {
  return v === true || v === 'true' || v === 1 || v === '1';
}

module.exports = function register(app) {
  app.post('/api/set-payer', requireLogin,
    rateLimit(payerLimiter,
      req => (req.user && req.user.email) || 'unknown',
      `Bạn đổi "Ai Chi" quá nhanh (tối đa ${PAYER_RATE_LIMIT} lần/phút). Chờ chút rồi thử lại.`),
    async (req, res) => {
      try {
        const body = req.body || {};
        const requestedGid = Number(body.sheetId) > 0 ? Number(body.sheetId) : null;
        const rowNo = Number(body.row);
        if (!Number.isInteger(rowNo) || rowNo < 2) {
          return res.status(400).json({ error: 'Dòng không hợp lệ.' });
        }
        const payer = toBool(body.payer);

        const sheets = getSheetsClient();
        const meta = await getSpreadsheetMeta(sheets);
        const gid = requestedGid ? visibleGid(requestedGid, meta) : (defaultSheetId(meta) || SHEET_GID);
        const current = findVisibleSheet(meta, gid);
        if (!current) {
          return res.status(400).json({ error: 'Không tìm thấy tab dữ liệu. Tải lại trang rồi chọn lại tab.' });
        }
        if (isReadOnlySheet(current.title)) {
          return res.status(400).json({ error: 'Tab này chỉ đọc, không sửa được.' });
        }

        const rows = await readAllValues(sheets, current.title);
        const tables = detectTables(rows, current.tables || []);
        const table = tables.find(t => t.key === String(body.tableKey));
        if (!table) {
          return res.status(404).json({ error: 'Không tìm thấy bảng cần sửa.' });
        }

        const payerCol = payerColumnOf(table);
        if (payerCol < 0) {
          return res.status(400).json({ error: 'Bảng này không có cột "Ai Chi" để tích.' });
        }

        // Chỉ cho sửa dòng dữ liệu nằm trong bảng (không sửa dòng tổng / dòng trống)
        const firstData = table.headerRow + 2;      // 1-based
        const lastData = table.lastDataRow + 1;     // 1-based
        if (rowNo < firstData || rowNo > lastData) {
          return res.status(400).json({ error: 'Dòng này nằm ngoài vùng dữ liệu của bảng.' });
        }

        const row = rows[rowNo - 1] || [];
        const hasData = row.some(v => String(v == null ? '' : v).trim() !== '');
        if (isTotalRowIn(row, table) || !hasData) {
          return res.status(400).json({ error: 'Dòng này không có dữ liệu để tích.' });
        }

        const cellRange = `'${current.title}'!${colLetter(payerCol + 1)}${rowNo}`;
        await withLock(`${gid}|${table.key}`, async () => {
          // Đọc lại đúng ô checkbox trước khi ghi: chỉ ghi khi ô đang là
          // TRUE/FALSE/trống, tránh đè công thức hoặc nội dung khác.
          const cur = await sheets.spreadsheets.values.get({
            spreadsheetId: SPREADSHEET_ID,
            range: cellRange,
            valueRenderOption: 'UNFORMATTED_VALUE'
          });
          const raw = ((cur.data.values || [[]])[0] || [])[0];
          const blank = raw == null || String(raw).trim() === '';
          if (!blank && typeof raw !== 'boolean' && payerValue(raw) === null) {
            throw new Error('Ô "Ai Chi" của dòng này đang chứa nội dung khác, không sửa tự động được.');
          }
          if (payerValue(raw) === payer) return;   // đã đúng trạng thái

          await sheets.spreadsheets.values.update({
            spreadsheetId: SPREADSHEET_ID,
            range: cellRange,
            valueInputOption: 'USER_ENTERED',
            requestBody: { values: [[payer]] }
          });
        });

        // Vừa đổi dữ liệu → bỏ cache để lần đọc sau thấy đúng
        invalidateValuesCache(current.title);

        // Tổng mới: dùng dữ liệu vừa đọc + ô vừa đổi (không gọi thêm API)
        const nextRows = rows.map((r, i) => (i === rowNo - 1 ? (r || []).slice() : r));
        nextRows[rowNo - 1][payerCol] = payer;
        const totals = summarizeTable(nextRows, table);
        const amount = rowAmount(row, table);

        await appendLog({
          user: req.user,
          action: 'đổi ai chi',
          sheet: current.title,
          table: table.key,
          row: rowNo,
          date: String(row[table.dateCol || 0] || ''),
          content: String(row[table.noteCol] || ''),
          amount,
          detail: payer ? 'Anh trả' : 'Em trả'
        });

        res.json({ success: true, row: rowNo, payer, totals });
      } catch (err) {
        console.error('Set payer error:', err);
        res.status(500).json({
          error: 'Không lưu được "Ai Chi".',
          detail: err.message
        });
      }
    });

  app.PAYER_RATE_LIMIT = PAYER_RATE_LIMIT;
  app.resetPayerRateLimit = () => payerLimiter.reset();
};
