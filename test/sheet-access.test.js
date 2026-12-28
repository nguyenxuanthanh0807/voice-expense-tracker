// =====================================================
// TEST SHEET-ACCESS — phân quyền xem/ghi theo từng sổ (hàm thuần)
// =====================================================
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
require('../test-support/env');
const {
  userSeesAllSheets, canAccessSheet, sheetsForUser,
  resolveAccessibleGid, resolveSheetAccess, NO_SHEET_ACCESS_MSG
} = require('../src/sheet-access');

const meta = [
  { sheetId: 1, title: 'THÁNG 12', hidden: false },
  { sheetId: 2, title: 'DU LỊCH ĐÀ LẠT', hidden: false },
  { sheetId: 3, title: 'TỔNG KẾT ĐÀ LẠT', hidden: false },
  { sheetId: 4, title: 'Người Dùng', hidden: false },
  { sheetId: 5, title: 'DU LỊCH ẨN', hidden: true }
];

test('userSeesAllSheets — owner/admin/chưa giới hạn xem tất cả; member có gid thì bị giới hạn', () => {
  assert.strictEqual(userSeesAllSheets(null), true);
  assert.strictEqual(userSeesAllSheets({ role: 'owner' }), true);
  assert.strictEqual(userSeesAllSheets({ role: 'admin', allowedGids: [2] }), true);
  assert.strictEqual(userSeesAllSheets({ role: 'member', allowedGids: null }), true);
  assert.strictEqual(userSeesAllSheets({ role: 'member', allowedGids: [2] }), false);
  assert.strictEqual(userSeesAllSheets({ role: 'member', allowedGids: [] }), false);
});

test('canAccessSheet — member chỉ thấy tab được cấp, chặn tab hệ thống/backup, bỏ tab ẩn', () => {
  const member = { role: 'member', allowedGids: [2, 3, 4] };
  assert.strictEqual(canAccessSheet(member, meta[0]), false);
  assert.strictEqual(canAccessSheet(member, meta[1]), true);
  assert.strictEqual(canAccessSheet(member, meta[2]), true, 'tab TỔNG KẾT chỉ đọc vẫn xem được nếu được cấp');
  assert.strictEqual(canAccessSheet(member, meta[3]), false, 'không cho xem tab hệ thống dù gid có trong cột F');
  assert.deepStrictEqual(sheetsForUser(member, meta).map(s => s.sheetId), [2, 3]);
});

test('resolveSheetAccess — gid lạ 400, gid chưa chia sẻ forbidden, gid được cấp hợp lệ', () => {
  const member = { role: 'member', allowedGids: [2] };
  const ok = resolveSheetAccess(member, 2, meta);
  assert.strictEqual(ok.sheet.title, 'DU LỊCH ĐÀ LẠT');
  assert.strictEqual(ok.forbidden, false);
  const forbidden = resolveSheetAccess(member, 1, meta);
  assert.strictEqual(forbidden.sheet, null);
  assert.strictEqual(forbidden.forbidden, true);
  const missing = resolveSheetAccess(member, 999, meta);
  assert.strictEqual(missing.sheet, null);
  assert.strictEqual(missing.forbidden, false);
  const hidden = resolveSheetAccess(member, 5, meta);
  assert.strictEqual(hidden.sheet, null);
  assert.strictEqual(hidden.forbidden, false);
});

test('resolveAccessibleGid — member không gửi gid thì mở tab dữ liệu đầu tiên được cấp', () => {
  const member = { role: 'member', allowedGids: [3, 2] };
  assert.strictEqual(resolveAccessibleGid(member, null, meta), 2);
  const none = { role: 'member', allowedGids: [] };
  assert.strictEqual(resolveAccessibleGid(none, null, meta), null);
  const owner = { role: 'owner' };
  assert.strictEqual(resolveAccessibleGid(owner, 1, meta), 1);
  assert.match(NO_SHEET_ACCESS_MSG, /chưa được chia sẻ/);
});
