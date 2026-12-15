// =====================================================
// TEST IDEMPOTENCY — tìm khoản đã ghi theo request id
//
// Dùng Google Sheets giả (test-support/fake-sheets.js) — không cần credentials.
// =====================================================
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');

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
const { detectTables } = require('../src/tables');
const {
  normalizeRequestId, findLogByRequestId, rowStillMatches
} = require('../src/idempotency');

test('normalizeRequestId — chỉ nhận id an toàn, đủ dài', () => {
  assert.strictEqual(normalizeRequestId('req-abc-123'), 'req-abc-123');
  assert.strictEqual(normalizeRequestId(' 12345678 '), '12345678');
  assert.strictEqual(normalizeRequestId('bad id!'), null);
  assert.strictEqual(normalizeRequestId('short'), null);
  assert.strictEqual(normalizeRequestId(''), null);
  assert.strictEqual(normalizeRequestId(null), null);
});

test('findLogByRequestId — tìm lần GHI gần nhất, bỏ qua dòng hoàn tác', async () => {
  const wb = fixtures.workbook();
  const log = wb.find(s => s.title === fixtures.LOG_TITLE);
  log.rows.push([
    '15/12/2026 10:00:00', fixtures.OWNER, 'Admin', 'ghi', fixtures.TEST_TITLE,
    fixtures.TABLE_NAME, '4', '15/12/2026 10:00', 'mì cay', '50000',
    'điền dòng trống req:req-abc-123'
  ]);
  log.rows.push([
    '15/12/2026 10:01:00', fixtures.OWNER, 'Admin', 'hoàn tác', fixtures.TEST_TITLE,
    fixtures.TABLE_NAME, '4', '15/12/2026 10:00', '', '',
    'xoá nội dung dòng req:req-abc-123'
  ]);
  fake.load(wb);

  const hit = await findLogByRequestId(fakeSheets.getSheetsClient(), 'req-abc-123');
  assert.ok(hit);
  assert.strictEqual(hit.row, 4);
  assert.strictEqual(hit.sheet, fixtures.TEST_TITLE);
  assert.strictEqual(hit.content, 'mì cay');
  assert.strictEqual(hit.amount, 50000);

  assert.strictEqual(
    await findLogByRequestId(fakeSheets.getSheetsClient(), 'req-khac-999'), null);
  assert.strictEqual(
    await findLogByRequestId(fakeSheets.getSheetsClient(), 'bad id!'), null);
});

test('rowStillMatches — dòng còn đúng nội dung/số tiền; ô ngày trống thì coi như đã xoá', async () => {
  fake.load(fixtures.workbook());
  const rows = fake.sheet(fixtures.TEST_TITLE).grid;
  const table = detectTables(rows, fake.sheet(fixtures.TEST_TITLE).tables)[0];
  const hit = { row: 4, sheet: fixtures.TEST_TITLE, content: 'Xăng', amount: 20000 };

  assert.strictEqual(
    await rowStillMatches(fakeSheets.getSheetsClient(), hit, table), true);

  // Xoá ô NGÀY của dòng 4 (0-based row 3) → dòng đã bị hoàn tác
  fake.setCell(fixtures.TEST_TITLE, 3, 0, '');
  assert.strictEqual(
    await rowStillMatches(fakeSheets.getSheetsClient(), hit, table), false);
});
