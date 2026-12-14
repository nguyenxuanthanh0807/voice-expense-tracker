// =====================================================
// ROUTES / GOALS — lưu & xoá mục tiêu (chưa khóa quyền để test)
//
// POST /api/goals  { action: 'save'|'delete', ... }
// Chỉ đọc/ghi tab MỤC TIÊU; không đụng bảng chi tiêu.
// =====================================================

const { SHEET_GID } = require('../config');
const { requireLogin, canEditGoals } = require('../auth');
const { getSheetsClient, getSpreadsheetMeta } = require('../sheets-client');
const { visibleGid, HIDDEN_SHEET_GID } = require('../sheet-meta');
const { validateGoalInput } = require('../goals');
const { saveGoal, deleteGoal, copyGoalsFromMonth } = require('../goals-store');
const { defaultSheetId } = require('../month-tab');
const { isValidMonth, shiftMonth } = require('../stats');
const { appendLog } = require('../log');
const { withLock } = require('../lock');
const { createLimiter, rateLimit } = require('../rate-limit');

const GOAL_RATE_LIMIT = 30;                 // 30 lần sửa/giờ/người
const GOAL_RATE_WINDOW_MS = 60 * 60 * 1000;
const goalLimiter = createLimiter({
  limit: GOAL_RATE_LIMIT,
  windowMs: GOAL_RATE_WINDOW_MS
});

function requireGoalEdit(req, res, next) {
  if (canEditGoals(req.user)) return next();
  return res.status(403).json({ error: 'Chỉ admin được sửa mục tiêu.' });
}

module.exports = function register(app) {
  app.post('/api/goals', requireLogin, requireGoalEdit,
    rateLimit(goalLimiter,
      req => (req.user && req.user.email) || 'unknown',
      `Bạn sửa mục tiêu quá nhiều (tối đa ${GOAL_RATE_LIMIT} lần/giờ). Thử lại sau ít phút.`),
    async (req, res) => {
      try {
        const body = req.body || {};
        const action = String(body.action || 'save').trim();
        const sheets = getSheetsClient();
        const email = (req.user && req.user.email) || '';
        const meta = await getSpreadsheetMeta(sheets);
        const requestedGid = Number(body.sheetId) > 0 ? Number(body.sheetId) : null;
        const gid = requestedGid ? visibleGid(requestedGid, meta) : (defaultSheetId(meta) || SHEET_GID);
        if (gid === HIDDEN_SHEET_GID) {
          return res.status(400).json({
            error: 'Tab này đang bị ẩn trong Google Sheets — hiện lại tab rồi thử lại.'
          });
        }

        if (action === 'delete') {
          const id = String(body.id || '').trim();
          if (!id) return res.status(400).json({ error: 'Thiếu ID mục tiêu.' });

          const ok = await withLock('goals', () => deleteGoal(sheets, id));
          if (!ok) return res.status(404).json({ error: 'Không tìm thấy mục tiêu.' });

          await appendLog({ user: req.user, action: 'xoá mục tiêu', detail: id });
          return res.json({ success: true });
        }

        if (action === 'copy') {
          const month = String(body.month || '').trim();
          const fromMonth = String(body.fromMonth || '').trim() || shiftMonth(month, -1);
          if (!isValidMonth(month) || !isValidMonth(fromMonth)) {
            return res.status(400).json({ error: 'Tháng không hợp lệ (cần dạng YYYY-MM).' });
          }

          const result = await withLock('goals', () => copyGoalsFromMonth(sheets, {
            month, fromMonth, email, gid
          }));

          if (result.copied > 0) {
            await appendLog({
              user: req.user,
              action: 'copy mục tiêu',
              detail: `${fromMonth} -> ${month}: ${result.copied}`
            });
          }
          return res.json({ success: true, ...result });
        }

        if (action !== 'save') {
          return res.status(400).json({ error: 'Hành động không hợp lệ.' });
        }

        const checked = validateGoalInput(body);
        if (!checked.ok) return res.status(400).json({ error: checked.error });

        const id = await withLock('goals', () => saveGoal(sheets, {
          ...checked.value,
          id: String(body.id || '').trim()
        }, email, gid));

        await appendLog({
          user: req.user,
          action: 'lưu mục tiêu',
          detail: `${checked.value.type} ${checked.value.month} ` +
            `${checked.value.amount} ${checked.value.category || ''}`.trim()
        });

        return res.json({ success: true, id });
      } catch (err) {
        console.error('Goals error:', err.message);
        return res.status(500).json({ error: 'Không lưu được mục tiêu.', detail: err.message });
      }
    });

  // Dùng cho test / giám sát
  app.GOAL_RATE_LIMIT = GOAL_RATE_LIMIT;
  app.resetGoalRateLimit = () => goalLimiter.reset();
};
