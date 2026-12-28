// =====================================================
// TEST — bỏ option khỏi rule dropdown (ONE_OF_LIST)
// =====================================================
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
require('../test-support/env');
const { removeOptionsFromRule } = require('../src/column-rule');

const rule = (...names) => ({
  condition: {
    type: 'ONE_OF_LIST',
    values: names.map(v => ({ userEnteredValue: v }))
  },
  showCustomUi: true
});

test('removeOptionsFromRule — bỏ đúng tên (không phân biệt hoa/thường), giữ option khác', () => {
  const res = removeOptionsFromRule(rule('Ăn uống', 'Thuê xe', 'Test', 'Abc'), ['Test', 'abc']);
  assert.deepStrictEqual(res.removed, ['Test', 'Abc']);
  assert.deepStrictEqual(
    res.rule.condition.values.map(v => v.userEnteredValue),
    ['Ăn uống', 'Thuê xe']
  );
  assert.strictEqual(res.rule.showCustomUi, true);
  assert.strictEqual(res.rule.strict, false);
});

test('removeOptionsFromRule — không có tên khớp thì không đổi rule', () => {
  const res = removeOptionsFromRule(rule('Ăn uống', 'Thuê xe'), ['Test']);
  assert.deepStrictEqual(res.removed, []);
  assert.strictEqual(res.rule, null);
});
