// =====================================================
// TEST WRITER — bảng du lịch tự nhận diện (không có Google Sheets Table)
//
// Lỗi thực tế: tab DU LỊCH Phước hải không có Table metadata nên
// buildTable() coi lastDataRow = dòng dữ liệu cuối → writer không thấy
// dòng trống nào → mỗi lần ghi đều insertDimension ngay dưới header,
// kế thừa format header (chữ trắng, in đậm, căn giữa) và làm công thức
// TỔNG KẾT bị lùi xuống dòng 9.
//
// Test giữ hành vi đúng: điền vào dòng trống có sẵn ngay dưới bảng
// (dòng mẫu sạch có checkbox/dropdown/chữ đen), KHÔNG chèn dòng.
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

const { detectTables, buildRowValues } = require('../src/tables');
const { nextFreeRowBelow } = require('../src/next-row');
const { insertRowInTable } = require('../src/writer');
const { findFormatTemplate } = require('../src/writer-copy');

const TITLE = 'DU LỊCH TEST';
const GID = 900001;
const HEADER = ['Ngày', 'Nội dung', 'Tiền chi', 'Ai chi', 'Nhóm', 'Chi tiết'];
const CHECKBOX = { condition: { type: 'BOOLEAN' }, showCustomUi: true, strict: true };
const DROPDOWN = { condition: { type: 'ONE_OF_LIST', values: [] }, showCustomUi: true };
const WHITE = { red: 1, green: 1, blue: 1 };
const BLACK = { red: 0, green: 0, blue: 0 };

function loadTravel(rows) {
  fake.load([{ sheetId: GID, title: TITLE, rows, tables: [] }]);
}

test('nextFreeRowBelow — bảng du lịch tự nhận diện lấy dòng ngay dưới dữ liệu', () => {
  const rows = [
    HEADER.slice(),
    ['22/12/2026 18:14', 'Trà sữa', 20000, false, 'Ăn uống']
  ];
  const table = detectTables(rows)[0];
  assert.strictEqual(table.isTable, false);
  assert.strictEqual(nextFreeRowBelow(rows, table), 2, 'dòng kế tiếp (0-based)');
});

test('nextFreeRowBelow — bảng trống lấy dòng đầu tiên dưới header', () => {
  const rows = [HEADER.slice()];
  const table = detectTables(rows)[0];
  assert.strictEqual(nextFreeRowBelow(rows, table), 1);
});

test('nextFreeRowBelow — gặp dòng TỔNG / nội dung khác thì không điền bừa', () => {
  const withTotal = [
    HEADER.slice(),
    ['22/12/2026 18:14', 'Trà sữa', 20000, false, 'Ăn uống'],
    ['TỔNG', '=SUM(C2:C2)']
  ];
  const t1 = detectTables(withTotal)[0];
  assert.strictEqual(nextFreeRowBelow(withTotal, t1), -1);

  const withOther = [
    HEADER.slice(),
    ['22/12/2026 18:14', 'Trà sữa', 20000, false, 'Ăn uống'],
    ['BẢNG KHÁC', 'Có dữ liệu']
  ];
  const t2 = detectTables(withOther)[0];
  assert.strictEqual(nextFreeRowBelow(withOther, t2), -1);
});

test('nextFreeRowBelow — bảng có Google Sheets Table thì không áp dụng', () => {
  const rows = [HEADER.slice()];
  const table = detectTables(rows)[0];
  table.isTable = true;
  assert.strictEqual(nextFreeRowBelow(rows, table), -1);
});

test('insertRowInTable — bảng du lịch điền dòng trống dưới, không chèn dòng', async () => {
  loadTravel([
    HEADER.slice(),
    ['22/12/2026 18:14', 'Trà sữa', 20000, false, 'Ăn uống']
  ]);
  // Dòng dữ liệu cũ bị format trắng/in đậm (giống lỗi thật)
  fake.setFormat(TITLE, 1, 0, { textFormat: { foregroundColor: WHITE, bold: true }, horizontalAlignment: 'CENTER' });
  // Dòng mẫu sạch phía dưới (dòng 3): chữ đen, có checkbox + dropdown
  fake.setFormat(TITLE, 2, 0, { textFormat: { foregroundColor: BLACK, bold: false } });
  fake.setValidation(TITLE, 2, 3, CHECKBOX);
  fake.setValidation(TITLE, 2, 4, DROPDOWN);
  // Ô checkbox trống trả FALSE trong values — không được coi là "đã có dữ liệu"
  fake.setCell(TITLE, 2, 3, false);

  const rows = fake.sheet(TITLE).grid;
  const meta = await fakeSheets.getSpreadsheetMeta();
  const table = detectTables(rows, meta[0].tables)[0];
  const rowValues = buildRowValues(table, {
    date: '23/12/2026 12:45', note: 'Nước ngọt', amount: 20000, category: 'Ăn uống'
  });

  const res = await insertRowInTable(
    fakeSheets.getSheetsClient(), TITLE, GID, table, rowValues, rows, [], {}, { rowCount: 1000 }
  );

  assert.strictEqual(res.mode, 'fill');
  assert.strictEqual(res.insertedRow, 3);
  assert.strictEqual(res.verified, true, 'đọc lại phải khớp (cột Nội dung không phải cột tiền)');
  assert.deepStrictEqual(res.warnings, []);
  const inserted = fake.getState().batchLog.filter(q => q.insertDimension);
  assert.strictEqual(inserted.length, 0, 'không được insertDimension');
  assert.strictEqual(fake.cell(TITLE, 2, 1), 'Nước ngọt');
  assert.deepStrictEqual(fake.validationAt(TITLE, 2, 3), CHECKBOX);
  assert.deepStrictEqual(fake.validationAt(TITLE, 2, 4), DROPDOWN);
  assert.deepStrictEqual(
    fake.formatAt(TITLE, 2, 0).textFormat,
    { foregroundColor: BLACK, bold: false }
  );
});

test('insertRowInTable — tab du lịch mới (chỉ có header) điền dòng 2 có sẵn', async () => {
  loadTravel([HEADER.slice()]);
  fake.setFormat(TITLE, 1, 0, { textFormat: { foregroundColor: BLACK, bold: false } });
  fake.setValidation(TITLE, 1, 3, CHECKBOX);
  fake.setValidation(TITLE, 1, 4, DROPDOWN);

  const rows = fake.sheet(TITLE).grid;
  const table = detectTables(rows)[0];
  const rowValues = buildRowValues(table, {
    date: '22/12/2026 18:14', note: 'Trà sữa', amount: 20000, category: 'Ăn uống'
  });

  const res = await insertRowInTable(
    fakeSheets.getSheetsClient(), TITLE, GID, table, rowValues, rows, [], {}, { rowCount: 1000 }
  );

  assert.strictEqual(res.mode, 'fill');
  assert.strictEqual(res.insertedRow, 2);
  assert.strictEqual(fake.getState().batchLog.filter(q => q.insertDimension).length, 0);
  assert.deepStrictEqual(fake.validationAt(TITLE, 1, 3), CHECKBOX);
});

test('findFormatTemplate — không có dòng trên thì lấy dòng mẫu sạch bên dưới', async () => {
  loadTravel([HEADER.slice(), []]);
  const rows = fake.sheet(TITLE).grid;
  const table = detectTables(rows)[0];
  const tpl = await findFormatTemplate(
    fakeSheets.getSheetsClient(), TITLE, GID, table, 0, 1
  );
  assert.ok(tpl, 'phải tìm thấy dòng mẫu bên dưới');
  assert.strictEqual(tpl.rowIndex, 1);
});
