// =====================================================
// TEST RATE-LIMIT — hàm thuần, không I/O
// =====================================================
'use strict';

const test = require('node:test');
const assert = require('node:assert');

const { createLimiter } = require('../src/rate-limit');

test('createLimiter — cho đúng limit trong 1 cửa sổ', () => {
  const l = createLimiter({ limit: 3, windowMs: 1000 });
  assert.ok(l.allow('a', 0));
  assert.ok(l.allow('a', 100));
  assert.ok(l.allow('a', 200));
  assert.ok(!l.allow('a', 300));
});

test('createLimiter — qua cửa sổ thì dùng lại được', () => {
  const l = createLimiter({ limit: 2, windowMs: 1000 });
  assert.ok(l.allow('a', 0));
  assert.ok(l.allow('a', 10));
  assert.ok(!l.allow('a', 20));
  assert.ok(l.allow('a', 1001));
});

test('createLimiter — mỗi key độc lập', () => {
  const l = createLimiter({ limit: 1, windowMs: 1000 });
  assert.ok(l.allow('a', 0));
  assert.ok(!l.allow('a', 1));
  assert.ok(l.allow('b', 1));
});

test('createLimiter — reset 1 key / reset tất cả', () => {
  const l = createLimiter({ limit: 1, windowMs: 1000 });
  assert.ok(l.allow('a', 0));
  assert.ok(!l.allow('a', 1));
  l.reset('a');
  assert.ok(l.allow('a', 2));

  l.reset();
  assert.strictEqual(l.size(), 0);
});

test('createLimiter — chặn kích thước Map (không phình bộ nhớ)', () => {
  const l = createLimiter({ limit: 1, windowMs: 1000, maxKeys: 10 });
  for (let i = 0; i < 50; i++) l.allow('k' + i, i);
  assert.ok(l.size() <= 10);
});
