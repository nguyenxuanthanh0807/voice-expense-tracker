// =====================================================
// ROUTES / CATEGORY — đổi "Nhóm" của một dòng có sẵn
//
// POST /api/set-category { sheetId, tableKey, row, category }
// Chỉ ghi ĐÚNG 1 ô cột "Nhóm"; không thêm/xoá dòng.
// =====================================================

const { SHEET_GID, SPREADSHEET_ID } = require('../config');
const {
  getSheetsClient, getSpreadsheetMeta, readAllValues, invalidateValuesCache
} = require('../sheets-client');
const { detectTables, isReadOnlySheet, isTotalRowIn, colLetter } = require('../tables');
const { withLock } = require('../lock');
const { appendLog } = require('../log');
const { createLimiter, rateLimit } = require('../rate-limit');
const { requireLogin } = require('../auth');
const { defaultSheetId } = require('../month-tab');
const { visibleGid, findVisibleSheet } = require('../sheet-meta');

const CATEGORY_RATE_LIMIT = 40;            // 40 lần/phút/người
const CATEGORY_RATE_WINDOW_MS = 60 * 1000;
const categoryLimiter = createLimiter({
  limit: CATEGORY_RATE_LIMIT,
  windowMs: CATEGORY_RATE_WINDOW_MS
});

module.exports = function register(app) {
  app.post('/api/set-category', requireLogin,
    rateLimit(categoryLimiter,
      req => (req.user && req.user.email) || 'unknown',
      `Bạn đổi nhóm quá nhanh (tối đa ${CATEGORY_RATE_LIMIT} lần/phút). Chờ chút rồi thử lại.`),
    async (req, res) => {
      try {
        const body = req.body || {};
        const requestedGid = Number(body.sheetId) > 0 ? Number(body.sheetId) : null;
        const rowNo = Number(body.row);
        if (!Number.isInteger(rowNo) || rowNo < 2) {
          return res.status(400).json({ error: 'Dòng không hợp lệ.' });
        }
        const category = String(body.category == null ? '' : body.category)
          .trim().slice(0, 60);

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
        if (table.categoryCol < 0) {
          return res.status(400).json({ error: 'Bảng này không có cột "Nhóm" để chọn.' });
        }

        const firstData = table.headerRow + 2;
        const lastData = table.lastDataRow + 1;
        if (rowNo < firstData || rowNo > lastData) {
          return res.status(400).json({ error: 'Dòng này nằm ngoài vùng dữ liệu của bảng.' });
        }

        const row = rows[rowNo - 1] || [];
        const hasData = row.some(v => String(v == null ? '' : v).trim() !== '');
        if (isTotalRowIn(row, table) || !hasData) {
          return res.status(400).json({ error: 'Dòng này không có dữ liệu để đổi nhóm.' });
        }

        const cellRange = `'${current.title}'!${colLetter(table.categoryCol + 1)}${rowNo}`;
        await withLock(`${gid}|${table.key}`, async () => {
          const cur = await sheets.spreadsheets.values.get({
            spreadsheetId: SPREADSHEET_ID,
            range: cellRange,
            valueRenderOption: 'FORMULA'
          });
          const raw = ((cur.data.values || [[]])[0] || [])[0];
          if (typeof raw === 'string' && raw.trim().startsWith('=')) {
            throw new Error('Ô "Nhóm" của dòng này đang chứa công thức, không sửa tự động được.');
          }

          await sheets.spreadsheets.values.update({
            spreadsheetId: SPREADSHEET_ID,
            range: cellRange,
            valueInputOption: 'RAW',
            requestBody: { values: [[category]] }
          });
        });

        invalidateValuesCache(current.title);

        await appendLog({
          user: req.user,
          action: 'đổi nhóm',
          sheet: current.title,
          table: table.key,
          row: rowNo,
          date: String(row[table.dateCol || 0] || ''),
          content: String(row[table.noteCol] || ''),
          detail: category || '(bỏ nhóm)'
        });

        return res.json({ success: true, row: rowNo, category });
      } catch (err) {
        console.error('Set category error:', err);
        return res.status(500).json({
          error: 'Không lưu được nhóm.', detail: err.message
        });
      }
    });

  app.CATEGORY_RATE_LIMIT = CATEGORY_RATE_LIMIT;
  app.resetCategoryRateLimit = () => categoryLimiter.reset();
};
