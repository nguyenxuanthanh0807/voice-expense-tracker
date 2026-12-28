// =====================================================
// TEST CATEGORY-SUGGEST — gợi ý Nhóm theo từ khoá cho sổ du lịch
// =====================================================
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { suggestGroup } = require('../public/js/ui-category.js');

const OPTS = ['Ăn uống', 'Di chuyển', 'Lưu trú', 'Vé & tour', 'Mua sắm', 'Y tế', 'Thuê xe'];

test('suggestGroup — gợi ý nhóm theo từ khoá trong nội dung', () => {
  assert.strictEqual(suggestGroup('Cơm tấm 50k', OPTS), 'Ăn uống');
  assert.strictEqual(suggestGroup('Đổ xăng 100k', OPTS), 'Di chuyển');
  assert.strictEqual(suggestGroup('Thuê xe máy 200k', OPTS), 'Thuê xe');
  assert.strictEqual(suggestGroup('Khách sạn 1 triệu', OPTS), 'Lưu trú');
  assert.strictEqual(suggestGroup('Vé vào cổng 200k', OPTS), 'Vé & tour');
  assert.strictEqual(suggestGroup('Mua quần áo 300k', OPTS), 'Mua sắm');
  assert.strictEqual(suggestGroup('Mua thuốc 50k', OPTS), 'Y tế');
});

test('suggestGroup — không khớp / rỗng / thiếu option thì trả rỗng', () => {
  assert.strictEqual(suggestGroup('Bánh 20k', OPTS), '');
  assert.strictEqual(suggestGroup('', OPTS), '');
  assert.strictEqual(suggestGroup('Cơm tấm', []), '');
  assert.strictEqual(suggestGroup('Cơm tấm', ['Khác']), '');
  assert.strictEqual(suggestGroup('Vé máy bay 2tr', ['Vé máy bay', 'Di chuyển']), 'Vé máy bay');
});
