// =====================================================
// SHEET-ACCESS — phân quyền xem/ghi theo từng sổ (hàm thuần)
//
// owner/admin (và user cũ chưa có cột F "Sổ được xem") xem tất cả sổ đang hiện.
// member/editor có allowedGids = danh sách gid được chia sẻ → chỉ thấy đúng các tab đó.
// =====================================================
'use strict';

const { visibleSheets, findVisibleSheet, visibleGid } = require('./sheet-meta');
const { isSystemSheet, isBackupSheet, isReadOnlySheet } = require('./sheet-tabs');
const { resolveSheetId } = require('./month-tab');

const NO_SHEET_ACCESS_MSG = 'Sổ này chưa được chia sẻ cho tài khoản của bạn.';

/** User được xem tất cả sổ? (owner/admin, hoặc chưa bị giới hạn gid) */
function userSeesAllSheets(user) {
  if (!user) return true; // auth tắt (local) = toàn quyền như trước
  const role = String(user.role || '').toLowerCase();
  if (role === 'owner' || role === 'admin') return true;
  return user.allowedGids == null;
}

/** Có được xem/ghi tab này không? */
function canAccessSheet(user, sheet) {
  if (!sheet) return false;
  if (userSeesAllSheets(user)) return true;
  if (isSystemSheet(sheet.title) || isBackupSheet(sheet.title)) return false;
  const gids = Array.isArray(user.allowedGids) ? user.allowedGids.map(Number) : [];
  return gids.includes(Number(sheet.sheetId));
}

/** Danh sách tab đang hiện mà user được xem */
function sheetsForUser(user, meta) {
  return visibleSheets(meta).filter(s => canAccessSheet(user, s));
}

/**
 * gid mặc định khi client không gửi sheetId.
 * owner/admin: giữ luật cũ (tab tháng hiện tại → pin).
 * user giới hạn: tab dữ liệu đầu tiên được chia sẻ (ưu tiên tab không chỉ đọc).
 */
function resolveAccessibleGid(user, raw, meta, opts = {}) {
  const n = Number(raw);
  if (n > 0) return visibleGid(n, meta);
  if (userSeesAllSheets(user)) return resolveSheetId(null, meta, opts);
  const list = sheetsForUser(user, meta);
  const pick = list.find(s => !isReadOnlySheet(s.title)) || list[0] || null;
  return pick ? Number(pick.sheetId) : null;
}

/**
 * Tìm tab user được phép dùng.
 * @returns {{sheet: object|null, gid: number|null, forbidden: boolean}}
 *   forbidden=true khi tab có thật nhưng không được chia sẻ cho user → route trả 403.
 */
function resolveSheetAccess(user, raw, meta, opts = {}) {
  const n = Number(raw);
  if (n > 0) {
    const sheet = findVisibleSheet(meta, n);
    if (!sheet) return { sheet: null, gid: n, forbidden: false };
    if (!canAccessSheet(user, sheet)) return { sheet: null, gid: n, forbidden: true };
    return { sheet, gid: n, forbidden: false };
  }
  const gid = resolveAccessibleGid(user, raw, meta, opts);
  const sheet = gid != null ? findVisibleSheet(meta, gid) : null;
  if (!sheet) return { sheet: null, gid, forbidden: false };
  if (!canAccessSheet(user, sheet)) return { sheet: null, gid, forbidden: true };
  return { sheet, gid: Number(sheet.sheetId), forbidden: false };
}

function accessErrorMessage(acc, notFoundMsg) {
  return acc && acc.forbidden ? NO_SHEET_ACCESS_MSG : notFoundMsg;
}

module.exports = {
  NO_SHEET_ACCESS_MSG,
  userSeesAllSheets,
  canAccessSheet,
  sheetsForUser,
  resolveAccessibleGid,
  resolveSheetAccess,
  accessErrorMessage
};
