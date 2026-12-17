// =====================================================
// TEST UI-HISTORY — tìm kiếm trong bảng lịch sử
// =====================================================
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const { historyTextMatches } = require('../public/js/ui-history.js');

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
