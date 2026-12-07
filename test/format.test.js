// =====================================================
// TEST FORMAT — vùng bảo vệ (protected range) của Sheet
// =====================================================
'use strict';

const test = require('node:test');
const assert = require('node:assert');
require('../test-support/env');

const { isProtectedCell } = require('../src/format');

const PROTECTIONS = [
  { range: { sheetId: 1, startRowIndex: 2, endRowIndex: 10, startColumnIndex: 0, endColumnIndex: 2 } },
  { range: { sheetId: 2, startRowIndex: 0, endRowIndex: 5, startColumnIndex: 3, endColumnIndex: 4 } }
];

test('isProtectedCell — ô trong dải bị khoá', () => {
  assert.ok(isProtectedCell(PROTECTIONS, 1, 2, 0));   // mép trên
  assert.ok(isProtectedCell(PROTECTIONS, 1, 9, 1));   // mép dưới
  assert.ok(isProtectedCell(PROTECTIONS, 2, 0, 3));
});

test('isProtectedCell — ngoài dải thì không khoá (end là exclusive)', () => {
  assert.ok(!isProtectedCell(PROTECTIONS, 1, 10, 0));  // endRowIndex = 10 → dòng 10 ngoài
  assert.ok(!isProtectedCell(PROTECTIONS, 1, 2, 2));   // endColumnIndex = 2 → cột 2 ngoài
  assert.ok(!isProtectedCell(PROTECTIONS, 1, 1, 0));
  assert.ok(!isProtectedCell(PROTECTIONS, 3, 2, 0));   // khác sheetId
});

test('isProtectedCell — không có bảo vệ thì không khoá', () => {
  assert.ok(!isProtectedCell([], 1, 2, 0));
  assert.ok(!isProtectedCell(undefined, 1, 2, 0));
  assert.ok(!isProtectedCell(null, 1, 2, 0));
});

test('isProtectedCell — range không có start/end = khoá cả sheet', () => {
  const all = [{ range: { sheetId: 1 } }];
  assert.ok(isProtectedCell(all, 1, 0, 0));
  assert.ok(isProtectedCell(all, 1, 999, 25));
  assert.ok(!isProtectedCell(all, 2, 0, 0));
});
