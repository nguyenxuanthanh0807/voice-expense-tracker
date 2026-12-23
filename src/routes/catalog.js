// =====================================================
// ROUTES / CATALOG — danh sách tab + bảng trong tab (CHỈ ĐỌC)
// =====================================================
const { getSheetsClient, getSpreadsheetMeta, readAllValues } = require('../sheets-client');
const { detectTables } = require('../tables');
const { isReadOnlySheet, isBackupSheet } = require('../sheet-tabs');
const { visibleSheets, findVisibleSheet } = require('../sheet-meta');
const { resolveSheetId, sortSheetsForPicker, monthKeyOfTitle } = require('../month-tab');
const { latestExpenseMonth } = require('../stats');
const { requireLogin } = require('../auth');

module.exports = function register(app) {
  app.get('/api/sheets', requireLogin, async (req, res) => {
    try {
      const meta = await getSpreadsheetMeta(getSheetsClient());
      // Tab đang ẩn trong Google Sheets + tab backup không hiện trong ô chọn
      const sheets = sortSheetsForPicker(visibleSheets(meta)
        .filter(s => !isBackupSheet(s.title))
        .map(s => ({
          sheetId: s.sheetId, title: s.title, index: s.index,
          readOnly: isReadOnlySheet(s.title),
          month: monthKeyOfTitle(s.title)
        })));
      res.json({ sheets, defaultSheetId: resolveSheetId(null, meta) });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/tables', requireLogin, async (req, res) => {
    try {
      const sheets = getSheetsClient();
      const meta = await getSpreadsheetMeta(sheets);
      const current = findVisibleSheet(meta, resolveSheetId(req.query.sheetId, meta));
      if (!current) {
        return res.status(400).json({ error: 'Không tìm thấy tab dữ liệu. Tải lại trang rồi chọn lại tab.' });
      }
      const rows = await readAllValues(sheets, current.title);
      const readOnly = isReadOnlySheet(current.title);
      const tables = readOnly ? [] : detectTables(rows, current.tables || []);
      res.json({
        sheetTitle: current.title, readOnly, tables, skipped: tables.skipped || [],
        latestMonth: latestExpenseMonth(rows, tables)
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
};
