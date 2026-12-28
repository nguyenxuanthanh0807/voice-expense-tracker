// =====================================================
// TEST ENTRY-EDIT — kiểm tra & dựng thay đổi khi sửa khoản gần đây
// =====================================================
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
require('../test-support/env');
const {
  editWindowMs, isWithinEditWindow, canEditRow, sameDate, buildEditChanges
} = require('../src/entry-edit');

const table = {
  dateCol: 0, noteCol: 5, amountCol: 6, payerCol: 7, categoryCol: -1,
  columnNames: ['NGÀY', 'Chi phí (Anh trả)', 'Chi phí (Em trả)', 'Tiền ứng (quỹ)',
    'Đã phê duyệt', 'Nội dung', 'Tiền chi', 'Ai Chi']
};
const row = ['18/12/2026 10:00:00', 0, 50000, '', 'Em', 'mì cay', 50000, false];

test('editWindowMs — mặc định 30 phút, đọc env EDIT_WINDOW_MIN', () => {
  assert.strictEqual(editWindowMs({}), 30 * 60 * 1000);
  assert.strictEqual(editWindowMs({ EDIT_WINDOW_MIN: '15' }), 15 * 60 * 1000);
  assert.strictEqual(editWindowMs({ EDIT_WINDOW_MIN: '0' }), 30 * 60 * 1000);
});

test('isWithinEditWindow — chỉ cho sửa trong khoảng thời gian', () => {
  const now = Date.UTC(2026, 11, 18, 10, 10, 0); // giờ giả định cùng múi
  assert.strictEqual(isWithinEditWindow('18/12/2026 10:00:00', now, 30 * 60 * 1000), true);
  assert.strictEqual(isWithinEditWindow('18/12/2026 09:00:00', now, 30 * 60 * 1000), false);
  assert.strictEqual(isWithinEditWindow('không phải ngày', now, 30 * 60 * 1000), false);
});

test('canEditRow — owner/admin sửa mọi dòng, member giữ 30 phút, chưa đăng nhập = toàn quyền', () => {
  const now = Date.UTC(2026, 11, 18, 10, 10, 0);
  const oldDate = '18/12/2026 09:00:00';
  assert.strictEqual(canEditRow({ role: 'owner' }, oldDate, now, 30 * 60 * 1000), true);
  assert.strictEqual(canEditRow({ role: 'admin' }, oldDate, now, 30 * 60 * 1000), true);
  assert.strictEqual(canEditRow({ role: 'member' }, oldDate, now, 30 * 60 * 1000), false);
  assert.strictEqual(canEditRow({ role: 'member' }, '18/12/2026 10:00:00', now, 30 * 60 * 1000), true);
  assert.strictEqual(canEditRow(null, oldDate, now, 30 * 60 * 1000), true);
});

test('sameDate — so ngày có/không số 0 đầu', () => {
  assert.strictEqual(sameDate('4/12/2026 15:34', '04/12/2026 15:34:00'), true);
  assert.strictEqual(sameDate('4/12/2026 15:34', '05/12/2026 15:34'), false);
});

test('buildEditChanges — chỉ trả các ô thực sự đổi, đúng cột app ghi', () => {
  const res = buildEditChanges(table, row, {
    date: '18/12/2026 10:00:00', note: 'mì cay', amount: 60000, payer: 'anh'
  });
  assert.strictEqual(res.ok, true);
  const cols = res.changes.map(c => c.col);
  assert.deepStrictEqual(cols, [6, 7]);
  assert.strictEqual(res.changes[0].value, 60000);
  assert.strictEqual(res.changes[1].value, true);
});

test('buildEditChanges — không đổi gì thì changes rỗng; validate lỗi', () => {
  const res = buildEditChanges(table, row, {
    date: '18/12/2026 10:00:00', note: 'mì cay', amount: 50000, payer: 'em'
  });
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.changes.length, 0);
  assert.strictEqual(buildEditChanges(table, row, { date: '', note: 'x', amount: 1 }).ok, false);
  assert.strictEqual(buildEditChanges(table, row, { date: '18/12/2026', note: 'x', amount: -1 }).ok, false);
  assert.strictEqual(buildEditChanges(table, row, { date: '18/12/2026', note: '', amount: 0 }).ok, false);
});
