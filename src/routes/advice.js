// =====================================================
// ROUTES / ADVICE — gợi ý chi tiêu (CHỈ ĐỌC)
//
// GET /api/advice?sheetId&tableKey&month
//   - Luôn trả gợi ý rule (src/insights.js)
//   - Nếu bật AI (env) thì kèm nhận xét LLM; lỗi AI không làm hỏng route
// =====================================================

const { SHEET_GID } = require('../config');
const {
  getSheetsClient, getSpreadsheetMeta, readAllValues
} = require('../sheets-client');
const { detectTables, isReadOnlySheet } = require('../tables');
const { isValidMonth, currentMonthVN, shiftMonth } = require('../stats');
const { pickExpenseScope, summarizeMonthScope } = require('../stats-scope');
const { getTodayVN } = require('../time');
const { buildInsights } = require('../insights');
const { isAiEnabled, generateAdvice } = require('../ai-advice');
const { createLimiter, rateLimit } = require('../rate-limit');
const { requireLogin } = require('../auth');
const { visibleGid, findVisibleSheet } = require('../sheet-meta');

const ADVICE_RATE_LIMIT = 20;                 // 20 lần/giờ/người
const ADVICE_RATE_WINDOW_MS = 60 * 60 * 1000;
const AI_CACHE_MS = 30 * 60 * 1000;
const AI_CACHE_MAX = 200;

const adviceLimiter = createLimiter({
  limit: ADVICE_RATE_LIMIT,
  windowMs: ADVICE_RATE_WINDOW_MS
});

// Cache nhận xét AI theo (tab|bảng|tháng|tổng|số khoản) để không gọi lặp.
const aiCache = new Map();

function cachedAi(key) {
  const item = aiCache.get(key);
  if (!item) return null;
  if (Date.now() - item.at > AI_CACHE_MS) {
    aiCache.delete(key);
    return null;
  }
  return item.text;
}

function saveAi(key, text) {
  if (!text) return;
  if (aiCache.size >= AI_CACHE_MAX) aiCache.clear();
  aiCache.set(key, { text, at: Date.now() });
}

module.exports = function register(app) {
  app.get('/api/advice', requireLogin,
    rateLimit(adviceLimiter,
      req => (req.user && req.user.email) || 'unknown',
      `Bạn xem gợi ý quá nhiều (tối đa ${ADVICE_RATE_LIMIT} lần/giờ). Thử lại sau ít phút.`),
    async (req, res) => {
      try {
        const sheets = getSheetsClient();
        const meta = await getSpreadsheetMeta(sheets);
        const rawGid = Number(req.query.sheetId) > 0 ? Number(req.query.sheetId) : SHEET_GID;
        const current = findVisibleSheet(meta, visibleGid(rawGid, meta));
        if (!current) {
          return res.status(400).json({
            error: 'Không tìm thấy tab dữ liệu. Tải lại trang rồi chọn lại tab.'
          });
        }
        if (isReadOnlySheet(current.title)) {
          return res.status(400).json({ error: 'Tab này chỉ đọc, không có số liệu chi tiêu.' });
        }

        const rows = await readAllValues(sheets, current.title);
        const tables = detectTables(rows, current.tables || []);
        if (tables.length === 0) {
          return res.status(400).json({ error: 'Không tìm thấy bảng nào trong sheet này' });
        }

        const scope = pickExpenseScope(tables, req.query.tableKey);
        if (scope.tables.length === 0) {
          return res.status(400).json({ error: 'Không tìm thấy bảng chi phí nào trong sheet này' });
        }

        const month = isValidMonth(req.query.month) ? String(req.query.month) : currentMonthVN();
        const summary = summarizeMonthScope(rows, scope, month);
        const prevMonth = shiftMonth(month, -1);
        const prev = prevMonth ? summarizeMonthScope(rows, scope, prevMonth) : null;
        const withPrev = {
          ...summary,
          previous: prev
            ? { month: prev.month, monthLabel: prev.monthLabel, total: prev.total, count: prev.count }
            : null
        };

        const insights = buildInsights(withPrev, {
          todayVN: getTodayVN(),
          nowMonth: currentMonthVN()
        });

        let text = null;
        let aiError = null;
        if (isAiEnabled()) {
          const key = `${gid}|${scope.key}|${month}|${summary.total}|${summary.count}`;
          text = cachedAi(key);
          if (!text) {
            try {
              text = await generateAdvice(withPrev, insights);
              saveAi(key, text);
            } catch (err) {
              aiError = 'Không tạo được nhận xét AI.';
              console.warn('AI advice error:', err.message);
            }
          }
        }

        res.json({
          month: summary.month,
          monthLabel: summary.monthLabel,
          tableKey: scope.key,
          label: scope.label,
          insights,
          ai: { enabled: isAiEnabled(), text, error: aiError }
        });
      } catch (err) {
        console.error('Advice error:', err.message);
        res.status(500).json({ error: 'Không tải được gợi ý.' });
      }
    });

  // Dùng cho test / giám sát
  app.ADVICE_RATE_LIMIT = ADVICE_RATE_LIMIT;
  app.resetAdviceRateLimit = () => adviceLimiter.reset();
};
