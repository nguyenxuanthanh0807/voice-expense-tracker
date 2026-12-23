// =====================================================
// ROUTES / CATEGORY — đổi "Nhóm" của một dòng có sẵn
//
// POST /api/set-category { sheetId, tableKey, row, category }
// Chỉ ghi ĐÚNG 1 ô cột "Nhóm"; không thêm/xoá dòng.
// =====================================================

const { SHEET_GID, SPREADSHEET_ID } = require('../config');
const {
  getSheetsClient, getSpreadsheetMeta, readAllValues, invalidateValuesCache,
  invalidateValidationCache
} = require('../sheets-client');
const {
  detectTables, isReadOnlySheet, isTotalRowIn, colLetter, normalizeCell
} = require('../tables');
const { withLock } = require('../lock');
const { appendLog } = require('../log');
const { createLimiter, rateLimit } = require('../rate-limit');
const { requireLogin, canManageSheets } = require('../auth');
const { defaultSheetId } = require('../month-tab');
const { visibleGid, findVisibleSheet } = require('../sheet-meta');
const { setValidation } = require('../sheet-style');

const CATEGORY_RATE_LIMIT = 40;            // 40 lần/phút/người
const CATEGORY_RATE_WINDOW_MS = 60 * 1000;
const CATEGORY_MAX_LEN = 60;
const categoryLimiter = createLimiter({
  limit: CATEGORY_RATE_LIMIT,
  windowMs: CATEGORY_RATE_WINDOW_MS
});

/** Đọc rule dropdown (ONE_OF_LIST) hiện có của cột Nhóm */
async function readCategoryRule(sheets, sheetTitle, colIndex) {
  const col = colLetter(colIndex + 1);
  const range = `'${String(sheetTitle).replace(/'/g, "''")}'!${col}1:${col}3`;
  const res = await sheets.spreadsheets.get({
    spreadsheetId: SPREADSHEET_ID,
    ranges: [range],
    includeGridData: true,
    fields: 'sheets(data(rowData(values(dataValidation))))'
  });
  const data = (((res.data.sheets || [])[0] || {}).data || [])[0] || {};
  for (const rd of (data.rowData || [])) {
    for (const cell of ((rd && rd.values) || [])) {
      const dv = cell && cell.dataValidation;
      if (dv && dv.condition && dv.condition.type === 'ONE_OF_LIST') return dv;
    }
  }
  return null;
}

/** Thêm tên nhóm vào rule; giữ nguyên màu dropdown của các nhóm cũ */
function addOptionToRule(rule, name) {
  const values = Array.isArray(rule.condition.values) ? rule.condition.values : [];
  const names = values.map(v => String((v && v.userEnteredValue) || '').trim());
  const existing = names.find(n => normalizeCell(n) === normalizeCell(name));
  if (existing) return { added: false, name: existing, options: names };
  return {
    added: true,
    name,
    options: names.concat([name]),
    rule: {
      condition: { type: 'ONE_OF_LIST', values: values.concat([{ userEnteredValue: name }]) },
      showCustomUi: rule.showCustomUi !== false,
      strict: rule.strict === true
    }
  };
}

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

  // Thêm nhóm mới vào danh sách dropdown của cột "Nhóm" trong Sheet (owner/admin)
  app.post('/api/add-category', requireLogin,
    rateLimit(categoryLimiter,
      req => (req.user && req.user.email) || 'unknown',
      `Bạn đổi nhóm quá nhanh (tối đa ${CATEGORY_RATE_LIMIT} lần/phút). Chờ chút rồi thử lại.`),
    async (req, res) => {
      try {
        if (!canManageSheets(req.user)) {
          return res.status(403).json({ error: 'Chỉ chủ/admin mới thêm được nhóm mới.' });
        }
        const body = req.body || {};
        const name = String(body.category == null ? '' : body.category)
          .normalize('NFC').replace(/\s+/g, ' ').trim().slice(0, CATEGORY_MAX_LEN);
        if (!name) return res.status(400).json({ error: 'Thiếu tên nhóm mới.' });

        const requestedGid = Number(body.sheetId) > 0 ? Number(body.sheetId) : null;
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
        if (!table) return res.status(404).json({ error: 'Không tìm thấy bảng cần sửa.' });
        if (table.categoryCol < 0) {
          return res.status(400).json({ error: 'Bảng này không có cột "Nhóm" để chọn.' });
        }
        const dv = await readCategoryRule(sheets, current.title, table.categoryCol);
        if (!dv) {
          return res.status(400).json({ error: 'Cột "Nhóm" trong Sheet chưa có danh sách chọn (dropdown) để thêm.' });
        }
        const built = addOptionToRule(dv, name);
        if (built.added) {
          const rowCount = Number(current.rowCount) || 1000;
          await withLock(`tab:${current.sheetId}`, () => sheets.spreadsheets.batchUpdate({
            spreadsheetId: SPREADSHEET_ID,
            requestBody: {
              requests: [setValidation(current.sheetId, 1, rowCount,
                table.categoryCol, table.categoryCol + 1, built.rule)]
            }
          }));
          if (typeof invalidateValidationCache === 'function') {
            invalidateValidationCache(current.title, table.categoryCol);
          }
          await appendLog({
            user: req.user, action: 'thêm nhóm', sheet: current.title,
            table: table.key, detail: built.name
          });
        }
        return res.json({ success: true, added: built.added, category: built.name, options: built.options });
      } catch (err) {
        console.error('Add category error:', err);
        return res.status(500).json({ error: 'Không thêm được nhóm.', detail: err.message });
      }
    });

  app.CATEGORY_RATE_LIMIT = CATEGORY_RATE_LIMIT;
  app.resetCategoryRateLimit = () => categoryLimiter.reset();
};
