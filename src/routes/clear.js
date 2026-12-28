// =====================================================
// ROUTES / CLEAR — xoá NỘI DUNG 1 dòng (giữ dòng trống, KHÔNG xoá dòng)
//
// Chỉ owner/admin; chỉ xoá các cột app được ghi (ngày, nội dung, tiền chi,
// Ai Chi, Nhóm); không đụng cột công thức / ô bảo vệ; không gọi deleteDimension.
// =====================================================
const { SPREADSHEET_ID } = require('../config');
const {
  getSheetsClient, getSpreadsheetMeta, readAllValues, invalidateValuesCache
} = require('../sheets-client');
const { detectTables, isReadOnlySheet, colLetter } = require('../tables');
const { resolveSheetAccess, accessErrorMessage } = require('../sheet-access');
const { withLock } = require('../lock');
const { appendLog } = require('../log');
const { requireLogin, canManageSheets } = require('../auth');
const { apiErrorBody } = require('../http-error');
const { isProtectedCell, clearRowHighlight } = require('../format');
const { setValidation } = require('../sheet-style');
const { TRAVEL_CATEGORIES } = require('../sheet-templates');
const { createLimiter, rateLimit } = require('../rate-limit');

const CLEAR_RATE_LIMIT = 20;
const CLEAR_RATE_WINDOW_MS = 60 * 1000;
const clearLimiter = createLimiter({ limit: CLEAR_RATE_LIMIT, windowMs: CLEAR_RATE_WINDOW_MS });
const quote = t => `'${String(t).replace(/'/g, "''")}'`;

/** Các cột app được ghi (bỏ trùng, bỏ cột âm) */
function ownedColumns(table) {
  return [table.dateCol, table.noteCol, table.amountCol, table.payerCol, table.categoryCol]
    .filter((c, i, a) => Number.isInteger(c) && c >= 0 && a.indexOf(c) === i);
}

module.exports = function register(app) {
  app.post('/api/clear-entry', requireLogin,
    rateLimit(clearLimiter, req => (req.user && req.user.email) || 'unknown',
      'Bạn thao tác quá nhanh, chờ chút rồi thử lại.'),
    async (req, res) => {
      try {
        if (!canManageSheets(req.user)) {
          return res.status(403).json({ error: 'Chỉ chủ sổ/quản trị viên được xoá nội dung dòng.' });
        }
        const body = req.body || {};
        const rowNo = Number(body.row);
        if (!(rowNo > 0)) return res.status(400).json({ error: 'Thiếu dòng cần xoá nội dung.' });

        const sheets = getSheetsClient();
        const meta = await getSpreadsheetMeta(sheets);
        const acc = resolveSheetAccess(req.user, body.sheetId, meta);
        const gid = acc.gid;
        const current = acc.sheet;
        if (!current) {
          return res.status(acc.forbidden ? 403 : 400).json({
            error: accessErrorMessage(acc, 'Không tìm thấy tab dữ liệu. Tải lại trang rồi thử lại.')
          });
        }
        if (isReadOnlySheet(current.title)) {
          return res.status(400).json({ error: 'Tab này chỉ đọc, không xoá được.' });
        }

        const outcome = await withLock(`tab:${gid}`, async () => {
          const rows = await readAllValues(sheets, current.title, { fresh: true });
          const tables = detectTables(rows, current.tables || []);
          const table = tables.find(t => t.key === String(body.tableKey));
          if (!table) return { status: 400, body: { error: 'Không tìm thấy bảng cần xoá.' } };
          if (rowNo <= table.headerRow + 1 || rowNo > table.lastDataRow + 1) {
            return { status: 400, body: { error: 'Dòng này nằm ngoài vùng dữ liệu hoặc là dòng tổng.' } };
          }
          const protections = current.protectedRanges || [];
          const cols = ownedColumns(table)
            .filter(c => !isProtectedCell(protections, gid, rowNo - 1, c));
          if (!cols.length) {
            return { status: 403, body: { error: 'Các ô của dòng đang được bảo vệ, không xoá được từ app.' } };
          }
          const row = rows[rowNo - 1] || [];
          const hasData = cols.some(c => String(row[c] == null ? '' : row[c]).trim() !== '');
          if (!hasData) {
            return { status: 200, body: { success: true, unchanged: true, clearedRow: rowNo } };
          }
          const ranges = cols.map(c => `${quote(current.title)}!${colLetter(c + 1)}${rowNo}`);
          await sheets.spreadsheets.values.batchClear({
            spreadsheetId: SPREADSHEET_ID,
            requestBody: { ranges }
          });
          // values.clear có thể xoá data validation (checkbox/dropdown) → gắn lại
          const restoreDv = [];
          if (cols.includes(table.payerCol)) {
            restoreDv.push(setValidation(gid, rowNo - 1, rowNo,
              table.payerCol, table.payerCol + 1, {
                condition: { type: 'BOOLEAN' }, showCustomUi: true, strict: true
              }));
          }
          if (table.categoryCol >= 0 && cols.includes(table.categoryCol)) {
            restoreDv.push(setValidation(gid, rowNo - 1, rowNo,
              table.categoryCol, table.categoryCol + 1, {
                condition: {
                  type: 'ONE_OF_LIST',
                  values: TRAVEL_CATEGORIES.map(v => ({ userEnteredValue: v }))
                },
                showCustomUi: true,
                strict: false
              }));
          }
          if (restoreDv.length) {
            await sheets.spreadsheets.batchUpdate({
              spreadsheetId: SPREADSHEET_ID,
              requestBody: { requests: restoreDv }
            });
          }
          invalidateValuesCache(current.title);
          try {
            await clearRowHighlight(sheets, current.title, gid, table, rowNo - 1, protections);
          } catch (e) {
            console.warn('Không khôi phục được nền dòng:', e.message);
          }
          return {
            status: 200,
            body: { success: true, clearedRow: rowNo, clearedCols: cols.length },
            log: {
              sheet: current.title, table: table.key, row: rowNo,
              detail: `xoá nội dung ${cols.length} cột app ghi (giữ dòng, không xoá dòng)`
            }
          };
        });

        if (outcome.status !== 200) return res.status(outcome.status).json(outcome.body);
        if (outcome.log) {
          await appendLog({
            user: req.user, action: 'xoá nội dung dòng',
            sheet: outcome.log.sheet, table: outcome.log.table,
            row: outcome.log.row, detail: outcome.log.detail
          });
        }
        return res.json(outcome.body);
      } catch (err) {
        console.error('[api]', req.id || '-', 'clear', err && err.message);
        return res.status(500).json(apiErrorBody(req, 'Không xoá được nội dung dòng.', err));
      }
    });
  app.CLEAR_RATE_LIMIT = CLEAR_RATE_LIMIT;
  app.resetClearRateLimit = () => clearLimiter.reset();
};
