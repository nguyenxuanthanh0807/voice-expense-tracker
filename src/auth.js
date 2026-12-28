// =====================================================
// AUTH — đăng nhập Google, session cookie (ký HMAC), phân quyền
//
// Session không cần database: mọi thứ nằm trong cookie đã ký.
// Mỗi request đọc lại tab "Người Dùng" (cache 60s) để "tạm dừng" có hiệu lực ngay.
// =====================================================

const crypto = require('crypto');
const { OAuth2Client } = require('google-auth-library');

const { requireEnv, SPREADSHEET_ID } = require('./config');
const { getSheetsClient } = require('./sheets-client');
const { getUsers, findUser } = require('./users');
const { isHttps } = require('./security');

const GOOGLE_CLIENT_ID = requireEnv('GOOGLE_CLIENT_ID', 'đăng nhập Google');
const SESSION_COOKIE = 'vet_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;   // 30 ngày
const SESSION_SECRET = requireEnv('SESSION_SECRET', 'chuỗi random dài') || `vet-session:${SPREADSHEET_ID}`;

// --- Session cookie (ký HMAC, không cần database) ---
function signSession(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifySession(token, now = Date.now()) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  const expect = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  const a = Buffer.from(sig || '');
  const b = Buffer.from(expect);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!payload || !payload.email || !payload.exp || payload.exp < now) return null;
    return payload;
  } catch (e) {
    return null;
  }
}

function parseCookies(header) {
  const out = {};
  String(header || '').split(';').forEach(part => {
    const i = part.indexOf('=');
    if (i < 0) return;
    const k = part.slice(0, i).trim();
    if (!k) return;
    const raw = part.slice(i + 1).trim();
    let v = raw;
    try {
      v = decodeURIComponent(raw);
    } catch (e) {
      // Cookie hỏng (vd "%") → giữ nguyên, không làm chết request
    }
    out[k] = v;
  });
  return out;
}

function setSessionCookie(req, res, payload) {
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(signSession(payload))}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`
  ];
  if (isHttps(req)) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req, res) {
  const parts = [`${SESSION_COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (isHttps(req)) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

// --- Xác thực Google ID token ---
let _oauthClient = null;

function getOAuthClient() {
  if (!_oauthClient) _oauthClient = new OAuth2Client(GOOGLE_CLIENT_ID);
  return _oauthClient;
}

async function verifyGoogleCredential(credential) {
  if (!GOOGLE_CLIENT_ID) throw new Error('Chưa cấu hình GOOGLE_CLIENT_ID');
  const ticket = await getOAuthClient().verifyIdToken({
    idToken: credential,
    audience: GOOGLE_CLIENT_ID
  });
  const p = ticket.getPayload();
  if (!p || !p.email || !p.email_verified) throw new Error('Tài khoản Google chưa xác minh email');
  return p;
}

// --- Middleware: đọc session + kiểm tra lại quyền mỗi request ---
async function authContext(req, res, next) {
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  req.user = verifySession(token);

  // Kiểm tra lại danh sách mỗi request (cache 60s) → "tạm dừng" có hiệu lực ngay
  if (req.user && authRequired()) {
    try {
      const users = await getUsers(getSheetsClient());
      const u = findUser(users, req.user.email);
      if (!u || !u.active) {
        clearSessionCookie(req, res);
        req.user = null;
      } else {
        req.user = {
          ...req.user,
          name: u.name || req.user.name,
          role: u.role,
          allowedGids: u.allowedGids
        };
      }
    } catch (e) {
      // không đọc được danh sách → giữ phiên hiện tại
    }
  }
  next();
}

// Chưa cấu hình GOOGLE_CLIENT_ID → chạy như cũ (mở công khai), hiện cảnh báo trên UI
function authRequired() {
  return !!GOOGLE_CLIENT_ID;
}

function requireLogin(req, res, next) {
  if (!authRequired() || req.user) return next();
  if (req.path.startsWith('/api/')) {
    return res.status(401).json({ error: 'Chưa đăng nhập. Hãy đăng nhập bằng Google.' });
  }
  return res.redirect('/?error=login');
}

/** owner/admin được sửa mục tiêu; GOALS_EDIT_OPEN=true để mở cho test */
function canEditGoals(user) {
  const open = String(process.env.GOALS_EDIT_OPEN || '').toLowerCase() === 'true';
  if (open || !authRequired()) return true;
  return !!user && (user.role === 'owner' || user.role === 'admin');
}

/** owner/admin được tạo sổ/tab mới trong file Sheet */
function canManageSheets(user) {
  if (!authRequired()) return true;
  return !!user && (user.role === 'owner' || user.role === 'admin');
}

module.exports = {
  GOOGLE_CLIENT_ID, SESSION_COOKIE, SESSION_TTL_MS,
  signSession, verifySession, parseCookies,
  setSessionCookie, clearSessionCookie,
  verifyGoogleCredential,
  authContext, authRequired, requireLogin, canEditGoals, canManageSheets
};
