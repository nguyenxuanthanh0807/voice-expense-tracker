// =====================================================
// ROUTES / EDIT — sửa 1 khoản gần đây ngay trên app
//
// Chỉ sửa ĐÚNG DÒNG có sẵn (không thêm/xoá dòng), chỉ các cột app được ghi
// (ngày, nội dung, tiền chi, ai chi, nhóm); không đụng cột công thức.
// =====================================================
const { SPREADSHEET_ID } = require('../config');
const {
  getSheetsClient, getSpreadsheetMeta, readAllValues, invalidateValuesCache
} = require('../sheets-client');
const {
  detectTables, isReadOnlySheet, normalizeCell, colLetter, parseMoneyCell
} = require('../tables');
const { resolveSheetAccess, accessErrorMessage } = require('../sheet-access');
const { withLock } = require('../lock');
const { appendLog } = require('../log');
const { requireLogin } = require('../auth');
const { vnNowMs } = require('../time');
const { apiErrorBody } = require('../http-error');
const { isProtectedCell } = require('../format');
const { createLimiter, rateLimit } = require('../rate-limit');
const {
  editWindowMs, canEditRow, sameDate, buildEditChanges
} = require('../entry-edit');

const EDIT_RATE_LIMIT = 30;
const EDIT_RATE_WINDOW_MS = 60 * 1000;
const editLimiter = createLimiter({ limit: EDIT_RATE_LIMIT, windowMs: EDIT_RATE_WINDOW_MS });
const quote = t => `'${String(t).replace(/'/g, "''")}'`;

module.exports = function register(app) {
  app.post('/api/edit-entry', requireLogin,
    rateLimit(editLimiter, req => (req.user && req.user.email) || 'unknown',
      'Bạn sửa quá nhanh, chờ chút rồi thử lại.'),
    async (req, res) => {
      try {
        const body = req.body || {};
        const rowNo = Number(body.row);
        if (!(rowNo > 0)) return res.status(400).json({ error: 'Thiếu dòng cần sửa.' });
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
          return res.status(400).json({ error: 'Tab này chỉ đọc, không sửa được.' });
        }

        const outcome = await withLock(`tab:${gid}`, async () => {
          const rows = await readAllValues(sheets, current.title, { fresh: true });
          const tables = detectTables(rows, current.tables || []);
          const table = tables.find(t => t.key === String(body.tableKey));
          if (!table) return { status: 400, body: { error: 'Không tìm thấy bảng cần sửa.' } };
          if (rowNo <= table.headerRow + 1 || rowNo > table.lastDataRow + 1) {
            return { status: 400, body: { error: 'Dòng này nằm ngoài vùng dữ liệu hoặc là dòng tổng.' } };
          }
          const row = rows[rowNo - 1] || [];
          const exp = body.expected;
          if (exp && typeof exp === 'object') {
            if (exp.date != null && !sameDate(row[table.dateCol], exp.date)) {
              return { status: 409, body: { error: 'Dòng này vừa thay đổi (ngày khác). Tải lại trang rồi sửa lại.' } };
            }
            if (exp.note != null &&
                normalizeCell(row[table.noteCol]) !== normalizeCell(exp.note)) {
              return { status: 409, body: { error: 'Dòng này vừa thay đổi (nội dung khác). Tải lại trang rồi sửa lại.' } };
            }
            if (exp.amount != null) {
              const curAmt = parseMoneyCell(row[table.amountCol]);
              if (!Number.isFinite(curAmt) || Math.abs(curAmt - Number(exp.amount)) >= 0.5) {
                return { status: 409, body: { error: 'Dòng này vừa thay đổi (số tiền khác). Tải lại trang rồi sửa lại.' } };
              }
            }
          }
          if (!canEditRow(req.user, row[table.dateCol], vnNowMs(), editWindowMs())) {
            return {
              status: 403,
              body: { error: 'Chỉ sửa được khoản ghi trong vòng 30 phút gần đây (vừa ghi thì dùng Hoàn tác).' }
            };
          }
          const built = buildEditChanges(table, row, body);
          if (!built.ok) return { status: 400, body: { error: built.error } };
          if (!built.changes.length) {
            return { status: 200, body: { success: true, unchanged: true, row: rowNo } };
          }
          for (const ch of built.changes) {
            if (isProtectedCell(current.protectedRanges || [], gid, rowNo - 1, ch.col)) {
              return { status: 403, body: { error: 'Ô này đang được bảo vệ, không sửa được từ app.' } };
            }
          }
          const data = built.changes.map(ch => ({
            range: `${quote(current.title)}!${colLetter(ch.col + 1)}${rowNo}`,
            values: [[ch.value]]
          }));
          await sheets.spreadsheets.values.batchUpdate({
            spreadsheetId: SPREADSHEET_ID,
            requestBody: { valueInputOption: 'USER_ENTERED', data }
          });
          invalidateValuesCache(current.title);
          return {
            status: 200,
            body: { success: true, row: rowNo, changes: built.changes.length },
            log: {
              sheet: current.title, table: table.key, row: rowNo,
              detail: built.changes.map(c => `cột ${c.col + 1}: ${c.old} → ${c.value}`).join('; ')
            }
          };
        });

        if (outcome.status !== 200) return res.status(outcome.status).json(outcome.body);
        if (outcome.log) {
          await appendLog({
            user: req.user, action: 'sửa',
            sheet: outcome.log.sheet, table: outcome.log.table, row: outcome.log.row,
            detail: outcome.log.detail
          });
        }
        return res.json(outcome.body);
      } catch (err) {
        console.error('[api]', req.id || '-', 'edit', err && err.message);
        return res.status(500).json(apiErrorBody(req, 'Không sửa được khoản này.', err));
      }
    });
  app.EDIT_RATE_LIMIT = EDIT_RATE_LIMIT;
  app.resetEditRateLimit = () => editLimiter.reset();
};
