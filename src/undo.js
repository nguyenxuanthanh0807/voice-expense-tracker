// =====================================================
// UNDO — token "Hoàn tác" ký HMAC, hết hạn 5 phút
// Không cần database: mọi thứ nằm trong token.
// =====================================================

const crypto = require('crypto');
const { SPREADSHEET_ID, requireEnv } = require('./config');

const UNDO_SECRET = requireEnv('UNDO_SECRET', 'chuỗi random dài') || `vet:${SPREADSHEET_ID}`;
const UNDO_TTL_MS = 5 * 60 * 1000;

/** Vân tay của 1 dòng để chắc chắn xoá đúng dòng app vừa ghi */
function rowFingerprint(values) {
  return crypto.createHash('sha1')
    .update((values || []).map(v => String(v == null ? '' : v)).join('|'))
    .digest('base64url')
    .slice(0, 16);
}

function signUndo(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', UNDO_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

/** @returns {object|null} payload nếu token hợp lệ và chưa hết hạn */
function verifyUndo(token, now = Date.now()) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const expect = crypto.createHmac('sha256', UNDO_SECRET).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expect);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!p || typeof p.row !== 'number' || typeof p.gid !== 'number') return null;
    if (!p.exp || p.exp < now) return null;
    return p;
  } catch (e) {
    return null;
  }
}

module.exports = { UNDO_TTL_MS, rowFingerprint, signUndo, verifyUndo };
