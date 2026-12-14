// =====================================================
// TEST TABLE-OPTIONS — nhãn "Tuần 01" cho select chọn bảng
// Hàm thuần: không cần credentials, không gọi mạng.
// =====================================================
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
require('../test-support/env');

const {
  weekOf, rawName, optionLabel, buildTableOptions, pickWeekTable
} = require('../src/table-options');

/** Bảng giả giống kết quả detectTables() */
function tbl(key, rows, columnNames) {
  return { key, label: `${key} (${rows} dòng)`, rows, columnNames: columnNames || [] };
}

test('pickWeekTable — đang ở bảng tuần thì chuyển theo ngày', () => {
  const list = [1, 2, 3, 4, 5].map(n => ({
    ...tbl(`TỔNG CHI TUẦN 0${n}`, 0), kind: 'expense'
  }));
  const out = pickWeekTable(list, list[0], { d: 9, m: 1, y: 2027 }, { month: 1, year: 2027 });
  assert.strictEqual(out.table.key, 'TỔNG CHI TUẦN 02');
  assert.deepStrictEqual(out.adjusted, { from: 1, to: 2 });

  // Đã đúng tuần → không đổi
  const same = pickWeekTable(list, list[1], { d: 9, m: 1, y: 2027 }, { month: 1, year: 2027 });
  assert.strictEqual(same.adjusted, null);

  // Ngày khác tháng với tab → giữ nguyên
  const otherMonth = pickWeekTable(list, list[0], { d: 9, m: 12, y: 2026 }, { month: 1, year: 2027 });
  assert.strictEqual(otherMonth.table.key, 'TỔNG CHI TUẦN 01');

  // Không phải bảng tuần → giữ nguyên
  const ledger = { key: 'TIỀN CHI CỦA ANH', label: 'TIỀN CHI CỦA ANH', kind: 'expense' };
  assert.strictEqual(
    pickWeekTable(list, ledger, { d: 9, m: 1, y: 2027 }, { month: 1, year: 2027 }).table,
    ledger
  );
});

test('weekOf — nhận số tuần từ tên bảng', () => {
  assert.strictEqual(weekOf(tbl('TỔNG CHI TUẦN 01', 12)), 1);
  assert.strictEqual(weekOf(tbl('TUẦN 4', 3)), 4);
  assert.strictEqual(weekOf(tbl('TỔNG CHI TUẦN 04_2', 5)), 4);
  assert.strictEqual(weekOf({ key: 'x', label: 'chi phí tuần 12' }), 12);
});

test('weekOf — bảng không phải tuần / dữ liệu lạ', () => {
  assert.strictEqual(weekOf(tbl('TIỀN CHI CỦA ANH', 9)), 0);
  assert.strictEqual(weekOf({ key: '3' }), 0);
  assert.strictEqual(weekOf(null), 0);
  assert.strictEqual(weekOf(tbl('TUẦN 99', 1)), 0);   // ngoài khoảng 1..53
});

test('rawName — bỏ đuôi số dòng do detectTables thêm', () => {
  assert.strictEqual(
    rawName({ key: 'TUẦN 04_2', label: 'TUẦN 04_2 (5 dòng)' }),
    'TUẦN 04_2'
  );
});

test('optionLabel — "Tuần 01 · 12 dòng", bảng khác giữ tên', () => {
  assert.strictEqual(optionLabel(tbl('TỔNG CHI TUẦN 01', 12)), 'Tuần 01 · 12 dòng');
  assert.strictEqual(optionLabel(tbl('TIỀN CHI CỦA ANH', 9)), 'TIỀN CHI CỦA ANH (9 dòng)');
});

test('buildTableOptions — tuần tăng dần, bảng khác xuống cuối, đúng selected', () => {
  const opts = buildTableOptions([
    tbl('TIỀN CHI CỦA ANH', 9),
    tbl('TỔNG CHI TUẦN 03', 7),
    tbl('TỔNG CHI TUẦN 01', 12),
    tbl('TỔNG CHI TUẦN 02', 10)
  ], 'TỔNG CHI TUẦN 03');

  assert.deepStrictEqual(opts.map(o => o.week), [1, 2, 3, 0]);
  assert.deepStrictEqual(opts.map(o => o.label), [
    'Tuần 01 · 12 dòng',
    'Tuần 02 · 10 dòng',
    'Tuần 03 · 7 dòng',
    'TIỀN CHI CỦA ANH (9 dòng)'
  ]);
  assert.strictEqual(opts.filter(o => o.selected).length, 1);
  assert.strictEqual(opts.find(o => o.selected).key, 'TỔNG CHI TUẦN 03');
});

test('buildTableOptions — 2 bảng cùng tuần thì thêm tên gốc để phân biệt', () => {
  const opts = buildTableOptions([
    tbl('TỔNG CHI TUẦN 04', 6),
    tbl('TỔNG CHI TUẦN 04_2', 8)
  ], 'TỔNG CHI TUẦN 04_2');

  assert.strictEqual(opts[0].label, 'Tuần 04 · 6 dòng · TỔNG CHI TUẦN 04');
  assert.strictEqual(opts[1].label, 'Tuần 04 · 8 dòng · TỔNG CHI TUẦN 04_2');
  assert.strictEqual(opts[1].selected, true);
});

test('buildTableOptions — hasPayer theo cột "Ai Chi"', () => {
  const withPayer = tbl('TỔNG CHI TUẦN 01', 2, ['NGÀY', 'Ai Chi', 'Tiền chi']);
  const without = tbl('TỔNG THU', 2, ['NGÀY', 'Thu nhập']);
  const opts = buildTableOptions([withPayer, without], 'TỔNG THU');

  assert.strictEqual(opts[0].hasPayer, true);
  assert.strictEqual(opts[1].hasPayer, false);
});

test('buildTableOptions — giữ kind để client tự chọn bảng thu/chi', () => {
  const opts = buildTableOptions([
    { ...tbl('TỔNG CHI TUẦN 01', 2), kind: 'expense' },
    { ...tbl('TỔNG THU CHẠY SHIP', 2), kind: 'income' }
  ], 'TỔNG THU CHẠY SHIP');

  assert.strictEqual(opts.find(o => o.key === 'TỔNG THU CHẠY SHIP').kind, 'income');
  assert.strictEqual(opts.find(o => o.key === 'TỔNG CHI TUẦN 01').kind, 'expense');
});

test('optionLabel — ưu tiên dataRows (bỏ dòng trắng) nếu có', () => {
  assert.strictEqual(
    optionLabel({ key: 'TỔNG CHI TUẦN 04', rows: 2, dataRows: 0 }),
    'Tuần 04 · 0 dòng'
  );
});

test('buildTableOptions — rỗng / null an toàn', () => {
  assert.deepStrictEqual(buildTableOptions(null, 'x'), []);
  assert.deepStrictEqual(buildTableOptions([], null), []);
});
