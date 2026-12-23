const test = require('node:test');
const assert = require('node:assert');
require('../test-support/env');
const { tableColumnBounds, readBackRange, verifyWrittenRow } = require('../src/row-verify');
const { normalizeCell } = require('../src/tables');

const table = {
  startCol: 0,
  dateCol: 0,
  noteCol: 5,
  amountCol: 6,
  payerCol: 7,
  anhCol: 1,
  emCol: 2,
  columnNames: ['NGÀY', 'Chi phí (Anh trả)', 'Chi phí (Em trả)', 'Tiền ứng (quỹ)',
    'Đã phê duyệt', 'Nội dung', 'Tiền chi', 'Ai Chi']
};

const rowValues = ['16/12/2026 10:00', '', '', '', '', 'mì cay', 50000, false];
const writtenCols = [0, 5, 6, 7];
const readBack = ['16/12/2026 10:00', '', '', '', '', 'mì cay', 50000, false];

test('tableColumnBounds / readBackRange — bảng bắt đầu cột C, rộng 4 cột', () => {
  const t2 = { startCol: 2, columnNames: ['a', 'b', 'c', 'd'] };
  assert.deepStrictEqual(tableColumnBounds(t2), { startCol: 2, endCol: 5 });
  assert.strictEqual(readBackRange('S', t2, 5), "'S'!C5:F5");
});

test('verifyWrittenRow — dòng khớp thì null', () => {
  assert.strictEqual(verifyWrittenRow(table, rowValues, writtenCols, readBack), null);
  // Sheet trả số tiền dạng chuỗi có dấu chấm/phẩy vẫn khớp
  const formatted = readBack.slice();
  formatted[6] = '50.000';
  assert.strictEqual(verifyWrittenRow(table, rowValues, writtenCols, formatted), null);
});

test('verifyWrittenRow — bắt lệch số tiền / ngày / nội dung / Ai Chi', () => {
  const badAmount = readBack.slice();
  badAmount[6] = 99999;
  assert.match(verifyWrittenRow(table, rowValues, writtenCols, badAmount), /không khớp cột 7/);

  const badDate = readBack.slice();
  badDate[0] = '';
  assert.match(verifyWrittenRow(table, rowValues, writtenCols, badDate), /không khớp cột 1/);

  const badNote = readBack.slice();
  badNote[5] = 'xăng';
  assert.match(verifyWrittenRow(table, rowValues, writtenCols, badNote), /không khớp cột 6/);

  const badPayer = readBack.slice();
  badPayer[7] = true;
  assert.match(verifyWrittenRow(table, rowValues, writtenCols, badPayer), /không khớp cột 8/);
});

test('verifyWrittenRow — ngày 1 chữ số khớp ngày Sheet hiển thị 2 chữ số', () => {
  const vals = ['7/12/2026 11:08:58', '', '', '', '', 'mì cay', 50000, false];
  const back = ['07/12/2026 11:08:58', '', '', '', '', 'mì cay', 50000, false];
  assert.strictEqual(verifyWrittenRow(table, vals, writtenCols, back), null);
  const valsDayOnly = ['7/12/2026', '', '', '', '', 'mì cay', 50000, false];
  const backDayOnly = ['07/12/2026', '', '', '', '', 'mì cay', 50000, false];
  assert.strictEqual(verifyWrittenRow(table, valsDayOnly, writtenCols, backDayOnly), null);
  // Ngày khác thật sự vẫn phải báo lệch
  const bad = back.slice();
  bad[0] = '08/12/2026 11:08:58';
  assert.match(verifyWrittenRow(table, vals, writtenCols, bad), /không khớp cột 1/);
});

test('verifyWrittenRow — nội dung gửi NFD (iOS) khớp Sheet trả NFC', () => {
  const vals = ['23/12/2026 12:44', '', '', '', '', 'Xăng'.normalize('NFD'), 40000, false];
  const back = ['23/12/2026 12:44', '', '', '', '', 'Xăng'.normalize('NFC'), 40000, false];
  assert.strictEqual(verifyWrittenRow(table, vals, writtenCols, back), null);
  // Khoảng trắng NBSP / ký tự ẩn do bàn phím điện thoại chèn vào
  const vals2 = ['23/12/2026 12:44', '', '', '', '', 'Xăng\u00a0\u200b', 40000, false];
  assert.strictEqual(verifyWrittenRow(table, vals2, writtenCols, back), null);
  // Khác dấu thật sự vẫn phải báo lệch
  const bad = back.slice();
  bad[5] = 'Xang';
  assert.match(verifyWrittenRow(table, vals, writtenCols, bad), /không khớp cột 6/);
});

test('normalizeCell — gộp NFC, bỏ ký tự vô hình, gộp khoảng trắng', () => {
  assert.strictEqual(normalizeCell('Xăng'.normalize('NFD')), normalizeCell('Xăng'));
  assert.strictEqual(normalizeCell('  Xăng\u200b '), 'xăng');
  assert.strictEqual(normalizeCell('mì\u00a0 cay'), 'mì cay');
});

test('verifyWrittenRow — không đọc lại được dòng thì cảnh báo', () => {
  assert.match(verifyWrittenRow(table, rowValues, writtenCols, []), /Không đọc lại được/);
  assert.match(verifyWrittenRow(table, rowValues, writtenCols, null), /Không đọc lại được/);
});

test('verifyWrittenRow — bảng bắt đầu cột C (readBack có đệm cột trống)', () => {
  const t2 = {
    startCol: 2, dateCol: 2, noteCol: 4, amountCol: 5,
    payerCol: -1, anhCol: -1, emCol: -1,
    columnNames: ['x', 'y', 'NGÀY', 'Nội dung', 'Tiền chi', 'Ghi chú']
  };
  const vals = ['', '', '16/12/2026 10:00', '', 'mì cay', 50000];
  const back = ['', '', '16/12/2026 10:00', '', 'mì cay', 50000];
  assert.strictEqual(verifyWrittenRow(t2, vals, [2, 4, 5], back), null);
});
