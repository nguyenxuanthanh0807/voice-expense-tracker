// =====================================================
// TEST SHEETS-CACHE — cache values 10 giây + invalidate
// Dùng client giả tại chỗ (không gọi Google, không cần credentials).
// =====================================================
'use strict';

const test = require('node:test');
const assert = require('node:assert');
require('../test-support/env');

const {
  readAllValues, invalidateValuesCache, VALUES_TTL_MS
} = require('../src/sheets-client');

function makeStub() {
  const calls = [];
  const sheets = {
    spreadsheets: {
      values: {
        get: async (args) => {
          calls.push(args);
          return { data: { values: [['x', String(calls.length)]] } };
        }
      }
    }
  };
  return { calls, sheets };
}

test('readAllValues — đọc lần 2 lấy từ cache (không gọi API)', async () => {
  invalidateValuesCache();
  const { calls, sheets } = makeStub();

  const a = await readAllValues(sheets, 'Tab A');
  const b = await readAllValues(sheets, 'Tab A');

  assert.strictEqual(calls.length, 1);
  assert.strictEqual(a, b);                       // cùng tham chiếu, không đọc lại
  assert.ok(VALUES_TTL_MS >= 1000);
});

test('readAllValues — fresh: true bỏ qua cache', async () => {
  invalidateValuesCache();
  const { calls, sheets } = makeStub();

  const a = await readAllValues(sheets, 'Tab A');
  const b = await readAllValues(sheets, 'Tab A', { fresh: true });

  assert.strictEqual(calls.length, 2);
  assert.notStrictEqual(a, b);
});

test('readAllValues — cache theo từng tab', async () => {
  invalidateValuesCache();
  const { calls, sheets } = makeStub();

  await readAllValues(sheets, 'Tab A');
  await readAllValues(sheets, 'Tab B');
  await readAllValues(sheets, 'Tab A');

  assert.strictEqual(calls.length, 2);
});

test('invalidateValuesCache — xoá 1 tab hoặc tất cả', async () => {
  invalidateValuesCache();
  const { calls, sheets } = makeStub();

  await readAllValues(sheets, 'Tab A');
  await readAllValues(sheets, 'Tab B');

  invalidateValuesCache('Tab A');
  await readAllValues(sheets, 'Tab A');           // đọc lại
  await readAllValues(sheets, 'Tab B');           // vẫn cache
  assert.strictEqual(calls.length, 3);

  invalidateValuesCache();
  await readAllValues(sheets, 'Tab A');
  await readAllValues(sheets, 'Tab B');
  assert.strictEqual(calls.length, 5);
});
