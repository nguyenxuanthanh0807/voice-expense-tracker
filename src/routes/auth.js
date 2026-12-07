// =====================================================
// ROUTES / AUTH — đăng nhập / đăng xuất Google
// =====================================================
const { SESSION_TTL_MS, verifyGoogleCredential, setSessionCookie, clearSessionCookie, authRequired } = require('../auth');
const { getUsers, findUser } = require('../users');
const { appendLog } = require('../log');
const { getSheetsClient } = require('../sheets-client');
const { createLimiter, clientIp, rateLimit } = require('../rate-limit');

// Giới hạn thử đăng nhập: 20 lần/15 phút/IP (in-memory, best-effort)
const AUTH_RATE_LIMIT = 20;
const AUTH_RATE_WINDOW_MS = 15 * 60 * 1000;
const authLimiter = createLimiter({
  limit: AUTH_RATE_LIMIT,
  windowMs: AUTH_RATE_WINDOW_MS
});

module.exports = function register(app) {
app.post('/api/auth/google', rateLimit(authLimiter, clientIp,
  'Bạn thử đăng nhập quá nhiều lần. Chờ ít phút rồi thử lại.'), async (req, res) => {
  try {
    if (!authRequired()) {
      return res.status(500).json({ error: 'Server chưa cấu hình GOOGLE_CLIENT_ID.' });
    }
    const credential = req.body && req.body.credential;
    if (!credential) return res.status(400).json({ error: 'Thiếu credential.' });

    const payload = await verifyGoogleCredential(credential);
    const sheets = getSheetsClient();
    const users = await getUsers(sheets);
    const user = findUser(users, payload.email);

    if (!user) {
      await appendLog({ user: { email: payload.email, name: payload.name }, action: 'từ chối', detail: 'email không có trong danh sách' });
      return res.status(403).json({ error: 'Email này không có quyền dùng app.' });
    }
    if (!user.active) {
      await appendLog({ user, action: 'từ chối', detail: 'tài khoản đang tạm dừng' });
      return res.status(403).json({ error: 'Tài khoản đang tạm dừng.' });
    }

    setSessionCookie(req, res, {
      email: user.email,
      name: user.name || payload.name || '',
      picture: payload.picture || '',
      role: user.role,
      exp: Date.now() + SESSION_TTL_MS
    });
    await appendLog({ user, action: 'đăng nhập' });

    res.json({
      success: true,
      user: { email: user.email, name: user.name || payload.name || '', picture: payload.picture || '', role: user.role }
    });
  } catch (err) {
    console.error('Login error:', err.message);
    res.status(401).json({ error: 'Đăng nhập thất bại: ' + err.message });
  }
});

app.post('/api/auth/logout', (req, res) => {
  if (req.user) appendLog({ user: req.user, action: 'đăng xuất' });
  clearSessionCookie(req, res);
  res.json({ success: true });
});

app.get('/api/auth/me', (req, res) => {
  res.json({
    authRequired: authRequired(),
    user: req.user
      ? { email: req.user.email, name: req.user.name, picture: req.user.picture, role: req.user.role }
      : null
  });
});

// Dùng cho test / giám sát
app.AUTH_RATE_LIMIT = AUTH_RATE_LIMIT;
app.resetAuthRateLimit = () => authLimiter.reset();
};
