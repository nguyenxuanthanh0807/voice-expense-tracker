// =====================================================
// TEST TABLE-TOTALS — dòng TỔNG + cột "Ai Chi"
// Hàm thuần: không cần credentials, không gọi mạng.
// =====================================================
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
require('../test-support/env');

const fixtures = require('../test-support/fixtures');
const { detectTables } = require('../src/tables');
const {
  payerColumnOf, payerValue, payerOf, rowAmount, totalColumns, summarizeTable
} = require('../src/table-totals');

/** Bảng TỔNG CHI TUẦN giống tab thật (metadata Table + dòng tổng) */
function weeklyRows(dataRows) {
  return [
    ['TIỀN CHI'],
    [],
    fixtures.HEADER.slice(),
    ...dataRows,
    ['TỔNG', '=SUM(B4:B5)', '=SUM(C4:C5)', '', '', '', '', '']
  ];
}

function weeklyTable(rows) {
  const tables = detectTables(rows, [fixtures.tableMeta(rows.length)]);
  return tables[0];
}

test('payerValue — TRUE/FALSE, "Anh"/"Em", ô trống', () => {
  assert.strictEqual(payerValue(true), true);
  assert.strictEqual(payerValue(false), false);
  assert.strictEqual(payerValue('TRUE'), true);
  assert.strictEqual(payerValue('FALSE'), false);
  assert.strictEqual(payerValue('Anh'), true);
  assert.strictEqual(payerValue('Em'), false);
  assert.strictEqual(payerValue(''), null);
  assert.strictEqual(payerValue(null), null);
});

test('payerColumnOf — tìm đúng cột "Ai Chi", bảng thu nhập thì -1', () => {
  const rows = weeklyRows([]);
  assert.strictEqual(payerColumnOf(weeklyTable(rows)), 7);

  const income = {
    headerRow: 0, lastDataRow: 2, amountCol: -1,
    columnNames: ['tháng', 'thu nhập (thực tế)', 'thu nhập (dự kiến)', 'chênh lệch']
  };
  assert.strictEqual(payerColumnOf(income), -1);
});

test('totalColumns — chỉ cộng cột tiền, bỏ dự kiến / chênh lệch / tiền ứng', () => {
  const rows = weeklyRows([]);
  assert.deepStrictEqual(totalColumns(weeklyTable(rows)), [1, 2, 6]);

  const income = {
    headerRow: 0, lastDataRow: 2, amountCol: -1,
    columnNames: [
      'tháng', 'thu nhập (thực tế)', 'thu nhập (dự kiến)', 'chênh lệch',
      'tiền quỹ sau mỗi tuần', 'trạng thái', 'ghi chú'
    ]
  };
  assert.deepStrictEqual(totalColumns(income), [1]);
});

test('summarizeTable — tổng Anh/Em/Tiền chi giống dòng TỔNG trong Sheet', () => {
  const rows = weeklyRows([
    ['04/12/2026 10:50', '155000', '0', '', 'Anh', 'Mì cay', 155000, true],
    ['04/12/2026 10:51', '0', '33000', '', 'Em', 'Bánh tiêu', 33000, false],
    ['04/12/2026 10:52', '0', '95000', '', 'Em', 'Cơm tấm', 95000, false]
  ]);
  const table = weeklyTable(rows);
  const t = summarizeTable(rows, table);

  assert.strictEqual(t.count, 3);
  assert.strictEqual(t.total, 283000);
  assert.strictEqual(t.payerCol, 7);
  assert.strictEqual(t.amountCol, 6);
  assert.strictEqual(t.sums[1], 155000);   // Anh trả
  assert.strictEqual(t.sums[2], 128000);   // Em trả
  assert.strictEqual(t.sums[6], 283000);   // Tiền chi
  assert.deepStrictEqual(t.cols, [1, 2, 6]);
});

test('summarizeTable — ô "Ai Chi" trống = Em trả (mặc định của Sheet)', () => {
  const rows = weeklyRows([
    ['04/12/2026 10:50', '0', '60000', '', 'Em', 'Hủ tiếu', 60000, ''],
    ['04/12/2026 10:51', '60000', '0', '', 'Anh', 'Xăng', 60000, 'TRUE']
  ]);
  const t = summarizeTable(rows, weeklyTable(rows));
  assert.strictEqual(t.sums[1], 60000);
  assert.strictEqual(t.sums[2], 60000);
  assert.strictEqual(t.total, 120000);
});

test('summarizeTable — bỏ dòng tổng, dòng trống và dòng không có tiền', () => {
  const rows = weeklyRows([
    ['04/12/2026 10:50', '0', '60000', '', 'Em', 'Hủ tiếu', 60000, false],
    ['', '', '', '', '', '', '', ''],
    ['', '', '', '', '', 'ghi chú linh tinh', '', '']
  ]);
  const t = summarizeTable(rows, weeklyTable(rows));
  assert.strictEqual(t.count, 1);
  assert.strictEqual(t.total, 60000);
});

test('summarizeTable — đổi checkbox thì tổng Anh/Em đổi theo ngay', () => {
  const rows = weeklyRows([
    ['04/12/2026 10:50', '0', '60000', '', 'Em', 'Hủ tiếu', 60000, false]
  ]);
  const table = weeklyTable(rows);

  // Giả lập người dùng tích "Anh trả" trên app
  const next = rows.map(r => r.slice());
  next[3][7] = true;
  const t = summarizeTable(next, table);

  assert.strictEqual(t.sums[1], 60000);
  assert.strictEqual(t.sums[2], 0);
  assert.strictEqual(t.total, 60000);
});

test('summarizeTable — bảng Thu nhập: cộng "thu nhập (thực tế)"', () => {
  const income = {
    headerRow: 0, lastDataRow: 3, amountCol: -1, dateCol: 0,
    columnNames: [
      'tháng', 'thu nhập (thực tế)', 'thu nhập (dự kiến)', 'chênh lệch',
      'tiền quỹ sau mỗi tuần', 'trạng thái', 'ghi chú'
    ]
  };
  const rows = [
    income.columnNames,
    ['Tuần 1', 600000, 600000, 0, 600000, 'ok', ''],
    ['Tuần 2', 500000, 600000, -100000, 1100000, 'ok', '']
  ];
  const t = summarizeTable(rows, income);
  assert.strictEqual(t.count, 2);
  assert.strictEqual(t.total, 1100000);
  assert.strictEqual(t.sums[1], 1100000);
  assert.strictEqual(t.sums[2], undefined);
});

test('summarizeTable — bảng chỉ 1 cột chi phí, cột ngày tên "TIỀN CHI CỦA ANH"', () => {
  const table = {
    headerRow: 0, lastDataRow: 3, amountCol: -1, dateCol: 0,
    columnNames: ['tiền chi của anh', 'chi phí (anh trả)', 'tiền còn lại', 'ghi chú']
  };
  const rows = [
    table.columnNames,
    ['04/12/2026 10:00', 50000, 100000, 'mì cay'],
    ['04/12/2026 11:00', 30000, 70000, 'xăng']
  ];

  // Cột ngày bị đặt tên "TIỀN CHI CỦA ANH" → không được cộng như cột tiền
  assert.deepStrictEqual(totalColumns(table), [1]);

  const t = summarizeTable(rows, table);
  assert.strictEqual(t.count, 2);
  assert.strictEqual(t.total, 80000);
  assert.strictEqual(t.sums[1], 80000);
  assert.strictEqual(t.sums[0], undefined);
});

test('rowAmount / payerOf — đọc đúng số tiền và người trả của 1 dòng', () => {
  const rows = weeklyRows([
    ['04/12/2026 10:50', '155000', '0', '', 'Anh', 'Mì cay', 155000, true]
  ]);
  const table = weeklyTable(rows);
  const row = rows[3];

  assert.strictEqual(rowAmount(row, table), 155000);
  assert.strictEqual(payerOf(row, table), true);

  const emRow = rows[3].slice();
  emRow[7] = false;
  assert.strictEqual(payerOf(emRow, table), false);
});

test('summarizeTable — không có bảng thì trả 0, không lỗi', () => {
  const t = summarizeTable([], null);
  assert.deepStrictEqual(t, {
    count: 0, total: 0, sums: {}, payerCol: -1, amountCol: -1, cols: []
  });
});
