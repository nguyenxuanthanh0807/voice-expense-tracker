// =====================================================
// TEST LOG — đọc tab NHẬT KÝ (hàm thuần + Sheets giả)
// =====================================================
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
require('../test-support/env');

const { readLog, invalidateLogCache, LOG_HEADERS } = require('../src/log');
const { invalidateMetaCache } = require('../src/sheets-client');
const fixtures = require('../test-support/fixtures');

/** Sheets giả: chỉ có tab NHẬT KÝ, grid có thể nhiều dòng trống */
function fakeSheets(rows, rowCount) {
  return {
    spreadsheets: {
      get: async () => ({
        data: {
          sheets: [{
            properties: {
              sheetId: fixtures.LOG_GID,
              title: fixtures.LOG_TITLE,
              index: 3,
              gridProperties: { rowCount: rowCount || 1000 }
            },
            tables: []
          }]
        }
      }),
      values: {
        get: async ({ range }) => {
          assert.match(String(range), /A1:K$/);   // không cắt theo grid
          return { data: { values: rows } };
        }
      }
    }
  };
}

test('readLog — bỏ dòng tiêu đề, mới nhất trước', async () => {
  invalidateMetaCache();
  invalidateLogCache();
  const rows = [
    LOG_HEADERS.slice(),
    ['1/12/2026 10:00:00', 'a@b.c', 'A', 'ghi', 'T', 'B', '2', '', 'x', '1000', ''],
    ['2/12/2026 11:00:00', 'c@d.e', 'B', 'đổi ai chi', 'T', 'B', '3', '', 'y', '2000', 'Anh trả']
  ];

  const out = await readLog(fakeSheets(rows), 5);
  assert.strictEqual(out.length, 2);
  assert.strictEqual(out[0][0], '2/12/2026 11:00:00');   // mới nhất trước
  assert.strictEqual(out[1][1], 'a@b.c');
  assert.strictEqual(out[0][3], 'đổi ai chi');
});

test('readLog — grid 1125 dòng trống vẫn đọc được dữ liệu', async () => {
  invalidateMetaCache();
  invalidateLogCache();
  const rows = [
    LOG_HEADERS.slice(),
    ['3/12/2026 09:00:00', 'z@z.z', 'Z', 'ghi']
  ];

  const out = await readLog(fakeSheets(rows, 1125), 300);
  assert.strictEqual(out.length, 1);
  assert.strictEqual(out[0][1], 'z@z.z');
});

test('readLog — bỏ dòng trống, tôn trọng limit', async () => {
  invalidateMetaCache();
  invalidateLogCache();
  const rows = [
    LOG_HEADERS.slice(),
    ['1/12/2026 10:00:00', 'a@b.c', 'A', 'ghi'],
    [],
    ['', '', ''],
    ['2/12/2026 10:00:00', 'b@b.c', 'B', 'ghi'],
    ['3/12/2026 10:00:00', 'c@c.c', 'C', 'ghi']
  ];

  const out = await readLog(fakeSheets(rows), 2);
  assert.strictEqual(out.length, 2);
  assert.strictEqual(out[0][1], 'c@c.c');
  assert.strictEqual(out[1][1], 'b@b.c');
});

test('readLog — thiếu tab NHẬT KÝ thì trả rỗng, không đọc values', async () => {
  invalidateMetaCache();
  invalidateLogCache();
  const sheets = {
    spreadsheets: {
      get: async () => ({ data: { sheets: [] } }),
      values: {
        get: async () => { throw new Error('không được đọc'); }
      }
    }
  };
  assert.deepStrictEqual(await readLog(sheets, 10), []);
});

test('readLog — cache 60s, không đọc lại liên tục', async () => {
  invalidateMetaCache();
  invalidateLogCache();

  let calls = 0;
  const rows = [
    LOG_HEADERS.slice(),
    ['1/12/2026 10:00:00', 'a@b.c', 'A', 'ghi', 'T', 'B', '2']
  ];
  const sheets = {
    spreadsheets: {
      get: async () => ({
        data: {
          sheets: [{
            properties: {
              sheetId: fixtures.LOG_GID,
              title: fixtures.LOG_TITLE,
              index: 3,
              gridProperties: { rowCount: 1000 }
            },
            tables: []
          }]
        }
      }),
      values: {
        get: async () => {
          calls++;
          return { data: { values: rows } };
        }
      }
    }
  };

  await readLog(sheets, 5);
  await readLog(sheets, 5);
  assert.strictEqual(calls, 1, 'lần 2 dùng cache');

  invalidateLogCache();
  await readLog(sheets, 5);
  assert.strictEqual(calls, 2, 'xoá cache thì đọc lại');
});
