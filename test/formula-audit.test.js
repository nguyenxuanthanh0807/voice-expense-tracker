// =====================================================
// TEST FORMULA-AUDIT — lọc cảnh báo "trỏ xuống" cố ý
// =====================================================
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const { forwardRefs, isIntentionalForwardRef } = require('../src/formula-audit');

test('forwardRefs — bắt tham chiếu xuống dòng, bỏ dải ô & structured ref', () => {
  assert.deepStrictEqual(forwardRefs('=K21-K18', 20), ['K21']);
  assert.deepStrictEqual(forwardRefs('=SUM(A1:A5)', 2), []);
  assert.deepStrictEqual(forwardRefs('=SUM(TABLE[Col])', 2), []);
  assert.deepStrictEqual(forwardRefs('=K18-K19', 20), []);
});

test('isIntentionalForwardRef — cột J/K hoặc tab TỔNG KẾT* là cố ý', () => {
  assert.strictEqual(isIntentionalForwardRef('THÁNG 12', 'K20'), true);
  assert.strictEqual(isIntentionalForwardRef('THÁNG 12', 'J12'), true);
  assert.strictEqual(isIntentionalForwardRef('TỔNG KẾT ĐÀ LẠT', 'E6'), true);
  assert.strictEqual(isIntentionalForwardRef('THÁNG 12', 'B20'), false);
  assert.strictEqual(isIntentionalForwardRef('Bản sao của THÁNG 12', 'B5'), false);
});
