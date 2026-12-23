// =====================================================
// TEST STATS — thống kê tháng (hàm thuần, không I/O)
// =====================================================
'use strict';

const test = require('node:test');
const assert = require('node:assert');
require('../test-support/env');

const { detectTables } = require('../src/tables');
const {
  isValidMonth, parseDateParts, currentMonthVN, shiftMonth,
  summarizeMonth, summarizeRange, incomeColumn, latestExpenseMonth
} = require('../src/stats');

const HEADER = [
  'NGÀY', 'Chi phí (Anh trả)', 'Chi phí (Em trả)', 'Tiền ứng (quỹ)',
  'Đã phê duyệt', 'Nội dung', 'Tiền chi', 'Ai Chi'
];

function fixtureRows() {
  return [
    ['TIỀN CHI'],
    [],
    HEADER.slice(),
    ['1/12/2026 08:00', '', 30000, '', 'Anh', 'cà phê', 30000, true],
    ['2/12/2026 09:00', '', 50000, '', 'Em', 'mì cay', 50000, false],
    ['8/12/2026 10:00', '', 20000, '', 'Em', 'cà phê', 20000, false],
    ['15/11/2026 10:00', '', 99000, '', 'Em', 'tháng trước', 99000, false],
    ['', '=IF(H8=TRUE;G8;"0")', '=IF(H8=FALSE;G8;"0")', '', '', '', '', false],
    ['TỔNG', '=SUM(B4:B7)', '=SUM(C4:C7)', '', '', '', '', '']
  ];
}

function fixtureTable() {
  const rows = fixtureRows();
  const tables = detectTables(rows, []);
  return { rows, table: tables[0] };
}

test('latestExpenseMonth — tháng mới nhất có khoản chi trong bảng du lịch', () => {
  const rows = [
    ['Ngày', 'Nội dung', 'Tiền chi', 'Ai chi', 'Nhóm', 'Chi tiết'],
    ['11/12/2026 14:32', 'Vé xe', 1500000, false, 'Di chuyển'],
    ['14/12/2026 15:26', 'Khách sạn', 557000, false, 'Lưu trú'],
    ['05/11/2026 10:00', 'Cà phê', 20000, false, 'Ăn uống'],
    ['TỔNG', '', '', '', '', '']
  ];
  const tables = detectTables(rows, []);
  assert.strictEqual(latestExpenseMonth(rows, tables), '2026-12');
});

test('latestExpenseMonth — bảng trống hoặc không có ngày thì trả null', () => {
  const rows = [['Ngày', 'Nội dung', 'Tiền chi', 'Ai chi', 'Nhóm', 'Chi tiết']];
  assert.strictEqual(latestExpenseMonth(rows, detectTables(rows, [])), null);
  assert.strictEqual(latestExpenseMonth([], []), null);
});

test('summarizeMonth — tổng, số khoản, trung bình, lớn nhất', () => {
  const { rows, table } = fixtureTable();
  const s = summarizeMonth(rows, table, '2026-12');

  assert.strictEqual(s.month, '2026-12');
  assert.strictEqual(s.monthLabel, 'Tháng 12/2026');
  assert.strictEqual(s.total, 100000);
  assert.strictEqual(s.count, 3);
  assert.strictEqual(s.average, 33333);
  assert.strictEqual(s.max, 50000);
});

test('summarizeMonth — chỉ tính đúng tháng, bỏ dòng tổng/dòng trống', () => {
  const { rows, table } = fixtureTable();
  const s = summarizeMonth(rows, table, '2026-11');
  assert.strictEqual(s.total, 99000);
  assert.strictEqual(s.count, 1);

  const empty = summarizeMonth(rows, table, '2026-01');
  assert.strictEqual(empty.total, 0);
  assert.strictEqual(empty.count, 0);
  assert.strictEqual(empty.average, 0);
});

test('summarizeMonth — theo ngày và theo tuần', () => {
  const { rows, table } = fixtureTable();
  const s = summarizeMonth(rows, table, '2026-12');

  assert.strictEqual(s.byDay.length, 31);
  assert.strictEqual(s.byDay[0].total, 30000);
  assert.strictEqual(s.byDay[1].total, 50000);
  assert.strictEqual(s.byDay[7].total, 20000);
  assert.strictEqual(s.byDay[2].total, 0);

  const w1 = s.byWeek.find(w => w.week === 1);
  const w2 = s.byWeek.find(w => w.week === 2);
  assert.strictEqual(w1.total, 80000);
  assert.strictEqual(w1.count, 2);
  assert.strictEqual(w2.total, 20000);
});

test('summarizeMonth — bảng tuần giữ đúng số tuần + khoảng ngày cố định', () => {
  const rows = [
    HEADER.slice(),
    ['5/12/2026 16:29', '', 15000, '', '', 'xăng', 15000, false],
    ['6/12/2026 18:35', '', 244000, '', '', 'lầu 244K', 244000, false]
  ];
  const table = {
    label: 'TỔNG CHI TUẦN 02', key: 'TỔNG CHI TUẦN 02',
    headerRow: 0, lastDataRow: 2, dateCol: 0, noteCol: 5, amountCol: 6,
    columnNames: HEADER.slice()
  };
  const s = summarizeMonth(rows, table, '2026-12');

  assert.strictEqual(s.total, 259000);
  assert.strictEqual(s.byWeek.length, 1);
  const w = s.byWeek[0];
  assert.strictEqual(w.week, 2);
  assert.strictEqual(w.total, 259000);
  assert.strictEqual(w.count, 2);
  assert.strictEqual(w.from, 7);
  assert.strictEqual(w.to, 13);
  assert.strictEqual(w.label, '07/12-13/12');
});

test('summarizeMonth — bảng tuần trống vẫn có 1 mục 0 đồng', () => {
  const rows = [HEADER.slice()];
  const table = {
    label: 'TỔNG CHI TUẦN 04', key: 'TỔNG CHI TUẦN 04',
    headerRow: 0, lastDataRow: 0, dateCol: 0, noteCol: 5, amountCol: 6,
    columnNames: HEADER.slice()
  };
  const s = summarizeMonth(rows, table, '2026-12');

  assert.strictEqual(s.total, 0);
  assert.strictEqual(s.byWeek.length, 1);
  assert.strictEqual(s.byWeek[0].week, 4);
  assert.strictEqual(s.byWeek[0].total, 0);
  assert.strictEqual(s.byWeek[0].count, 0);
  assert.strictEqual(s.byWeek[0].from, 21);
  assert.strictEqual(s.byWeek[0].to, 27);
  assert.strictEqual(s.byWeek[0].label, '21/12-27/12');
});

test('summarizeMonth — top nội dung, nhiều tiền xếp trước', () => {
  const { rows, table } = fixtureTable();
  const s = summarizeMonth(rows, table, '2026-12');

  assert.strictEqual(s.topNotes.length, 2);
  assert.strictEqual(s.topNotes[0].note, 'cà phê');
  assert.strictEqual(s.topNotes[0].total, 50000);
  assert.strictEqual(s.topNotes[0].count, 2);
  assert.strictEqual(s.topNotes[1].note, 'mì cay');
});

test('summarizeMonth — tách theo checkbox "Ai Chi"', () => {
  const { rows, table } = fixtureTable();
  const s = summarizeMonth(rows, table, '2026-12');

  assert.ok(s.byPayer);
  assert.strictEqual(s.byPayer.anh, 30000);
  assert.strictEqual(s.byPayer.em, 70000);
});

test('summarizeMonth — bảng không có cột tiền thì trả 0, không lỗi', () => {
  const rows = [
    ['ngày', 'ghi chú'],
    ['1/12/2026', 'abc']
  ];
  const table = {
    headerRow: 0, lastDataRow: 1, dateCol: 0, noteCol: 1,
    amountCol: -1, hasAnhCol: false, hasEmCol: false, columnNames: ['ngày', 'ghi chú']
  };
  const s = summarizeMonth(rows, table, '2026-12');
  assert.strictEqual(s.total, 0);
  assert.strictEqual(s.count, 0);
  assert.strictEqual(s.byPayer, null);
});

test('summarizeMonth — tháng không hợp lệ trả null', () => {
  const { rows, table } = fixtureTable();
  assert.strictEqual(summarizeMonth(rows, table, '12/2026'), null);
  assert.strictEqual(summarizeMonth(rows, table, ''), null);
  assert.strictEqual(summarizeMonth(rows, null, '2026-12'), null);
});

test('summarizeRange — tổng theo khoảng ngày A–B', () => {
  const { rows, table } = fixtureTable();
  const all = summarizeRange(rows, table, { d: 1, m: 12, y: 2026 }, { d: 2, m: 12, y: 2026 });
  assert.strictEqual(all.total, 80000);
  assert.strictEqual(all.count, 2);
  assert.strictEqual(all.notes.length, 2);

  const one = summarizeRange(rows, table, '8/12/2026', '8/12/2026');
  assert.strictEqual(one.total, 20000);
  assert.strictEqual(one.count, 1);

  const none = summarizeRange(rows, table, '20/12/2026', '25/12/2026');
  assert.strictEqual(none.total, 0);
  assert.strictEqual(none.count, 0);
});

test('incomeColumn — tìm cột thu nhập thực tế', () => {
  assert.strictEqual(incomeColumn({
    columnNames: ['tháng', 'thu nhập (thực tế)', 'thu nhập (dự kiến)']
  }), 1);
  assert.strictEqual(incomeColumn({
    columnNames: ['tháng', 'thu nhập', 'ghi chú']
  }), 1);
  assert.strictEqual(incomeColumn({ columnNames: ['ngày', 'tiền chi'] }), -1);
});

test('shiftMonth — lùi/tiến qua năm đúng', () => {
  assert.strictEqual(shiftMonth('2026-12', -1), '2026-11');
  assert.strictEqual(shiftMonth('2026-01', -1), '2025-12');
  assert.strictEqual(shiftMonth('2026-12', 1), '2027-01');
  assert.strictEqual(shiftMonth('2026-12', 0), '2026-12');
  assert.strictEqual(shiftMonth('', -1), '');
  assert.strictEqual(shiftMonth('12/2026', -1), '');
});

test('isValidMonth / parseDateParts / currentMonthVN', () => {
  assert.ok(isValidMonth('2026-12'));
  assert.ok(isValidMonth('2026-01'));
  assert.ok(!isValidMonth('2026-13'));
  assert.ok(!isValidMonth('2026-1'));
  assert.ok(!isValidMonth(null));

  assert.deepStrictEqual(parseDateParts('4/12/2026 15:34'), { d: 4, m: 12, y: 2026 });
  assert.deepStrictEqual(parseDateParts('04/12/26'), { d: 4, m: 12, y: 2026 });
  assert.strictEqual(parseDateParts('không phải ngày'), null);

  // Ngày dạng khoảng (bảng thu nhập) — lấy ngày đầu
  assert.deepStrictEqual(parseDateParts('21-22/11', 2026), { d: 21, m: 11, y: 2026 });
  assert.deepStrictEqual(parseDateParts('21/11-22/11', 2026), { d: 21, m: 11, y: 2026 });

  // Serial number của Google Sheets
  assert.deepStrictEqual(parseDateParts(46360.45138888889, 2026), { d: 4, m: 12, y: 2026 });

  assert.strictEqual(currentMonthVN('7/12/2026'), '2026-12');
  assert.strictEqual(currentMonthVN('7/1/2026'), '2026-01');
  // 28/12 thuộc tháng 1/2027 (tuần chứa mùng 1); 27/12 vẫn tháng 12
  assert.strictEqual(currentMonthVN('27/12/2026'), '2026-12');
  assert.strictEqual(currentMonthVN('28/12/2026'), '2027-01');
});

test('summarizeMonth — 28-31/12 tính vào tháng 1 (bảng tuần 1), không tính vào tháng 12', () => {
  const rows = [
    HEADER.slice(),
    ['28/12/2026 08:00', '', 50000, '', '', 'đồ ăn', 50000, false],
    ['31/12/2026 09:00', '', 20000, '', '', 'xăng', 20000, false],
    ['1/1/2027 10:00', '', 30000, '', '', 'cà phê', 30000, false]
  ];
  const table = {
    label: 'TỔNG CHI TUẦN 01', key: 'TỔNG CHI TUẦN 01',
    headerRow: 0, lastDataRow: 3, dateCol: 0, noteCol: 5, amountCol: 6,
    columnNames: HEADER.slice()
  };
  const jan = summarizeMonth(rows, table, '2027-01');
  assert.strictEqual(jan.total, 100000);
  assert.strictEqual(jan.count, 3);
  assert.strictEqual(jan.byWeek[0].week, 1);
  assert.strictEqual(jan.byWeek[0].total, 100000);
  assert.strictEqual(jan.byWeek[0].from, 1);
  assert.strictEqual(jan.byWeek[0].to, 3);
  assert.strictEqual(jan.byWeek[0].label, '28/12-03/01');
  // Ngày 28-31/12 không nhét vào ô ngày 28-31 của tháng 1
  assert.strictEqual(jan.byDay[0].total, 30000);
  assert.strictEqual(jan.byDay[27].total, 0);
  assert.strictEqual(jan.byDay[30].total, 0);

  // Tháng 12 không nhận các dòng 28-31/12 (kể cả nằm trong tab tháng 12)
  const dec = summarizeMonth(rows, table, '2026-12');
  assert.strictEqual(dec.total, 0);
  assert.strictEqual(dec.count, 0);
});
