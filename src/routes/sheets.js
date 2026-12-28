// =====================================================
// ROUTES / SHEETS — tạo tab mới từ mẫu (owner/admin)
//
// POST /api/sheets { template: 'travel'|'blank', name }
// Chỉ THÊM tab mới; không sửa/xoá tab cũ.
// =====================================================

const { SPREADSHEET_ID } = require('../config');
const { requireLogin, canManageSheets } = require('../auth');
const {
  getSheetsClient, getSpreadsheetMeta, invalidateMetaCache
} = require('../sheets-client');
const { parseMonthTab } = require('../month-tab');
const { isReadOnlySheet, isSystemSheet, isBackupSheet } = require('../sheet-tabs');
const { createSheetFromTemplate } = require('../sheet-create');
const { buildTemplate } = require('../sheet-templates');
const { appendLog } = require('../log');
const { withLock } = require('../lock');
const { createLimiter, rateLimit } = require('../rate-limit');

const SHEET_RATE_LIMIT = 5;                 // 5 sổ/10 phút/người
const SHEET_RATE_WINDOW_MS = 10 * 60 * 1000;
const sheetLimiter = createLimiter({
  limit: SHEET_RATE_LIMIT,
  windowMs: SHEET_RATE_WINDOW_MS
});

function requireSheetAdmin(req, res, next) {
  if (canManageSheets(req.user)) return next();
  return res.status(403).json({ error: 'Chỉ admin được tạo sổ mới.' });
}

module.exports = function register(app) {
  app.post('/api/sheets', requireLogin, requireSheetAdmin,
    rateLimit(sheetLimiter,
      req => (req.user && req.user.email) || 'unknown',
      `Bạn tạo sổ quá nhanh (tối đa ${SHEET_RATE_LIMIT} lần/10 phút). Thử lại sau.`),
    async (req, res) => {
      try {
        const body = req.body || {};
        const template = String(body.template || 'travel').trim();
        const built = buildTemplate(template, body.name);
        if (!built.ok) return res.status(400).json({ error: built.error });

        const sheets = getSheetsClient();
        const result = await withLock('sheets', () =>
          createSheetFromTemplate(sheets, { template, name: body.name }));

        await appendLog({
          user: req.user,
          action: 'tạo sổ',
          detail: result.dataTitle
        });

        return res.json({ success: true, ...result });
      } catch (err) {
        const msg = String(err.message || '');
        if (msg.includes('đã tồn tại')) {
          return res.status(409).json({ error: msg });
        }
        if (msg.includes('tab mẫu gốc')) {
          return res.status(500).json({ error: msg });
        }
        console.error('Create sheet error:', err);
        return res.status(500).json({
          error: 'Không tạo được sổ mới.', detail: msg
        });
      }
    });

  // Bật (unhide) tab tháng đang ẩn — chỉ owner/admin, chỉ tab đúng quy ước "THÁNG M-YYYY"
  app.post('/api/unhide-month', requireLogin, requireSheetAdmin,
    rateLimit(sheetLimiter,
      req => (req.user && req.user.email) || 'unknown',
      `Bạn thao tác quá nhanh (tối đa ${SHEET_RATE_LIMIT} lần/10 phút). Thử lại sau.`),
    async (req, res) => {
      try {
        const sheetId = Number(req.body && req.body.sheetId);
        if (!Number.isInteger(sheetId) || sheetId <= 0) {
          return res.status(400).json({ error: 'Thiếu sheetId.' });
        }
        const sheets = getSheetsClient();
        const meta = await getSpreadsheetMeta(sheets, { fresh: true });
        const sh = meta.find(m => Number(m.sheetId) === sheetId);
        if (!sh) return res.status(404).json({ error: 'Không tìm thấy tab.' });
        if (!sh.hidden) return res.status(400).json({ error: 'Tab này đang hiện rồi.' });
        if (!parseMonthTab(sh.title) || isReadOnlySheet(sh.title) ||
            isSystemSheet(sh.title) || isBackupSheet(sh.title)) {
          return res.status(400).json({
            error: 'Chỉ bật được tab tháng (dạng "THÁNG M-YYYY") đang ẩn.'
          });
        }
        await sheets.spreadsheets.batchUpdate({
          spreadsheetId: SPREADSHEET_ID,
          requestBody: {
            requests: [{
              updateSheetProperties: {
                properties: { sheetId, hidden: false },
                fields: 'hidden'
              }
            }]
          }
        });
        invalidateMetaCache();
        await appendLog({ user: req.user, action: 'bật tab tháng', detail: sh.title });
        return res.json({ success: true, sheetId, title: sh.title });
      } catch (err) {
        console.error('Unhide month error:', err);
        return res.status(500).json({
          error: 'Không bật được tab tháng.', detail: err.message
        });
      }
    });

  app.SHEET_RATE_LIMIT = SHEET_RATE_LIMIT;
  app.resetSheetRateLimit = () => sheetLimiter.reset();
};
