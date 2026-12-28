// =====================================================
// ROUTES / SHARE — chia sẻ 1 sổ (tab dữ liệu + tab tổng kết) cho 1 email
//
// Chỉ owner/admin. Ghi vào cột F "Sổ được xem" của tab "Người Dùng"
// (danh sách gid cách nhau dấu phẩy) → user đó chỉ thấy đúng sổ được chia sẻ.
// =====================================================
const { SPREADSHEET_ID, OWNER_EMAILS } = require('../config');
const { getSheetsClient, getSpreadsheetMeta } = require('../sheets-client');
const {
  USERS_SHEET, USERS_HEADERS, normalizeEmail, formatAllowedGids,
  getUsers, invalidateUsersCache, ensureUsersSheet
} = require('../users');
const { findSummaryMeta } = require('../travel-summary');
const { isReadOnlySheet, isSystemSheet, isBackupSheet, normalizeCell } = require('../tables');
const { resolveSheetAccess, accessErrorMessage } = require('../sheet-access');
const { requireLogin, canManageSheets } = require('../auth');
const { appendLog } = require('../log');
const { withLock } = require('../lock');
const { createLimiter, rateLimit } = require('../rate-limit');
const { apiErrorBody } = require('../http-error');

const SHARE_RATE_LIMIT = 20;              // 20 lần/phút/người
const SHARE_RATE_WINDOW_MS = 60 * 1000;
const shareLimiter = createLimiter({ limit: SHARE_RATE_LIMIT, windowMs: SHARE_RATE_WINDOW_MS });
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const quote = t => `'${String(t).replace(/'/g, "''")}'`;

function requireShareAdmin(req, res, next) {
  if (canManageSheets(req.user)) return next();
  return res.status(403).json({ error: 'Chỉ chủ sổ/quản trị viên được chia sẻ sổ.' });
}

/** Các gid thuộc 1 sổ: tab dữ liệu + tab TỔNG KẾT cùng tên (nếu có) */
function bookGids(meta, dataSheet) {
  const gids = [Number(dataSheet.sheetId)];
  const sum = findSummaryMeta(meta, dataSheet.title);
  if (sum && Number(sum.sheetId) !== gids[0]) gids.push(Number(sum.sheetId));
  return gids;
}

function bookSheets(meta, dataSheet) {
  return bookGids(meta, dataSheet).map(gid => {
    const s = (meta || []).find(m => Number(m.sheetId) === gid);
    return { sheetId: gid, title: s ? s.title : '', readOnly: s ? isReadOnlySheet(s.title) : false };
  });
}

function shareUrl(req, gid) {
  const proto = String(req.get('x-forwarded-proto') || req.protocol || 'https')
    .split(',')[0].trim();
  const host = req.get('host') || 'localhost';
  return `${proto}://${host}/dashboard?sheetId=${encodeURIComponent(gid)}`;
}

function isFullRole(u) {
  if (!u) return false;
  if (OWNER_EMAILS.includes(normalizeEmail(u.email))) return true;
  const role = String(u.role || '').toLowerCase();
  return role === 'owner' || role === 'admin';
}

function isShareableSheet(sheet) {
  if (!sheet) return false;
  if (isReadOnlySheet(sheet.title) || isSystemSheet(sheet.title) || isBackupSheet(sheet.title)) {
    return false;
  }
  return true;
}

async function usersSheetTitle(sheets, meta) {
  const found = (meta || []).find(m => normalizeCell(m.title) === normalizeCell(USERS_SHEET));
  return found ? found.title : ensureUsersSheet(sheets);
}

async function ensureAllowedHeader(sheets, title) {
  try {
    const cur = await sheets.spreadsheets.values.get({
      spreadsheetId: SPREADSHEET_ID,
      range: `${quote(title)}!F1`
    });
    const cell = ((cur.data.values || [[]])[0] || [])[0];
    if (String(cell == null ? '' : cell).trim() === '') {
      await sheets.spreadsheets.values.update({
        spreadsheetId: SPREADSHEET_ID,
        range: `${quote(title)}!F1`,
        valueInputOption: 'RAW',
        requestBody: { values: [[USERS_HEADERS[5]]] }
      });
    }
  } catch (e) {
    // thiếu header không chặn việc chia sẻ
  }
}

function sharedUsersFor(users, gids) {
  return (users || [])
    .filter(u => !isFullRole(u) && Array.isArray(u.allowedGids) &&
      u.allowedGids.some(g => gids.includes(Number(g))))
    .map(u => ({ email: u.email, name: u.name || '', status: u.status || '' }));
}

module.exports = function register(app) {
  app.get('/api/share', requireLogin, requireShareAdmin, async (req, res) => {
    try {
      const sheets = getSheetsClient();
      const meta = await getSpreadsheetMeta(sheets);
      const acc = resolveSheetAccess(req.user, req.query.sheetId, meta);
      const current = acc.sheet;
      if (!current) {
        return res.status(acc.forbidden ? 403 : 400).json({
          error: accessErrorMessage(acc, 'Không tìm thấy tab dữ liệu để chia sẻ.')
        });
      }
      if (!isShareableSheet(current)) {
        return res.status(400).json({ error: 'Chỉ chia sẻ được tab dữ liệu (không chia sẻ tab tổng kết/hệ thống).' });
      }
      const gids = bookGids(meta, current);
      const users = await getUsers(sheets);
      return res.json({
        success: true,
        sheetId: Number(current.sheetId),
        sheetTitle: current.title,
        sheets: bookSheets(meta, current),
        url: shareUrl(req, current.sheetId),
        users: sharedUsersFor(users, gids)
      });
    } catch (err) {
      console.error('[api]', req.id || '-', 'share-info', err && err.message);
      return res.status(500).json(apiErrorBody(req, 'Không đọc được thông tin chia sẻ.', err));
    }
  });

  app.post('/api/share', requireLogin, requireShareAdmin,
    rateLimit(shareLimiter, req => (req.user && req.user.email) || 'unknown',
      'Bạn thao tác chia sẻ quá nhanh, chờ chút rồi thử lại.'),
    async (req, res) => {
      try {
        const body = req.body || {};
        const email = normalizeEmail(body.email);
        if (!EMAIL_RE.test(email)) {
          return res.status(400).json({ error: 'Email không hợp lệ.' });
        }
        const name = String(body.name == null ? '' : body.name).trim().slice(0, 80);
        const sheets = getSheetsClient();
        const meta = await getSpreadsheetMeta(sheets);
        const acc = resolveSheetAccess(req.user, body.sheetId, meta);
        const current = acc.sheet;
        if (!current) {
          return res.status(acc.forbidden ? 403 : 400).json({
            error: accessErrorMessage(acc, 'Không tìm thấy tab dữ liệu để chia sẻ.')
          });
        }
        if (!isShareableSheet(current)) {
          return res.status(400).json({ error: 'Chỉ chia sẻ được tab dữ liệu (không chia sẻ tab tổng kết/hệ thống).' });
        }
        const gids = bookGids(meta, current);

        const out = await withLock('users-share', async () => {
          const users = await getUsers(sheets, { fresh: true });
          const existing = users.find(u => u.email === email);
          if (isFullRole(existing) || OWNER_EMAILS.includes(email)) {
            return { created: false, alreadyFull: true };
          }
          if (existing && existing.allowedGids == null) {
            return { created: false, alreadyAll: true };
          }
          const title = await usersSheetTitle(sheets, meta);
          await ensureAllowedHeader(sheets, title);
          if (existing) {
            const merged = Array.from(new Set([...existing.allowedGids, ...gids]));
            if (merged.length === existing.allowedGids.length) {
              return { created: false, unchanged: true };
            }
            await sheets.spreadsheets.values.update({
              spreadsheetId: SPREADSHEET_ID,
              range: `${quote(title)}!F${existing.row}`,
              valueInputOption: 'RAW',
              requestBody: { values: [[formatAllowedGids(merged)]] }
            });
            return { created: false, updated: true };
          }
          await sheets.spreadsheets.values.append({
            spreadsheetId: SPREADSHEET_ID,
            range: `${quote(title)}!A:F`,
            valueInputOption: 'RAW',
            requestBody: {
              values: [[
                email, name || 'Bạn được chia sẻ', 'member', 'hoạt động',
                `chia sẻ ${current.title}`, formatAllowedGids(gids)
              ]]
            }
          });
          return { created: true };
        });

        if (out.created || out.updated) {
          invalidateUsersCache();
          await appendLog({
            user: req.user, action: 'chia sẻ', sheet: current.title,
            detail: `chia sẻ sổ cho ${email}`
          });
        }
        const message = out.alreadyFull
          ? 'Email này đã có toàn quyền (owner/admin) — chỉ cần gửi link.'
          : out.alreadyAll
            ? 'Tài khoản này đang xem được tất cả sổ (cột "Sổ được xem" để trống) — chỉ cần gửi link.'
            : out.created
              ? 'Đã thêm vào tab Người Dùng và tạo link chia sẻ.'
              : out.updated
                ? 'Đã cấp quyền sổ này cho tài khoản.'
                : 'Tài khoản đã được chia sẻ sổ này từ trước.';
        return res.json({
          success: true, ...out, email, message,
          sheetId: Number(current.sheetId),
          sheetTitle: current.title,
          sheets: bookSheets(meta, current),
          url: shareUrl(req, current.sheetId)
        });
      } catch (err) {
        console.error('[api]', req.id || '-', 'share', err && err.message);
        return res.status(500).json(apiErrorBody(req, 'Không chia sẻ được sổ này.', err));
      }
    });

  app.post('/api/unshare', requireLogin, requireShareAdmin,
    rateLimit(shareLimiter, req => (req.user && req.user.email) || 'unknown',
      'Bạn thao tác chia sẻ quá nhanh, chờ chút rồi thử lại.'),
    async (req, res) => {
      try {
        const body = req.body || {};
        const email = normalizeEmail(body.email);
        if (!EMAIL_RE.test(email)) {
          return res.status(400).json({ error: 'Email không hợp lệ.' });
        }
        const sheets = getSheetsClient();
        const meta = await getSpreadsheetMeta(sheets);
        const acc = resolveSheetAccess(req.user, body.sheetId, meta);
        const current = acc.sheet;
        if (!current) {
          return res.status(acc.forbidden ? 403 : 400).json({
            error: accessErrorMessage(acc, 'Không tìm thấy tab dữ liệu để thu hồi chia sẻ.')
          });
        }
        const gids = bookGids(meta, current);

        const out = await withLock('users-share', async () => {
          const users = await getUsers(sheets, { fresh: true });
          const existing = users.find(u => u.email === email);
          if (!existing) return { status: 404, error: 'Không tìm thấy tài khoản trong tab Người Dùng.' };
          if (isFullRole(existing)) {
            return { status: 400, error: 'Tài khoản owner/admin luôn xem được mọi sổ, không thu hồi lẻ được.' };
          }
          if (existing.allowedGids == null) {
            return {
              status: 400,
              error: 'Tài khoản này đang xem tất cả sổ (cột "Sổ được xem" để trống) — sửa trực tiếp trong tab Người Dùng nếu muốn giới hạn.'
            };
          }
          const remaining = existing.allowedGids.filter(g => !gids.includes(Number(g)));
          if (remaining.length === existing.allowedGids.length) {
            return { status: 200, unchanged: true, remaining: existing.allowedGids.length };
          }
          const title = await usersSheetTitle(sheets, meta);
          await ensureAllowedHeader(sheets, title);
          await sheets.spreadsheets.values.update({
            spreadsheetId: SPREADSHEET_ID,
            range: `${quote(title)}!F${existing.row}`,
            valueInputOption: 'RAW',
            requestBody: { values: [[formatAllowedGids(remaining)]] }
          });
          return { status: 200, remaining: remaining.length };
        });
        if (out.status !== 200) return res.status(out.status).json({ error: out.error });
        if (!out.unchanged) {
          invalidateUsersCache();
          await appendLog({
            user: req.user, action: 'thu hồi chia sẻ', sheet: current.title,
            detail: `thu hồi sổ của ${email}`
          });
        }
        return res.json({ success: true, email, unchanged: !!out.unchanged, remaining: out.remaining });
      } catch (err) {
        console.error('[api]', req.id || '-', 'unshare', err && err.message);
        return res.status(500).json(apiErrorBody(req, 'Không thu hồi được chia sẻ.', err));
      }
    });

  app.SHARE_RATE_LIMIT = SHARE_RATE_LIMIT;
  app.resetShareRateLimit = () => shareLimiter.reset();
};
