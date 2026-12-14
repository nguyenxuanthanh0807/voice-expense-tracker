// =====================================================
// USERS — tab "Người Dùng": danh sách ai được dùng app
// =====================================================

const { SPREADSHEET_ID, OWNER_EMAILS, USERS_SHEET } = require('./config');
const { normalizeCell } = require('./tables');
const { getSpreadsheetMeta, invalidateMetaCache } = require('./sheets-client');

const USERS_CACHE_MS = 60 * 1000;
const USERS_HEADERS = ['Email', 'Tên', 'Vai trò', 'Trạng thái', 'Ghi chú'];

function normalizeEmail(v) {
  return String(v == null ? '' : v).toLowerCase().trim();
}

/** Trạng thái "hoạt động" (trống = hoạt động) */
function isActiveStatus(status) {
  const s = normalizeCell(status);
  if (!s) return true;
  return !/(tạm dừng|tam dung|khoá|khoa|ngừng|ngung|inactive|disabled|off)/.test(s);
}

/** Tìm user trong danh sách; OWNER_EMAIL luôn có quyền owner */
function findUser(users, email) {
  const e = normalizeEmail(email);
  if (!e) return null;
  if (OWNER_EMAILS.includes(e)) {
    const found = (users || []).find(u => u.email === e);
    return { email: e, name: found && found.name ? found.name : 'Admin', role: 'owner', active: true };
  }
  const u = (users || []).find(x => x.email === e);
  if (!u) return null;
  return { email: u.email, name: u.name, role: u.role || 'editor', active: isActiveStatus(u.status) };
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
    range: `'${USERS_SHEET}'!A1:E1`,
    valueInputOption: 'RAW',
    requestBody: { values: [USERS_HEADERS] }
  });
  if (OWNER_EMAILS.length > 0) {
    await sheets.spreadsheets.values.append({
      spreadsheetId: SPREADSHEET_ID,
      range: `'${USERS_SHEET}'!A:E`,
      valueInputOption: 'RAW',
      requestBody: { values: OWNER_EMAILS.map(e => [e, 'Admin', 'owner', 'hoạt động', 'tự tạo']) }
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
      range: `'${found.title}'!A2:E`
    });
    list = (res.data.values || []).map(r => ({
      email: normalizeEmail((r || [])[0]),
      name: String((r || [])[1] || '').trim(),
      role: normalizeCell((r || [])[2]) || 'editor',
      status: normalizeCell((r || [])[3]) || 'hoạt động',
      note: String((r || [])[4] || '').trim()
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
  USERS_HEADERS, normalizeEmail, isActiveStatus, findUser,
  ensureUsersSheet, getUsers, invalidateUsersCache
};
