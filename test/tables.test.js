const test = require('node:test');
const assert = require('node:assert');
require('../test-support/env');
const app = require('../server.js');

const {
  detectTables, buildRowValues, buildNoteText, colLetter, withTime, serialToVN,
  isHeaderRemnant, isTotalRow, isDateCell
} = app;

// ---------- Fixture: bảng chi phí có cột "Tiền chi" ----------
const expenseRows = [
  ['NGÀY', 'Chi phí (em trả)', 'Chi phí (anh trả)', 'Tiền ứng (quỹ)', 'Đã phê duyệt', 'Tiền chi', 'Ghi chú'],
  ['28/11/2026', '0 đ', '155.000 đ', '', 'Anh', '', 'mì cay'],
  ['29/11/2026', '33.000 đ', '0 đ', '', 'Em', '', 'bánh tiêu'],
  [],
  ['', '188.000 đ', '275.000 đ', '0 đ']
];

// ---------- Fixture: bảng chi phí KHÔNG có cột "Tiền chi" ----------
const expenseNoChiRows = [
  ['NGÀY', 'Chi phí (em trả)', 'Chi phí (anh trả)', 'Tiền ứng (quỹ)', 'Đã phê duyệt', 'Ghi chú'],
  ['28/11/2026', '0 đ', '155.000 đ', '', 'Anh', 'mì cay'],
  []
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

test('detectTables — bảng chi phí có cột Tiền chi', () => {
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
  assert.strictEqual(t.amountCol, 5, 'cột Tiền chi');
  assert.strictEqual(t.noteCol, 6, 'cột Ghi chú');
});

test('detectTables — nhận cột mô tả tên "Nội dung"', () => {
  const rows = [
    ['NGÀY', 'Chi phí (em trả)', 'Chi phí (anh trả)', 'Tiền ứng (quỹ)', 'Đã phê duyệt', 'Tiền chi', 'Nội dung'],
    ['28/11/2026', '', '', '', '', '', 'mì cay'],
    []
  ];
  const t = detectTables(rows)[0];
  assert.strictEqual(t.amountCol, 5);
  assert.strictEqual(t.noteCol, 6);
});

test('detectTables - bảng du lịch có "Ai chi" + "Tiền chi" là bảng chi', () => {
  const rows = [
    ['Ngày', 'Nội dung', 'Tiền chi', 'Ai chi', 'Nhóm', 'Chi tiết'],
    ['7/12/2026', 'Cà phê', 50000, true, 'Ăn uống', '']
  ];
  const t = detectTables(rows)[0];
  assert.strictEqual(t.kind, 'expense');
  assert.strictEqual(t.dateCol, 0);
  assert.strictEqual(t.noteCol, 1);
  assert.strictEqual(t.amountCol, 2);

  const v = buildRowValues(t, { date: '8/12/2026 09:00', amount: 30000, note: 'Bánh căn' });
  assert.strictEqual(v[0], '8/12/2026 09:00');
  assert.strictEqual(v[1], 'Bánh căn');
  assert.strictEqual(v[2], 30000);
});

test('detectTables - bảng du lịch chưa có dữ liệu vẫn là bảng chi', () => {
  const rows = [['Ngày', 'Nội dung', 'Tiền chi', 'Ai chi', 'Nhóm', 'Chi tiết']];
  const t = detectTables(rows)[0];
  assert.strictEqual(t.kind, 'expense');
  assert.strictEqual(t.amountCol, 2);
  assert.strictEqual(t.categoryCol, 4);
});

test('buildRowValues — ghi Nhóm vào đúng cột Nhóm', () => {
  const rows = [['Ngày', 'Nội dung', 'Tiền chi', 'Ai chi', 'Nhóm', 'Chi tiết']];
  const t = detectTables(rows)[0];
  const v = buildRowValues(t, {
    date: '11/12/2026 10:00', amount: 1500000, note: 'Vé xe', category: 'Di chuyển'
  });
  assert.strictEqual(v[0], '11/12/2026 10:00');
  assert.strictEqual(v[1], 'Vé xe');
  assert.strictEqual(v[2], 1500000);
  assert.strictEqual(v[4], 'Di chuyển');
});

test('buildRowValues — ghi "Ai Chi" (Anh/Em) vào đúng cột checkbox', () => {
  const rows = [
    ['NGÀY', 'Chi phí (Anh trả)', 'Chi phí (Em trả)', 'Tiền ứng (quỹ)', 'Đã phê duyệt', 'Nội dung', 'Tiền chi', 'Ai Chi'],
    ['28/11/2026', '0 đ', '0 đ', '', 'Em', 'mì cay', '', false],
    []
  ];
  const t = detectTables(rows)[0];
  assert.strictEqual(t.payerCol, 7);

  const anh = buildRowValues(t, { date: '3/12/2026 14:00', amount: 50000, note: 'mì cay', payer: 'anh' });
  assert.strictEqual(anh[7], true);
  const em = buildRowValues(t, { date: '3/12/2026 14:00', amount: 50000, note: 'mì cay', payer: 'em' });
  assert.strictEqual(em[7], false);
  const none = buildRowValues(t, { date: '3/12/2026 14:00', amount: 50000, note: 'mì cay' });
  assert.strictEqual(none[7], undefined);
});

test('detectTables — header chỉ còn chữ "Ghi chú" vẫn nhận ra', () => {
  const tables = detectTables(remnantRows);
  assert.strictEqual(tables.length, 1);
  assert.strictEqual(tables[0].headerRow, 0);
  assert.strictEqual(tables[0].lastDataRow, 2);
  assert.strictEqual(tables[0].amountCol, -1, 'không có cột Tiền chi');
});

test('detectTables — bảng thu nhập', () => {
  const tables = detectTables(incomeRows);
  assert.strictEqual(tables.length, 1);
  assert.strictEqual(tables[0].kind, 'income');
  assert.strictEqual(tables[0].noteCol, 6);
});

test('detectTables — dùng tên Table của Google Sheets', () => {
  const apiTable = {
    name: 'TỔNG CHI CHẠY SHIP_2',
    range: { startRowIndex: 0, endRowIndex: 4, startColumnIndex: 0, endColumnIndex: 7 },
    columnProperties: [
      { columnName: 'NGÀY', columnType: 'DATE' },
      { columnIndex: 1, columnName: 'Chi phí (em trả)', columnType: 'CURRENCY' },
      { columnIndex: 2, columnName: 'Chi phí (anh trả)', columnType: 'CURRENCY' },
      { columnIndex: 3, columnName: 'Tiền ứng (quỹ)', columnType: 'CURRENCY' },
      { columnIndex: 4, columnName: 'Đã phê duyệt', columnType: 'DROPDOWN' },
      { columnIndex: 5, columnName: 'Tiền chi', columnType: 'CURRENCY' },
      { columnIndex: 6, columnName: 'Ghi chú', columnType: 'TEXT' }
    ]
  };
  const tables = detectTables(expenseRows, [apiTable]);
  assert.strictEqual(tables.length, 1);
  assert.strictEqual(tables[0].isTable, true);
  assert.strictEqual(tables[0].label.startsWith('TỔNG CHI CHẠY SHIP_2'), true);
  assert.strictEqual(tables[0].amountCol, 5);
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

test('detectTables — bảng phụ "TỔNG" ngoài cột bảng không làm mất dòng dữ liệu', () => {
  const rows = [
    ['NGÀY', 'Đã chi', 'Còn lại', 'Ghi chú', '', 'TỔNG'],
    ['01/12/2026', '100.000 đ', '900.000 đ', 'A', '', 'TỔNG'],
    ['02/12/2026', '200.000 đ', '700.000 đ', 'B', '', 'CÒN LẠI']
  ];
  const apiTable = {
    name: 'TIỀN CHI CỦA ANH',
    range: { startRowIndex: 0, endRowIndex: 3, startColumnIndex: 0, endColumnIndex: 4 },
    columnProperties: [
      { columnIndex: 0, columnName: 'NGÀY', columnType: 'DATE' },
      { columnIndex: 1, columnName: 'Đã chi', columnType: 'CURRENCY' },
      { columnIndex: 2, columnName: 'Còn lại', columnType: 'CURRENCY' },
      { columnIndex: 3, columnName: 'Ghi chú', columnType: 'TEXT' }
    ]
  };
  const t = detectTables(rows, [apiTable])[0];
  assert.strictEqual(t.lastDataRow, 2);
  assert.strictEqual(t.dataRows, 2);
});

test('buildRowValues — ghi số tiền vào cột Tiền chi, mô tả vào Ghi chú', () => {
  const t = detectTables(expenseRows)[0];
  const v = buildRowValues(t, { date: '3/12/2026 14:00', amount: 50000, note: 'mì cay' });

  assert.strictEqual(v[0], '3/12/2026 14:00');
  assert.strictEqual(v[1], '', 'cột Chi phí (em trả) để trống');
  assert.strictEqual(v[2], '', 'cột Chi phí (anh trả) để trống');
  assert.strictEqual(v[3], '', 'cột Tiền ứng (quỹ) để trống');
  assert.strictEqual(v[4], '', 'cột Đã phê duyệt để trống');
  assert.strictEqual(v[5], 50000, 'cột Tiền chi phải là NUMBER');
  assert.strictEqual(typeof v[5], 'number');
  assert.strictEqual(v[6], 'mì cay', 'ghi chú chỉ là mô tả, không kèm số tiền');
});

test('buildRowValues — số âm vẫn ghi đúng dấu', () => {
  const t = detectTables(expenseRows)[0];
  const v = buildRowValues(t, { date: '3/12/2026 14:00', amount: -15000, note: 'hoàn tiền' });
  assert.strictEqual(v[5], -15000);
  assert.strictEqual(v[6], 'hoàn tiền');
});

test('buildRowValues — bảng không có cột Tiền chi thì kèm số vào ghi chú', () => {
  const t = detectTables(expenseNoChiRows)[0];
  assert.strictEqual(t.amountCol, -1);
  const v = buildRowValues(t, { date: '3/12/2026 14:00', amount: 50000, note: 'mì cay' });
  assert.strictEqual(v[5], 'mì cay — 50.000 đ');
});

test('buildRowValues — bảng chỉ có 1 cột chi phí thì ghi thẳng vào đó', () => {
  const rows = [
    ['NGÀY', 'TIỀN BAN ĐẦU', 'Chi phí (anh trả)', 'TIỀN CÒN LẠI', 'Cột 1', 'Ghi chú'],
    ['30/11/2026', '250.000 đ', '0 đ', '250.000 đ', '', 'tiền còn lại'],
    []
  ];
  const t = detectTables(rows)[0];
  const v = buildRowValues(t, { date: '3/12/2026 14:00', amount: 50000, note: 'xăng' });
  assert.strictEqual(v[2], 50000, 'ghi vào cột anh trả (cột chi phí duy nhất)');
  assert.strictEqual(v[5], 'xăng');
});

test('buildRowValues — thu nhập ghi số tiền + mô tả', () => {
  const t = detectTables(incomeRows)[0];
  const v = buildRowValues(t, { date: '3/12/2026 14:00', amount: 50000, note: 'thu nhập' });
  assert.strictEqual(v[1], 50000);
  assert.strictEqual(typeof v[1], 'number');
  assert.strictEqual(v[6], 'thu nhập');
});

test('buildNoteText — ghép nội dung + số tiền (dùng cho fallback)', () => {
  assert.strictEqual(buildNoteText('mì cay', '', 50000), 'mì cay — 50.000 đ');
  assert.strictEqual(buildNoteText('', 'Mì cay', 50000), 'Mì cay — 50.000 đ');
  assert.strictEqual(buildNoteText('Bánh 15.000', '', 15000), 'Bánh 15.000');
  assert.strictEqual(buildNoteText('mì cay', '', 0), 'mì cay');
});

test('withTime — thêm giờ nếu chưa có', () => {
  assert.match(withTime('3/12/2026'), /^3\/12\/2026 \d{2}:\d{2}(:\d{2})?$/);
  assert.strictEqual(withTime('3/12/2026 14:00'), '3/12/2026 14:00');
  // có giây để 2 lần ghi trong cùng 1 phút vẫn khác nhau
  assert.match(withTime('3/12/2026'), /^3\/12\/2026 \d{2}:\d{2}:\d{2}$/);
});

test('serialToVN — đổi serial của Google Sheets ra ngày giờ', () => {
  assert.strictEqual(serialToVN(46359.58541666667), '3/12/2026 14:03');
});

test('buildTable — giữ kiểu cột ngày của Table (DATE / DATE_TIME)', () => {
  const rows = [
    ['NGÀY', 'Ghi chú'],
    ['3/12/2026 14:00', 'x']
  ];
  const t = app.buildTable(rows, 0, {
    tableId: '123',
    name: 'Bảng test',
    range: { startRowIndex: 0, endRowIndex: 2, startColumnIndex: 0, endColumnIndex: 2 },
    columnProperties: [
      { columnIndex: 0, columnName: 'NGÀY', columnType: 'DATE' },
      { columnIndex: 1, columnName: 'Ghi chú', columnType: 'TEXT' }
    ]
  });
  assert.strictEqual(t.tableId, '123');
  assert.strictEqual(t.dateColType, 'DATE');
  assert.strictEqual(t.dateCol, 0);
});

test('buildTable — cột ngày tên "Tiền chi của anh" không bị lấy làm cột tiền', () => {
  const rows = [
    ['TIỀN CHI CỦA ANH', 'Đã chi', 'Còn lại', 'Ghi chú'],
    ['04/12/2026 10:55', '491.000 đ', '3.259.000 đ', 'áo uniqlo'],
    ['04/12/2026 10:56', '300.000 đ', '2.959.000 đ', 'triệt lông']
  ];
  const t = app.buildTable(rows, 0, {
    tableId: 't1',
    name: 'TIỀN CHI CỦA ANH',
    range: { startRowIndex: 0, endRowIndex: 3, startColumnIndex: 0, endColumnIndex: 4 },
    columnProperties: [
      { columnIndex: 0, columnName: 'TIỀN CHI CỦA ANH', columnType: 'DATE_TIME' },
      { columnIndex: 1, columnName: 'Đã chi', columnType: 'CURRENCY' },
      { columnIndex: 2, columnName: 'Còn lại', columnType: 'CURRENCY' },
      { columnIndex: 3, columnName: 'Ghi chú', columnType: 'TEXT' }
    ]
  });
  assert.strictEqual(t.dateCol, 0);
  assert.strictEqual(t.amountCol, 1);            // tiền vào "Đã chi", không phải cột ngày
  const v = buildRowValues(t, { date: '6/12/2026 10:00', note: 'Cà phê', amount: 34000 });
  assert.strictEqual(v[0], '6/12/2026 10:00');   // ngày còn nguyên
  assert.strictEqual(v[1], 34000);
  assert.strictEqual(v[3], 'Cà phê');
});

test('parseMoneyCell / findRecentDuplicate — chống ghi trùng', () => {
  const rows = [
    ['NGÀY', 'Chi phí (anh trả)', 'Chi phí (em trả)', 'Tiền chi', 'Ghi chú'],
    ['6/12/2026 10:00:00', '0', '15.000 đ', '15000', 'bánh tiêu'],
    ['6/12/2026 10:05:00', '0', '50.000 đ', '50000', 'mì cay']
  ];
  const t = detectTables(rows)[0];
  const now = app.parseVNTime('6/12/2026 10:06:00');

  assert.strictEqual(app.parseMoneyCell('15.000 đ'), 15000);
  assert.strictEqual(app.parseMoneyCell('1.184.000,00 đ'), 1184000);
  assert.strictEqual(app.parseMoneyCell(50000), 50000);
  assert.ok(Number.isNaN(app.parseMoneyCell('')));

  assert.strictEqual(app.findRecentDuplicate(rows, t, 'mì cay', 50000, now), 2);
  assert.strictEqual(app.findRecentDuplicate(rows, t, 'MÌ CAY', 50000, now), 2);
  // quá 2 phút → không coi là trùng
  assert.strictEqual(app.findRecentDuplicate(rows, t, 'mì cay', 50000,
    app.parseVNTime('6/12/2026 12:00:00')), -1);
  // khác số tiền / khác nội dung → không trùng
  assert.strictEqual(app.findRecentDuplicate(rows, t, 'mì cay', 51000, now), -1);
  assert.strictEqual(app.findRecentDuplicate(rows, t, 'cà phê', 50000, now), -1);
});

test('isSystemSheet — chặn ghi vào tab hệ thống', () => {
  const { isSystemSheet } = app;
  assert.ok(isSystemSheet('Người Dùng'));
  assert.ok(isSystemSheet('NHẬT KÝ'));
  assert.ok(isSystemSheet(' nhật ký '));
  assert.ok(!isSystemSheet('THÁNG 12'));
  assert.ok(!isSystemSheet('Bản sao của THÁNG 12'));
});

test('isReadOnlySheet — chặn tab tổng hợp / biểu mẫu / Thử', () => {
  const { isReadOnlySheet, isBackupSheet } = app;
  assert.ok(isReadOnlySheet('TỔNG KẾT'));
  assert.ok(isReadOnlySheet(' tổng kết '));
  assert.ok(isReadOnlySheet('Câu trả lời biểu mẫu 1'));
  assert.ok(isReadOnlySheet('Câu trả lời biểu mẫu 12'));
  assert.ok(isReadOnlySheet('Người Dùng'));
  assert.ok(isReadOnlySheet('NHẬT KÝ'));
  assert.ok(isReadOnlySheet('MỤC TIÊU'));
  assert.ok(!isReadOnlySheet('THÁNG 12'));
  assert.ok(!isReadOnlySheet('Bản sao của THÁNG 12'));
  assert.ok(isReadOnlySheet('TỔNG KẾT ĐÀ LẠT'));
  assert.ok(isReadOnlySheet('Thử'));
  assert.ok(!isReadOnlySheet(''));
  assert.ok(isBackupSheet('TỔNG KẾT BACKUP THÁNG 12 2026-12-14'));
  assert.ok(!isBackupSheet('TỔNG KẾT'));
});

test('isHighlightColor — nhận diện màu vàng highlight', () => {
  const { isHighlightColor, HIGHLIGHT_COLOR } = app;
  assert.ok(isHighlightColor(HIGHLIGHT_COLOR));
  assert.ok(isHighlightColor({ red: 1, green: 0.95, blue: 0.69 }));
  assert.ok(!isHighlightColor({ red: 1, green: 1, blue: 1 }));
  assert.ok(!isHighlightColor({ red: 1, green: 0.9, blue: 0.2 }));
  assert.ok(!isHighlightColor(null));
  assert.ok(!isHighlightColor({}));
});

test('NO_FILL_COLOR — màu bỏ tô là trắng, không phải object rỗng (rỗng = đen)', () => {
  const { NO_FILL_COLOR } = app;
  assert.deepStrictEqual(NO_FILL_COLOR, { red: 1, green: 1, blue: 1 });
  // Không được dùng {} để "xoá màu" — Sheets sẽ tô đen
  assert.notDeepStrictEqual(NO_FILL_COLOR, {});
});

test('pickDateFormat — ô có giờ thì hiện ngày + giờ', () => {
  const { pickDateFormat } = app;
  // serial có phần lẻ = có giờ
  assert.deepStrictEqual(pickDateFormat(46359.64861111111), {
    type: 'DATE_TIME', pattern: 'dd/mm/yyyy hh:mm'
  });
  // serial nguyên = chỉ có ngày
  assert.deepStrictEqual(pickDateFormat(46355), {
    type: 'DATE', pattern: 'dd/mm/yyyy'
  });
  // chuỗi đã có giờ
  assert.strictEqual(pickDateFormat('3/12/2026 15:34').type, 'DATE_TIME');
  // chuỗi chỉ có ngày
  assert.strictEqual(pickDateFormat('3/12/2026').type, 'DATE');
  // ô trống / chữ → không đụng vào
  assert.strictEqual(pickDateFormat(''), null);
  assert.strictEqual(pickDateFormat(null), null);
  assert.strictEqual(pickDateFormat('mì cay'), null);
});

test('colLetter — A, Z, AA', () => {
  assert.strictEqual(colLetter(1), 'A');
  assert.strictEqual(colLetter(6), 'F');
  assert.strictEqual(colLetter(26), 'Z');
  assert.strictEqual(colLetter(27), 'AA');
});

test('detectTables — bỏ qua Table bắt đầu ngoài cột A (tránh ghi sai cột)', () => {
  const rows = [
    ['', '', 'NGÀY', 'Chi phí (em trả)', 'Tiền chi', 'Ghi chú'],
    ['', '', '1/12/2026', '10.000 đ', '10000', 'x']
  ];
  const apiTable = {
    name: 'BẢNG LỆCH CỘT',
    range: { startRowIndex: 0, endRowIndex: 2, startColumnIndex: 2, endColumnIndex: 6 }
  };

  const tables = detectTables(rows, [apiTable]);
  assert.strictEqual(tables.length, 0, 'không nhận bảng lệch cột');
  assert.strictEqual(tables.skipped.length, 1);
  assert.match(tables.skipped[0].reason, /bắt đầu ở cột C/);
});

test('detectTables — bỏ qua Table vượt quá cột J (app chỉ đọc A–J)', () => {
  const rows = [
    ['NGÀY', 'Chi phí (em trả)', 'Tiền chi', 'Ghi chú'],
    ['1/12/2026', '10.000 đ', '10000', 'x']
  ];
  const apiTable = {
    name: 'BẢNG QUÁ RỘNG',
    range: { startRowIndex: 0, endRowIndex: 2, startColumnIndex: 0, endColumnIndex: 12 }
  };

  const tables = detectTables(rows, [apiTable]);
  assert.strictEqual(tables.length, 0);
  assert.strictEqual(tables.skipped.length, 1);
  assert.match(tables.skipped[0].reason, /kết thúc ở cột L/);
});

test('detectTables — bảng nằm trọn A–J thì không có cảnh báo bỏ qua', () => {
  const tables = detectTables(expenseRows);
  assert.deepStrictEqual(tables.skipped, []);
});

test('isDateCell / isHeaderRemnant / isTotalRow', () => {
  assert.ok(isDateCell('28/11/2026'));
  assert.ok(isDateCell('24/11'));
  assert.ok(isDateCell('28-29/11'), 'khoảng ngày trong sheet vẫn tính là ngày');
  assert.ok(isDateCell('3/12/2026 15:34'), 'ngày kèm giờ vẫn tính là ngày');
  assert.ok(isDateCell('03/12/2026 15:34:00'), 'ngày kèm giờ:giây vẫn tính là ngày');
  assert.ok(!isDateCell('mì cay'));
  assert.ok(isHeaderRemnant(['', '', '', '', '', 'Ghi chú']));
  assert.ok(!isHeaderRemnant(['x', '', '', '', '', 'Ghi chú']));
  assert.ok(isTotalRow(['', '1.184.000 đ', '', '1.184.000 đ', '', '', '', 'TỔNG']));
});
