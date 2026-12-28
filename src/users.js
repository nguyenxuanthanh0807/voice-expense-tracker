// =====================================================
// USERS — tab "Người Dùng": danh sách ai được dùng app
// =====================================================

const { SPREADSHEET_ID, OWNER_EMAILS, USERS_SHEET } = require('./config');
const { normalizeCell } = require('./tables');
const { getSpreadsheetMeta, invalidateMetaCache } = require('./sheets-client');

const USERS_CACHE_MS = 60 * 1000;
const USERS_HEADERS = ['Email', 'Tên', 'Vai trò', 'Trạng thái', 'Ghi chú', 'Sổ được xem'];

function normalizeEmail(v) {
  return String(v == null ? '' : v).toLowerCase().trim();
}

/**
 * Cột F "Sổ được xem": danh sách gid cách nhau dấu phẩy.
 *  - trống  → null (xem tất cả sổ, giữ tương thích user cũ)
 *  - "-"    → [] (không xem sổ nào — sau khi thu hồi hết)
 *  - còn lại → mảng gid số
 */
function parseAllowedGids(raw) {
  const s = String(raw == null ? '' : raw).trim();
  if (!s) return null;
  if (s === '-') return [];
  const out = [];
  s.split(/[,;\s]+/).forEach(part => {
    const n = Number(part);
    if (Number.isInteger(n) && n > 0 && !out.includes(n)) out.push(n);
  });
  return out;
}

function formatAllowedGids(gids) {
  if (gids == null) return '';
  const list = (Array.isArray(gids) ? gids : [])
    .map(Number).filter(n => Number.isInteger(n) && n > 0);
  const uniq = Array.from(new Set(list));
  return uniq.length ? uniq.join(',') : '-';
}

/** Trạng thái "hoạt động" (trống = hoạt động) */
function isActiveStatus(status) {
  const s = normalizeCell(status);
  if (!s) return true;
  return !/(tạm dừng|tam dung|khoá|khoa|ngừng|ngung|inactive|disabled|off)/.test(s);
}

/**
 * Dòng người dùng có email nhưng thiếu Vai trò / Trạng thái (app sẽ mặc định
 * editor + hoạt động → xem được tất cả sổ). Trả danh sách dòng (1-based, tính từ A2).
 */
function findIncompleteUserRows(rows) {
  const out = [];
  (Array.isArray(rows) ? rows : []).forEach((r, i) => {
    const row = r || [];
    const email = normalizeEmail(row[0]);
    if (!email) return;
    const role = normalizeCell(row[2]);
    const status = normalizeCell(row[3]);
    if (!role || !status) {
      out.push({ row: i + 2, missingRole: !role, missingStatus: !status });
    }
  });
  return out;
}

/** Tìm user trong danh sách; OWNER_EMAIL luôn có quyền owner */
function findUser(users, email) {
  const e = normalizeEmail(email);
  if (!e) return null;
  if (OWNER_EMAILS.includes(e)) {
    const found = (users || []).find(u => u.email === e);
    return {
      email: e, name: found && found.name ? found.name : 'Admin',
      role: 'owner', active: true, allowedGids: null
    };
  }
  const u = (users || []).find(x => x.email === e);
  if (!u) return null;
  return {
    email: u.email, name: u.name, role: u.role || 'editor',
    active: isActiveStatus(u.status),
    allowedGids: u.allowedGids === undefined ? null : u.allowedGids,
    row: u.row
  };
}

async function ensureUsersSheet(sheets) {
  const meta = await getSpreadsheetMeta(sheets);
  const found = meta.find(m => normalizeCell(m.title) === normalizeCell(USERS_SHEET));
  if (found) return found.title;

  await sheets.spreadsheets.batchUpdate({
    spreadsheetId: SPREADSHEET_ID,
    requestBody: { requests: [{ addSheet: { properties: { title: USERS_SHEET } } }] }
  });
  invalidateMetaCache();
  await sheets.spreadsheets.values.update({
    spreadsheetId: SPREADSHEET_ID,
    range: `'${USERS_SHEET}'!A1:F1`,
    valueInputOption: 'RAW',
    requestBody: { values: [USERS_HEADERS] }
  });
  if (OWNER_EMAILS.length > 0) {
    await sheets.spreadsheets.values.append({
      spreadsheetId: SPREADSHEET_ID,
      range: `'${USERS_SHEET}'!A:F`,
      valueInputOption: 'RAW',
      requestBody: { values: OWNER_EMAILS.map(e => [e, 'Admin', 'owner', 'hoạt động', 'tự tạo', '']) }
    });
  }
  // Danh sách vừa đổi → lần đọc sau thấy owner mới
  invalidateUsersCache();
  return USERS_SHEET;
}

// ok = đã từng đọc thành công (kể cả danh sách rỗng). Dùng để phân biệt
// "tab không có ai" với "gọi Google bị lỗi tạm thời".
let _usersCache = { at: 0, list: null, ok: false };

async function getUsers(sheets, opts = {}) {
  if (!opts.fresh && _usersCache.ok && Date.now() - _usersCache.at < USERS_CACHE_MS) {
    return _usersCache.list;
  }

  let list = [];
  try {
    // CHỈ ĐỌC: không tạo tab từ thao tác đọc (getUsers chạy ở mọi request đã đăng nhập).
    // Tab thiếu → coi như chưa có ai dùng (chỉ email trong OWNER_EMAIL còn quyền).
    const meta = await getSpreadsheetMeta(sheets);
    const found = meta.find(m => normalizeCell(m.title) === normalizeCell(USERS_SHEET));
    if (!found) {
      _usersCache = { at: Date.now(), list, ok: true };
      return list;
    }

    const res = await sheets.spreadsheets.values.get({
      spreadsheetId: SPREADSHEET_ID,
      range: `'${found.title}'!A2:F`
    });
    list = (res.data.values || []).map((r, i) => ({
      email: normalizeEmail((r || [])[0]),
      name: String((r || [])[1] || '').trim(),
      role: normalizeCell((r || [])[2]) || 'editor',
      status: normalizeCell((r || [])[3]) || 'hoạt động',
      note: String((r || [])[4] || '').trim(),
      allowedGids: parseAllowedGids((r || [])[5]),
      row: i + 2
    })).filter(u => u.email);
  } catch (e) {
    console.warn('Không đọc được tab Người Dùng:', e.message);
    // Lỗi mạng/quota tạm thời: giữ danh sách tốt gần nhất để không đăng xuất oan.
    // Chưa từng đọc được lần nào → throw để authContext giữ phiên hiện tại.
    if (_usersCache.ok) return _usersCache.list;
    throw e;
  }
  _usersCache = { at: Date.now(), list, ok: true };
  return list;
}

function invalidateUsersCache() {
  _usersCache = { at: 0, list: null, ok: false };
}

module.exports = {
  USERS_HEADERS, normalizeEmail, isActiveStatus, findUser, findIncompleteUserRows,
  parseAllowedGids, formatAllowedGids,
  ensureUsersSheet, getUsers, invalidateUsersCache
};
