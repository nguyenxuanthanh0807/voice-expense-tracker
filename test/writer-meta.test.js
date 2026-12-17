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

test('chèn dòng mới → giữ định dạng + data validation từ dòng mẫu sạch', async () => {
  const rows = [
    ['TIỀN CHI'],
    [],
    fixtures.HEADER.slice(),
    ['04/12/2026 15:34', '', 20000, '', 'Em', 'Xăng', 20000, false],
    ['05/12/2026 09:00', '', 10000, '', 'Em', 'Cà phê', 10000, false],
    ['TỔNG', '=SUM(B4:B5)', '=SUM(C4:C5)', '', '', '', '', '']
  ];
  const wb = fixtures.workbook({ rows });
  wb[0].tables[0].columnProperties[0].columnType = 'DATE_TIME';
  fake.load(wb);

  const T = fixtures.TEST_TITLE;
  const CUSTOM_BG = { red: 0.9, green: 0.95, blue: 1 };
  const CURRENCY = { type: 'CURRENCY', pattern: '#,##0" đ"' };
  const CHECKBOX = { condition: { type: 'BOOLEAN' } };
  // Dòng dữ liệu đầu (0-based 3): dòng mẫu sạch, có đủ format
  fake.setBg(T, 3, 0, CUSTOM_BG);
  fake.setFormat(T, 3, 0, { textFormat: { bold: true }, borders: { top: { style: 'SOLID' } } });
  fake.setFormat(T, 3, 6, { numberFormat: CURRENCY });
  fake.setValidation(T, 3, 7, CHECKBOX);
  // Dòng dữ liệu sau (0-based 4): đang tô vàng highlight → không được chọn làm mẫu
  fake.setBg(T, 4, 0, { red: 1, green: 0.953, blue: 0.690 });
  fake.setFormat(T, 4, 0, { textFormat: { italic: true } });

  const sheetRows = fake.sheet(T).grid;
  const meta = await fakeSheets.getSpreadsheetMeta();
  const table = detectTables(sheetRows, meta[0].tables).find(t => t.key === fixtures.TABLE_NAME);
  const rowValues = buildRowValues(table, {
    date: '15/12/2026', note: 'test format', amount: 12345
  });

  const res = await insertRowInTable(
    fakeSheets.getSheetsClient(), T, fixtures.TEST_GID, table, rowValues, sheetRows, [], {}
  );
  assert.strictEqual(res.mode, 'insert');
  const row0 = res.insertedRow - 1;

  // Phải copy cả PASTE_FORMAT lẫn PASTE_DATA_VALIDATION
  const types = fake.getState().batchLog
    .filter(q => q.copyPaste).map(q => q.copyPaste.pasteType);
  assert.ok(types.includes('PASTE_FORMAT'), 'phải copy format');
  assert.ok(types.includes('PASTE_DATA_VALIDATION'), 'phải copy data validation');

  // Format lấy từ dòng mẫu sạch (bold, border, số, checkbox) — không phải dòng highlight (italic)
  const f0 = fake.formatAt(T, row0, 0);
  assert.deepStrictEqual(f0.textFormat, { bold: true });
  assert.deepStrictEqual(f0.borders, { top: { style: 'SOLID' } });
  assert.deepStrictEqual(fake.formatAt(T, row0, 6).numberFormat, CURRENCY);
  assert.deepStrictEqual(fake.validationAt(T, row0, 7), CHECKBOX);
});
