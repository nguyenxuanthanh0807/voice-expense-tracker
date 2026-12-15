// =====================================================
// TEST WRITER + METADATA CACHE
//
// Khi app phải CHÈN dòng mới, range của Table trong Sheet giãn ra. Cache
// metadata 10 giây còn range cũ sẽ khiến lần ghi kế tiếp tưởng bảng đã hết chỗ
// và chèn thêm dòng oan. Test này giữ đúng hành vi "chèn xong → xoá cache".
//
// Dùng Google Sheets giả (test-support/fake-sheets.js) — không cần credentials.
// =====================================================
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');

// Env phải đặt TRƯỚC khi nạp module
process.env.NODE_ENV = 'test';
process.env.SPREADSHEET_ID = 'fake-spreadsheet';
process.env.SHEET_GID = '470002712';
process.env.SESSION_SECRET = 'test-session-secret-1234567890';
process.env.UNDO_SECRET = 'test-undo-secret-1234567890';
process.env.OWNER_EMAIL = 'owner@test.local';
process.env.GOOGLE_SERVICE_ACCOUNT_JSON = '';
process.env.GOOGLE_APPLICATION_CREDENTIALS = 'khong-ton-tai.json';

const fake = require('../test-support/fake-sheets');
const fakeSheets = fake.install();

const fixtures = require('../test-support/fixtures');
const { detectTables, buildRowValues } = require('../src/tables');
const { insertRowInTable } = require('../src/writer');

test('chèn dòng mới → xoá cache metadata để lần ghi sau thấy range mới', async () => {
  const wb = fixtures.workbook({ template: false });
  // Cột ngày đã là DATE_TIME → ensureDateTimeColumn không đổi gì
  // (không tự xoá cache), nhờ vậy đếm được đúng lời gọi của writer.
  wb[0].tables[0].columnProperties[0].columnType = 'DATE_TIME';
  fake.load(wb);

  const rows = fake.sheet(fixtures.TEST_TITLE).grid;
  const meta = await fakeSheets.getSpreadsheetMeta();
  const tables = detectTables(rows, meta[0].tables);
  const table = tables.find(t => t.key === fixtures.TABLE_NAME);
  assert.ok(table, 'phải nhận ra bảng ' + fixtures.TABLE_NAME);

  const rowValues = buildRowValues(table, {
    date: '15/12/2026', note: 'test cache', amount: 12345
  });

  assert.strictEqual(fake.metaInvalidationCount(), 0);

  const res = await insertRowInTable(
    fakeSheets.getSheetsClient(), fixtures.TEST_TITLE, fixtures.TEST_GID,
    table, rowValues, rows, [], {}
  );

  assert.strictEqual(res.mode, 'insert');
  assert.strictEqual(fake.metaInvalidationCount(), 1,
    'chèn dòng xong phải xoá cache metadata đúng 1 lần');
});
