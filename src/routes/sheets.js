// =====================================================
// ROUTES / SHEETS — tạo tab mới từ mẫu (owner/admin)
//
// POST /api/sheets { template: 'travel'|'blank', name }
// Chỉ THÊM tab mới; không sửa/xoá tab cũ.
// =====================================================

const { requireLogin, canManageSheets } = require('../auth');
const { getSheetsClient } = require('../sheets-client');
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

  app.SHEET_RATE_LIMIT = SHEET_RATE_LIMIT;
  app.resetSheetRateLimit = () => sheetLimiter.reset();
};
