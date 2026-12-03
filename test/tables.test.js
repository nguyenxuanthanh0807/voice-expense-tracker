const test = require('node:test');
const assert = require('node:assert');
const app = require('../server.js');

const {
  detectTables, buildRowValues, buildNoteText, colLetter, withTime, serialToVN,
  isHeaderRemnant, isTotalRow, isDateCell
} = app;

// ---------- Fixture: bảng chi phí có header đầy đủ ----------
const expenseRows = [
  ['NGÀY', 'Chi phí (em trả)', 'Chi phí (anh trả)', 'Tiền ứng (quỹ)', 'Đã phê duyệt', 'Ghi chú'],
  ['28/11/2026', '0 đ', '155.000 đ', '', 'Anh', 'mì cay'],
  ['29/11/2026', '33.000 đ', '0 đ', '', 'Em', 'bánh tiêu'],
  [],
  ['', '188.000 đ', '275.000 đ', '0 đ']
];

// ---------- Fixture: header bị xoá, chỉ còn "Ghi chú" ----------
const remnantRows = [
  ['', '', '', '', '', 'Ghi chú'],
  ['28/11/2026', '0 đ', '155.000 đ', '', '', 'mì cay'],
  ['29/11/2026', '33.000 đ', '0 đ', '', '', 'bánh tiêu'],
  []
];

// ---------- Fixture: bảng thu nhập ----------
const incomeRows = [
  ['Tháng', 'Thu nhập (thực tế)', 'Thu nhập (dự kiến)', 'Chênh lệch', 'Tiền quỹ', 'Trạng thái', 'Ghi chú'],
  ['21-22/11', '654.321 đ', '600.000 đ', '54.321 đ', '654.321 đ', 'Vượt ngân sách', ''],
  ['24/11', '563.598 đ', '600.000 đ', '-36.402 đ', '1.217.919 đ', '', ''],
  []
];

test('detectTables — bảng chi phí có header đầy đủ', () => {
  const tables = detectTables(expenseRows);
  assert.strictEqual(tables.length, 1);
  const t = tables[0];
  assert.strictEqual(t.headerRow, 0);
  assert.strictEqual(t.lastDataRow, 2);
  assert.strictEqual(t.kind, 'expense');
  assert.strictEqual(t.hasEmCol, true);
  assert.strictEqual(t.hasAnhCol, true);
  assert.strictEqual(t.emCol, 1);
  assert.strictEqual(t.anhCol, 2);
  assert.strictEqual(t.noteCol, 5);
});

test('detectTables — header chỉ còn chữ "Ghi chú" vẫn nhận ra', () => {
  const tables = detectTables(remnantRows);
  assert.strictEqual(tables.length, 1);
  assert.strictEqual(tables[0].headerRow, 0);
  assert.strictEqual(tables[0].lastDataRow, 2);
});

test('detectTables — bảng thu nhập', () => {
  const tables = detectTables(incomeRows);
  assert.strictEqual(tables.length, 1);
  assert.strictEqual(tables[0].kind, 'income');
  assert.strictEqual(tables[0].noteCol, 6);
});

test('detectTables — dùng tên Table của Google Sheets', () => {
  const apiTable = {
    name: 'TỔNG CHI CHẠY SHIP',
    range: { startRowIndex: 0, endRowIndex: 4, startColumnIndex: 0, endColumnIndex: 6 },
    columnProperties: [
      { columnName: 'NGÀY', columnType: 'DATE' },
      { columnIndex: 1, columnName: 'Chi phí (em trả)', columnType: 'CURRENCY' },
      { columnIndex: 2, columnName: 'Chi phí (anh trả)', columnType: 'CURRENCY' },
      { columnIndex: 3, columnName: 'Tiền ứng (quỹ)', columnType: 'CURRENCY' },
      { columnIndex: 4, columnName: 'Đã phê duyệt', columnType: 'DROPDOWN' },
      { columnIndex: 5, columnName: 'Ghi chú', columnType: 'TEXT' }
    ]
  };
  const tables = detectTables(expenseRows, [apiTable]);
  assert.strictEqual(tables.length, 1);
  assert.strictEqual(tables[0].isTable, true);
  assert.ok(tables[0].label.startsWith('TỔNG CHI CHẠY SHIP'));
});

test('detectTables — không nhận nhầm bảng phụ ở cột K trở đi', () => {
  const rows = [
    ['NGÀY', 'Chi phí (em trả)', 'Chi phí (anh trả)', '', '', 'Ghi chú'],
    ['28/11/2026', '0 đ', '50.000 đ', '', '', 'mì cay'],
    [],
    ['', '', '', '', '', '', '', '', '', '', 'NGÀY', 'TIỀN BAN ĐẦU', 'Chi phí (anh trả)']
  ];
  const tables = detectTables(rows);
  assert.strictEqual(tables.length, 1, 'chỉ nhận bảng chính ở cột A–J');
});

test('buildRowValues — chi phí: KHÔNG ghi cột tiền, chỉ ngày + ghi chú', () => {
  const t = detectTables(expenseRows)[0];
  const v = buildRowValues(t, { date: '3/12/2026 14:00', amount: 50000, note: 'mì cay' });

  assert.strictEqual(v[0], '3/12/2026 14:00');
  assert.strictEqual(v[1], '', 'cột Chi phí (em trả) phải để trống');
  assert.strictEqual(v[2], '', 'cột Chi phí (anh trả) phải để trống');
  assert.strictEqual(v[3], '', 'cột Tiền ứng (quỹ) phải để trống');
  assert.strictEqual(v[4], '', 'cột Đã phê duyệt phải để trống');
  assert.strictEqual(v[5], 'mì cay — 50.000 đ', 'ghi chú phải kèm số tiền');
});

test('buildRowValues — không nhân đôi số tiền nếu ghi chú đã có', () => {
  const t = detectTables(expenseRows)[0];
  const v = buildRowValues(t, { date: '3/12/2026 14:00', amount: 15000, note: 'Bánh 15.000' });
  assert.strictEqual(v[5], 'Bánh 15.000');
});

test('buildRowValues — thu nhập ghi số tiền + ghi chú đúng cột', () => {
  const t = detectTables(incomeRows)[0];
  const v = buildRowValues(t, { date: '3/12/2026 14:00', amount: 50000, note: 'thu nhập' });
  assert.strictEqual(v[0], '3/12/2026 14:00');
  assert.strictEqual(v[1], 50000, 'cột thu nhập phải là NUMBER để SUM được');
  assert.strictEqual(typeof v[1], 'number');
  assert.strictEqual(v[6], 'thu nhập — 50.000 đ');
});

test('buildNoteText — ghép nội dung + số tiền', () => {
  assert.strictEqual(buildNoteText('mì cay', '', 50000), 'mì cay — 50.000 đ');
  assert.strictEqual(buildNoteText('', 'Mì cay', 50000), 'Mì cay — 50.000 đ');
  assert.strictEqual(buildNoteText('Bánh 15.000', '', 15000), 'Bánh 15.000');
  assert.strictEqual(buildNoteText('Bánh 15.000 đ', '', 15000), 'Bánh 15.000 đ');
  assert.strictEqual(buildNoteText('mì cay', '', 0), 'mì cay');
  assert.strictEqual(buildNoteText('', '', 50000), '50.000 đ');
});

test('withTime — thêm giờ nếu chưa có', () => {
  assert.match(withTime('3/12/2026'), /^3\/12\/2026 \d{2}:\d{2}$/);
  assert.strictEqual(withTime('3/12/2026 14:00'), '3/12/2026 14:00');
});

test('serialToVN — đổi serial của Google Sheets ra ngày giờ', () => {
  // 46359 = 3/12/2026, .5854166667 ≈ 14:03
  assert.strictEqual(serialToVN(46359.58541666667), '3/12/2026 14:03');
});

test('colLetter — A, Z, AA', () => {
  assert.strictEqual(colLetter(1), 'A');
  assert.strictEqual(colLetter(6), 'F');
  assert.strictEqual(colLetter(26), 'Z');
  assert.strictEqual(colLetter(27), 'AA');
});

test('isDateCell / isHeaderRemnant / isTotalRow', () => {
  assert.ok(isDateCell('28/11/2026'));
  assert.ok(isDateCell('24/11'));
  assert.ok(isDateCell('28-29/11'), 'khoảng ngày trong sheet vẫn tính là ngày');
  assert.ok(!isDateCell('mì cay'));
  assert.ok(isHeaderRemnant(['', '', '', '', '', 'Ghi chú']));
  assert.ok(!isHeaderRemnant(['x', '', '', '', '', 'Ghi chú']));
  assert.ok(isTotalRow(['', '1.184.000 đ', '', '1.184.000 đ', '', '', '', 'TỔNG']));
});
