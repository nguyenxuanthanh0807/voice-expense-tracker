// =====================================================
// ROUTES / HEALTH — kiểm tra nhanh app + kết nối Sheet (CHỈ ĐỌC)
//
// Dùng cho uptime monitor và kiểm tra sau deploy:
//   GET /api/health → 200 khi đọc được Sheet, 503 khi không.
//
// Không trả email service account, spreadsheet id hay token.
// Cache 60 giây để monitor gọi mỗi phút không tốn quota Google.
// =====================================================
const { APP_VERSION } = require('../config');
const { getSheetsClient, getSpreadsheetMeta } = require('../sheets-client');
const { getTimestampVN, getTodayVN } = require('../time');
const { resolveMonthTab, parseMonthTab, billingMonthOfDate } = require('../month-tab');
const { authRequired } = require('../auth');
const { STT_ENABLED } = require('../stt');
const { isAiEnabled } = require('../ai-advice');

const HEALTH_CACHE_MS = 60 * 1000;
let cache = { at: 0, body: null };

function monthTabStatus(meta) {
  const todayVN = getTodayVN();
  const today = billingMonthOfDate(todayVN);
  const tab = resolveMonthTab(meta, { todayVN });
  const p = tab ? parseMonthTab(tab.title) : null;
  const ok = !!(p && today && p.month === today.month &&
    (p.year == null || p.year === today.year));
  return {
    ok,
    expected: today ? `${today.year}-${String(today.month).padStart(2, '0')}` : null
  };
}

async function checkSheet() {
  try {
    const meta = await getSpreadsheetMeta(getSheetsClient());
    return {
      reachable: true,
      tabs: Array.isArray(meta) ? meta.length : 0,
      monthTab: monthTabStatus(meta)
    };
  } catch (e) {
    return { reachable: false, monthTab: { ok: false, expected: null } };
  }
}

module.exports = function register(app) {
  app.get('/api/health', async (req, res) => {
    const now = Date.now();
    if (cache.body && now - cache.at < HEALTH_CACHE_MS) {
      return res.status(cache.body.ok ? 200 : 503).json({ ...cache.body, cached: true });
    }

    const sheet = await checkSheet();
    const body = {
      ok: sheet.reachable,
      version: APP_VERSION,
      timeVN: getTimestampVN(),
      uptimeSec: Math.round(process.uptime()),
      sheet,
      features: { auth: authRequired(), stt: STT_ENABLED, ai: isAiEnabled() }
    };
    cache = { at: now, body };
    res.status(body.ok ? 200 : 503).json(body);
  });

  // Dùng cho test: bỏ cache để lần gọi sau đọc lại Sheet
  app.resetHealthCache = () => { cache = { at: 0, body: null }; };
};
