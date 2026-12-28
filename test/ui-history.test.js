// =====================================================
// TEST UI-HISTORY — tìm kiếm trong bảng lịch sử
// =====================================================
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const { historyTextMatches, historyRowMatches } = require('../public/js/ui-history-filter.js');
const { enteredByLabel } = require('../public/js/ui-history.js');

test('historyTextMatches — tìm không dấu vẫn khớp tiếng Việt', () => {
  assert.strictEqual(historyTextMatches('Cà phê sữa', 'ca phe'), true);
  assert.strictEqual(historyTextMatches('Bánh đô nốt 35k', 'banh do not'), true);
  assert.strictEqual(historyTextMatches('Mì cay 50.000 đ', '50000'), false);
  assert.strictEqual(historyTextMatches('Mì cay 50.000 đ', '50.000'), true);
  assert.strictEqual(historyTextMatches('Mì cay', 'xăng'), false);
});

test('historyTextMatches — từ khoá rỗng thì khớp tất cả', () => {
  assert.strictEqual(historyTextMatches('bất kỳ', ''), true);
  assert.strictEqual(historyTextMatches('bất kỳ', '   '), true);
  assert.strictEqual(historyTextMatches('', 'abc'), false);
});

test('historyRowMatches — lọc theo người trả và ngày', () => {
  const row = { text: 'Cà phê 25.000 đ', payer: 'em', date: '13/12/2026 13:03:00' };
  assert.strictEqual(historyRowMatches(row, '', '', ''), true);
  assert.strictEqual(historyRowMatches(row, 'ca phe', 'em', ''), true);
  assert.strictEqual(historyRowMatches(row, '', 'anh', ''), false);
  assert.strictEqual(historyRowMatches(row, '', '', '2026-12-13'), true);
  assert.strictEqual(historyRowMatches(row, '', '', '2026-12-12'), false);
  assert.strictEqual(historyRowMatches({ text: 'x', payer: 'em', date: '' }, '', '', '2026-12-13'), false);
});

test('enteredByLabel — ưu tiên email giống cột Người nhập của server', () => {
  // Cùng 1 owner: client phải hiện email, không hiện tên "Admin"
  assert.strictEqual(
    enteredByLabel({ name: 'Admin', email: 'nguyenthuythanh9999@gmail.com' }),
    'nguyenthuythanh9999@gmail.com'
  );
  assert.strictEqual(enteredByLabel({ name: 'Admin', email: '' }), 'Admin');
  assert.strictEqual(enteredByLabel(null), '—');
});
